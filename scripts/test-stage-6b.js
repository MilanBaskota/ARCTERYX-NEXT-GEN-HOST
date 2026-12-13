const assert = require("assert");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { recordUptimeCheck, compactUptimeFile, aggregateUptime } = require("../lib/uptime");
const { PUBLIC_COLLECTION_SERIALIZERS } = require("../lib/publicData");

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
  const results = [];

  // 1. FAQ draft filtering via serializePublicCollection
  const faqSample = [
    { id: "q1", question: "Published one", answer: "Yes", category: "General", order: 2, published: true },
    { id: "q2", question: "Draft hidden", answer: "No", category: "General", order: 1, published: false },
    { id: "q3", question: "Legacy published", answer: "Sure", category: "Billing", order: 1 },
  ];
  const publicFaq = PUBLIC_COLLECTION_SERIALIZERS.faq(faqSample);
  assert.strictEqual(publicFaq.length, 2, "Draft FAQ must be excluded from public output");
  assert.strictEqual(publicFaq.some((item) => item.id === "q2"), false);
  results.push("PASS: FAQ serializer excludes drafts and keeps published items");

  // 2. Uptime aggregation: "Collecting data" when < 7 days, percentage when >= 7 days
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "arcteryx-uptime-"));
  const tmpFile = path.join(tmpDir, "uptime.jsonl");
  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;

  try {
    const emptyRes = aggregateUptime(tmpFile, now);
    assert.strictEqual(emptyRes.collecting, true);
    assert.strictEqual(emptyRes.overallPct, null);
    assert.strictEqual(emptyRes.daysRecorded, 0);

    // Record 3 days (< 7)
    for (let d = 0; d < 3; d += 1) {
      await recordUptimeCheck(tmpFile, { ok: true, nowMs: now - d * dayMs });
    }
    const underSeven = aggregateUptime(tmpFile, now);
    assert.strictEqual(underSeven.collecting, true);
    assert.strictEqual(underSeven.overallPct, null);
    assert.strictEqual(underSeven.daysRecorded, 3);
    results.push("PASS: Uptime reports collecting:true and null percentage when < 7 days");

    // Record 4 more days (total 7 days), including 1 failure out of 8 checks (87.5%)
    for (let d = 3; d < 6; d += 1) {
      await recordUptimeCheck(tmpFile, { ok: true, nowMs: now - d * dayMs });
    }
    await recordUptimeCheck(tmpFile, { ok: true, nowMs: now - 6 * dayMs });
    await recordUptimeCheck(tmpFile, { ok: false, nowMs: now - 6 * dayMs - 60000 });

    const sevenDays = aggregateUptime(tmpFile, now);
    assert.strictEqual(sevenDays.collecting, false);
    assert.strictEqual(sevenDays.daysRecorded, 7);
    assert.strictEqual(sevenDays.overallPct, 87.5);

    // Compact removes entries older than 90 days
    await recordUptimeCheck(tmpFile, { ok: false, nowMs: now - 95 * dayMs });
    await compactUptimeFile(tmpFile, now);
    const afterCompact = aggregateUptime(tmpFile, now);
    assert.strictEqual(afterCompact.daysRecorded, 7);
    assert.strictEqual(afterCompact.overallPct, 87.5);
    results.push("PASS: Uptime aggregates >= 7 days accurately and compacts > 90-day records");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // 3. Live /api/public/faq and /api/public/uptime endpoints
  process.env.NODE_ENV = "development";
  delete require.cache[require.resolve("../server.js")];
  const app = require("../server.js");
  const { server, baseUrl } = await startServer(app);
  try {
    const faqRes = await fetch(`${baseUrl}/api/public/faq`);
    assert.strictEqual(faqRes.status, 200);
    const faqJson = await faqRes.json();
    assert.ok(Array.isArray(faqJson) && faqJson.length >= 25, "Expected >= 25 published FAQs");
    assert.strictEqual(faqJson.every((q) => q.published !== false), true);
    results.push("PASS: /api/public/faq returns >= 25 published FAQs with no drafts");

    const upRes = await fetch(`${baseUrl}/api/public/uptime`);
    assert.strictEqual(upRes.status, 200);
    const upJson = await upRes.json();
    assert.strictEqual(typeof upJson.collecting, "boolean");
    assert.ok(Array.isArray(upJson.days));
    results.push("PASS: /api/public/uptime returns valid public uptime payload");
  } finally {
    await new Promise((res) => server.close(res));
  }

  console.log(results.join("\n"));
  console.log(`\nAll ${results.length} Stage 6B tests passed.`);
}

run().catch((err) => {
  console.error("Stage 6B tests failed:", err);
  process.exit(1);
});
