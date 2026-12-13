const assert = require("assert");
const http = require("http");
const express = require("express");
const { getClientIp } = require("../lib/security");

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

  // 1. getClientIp ignores CF-Connecting-IP when trust proxy is false, honors it when true
  {
    const mockReqNoProxy = {
      app: { get: () => false },
      get: (h) => (h.toLowerCase() === "cf-connecting-ip" ? "203.0.113.50" : null),
      ip: "127.0.0.1",
      socket: { remoteAddress: "127.0.0.1" },
    };
    assert.strictEqual(getClientIp(mockReqNoProxy), "127.0.0.1");

    const mockReqWithProxy = {
      app: { get: () => 1 },
      get: (h) => (h.toLowerCase() === "cf-connecting-ip" ? "203.0.113.50" : null),
      ip: "127.0.0.1",
      socket: { remoteAddress: "127.0.0.1" },
    };
    assert.strictEqual(getClientIp(mockReqWithProxy), "203.0.113.50");
    results.push("PASS: getClientIp ignores CF-Connecting-IP without TRUST_PROXY and honors it with TRUST_PROXY");
  }

  // 2. Full production app simulation: 3x full page loads (HTML + static assets + public APIs) -> zero 429s
  const prevEnv = { ...process.env };
  process.env.NODE_ENV = "production";
  process.env.SITE_ORIGIN = "https://amd.watermelonmc.fun";
  process.env.REQUEST_SALT = "test_request_salt_at_least_32_characters_long_1234";
  process.env.ADMIN_JWT_SECRET = "test_admin_jwt_secret_at_least_32_characters_long_12";
  process.env.JWT_SECRET = "test_customer_jwt_secret_at_least_32_characters_long";
  process.env.TRUST_PROXY = "1";
  process.env.TURNSTILE_SECRET_KEY = "";

  delete require.cache[require.resolve("../server.js")];
  const app = require("../server.js");
  const { server, baseUrl } = await startServer(app);

  try {
    const pageAndAssets = [
      "/plans.html",
      "/css/tokens.css",
      "/css/base.css",
      "/js/layout.js",
      "/js/pages/plans.js",
      "/sitemap.xml",
      "/robots.txt",
    ];
    const publicApis = [
      "/api/public/features",
      "/api/public/settings",
      "/api/public/plans",
      "/api/public/addons",
      "/api/public/faq",
      "/api/public/site-popups",
      "/api/public/status",
      "/api/public/uptime",
    ];

    const browseIp = "198.51.100.10";
    for (let round = 1; round <= 3; round += 1) {
      for (const path of [...pageAndAssets, ...publicApis]) {
        const res = await fetch(`${baseUrl}${path}`, {
          headers: { "CF-Connecting-IP": browseIp },
        });
        assert.notStrictEqual(res.status, 429, `Unexpected 429 on round ${round} for ${path}`);
        if (path.startsWith("/css/") || path.startsWith("/js/") || path === "/sitemap.xml" || path === "/robots.txt") {
          assert.strictEqual(
            res.headers.get("x-ratelimit-limit"),
            null,
            `Static asset ${path} must be served before rate limiters`
          );
        }
        if (path.startsWith("/api/public/")) {
          assert.ok(res.headers.get("x-ratelimit-limit"), `Expected X-RateLimit-Limit on ${path}`);
          assert.ok(res.headers.get("x-ratelimit-remaining") !== null, `Expected X-RateLimit-Remaining on ${path}`);
        }
      }
    }
    results.push("PASS: 3 consecutive full page loads (HTML + static assets + all public APIs) returned zero 429s");

    // 3. Strict customer login limiter returns 429 with Retry-After and X-RateLimit headers
    const loginIp = "198.51.100.20";
    let login429 = null;
    for (let i = 0; i < 12; i += 1) {
      const res = await fetch(`${baseUrl}/api/auth/login`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: process.env.SITE_ORIGIN,
          "CF-Connecting-IP": loginIp,
        },
        body: JSON.stringify({ email: "nobody@example.com", password: "wrong-password-123" }),
      });
      if (res.status === 429) {
        login429 = { status: res.status, headers: res.headers, json: await res.json() };
        break;
      }
    }
    assert.ok(login429, "Expected /api/auth/login to return 429 after exceeding strict limit");
    assert.strictEqual(login429.json.error.code, "RATE_LIMITED");
    assert.ok(Number(login429.headers.get("retry-after")) >= 1, "Expected Retry-After header on 429");
    assert.ok(login429.headers.get("x-ratelimit-limit"), "Expected X-RateLimit-Limit header on 429");
    results.push("PASS: /api/auth/login returns 429 with RATE_LIMITED, Retry-After, and X-RateLimit headers");

    // 4. Strict admin login limiter returns 429 after exceeding strict limit
    const adminLoginIp = "198.51.100.30";
    let admin429 = false;
    for (let i = 0; i < 12; i += 1) {
      const res = await fetch(`${baseUrl}/api/admin/auth/login`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: process.env.SITE_ORIGIN,
          "CF-Connecting-IP": adminLoginIp,
        },
        body: JSON.stringify({ email: "nobody@example.com", password: "wrong-password-123" }),
      });
      if (res.status === 429) {
        admin429 = true;
        assert.ok(Number(res.headers.get("retry-after")) >= 1);
        break;
      }
    }
    assert.strictEqual(admin429, true, "Expected /api/admin/auth/login to return 429 after exceeding strict limit");
    results.push("PASS: /api/admin/auth/login returns 429 after strict limit");

    console.log(results.join("\n"));
    console.log(`\nAll ${results.length} rate-limit tests passed.`);
  } finally {
    await new Promise((res) => server.close(res));
    process.env = prevEnv;
  }
}

run().catch((err) => {
  console.error("Rate-limit tests failed:", err);
  process.exit(1);
});
