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
const { createAdminCatalogRouter } = require("../lib/adminCatalogRoute");
const { createAdminRequestsRouter } = require("../lib/adminRequestsRoute");
const { createAdminMessagesRouter } = require("../lib/adminMessagesRoute");
const { createAdminDashboardRouter } = require("../lib/adminDashboardRoute");
const { createAdminPaymentsRouter } = require("../lib/adminPaymentsRoute");
const { createAdminCustomersRouter } = require("../lib/adminCustomersRoute");
const { createAdminServersRouter } = require("../lib/adminServersRoute");
const { createAdminCapacityRouter } = require("../lib/adminCapacityRoute");
const { createAdminContentRouter } = require("../lib/adminContentRoute");
const { createAdminBackupRouter } = require("../lib/adminBackupRoute");
const { createAdminStaffRouter } = require("../lib/adminStaffRoute");
const { createAdminAuditRouter } = require("../lib/adminAuditRoute");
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

async function loginWithPassword(baseUrl, email, password) {
  const l = await apiReq(`${baseUrl}/api/admin/auth/login`, {
    method: "POST",
    body: { email, password },
    origin: baseUrl,
  });
  assert.strictEqual(l.status, 200, `Login failed for ${email}: ${l.text}`);
  return `arcteryx_admin=${extractCookieValue(l.setCookies, "arcteryx_admin")}`;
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
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "arcteryx-roles-"));
  const dataDir = path.join(tmpDir, "data");
  const privateDir = path.join(dataDir, "private");
  fs.mkdirSync(privateDir, { recursive: true });

  const staffFile = path.join(privateDir, "staff.json");
  const auditFile = path.join(privateDir, "audit.jsonl");
  const requestsFile = path.join(privateDir, "requests.jsonl");
  const reqStateFile = path.join(privateDir, "request-state.json");
  const templatesFile = path.join(privateDir, "reply-templates.json");
  const messagesFile = path.join(privateDir, "contact.jsonl");
  const msgStateFile = path.join(privateDir, "contact-state.json");
  const paymentsFile = path.join(privateDir, "payments.json");
  const customersFile = path.join(privateDir, "customers.json");
  const serversFile = path.join(privateDir, "servers.json");
  const capacityFile = path.join(privateDir, "capacity.json");
  const userDataDir = path.join(tmpDir, "chrome-profile");

  fs.writeFileSync(path.join(dataDir, "plans.json"), JSON.stringify([{ id: "wood", name: "Wood", enabled: true, featured: false, ramGb: 2, vCores: 1, storageGb: 10, backups: 2, highlights: ["2 GB"], notes: "", prices: { NPR: 479, INR: 299 }, placeholder: false }]), "utf8");
  fs.writeFileSync(path.join(dataDir, "addons.json"), "[]", "utf8");
  fs.writeFileSync(path.join(dataDir, "faq.json"), "[]", "utf8");
  fs.writeFileSync(path.join(dataDir, "settings.json"), JSON.stringify({ brandName: "ARCTERYX", indexing: false }), "utf8");
  fs.writeFileSync(requestsFile, JSON.stringify({ reference: "REQ-R1", createdAt: new Date().toISOString(), name: "Test", contactMethod: "Email", contact: "t@e.com", planId: "wood", currency: "NPR", quotedPrice: 479 }) + "\n", "utf8");
  fs.writeFileSync(messagesFile, JSON.stringify({ reference: "MSG-R1", createdAt: new Date().toISOString(), name: "Test", email: "t@e.com", category: "Billing", message: "Hello world test" }) + "\n", "utf8");

  const roles = ["owner", "admin", "billing", "support", "viewer"];
  const creds = {};
  const staffRecords = [];
  for (const r of roles) {
    const email = `${r}@arcteryx.test`;
    const pass = `Pass-${r}-123456!`;
    const rec = createStaffRecord({ email, passwordHash: await hashPassword(pass), role: r });
    staffRecords.push(rec);
    creds[r] = { id: rec.id, email, pass };
  }
  await writeStaff(staffRecords, staffFile);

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
  app.use("/api/admin/catalog", requireAdminSession({ staffFile }), createAdminCatalogRouter({ isProd: false, dataDir, auditFile }));
  app.use("/api/admin/requests", requireAdminSession({ staffFile }), createAdminRequestsRouter({ isProd: false, requestsFile, stateFile: reqStateFile, templatesFile, paymentsFile, customersFile, serversFile, capacityFile, plansFile: path.join(dataDir, "plans.json"), auditFile }));
  app.use("/api/admin/messages", requireAdminSession({ staffFile }), createAdminMessagesRouter({ isProd: false, messagesFile, stateFile: msgStateFile, auditFile }));
  app.use("/api/admin/dashboard", requireAdminSession({ staffFile }), createAdminDashboardRouter({ isProd: false, requestsFile, reqStateFile, messagesFile, msgStateFile, dataDir, privateDir, auditFile, staffFile, paymentsFile, serversFile, capacityFile }));
  app.use("/api/admin/payments", requireAdminSession({ staffFile }), createAdminPaymentsRouter({ isProd: false, paymentsFile, requestsFile, reqStateFile, serversFile, auditFile }));
  app.use("/api/admin/customers", requireAdminSession({ staffFile }), createAdminCustomersRouter({ isProd: false, customersFile, requestsFile, reqStateFile, serversFile, paymentsFile, auditFile }));
  app.use("/api/admin/servers", requireAdminSession({ staffFile }), createAdminServersRouter({ isProd: false, serversFile, auditFile }));
  app.use("/api/admin/capacity", requireAdminSession({ staffFile }), createAdminCapacityRouter({ isProd: false, serversFile, capacityFile, auditFile }));
  app.use("/api/admin/content", requireAdminSession({ staffFile }), createAdminContentRouter({ isProd: false, dataDir, auditFile }));
  app.use("/api/admin/backup", requireAdminSession({ staffFile }), createAdminBackupRouter({ isProd: false, dataDir, privateDir, auditFile }));
  app.use("/api/admin/staff", requireAdminSession({ staffFile }), createAdminStaffRouter({ isProd: false, staffFile, auditFile }));
  app.use("/api/admin/audit", requireAdminSession({ staffFile }), createAdminAuditRouter({ isProd: false, auditFile, staffFile }));
  app.use("/api/admin", requireAdminSession({ staffFile }), (req, res) => res.status(404).json({ error: "Not found" }));

  const PUBLIC_ADMIN_PATHS = new Set(["/login.html"]);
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
    const cookies = {};
    for (const r of roles) {
      cookies[r] = await loginWithPassword(baseUrl, creds[r].email, creds[r].pass);
    }

    // 1. Table-driven permission matrix check across all 5 roles
    const matrix = [
      { name: "GET /dashboard", method: "GET", path: "/api/admin/dashboard", allow: ["owner", "admin", "billing", "support", "viewer"] },
      { name: "GET /requests", method: "GET", path: "/api/admin/requests", allow: ["owner", "admin", "billing", "support", "viewer"] },
      { name: "PATCH /requests (contacted)", method: "PATCH", path: "/api/admin/requests/REQ-R1", body: { status: "contacted", expectedVersion: 99 }, allow: ["owner", "admin", "support"] },
      { name: "PATCH /requests (paid)", method: "PATCH", path: "/api/admin/requests/REQ-R1", body: { status: "paid", expectedVersion: 99 }, allow: ["owner", "billing"] },
      { name: "PATCH /requests (server_created)", method: "PATCH", path: "/api/admin/requests/REQ-R1", body: { status: "server_created", expectedVersion: 99 }, allow: ["owner", "admin"] },
      { name: "GET /templates", method: "GET", path: "/api/admin/requests/templates", allow: ["owner", "admin", "support"] },
      { name: "PUT /templates", method: "PUT", path: "/api/admin/requests/templates", body: { templates: [] }, allow: ["owner", "admin"] },
      { name: "GET /messages", method: "GET", path: "/api/admin/messages", allow: ["owner", "admin", "support", "viewer"] },
      { name: "PATCH /messages", method: "PATCH", path: "/api/admin/messages/MSG-R1", body: { status: "in_progress", expectedVersion: 99 }, allow: ["owner", "admin", "support"] },
      { name: "GET /catalog/plans", method: "GET", path: "/api/admin/catalog/plans", allow: ["owner", "admin", "viewer"] },
      { name: "PUT /catalog/plans", method: "PUT", path: "/api/admin/catalog/plans/wood", body: {}, allow: ["owner", "admin"] },
      { name: "GET /payments", method: "GET", path: "/api/admin/payments", allow: ["owner", "billing"] },
      { name: "POST /payments", method: "POST", path: "/api/admin/payments", body: {}, allow: ["owner", "billing"] },
      { name: "POST /payments/void", method: "POST", path: "/api/admin/payments/PAY-000001/void", body: { reason: "1234567890" }, allow: ["owner"] },
      { name: "GET /payments/export.csv", method: "GET", path: "/api/admin/payments/export.csv", allow: ["owner", "billing"] },
      { name: "GET /customers", method: "GET", path: "/api/admin/customers", allow: ["owner", "admin", "billing", "support", "viewer"] },
      { name: "POST /customers", method: "POST", path: "/api/admin/customers", body: {}, allow: ["owner", "admin"] },
      { name: "GET /servers", method: "GET", path: "/api/admin/servers", allow: ["owner", "admin", "billing", "support", "viewer"] },
      { name: "PATCH /servers", method: "PATCH", path: "/api/admin/servers/SRV-1", body: { expectedVersion: 1 }, allow: ["owner", "admin"] },
      { name: "GET /capacity", method: "GET", path: "/api/admin/capacity", allow: ["owner", "admin", "viewer"] },
      { name: "PUT /capacity", method: "PUT", path: "/api/admin/capacity", body: { sellableMB: 18432 }, allow: ["owner"] },
      { name: "GET /content/faq", method: "GET", path: "/api/admin/content/faq", allow: ["owner", "admin"] },
      { name: "PUT /content/settings", method: "PUT", path: "/api/admin/content/settings", body: {}, allow: ["owner"] },
      { name: "GET /backup/export", method: "GET", path: "/api/admin/backup/export", allow: ["owner"] },
      { name: "GET /staff", method: "GET", path: "/api/admin/staff", allow: ["owner"] },
      { name: "GET /audit", method: "GET", path: "/api/admin/audit", allow: ["owner"] },
    ];

    for (const check of matrix) {
      for (const r of roles) {
        const res = await apiReq(`${baseUrl}${check.path}`, {
          method: check.method,
          body: check.body,
          origin: baseUrl,
          cookie: cookies[r],
        });
        const shouldAllow = check.allow.includes(r);
        if (shouldAllow) {
          assert.notStrictEqual(res.status, 403, `Expected ${r} to be ALLOWED on ${check.name}, got 403`);
          assert.notStrictEqual(res.status, 401, `Expected ${r} to be authenticated on ${check.name}, got 401`);
        } else {
          assert.strictEqual(res.status, 403, `Expected ${r} to be DENIED (403) on ${check.name}, got ${res.status}`);
        }
      }
    }

    // Dashboard money card visibility: billing sees payments, viewer does not
    const dashBilling = await apiReq(`${baseUrl}/api/admin/dashboard`, { cookie: cookies.billing });
    assert.strictEqual(dashBilling.json.payments.available, true);
    const dashViewer = await apiReq(`${baseUrl}/api/admin/dashboard`, { cookie: cookies.viewer });
    assert.strictEqual(dashViewer.json.payments.available, false);

    results.push("PASS: table-driven role permission matrix enforced across all admin routes");

    // 2. Staff lifecycle: create temp password (16+ chars), forced password change, self-demotion & last-owner protection, immediate disable
    {
      // Cannot create owner via API
      const badOwner = await apiReq(`${baseUrl}/api/admin/staff`, {
        method: "POST",
        body: { email: "newowner@arcteryx.test", role: "owner" },
        origin: baseUrl,
        cookie: cookies.owner,
      });
      assert.strictEqual(badOwner.status, 400);

      // Create support member with temp password
      const created = await apiReq(`${baseUrl}/api/admin/staff`, {
        method: "POST",
        body: { email: "newbie@arcteryx.test", role: "support" },
        origin: baseUrl,
        cookie: cookies.owner,
      });
      assert.strictEqual(created.status, 201);
      assert.ok(created.json.temporaryPassword.length >= 16);

      // Login with temp password -> full cookie issued, but blocked by PASSWORD_CHANGE_REQUIRED until password changed
      const lNew = await apiReq(`${baseUrl}/api/admin/auth/login`, {
        method: "POST",
        body: { email: "newbie@arcteryx.test", password: created.json.temporaryPassword },
        origin: baseUrl,
      });
      assert.strictEqual(lNew.status, 200);
      assert.strictEqual(lNew.json.mustChangePassword, true);
      const newCookie = `arcteryx_admin=${extractCookieValue(lNew.setCookies, "arcteryx_admin")}`;

      const meBefore = await apiReq(`${baseUrl}/api/admin/auth/me`, { cookie: newCookie });
      assert.strictEqual(meBefore.json.mustChangePassword, true);

      const blockedReq = await apiReq(`${baseUrl}/api/admin/requests`, { cookie: newCookie });
      assert.strictEqual(blockedReq.status, 403);
      assert.strictEqual(blockedReq.json.error.code, "PASSWORD_CHANGE_REQUIRED");

      // Change password -> now requests succeeds
      const chg = await apiReq(`${baseUrl}/api/admin/auth/change-password`, {
        method: "POST",
        body: { current: created.json.temporaryPassword, next: "BrandNewStrongPass-9876!" },
        origin: baseUrl,
        cookie: newCookie,
      });
      assert.strictEqual(chg.status, 200);
      const updatedCookie = `arcteryx_admin=${extractCookieValue(chg.setCookies, "arcteryx_admin")}`;
      assert.strictEqual((await apiReq(`${baseUrl}/api/admin/requests`, { cookie: updatedCookie })).status, 200);

      // Disable newbie -> session fails at once (401)
      const dis = await apiReq(`${baseUrl}/api/admin/staff/${created.json.staff.id}`, {
        method: "PATCH",
        body: { disabled: true },
        origin: baseUrl,
        cookie: cookies.owner,
      });
      assert.strictEqual(dis.status, 200);
      assert.strictEqual((await apiReq(`${baseUrl}/api/admin/requests`, { cookie: updatedCookie })).status, 401);

      // Self-demotion refused
      const selfDemote = await apiReq(`${baseUrl}/api/admin/staff/${creds.owner.id}`, {
        method: "PATCH",
        body: { role: "admin" },
        origin: baseUrl,
        cookie: cookies.owner,
      });
      assert.strictEqual(selfDemote.status, 400);

      // Last owner protection: create a 2nd owner in file? No, currently there is only 1 owner (creds.owner.id).
      // Also test via another owner if needed, or verify self-demotion + audit entries + no secrets.
      const staffList = await apiReq(`${baseUrl}/api/admin/staff`, { cookie: cookies.owner });
      assert.ok(!staffList.text.includes("passwordHash"));

      const auditList = await apiReq(`${baseUrl}/api/admin/audit`, { cookie: cookies.owner });
      assert.strictEqual(auditList.status, 200);
      assert.ok(!auditList.text.includes("ipHash"));
      assert.ok(auditList.json.items.some((e) => e.action === "staff.create"));

      // Multi-role union + grants/denies + instant revocation + migration from old single role
      const { migrateStaffRecord } = require("../lib/staff");
      const migrated = migrateStaffRecord({ id: "m1", email: "m@x.test", role: "billing" });
      assert.deepStrictEqual(migrated.roles, ["billing"]);
      assert.deepStrictEqual(migrated.grants, []);
      assert.deepStrictEqual(migrated.denies, []);

      // Create custom role, clone/edit, refuse delete while in use, delete when unused
      const roleCreate = await apiReq(`${baseUrl}/api/admin/staff/roles`, {
        method: "POST",
        body: { name: "Content Editor", description: "Edits content and popups", permissions: ["content.read", "content.write", "popups.read", "popups.write"] },
        origin: baseUrl,
        cookie: cookies.owner,
      });
      assert.strictEqual(roleCreate.status, 201);
      const customRoleId = roleCreate.json.role.id;

      // Cannot edit built-in owner role
      const editOwnerRole = await apiReq(`${baseUrl}/api/admin/staff/roles/owner`, {
        method: "PATCH",
        body: { name: "Hacked" },
        origin: baseUrl,
        cookie: cookies.owner,
      });
      assert.strictEqual(editOwnerRole.status, 400);

      // Assign multi-role (billing + support) + grant (catalog.write) + deny (payments.export) to viewer
      const viewerId = creds.viewer.id;
      const patchMulti = await apiReq(`${baseUrl}/api/admin/staff/${viewerId}`, {
        method: "PATCH",
        body: {
          roles: ["billing", "support", customRoleId],
          grants: ["catalog.write"],
          denies: ["payments.export"],
        },
        origin: baseUrl,
        cookie: cookies.owner,
      });
      assert.strictEqual(patchMulti.status, 200);
      const eff = patchMulti.json.staff.effectivePermissions;
      assert.ok(eff.includes("payments.read") && eff.includes("messages.write") && eff.includes("catalog.write") && eff.includes("popups.write"));
      assert.strictEqual(eff.includes("payments.export"), false);

      // Cannot delete role while in use
      const delInUse = await apiReq(`${baseUrl}/api/admin/staff/roles/${customRoleId}`, {
        method: "DELETE",
        body: {},
        origin: baseUrl,
        cookie: cookies.owner,
      });
      assert.strictEqual(delInUse.status, 400);

      // Viewer re-logs in, verifies gained access, then owner reduces access -> viewer's session is immediately revoked
      const viewerCookie2 = await loginWithPassword(baseUrl, creds.viewer.email, creds.viewer.pass);
      const checkCatalog = await apiReq(`${baseUrl}/api/admin/catalog/plans`, {
        method: "POST",
        body: {},
        origin: baseUrl,
        cookie: viewerCookie2,
      });
      assert.notStrictEqual(checkCatalog.status, 403);

      const reduceAccess = await apiReq(`${baseUrl}/api/admin/staff/${viewerId}`, {
        method: "PATCH",
        body: { roles: ["viewer"], grants: [], denies: [] },
        origin: baseUrl,
        cookie: cookies.owner,
      });
      assert.strictEqual(reduceAccess.status, 200);
      const afterRevoke = await apiReq(`${baseUrl}/api/admin/requests`, { cookie: viewerCookie2 });
      assert.strictEqual(afterRevoke.status, 401, "Reducing access must auto-revoke active sessions");

      // Now custom role is unused and can be deleted
      const delUnused = await apiReq(`${baseUrl}/api/admin/staff/roles/${customRoleId}`, {
        method: "DELETE",
        body: {},
        origin: baseUrl,
        cookie: cookies.owner,
      });
      assert.strictEqual(delUnused.status, 200);

      // Re-login viewer for browser test below
      cookies.viewer = await loginWithPassword(baseUrl, creds.viewer.email, creds.viewer.pass);

      results.push("PASS: temp password forced change, immediate disable, self-demotion guard, multi-role, grants/denies, custom roles, and instant revocation");
    }

    // 3. Browser test: owner sees staff.html & audit.html at 375px; viewer nav hides restricted links
    const cdpPort = 9380 + Math.floor(Math.random() * 40);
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
      value: cookies.owner.split("=")[1],
      domain: "127.0.0.1",
      path: "/",
      httpOnly: true,
      sameSite: "Strict",
    });
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 375, height: 812, deviceScaleFactor: 1, mobile: true });
    for (const pg of ["staff.html", "audit.html"]) {
      await cdp.send("Page.navigate", { url: `${baseUrl}/admin/${pg}` });
      await new Promise((r) => setTimeout(r, 500));
      const noOverflow = await cdp.send("Runtime.evaluate", {
        expression: `document.documentElement.scrollWidth <= window.innerWidth`,
        returnByValue: true,
      });
      assert.strictEqual(noOverflow.result.value, true, `Overflow at 375px on ${pg}`);
    }

    // Switch to viewer cookie and verify Staff/Payments/Settings links are hidden in sidebar
    await cdp.send("Network.setCookie", {
      name: "arcteryx_admin",
      value: cookies.viewer.split("=")[1],
      domain: "127.0.0.1",
      path: "/",
      httpOnly: true,
      sameSite: "Strict",
    });
    await cdp.send("Page.navigate", { url: `${baseUrl}/admin/index.html` });
    await new Promise((r) => setTimeout(r, 500));
    const viewerNav = await cdp.send("Runtime.evaluate", {
      expression: `Array.from(document.querySelectorAll('.sidebar-nav .nav-link')).map(a => a.getAttribute('href'))`,
      returnByValue: true,
    });
    assert.strictEqual(viewerNav.result.value.includes("/admin/staff.html"), false);
    assert.strictEqual(viewerNav.result.value.includes("/admin/payments.html"), false);
    assert.strictEqual(viewerNav.result.value.includes("/admin/requests.html"), true);

    // Deep-linking to a forbidden page shows a friendly 403 screen
    await cdp.send("Page.navigate", { url: `${baseUrl}/admin/staff.html` });
    await new Promise((r) => setTimeout(r, 500));
    const forbiddenText = await cdp.send("Runtime.evaluate", {
      expression: `document.querySelector('main.content')?.textContent || ''`,
      returnByValue: true,
    });
    assert.ok(forbiddenText.result.value.includes("403"), `Expected 403 screen, got: ${forbiddenText.result.value}`);

    assert.strictEqual(cdp.consoleErrors.length, 0, `Console errors: ${cdp.consoleErrors.join("; ")}`);
    results.push("PASS: browser staff & audit pages at 375px, role-based nav hiding, 403 screen, and zero console errors");

    for (const line of results) console.log(line);
    console.log(`\nAll ${results.length} admin roles tests passed.`);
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
