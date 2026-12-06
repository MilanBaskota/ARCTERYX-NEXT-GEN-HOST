const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const { spawn } = require("child_process");
const express = require("express");
const helmet = require("helmet");
const cookieParser = require("cookie-parser");

const { runBackup, verifyBackupManifest, restoreBackup } = require("../lib/backup");
const { writeStaff, hashPassword, createStaffRecord } = require("../lib/staff");
const { totpAt, generateSecret } = require("../lib/totp");
const { createAdminAuthRouter } = require("../lib/adminAuthRoute");
const { createAdminRequestsRouter } = require("../lib/adminRequestsRoute");
const { createAdminMessagesRouter } = require("../lib/adminMessagesRoute");
const { createAdminBackupRouter } = require("../lib/adminBackupRoute");
const { requireAdminSession, verifyAdminSession } = require("../lib/adminSession");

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
  return { status: res.status, headers: res.headers, setCookies: getSetCookies(res), json, text };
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
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "arcteryx-bkp-"));
  const dataDir = path.join(tmpDir, "data");
  const privateDir = path.join(dataDir, "private");
  const backupsDir = path.join(tmpDir, "backups");
  fs.mkdirSync(privateDir, { recursive: true });

  const staffFile = path.join(privateDir, "staff.json");
  const auditFile = path.join(privateDir, "audit.jsonl");
  const userDataDir = path.join(tmpDir, "chrome-profile");

  fs.writeFileSync(path.join(dataDir, "faq.json"), JSON.stringify([{ id: "q1", question: "Q", answer: "A" }]), "utf8");
  fs.writeFileSync(path.join(privateDir, "payments.json"), JSON.stringify([{ id: "PAY-000001", amountMinor: 1000 }]), "utf8");

  const ownerEmail = "owner@arcteryx.test";
  const ownerPass = "Owner-Bkp-1234!";
  const secret = generateSecret();
  const owner = createStaffRecord({ email: ownerEmail, passwordHash: await hashPassword(ownerPass), role: "owner" });
  owner.totpEnabled = true;
  owner.totpSecret = secret;

  const guestEmail = "guest@arcteryx.test";
  const guestPass = "Guest-Bkp-1234!";
  const guestSecret = generateSecret();
  const guest = createStaffRecord({ email: guestEmail, passwordHash: await hashPassword(guestPass), role: "guest" });
  guest.totpEnabled = true;
  guest.totpSecret = guestSecret;
  await writeStaff([owner, guest], staffFile);

  const results = [];

  // 1. Backup manifest hashes, staff excluded by default, includeStaff option, tamper detection, restore round trip
  {
    const b1 = runBackup({ dataDir, privateDir, backupsDir, includeStaff: false, nowMs: Date.UTC(2026, 11, 6, 10, 0, 0) });
    assert.strictEqual(verifyBackupManifest(b1.targetDir).ok, true);
    assert.strictEqual(fs.existsSync(path.join(b1.targetDir, "data", "private", "staff.json")), false);
    assert.strictEqual(fs.existsSync(path.join(b1.targetDir, "data", "faq.json")), true);

    const b2 = runBackup({ dataDir, privateDir, backupsDir, includeStaff: true, nowMs: Date.UTC(2026, 11, 6, 10, 0, 5) });
    assert.strictEqual(fs.existsSync(path.join(b2.targetDir, "data", "private", "staff.json")), true);

    // Mutate live files, then restore b1 -> original contents return
    fs.writeFileSync(path.join(dataDir, "faq.json"), "[]", "utf8");
    const rest = restoreBackup(b1.targetDir, { dataDir, privateDir });
    assert.strictEqual(rest.ok, true);
    assert.ok(fs.readFileSync(path.join(dataDir, "faq.json"), "utf8").includes("q1"));

    // Tamper backup file -> verify fails and restore aborts before touching live file
    fs.writeFileSync(path.join(b1.targetDir, "data", "faq.json"), "[{\"tampered\":true}]", "utf8");
    const badVerify = verifyBackupManifest(b1.targetDir);
    assert.strictEqual(badVerify.ok, false);
    const badRestore = restoreBackup(b1.targetDir, { dataDir, privateDir });
    assert.strictEqual(badRestore.ok, false);
    assert.ok(fs.readFileSync(path.join(dataDir, "faq.json"), "utf8").includes("q1"));

    results.push("PASS: backup manifest SHA-256 verification, tamper rejection, restore round trip, and staff exclusion");
  }

  // 2. HTTP export endpoint: 401, 403, no-store, staff excluded, audited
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
    createAdminRequestsRouter({ isProd: false, requestsFile: path.join(privateDir, "requests.jsonl"), stateFile: path.join(privateDir, "request-state.json"), paymentsFile: path.join(privateDir, "payments.json"), auditFile })
  );
  app.use(
    "/api/admin/messages",
    requireAdminSession({ staffFile }),
    createAdminMessagesRouter({ isProd: false, messagesFile: path.join(privateDir, "contact.jsonl"), stateFile: path.join(privateDir, "contact-state.json"), auditFile })
  );
  app.use(
    "/api/admin/backup",
    requireAdminSession({ staffFile }),
    createAdminBackupRouter({ isProd: false, dataDir, privateDir, auditFile })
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
  let chromeProc = null;
  let cdp = null;

  try {
    assert.strictEqual((await apiReq(`${baseUrl}/api/admin/backup/export`)).status, 401);

    const l1 = await apiReq(`${baseUrl}/api/admin/auth/login`, { method: "POST", body: { email: ownerEmail, password: ownerPass }, origin: baseUrl });
    const s1 = await apiReq(`${baseUrl}/api/admin/auth/2fa/verify`, {
      method: "POST",
      body: { code: totpAt(secret) },
      origin: baseUrl,
      cookie: `arcteryx_admin_pending=${extractCookieValue(l1.setCookies, "arcteryx_admin_pending")}`,
    });
    const ownerCookie = `arcteryx_admin=${extractCookieValue(s1.setCookies, "arcteryx_admin")}`;

    const l2 = await apiReq(`${baseUrl}/api/admin/auth/login`, { method: "POST", body: { email: guestEmail, password: guestPass }, origin: baseUrl });
    const s2 = await apiReq(`${baseUrl}/api/admin/auth/2fa/verify`, {
      method: "POST",
      body: { code: totpAt(guestSecret) },
      origin: baseUrl,
      cookie: `arcteryx_admin_pending=${extractCookieValue(l2.setCookies, "arcteryx_admin_pending")}`,
    });
    const guestCookie = `arcteryx_admin=${extractCookieValue(s2.setCookies, "arcteryx_admin")}`;

    assert.strictEqual((await apiReq(`${baseUrl}/api/admin/backup/export`, { cookie: guestCookie })).status, 403);

    const exp = await apiReq(`${baseUrl}/api/admin/backup/export`, { cookie: ownerCookie });
    assert.strictEqual(exp.status, 200);
    assert.strictEqual(exp.headers.get("cache-control"), "no-store");
    assert.strictEqual(exp.json.staffExcluded, true);
    assert.strictEqual(exp.json.privateData["staff.json"], undefined);
    assert.ok(exp.json.publicData["faq.json"]);
    assert.ok(exp.json.privateData["payments.json"]);

    const auditRaw = fs.readFileSync(auditFile, "utf8");
    assert.ok(auditRaw.includes("backup.export"));
    results.push("PASS: /api/admin/backup/export enforces auth/permissions, no-store, excludes staff, and logs audit");

    // 3. Browser check on admin/backup.html
    const cdpPort = 9370 + Math.floor(Math.random() * 40);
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

    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 375, height: 812, deviceScaleFactor: 1, mobile: true });
    await cdp.send("Page.navigate", { url: `${baseUrl}/admin/backup.html` });
    await new Promise((r) => setTimeout(r, 500));
    const ui = await cdp.send("Runtime.evaluate", {
      expression: `(() => ({
        noOverflow: document.documentElement.scrollWidth <= window.innerWidth,
        lastExport: document.getElementById('lastExportText').textContent
      }))()`,
      returnByValue: true,
    });
    assert.strictEqual(ui.result.value.noOverflow, true);
    assert.ok(ui.result.value.lastExport.startsWith("Last export:"));
    assert.strictEqual(cdp.consoleErrors.length, 0, `Console errors: ${cdp.consoleErrors.join("; ")}`);
    results.push("PASS: browser backup.html renders at 375px with zero console errors");

    for (const line of results) console.log(line);
    console.log(`\nAll ${results.length} backup tests passed.`);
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
