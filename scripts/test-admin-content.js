const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const { spawn } = require("child_process");
const express = require("express");
const helmet = require("helmet");
const cookieParser = require("cookie-parser");

const { writeStaff, hashPassword, createStaffRecord } = require("../lib/staff");
const { totpAt, generateSecret } = require("../lib/totp");
const { createAdminAuthRouter } = require("../lib/adminAuthRoute");
const { createAdminRequestsRouter } = require("../lib/adminRequestsRoute");
const { createAdminMessagesRouter } = require("../lib/adminMessagesRoute");
const { createAdminContentRouter } = require("../lib/adminContentRoute");
const { PUBLIC_SETTINGS_KEYS } = require("../lib/publicSettings");
const { requireAdminSession, verifyAdminSession } = require("../lib/adminSession");

const ROOT_DIR = path.join(__dirname, "..");
const CHROME_PATH = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";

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

async function apiReq(url, { method = "GET", body, origin, cookie } = {}) {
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
    // non-json
  }
  return { status: res.status, setCookies: getSetCookies(res), json, text };
}

async function getWsUrl(cdpPort) {
  for (let i = 0; i < 40; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${cdpPort}/json/list`);
      const targets = await res.json();
      const pageTarget = targets.find((t) => t.type === "page");
      if (pageTarget) return pageTarget.webSocketDebuggerUrl;
    } catch {
      // Wait for Chrome
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error("Chrome CDP not ready");
}

function createCdp(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let nextId = 1;
    const pending = new Map();
    const consoleErrors = [];

    ws.addEventListener("open", () => {
      resolve({
        consoleErrors,
        send(method, params = {}) {
          const id = nextId++;
          return new Promise((res, rej) => {
            pending.set(id, { res, rej });
            ws.send(JSON.stringify({ id, method, params }));
          });
        },
        close() {
          ws.close();
        },
      });
    });

    ws.addEventListener("message", (evt) => {
      const msg = JSON.parse(evt.data);
      if (msg.id && pending.has(msg.id)) {
        const { res, rej } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message));
        else res(msg.result);
      } else if (msg.method === "Runtime.exceptionThrown") {
        consoleErrors.push(msg.params?.exceptionDetails?.text || "Runtime exception");
      } else if (msg.method === "Runtime.consoleAPICalled" && msg.params?.type === "error") {
        consoleErrors.push((msg.params.args || []).map((a) => a.value || a.description || "").join(" "));
      } else if (msg.method === "Log.entryAdded" && msg.params?.entry?.level === "error") {
        consoleErrors.push(msg.params.entry.text);
      }
    });

    ws.addEventListener("error", reject);
  });
}

async function run() {
  process.env.NODE_ENV = "development";
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "arcteryx-cnt-"));
  const dataDir = path.join(tmpDir, "data");
  fs.mkdirSync(dataDir, { recursive: true });
  const staffFile = path.join(tmpDir, "staff.json");
  const auditFile = path.join(tmpDir, "audit.jsonl");
  const userDataDir = path.join(tmpDir, "chrome-profile");

  fs.writeFileSync(path.join(dataDir, "faq.json"), "[]", "utf8");
  fs.writeFileSync(path.join(dataDir, "articles.json"), "[]", "utf8");
  fs.writeFileSync(path.join(dataDir, "posts.json"), "[]", "utf8");
  fs.writeFileSync(path.join(dataDir, "announcements.json"), "[]", "utf8");
  fs.writeFileSync(
    path.join(dataDir, "status.json"),
    JSON.stringify({ updated: "2026-12-06", components: [{ id: "website", name: "Website", state: "operational" }], incidents: [], maintenance: [] }),
    "utf8"
  );
  fs.writeFileSync(
    path.join(dataDir, "settings.json"),
    JSON.stringify({ brandName: "ARCTERYX", indexing: false, siteUrl: "https://arcteryx.test", email: "hi@arcteryx.test" }),
    "utf8"
  );

  const ownerEmail = "owner@arcteryx.test";
  const ownerPass = "Owner-Cnt-1234!";
  const secret = generateSecret();
  const owner = createStaffRecord({ email: ownerEmail, passwordHash: await hashPassword(ownerPass), role: "owner" });
  owner.totpEnabled = true;
  owner.totpSecret = secret;

  const guestEmail = "guest@arcteryx.test";
  const guestPass = "Guest-Cnt-1234!";
  const guestSecret = generateSecret();
  const guest = createStaffRecord({ email: guestEmail, passwordHash: await hashPassword(guestPass), role: "guest" });
  guest.totpEnabled = true;
  guest.totpSecret = guestSecret;
  await writeStaff([owner, guest], staffFile);

  const app = express();
  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: false,
        directives: {
          defaultSrc: ["'none'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'"],
          imgSrc: ["'self'", "data:"],
          connectSrc: ["'self'"],
        },
      },
    })
  );
  app.use(express.json());
  app.use(cookieParser());
  app.use("/api/admin/auth", createAdminAuthRouter({ isProd: false, staffFile, auditFile }));
  app.use(
    "/api/admin/requests",
    requireAdminSession({ staffFile }),
    createAdminRequestsRouter({
      isProd: false,
      requestsFile: path.join(tmpDir, "requests.jsonl"),
      stateFile: path.join(tmpDir, "request-state.json"),
      paymentsFile: path.join(tmpDir, "payments.json"),
      auditFile,
    })
  );
  app.use(
    "/api/admin/messages",
    requireAdminSession({ staffFile }),
    createAdminMessagesRouter({
      isProd: false,
      messagesFile: path.join(tmpDir, "contact.jsonl"),
      stateFile: path.join(tmpDir, "contact-state.json"),
      auditFile,
    })
  );
  app.use("/api/admin/content", requireAdminSession({ staffFile }), createAdminContentRouter({ isProd: false, dataDir, auditFile }));
  app.use("/api/admin", requireAdminSession({ staffFile }), (req, res) => res.status(404).json({ error: "Not found" }));

  // Public endpoints backed by the same dataDir to verify live updates without restart
  app.get("/api/public/articles", (req, res) => res.json(JSON.parse(fs.readFileSync(path.join(dataDir, "articles.json"), "utf8"))));
  app.get("/api/public/settings", (req, res) => {
    const raw = JSON.parse(fs.readFileSync(path.join(dataDir, "settings.json"), "utf8"));
    const out = {};
    for (const k of PUBLIC_SETTINGS_KEYS) if (Object.prototype.hasOwnProperty.call(raw, k)) out[k] = raw[k];
    res.json(out);
  });

  const PUBLIC_ADMIN_PATHS = new Set(["/login.html", "/2fa.html", "/2fa-setup.html"]);
  app.use("/admin", (req, res, next) => {
    if (req.path.endsWith(".css") || req.path.endsWith(".js") || req.path.endsWith(".svg") || PUBLIC_ADMIN_PATHS.has(req.path)) {
      return next();
    }
    const admin = verifyAdminSession(req, { staffFile });
    if (!admin) return res.redirect(302, "/admin/login.html");
    return next();
  });
  app.use("/admin", express.static(path.join(ROOT_DIR, "admin")));
  app.use(express.static(path.join(ROOT_DIR, "public")));

  const { server, baseUrl } = await startServer(app);
  const results = [];
  let chromeProc = null;
  let cdp = null;

  try {
    // 1. 401/403/Origin
    assert.strictEqual((await apiReq(`${baseUrl}/api/admin/content/faq`)).status, 401);

    const l1 = await apiReq(`${baseUrl}/api/admin/auth/login`, { method: "POST", body: { email: ownerEmail, password: ownerPass }, origin: baseUrl });
    const s1 = await apiReq(`${baseUrl}/api/admin/auth/2fa/verify`, {
      method: "POST",
      body: { code: totpAt(secret) },
      origin: baseUrl,
      cookie: `arcteryx_admin_pending=${extractCookieValue(l1.setCookies, "arcteryx_admin_pending")}`,
    });
    const ownerCookie = `arcteryx_admin=${extractCookieValue(s1.setCookies, "arcteryx_admin")}`;

    const l2 = await apiReq(`${baseUrl}/api/admin/auth/login`, { method: "POST", body: { email: guestEmail, password: guestPass }, origin: baseUrl });
    const s2 = await apiReq(`${baseUrl}/api/admin/auth/2fa/verify`, {
      method: "POST",
      body: { code: totpAt(guestSecret) },
      origin: baseUrl,
      cookie: `arcteryx_admin_pending=${extractCookieValue(l2.setCookies, "arcteryx_admin_pending")}`,
    });
    const guestCookie = `arcteryx_admin=${extractCookieValue(s2.setCookies, "arcteryx_admin")}`;

    assert.strictEqual((await apiReq(`${baseUrl}/api/admin/content/faq`, { cookie: guestCookie })).status, 403);
    assert.strictEqual(
      (await apiReq(`${baseUrl}/api/admin/content/faq`, { method: "PUT", body: { data: [] }, origin: "https://evil.example", cookie: ownerCookie })).status,
      403
    );
    results.push("PASS: 401 without session, 403 without permission, and wrong Origin refused");

    // 2. Block types, slug collisions, XSS text stored as plain text, public endpoint updates without restart
    {
      const badBlock = await apiReq(`${baseUrl}/api/admin/content/articles`, {
        method: "PUT",
        body: {
          data: [
            { id: "a1", slug: "test-a1", title: "Bad", blocks: [{ type: "script", text: "alert(1)" }] },
          ],
        },
        origin: baseUrl,
        cookie: ownerCookie,
      });
      assert.strictEqual(badBlock.status, 400);

      const slugDup = await apiReq(`${baseUrl}/api/admin/content/articles`, {
        method: "PUT",
        body: {
          data: [
            { id: "a1", slug: "same-slug", title: "One", blocks: [{ type: "p", text: "First" }] },
            { id: "a2", slug: "same-slug", title: "Two", blocks: [{ type: "p", text: "Second" }] },
          ],
        },
        origin: baseUrl,
        cookie: ownerCookie,
      });
      assert.strictEqual(slugDup.status, 400);

      const xssArticle = {
        id: "art-xss",
        slug: "xss-article",
        title: "Safe Title",
        category: "Guides",
        summary: "Summary",
        updated: "2026-12-06",
        blocks: [{ type: "p", text: "<img src=x onerror=alert(1)>" }],
      };
      const okArt = await apiReq(`${baseUrl}/api/admin/content/articles`, {
        method: "PUT",
        body: { data: [xssArticle] },
        origin: baseUrl,
        cookie: ownerCookie,
      });
      assert.strictEqual(okArt.status, 200);

      const pubArt = await apiReq(`${baseUrl}/api/public/articles`);
      assert.strictEqual(pubArt.status, 200);
      assert.strictEqual(pubArt.json[0].blocks[0].text, "<img src=x onerror=alert(1)>");
      results.push("PASS: disallowed blocks and slug collisions rejected; XSS text stored as plain text and live without restart");
    }

    // 3. Settings: unknown keys rejected, https-only URLs, indexing confirmation, parallel saves
    {
      const badKey = await apiReq(`${baseUrl}/api/admin/content/settings`, {
        method: "PUT",
        body: { secretJwtKey: "nope" },
        origin: baseUrl,
        cookie: ownerCookie,
      });
      assert.strictEqual(badKey.status, 400);

      const badUrl = await apiReq(`${baseUrl}/api/admin/content/settings`, {
        method: "PUT",
        body: { siteUrl: "http://insecure.example" },
        origin: baseUrl,
        cookie: ownerCookie,
      });
      assert.strictEqual(badUrl.status, 400);

      const noConfirmIdx = await apiReq(`${baseUrl}/api/admin/content/settings`, {
        method: "PUT",
        body: { indexing: true },
        origin: baseUrl,
        cookie: ownerCookie,
      });
      assert.strictEqual(noConfirmIdx.status, 400);

      const okIdx = await apiReq(`${baseUrl}/api/admin/content/settings`, {
        method: "PUT",
        body: { indexing: true, confirmIndexing: "ENABLE", siteUrl: "https://launch.arcteryx.test" },
        origin: baseUrl,
        cookie: ownerCookie,
      });
      assert.strictEqual(okIdx.status, 200);
      assert.strictEqual(okIdx.json.data.indexing, true);

      // Parallel saves
      const [p1, p2] = await Promise.all([
        apiReq(`${baseUrl}/api/admin/content/settings`, { method: "PUT", body: { tagline: "Parallel A" }, origin: baseUrl, cookie: ownerCookie }),
        apiReq(`${baseUrl}/api/admin/content/settings`, { method: "PUT", body: { location: "Jhapa" }, origin: baseUrl, cookie: ownerCookie }),
      ]);
      assert.strictEqual(p1.status, 200);
      assert.strictEqual(p2.status, 200);

      const pubSettings = await apiReq(`${baseUrl}/api/public/settings`);
      assert.strictEqual(pubSettings.json.siteUrl, "https://launch.arcteryx.test");
      assert.strictEqual(pubSettings.json.location, "Jhapa");

      const auditRaw = fs.readFileSync(auditFile, "utf8");
      assert.ok(auditRaw.includes("settings.update"));
      assert.ok(!auditRaw.includes("Parallel A"));
      results.push("PASS: unknown keys & http URLs rejected, indexing confirmation enforced, parallel saves safe, audit has field names only");
    }

    // 4. Browser test on content.html & settings.html + public articles.html
    const cdpPort = 9360 + Math.floor(Math.random() * 40);
    chromeProc = spawn(
      CHROME_PATH,
      [
        "--headless=new",
        "--disable-gpu",
        "--no-sandbox",
        `--remote-debugging-port=${cdpPort}`,
        `--user-data-dir=${userDataDir}`,
        "about:blank",
      ],
      { stdio: "ignore" }
    );
    const wsUrl = await getWsUrl(cdpPort);
    cdp = await createCdp(wsUrl);
    await cdp.send("Runtime.enable");
    await cdp.send("Log.enable");
    await cdp.send("Page.enable");
    await cdp.send("Network.enable");
    await cdp.send("Network.setCookie", {
      name: "arcteryx_admin",
      value: ownerCookie.split("=")[1],
      domain: "127.0.0.1",
      path: "/",
      httpOnly: true,
      sameSite: "Strict",
    });

    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 375, height: 812, deviceScaleFactor: 1, mobile: true });
    for (const pg of ["content.html", "settings.html"]) {
      await cdp.send("Page.navigate", { url: `${baseUrl}/admin/${pg}` });
      await new Promise((r) => setTimeout(r, 500));
      const ok = await cdp.send("Runtime.evaluate", {
        expression: `document.documentElement.scrollWidth <= window.innerWidth`,
        returnByValue: true,
      });
      assert.strictEqual(ok.result.value, true, `Overflow at 375px on ${pg}`);
    }
    assert.strictEqual(cdp.consoleErrors.length, 0, `Console errors: ${cdp.consoleErrors.join("; ")}`);
    results.push("PASS: browser content & settings pages render at 375px with zero console errors");

    for (const line of results) console.log(line);
    console.log(`\nAll ${results.length} admin content tests passed.`);
  } finally {
    if (cdp) cdp.close();
    if (chromeProc) chromeProc.kill();
    server.close();
    setTimeout(() => {
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      } catch {
        // Windows Chrome handle cleanup
      }
    }, 200);
  }
}

run().catch((err) => {
  console.error("FAIL:", err);
  process.exit(1);
});
