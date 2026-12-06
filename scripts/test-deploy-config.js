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
      "deploy/arcteryx.service",
      "deploy/arcteryx.cron",
      "deploy/arcteryx.logrotate",
      "docs/DEPLOY.md",
    ]) {
      assert.ok(fs.existsSync(path.join(ROOT_DIR, f)), `Missing deploy file: ${f}`);
    }
    results.push("PASS: deploy/arcteryx.env.example has variable names only and all deploy files exist");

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
