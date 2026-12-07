const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const { spawnSync } = require("child_process");
const express = require("express");
const cookieParser = require("cookie-parser");

const {
  writeStaff,
  readStaffSync,
  hashPassword,
  createStaffRecord,
} = require("../lib/staff");
const { createAdminAuthRouter } = require("../lib/adminAuthRoute");
const { verifyAdminSession } = require("../lib/adminSession");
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
    // Non-JSON response
  }
  return { status: res.status, setCookies: getSetCookies(res), json, text };
}

function assertNoSecretsInText(text, extraForbidden = []) {
  for (const needle of ["passwordHash", "bcrypt", "$2a$", "$2b$", ...extraForbidden]) {
    if (!needle) continue;
    assert.strictEqual(text.includes(needle), false, `Found forbidden secret marker "${needle}" in output`);
  }
}

async function run() {
  const results = [];
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "arcteryx-admin-test-"));
  const staffFile = path.join(tmpDir, "staff.json");
  const auditFile = path.join(tmpDir, "audit.jsonl");

  const ownerEmail = "owner@arcteryx.test";
  const initialPass = "Correct-Horse-Battery-1234!";
  const ownerHash = await hashPassword(initialPass);
  const ownerRec = createStaffRecord({ email: ownerEmail, passwordHash: ownerHash, role: "owner" });

  // Simulate legacy staff record with leftover 2FA fields (tolerated on read, stripped on next write)
  const legacyEmail = "legacy@arcteryx.test";
  const legacyPass = "Legacy-Admin-Pass-1234!";
  const legacyRec = {
    ...createStaffRecord({ email: legacyEmail, passwordHash: await hashPassword(legacyPass), role: "admin" }),
    totpEnabled: true,
    totpSecret: "LEGACYSECRET1234",
    recoveryCodeHashes: ["$2a$10$fakehash"],
  };
  await writeStaff([ownerRec], staffFile);
  // Write legacyRec directly to disk with leftover 2FA fields
  fs.writeFileSync(staffFile, JSON.stringify([ownerRec, legacyRec], null, 2) + "\n", "utf8");

  const testApp = express();
  testApp.use(cookieParser());
  testApp.use("/api/admin/auth", createAdminAuthRouter({ isProd: false, staffFile, auditFile }));
  testApp.use("/admin", (req, res, next) => {
    if (req.path === "/login.html") return next();
    const session = verifyAdminSession(req, { staffFile });
    if (!session) return res.redirect(302, "/admin/login.html");
    return next();
  });
  testApp.use("/admin", express.static(path.join(ROOT_DIR, "admin")));

  process.env.NODE_ENV = "development";
  const realApp = require("../server");

  const { server: testSrv, baseUrl } = await startServer(testApp);
  const { server: realSrv, baseUrl: realBaseUrl } = await startServer(realApp);

  try {
    // 1. Wrong password and unknown email return identical responses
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

    // 2. POST with wrong Origin is refused
    {
      const r = await reqJson(`${baseUrl}/api/admin/auth/login`, {
        body: { email: ownerEmail, password: initialPass },
        origin: "https://evil.example.com",
      });
      assert.strictEqual(r.status, 403);
      assert.strictEqual(r.json.error.code, "FORBIDDEN_ORIGIN");
      results.push("PASS: POST with wrong Origin refused");
    }

    // 3. Correct password issues full HttpOnly+SameSite=Strict session immediately and /admin/index.html loads
    let fullCookieA = null;
    {
      const r = await reqJson(`${baseUrl}/api/admin/auth/login`, {
        body: { email: ownerEmail, password: initialPass },
        origin: baseUrl,
      });
      assert.strictEqual(r.status, 200);
      assert.strictEqual(r.json.ok, true);
      assert.strictEqual(r.json.redirectTo, "/admin/index.html");

      const rawCookie = r.setCookies.find((c) => c.startsWith("arcteryx_admin="));
      assert.ok(rawCookie, "Expected arcteryx_admin cookie");
      assert.ok(/httponly/i.test(rawCookie));
      assert.ok(/samesite=strict/i.test(rawCookie));

      fullCookieA = `arcteryx_admin=${extractCookieValue(r.setCookies, "arcteryx_admin")}`;
      const meRes = await reqJson(`${baseUrl}/api/admin/auth/me`, { method: "GET", cookie: fullCookieA });
      assert.strictEqual(meRes.status, 200);
      assert.strictEqual(meRes.json.email, ownerEmail);
      assert.strictEqual(meRes.json.role, "owner");
      assert.ok(Array.isArray(meRes.json.permissions) && meRes.json.permissions.includes("staff.read"));

      const idxRes = await fetch(`${baseUrl}/admin/index.html`, { headers: { Cookie: fullCookieA }, redirect: "manual" });
      assert.strictEqual(idxRes.status, 200);
      results.push("PASS: correct password issues full HttpOnly+SameSite=Strict session and /admin/index.html loads");
    }

    // 4. Legacy record with leftover 2FA fields logs in and strips them on write
    {
      const legRes = await reqJson(`${baseUrl}/api/admin/auth/login`, {
        body: { email: legacyEmail, password: legacyPass },
        origin: baseUrl,
      });
      assert.strictEqual(legRes.status, 200);
      const after = readStaffSync(staffFile).find((s) => s.email === legacyEmail);
      assert.strictEqual(after.totpSecret, undefined);
      assert.strictEqual(after.totpEnabled, undefined);
      assert.strictEqual(after.recoveryCodeHashes, undefined);
      results.push("PASS: legacy staff records with leftover 2FA fields log in and strip 2FA fields on write");
    }

    // 5. Password change invalidates older sessions
    const r2 = await reqJson(`${baseUrl}/api/admin/auth/login`, {
      body: { email: ownerEmail, password: initialPass },
      origin: baseUrl,
    });
    const fullCookieB = `arcteryx_admin=${extractCookieValue(r2.setCookies, "arcteryx_admin")}`;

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

    // 6. logout-all invalidates older sessions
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

    // 7. Lock engages after 8 repeated wrong password failures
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

    // 8. Admin pages without session redirect to /login.html; legacy login routes redirect to /login.html; private files return 404
    {
      const guarded = await fetch(`${realBaseUrl}/admin/index.html`, { redirect: "manual" });
      assert.strictEqual(guarded.status, 302);
      assert.ok(guarded.headers.get("location").endsWith("/login.html"));

      const legLogin = await fetch(`${realBaseUrl}/login.html`, { redirect: "manual" });
      assert.strictEqual(legLogin.status, 200);

      for (const legacyPath of ["/login", "/admin/login.html", "/account/login.html"]) {
        const leg = await fetch(`${realBaseUrl}${legacyPath}`, { redirect: "manual" });
        assert.strictEqual(leg.status, 302, `${legacyPath} should redirect 302`);
        assert.ok(leg.headers.get("location").endsWith("/login.html"));
      }

      const cssRes = await fetch(`${realBaseUrl}/admin/admin.css`);
      assert.strictEqual(cssRes.status, 200);
      assert.strictEqual(cssRes.headers.get("cache-control"), "no-store");
      assert.strictEqual(cssRes.headers.get("x-robots-tag"), "noindex");

      assert.strictEqual((await fetch(`${realBaseUrl}/data/private/staff.json`)).status, 404);
      assert.strictEqual((await fetch(`${realBaseUrl}/data/private/audit.jsonl`)).status, 404);
      results.push("PASS: admin pages & legacy login routes redirect properly and private files return 404");
    }

    // 9. Audit log contains entries for the events above without secrets
    {
      const entries = readAllRequestsSync(auditFile);
      const actions = new Set(entries.map((e) => e.action));
      for (const expected of ["login", "password_change", "logout_all"]) {
        assert.ok(actions.has(expected), `Missing audit action: ${expected}`);
      }
      const rawAudit = fs.readFileSync(auditFile, "utf8");
      assertNoSecretsInText(rawAudit, [initialPass, newPass, legacyPass, "LEGACYSECRET1234"]);
      results.push("PASS: audit.jsonl recorded all auth events without secrets");
    }

    // 10. Production startup exits when ADMIN_JWT_SECRET is missing or short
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
