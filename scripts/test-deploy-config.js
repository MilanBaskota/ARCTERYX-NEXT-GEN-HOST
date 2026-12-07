const assert = require("assert");
const fs = require("fs");
const path = require("path");
const http = require("http");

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

async function run() {
  process.env.NODE_ENV = "development";
  process.env.TRUST_PROXY = "1";
  delete require.cache[require.resolve("../server.js")];
  const app = require("../server.js");
  const { server, baseUrl } = await startServer(app);
  const results = [];

  try {
    // 1. CSP directives
    const httpRes = await fetch(`${baseUrl}/api/public/features`);
    const csp = httpRes.headers.get("content-security-policy") || "";
    for (const directive of [
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "object-src 'none'",
    ]) {
      assert.ok(csp.includes(directive), `Missing CSP directive: ${directive}`);
    }
    results.push("PASS: CSP contains frame-ancestors 'none', base-uri 'self', form-action 'self', object-src 'none'");

    // 2. HSTS appears ONLY on secure requests (X-Forwarded-Proto: https with TRUST_PROXY=1)
    assert.strictEqual(httpRes.headers.get("strict-transport-security"), null, "HSTS must not appear on plain HTTP");

    const httpsRes = await fetch(`${baseUrl}/api/public/features`, {
      headers: { "X-Forwarded-Proto": "https" },
    });
    const hsts = httpsRes.headers.get("strict-transport-security") || "";
    assert.ok(hsts.includes("max-age="), "HSTS must appear on secure request");
    results.push("PASS: HSTS appears only on secure requests when TRUST_PROXY is set");

    // 3. deploy/arcteryx.env.example has variable names only (no values) and deploy files exist
    const envRaw = fs.readFileSync(path.join(ROOT_DIR, "deploy", "arcteryx.env.example"), "utf8");
    const lines = envRaw.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
    assert.ok(lines.length >= 6, "Expected env variable names in arcteryx.env.example");
    for (const line of lines) {
      assert.ok(/^[A-Z0-9_]+=$/.test(line), `Env example line must have no value: ${line}`);
    }
    for (const f of [
      "deploy/nginx-arcteryx.conf",
      "deploy/fail2ban-jail.conf",
      "deploy/fail2ban-filter.conf",
      "deploy/arcteryx.service",
      "deploy/arcteryx.cron",
      "deploy/arcteryx.logrotate",
      "docs/DEPLOY.md",
      "docs/DDOS_AND_CLOUDFLARE_CHECKLIST.md",
    ]) {
      assert.ok(fs.existsSync(path.join(ROOT_DIR, f)), `Missing deploy file: ${f}`);
    }
    const nginxRaw = fs.readFileSync(path.join(ROOT_DIR, "deploy", "nginx-arcteryx.conf"), "utf8");
    for (const token of [
      "limit_conn",
      "client_body_timeout",
      "client_header_timeout",
      "send_timeout",
      "contact_limit",
      "requests_limit",
      "auth_limit",
      "admin_login_limit",
      "CF-Connecting-IP",
      "arcteryx_sec",
    ]) {
      assert.ok(nginxRaw.includes(token), `nginx-arcteryx.conf missing ${token}`);
    }
    results.push("PASS: deploy/arcteryx.env.example, nginx, fail2ban, and DDoS checklist verified");

    // 4. Public data cleanup: plans strip internal fields, /api/public/popups is 404, /api/public/site-popups works
    const plansRes = await fetch(`${baseUrl}/api/public/plans`);
    assert.strictEqual(plansRes.status, 200);
    const plansJson = await plansRes.json();
    assert.ok(Array.isArray(plansJson) && plansJson.length > 0);
    for (const p of plansJson) {
      assert.strictEqual("notes" in p, false, "plans must not leak notes");
      assert.strictEqual("placeholder" in p, false, "plans must not leak placeholder");
      assert.strictEqual("confirmed" in p, false, "plans must not leak confirmed");
    }
    const rawPopupsRes = await fetch(`${baseUrl}/api/public/popups`);
    assert.strictEqual(rawPopupsRes.status, 404, "/api/public/popups raw dump must be 404");
    const sitePopupsRes = await fetch(`${baseUrl}/api/public/site-popups`);
    assert.strictEqual(sitePopupsRes.status, 200);
    assert.ok(Array.isArray(await sitePopupsRes.json()));
    results.push("PASS: public data serializers strip internal fields and /api/public/site-popups replaces raw popups");

    // 5. Method and Content-Type guards
    const putPublicRes = await fetch(`${baseUrl}/api/public/features`, { method: "PUT" });
    assert.strictEqual(putPublicRes.status, 405);
    const badCtRes = await fetch(`${baseUrl}/api/requests`, {
      method: "POST",
      headers: { "Content-Type": "text/plain", Origin: "http://127.0.0.1" },
      body: "not json",
    });
    assert.strictEqual(badCtRes.status, 415);
    results.push("PASS: 405 on unexpected methods and 415 on non-JSON POST");

    // 6. Turnstile fails closed in prod when key is missing; popup schedule helper works
    const { verifyTurnstile } = require("../lib/security");
    const prevKey = process.env.TURNSTILE_SECRET_KEY;
    delete process.env.TURNSTILE_SECRET_KEY;
    const prodTurnstile = await verifyTurnstile("tok", "1.2.3.4", { isProd: true });
    assert.strictEqual(prodTurnstile.ok, false);
    assert.strictEqual(prodTurnstile.statusCode, 503);
    if (prevKey !== undefined) process.env.TURNSTILE_SECRET_KEY = prevKey;

    const { isPopupActiveNow } = require("../lib/publicData");
    assert.strictEqual(isPopupActiveNow({ enabled: false }), false);
    assert.strictEqual(isPopupActiveNow({ enabled: true, startDate: "2099-01-01" }), false);
    assert.strictEqual(isPopupActiveNow({ enabled: true, startDate: "2020-01-01", endDate: "2099-12-31" }), true);
    results.push("PASS: Turnstile fails closed in prod without key and popup schedule helper works");

    for (const line of results) console.log(line);
    console.log(`\nAll ${results.length} deploy config tests passed.`);
  } finally {
    server.close();
  }
}

run().catch((err) => {
  console.error("FAIL:", err);
  process.exit(1);
});
