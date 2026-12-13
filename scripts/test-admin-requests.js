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
const { createAdminAuthRouter } = require("../lib/adminAuthRoute");
const { createAdminRequestsRouter } = require("../lib/adminRequestsRoute");
const { createAdminMessagesRouter } = require("../lib/adminMessagesRoute");
const { createAdminPaymentsRouter } = require("../lib/adminPaymentsRoute");
const { createAdminDashboardRouter } = require("../lib/adminDashboardRoute");
const { verifyAdminSession, requireAdminSession } = require("../lib/adminSession");
const { readAllRequestsSync } = require("../lib/requests");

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
  const json = await res.json().catch(() => ({}));
  return { status: res.status, setCookies: getSetCookies(res), json };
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
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "arcteryx-req-tracker-"));
  const staffFile = path.join(tmpDir, "staff.json");
  const auditFile = path.join(tmpDir, "audit.jsonl");
  const requestsFile = path.join(tmpDir, "requests.jsonl");
  const stateFile = path.join(tmpDir, "request-state.json");
  const templatesFile = path.join(tmpDir, "reply-templates.json");
  const userDataDir = path.join(tmpDir, "chrome-profile");

  const ownerEmail = "owner@arcteryx.test";
  const ownerPass = "Owner-Req-Tracker-1234!";
  const ownerRec = createStaffRecord({
    email: ownerEmail,
    passwordHash: await hashPassword(ownerPass),
    role: "owner",
  });
  await writeStaff([ownerRec], staffFile);

  const now = Date.now();
  const seedRecords = [
    {
      reference: "ARC-OLD001",
      createdAt: new Date(now - 10 * 60 * 60 * 1000).toISOString(), // 10h old -> overdueReply
      name: "Overdue User",
      contactMethod: "Discord",
      contact: "overdue#1111",
      country: "Nepal",
      planId: "wood",
      planName: "Wood",
      currency: "NPR",
      quotedPrice: 479,
      software: "Paper",
      version: "Latest stable",
      serverName: "old-smp",
      notes: "",
      status: "new",
      notified: false,
      ipHash: "secret-ip-hash-1",
    },
    {
      reference: "ARC-PAY002",
      createdAt: new Date(now - 5 * 24 * 60 * 60 * 1000).toISOString(),
      name: "Awaiting User",
      contactMethod: "Email",
      contact: "await@example.org",
      country: "India",
      planId: "stone",
      planName: "Stone",
      currency: "INR",
      quotedPrice: 549,
      software: "Paper",
      version: "Latest stable",
      serverName: "pay-smp",
      notes: "Need UPI",
      status: "new",
      notified: false,
      ipHash: "secret-ip-hash-2",
    },
    {
      reference: "ARC-XSS003",
      createdAt: new Date(now - 10 * 60 * 1000).toISOString(),
      name: "<img src=x onerror=alert(1)>",
      contactMethod: "WhatsApp",
      contact: "+9779800000000",
      country: "Nepal",
      planId: "iron",
      planName: "Iron",
      currency: "NPR",
      quotedPrice: 1519,
      software: "Fabric",
      version: "Latest stable",
      serverName: "xss-smp",
      notes: "Secret internal note check",
      status: "new",
      notified: false,
      ipHash: "secret-ip-hash-3",
    },
  ];
  fs.writeFileSync(
    requestsFile,
    `${seedRecords.map((r) => JSON.stringify(r)).join("\n")}\n{corrupt-json-line\n`,
    "utf8"
  );

  // Set ARC-PAY002 to awaiting_payment updated 4 days ago -> overduePayment
  fs.writeFileSync(
    stateFile,
    JSON.stringify({
      "ARC-PAY002": {
        status: "awaiting_payment",
        updatedAt: new Date(now - 4 * 24 * 60 * 60 * 1000).toISOString(),
        version: 2,
        history: [],
        notes: [],
      },
    }),
    "utf8"
  );

  const app = express();
  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: false,
        reportOnly: false,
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
  app.use("/css", express.static(path.join(ROOT_DIR, "public", "css")));
  app.use("/api/admin", (req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Robots-Tag", "noindex");
    next();
  });
  app.use("/api/admin/auth", createAdminAuthRouter({ isProd: false, staffFile, auditFile }));
  app.get("/api/public/settings", (req, res) => res.json({ showPanelLogin: true, panelUrl: "https://panel.watermelonmc.fun" }));
  app.use(
    "/api/admin/requests",
    requireAdminSession({ staffFile }),
    createAdminRequestsRouter({ isProd: false, requestsFile, stateFile, templatesFile, paymentsFile: path.join(tmpDir, "payments.json"), auditFile })
  );
  app.use(
    "/api/admin/messages",
    requireAdminSession({ staffFile }),
    createAdminMessagesRouter({
      isProd: false,
      messagesFile: path.join(tmpDir, "contact.jsonl"),
      stateFile: path.join(tmpDir, "contact-state.json"),
      auditFile,
    })
  );
  app.use(
    "/api/admin/payments",
    requireAdminSession({ staffFile }),
    createAdminPaymentsRouter({
      isProd: false,
      paymentsFile: path.join(tmpDir, "payments.json"),
      requestsFile,
      reqStateFile: stateFile,
      auditFile,
    })
  );
  app.use(
    "/api/admin/dashboard",
    requireAdminSession({ staffFile }),
    createAdminDashboardRouter({
      isProd: false,
      requestsFile,
      reqStateFile: stateFile,
      messagesFile: path.join(tmpDir, "contact.jsonl"),
      msgStateFile: path.join(tmpDir, "contact-state.json"),
      dataDir: path.join(ROOT_DIR, "data"),
      privateDir: tmpDir,
      auditFile,
      staffFile,
      paymentsFile: path.join(tmpDir, "payments.json"),
    })
  );
  app.use("/api/admin", requireAdminSession({ staffFile }), (req, res) => res.status(404).json({ error: "Not found" }));

  const PUBLIC_ADMIN_PATHS = new Set(["/login.html"]);
  app.use(
    "/admin",
    async (req, res, next) => {
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("X-Robots-Tag", "noindex");
      const relPath = req.path || "/";
      if (PUBLIC_ADMIN_PATHS.has(relPath) || /\.(css|js)$/i.test(relPath)) return next();
      const session = await verifyAdminSession(req, { staffFile });
      if (!session) return res.redirect(302, "/admin/login.html");
      return next();
    },
    express.static(path.join(ROOT_DIR, "admin"))
  );

  const realApp = require("../server");
  const { server, baseUrl } = await startServer(app);
  const { server: realSrv, baseUrl: realBaseUrl } = await startServer(realApp);
  const results = [];

  try {
    // 1. 401 without session
    {
      const r = await apiReq(`${baseUrl}/api/admin/requests`);
      assert.strictEqual(r.status, 401);
      results.push("PASS: 401 without session on /api/admin/requests");
    }

    // Sign in
    const loginRes = await apiReq(`${baseUrl}/api/admin/auth/login`, {
      method: "POST",
      body: { email: ownerEmail, password: ownerPass },
      origin: baseUrl,
    });
    const adminCookie = `arcteryx_admin=${extractCookieValue(loginRes.setCookies, "arcteryx_admin")}`;

    // 2. Filters, search, pagination, corruptCount, overdue flags, and no ipHash
    {
      const listAll = await apiReq(`${baseUrl}/api/admin/requests?limit=2&page=1`, { cookie: adminCookie });
      assert.strictEqual(listAll.status, 200);
      assert.strictEqual(listAll.json.total, 3);
      assert.strictEqual(listAll.json.items.length, 2);
      assert.strictEqual(listAll.json.corruptCount, 1);
      assert.strictEqual(listAll.json.counts.new, 2);
      assert.strictEqual(listAll.json.counts.awaiting_payment, 1);
      for (const item of listAll.json.items) {
        assert.strictEqual(Object.prototype.hasOwnProperty.call(item, "ipHash"), false);
      }

      const listSearch = await apiReq(`${baseUrl}/api/admin/requests?status=new&q=overdue`, { cookie: adminCookie });
      assert.strictEqual(listSearch.json.items.length, 1);
      assert.strictEqual(listSearch.json.items[0].reference, "ARC-OLD001");
      assert.strictEqual(listSearch.json.items[0].overdueReply, true);

      const listPay = await apiReq(`${baseUrl}/api/admin/requests?status=awaiting_payment`, { cookie: adminCookie });
      assert.strictEqual(listPay.json.items.length, 1);
      assert.strictEqual(listPay.json.items[0].overduePayment, true);
      results.push("PASS: filters, search, pagination, corruptCount, overdue flags, and no ipHash");
    }

    // 3. Allowed moves, disallowed moves (including paid/server_created), 1000-char note, 409 conflict, wrong Origin
    {
      const badOrigin = await apiReq(`${baseUrl}/api/admin/requests/ARC-OLD001`, {
        method: "PATCH",
        body: { status: "contacted", expectedVersion: 0 },
        origin: "https://evil.example.com",
        cookie: adminCookie,
      });
      assert.strictEqual(badOrigin.status, 403);
      assert.strictEqual(badOrigin.json.error.code, "FORBIDDEN_ORIGIN");

      const longNote = await apiReq(`${baseUrl}/api/admin/requests/ARC-OLD001`, {
        method: "PATCH",
        body: { note: "x".repeat(1001), expectedVersion: 0 },
        origin: baseUrl,
        cookie: adminCookie,
      });
      assert.strictEqual(longNote.status, 400);

      // Disallowed paid / server_created from new
      for (const futureStatus of ["paid", "server_created"]) {
        const r = await apiReq(`${baseUrl}/api/admin/requests/ARC-OLD001`, {
          method: "PATCH",
          body: { status: futureStatus, expectedVersion: 0 },
          origin: baseUrl,
          cookie: adminCookie,
        });
        assert.strictEqual(r.status, 400);
        assert.strictEqual(r.json.error.code, "TRANSITION_NOT_ALLOWED");
        assert.strictEqual(r.json.error.message, `Cannot move request from new to ${futureStatus}.`);
      }

      // Disallowed direct new -> awaiting_payment
      const badJump = await apiReq(`${baseUrl}/api/admin/requests/ARC-OLD001`, {
        method: "PATCH",
        body: { status: "awaiting_payment", expectedVersion: 0 },
        origin: baseUrl,
        cookie: adminCookie,
      });
      assert.strictEqual(badJump.status, 400);
      assert.strictEqual(badJump.json.error.code, "TRANSITION_NOT_ALLOWED");

      // Allowed chain: new -> contacted -> awaiting_payment -> rejected -> contacted -> expired -> contacted
      const chain = ["contacted", "awaiting_payment", "rejected", "contacted", "expired", "contacted"];
      let ver = 0;
      for (const nextStatus of chain) {
        const r = await apiReq(`${baseUrl}/api/admin/requests/ARC-OLD001`, {
          method: "PATCH",
          body: { status: nextStatus, note: `Moved to ${nextStatus}`, expectedVersion: ver },
          origin: baseUrl,
          cookie: adminCookie,
        });
        assert.strictEqual(r.status, 200);
        assert.strictEqual(r.json.item.status, nextStatus);
        ver = r.json.item.stateVersion;
        assert.strictEqual(r.json.item.history[r.json.item.history.length - 1].by, ownerRec.id);
      }

      // Stale expectedVersion -> 409 CONFLICT
      const conflictRes = await apiReq(`${baseUrl}/api/admin/requests/ARC-OLD001`, {
        method: "PATCH",
        body: { note: "stale", expectedVersion: 0 },
        origin: baseUrl,
        cookie: adminCookie,
      });
      assert.strictEqual(conflictRes.status, 409);
      assert.strictEqual(conflictRes.json.error.code, "CONFLICT");
      results.push("PASS: allowed/disallowed transitions, note limit, 409 conflict, wrong Origin, and history");
    }

    // 4. Templates reject unknown placeholders; valid templates save
    {
      const badTpl = await apiReq(`${baseUrl}/api/admin/requests/templates`, {
        method: "PUT",
        body: { templates: [{ id: "bad", title: "Bad", body: "Hello {{secretKey}}" }] },
        origin: baseUrl,
        cookie: adminCookie,
      });
      assert.strictEqual(badTpl.status, 400);
      assert.strictEqual(badTpl.json.error.code, "VALIDATION");

      const okTpl = await apiReq(`${baseUrl}/api/admin/requests/templates`, {
        method: "PUT",
        body: {
          templates: [
            { id: "first-reply", title: "First reply", body: "Hi {{name}}, ref {{reference}} for {{plan}} ({{currency}} {{price}})." },
          ],
        },
        origin: baseUrl,
        cookie: adminCookie,
      });
      assert.strictEqual(okTpl.status, 200);
      results.push("PASS: templates reject unknown placeholders and save valid templates");
    }

    // 5. Audit lines exist without contact values or notes
    {
      const entries = readAllRequestsSync(auditFile);
      assert.ok(entries.some((e) => e.action === "request.update" && e.meta?.reference === "ARC-OLD001"));
      const rawAudit = fs.readFileSync(auditFile, "utf8");
      assert.ok(!rawAudit.includes("overdue#1111"), "Audit must not contain contact values");
      assert.ok(!rawAudit.includes("Moved to contacted"), "Audit must not contain note text");
      results.push("PASS: audit entries logged without contact values or notes");
    }

    // 6. Private files return 404 and no /api/public route returns template text
    {
      assert.strictEqual((await fetch(`${realBaseUrl}/data/private/request-state.json`)).status, 404);
      assert.strictEqual((await fetch(`${realBaseUrl}/data/private/reply-templates.json`)).status, 404);
      assert.strictEqual((await fetch(`${realBaseUrl}/api/public/reply-templates`)).status, 404);
      results.push("PASS: private state/templates files and public template route return 404");
    }

    // 6b. Cleanup endpoint previews count and deletes only unlinked rejected/expired requests
    {
      const dry = await apiReq(`${baseUrl}/api/admin/requests/cleanup`, {
        method: "POST",
        body: { olderThanDays: "all", dryRun: true },
        origin: baseUrl,
        cookie: adminCookie,
      });
      assert.strictEqual(dry.status, 200);
      assert.strictEqual(typeof dry.json.count, "number");
      const exec = await apiReq(`${baseUrl}/api/admin/requests/cleanup`, {
        method: "POST",
        body: { olderThanDays: "all", dryRun: false },
        origin: baseUrl,
        cookie: adminCookie,
      });
      assert.strictEqual(exec.status, 200);
      assert.strictEqual(exec.json.deletedCount, dry.json.count);
      results.push("PASS: POST /api/admin/requests/cleanup previews and deletes unlinked rejected/expired requests");
    }

    // 7. Browser test: XSS name renders as plain text, keyboard-only detail open/close, zero console errors, zero overflow at 375px
    const cdpPort = 9310 + Math.floor(Math.random() * 40);
    const chrome = spawn(
      CHROME_PATH,
      [
        "--headless=new",
        "--disable-gpu",
        `--remote-debugging-port=${cdpPort}`,
        `--user-data-dir=${userDataDir}`,
        "--no-first-run",
        "--no-default-browser-check",
        "about:blank",
      ],
      { stdio: "ignore" }
    );
    try {
      const wsUrl = await getWsUrl(cdpPort);
      const cdp = await createCdp(wsUrl);
      await cdp.send("Page.enable");
      await cdp.send("Runtime.enable");
      await cdp.send("Log.enable");

      const evalJs = async (expression) => {
        const res = await cdp.send("Runtime.evaluate", {
          expression,
          awaitPromise: true,
          returnByValue: true,
        });
        if (res.exceptionDetails) throw new Error(res.exceptionDetails.text || "Eval error");
        return res.result?.value;
      };
      const pressKey = async (key, code, keyCode, charText = "") => {
        await cdp.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key, code, windowsVirtualKeyCode: keyCode });
        if (charText) await cdp.send("Input.dispatchKeyEvent", { type: "char", text: charText, unmodifiedText: charText });
        await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode: keyCode });
      };

      // Log in via browser
      await cdp.send("Page.navigate", { url: `${baseUrl}/admin/login.html` });
      await new Promise((r) => setTimeout(r, 300));
      await evalJs(`(() => {
        document.getElementById('loginEmail').value = ${JSON.stringify(ownerEmail)};
        document.getElementById('loginPassword').value = ${JSON.stringify(ownerPass)};
        document.getElementById('loginForm').dispatchEvent(new Event('submit', { cancelable: true }));
      })()`);
      await new Promise((r) => setTimeout(r, 450));

      await cdp.send("Page.navigate", { url: `${baseUrl}/admin/requests.html` });
      await new Promise((r) => setTimeout(r, 500));

      // Verify 375px zero horizontal page scroll
      await cdp.send("Emulation.setDeviceMetricsOverride", { width: 375, height: 812, deviceScaleFactor: 2, mobile: true });
      await new Promise((r) => setTimeout(r, 150));
      assert.strictEqual(await evalJs("document.documentElement.scrollWidth > document.documentElement.clientWidth"), false);

      // Verify XSS name is plain text (zero <img> tags inside table)
      const xssCheck = await evalJs(`(() => ({
        imgCount: document.querySelectorAll('#requestsTableBody img').length,
        hasPlainText: document.getElementById('requestsTableBody').textContent.includes('<img src=x onerror=alert(1)>'),
      }))()`);
      assert.strictEqual(xssCheck.imgCount, 0);
      assert.strictEqual(xssCheck.hasPlainText, true);

      // Keyboard-only: focus ARC-XSS003 button, press Enter to open detail, verify Escape closes and restores focus
      await evalJs("Array.from(document.querySelectorAll('#requestsTableBody button')).find(b => b.textContent === 'ARC-XSS003').focus()");
      await pressKey("Enter", "Enter", 13, "\r");
      await new Promise((r) => setTimeout(r, 350));
      assert.strictEqual(await evalJs("!document.getElementById('detailPanel').hidden"), true);
      assert.strictEqual(await evalJs("document.querySelectorAll('#detailPanel img').length"), 0);

      await pressKey("Escape", "Escape", 27);
      await new Promise((r) => setTimeout(r, 150));
      assert.strictEqual(await evalJs("document.getElementById('detailPanel').hidden"), true);
      assert.strictEqual(await evalJs("document.activeElement?.textContent"), "ARC-XSS003");

      assert.strictEqual(cdp.consoleErrors.length, 0, `Console errors: ${cdp.consoleErrors.join("; ")}`);
      results.push("PASS: browser XSS plain-text, keyboard Enter/Escape, 375px layout, and zero console errors");
      cdp.close();
    } finally {
      chrome.kill();
      await new Promise((r) => setTimeout(r, 200));
    }

    console.log(results.join("\n"));
    console.log(`\nAll ${results.length} admin requests tests passed.`);
  } finally {
    await new Promise((res) => server.close(res));
    await new Promise((res) => realSrv.close(res));
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // Ignore Windows Chrome lockfile cleanup
    }
  }
}

run().catch((err) => {
  console.error("TEST FAILED:", err);
  process.exit(1);
});
