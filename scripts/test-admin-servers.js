const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const { spawn } = require("child_process");
const express = require("express");
const helmet = require("helmet");
const cookieParser = require("cookie-parser");

const { addMonthsClamped } = require("../lib/dates");
const { computeRenewalFlags } = require("../lib/serverStore");
const { writeStaff, hashPassword, createStaffRecord } = require("../lib/staff");
const { totpAt, generateSecret } = require("../lib/totp");
const { createAdminAuthRouter } = require("../lib/adminAuthRoute");
const { createAdminRequestsRouter } = require("../lib/adminRequestsRoute");
const { createAdminMessagesRouter } = require("../lib/adminMessagesRoute");
const { createAdminPaymentsRouter } = require("../lib/adminPaymentsRoute");
const { createAdminCustomersRouter } = require("../lib/adminCustomersRoute");
const { createAdminServersRouter } = require("../lib/adminServersRoute");
const { createAdminCapacityRouter } = require("../lib/adminCapacityRoute");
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
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "arcteryx-srv-"));
  const staffFile = path.join(tmpDir, "staff.json");
  const auditFile = path.join(tmpDir, "audit.jsonl");
  const requestsFile = path.join(tmpDir, "requests.jsonl");
  const reqStateFile = path.join(tmpDir, "request-state.json");
  const paymentsFile = path.join(tmpDir, "payments.json");
  const customersFile = path.join(tmpDir, "customers.json");
  const serversFile = path.join(tmpDir, "servers.json");
  const capacityFile = path.join(tmpDir, "capacity.json");
  const plansFile = path.join(tmpDir, "plans.json");
  const userDataDir = path.join(tmpDir, "chrome-profile");

  const results = [];

  // 1. Renewal math & grace/delete rules with fake clock
  {
    assert.strictEqual(addMonthsClamped("2024-01-31", 1), "2024-02-29");
    assert.strictEqual(addMonthsClamped("2026-01-31", 1), "2026-02-28");
    assert.strictEqual(addMonthsClamped("2026-03-31", 1), "2026-04-30");

    const activeOnGrace = computeRenewalFlags({ status: "active", renewsOn: "2026-12-01" }, "2026-12-04");
    assert.strictEqual(activeOnGrace.graceEnds, "2026-12-04");
    assert.strictEqual(activeOnGrace.overdue, true);
    assert.strictEqual(activeOnGrace.suspendDue, false);

    const activePastGrace = computeRenewalFlags({ status: "active", renewsOn: "2026-12-01" }, "2026-12-05");
    assert.strictEqual(activePastGrace.suspendDue, true);

    const termBefore7 = computeRenewalFlags({ status: "terminated", terminatedOn: "2026-12-01", renewsOn: "2026-12-01" }, "2026-12-07");
    assert.strictEqual(termBefore7.deleteDue, false);
    const termAt7 = computeRenewalFlags({ status: "terminated", terminatedOn: "2026-12-01", renewsOn: "2026-12-01" }, "2026-12-08");
    assert.strictEqual(termAt7.deleteDue, true);
    results.push("PASS: renewal month clamping (Jan 31, Feb 29, month ends) and grace/delete rules");
  }

  fs.writeFileSync(
    plansFile,
    JSON.stringify([
      { id: "wood", name: "Wood", ramGb: 2, storageGb: 10, vCores: 1 },
      { id: "iron", name: "Iron", ramGb: 4, storageGb: 25, vCores: 2 },
    ]),
    "utf8"
  );
  // Capacity = 4096 MB (enough for ONE Iron 4096 MB server, NOT two!)
  fs.writeFileSync(capacityFile, JSON.stringify({ sellableMB: 4096 }), "utf8");

  const ownerEmail = "owner@arcteryx.test";
  const ownerPass = "Owner-Srv-1234!";
  const secret = generateSecret();
  const owner = createStaffRecord({ email: ownerEmail, passwordHash: await hashPassword(ownerPass), role: "owner" });
  owner.totpEnabled = true;
  owner.totpSecret = secret;

  const guestEmail = "guest@arcteryx.test";
  const guestPass = "Guest-Srv-1234!";
  const guestSecret = generateSecret();
  const guest = createStaffRecord({ email: guestEmail, passwordHash: await hashPassword(guestPass), role: "guest" });
  guest.totpEnabled = true;
  guest.totpSecret = guestSecret;
  await writeStaff([owner, guest], staffFile);

  const nowMs = Date.UTC(2026, 11, 6, 6, 0, 0);
  const reqIso = new Date(nowMs - 3600 * 1000).toISOString();

  // Two paid requests with same contact (different casing) to test customer deduplication + capacity race
  fs.writeFileSync(
    requestsFile,
    [
      JSON.stringify({
        reference: "REQ-SRV001",
        createdAt: reqIso,
        name: "<img src=x onerror=alert(1)>",
        contactMethod: "Discord",
        contact: "PlayerOne#1234",
        country: "Nepal",
        planId: "iron",
        planName: "Iron",
        currency: "NPR",
        quotedPrice: 1100,
        software: "Paper",
        version: "1.21.4",
        serverName: "AlphaSMP",
      }),
      JSON.stringify({
        reference: "REQ-SRV002",
        createdAt: reqIso,
        name: "Player One",
        contactMethod: "discord",
        contact: " playerone#1234 ",
        country: "Nepal",
        planId: "iron",
        planName: "Iron",
        currency: "NPR",
        quotedPrice: 1100,
        software: "Paper",
        version: "1.21.4",
        serverName: "BetaSMP",
      }),
    ].join("\n") + "\n",
    "utf8"
  );
  fs.writeFileSync(
    reqStateFile,
    JSON.stringify({
      "REQ-SRV001": { status: "paid", updatedAt: reqIso, version: 3, history: [], notes: [] },
      "REQ-SRV002": { status: "paid", updatedAt: reqIso, version: 3, history: [], notes: [] },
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
    createAdminRequestsRouter({
      isProd: false,
      requestsFile,
      stateFile: reqStateFile,
      paymentsFile,
      customersFile,
      serversFile,
      capacityFile,
      plansFile,
      auditFile,
      nowFn: () => nowMs,
    })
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
      serversFile,
      auditFile,
      nowFn: () => nowMs,
    })
  );
  app.use(
    "/api/admin/customers",
    requireAdminSession({ staffFile }),
    createAdminCustomersRouter({ isProd: false, customersFile, requestsFile, reqStateFile, serversFile, paymentsFile, auditFile, nowFn: () => nowMs })
  );
  app.use(
    "/api/admin/servers",
    requireAdminSession({ staffFile }),
    createAdminServersRouter({ isProd: false, serversFile, auditFile, nowFn: () => nowMs })
  );
  app.use(
    "/api/admin/capacity",
    requireAdminSession({ staffFile }),
    createAdminCapacityRouter({ isProd: false, serversFile, capacityFile, auditFile })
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
    // 2. 401/403/Origin
    assert.strictEqual((await apiReq(`${baseUrl}/api/admin/servers`)).status, 401);
    assert.strictEqual((await apiReq(`${baseUrl}/api/admin/customers`)).status, 401);
    assert.strictEqual((await apiReq(`${baseUrl}/api/admin/capacity`)).status, 401);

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

    assert.strictEqual((await apiReq(`${baseUrl}/api/admin/servers`, { cookie: guestCookie })).status, 403);
    assert.strictEqual(
      (await apiReq(`${baseUrl}/api/admin/capacity`, { method: "PUT", body: { sellableMB: 8192 }, origin: "https://evil.example", cookie: ownerCookie })).status,
      403
    );
    results.push("PASS: 401 without session, 403 without permission, and wrong Origin refused");

    // 3. Simultaneous creates near capacity -> exactly one 200 and one 409 OUT_OF_CAPACITY
    {
      const [c1, c2] = await Promise.all([
        apiReq(`${baseUrl}/api/admin/requests/REQ-SRV001`, {
          method: "PATCH",
          body: { status: "server_created", expectedVersion: 3, server: { panelServerId: "p-1" } },
          origin: baseUrl,
          cookie: ownerCookie,
        }),
        apiReq(`${baseUrl}/api/admin/requests/REQ-SRV002`, {
          method: "PATCH",
          body: { status: "server_created", expectedVersion: 3, server: { panelServerId: "p-2" } },
          origin: baseUrl,
          cookie: ownerCookie,
        }),
      ]);
      const codes = [c1.status, c2.status].sort((a, b) => a - b);
      assert.deepStrictEqual(codes, [200, 409]);
      const loser = c1.status === 409 ? c1 : c2;
      assert.strictEqual(loser.json.error.code, "OUT_OF_CAPACITY");

      // Idempotent creation on winner
      const winnerRef = c1.status === 200 ? "REQ-SRV001" : "REQ-SRV002";
      const winnerSrvId = (c1.status === 200 ? c1 : c2).json.server.id;
      const idem = await apiReq(`${baseUrl}/api/admin/requests/${winnerRef}`, {
        method: "PATCH",
        body: { status: "server_created", expectedVersion: 4, server: { panelServerId: "p-new" } },
        origin: baseUrl,
        cookie: ownerCookie,
      });
      assert.strictEqual(idem.status, 200);
      assert.strictEqual(idem.json.server.id, winnerSrvId);

      // Override capacity on loser -> succeeds and deduplicates customer
      const loserRef = c1.status === 409 ? "REQ-SRV001" : "REQ-SRV002";
      const overrideRes = await apiReq(`${baseUrl}/api/admin/requests/${loserRef}`, {
        method: "PATCH",
        body: {
          status: "server_created",
          expectedVersion: 3,
          server: { panelServerId: "p-2", renewsOn: "2027-01-31" },
          overrideCapacityReason: "Temporary migration headroom approved by owner",
        },
        origin: baseUrl,
        cookie: ownerCookie,
      });
      assert.strictEqual(overrideRes.status, 200);

      const custs = await apiReq(`${baseUrl}/api/admin/customers`, { cookie: ownerCookie });
      assert.strictEqual(custs.json.total, 1, "Expected customer deduplication to yield 1 customer");
      assert.strictEqual(custs.json.items[0].requestReferences.length, 2);

      results.push("PASS: simultaneous creates near capacity (1 wins, 1 409), idempotent creation, and customer deduplication");
    }

    // 4. Server transitions & renewal payment
    {
      const srvs = await apiReq(`${baseUrl}/api/admin/servers`, { cookie: ownerCookie });
      const srv = srvs.json.items.find((s) => s.renewsOn === "2027-01-31");
      assert.ok(srv);

      // Suspend
      const susp = await apiReq(`${baseUrl}/api/admin/servers/${srv.id}`, {
        method: "PATCH",
        body: { status: "suspended", expectedVersion: srv.version },
        origin: baseUrl,
        cookie: ownerCookie,
      });
      assert.strictEqual(susp.status, 200);
      assert.strictEqual(susp.json.server.status, "suspended");

      // Renewal payment WITHOUT reactivateServer -> advances renewsOn (2027-01-31 -> 2027-02-28) but stays suspended
      const renPay1 = await apiReq(`${baseUrl}/api/admin/payments`, {
        method: "POST",
        body: {
          kind: "payment",
          requestReference: srv.requestReference,
          serverId: srv.id,
          currency: "NPR",
          amount: "1100",
          receivedOn: "2026-12-06",
          method: "eSewa",
          txnRef: "REN-1111-2222",
          verifiedInOwnAccount: true,
          reactivateServer: false,
        },
        origin: baseUrl,
        cookie: ownerCookie,
      });
      assert.strictEqual(renPay1.status, 201);
      assert.strictEqual(renPay1.json.renewedServer.renewsOn, "2027-02-28");
      assert.strictEqual(renPay1.json.renewedServer.status, "suspended");

      // Renewal payment WITH reactivateServer -> re-activates
      const renPay2 = await apiReq(`${baseUrl}/api/admin/payments`, {
        method: "POST",
        body: {
          kind: "payment",
          requestReference: srv.requestReference,
          serverId: srv.id,
          currency: "NPR",
          amount: "1100",
          receivedOn: "2026-12-06",
          method: "eSewa",
          txnRef: "REN-3333-4444",
          verifiedInOwnAccount: true,
          reactivateServer: true,
        },
        origin: baseUrl,
        cookie: ownerCookie,
      });
      assert.strictEqual(renPay2.status, 201);
      assert.strictEqual(renPay2.json.renewedServer.status, "active");

      // Terminate is final
      const term = await apiReq(`${baseUrl}/api/admin/servers/${srv.id}`, {
        method: "PATCH",
        body: { status: "terminated", expectedVersion: renPay2.json.renewedServer.version },
        origin: baseUrl,
        cookie: ownerCookie,
      });
      assert.strictEqual(term.status, 200);
      assert.strictEqual(term.json.server.terminatedOn, "2026-12-06");

      const afterTerm = await apiReq(`${baseUrl}/api/admin/servers/${srv.id}`, {
        method: "PATCH",
        body: { status: "active", expectedVersion: term.json.server.version },
        origin: baseUrl,
        cookie: ownerCookie,
      });
      assert.strictEqual(afterTerm.status, 400);

      results.push("PASS: server transitions, renewal payment advancement + optional reactivation, and final termination");
    }

    // 5. Private files return 404
    {
      for (const f of ["customers.json", "servers.json", "capacity.json"]) {
        assert.strictEqual((await fetch(`${realBaseUrl}/data/private/${f}`)).status, 404);
      }
      results.push("PASS: private customers.json, servers.json, capacity.json return 404");
    }

    // 6. Browser check for customers, servers, capacity, renewals
    const cdpPort = 9350 + Math.floor(Math.random() * 40);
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
    for (const pg of ["customers.html", "servers.html", "capacity.html", "renewals.html"]) {
      await cdp.send("Page.navigate", { url: `${baseUrl}/admin/${pg}` });
      await new Promise((r) => setTimeout(r, 500));
      const check = await cdp.send("Runtime.evaluate", {
        expression: `(() => ({
          noOverflow: document.documentElement.scrollWidth <= window.innerWidth,
          imgs: document.querySelectorAll('main img').length
        }))()`,
        returnByValue: true,
      });
      assert.strictEqual(check.result.value.noOverflow, true, `Overflow at 375px on ${pg}`);
      assert.strictEqual(check.result.value.imgs, 0, `Unexpected img on ${pg}`);
    }
    assert.strictEqual(cdp.consoleErrors.length, 0, `Console errors: ${cdp.consoleErrors.join("; ")}`);
    results.push("PASS: browser pages customers, servers, capacity, renewals render safely at 375px with zero console errors");

    for (const line of results) console.log(line);
    console.log(`\nAll ${results.length} admin servers tests passed.`);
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
