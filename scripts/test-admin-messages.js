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
const { verifyAdminSession, requireAdminSession } = require("../lib/adminSession");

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
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "arcteryx-msg-inbox-"));
  const staffFile = path.join(tmpDir, "staff.json");
  const auditFile = path.join(tmpDir, "audit.jsonl");
  const requestsFile = path.join(tmpDir, "requests.jsonl");
  const reqStateFile = path.join(tmpDir, "request-state.json");
  const templatesFile = path.join(tmpDir, "reply-templates.json");
  const messagesFile = path.join(tmpDir, "contact.jsonl");
  const msgStateFile = path.join(tmpDir, "contact-state.json");
  const userDataDir = path.join(tmpDir, "chrome-profile");

  const ownerEmail = "owner@arcteryx.test";
  const ownerPass = "Owner-Msg-Inbox-1234!";
  const secret = generateSecret();
  const owner = createStaffRecord({
    id: "stf_owner1",
    email: ownerEmail,
    name: "Owner",
    role: "owner",
    passwordHash: await hashPassword(ownerPass),
  });
  owner.totpEnabled = true;
  owner.totpSecret = secret;

  const noPermEmail = "viewer@arcteryx.test";
  const noPermPass = "Viewer-Msg-Inbox-1234!";
  const noPermSecret = generateSecret();
  const noPermUser = createStaffRecord({
    id: "stf_noperm1",
    email: noPermEmail,
    name: "GuestRole",
    role: "guest",
    passwordHash: await hashPassword(noPermPass),
  });
  noPermUser.totpEnabled = true;
  noPermUser.totpSecret = noPermSecret;

  await writeStaff([owner, noPermUser], staffFile);

  const nowMs = Date.UTC(2026, 11, 6, 12, 0, 0);
  const oldTime = new Date(nowMs - 10 * 60 * 60 * 1000).toISOString();
  const recentTime = new Date(nowMs - 1 * 60 * 60 * 1000).toISOString();

  // Seed requests.jsonl with @everyone <@123>
  fs.writeFileSync(
    requestsFile,
    JSON.stringify({
      reference: "REQ-AT0001",
      createdAt: recentTime,
      name: "@everyone <@123>",
      contactMethod: "discord",
      contact: "pinguser#1234",
      country: "Nepal",
      planId: "iron",
      planName: "Iron",
      currency: "NPR",
      quotedPrice: 1100,
      software: "Paper",
      version: "1.21.4",
      serverName: "PingSMP",
      notes: "Testing mention escaping",
      ipHash: "secret-ip-hash-req",
    }) + "\n",
    "utf8"
  );

  // Seed contact.jsonl: regular message, XSS message, @everyone message, older abuse report, and 1 corrupt line
  const seedMessages = [
    {
      reference: "MSG-REG001",
      createdAt: oldTime,
      name: "Normal Sender",
      email: "sender1@example.com",
      category: "Billing",
      serverName: "SkyBlock",
      message: "Question about invoice #1.",
      ipHash: "secret-ip-hash-1",
    },
    {
      reference: "MSG-XSS001",
      createdAt: recentTime,
      name: "<img src=x onerror=alert(1)>",
      email: "xss@example.com",
      category: "Technical",
      serverName: "",
      message: "<script>alert(1)</script>\nSecond line of message.",
      ipHash: "secret-ip-hash-2",
    },
    {
      reference: "MSG-AT0001",
      createdAt: recentTime,
      name: "@everyone <@123>",
      email: "mention@example.com",
      category: "Sales question",
      serverName: "",
      message: "Hello team, testing mention escaping.",
      ipHash: "secret-ip-hash-3",
    },
    {
      reference: "MSG-ABUSE1",
      createdAt: oldTime,
      name: "Reporter One",
      email: "reporter@example.com",
      category: "Report abuse",
      serverName: "BadServer",
      message: "Reporting server abuse in detail.",
      ipHash: "secret-ip-hash-4",
    },
  ];
  fs.writeFileSync(
    messagesFile,
    seedMessages.map((m) => JSON.stringify(m)).join("\n") + "\n{corrupt-json-line\n",
    "utf8"
  );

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
    createAdminRequestsRouter({ isProd: false, requestsFile, stateFile: reqStateFile, templatesFile, auditFile })
  );
  app.use(
    "/api/admin/messages",
    requireAdminSession({ staffFile }),
    createAdminMessagesRouter({
      isProd: false,
      messagesFile,
      stateFile: msgStateFile,
      auditFile,
      nowFn: () => nowMs,
    })
  );
  app.use("/api/admin", requireAdminSession({ staffFile }), (req, res) => res.status(404).json({ error: "Not found" }));

  const PUBLIC_ADMIN_PATHS = new Set(["/login.html", "/2fa.html", "/2fa-setup.html"]);
  app.use("/admin", (req, res, next) => {
    if (
      req.path.endsWith(".css") ||
      req.path.endsWith(".js") ||
      req.path.endsWith(".svg") ||
      PUBLIC_ADMIN_PATHS.has(req.path)
    ) {
      return next();
    }
    const admin = verifyAdminSession(req, { staffFile });
    if (!admin) return res.redirect(302, "/admin/login.html");
    return next();
  });
  app.use("/admin", express.static(path.join(ROOT_DIR, "admin")));
  app.use(express.static(path.join(ROOT_DIR, "public")));

  const { server, baseUrl } = await startServer(app);
  const realApp = require("../server.js");
  const { server: realServer, baseUrl: realBaseUrl } = await startServer(realApp);

  const results = [];
  let chromeProc = null;
  let cdp = null;

  try {
    // 1. 401 without session
    {
      const r1 = await apiReq(`${baseUrl}/api/admin/messages`);
      assert.strictEqual(r1.status, 401);
      const r2 = await apiReq(`${baseUrl}/api/admin/messages/MSG-ABUSE1`);
      assert.strictEqual(r2.status, 401);
      results.push("PASS: 401 without session on /api/admin/messages");
    }

    // Login as owner
    const login1 = await apiReq(`${baseUrl}/api/admin/auth/login`, {
      method: "POST",
      body: { email: ownerEmail, password: ownerPass },
      origin: baseUrl,
    });
    assert.strictEqual(login1.status, 200);
    const pendingCookie = `arcteryx_admin_pending=${extractCookieValue(login1.setCookies, "arcteryx_admin_pending")}`;
    const step2 = await apiReq(`${baseUrl}/api/admin/auth/2fa/verify`, {
      method: "POST",
      body: { code: totpAt(secret) },
      origin: baseUrl,
      cookie: pendingCookie,
    });
    assert.strictEqual(step2.status, 200);
    const adminCookie = `arcteryx_admin=${extractCookieValue(step2.setCookies, "arcteryx_admin")}`;

    // Login as guest role (lacking messages.read / messages.write)
    const gLogin = await apiReq(`${baseUrl}/api/admin/auth/login`, {
      method: "POST",
      body: { email: noPermEmail, password: noPermPass },
      origin: baseUrl,
    });
    const gPending = `arcteryx_admin_pending=${extractCookieValue(gLogin.setCookies, "arcteryx_admin_pending")}`;
    const gStep2 = await apiReq(`${baseUrl}/api/admin/auth/2fa/verify`, {
      method: "POST",
      body: { code: totpAt(noPermSecret) },
      origin: baseUrl,
      cookie: gPending,
    });
    const guestCookie = `arcteryx_admin=${extractCookieValue(gStep2.setCookies, "arcteryx_admin")}`;

    // 2. Role lacking permission refused (403) + wrong Origin refused (403)
    {
      const rForbiddenRead = await apiReq(`${baseUrl}/api/admin/messages`, { cookie: guestCookie });
      assert.strictEqual(rForbiddenRead.status, 403);
      const rForbiddenWrite = await apiReq(`${baseUrl}/api/admin/messages/MSG-ABUSE1`, {
        method: "PATCH",
        body: { status: "in_progress", expectedVersion: 0 },
        origin: baseUrl,
        cookie: guestCookie,
      });
      assert.strictEqual(rForbiddenWrite.status, 403);

      const badOrigin = await apiReq(`${baseUrl}/api/admin/messages/MSG-ABUSE1`, {
        method: "PATCH",
        body: { status: "in_progress", expectedVersion: 0 },
        origin: "https://evil.example",
        cookie: adminCookie,
      });
      assert.strictEqual(badOrigin.status, 403);
      assert.strictEqual(badOrigin.json.error.code, "FORBIDDEN_ORIGIN");
      results.push("PASS: role lacking permission and wrong Origin refused");
    }

    // 3. List, abuse-first sort, filters, corruptCount, overdueReply, no ipHash
    {
      const list = await apiReq(`${baseUrl}/api/admin/messages`, { cookie: adminCookie });
      assert.strictEqual(list.status, 200);
      assert.strictEqual(list.json.corruptCount, 1);
      assert.strictEqual(list.json.counts.all, 4);
      assert.strictEqual(list.json.counts.new, 4);
      assert.strictEqual(list.json.openAbuseReports, 1);

      // Abuse report must sort first even though it is older
      assert.strictEqual(list.json.items[0].reference, "MSG-ABUSE1");
      assert.strictEqual(list.json.items[0].abuseReport, true);
      assert.strictEqual(list.json.items[0].overdueReply, true);

      // No ipHash leaked
      for (const item of list.json.items) {
        assert.strictEqual(item.ipHash, undefined);
      }

      const byCat = await apiReq(`${baseUrl}/api/admin/messages?category=Billing`, { cookie: adminCookie });
      assert.strictEqual(byCat.json.total, 1);
      assert.strictEqual(byCat.json.items[0].reference, "MSG-REG001");

      const byQ = await apiReq(`${baseUrl}/api/admin/messages?q=xss@example.com`, { cookie: adminCookie });
      assert.strictEqual(byQ.json.total, 1);
      assert.strictEqual(byQ.json.items[0].reference, "MSG-XSS001");

      results.push("PASS: abuse-first sorting, filters, corruptCount, overdueReply, and no ipHash");
    }

    // 4. Transitions, 409 conflict, note limit, history
    {
      const badMove = await apiReq(`${baseUrl}/api/admin/messages/MSG-REG001`, {
        method: "PATCH",
        body: { status: "bogus_status", expectedVersion: 0 },
        origin: baseUrl,
        cookie: adminCookie,
      });
      assert.strictEqual(badMove.status, 400);

      const longNote = await apiReq(`${baseUrl}/api/admin/messages/MSG-REG001`, {
        method: "PATCH",
        body: { note: "x".repeat(1001), expectedVersion: 0 },
        origin: baseUrl,
        cookie: adminCookie,
      });
      assert.strictEqual(longNote.status, 400);

      const p1 = await apiReq(`${baseUrl}/api/admin/messages/MSG-REG001`, {
        method: "PATCH",
        body: { status: "in_progress", note: "Investigating billing query", expectedVersion: 0 },
        origin: baseUrl,
        cookie: adminCookie,
      });
      assert.strictEqual(p1.status, 200);
      assert.strictEqual(p1.json.item.stateVersion, 1);
      assert.strictEqual(p1.json.item.status, "in_progress");

      const stale = await apiReq(`${baseUrl}/api/admin/messages/MSG-REG001`, {
        method: "PATCH",
        body: { status: "answered", expectedVersion: 0 },
        origin: baseUrl,
        cookie: adminCookie,
      });
      assert.strictEqual(stale.status, 409);

      const p2 = await apiReq(`${baseUrl}/api/admin/messages/MSG-REG001`, {
        method: "PATCH",
        body: { status: "answered", expectedVersion: 1 },
        origin: baseUrl,
        cookie: adminCookie,
      });
      assert.strictEqual(p2.status, 200);
      assert.strictEqual(p2.json.item.status, "answered");

      // answered -> spam is disallowed
      const answeredToSpam = await apiReq(`${baseUrl}/api/admin/messages/MSG-REG001`, {
        method: "PATCH",
        body: { status: "spam", expectedVersion: 2 },
        origin: baseUrl,
        cookie: adminCookie,
      });
      assert.strictEqual(answeredToSpam.status, 400);

      const p3 = await apiReq(`${baseUrl}/api/admin/messages/MSG-REG001`, {
        method: "PATCH",
        body: { status: "closed", expectedVersion: 2 },
        origin: baseUrl,
        cookie: adminCookie,
      });
      assert.strictEqual(p3.status, 200);
      assert.strictEqual(p3.json.item.status, "closed");

      const reopen = await apiReq(`${baseUrl}/api/admin/messages/MSG-REG001`, {
        method: "PATCH",
        body: { status: "in_progress", expectedVersion: 3 },
        origin: baseUrl,
        cookie: adminCookie,
      });
      assert.strictEqual(reopen.status, 200);
      assert.strictEqual(reopen.json.item.history.length, 4);

      results.push("PASS: state transitions, note limit, 409 conflict, and history");
    }

    // 5. Audit entries without email, notes, or message text
    {
      const detail = await apiReq(`${baseUrl}/api/admin/messages/MSG-XSS001`, { cookie: adminCookie });
      assert.strictEqual(detail.status, 200);

      const auditRaw = fs.readFileSync(auditFile, "utf8");
      const lines = auditRaw.trim().split(/\r?\n/).map((l) => JSON.parse(l));
      const viewEntry = lines.find((e) => e.action === "message.view");
      const updEntry = lines.find((e) => e.action === "message.update");
      assert.ok(viewEntry && viewEntry.meta.reference === "MSG-XSS001");
      assert.ok(updEntry && updEntry.meta.reference === "MSG-REG001");
      assert.ok(!auditRaw.includes("sender1@example.com"));
      assert.ok(!auditRaw.includes("Investigating billing query"));
      assert.ok(!auditRaw.includes("Second line of message"));
      results.push("PASS: audit entries logged without emails, notes, or message text");
    }

    // 6. Private files return 404
    {
      assert.strictEqual((await fetch(`${realBaseUrl}/data/private/contact-state.json`)).status, 404);
      assert.strictEqual((await fetch(`${realBaseUrl}/data/private/contact.jsonl`)).status, 404);
      results.push("PASS: private contact state and jsonl files return 404");
    }

    // 7. Browser test: XSS plain text, no mailto, Abuse report icon+text, @everyone escaping in messages & requests, keyboard nav, 375px
    const cdpPort = 9320 + Math.floor(Math.random() * 40);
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

    const cookieVal = adminCookie.split("=")[1];
    await cdp.send("Network.enable");
    await cdp.send("Network.setCookie", {
      name: "arcteryx_admin",
      value: cookieVal,
      domain: "127.0.0.1",
      path: "/",
      httpOnly: true,
      sameSite: "Strict",
    });

    await cdp.send("Page.navigate", { url: `${baseUrl}/admin/messages.html` });
    await new Promise((r) => setTimeout(r, 700));

    // Check XSS rendered as plain text, abuse badge present, no mailto links
    const checkPage = await cdp.send("Runtime.evaluate", {
      expression: `(() => {
        const rows = Array.from(document.querySelectorAll('#messagesTableBody tr'));
        const hasAbuseBadge = !!document.querySelector('.abuse-badge') && document.body.innerText.includes('Abuse report');
        const hasMailto = !!document.querySelector('a[href^="mailto:"]');
        const imgCount = document.querySelectorAll('#messagesTableBody img, #detailPanel img').length;
        const scriptCount = document.querySelectorAll('#messagesTableBody script, #detailPanel script').length;
        return { rowCount: rows.length, hasAbuseBadge, hasMailto, imgCount, scriptCount };
      })()`,
      returnByValue: true,
    });
    assert.strictEqual(checkPage.result.value.hasAbuseBadge, true);
    assert.strictEqual(checkPage.result.value.hasMailto, false);
    assert.strictEqual(checkPage.result.value.imgCount, 0);
    assert.strictEqual(checkPage.result.value.scriptCount, 0);

    // Open MSG-AT0001 via keyboard Enter and verify @everyone <@123> has zero-width space in reply preview
    await cdp.send("Runtime.evaluate", {
      expression: `(() => {
        const btn = Array.from(document.querySelectorAll('#messagesTableBody button')).find((b) => b.textContent === 'MSG-AT0001');
        btn.focus();
        btn.click();
      })()`,
    });
    await new Promise((r) => setTimeout(r, 400));

    const msgReplyVal = await cdp.send("Runtime.evaluate", {
      expression: `document.getElementById('replyPreviewText').value`,
      returnByValue: true,
    });
    assert.ok(msgReplyVal.result.value.includes("@\u200Beveryone <@\u200B123>"));

    // Close with Escape
    await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape" });
    await new Promise((r) => setTimeout(r, 200));
    const detailHiddenAfterEsc = await cdp.send("Runtime.evaluate", {
      expression: `document.getElementById('detailPanel').hidden`,
      returnByValue: true,
    });
    assert.strictEqual(detailHiddenAfterEsc.result.value, true);

    // Check 375px horizontal overflow on messages.html
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 375,
      height: 812,
      deviceScaleFactor: 1,
      mobile: true,
    });
    await new Promise((r) => setTimeout(r, 200));
    const overflow375 = await cdp.send("Runtime.evaluate", {
      expression: `document.documentElement.scrollWidth <= window.innerWidth`,
      returnByValue: true,
    });
    assert.strictEqual(overflow375.result.value, true);

    // Also verify requests.html escapes @everyone <@123> in reply preview
    await cdp.send("Page.navigate", { url: `${baseUrl}/admin/requests.html` });
    await new Promise((r) => setTimeout(r, 600));
    await cdp.send("Runtime.evaluate", {
      expression: `(() => {
        const btn = Array.from(document.querySelectorAll('#requestsTableBody button')).find((b) => b.textContent === 'REQ-AT0001');
        btn.click();
      })()`,
    });
    await new Promise((r) => setTimeout(r, 400));
    const reqReplyVal = await cdp.send("Runtime.evaluate", {
      expression: `document.getElementById('replyPreviewText').value`,
      returnByValue: true,
    });
    assert.ok(reqReplyVal.result.value.includes("@\u200Beveryone <@\u200B123>"));

    assert.strictEqual(cdp.consoleErrors.length, 0, `Console errors: ${cdp.consoleErrors.join("; ")}`);
    results.push("PASS: browser XSS plain-text, @everyone escaping in messages & requests, keyboard Escape, 375px layout, and zero console errors");

    for (const line of results) console.log(line);
    console.log(`\nAll ${results.length} admin messages tests passed.`);
  } finally {
    if (cdp) cdp.close();
    if (chromeProc) chromeProc.kill();
    server.close();
    realServer.close();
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
