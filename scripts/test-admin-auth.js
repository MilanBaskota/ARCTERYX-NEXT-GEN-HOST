const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const { spawnSync } = require("child_process");
const express = require("express");
const cookieParser = require("cookie-parser");

const { totpAt, verifyTotp } = require("../lib/totp");
const {
  writeStaff,
  hashPassword,
  createStaffRecord,
} = require("../lib/staff");
const { createAdminAuthRouter } = require("../lib/adminAuthRoute");
const { readAllRequestsSync } = require("../lib/requests");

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
  if (typeof res.headers.getSetCookie === "function") {
    return res.headers.getSetCookie();
  }
  const single = res.headers.get("set-cookie");
  return single ? [single] : [];
}

function extractCookieValue(setCookies, name) {
  for (const raw of setCookies) {
    const [pair] = raw.split(";");
    const eq = pair.indexOf("=");
    if (eq !== -1 && pair.slice(0, eq).trim() === name) {
      return pair.slice(eq + 1).trim();
    }
  }
  return null;
}

async function reqJson(url, { method = "POST", body, origin, cookie } = {}) {
  const headers = {};
  if (method === "POST") headers["Content-Type"] = "application/json";
  if (origin !== undefined) headers.Origin = origin;
  if (cookie) headers.Cookie = cookie;
  const res = await fetch(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    redirect: "manual",
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status, headers: res.headers, setCookies: getSetCookies(res), json, text };
}

function assertNoSecretsInText(text, forbidden = []) {
  assert.ok(!text.includes("passwordHash"), "Response leaked passwordHash");
  assert.ok(!text.includes("$2b$"), "Response leaked bcrypt hash");
  assert.ok(!text.includes("$2a$"), "Response leaked bcrypt hash");
  for (const s of forbidden) {
    if (s) assert.ok(!text.includes(s), "Response leaked secret value");
  }
}

async function run() {
  const results = [];

  // 1. RFC 6238 SHA-1 TOTP test vectors (secret = ASCII "12345678901234567890", 20 bytes)
  {
    const rfcSecret = Buffer.from("12345678901234567890", "ascii");
    const vectors = [
      [59, "287082"],
      [1111111109, "081804"],
      [1111111111, "050471"],
      [1234567890, "005924"],
      [2000000000, "279037"],
      [20000000000, "353130"],
    ];
    for (const [sec, expected] of vectors) {
      assert.strictEqual(totpAt(rfcSecret, sec * 1000, 30, 6), expected, `RFC 6238 vector failed at ${sec}s`);
    }
    results.push("PASS: RFC 6238 SHA-1 TOTP test vectors");
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "arcteryx-admin-test-"));
  const staffFile = path.join(tmpDir, "staff.json");
  const auditFile = path.join(tmpDir, "audit.jsonl");

  const ownerEmail = "owner@arcteryx.test";
  const initialPass = "Correct-Horse-Battery-1234!";
  const ownerHash = await hashPassword(initialPass);
  const ownerRec = createStaffRecord({ email: ownerEmail, passwordHash: ownerHash, role: "owner" });
  await writeStaff([ownerRec], staffFile);

  const testApp = express();
  testApp.use(cookieParser());
  testApp.use(
    "/api/admin/auth",
    createAdminAuthRouter({ isProd: false, staffFile, auditFile })
  );

  process.env.NODE_ENV = "development";
  const realApp = require("../server");

  const { server: testSrv, baseUrl } = await startServer(testApp);
  const { server: realSrv, baseUrl: realBaseUrl } = await startServer(realApp);

  try {
    // 2. Wrong password and unknown email return identical responses
    {
      const rWrongPass = await reqJson(`${baseUrl}/api/admin/auth/login`, {
        body: { email: ownerEmail, password: "wrong-password-123" },
        origin: baseUrl,
      });
      const rUnknownEmail = await reqJson(`${baseUrl}/api/admin/auth/login`, {
        body: { email: "nobody@arcteryx.test", password: "wrong-password-123" },
        origin: baseUrl,
      });
      assert.strictEqual(rWrongPass.status, 401);
      assert.strictEqual(rUnknownEmail.status, 401);
      assert.deepStrictEqual(rWrongPass.json, rUnknownEmail.json);
      assertNoSecretsInText(rWrongPass.text);
      results.push("PASS: wrong password and unknown email return identical responses");
    }

    // 3. POST with wrong Origin is refused
    {
      const r = await reqJson(`${baseUrl}/api/admin/auth/login`, {
        body: { email: ownerEmail, password: initialPass },
        origin: "https://evil.example.com",
      });
      assert.strictEqual(r.status, 403);
      assert.strictEqual(r.json.error.code, "FORBIDDEN_ORIGIN");
      results.push("PASS: POST with wrong Origin refused");
    }

    // 4. Correct password returns step:"enrol", issues pending cookie with HttpOnly+SameSite=Strict,
    //    and pending cookie alone cannot reach /me or any guarded /admin page
    let pendingCookie = null;
    {
      const r = await reqJson(`${baseUrl}/api/admin/auth/login`, {
        body: { email: ownerEmail, password: initialPass },
        origin: baseUrl,
      });
      assert.strictEqual(r.status, 200);
      assert.strictEqual(r.json.step, "enrol");
      const rawPending = r.setCookies.find((c) => c.startsWith("arcteryx_admin_pending="));
      assert.ok(rawPending, "Expected pending cookie");
      assert.ok(/HttpOnly/i.test(rawPending), "Pending cookie must be HttpOnly");
      assert.ok(/SameSite=Strict/i.test(rawPending), "Pending cookie must be SameSite=Strict");
      pendingCookie = `arcteryx_admin_pending=${extractCookieValue(r.setCookies, "arcteryx_admin_pending")}`;

      const meRes = await reqJson(`${baseUrl}/api/admin/auth/me`, {
        method: "GET",
        cookie: pendingCookie,
      });
      assert.strictEqual(meRes.status, 401);

      const adminPageRes = await fetch(`${realBaseUrl}/admin/dashboard.html`, {
        headers: { Cookie: pendingCookie },
        redirect: "manual",
      });
      assert.strictEqual(adminPageRes.status, 302);
      assert.ok(adminPageRes.headers.get("location").endsWith("/admin/login.html"));
      assert.strictEqual(adminPageRes.headers.get("cache-control"), "no-store");
      assert.strictEqual(adminPageRes.headers.get("x-robots-tag"), "noindex");
      results.push("PASS: pending cookie has HttpOnly+SameSite=Strict and cannot reach /me or /admin pages");
    }

    // 5. Enrol 2FA (start + confirm), get secret & 8 recovery codes once, issue full session cookie
    let totpSecret = null;
    let recoveryCodes = [];
    let fullCookieA = null;
    {
      const startRes = await reqJson(`${baseUrl}/api/admin/auth/2fa/enrol/start`, {
        body: {},
        origin: baseUrl,
        cookie: pendingCookie,
      });
      assert.strictEqual(startRes.status, 200);
      assert.ok(startRes.json.secret);
      assert.ok(startRes.json.otpauthUrl.startsWith("otpauth://totp/ARCTERYX:"));
      totpSecret = startRes.json.secret.replace(/\s+/g, "");

      const code = totpAt(totpSecret);
      const confirmRes = await reqJson(`${baseUrl}/api/admin/auth/2fa/enrol/confirm`, {
        body: { code },
        origin: baseUrl,
        cookie: pendingCookie,
      });
      assert.strictEqual(confirmRes.status, 200);
      assert.strictEqual(confirmRes.json.ok, true);
      assert.strictEqual(confirmRes.json.recoveryCodes.length, 8);
      recoveryCodes = confirmRes.json.recoveryCodes;

      const rawFull = confirmRes.setCookies.find((c) => c.startsWith("arcteryx_admin="));
      assert.ok(rawFull, "Expected full session cookie");
      assert.ok(/HttpOnly/i.test(rawFull), "Admin cookie must be HttpOnly");
      assert.ok(/SameSite=Strict/i.test(rawFull), "Admin cookie must be SameSite=Strict");
      fullCookieA = `arcteryx_admin=${extractCookieValue(confirmRes.setCookies, "arcteryx_admin")}`;

      const meRes = await reqJson(`${baseUrl}/api/admin/auth/me`, {
        method: "GET",
        cookie: fullCookieA,
      });
      assert.strictEqual(meRes.status, 200);
      assert.strictEqual(meRes.json.email, ownerEmail);
      assert.strictEqual(meRes.json.role, "owner");
      assert.ok(Array.isArray(meRes.json.permissions) && meRes.json.permissions.includes("staff.read"));
      assertNoSecretsInText(meRes.text, [totpSecret, ...recoveryCodes]);
      results.push("PASS: 2FA enrolment returns secret+recovery codes once and issues HttpOnly+SameSite=Strict session");
    }

    // 6. Same TOTP code cannot be used twice
    {
      const login2 = await reqJson(`${baseUrl}/api/admin/auth/login`, {
        body: { email: ownerEmail, password: initialPass },
        origin: baseUrl,
      });
      assert.strictEqual(login2.status, 200);
      assert.strictEqual(login2.json.step, "2fa");
      const p2 = `arcteryx_admin_pending=${extractCookieValue(login2.setCookies, "arcteryx_admin_pending")}`;

      const sameStepCode = totpAt(totpSecret);
      const replayRes = await reqJson(`${baseUrl}/api/admin/auth/2fa/verify`, {
        body: { code: sameStepCode },
        origin: baseUrl,
        cookie: p2,
      });
      assert.strictEqual(replayRes.status, 401);
      results.push("PASS: same TOTP code cannot be used twice");
    }

    // 7. Wrong 2FA code five times destroys the pending cookie
    {
      const login3 = await reqJson(`${baseUrl}/api/admin/auth/login`, {
        body: { email: ownerEmail, password: initialPass },
        origin: baseUrl,
      });
      const p3 = `arcteryx_admin_pending=${extractCookieValue(login3.setCookies, "arcteryx_admin_pending")}`;
      let fifth = null;
      for (let i = 1; i <= 5; i += 1) {
        fifth = await reqJson(`${baseUrl}/api/admin/auth/2fa/verify`, {
          body: { code: "000000" },
          origin: baseUrl,
          cookie: p3,
        });
        assert.strictEqual(fifth.status, 401);
      }
      const cleared = fifth.setCookies.find((c) => c.startsWith("arcteryx_admin_pending="));
      assert.ok(cleared && cleared.includes("arcteryx_admin_pending=;"), "Expected pending cookie to be cleared on 5th failure");

      // Even a valid recovery code with the destroyed pending cookie must fail
      const afterDestroy = await reqJson(`${baseUrl}/api/admin/auth/2fa/verify`, {
        body: { code: recoveryCodes[0] },
        origin: baseUrl,
        cookie: p3,
      });
      assert.strictEqual(afterDestroy.status, 401);
      results.push("PASS: 5 wrong 2FA codes destroy the pending cookie");
    }

    // 8. Recovery code works once only
    let fullCookieB = null;
    {
      const login4 = await reqJson(`${baseUrl}/api/admin/auth/login`, {
        body: { email: ownerEmail, password: initialPass },
        origin: baseUrl,
      });
      const p4 = `arcteryx_admin_pending=${extractCookieValue(login4.setCookies, "arcteryx_admin_pending")}`;
      const okRec = await reqJson(`${baseUrl}/api/admin/auth/2fa/verify`, {
        body: { code: recoveryCodes[0] },
        origin: baseUrl,
        cookie: p4,
      });
      assert.strictEqual(okRec.status, 200);
      fullCookieB = `arcteryx_admin=${extractCookieValue(okRec.setCookies, "arcteryx_admin")}`;

      const login5 = await reqJson(`${baseUrl}/api/admin/auth/login`, {
        body: { email: ownerEmail, password: initialPass },
        origin: baseUrl,
      });
      const p5 = `arcteryx_admin_pending=${extractCookieValue(login5.setCookies, "arcteryx_admin_pending")}`;
      const reuseRec = await reqJson(`${baseUrl}/api/admin/auth/2fa/verify`, {
        body: { code: recoveryCodes[0] },
        origin: baseUrl,
        cookie: p5,
      });
      assert.strictEqual(reuseRec.status, 401);
      results.push("PASS: recovery code works once only");
    }

    // 9. Password change invalidates older session (fullCookieA) while issuing a fresh valid session
    let fullCookieAfterPw = null;
    const newPass = "Updated-Strong-Password-5678!";
    {
      const chRes = await reqJson(`${baseUrl}/api/admin/auth/change-password`, {
        body: { current: initialPass, next: newPass },
        origin: baseUrl,
        cookie: fullCookieB,
      });
      assert.strictEqual(chRes.status, 200);
      fullCookieAfterPw = `arcteryx_admin=${extractCookieValue(chRes.setCookies, "arcteryx_admin")}`;

      const oldMe = await reqJson(`${baseUrl}/api/admin/auth/me`, { method: "GET", cookie: fullCookieA });
      assert.strictEqual(oldMe.status, 401);

      const newMe = await reqJson(`${baseUrl}/api/admin/auth/me`, { method: "GET", cookie: fullCookieAfterPw });
      assert.strictEqual(newMe.status, 200);
      results.push("PASS: password change invalidates older sessions");
    }

    // 10. logout-all invalidates older sessions
    {
      const laRes = await reqJson(`${baseUrl}/api/admin/auth/logout-all`, {
        body: {},
        origin: baseUrl,
        cookie: fullCookieAfterPw,
      });
      assert.strictEqual(laRes.status, 200);
      const afterLaMe = await reqJson(`${baseUrl}/api/admin/auth/me`, { method: "GET", cookie: fullCookieAfterPw });
      assert.strictEqual(afterLaMe.status, 401);
      results.push("PASS: logout-all invalidates older sessions");
    }

    // 11. Lock engages after 8 repeated wrong password failures
    {
      const lockApp = express();
      lockApp.use(cookieParser());
      lockApp.use("/api/admin/auth", createAdminAuthRouter({ isProd: false, staffFile, auditFile }));
      const { server: lockSrv, baseUrl: lockUrl } = await startServer(lockApp);
      try {
        for (let i = 1; i <= 8; i += 1) {
          const r = await reqJson(`${lockUrl}/api/admin/auth/login`, {
            body: { email: ownerEmail, password: "wrong-attempt-password" },
            origin: lockUrl,
          });
          assert.strictEqual(r.status, 401);
        }
        const ninth = await reqJson(`${lockUrl}/api/admin/auth/login`, {
          body: { email: ownerEmail, password: newPass },
          origin: lockUrl,
        });
        assert.strictEqual(ninth.status, 429);
        assert.strictEqual(ninth.json.error.code, "ACCOUNT_LOCKED");
        results.push("PASS: account lock engages after 8 failed logins");
      } finally {
        await new Promise((res) => lockSrv.close(res));
      }
    }

    // 12. Admin pages without session redirect to login; public asset works; /data/private/staff.json & audit.jsonl return 404
    {
      const guarded = await fetch(`${realBaseUrl}/admin/index.html`, { redirect: "manual" });
      assert.strictEqual(guarded.status, 302);
      assert.ok(guarded.headers.get("location").endsWith("/admin/login.html"));

      const cssRes = await fetch(`${realBaseUrl}/admin/admin.css`);
      assert.strictEqual(cssRes.status, 200);
      assert.strictEqual(cssRes.headers.get("cache-control"), "no-store");
      assert.strictEqual(cssRes.headers.get("x-robots-tag"), "noindex");

      const staffUrlRes = await fetch(`${realBaseUrl}/data/private/staff.json`);
      assert.strictEqual(staffUrlRes.status, 404);
      const auditUrlRes = await fetch(`${realBaseUrl}/data/private/audit.jsonl`);
      assert.strictEqual(auditUrlRes.status, 404);
      results.push("PASS: admin pages redirect without session and private files return 404");
    }

    // 13. Audit log contains entries for the events above without secrets
    {
      const entries = readAllRequestsSync(auditFile);
      const actions = new Set(entries.map((e) => e.action));
      for (const expected of ["login", "lockout", "2fa_enrol_start", "2fa_enrol_confirm", "2fa_verify", "password_change", "logout_all"]) {
        assert.ok(actions.has(expected), `Missing audit action: ${expected}`);
      }
      const rawAudit = fs.readFileSync(auditFile, "utf8");
      assertNoSecretsInText(rawAudit, [initialPass, newPass, totpSecret, ...recoveryCodes]);
      results.push("PASS: audit.jsonl recorded all auth events without secrets");
    }

    // 14. Production startup exits when ADMIN_JWT_SECRET is missing or short
    {
      const res = spawnSync(process.execPath, [path.join(ROOT_DIR, "server.js")], {
        env: {
          ...process.env,
          NODE_ENV: "production",
          MOCK_API: "false",
          SITE_ORIGIN: "https://amd.watermelonmc.fun",
          REQUEST_SALT: "a".repeat(32),
          ADMIN_JWT_SECRET: "",
        },
        encoding: "utf8",
      });
      assert.notStrictEqual(res.status, 0);
      assert.ok(res.stderr.includes("ADMIN_JWT_SECRET"));
      results.push("PASS: production startup exits when ADMIN_JWT_SECRET is missing");
    }

    console.log(results.join("\n"));
    console.log(`\nAll ${results.length} admin auth tests passed.`);
  } finally {
    await new Promise((res) => testSrv.close(res));
    await new Promise((res) => realSrv.close(res));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error("TEST FAILED:", err);
  process.exit(1);
});
