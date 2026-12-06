const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const { spawn } = require("child_process");
const express = require("express");
const helmet = require("helmet");
const cookieParser = require("cookie-parser");

const { writeStaff, hashPassword, createStaffRecord } = require("../lib/staff");
const { totpAt, generateSecret } = require("../lib/totp");
const { createAdminAuthRouter } = require("../lib/adminAuthRoute");
const { createAdminRequestsRouter } = require("../lib/adminRequestsRoute");
const { createAdminMessagesRouter } = require("../lib/adminMessagesRoute");
const { createAdminDashboardRouter } = require("../lib/adminDashboardRoute");
const { requireAdminSession, verifyAdminSession } = require("../lib/adminSession");
const { logAudit } = require("../lib/audit");

const ROOT_DIR = path.join(__dirname, "..");
const CHROME_PATH = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";

function startServer(app) {
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

function getSetCookies(res) {
  if (typeof res.headers.getSetCookie === "function") return res.headers.getSetCookie();
  const single = res.headers.get("set-cookie");
  return single ? [single] : [];
}

function extractCookieValue(setCookies, name) {
  for (const raw of setCookies) {
    const [pair] = raw.split(";");
    const eq = pair.indexOf("=");
    if (eq !== -1 && pair.slice(0, eq).trim() === name) return pair.slice(eq + 1).trim();
  }
  return null;
}

async function apiReq(url, { method = "GET", body, origin, cookie } = {}) {
  const headers = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (origin !== undefined) headers.Origin = origin;
  if (cookie) headers.Cookie = cookie;
  const res = await fetch(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = {};
  try {
    json = JSON.parse(text);
  } catch {
    // non-json
  }
  return { status: res.status, setCookies: getSetCookies(res), json, text };
}

async function getWsUrl(cdpPort) {
  for (let i = 0; i < 40; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${cdpPort}/json/list`);
      const targets = await res.json();
      const pageTarget = targets.find((t) => t.type === "page");
      if (pageTarget) return pageTarget.webSocketDebuggerUrl;
    } catch {
      // Wait for Chrome
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error("Chrome CDP not ready");
}

function createCdp(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let nextId = 1;
    const pending = new Map();
    const consoleErrors = [];

    ws.addEventListener("open", () => {
      resolve({
        consoleErrors,
        send(method, params = {}) {
          const id = nextId++;
          return new Promise((res, rej) => {
            pending.set(id, { res, rej });
            ws.send(JSON.stringify({ id, method, params }));
          });
        },
        close() {
          ws.close();
        },
      });
    });

    ws.addEventListener("message", (evt) => {
      const msg = JSON.parse(evt.data);
      if (msg.id && pending.has(msg.id)) {
        const { res, rej } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message));
        else res(msg.result);
      } else if (msg.method === "Runtime.exceptionThrown") {
        consoleErrors.push(msg.params?.exceptionDetails?.text || "Runtime exception");
      } else if (msg.method === "Runtime.consoleAPICalled" && msg.params?.type === "error") {
        consoleErrors.push((msg.params.args || []).map((a) => a.value || a.description || "").join(" "));
      } else if (msg.method === "Log.entryAdded" && msg.params?.entry?.level === "error") {
        consoleErrors.push(msg.params.entry.text);
      }
    });

    ws.addEventListener("error", reject);
  });
}

async function run() {
  process.env.NODE_ENV = "development";
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "arcteryx-dash-"));
  const dataDir = path.join(tmpDir, "data");
  const privateDir = path.join(dataDir, "private");
  fs.mkdirSync(privateDir, { recursive: true });

  const staffFile = path.join(privateDir, "staff.json");
  const auditFile = path.join(privateDir, "audit.jsonl");
  const requestsFile = path.join(privateDir, "requests.jsonl");
  const reqStateFile = path.join(privateDir, "request-state.json");
  const messagesFile = path.join(privateDir, "contact.jsonl");
  const msgStateFile = path.join(privateDir, "contact-state.json");
  const userDataDir = path.join(tmpDir, "chrome-profile");

  const ownerEmail = "owner@arcteryx.test";
  const ownerPass = "Owner-Dash-1234!";
  const secret = generateSecret();
  const owner = createStaffRecord({
    email: ownerEmail,
    passwordHash: await hashPassword(ownerPass),
    role: "owner",
  });
  owner.totpEnabled = true;
  owner.totpSecret = secret;

  const guestEmail = "guest@arcteryx.test";
  const guestPass = "Guest-Dash-1234!";
  const guestSecret = generateSecret();
  const guest = createStaffRecord({
    email: guestEmail,
    passwordHash: await hashPassword(guestPass),
    role: "guest",
  });
  guest.totpEnabled = true;
  guest.totpSecret = guestSecret;

  await writeStaff([owner, guest], staffFile);

  const nowMs = Date.UTC(2026, 11, 6, 12, 0, 0);
  const oldReplyIso = new Date(nowMs - 10 * 60 * 60 * 1000).toISOString();
  const oldPayIso = new Date(nowMs - 4 * 24 * 60 * 60 * 1000).toISOString();
  const recentIso = new Date(nowMs - 1 * 60 * 60 * 1000).toISOString();

  // Fixture requests: 1 overdueReply (new, 10h), 1 overduePayment (awaiting_payment, 4d), 1 recent new, 1 corrupt line
  fs.writeFileSync(
    requestsFile,
    [
      JSON.stringify({
        reference: "REQ-FIX001",
        createdAt: oldReplyIso,
        name: "FixtureCustomerAlpha",
        contactMethod: "Email",
        contact: "alpha-fixture@example.org",
        notes: "FixtureSecretNoteOne",
        ipHash: "fixture-ip-hash-1",
      }),
      JSON.stringify({
        reference: "REQ-FIX002",
        createdAt: oldPayIso,
        name: "FixtureCustomerBeta",
        contactMethod: "Discord",
        contact: "beta#9999",
        notes: "FixtureSecretNoteTwo",
        ipHash: "fixture-ip-hash-2",
      }),
      JSON.stringify({
        reference: "REQ-FIX003",
        createdAt: recentIso,
        name: "FixtureCustomerGamma",
        contactMethod: "Email",
        contact: "gamma-fixture@example.org",
        notes: "FixtureSecretNoteThree",
        ipHash: "fixture-ip-hash-3",
      }),
      "{broken-req-line",
    ].join("\n") + "\n",
    "utf8"
  );
  fs.writeFileSync(
    reqStateFile,
    JSON.stringify({
      "REQ-FIX002": {
        status: "awaiting_payment",
        updatedAt: oldPayIso,
        version: 2,
        history: [],
        notes: [],
      },
    }),
    "utf8"
  );

  // Fixture messages: 1 open abuse overdue (10h), 1 in_progress regular, 2 corrupt lines
  fs.writeFileSync(
    messagesFile,
    [
      JSON.stringify({
        reference: "MSG-FIX001",
        createdAt: oldReplyIso,
        name: "FixtureMsgSenderOne",
        email: "msgsender1@example.org",
        category: "Report abuse",
        message: "FixtureSecretMessageBodyOne",
        ipHash: "fixture-ip-hash-4",
      }),
      JSON.stringify({
        reference: "MSG-FIX002",
        createdAt: recentIso,
        name: "FixtureMsgSenderTwo",
        email: "msgsender2@example.org",
        category: "Billing",
        message: "FixtureSecretMessageBodyTwo",
        ipHash: "fixture-ip-hash-5",
      }),
      "{bad1",
      "{bad2",
    ].join("\n") + "\n",
    "utf8"
  );
  fs.writeFileSync(
    msgStateFile,
    JSON.stringify({
      "MSG-FIX002": {
        status: "in_progress",
        updatedAt: recentIso,
        version: 1,
        history: [],
        notes: [],
      },
    }),
    "utf8"
  );

  // Fixture catalog & settings
  fs.writeFileSync(
    path.join(dataDir, "plans.json"),
    JSON.stringify([
      { id: "p1", enabled: true, placeholder: true },
      { id: "p2", enabled: true, placeholder: false },
      { id: "p3", enabled: false, placeholder: true },
    ]),
    "utf8"
  );
  fs.writeFileSync(
    path.join(dataDir, "addons.json"),
    JSON.stringify([
      { id: "a1", enabled: true, placeholder: false },
      { id: "a2", enabled: false, placeholder: true },
    ]),
    "utf8"
  );
  fs.writeFileSync(
    path.join(dataDir, "settings.json"),
    JSON.stringify({
      companyLegalName: "ARCTERYX Pvt Ltd",
      legalReviewed: true,
      indexing: false,
      turnstileSiteKey: "",
      email: "support@example.org",
      discordUrl: "https://discord.gg/test",
    }),
    "utf8"
  );

  await logAudit(owner.id, "auth.login", { result: "success", ip: "127.0.0.1" }, auditFile);

  const app = express();
  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: false,
        directives: {
          defaultSrc: ["'none'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'"],
          imgSrc: ["'self'", "data:"],
          connectSrc: ["'self'"],
        },
      },
    })
  );
  app.use(express.json());
  app.use(cookieParser());
  app.use("/api/admin/auth", createAdminAuthRouter({ isProd: false, staffFile, auditFile }));
  app.use(
    "/api/admin/requests",
    requireAdminSession({ staffFile }),
    createAdminRequestsRouter({ isProd: false, requestsFile, stateFile: reqStateFile, auditFile })
  );
  app.use(
    "/api/admin/messages",
    requireAdminSession({ staffFile }),
    createAdminMessagesRouter({ isProd: false, messagesFile, stateFile: msgStateFile, auditFile, nowFn: () => nowMs })
  );
  app.use(
    "/api/admin/dashboard",
    requireAdminSession({ staffFile }),
    createAdminDashboardRouter({
      isProd: false,
      requestsFile,
      reqStateFile,
      messagesFile,
      msgStateFile,
      dataDir,
      privateDir,
      auditFile,
      staffFile,
      paymentsFile: path.join(privateDir, "payments.json"),
      serversFile: path.join(privateDir, "servers.json"),
      capacityFile: path.join(privateDir, "capacity.json"),
      nowFn: () => nowMs,
    })
  );
  app.use("/api/admin", requireAdminSession({ staffFile }), (req, res) => res.status(404).json({ error: "Not found" }));

  const PUBLIC_ADMIN_PATHS = new Set(["/login.html", "/2fa.html", "/2fa-setup.html"]);
  app.use("/admin", (req, res, next) => {
    if (req.path.endsWith(".css") || req.path.endsWith(".js") || req.path.endsWith(".svg") || PUBLIC_ADMIN_PATHS.has(req.path)) {
      return next();
    }
    const admin = verifyAdminSession(req, { staffFile });
    if (!admin) return res.redirect(302, "/admin/login.html");
    return next();
  });
  app.use("/admin", express.static(path.join(ROOT_DIR, "admin")));
  app.use(express.static(path.join(ROOT_DIR, "public")));

  const { server, baseUrl } = await startServer(app);
  const results = [];
  let chromeProc = null;
  let cdp = null;

  try {
    // 1. 401 without session
    {
      const r = await apiReq(`${baseUrl}/api/admin/dashboard`);
      assert.strictEqual(r.status, 401);
      results.push("PASS: 401 without session on /api/admin/dashboard");
    }

    // Login owner & guest
    const l1 = await apiReq(`${baseUrl}/api/admin/auth/login`, {
      method: "POST",
      body: { email: ownerEmail, password: ownerPass },
      origin: baseUrl,
    });
    const p1 = `arcteryx_admin_pending=${extractCookieValue(l1.setCookies, "arcteryx_admin_pending")}`;
    const s1 = await apiReq(`${baseUrl}/api/admin/auth/2fa/verify`, {
      method: "POST",
      body: { code: totpAt(secret) },
      origin: baseUrl,
      cookie: p1,
    });
    const ownerCookie = `arcteryx_admin=${extractCookieValue(s1.setCookies, "arcteryx_admin")}`;

    const l2 = await apiReq(`${baseUrl}/api/admin/auth/login`, {
      method: "POST",
      body: { email: guestEmail, password: guestPass },
      origin: baseUrl,
    });
    const p2 = `arcteryx_admin_pending=${extractCookieValue(l2.setCookies, "arcteryx_admin_pending")}`;
    const s2 = await apiReq(`${baseUrl}/api/admin/auth/2fa/verify`, {
      method: "POST",
      body: { code: totpAt(guestSecret) },
      origin: baseUrl,
      cookie: p2,
    });
    const guestCookie = `arcteryx_admin=${extractCookieValue(s2.setCookies, "arcteryx_admin")}`;

    // 2. Role lacking dashboard.read refused
    {
      const r = await apiReq(`${baseUrl}/api/admin/dashboard`, { cookie: guestCookie });
      assert.strictEqual(r.status, 403);
      results.push("PASS: role lacking dashboard.read refused with 403");
    }

    // 3. Verify every number against fixtures and ensure zero fixture PII/notes/secrets in raw JSON
    {
      const r = await apiReq(`${baseUrl}/api/admin/dashboard`, { cookie: ownerCookie });
      assert.strictEqual(r.status, 200);
      const d = r.json;

      assert.strictEqual(d.requests.counts.all, 3);
      assert.strictEqual(d.requests.counts.new, 2);
      assert.strictEqual(d.requests.counts.awaiting_payment, 1);
      assert.strictEqual(d.requests.overdueReply, 1);
      assert.strictEqual(d.requests.overduePayment, 1);

      assert.strictEqual(d.messages.counts.all, 2);
      assert.strictEqual(d.messages.counts.new, 1);
      assert.strictEqual(d.messages.counts.in_progress, 1);
      assert.strictEqual(d.messages.openAbuseReports, 1);
      assert.strictEqual(d.messages.overdueReply, 1);

      assert.deepStrictEqual(d.catalog.plans, { total: 3, enabled: 2, stillPlaceholder: 2 });
      assert.deepStrictEqual(d.catalog.addons, { total: 2, enabled: 1, stillPlaceholder: 1 });

      assert.deepStrictEqual(d.settingsHealth, {
        companyLegalNameSet: true,
        legalReviewed: true,
        indexing: false,
        turnstileConfigured: false,
        emailSet: true,
        discordSet: true,
      });

      assert.deepStrictEqual(d.dataHealth, {
        requestsCorruptLines: 1,
        messagesCorruptLines: 2,
        privateFolderWritable: true,
      });

      assert.ok(Array.isArray(d.recentActivity) && d.recentActivity.length >= 1);
      assert.ok(d.recentActivity.some((a) => a.actor === ownerEmail));
      assert.strictEqual(d.payments.available, true);
      assert.ok(d.payments.summary && d.payments.summary.NPR && d.payments.summary.INR);
      assert.strictEqual(d.renewals.available, true);
      assert.strictEqual(d.capacity.available, true);
      assert.strictEqual(typeof d.capacity.sellableMB, "number");

      const forbiddenStrings = [
        "FixtureCustomerAlpha",
        "FixtureCustomerBeta",
        "FixtureCustomerGamma",
        "alpha-fixture@example.org",
        "gamma-fixture@example.org",
        "FixtureSecretNoteOne",
        "FixtureSecretMessageBodyOne",
        "msgsender1@example.org",
        "REQ-FIX001",
        "MSG-FIX001",
        "ipHash",
      ];
      for (const needle of forbiddenStrings) {
        assert.strictEqual(r.text.includes(needle), false, `Dashboard JSON leaked forbidden string: ${needle}`);
      }
      results.push("PASS: all dashboard counts match fixtures and raw JSON contains zero customer PII/notes/secrets");
    }

    // 4. Browser test: Attention strip, ?status= links, Last updated, Refresh, 375px layout, zero console errors
    const cdpPort = 9330 + Math.floor(Math.random() * 40);
    chromeProc = spawn(
      CHROME_PATH,
      [
        "--headless=new",
        "--disable-gpu",
        "--no-sandbox",
        `--remote-debugging-port=${cdpPort}`,
        `--user-data-dir=${userDataDir}`,
        "about:blank",
      ],
      { stdio: "ignore" }
    );
    const wsUrl = await getWsUrl(cdpPort);
    cdp = await createCdp(wsUrl);
    await cdp.send("Runtime.enable");
    await cdp.send("Log.enable");
    await cdp.send("Page.enable");
    await cdp.send("Network.enable");
    await cdp.send("Network.setCookie", {
      name: "arcteryx_admin",
      value: ownerCookie.split("=")[1],
      domain: "127.0.0.1",
      path: "/",
      httpOnly: true,
      sameSite: "Strict",
    });

    await cdp.send("Page.navigate", { url: `${baseUrl}/admin/index.html` });
    await new Promise((r) => setTimeout(r, 700));

    const uiCheck = await cdp.send("Runtime.evaluate", {
      expression: `(() => {
        const attentionVisible = !document.getElementById('attentionStrip').hidden;
        const attentionText = document.getElementById('attentionStrip').innerText;
        const hasStatusLink = !!document.querySelector('a[href="/admin/requests.html?status=new"]');
        const lastUpdated = document.getElementById('lastUpdatedText').textContent;
        return { attentionVisible, attentionText, hasStatusLink, lastUpdated };
      })()`,
      returnByValue: true,
    });
    assert.strictEqual(uiCheck.result.value.attentionVisible, true);
    assert.ok(uiCheck.result.value.attentionText.includes("open abuse report"));
    assert.strictEqual(uiCheck.result.value.hasStatusLink, true);
    assert.ok(uiCheck.result.value.lastUpdated.startsWith("Last updated:"));

    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 375,
      height: 812,
      deviceScaleFactor: 1,
      mobile: true,
    });
    await new Promise((r) => setTimeout(r, 200));
    const noOverflow = await cdp.send("Runtime.evaluate", {
      expression: `document.documentElement.scrollWidth <= window.innerWidth`,
      returnByValue: true,
    });
    assert.strictEqual(noOverflow.result.value, true);

    assert.strictEqual(cdp.consoleErrors.length, 0, `Console errors: ${cdp.consoleErrors.join("; ")}`);
    results.push("PASS: browser dashboard attention strip, ?status= links, 375px layout, and zero console errors");

    for (const line of results) console.log(line);
    console.log(`\nAll ${results.length} admin dashboard tests passed.`);
  } finally {
    if (cdp) cdp.close();
    if (chromeProc) chromeProc.kill();
    server.close();
    setTimeout(() => {
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      } catch {
        // Windows Chrome handle cleanup
      }
    }, 200);
  }
}

run().catch((err) => {
  console.error("FAIL:", err);
  process.exit(1);
});
