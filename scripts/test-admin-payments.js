const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const { spawn } = require("child_process");
const express = require("express");
const helmet = require("helmet");
const cookieParser = require("cookie-parser");

const { parseAmount, tryParseAmount, formatAmount } = require("../lib/money");
const { writeStaff, hashPassword, createStaffRecord } = require("../lib/staff");
const { totpAt, generateSecret } = require("../lib/totp");
const { createAdminAuthRouter } = require("../lib/adminAuthRoute");
const { createAdminRequestsRouter } = require("../lib/adminRequestsRoute");
const { createAdminMessagesRouter } = require("../lib/adminMessagesRoute");
const { createAdminPaymentsRouter } = require("../lib/adminPaymentsRoute");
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
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "arcteryx-pay-"));
  const staffFile = path.join(tmpDir, "staff.json");
  const auditFile = path.join(tmpDir, "audit.jsonl");
  const requestsFile = path.join(tmpDir, "requests.jsonl");
  const reqStateFile = path.join(tmpDir, "request-state.json");
  const paymentsFile = path.join(tmpDir, "payments.json");
  const userDataDir = path.join(tmpDir, "chrome-profile");

  const results = [];

  // 1. Money parsing
  {
    assert.strictEqual(parseAmount("1499"), 149900);
    assert.strictEqual(parseAmount("1499.5"), 149950);
    assert.strictEqual(parseAmount("1499.50"), 149950);
    assert.strictEqual(parseAmount("0.01"), 1);
    assert.strictEqual(parseAmount("10000000.00"), 1000000000);
    assert.strictEqual(formatAmount(149950, "NPR"), "NPR 1,499.50");

    for (const bad of ["1,499", "-5", "0", "0.00", "12.345", "1e3", "0x10", "10000000.01", ""]) {
      assert.strictEqual(tryParseAmount(bad).ok, false, `Expected parseAmount to reject: ${bad}`);
    }
    results.push("PASS: lib/money.js parseAmount accepts valid amounts and rejects invalid formats");
  }

  const ownerEmail = "owner@arcteryx.test";
  const ownerPass = "Owner-Pay-1234!";
  const secret = generateSecret();
  const owner = createStaffRecord({
    email: ownerEmail,
    passwordHash: await hashPassword(ownerPass),
    role: "owner",
  });
  owner.totpEnabled = true;
  owner.totpSecret = secret;

  const guestEmail = "guest@arcteryx.test";
  const guestPass = "Guest-Pay-1234!";
  const guestSecret = generateSecret();
  const guest = createStaffRecord({
    email: guestEmail,
    passwordHash: await hashPassword(guestPass),
    role: "guest",
  });
  guest.totpEnabled = true;
  guest.totpSecret = guestSecret;

  await writeStaff([owner, guest], staffFile);

  const nowMs = Date.UTC(2026, 11, 6, 6, 0, 0); // 2026-12-06 11:45 Kathmandu
  const reqIso = new Date(nowMs - 2 * 60 * 60 * 1000).toISOString();

  fs.writeFileSync(
    requestsFile,
    [
      JSON.stringify({
        reference: "REQ-PAY001",
        createdAt: reqIso,
        name: "Pay Customer",
        contactMethod: "Email",
        contact: "paycust@example.org",
        country: "Nepal",
        planId: "iron",
        planName: "Iron",
        currency: "NPR",
        quotedPrice: 1100,
        software: "Paper",
        version: "1.21.4",
        serverName: "PaySMP",
        notes: "",
      }),
      JSON.stringify({
        reference: "REQ-PAY002",
        createdAt: reqIso,
        name: "Shortfall Customer",
        contactMethod: "Email",
        contact: "shortcust@example.org",
        country: "India",
        planId: "stone",
        planName: "Stone",
        currency: "INR",
        quotedPrice: 549,
        software: "Paper",
        version: "1.21.4",
        serverName: "ShortSMP",
        notes: "",
      }),
    ].join("\n") + "\n",
    "utf8"
  );
  fs.writeFileSync(
    reqStateFile,
    JSON.stringify({
      "REQ-PAY001": { status: "awaiting_payment", updatedAt: reqIso, version: 2, history: [], notes: [] },
      "REQ-PAY002": { status: "awaiting_payment", updatedAt: reqIso, version: 2, history: [], notes: [] },
    }),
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
    createAdminRequestsRouter({ isProd: false, requestsFile, stateFile: reqStateFile, paymentsFile, auditFile })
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
      paymentsFile,
      requestsFile,
      reqStateFile,
      auditFile,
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
  const realApp = require("../server.js");
  const { server: realServer, baseUrl: realBaseUrl } = await startServer(realApp);

  let chromeProc = null;
  let cdp = null;

  try {
    // 2. 401 without session, 403 without permission, 403 wrong Origin
    assert.strictEqual((await apiReq(`${baseUrl}/api/admin/payments`)).status, 401);

    const l1 = await apiReq(`${baseUrl}/api/admin/auth/login`, {
      method: "POST",
      body: { email: ownerEmail, password: ownerPass },
      origin: baseUrl,
    });
    const s1 = await apiReq(`${baseUrl}/api/admin/auth/2fa/verify`, {
      method: "POST",
      body: { code: totpAt(secret) },
      origin: baseUrl,
      cookie: `arcteryx_admin_pending=${extractCookieValue(l1.setCookies, "arcteryx_admin_pending")}`,
    });
    const ownerCookie = `arcteryx_admin=${extractCookieValue(s1.setCookies, "arcteryx_admin")}`;

    const l2 = await apiReq(`${baseUrl}/api/admin/auth/login`, {
      method: "POST",
      body: { email: guestEmail, password: guestPass },
      origin: baseUrl,
    });
    const s2 = await apiReq(`${baseUrl}/api/admin/auth/2fa/verify`, {
      method: "POST",
      body: { code: totpAt(guestSecret) },
      origin: baseUrl,
      cookie: `arcteryx_admin_pending=${extractCookieValue(l2.setCookies, "arcteryx_admin_pending")}`,
    });
    const guestCookie = `arcteryx_admin=${extractCookieValue(s2.setCookies, "arcteryx_admin")}`;

    assert.strictEqual((await apiReq(`${baseUrl}/api/admin/payments`, { cookie: guestCookie })).status, 403);
    assert.strictEqual(
      (
        await apiReq(`${baseUrl}/api/admin/payments`, {
          method: "POST",
          body: {},
          origin: "https://evil.example",
          cookie: ownerCookie,
        })
      ).status,
      403
    );
    results.push("PASS: 401 without session, 403 without permission, and wrong Origin refused");

    // 3. Verification checkbox, currency mismatch, future date, simultaneous creates, duplicate txnRefKey, idempotent clientKey
    {
      const unverified = await apiReq(`${baseUrl}/api/admin/payments`, {
        method: "POST",
        body: {
          kind: "payment",
          requestReference: "REQ-PAY001",
          currency: "NPR",
          amount: "1100",
          receivedOn: "2026-12-06",
          method: "eSewa",
          txnRef: "ESW-1234-ABCD",
          verifiedInOwnAccount: false,
        },
        origin: baseUrl,
        cookie: ownerCookie,
      });
      assert.strictEqual(unverified.status, 400);
      assert.ok(unverified.json.error.message.includes("Confirm the money is in your own account"));

      const badCur = await apiReq(`${baseUrl}/api/admin/payments`, {
        method: "POST",
        body: {
          kind: "payment",
          requestReference: "REQ-PAY001",
          currency: "INR",
          amount: "1100",
          receivedOn: "2026-12-06",
          method: "eSewa",
          txnRef: "ESW-1234-ABCD",
          verifiedInOwnAccount: true,
        },
        origin: baseUrl,
        cookie: ownerCookie,
      });
      assert.strictEqual(badCur.status, 400);

      // Two simultaneous creates with same txnRef -> 1 wins (201), 1 gets 409 DUPLICATE_REFERENCE
      const payloadA = {
        kind: "payment",
        requestReference: "REQ-PAY001",
        currency: "NPR",
        amount: "1100",
        receivedOn: "2026-12-06",
        method: "eSewa",
        txnRef: "ESW-9988-7766",
        verifiedInOwnAccount: true,
        clientKey: "ck-first-1",
      };
      const payloadB = { ...payloadA, clientKey: "ck-second-2" };
      const [rA, rB] = await Promise.all([
        apiReq(`${baseUrl}/api/admin/payments`, { method: "POST", body: payloadA, origin: baseUrl, cookie: ownerCookie }),
        apiReq(`${baseUrl}/api/admin/payments`, { method: "POST", body: payloadB, origin: baseUrl, cookie: ownerCookie }),
      ]);
      const statuses = [rA.status, rB.status].sort((a, b) => a - b);
      assert.deepStrictEqual(statuses, [201, 409]);

      // Case/dash/slash/dot-insensitive duplicate check
      const dupNormalized = await apiReq(`${baseUrl}/api/admin/payments`, {
        method: "POST",
        body: {
          ...payloadA,
          txnRef: "esw-9988/77.66",
          clientKey: "ck-norm-3",
        },
        origin: baseUrl,
        cookie: ownerCookie,
      });
      assert.strictEqual(dupNormalized.status, 409);
      assert.strictEqual(dupNormalized.json.error.code, "DUPLICATE_REFERENCE");
      assert.strictEqual(dupNormalized.json.error.existingId, "PAY-000001");

      // Idempotent clientKey returns same record
      const winningPayload = rA.status === 201 ? payloadA : payloadB;
      const idem = await apiReq(`${baseUrl}/api/admin/payments`, {
        method: "POST",
        body: winningPayload,
        origin: baseUrl,
        cookie: ownerCookie,
      });
      assert.strictEqual(idem.status, 200);
      assert.strictEqual(idem.json.idempotent, true);
      assert.strictEqual(idem.json.record.id, "PAY-000001");

      results.push("PASS: simultaneous creates, case/dash-insensitive duplicate txnRefKey, and idempotent clientKey");
    }

    // 4. Mark paid, shortfall rules, server_created still blocked, void & revert, duplicate against voided
    {
      // REQ-PAY001 has 1100 NPR recorded (matches 1100 quote) -> mark paid succeeds
      const markPaid1 = await apiReq(`${baseUrl}/api/admin/requests/REQ-PAY001`, {
        method: "PATCH",
        body: { status: "paid", expectedVersion: 2 },
        origin: baseUrl,
        cookie: ownerCookie,
      });
      assert.strictEqual(markPaid1.status, 200);
      assert.strictEqual(markPaid1.json.item.status, "paid");

      // server_created without body.server is rejected (400)
      const srvBlocked = await apiReq(`${baseUrl}/api/admin/requests/REQ-PAY001`, {
        method: "PATCH",
        body: { status: "server_created", expectedVersion: 3 },
        origin: baseUrl,
        cookie: ownerCookie,
      });
      assert.strictEqual(srvBlocked.status, 400);

      // Void PAY-000001 -> reverts REQ-PAY001 back to awaiting_payment
      const voidRes = await apiReq(`${baseUrl}/api/admin/payments/PAY-000001/void`, {
        method: "POST",
        body: { reason: "Reversed by bank due to wrong account" },
        origin: baseUrl,
        cookie: ownerCookie,
      });
      assert.strictEqual(voidRes.status, 200);
      assert.strictEqual(voidRes.json.record.status, "voided");
      assert.strictEqual(voidRes.json.requestReverted, true);

      const reqAfterVoid = await apiReq(`${baseUrl}/api/admin/requests/REQ-PAY001`, { cookie: ownerCookie });
      assert.strictEqual(reqAfterVoid.json.item.status, "awaiting_payment");

      // Duplicate against voided record still returns 409
      const dupVoided = await apiReq(`${baseUrl}/api/admin/payments`, {
        method: "POST",
        body: {
          kind: "payment",
          requestReference: "REQ-PAY001",
          currency: "NPR",
          amount: "1100",
          receivedOn: "2026-12-06",
          method: "eSewa",
          txnRef: "ESW-9988-7766",
          verifiedInOwnAccount: true,
        },
        origin: baseUrl,
        cookie: ownerCookie,
      });
      assert.strictEqual(dupVoided.status, 409);

      // Shortfall on REQ-PAY002 (quote 549 INR, pay 400 INR -> soft warning + shortfall 400 unless acceptShortfall)
      const partPay = await apiReq(`${baseUrl}/api/admin/payments`, {
        method: "POST",
        body: {
          kind: "payment",
          requestReference: "REQ-PAY002",
          currency: "INR",
          amount: "400",
          receivedOn: "2026-12-06",
          method: "=CMD('calc')",
          txnRef: "UPI-4000-1111",
          note: "<img src=x onerror=alert(1)>",
          verifiedInOwnAccount: true,
        },
        origin: baseUrl,
        cookie: ownerCookie,
      });
      assert.strictEqual(partPay.status, 201);
      assert.ok(partPay.json.warnings.some((w) => w.includes("differs from the request quote")));

      const shortFail = await apiReq(`${baseUrl}/api/admin/requests/REQ-PAY002`, {
        method: "PATCH",
        body: { status: "paid", expectedVersion: 2 },
        origin: baseUrl,
        cookie: ownerCookie,
      });
      assert.strictEqual(shortFail.status, 400);
      assert.strictEqual(shortFail.json.error.code, "PAYMENT_SHORTFALL");
      assert.strictEqual(shortFail.json.error.shortfallMinor, 14900);

      const shortOk = await apiReq(`${baseUrl}/api/admin/requests/REQ-PAY002`, {
        method: "PATCH",
        body: {
          status: "paid",
          acceptShortfall: true,
          shortfallReason: "Applied promotional loyalty discount for first month",
          expectedVersion: 2,
        },
        origin: baseUrl,
        cookie: ownerCookie,
      });
      assert.strictEqual(shortOk.status, 200);
      assert.strictEqual(shortOk.json.item.status, "paid");

      results.push("PASS: shortfall rules, void revert, and duplicate against voided record");
    }

    // 5. CSV injection protection & audit contents & 404 private file
    {
      const csvRes = await apiReq(`${baseUrl}/api/admin/payments/export.csv`, { cookie: ownerCookie });
      assert.strictEqual(csvRes.status, 200);
      assert.ok(csvRes.text.includes("'=CMD('calc')"));

      const auditRaw = fs.readFileSync(auditFile, "utf8");
      assert.ok(auditRaw.includes("payment.create"));
      assert.ok(auditRaw.includes("payment.void"));
      assert.ok(auditRaw.includes("payment.export"));
      assert.ok(!auditRaw.includes("ESW-9988-7766"));
      assert.ok(auditRaw.includes("7766"));

      assert.strictEqual((await fetch(`${realBaseUrl}/data/private/payments.json`)).status, 404);
      results.push("PASS: CSV injection escaped, audit has last4 only, and private payments.json returns 404");
    }

    // 6. Browser test: payments.html XSS plain text, 375px layout, zero console errors
    const cdpPort = 9340 + Math.floor(Math.random() * 40);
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

    await cdp.send("Page.navigate", { url: `${baseUrl}/admin/payments.html` });
    await new Promise((r) => setTimeout(r, 700));

    const payUi = await cdp.send("Runtime.evaluate", {
      expression: `(() => {
        const rows = document.querySelectorAll('#paymentsTableBody tr').length;
        const imgs = document.querySelectorAll('#paymentsTableBody img').length;
        return { rows, imgs, text: document.body.innerText };
      })()`,
      returnByValue: true,
    });
    assert.strictEqual(payUi.result.value.rows, 2);
    assert.strictEqual(payUi.result.value.imgs, 0);
    assert.ok(payUi.result.value.text.includes("PAY-000001"));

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
    results.push("PASS: browser payments page XSS plain-text, 375px layout, and zero console errors");

    for (const line of results) console.log(line);
    console.log(`\nAll ${results.length} admin payments tests passed.`);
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
