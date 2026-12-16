const assert = require("assert");
const fs = require("fs");
const http = require("http");
const path = require("path");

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
  delete require.cache[require.resolve("../server.js")];
  const app = require("../server.js");
  const { server, baseUrl } = await startServer(app);
  const results = [];
  const helpfulFile = path.join(__dirname, "..", "data", "private", "article-helpful.json");
  const hadHelpful = fs.existsSync(helpfulFile);
  const prevHelpful = hadHelpful ? fs.readFileSync(helpfulFile, "utf8") : null;

  try {
    // 1. /api/public/ping returns 204 with no-store
    const ping1 = await fetch(`${baseUrl}/api/public/ping`);
    assert.strictEqual(ping1.status, 204);
    assert.strictEqual(ping1.headers.get("cache-control"), "no-store");
    results.push("PASS: /api/public/ping returns 204 with Cache-Control: no-store");

    // 2. /api/public/articles strips [TODO blocks
    const artsRes = await fetch(`${baseUrl}/api/public/articles`);
    assert.strictEqual(artsRes.status, 200);
    const artsText = await artsRes.text();
    assert.strictEqual(artsText.includes("[TODO"), false, "Public articles must hide [TODO blocks");
    results.push("PASS: /api/public/articles hides [TODO blocks");

    // 2b. /api/public/plans returns 6 published plans and hides disabled placeholders (spark, nova)
    const plansRes = await fetch(`${baseUrl}/api/public/plans`);
    assert.strictEqual(plansRes.status, 200);
    const plansJson = await plansRes.json();
    assert.strictEqual(plansJson.length, 6);
    assert.strictEqual(plansJson.some((p) => p.id === "spark" || p.id === "nova"), false);
    assert.strictEqual(plansJson.find((p) => p.id === "arcteryx")?.ports, 20);
    results.push("PASS: /api/public/plans exposes 6 published plans and hides disabled placeholders");

    // 3. /api/public/articles/helpful stores anonymous counts and validates origin/slug
    const badOrigin = await fetch(`${baseUrl}/api/public/articles/helpful`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "https://evil.example" },
      body: JSON.stringify({ slug: "connect-java-server", helpful: true }),
    });
    assert.strictEqual(badOrigin.status, 403);

    const okHelp = await fetch(`${baseUrl}/api/public/articles/helpful`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: baseUrl },
      body: JSON.stringify({ slug: "connect-java-server", helpful: true }),
    });
    assert.strictEqual(okHelp.status, 200);
    const okJson = await okHelp.json();
    assert.strictEqual(okJson.ok, true);
    assert.ok(okJson.counts.yes >= 1);
    results.push("PASS: /api/public/articles/helpful validates origin and records anonymous counts");

    // 4. /api/public/ping enforces rate limit (60/min)
    let hit429 = false;
    for (let i = 0; i < 65; i += 1) {
      const r = await fetch(`${baseUrl}/api/public/ping`);
      if (r.status === 429) {
        hit429 = true;
        break;
      }
    }
    assert.strictEqual(hit429, true, "Expected /api/public/ping to rate limit after 60 requests");
    results.push("PASS: /api/public/ping enforces per-IP rate limit");

    console.log(results.join("\n"));
    console.log(`\nAll ${results.length} Stage 6A public tests passed.`);
  } finally {
    await new Promise((res) => server.close(res));
    if (hadHelpful) fs.writeFileSync(helpfulFile, prevHelpful, "utf8");
    else if (fs.existsSync(helpfulFile)) fs.unlinkSync(helpfulFile);
  }
}

run().catch((err) => {
  console.error("TEST FAILED:", err);
  process.exit(1);
});
