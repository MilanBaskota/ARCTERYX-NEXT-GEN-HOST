const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const { spawnSync } = require("child_process");
const express = require("express");

const { createRequestsRouter } = require("../lib/requestsRoute");
const { readAllRequestsSync, hashIp } = require("../lib/requests");
const { sendDiscord } = require("../lib/notify");

const ROOT_DIR = path.join(__dirname, "..");
const DATA_DIR = path.join(ROOT_DIR, "data");

function readSeedJson(name) {
  return JSON.parse(fs.readFileSync(path.join(DATA_DIR, `${name}.json`), "utf8"));
}

function startServer(app) {
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

function makeValidPayload(overrides = {}) {
  return {
    name: "Aarav Shrestha",
    contactMethod: "Discord",
    contact: "aarav#1234",
    country: "Nepal",
    planId: "starter",
    currency: "NPR",
    softwareId: "paper",
    version: "Latest stable",
    serverName: "nepal-smp-01",
    notes: "Starting a 10-player SMP.",
    agreeTerms: true,
    renderedAt: Date.now() - 5000,
    website: "",
    ...overrides,
  };
}

async function postJson(url, body, origin) {
  const headers = { "Content-Type": "application/json" };
  if (origin !== undefined) headers.Origin = origin;
  const res = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

async function run() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "arcteryx-req-test-"));
  const storageFile = path.join(tmpDir, "requests.jsonl");
  const discordCalls = [];

  const mockSendDiscord = async (record) => {
    return sendDiscord(record, {
      webhookUrl: "https://discord.example.test/api/webhooks/mock",
      fetchImpl: async (url, init) => {
        discordCalls.push({ url, body: JSON.parse(init.body) });
        return { ok: true, status: 204 };
      },
    });
  };

  // App 1: isolated router with temp storage and mocked Discord
  const testApp = express();
  testApp.use(
    "/api/requests",
    createRequestsRouter({
      readSeedJson,
      isProd: false,
      storageFile,
      sendDiscordImpl: mockSendDiscord,
    })
  );

  // App 2: real server.js app to verify static safety on /data/private/requests.jsonl
  // Keep NODE_ENV=development for the router/hashIp tests; test 11 explicitly tests production mode.
  process.env.NODE_ENV = "development";
  const realApp = require("../server");

  const results = [];
  const { server: testSrv, baseUrl } = await startServer(testApp);
  const { server: realSrv, baseUrl: realBaseUrl } = await startServer(realApp);

  try {
    // 1. Valid request is saved and returns a reference
    {
      const r = await postJson(`${baseUrl}/api/requests`, makeValidPayload(), baseUrl);
      assert.strictEqual(r.status, 200);
      assert.strictEqual(r.json.ok, true);
      assert.match(r.json.reference, /^ARC-[A-HJ-NP-Z2-9]{6}$/);
      const saved = readAllRequestsSync(storageFile);
      assert.strictEqual(saved.length, 1);
      assert.strictEqual(saved[0].reference, r.json.reference);
      const starterNpr = readSeedJson("plans").find((p) => p.id === "starter").prices.NPR;
      assert.strictEqual(saved[0].quotedPrice, starterNpr);
      assert.strictEqual(saved[0].notified, true);
      results.push("PASS: valid request saved and returned reference");
    }

    // 2. Invalid email-like contact, empty name, unknown plan id, and 5000-char note are rejected
    {
      const valApp = express();
      const valStorage = path.join(tmpDir, "val-requests.jsonl");
      valApp.use(
        "/api/requests",
        createRequestsRouter({
          readSeedJson,
          isProd: false,
          storageFile: valStorage,
          sendDiscordImpl: async () => false,
        })
      );
      const { server: valSrv, baseUrl: valBaseUrl } = await startServer(valApp);
      try {
        const badEmail = await postJson(
          `${valBaseUrl}/api/requests`,
          makeValidPayload({ contactMethod: "Email", contact: "not-an-email" }),
          valBaseUrl
        );
        assert.strictEqual(badEmail.status, 400);
        assert.strictEqual(badEmail.json.error.code, "VALIDATION");
        assert.ok(badEmail.json.error.fields.contact);

        const emptyName = await postJson(
          `${valBaseUrl}/api/requests`,
          makeValidPayload({ name: "   " }),
          valBaseUrl
        );
        assert.strictEqual(emptyName.status, 400);
        assert.strictEqual(emptyName.json.error.code, "VALIDATION");
        assert.ok(emptyName.json.error.fields.name);

        const badPlan = await postJson(
          `${valBaseUrl}/api/requests`,
          makeValidPayload({ planId: "netherite-pro" }),
          valBaseUrl
        );
        assert.strictEqual(badPlan.status, 400);
        assert.strictEqual(badPlan.json.error.code, "VALIDATION");
        assert.ok(badPlan.json.error.fields.planId);

        const longNote = await postJson(
          `${valBaseUrl}/api/requests`,
          makeValidPayload({ notes: "x".repeat(5000) }),
          valBaseUrl
        );
        assert.strictEqual(longNote.status, 400);
        assert.strictEqual(longNote.json.error.code, "VALIDATION");
        assert.ok(longNote.json.error.fields.notes);

        results.push("PASS: invalid email contact, empty name, unknown planId, and 5000-char note rejected");
      } finally {
        await new Promise((res) => valSrv.close(res));
      }
    }

    // 3. HTML string in name is stored as plain text (and verify escapeHtml renders it as plain text)
    {
      const xssName = "<script>alert(1)</script>";
      const r = await postJson(
        `${baseUrl}/api/requests`,
        makeValidPayload({ name: xssName, contact: "xss-user#0001", notes: "Hello @everyone!" }),
        baseUrl
      );
      assert.strictEqual(r.status, 200);
      const saved = readAllRequestsSync(storageFile);
      const rec = saved.find((item) => item.reference === r.json.reference);
      assert.strictEqual(rec.name, xssName);
      const escapeSrc = fs.readFileSync(path.join(ROOT_DIR, "public/js/ui/escape.js"), "utf8");
      const escapeMod = await import(`data:text/javascript;base64,${Buffer.from(escapeSrc).toString("base64")}`);
      assert.strictEqual(escapeMod.escapeHtml(rec.name), "&lt;script&gt;alert(1)&lt;/script&gt;");
      results.push("PASS: HTML string stored as plain text and escaped when rendered");
    }

    // 4. Discord mock check: @everyone does not mention anyone
    {
      const lastCall = discordCalls[discordCalls.length - 1];
      assert.ok(lastCall, "Expected Discord webhook call");
      assert.deepStrictEqual(lastCall.body.allowed_mentions, { parse: [] });
      const notesField = lastCall.body.embeds[0].fields.find((f) => f.name === "Notes");
      assert.ok(notesField.value.includes("\\@everyone"), "Expected @everyone to be escaped");
      results.push("PASS: mocked Discord call sets allowed_mentions.parse=[] and escapes @everyone");
    }

    // 5. Honeypot saves nothing
    {
      const beforeCount = readAllRequestsSync(storageFile).length;
      const r = await postJson(
        `${baseUrl}/api/requests`,
        makeValidPayload({ website: "https://spam.example", contact: "bot#9999" }),
        baseUrl
      );
      assert.strictEqual(r.status, 200);
      assert.strictEqual(r.json.ok, true);
      const afterCount = readAllRequestsSync(storageFile).length;
      assert.strictEqual(afterCount, beforeCount);
      results.push("PASS: honeypot returned fake ok and saved nothing");
    }

    // 6. Wrong Origin returns FORBIDDEN_ORIGIN
    {
      const r = await postJson(
        `${baseUrl}/api/requests`,
        makeValidPayload({ contact: "origin#1111" }),
        "https://evil.example.com"
      );
      assert.strictEqual(r.status, 403);
      assert.strictEqual(r.json.error.code, "FORBIDDEN_ORIGIN");
      results.push("PASS: wrong Origin returned FORBIDDEN_ORIGIN");
    }

    // 7. Two simultaneous requests both get saved with different references (isolated router)
    {
      const simApp = express();
      const simStorage = path.join(tmpDir, "sim-requests.jsonl");
      simApp.use(
        "/api/requests",
        createRequestsRouter({
          readSeedJson,
          isProd: false,
          storageFile: simStorage,
          sendDiscordImpl: async () => false,
        })
      );
      const { server: simSrv, baseUrl: simBaseUrl } = await startServer(simApp);
      try {
        const [a, b] = await Promise.all([
          postJson(`${simBaseUrl}/api/requests`, makeValidPayload({ contact: "simul-a#1111", planId: "iron" }), simBaseUrl),
          postJson(`${simBaseUrl}/api/requests`, makeValidPayload({ contact: "simul-b#2222", planId: "iron" }), simBaseUrl),
        ]);
        assert.strictEqual(a.status, 200);
        assert.strictEqual(b.status, 200);
        assert.notStrictEqual(a.json.reference, b.json.reference);
        const saved = readAllRequestsSync(simStorage);
        assert.strictEqual(saved.length, 2);
        assert.ok(saved.some((rec) => rec.reference === a.json.reference));
        assert.ok(saved.some((rec) => rec.reference === b.json.reference));
        results.push("PASS: two simultaneous requests saved with distinct references");
      } finally {
        await new Promise((res) => simSrv.close(res));
      }
    }

    // 8. Six rapid submissions return RATE_LIMITED (on fresh app instance so count is exact)
    {
      const rlApp = express();
      const rlStorage = path.join(tmpDir, "rl-requests.jsonl");
      rlApp.use(
        "/api/requests",
        createRequestsRouter({
          readSeedJson,
          isProd: false,
          storageFile: rlStorage,
          sendDiscordImpl: async () => false,
        })
      );
      const { server: rlSrv, baseUrl: rlBaseUrl } = await startServer(rlApp);
      try {
        let sixth = null;
        for (let i = 1; i <= 6; i += 1) {
          const resp = await postJson(
            `${rlBaseUrl}/api/requests`,
            makeValidPayload({ contact: `rl-${i}@example.com`, contactMethod: "Email" }),
            rlBaseUrl
          );
          if (i <= 5) {
            assert.strictEqual(resp.status, 200, `Expected 200 on request ${i}, got ${resp.status}`);
          } else {
            sixth = resp;
          }
        }
        assert.strictEqual(sixth.status, 429);
        assert.strictEqual(sixth.json.error.code, "RATE_LIMITED");
        results.push("PASS: six rapid submissions returned RATE_LIMITED");
      } finally {
        await new Promise((res) => rlSrv.close(res));
      }
    }

    // 9. data/private/requests.jsonl is NOT reachable at /data/private/requests.jsonl
    {
      const res = await fetch(`${realBaseUrl}/data/private/requests.jsonl`);
      assert.strictEqual(res.status, 404);
      results.push("PASS: /data/private/requests.jsonl returned 404");
    }

    // 10. Startup validation exits in production when SITE_ORIGIN or REQUEST_SALT is missing
    {
      const serverPath = path.join(ROOT_DIR, "server.js");
      const missingOrigin = spawnSync(process.execPath, [serverPath], {
        env: {
          ...process.env,
          NODE_ENV: "production",
          MOCK_API: "false",
          SITE_ORIGIN: "",
          REQUEST_SALT: "a".repeat(32),
        },
        encoding: "utf8",
      });
      assert.notStrictEqual(missingOrigin.status, 0);
      assert.ok(missingOrigin.stderr.includes("SITE_ORIGIN"), "Expected SITE_ORIGIN error on stderr");

      const missingSalt = spawnSync(process.execPath, [serverPath], {
        env: {
          ...process.env,
          NODE_ENV: "production",
          MOCK_API: "false",
          SITE_ORIGIN: "https://arcteryx.example.com",
          REQUEST_SALT: "",
        },
        encoding: "utf8",
      });
      assert.notStrictEqual(missingSalt.status, 0);
      assert.ok(missingSalt.stderr.includes("REQUEST_SALT"), "Expected REQUEST_SALT error on stderr");
      results.push("PASS: startup validation exits in production when SITE_ORIGIN or REQUEST_SALT is missing");
    }

    // 11. Dev default salt is never used in production
    {
      const savedEnv = process.env.NODE_ENV;
      const savedSalt = process.env.REQUEST_SALT;
      try {
        process.env.NODE_ENV = "production";
        process.env.REQUEST_SALT = "";
        assert.throws(() => hashIp("1.2.3.4"), /REQUEST_SALT/);
        results.push("PASS: dev default salt is never used in production");
      } finally {
        process.env.NODE_ENV = savedEnv;
        process.env.REQUEST_SALT = savedSalt;
      }
    }

    // 12. Discount computation and expiry in serializePlans
    {
      const { PUBLIC_COLLECTION_SERIALIZERS } = require("../lib/publicData");
      const active = PUBLIC_COLLECTION_SERIALIZERS.plans([
        {
          id: "iron",
          name: "Iron",
          enabled: true,
          prices: { NPR: 1200, INR: 750 },
          regularPrices: { NPR: 1500, INR: 1000 },
          offer: { enabled: true, label: "Launch offer", endsAt: "2099-12-31T00:00:00Z" },
        },
      ]);
      assert.strictEqual(active[0].discountPercent.NPR, 20);
      assert.strictEqual(active[0].discountPercent.INR, 25);

      const expired = PUBLIC_COLLECTION_SERIALIZERS.plans([
        {
          id: "iron",
          name: "Iron",
          enabled: true,
          prices: { NPR: 1200, INR: 750 },
          regularPrices: { NPR: 1500, INR: 1000 },
          offer: { enabled: true, label: "Old", endsAt: "2020-01-01T00:00:00Z" },
        },
      ]);
      assert.strictEqual(expired[0].offer, undefined);
      assert.strictEqual(expired[0].discountPercent, undefined);
      results.push("PASS: serializePlans computes discountPercent and hides expired offers");
    }

    console.log(results.join("\n"));
    console.log(`\nAll ${results.length} request tests passed.`);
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
