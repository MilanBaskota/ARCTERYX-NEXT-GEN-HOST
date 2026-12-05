const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const express = require("express");

const { createContactRouter } = require("../lib/contactRoute");
const { readAllRequestsSync } = require("../lib/requests");
const { sendContactDiscord } = require("../lib/notify");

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

function makeValidContact(overrides = {}) {
  return {
    name: "Nima Lama",
    email: "nima@example.org",
    category: "Technical",
    serverName: "ktm-survival",
    message: "My Paper server will not start after adding a plugin.",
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
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "arcteryx-contact-test-"));
  const storageFile = path.join(tmpDir, "contact.jsonl");
  const discordCalls = [];

  const mockSendDiscord = async (record) => {
    return sendContactDiscord(record, {
      webhookUrl: "https://discord.example.test/api/webhooks/contact",
      fetchImpl: async (url, init) => {
        discordCalls.push({ url, body: JSON.parse(init.body) });
        return { ok: true, status: 204 };
      },
    });
  };

  const testApp = express();
  testApp.use(
    "/api/contact",
    createContactRouter({
      isProd: false,
      storageFile,
      sendDiscordImpl: mockSendDiscord,
    })
  );

  process.env.NODE_ENV = "development";
  const realApp = require("../server");

  const results = [];
  const { server: testSrv, baseUrl } = await startServer(testApp);
  const { server: realSrv, baseUrl: realBaseUrl } = await startServer(realApp);

  try {
    // 1. Valid message is saved and returns a reference
    {
      const r = await postJson(`${baseUrl}/api/contact`, makeValidContact(), baseUrl);
      assert.strictEqual(r.status, 200);
      assert.strictEqual(r.json.ok, true);
      assert.match(r.json.reference, /^MSG-[A-HJ-NP-Z2-9]{6}$/);
      const saved = readAllRequestsSync(storageFile);
      assert.strictEqual(saved.length, 1);
      assert.strictEqual(saved[0].reference, r.json.reference);
      assert.strictEqual(saved[0].notified, true);
      assert.strictEqual(discordCalls[0].body.embeds[0].title, "New message");
      results.push("PASS: valid contact message saved and returned MSG- reference");
    }

    // 2. Invalid email, empty name, short message, and unknown category are rejected
    {
      const valApp = express();
      valApp.use(
        "/api/contact",
        createContactRouter({
          isProd: false,
          storageFile: path.join(tmpDir, "val-contact.jsonl"),
          sendDiscordImpl: async () => false,
        })
      );
      const { server: valSrv, baseUrl: valBaseUrl } = await startServer(valApp);
      try {
        const badEmail = await postJson(`${valBaseUrl}/api/contact`, makeValidContact({ email: "invalid" }), valBaseUrl);
        assert.strictEqual(badEmail.status, 400);
        assert.strictEqual(badEmail.json.error.code, "VALIDATION");
        assert.ok(badEmail.json.error.fields.email);

        const emptyName = await postJson(`${valBaseUrl}/api/contact`, makeValidContact({ name: "  " }), valBaseUrl);
        assert.strictEqual(emptyName.status, 400);
        assert.strictEqual(emptyName.json.error.code, "VALIDATION");
        assert.ok(emptyName.json.error.fields.name);

        const shortMsg = await postJson(`${valBaseUrl}/api/contact`, makeValidContact({ message: "hi" }), valBaseUrl);
        assert.strictEqual(shortMsg.status, 400);
        assert.strictEqual(shortMsg.json.error.code, "VALIDATION");
        assert.ok(shortMsg.json.error.fields.message);

        const badCat = await postJson(`${valBaseUrl}/api/contact`, makeValidContact({ category: "Spam" }), valBaseUrl);
        assert.strictEqual(badCat.status, 400);
        assert.strictEqual(badCat.json.error.code, "VALIDATION");
        assert.ok(badCat.json.error.fields.category);

        results.push("PASS: invalid email, empty name, short message, and unknown category rejected");
      } finally {
        await new Promise((res) => valSrv.close(res));
      }
    }

    // 3. Honeypot saves nothing
    {
      const before = readAllRequestsSync(storageFile).length;
      const r = await postJson(
        `${baseUrl}/api/contact`,
        makeValidContact({ website: "https://bot.example", email: "bot@example.org" }),
        baseUrl
      );
      assert.strictEqual(r.status, 200);
      assert.strictEqual(r.json.ok, true);
      assert.strictEqual(readAllRequestsSync(storageFile).length, before);
      results.push("PASS: honeypot returned fake ok and saved nothing");
    }

    // 4. Wrong Origin is refused
    {
      const r = await postJson(
        `${baseUrl}/api/contact`,
        makeValidContact({ email: "origin@example.org" }),
        "https://evil.example.com"
      );
      assert.strictEqual(r.status, 403);
      assert.strictEqual(r.json.error.code, "FORBIDDEN_ORIGIN");
      results.push("PASS: wrong Origin returned FORBIDDEN_ORIGIN");
    }

    // 5. Mocked Discord call with @everyone and Report abuse title
    {
      const r = await postJson(
        `${baseUrl}/api/contact`,
        makeValidContact({
          email: "abuse@example.org",
          category: "Report abuse",
          message: "Server is attacking @everyone with spam bots.",
        }),
        baseUrl
      );
      assert.strictEqual(r.status, 200);
      const last = discordCalls[discordCalls.length - 1];
      assert.deepStrictEqual(last.body.allowed_mentions, { parse: [] });
      assert.strictEqual(last.body.embeds[0].title, "ABUSE REPORT");
      const msgField = last.body.embeds[0].fields.find((f) => f.name === "Message");
      assert.ok(msgField.value.includes("\\@everyone"), "Expected @everyone to be escaped");
      results.push("PASS: mocked Discord call escapes @everyone, sets allowed_mentions.parse=[], and uses ABUSE REPORT title");
    }

    // 6. Six rapid submissions return RATE_LIMITED
    {
      const rlApp = express();
      rlApp.use(
        "/api/contact",
        createContactRouter({
          isProd: false,
          storageFile: path.join(tmpDir, "rl-contact.jsonl"),
          sendDiscordImpl: async () => false,
        })
      );
      const { server: rlSrv, baseUrl: rlBaseUrl } = await startServer(rlApp);
      try {
        let sixth = null;
        for (let i = 1; i <= 6; i += 1) {
          const resp = await postJson(
            `${rlBaseUrl}/api/contact`,
            makeValidContact({ email: `rl-${i}@example.org`, message: `Rate limit test message #${i} long enough` }),
            rlBaseUrl
          );
          if (i <= 5) {
            assert.strictEqual(resp.status, 200);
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

    // 7. Two simultaneous messages both save with different references
    {
      const simApp = express();
      const simStorage = path.join(tmpDir, "sim-contact.jsonl");
      simApp.use(
        "/api/contact",
        createContactRouter({
          isProd: false,
          storageFile: simStorage,
          sendDiscordImpl: async () => false,
        })
      );
      const { server: simSrv, baseUrl: simBaseUrl } = await startServer(simApp);
      try {
        const [a, b] = await Promise.all([
          postJson(`${simBaseUrl}/api/contact`, makeValidContact({ email: "a@example.org", message: "Simultaneous message A test." }), simBaseUrl),
          postJson(`${simBaseUrl}/api/contact`, makeValidContact({ email: "b@example.org", message: "Simultaneous message B test." }), simBaseUrl),
        ]);
        assert.strictEqual(a.status, 200);
        assert.strictEqual(b.status, 200);
        assert.notStrictEqual(a.json.reference, b.json.reference);
        const saved = readAllRequestsSync(simStorage);
        assert.strictEqual(saved.length, 2);
        results.push("PASS: two simultaneous messages saved with distinct references");
      } finally {
        await new Promise((res) => simSrv.close(res));
      }
    }

    // 8. /data/private/contact.jsonl is NOT reachable by URL
    {
      const res = await fetch(`${realBaseUrl}/data/private/contact.jsonl`);
      assert.strictEqual(res.status, 404);
      results.push("PASS: /data/private/contact.jsonl returned 404");
    }

    console.log(results.join("\n"));
    console.log(`\nAll ${results.length} contact tests passed.`);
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
