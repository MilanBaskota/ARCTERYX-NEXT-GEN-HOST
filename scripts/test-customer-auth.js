const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const express = require("express");
const cookieParser = require("cookie-parser");

const { writeStaff, hashPassword, createStaffRecord } = require("../lib/staff");
const { createAuthRouter } = require("../lib/authRoute");
const { createAdminCustomersRouter } = require("../lib/adminCustomersRoute");
const { createAdminRequestsRouter } = require("../lib/adminRequestsRoute");
const { requireAdminSession, verifyAdminSession } = require("../lib/adminSession");
const { verifyCustomerSession, getCustomerCookieName } = require("../lib/customerSession");
const { createCustomerManual } = require("../lib/customerStore");

const ROOT_DIR = path.join(__dirname, "..");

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

async function postJson(url, body, origin, cookie) {
  const headers = { "Content-Type": "application/json" };
  if (origin) headers.Origin = origin;
  if (cookie) headers.Cookie = cookie;
  const res = await fetch(url, { method: "POST", headers, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, setCookies: getSetCookies(res), json };
}

async function run() {
  process.env.NODE_ENV = "development";
  delete process.env.TURNSTILE_SECRET_KEY;

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "arcteryx-cust-"));
  const staffFile = path.join(tmpDir, "staff.json");
  const accountsFile = path.join(tmpDir, "accounts.json");
  const customersFile = path.join(tmpDir, "customers.json");
  const auditFile = path.join(tmpDir, "audit.jsonl");
  const requestsFile = path.join(tmpDir, "requests.jsonl");
  const reqStateFile = path.join(tmpDir, "request-state.json");
  const serversFile = path.join(tmpDir, "servers.json");
  const paymentsFile = path.join(tmpDir, "payments.json");

  let fakeNow = Date.now();
  const nowFn = () => fakeNow;

  const staffEmail = "owner@arcteryx.test";
  const staffPass = "OwnerStrongPass-123!";
  await writeStaff(
    [createStaffRecord({ email: staffEmail, passwordHash: await hashPassword(staffPass), role: "owner" })],
    staffFile
  );

  fs.writeFileSync(
    requestsFile,
    JSON.stringify({
      reference: "ARC-MATCH1",
      createdAt: new Date().toISOString(),
      name: "Alice",
      contactMethod: "Email",
      contact: "alice@example.com",
      planId: "wood",
      planName: "Wood",
      currency: "NPR",
      quotedPrice: 479,
      software: "paper",
      serverName: "alice-smp",
    }) + "\n",
    "utf8"
  );

  const app = express();
  app.use(cookieParser());
  app.use("/api/auth", createAuthRouter({
    isProd: false,
    staffFile,
    accountsFile,
    auditFile,
    requestsFile,
    reqStateFile,
    nowFn,
  }));
  app.use("/api/admin/customers", requireAdminSession({ staffFile }), createAdminCustomersRouter({
    isProd: false,
    customersFile,
    accountsFile,
    requestsFile,
    reqStateFile,
    serversFile,
    paymentsFile,
    auditFile,
    nowFn,
  }));
  app.use("/api/admin/requests", requireAdminSession({ staffFile }), createAdminRequestsRouter({
    isProd: false,
    requestsFile,
    stateFile: reqStateFile,
    auditFile,
  }));
  app.use("/admin", async (req, res, next) => {
    const session = await verifyAdminSession(req, { staffFile });
    if (!session) return res.redirect(302, "/login.html");
    return res.status(200).send("admin-ok");
  });
  app.use("/account", async (req, res, next) => {
    const session = await verifyCustomerSession(req, { accountsFile });
    if (!session) return res.redirect(302, "/login.html");
    return res.status(200).send("account-ok");
  });

  const { server, baseUrl } = await startServer(app);
  const results = [];
  const custCookieName = getCustomerCookieName();

  try {
    // 1. Register customer (and verify short password rejected)
    const shortReg = await postJson(`${baseUrl}/api/auth/register`, {
      name: "Alice",
      email: "alice@example.com",
      password: "short",
    }, baseUrl);
    assert.strictEqual(shortReg.status, 400);

    const reg1 = await postJson(`${baseUrl}/api/auth/register`, {
      name: "Alice",
      email: "Alice@Example.com ",
      password: "AlicePassword123!",
    }, baseUrl);
    assert.strictEqual(reg1.status, 201);

    // Duplicate email returns identical generic success (no enumeration)
    const regDup = await postJson(`${baseUrl}/api/auth/register`, {
      name: "Alice2",
      email: "alice@example.com",
      password: "OtherPassword123!",
    }, baseUrl);
    assert.strictEqual(regDup.status, 201);
    assert.strictEqual(regDup.json.message, reg1.json.message);
    results.push("PASS: registration validates password length and prevents duplicate-email enumeration");

    // 2. Unified login for both customer and staff + wrong password generic message
    const wrongLogin = await postJson(`${baseUrl}/api/auth/login`, {
      email: "alice@example.com",
      password: "WrongPassword123!",
    }, baseUrl);
    assert.strictEqual(wrongLogin.status, 401);
    assert.strictEqual(wrongLogin.json.error.message, "Incorrect email or password.");

    const custLogin = await postJson(`${baseUrl}/api/auth/login`, {
      email: "alice@example.com",
      password: "AlicePassword123!",
    }, baseUrl);
    assert.strictEqual(custLogin.status, 200);
    assert.strictEqual(custLogin.json.kind, "customer");
    assert.strictEqual(custLogin.json.redirect, "/account/dashboard.html");
    const custVal = extractCookieValue(custLogin.setCookies, custCookieName);
    assert.ok(custVal);
    assert.strictEqual(extractCookieValue(custLogin.setCookies, "arcteryx_admin"), null);
    const custCookie = `${custCookieName}=${custVal}`;

    const staffLogin = await postJson(`${baseUrl}/api/auth/login`, {
      email: staffEmail,
      password: staffPass,
    }, baseUrl);
    assert.strictEqual(staffLogin.status, 200);
    assert.strictEqual(staffLogin.json.kind, "staff");
    assert.strictEqual(staffLogin.json.redirect, "/admin/index.html");
    const staffVal = extractCookieValue(staffLogin.setCookies, "arcteryx_admin");
    assert.ok(staffVal);
    assert.strictEqual(extractCookieValue(staffLogin.setCookies, custCookieName), null);
    const staffCookie = `arcteryx_admin=${staffVal}`;
    results.push("PASS: unified login routes customer vs staff with separate cookies");

    // 3. Cookie separation: staff cannot access /account, customer cannot access /admin
    const staffToAccount = await fetch(`${baseUrl}/account/dashboard.html`, {
      headers: { Cookie: staffCookie },
      redirect: "manual",
    });
    assert.strictEqual(staffToAccount.status, 302);
    assert.ok(staffToAccount.headers.get("location").endsWith("/login.html"));

    const staffToMe = await fetch(`${baseUrl}/api/auth/me`, { headers: { Cookie: staffCookie } });
    assert.strictEqual(staffToMe.status, 401);

    const custToAdmin = await fetch(`${baseUrl}/admin/index.html`, {
      headers: { Cookie: custCookie },
      redirect: "manual",
    });
    assert.strictEqual(custToAdmin.status, 302);
    assert.ok(custToAdmin.headers.get("location").endsWith("/login.html"));

    const custToAdminApi = await fetch(`${baseUrl}/api/admin/requests`, { headers: { Cookie: custCookie } });
    assert.strictEqual(custToAdminApi.status, 401);
    results.push("PASS: staff blocked from /account and customers blocked from /admin");

    // 4. Customer My Requests matches by email
    const myReqsRes = await fetch(`${baseUrl}/api/auth/requests`, { headers: { Cookie: custCookie } });
    assert.strictEqual(myReqsRes.status, 200);
    const myReqsJson = await myReqsRes.json();
    assert.strictEqual(myReqsJson.items.length, 1);
    assert.strictEqual(myReqsJson.items[0].reference, "ARC-MATCH1");
    results.push("PASS: /api/auth/requests returns requests matching customer email");

    // 5. Change password invalidates older customer sessions
    const oldSessionCookie = custCookie;
    fakeNow += 1000;
    const chgRes = await postJson(`${baseUrl}/api/auth/change-password`, {
      currentPassword: "AlicePassword123!",
      newPassword: "AliceNewPassword456!",
    }, baseUrl, custCookie);
    assert.strictEqual(chgRes.status, 200);
    const newCustCookie = `${custCookieName}=${extractCookieValue(chgRes.setCookies, custCookieName)}`;

    assert.strictEqual((await fetch(`${baseUrl}/api/auth/me`, { headers: { Cookie: oldSessionCookie } })).status, 401);
    assert.strictEqual((await fetch(`${baseUrl}/api/auth/me`, { headers: { Cookie: newCustCookie } })).status, 200);
    results.push("PASS: customer change-password invalidates older sessions");

    // 6. Staff-issued reset code: single use & 30-min expiry
    const custCreated = await createCustomerManual(
      { displayName: "Alice", contactMethod: "Email", contact: "alice@example.com", country: "Nepal" },
      { nowMs: fakeNow, customersFile }
    );
    assert.strictEqual(custCreated.ok, true);

    const genCode = await postJson(
      `${baseUrl}/api/admin/customers/${custCreated.customer.id}/reset-password`,
      {},
      baseUrl,
      staffCookie
    );
    assert.strictEqual(genCode.status, 200);
    assert.ok(genCode.json.resetCode && genCode.json.resetCode.length === 8);

    // Use reset code once -> succeeds
    const doReset = await postJson(`${baseUrl}/api/auth/reset-with-code`, {
      email: "alice@example.com",
      code: genCode.json.resetCode,
      newPassword: "AliceResetPass789!",
    }, baseUrl);
    assert.strictEqual(doReset.status, 200);

    // Reuse same code -> fails
    const reuseReset = await postJson(`${baseUrl}/api/auth/reset-with-code`, {
      email: "alice@example.com",
      code: genCode.json.resetCode,
      newPassword: "AliceResetPass999!",
    }, baseUrl);
    assert.strictEqual(reuseReset.status, 400);

    // Expired code -> fails
    const genCode2 = await postJson(
      `${baseUrl}/api/admin/customers/${custCreated.customer.id}/reset-password`,
      {},
      baseUrl,
      staffCookie
    );
    fakeNow += 31 * 60 * 1000;
    const expiredReset = await postJson(`${baseUrl}/api/auth/reset-with-code`, {
      email: "alice@example.com",
      code: genCode2.json.resetCode,
      newPassword: "AliceResetPass000!",
    }, baseUrl);
    assert.strictEqual(expiredReset.status, 400);
    results.push("PASS: staff-issued reset code is single-use and expires after 30 minutes");

    // 7. Customer account lockout after 8 failed logins (isolated router so IP limiter doesn't trip first)
    const lockApp = express();
    lockApp.use(cookieParser());
    lockApp.use("/api/auth", createAuthRouter({
      isProd: false,
      staffFile,
      accountsFile,
      auditFile,
      requestsFile,
      reqStateFile,
      nowFn,
    }));
    const { server: lockSrv, baseUrl: lockBaseUrl } = await startServer(lockApp);
    try {
      for (let i = 0; i < 8; i += 1) {
        const fail = await postJson(`${lockBaseUrl}/api/auth/login`, {
          email: "alice@example.com",
          password: "BadPassword-123!",
        }, lockBaseUrl);
        assert.strictEqual(fail.status, 401);
      }
      const locked = await postJson(`${lockBaseUrl}/api/auth/login`, {
        email: "alice@example.com",
        password: "AliceResetPass789!",
      }, lockBaseUrl);
      assert.strictEqual(locked.status, 429);
      assert.strictEqual(locked.json.error.code, "ACCOUNT_LOCKED");
      results.push("PASS: customer account locks after 8 failed logins");
    } finally {
      await new Promise((res) => lockSrv.close(res));
    }

    console.log(results.join("\n"));
    console.log(`\nAll ${results.length} customer auth tests passed.`);
  } finally {
    await new Promise((res) => server.close(res));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error("TEST FAILED:", err);
  process.exit(1);
});
