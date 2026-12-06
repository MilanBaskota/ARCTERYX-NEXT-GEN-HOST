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
const { createAdminCatalogRouter } = require("../lib/adminCatalogRoute");
const { createAdminRequestsRouter } = require("../lib/adminRequestsRoute");
const { createAdminMessagesRouter } = require("../lib/adminMessagesRoute");
const { createAdminDashboardRouter } = require("../lib/adminDashboardRoute");
const { verifyAdminSession, requireAdminSession } = require("../lib/adminSession");
const { readAllRequestsSync } = require("../lib/requests");

const ROOT_DIR = path.join(__dirname, "..");
const REAL_DATA_DIR = path.join(ROOT_DIR, "data");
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
  const json = await res.json().catch(() => ({}));
  return { status: res.status, headers: res.headers, setCookies: getSetCookies(res), json };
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

function validPlanBody(overrides = {}) {
  return {
    name: "Wood",
    enabled: true,
    featured: false,
    prices: { NPR: 500, INR: 310 },
    ramGb: 2,
    vCores: 1,
    storageGb: 10,
    backups: 2,
    highlights: ["2 GB RAM", "1 shared vCore (fair use)"],
    notes: "Confirmed pricing",
    ...overrides,
  };
}

async function run() {
  process.env.NODE_ENV = "development";
  const realServer = require("../server");
  const pickPublicSettings = realServer.locals.pickPublicSettings;

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "arcteryx-catalog-test-"));
  const dataDir = path.join(tmpDir, "data");
  fs.mkdirSync(dataDir, { recursive: true });
  for (const name of ["plans.json", "addons.json", "features.json", "settings.json"]) {
    fs.copyFileSync(path.join(REAL_DATA_DIR, name), path.join(dataDir, name));
  }
  // Add privateTestKey and enable showPanelLogin in the temp settings.json for testing
  const tmpSettingsPath = path.join(dataDir, "settings.json");
  const tmpSettings = JSON.parse(fs.readFileSync(tmpSettingsPath, "utf8"));
  tmpSettings.privateTestKey = "should-never-be-public";
  tmpSettings.showPanelLogin = true;
  fs.writeFileSync(tmpSettingsPath, JSON.stringify(tmpSettings, null, 2), "utf8");

  const staffFile = path.join(tmpDir, "staff.json");
  const auditFile = path.join(tmpDir, "audit.jsonl");
  const userDataDir = path.join(tmpDir, "chrome-profile");

  const ownerEmail = "owner@arcteryx.test";
  const ownerPass = "Owner-Catalog-Pass-1234!";
  const totpSecret = generateSecret();
  const ownerRec = createStaffRecord({
    email: ownerEmail,
    passwordHash: await hashPassword(ownerPass),
    role: "owner",
  });
  ownerRec.totpEnabled = true;
  ownerRec.totpSecret = totpSecret;
  await writeStaff([ownerRec], staffFile);

  const app = express();
  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: false,
        reportOnly: false,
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

  app.get("/api/public/:collection", (req, res) => {
    const allowed = new Set(["plans", "addons", "features", "settings"]);
    if (!allowed.has(req.params.collection)) return res.status(404).json({ error: "Not found" });
    const parsed = JSON.parse(fs.readFileSync(path.join(dataDir, `${req.params.collection}.json`), "utf8"));
    if (req.params.collection === "settings") {
      return res.json(pickPublicSettings(parsed));
    }
    return res.json(parsed);
  });

  app.use("/api/admin", (req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Robots-Tag", "noindex");
    next();
  });
  app.use("/api/admin/auth", createAdminAuthRouter({ isProd: false, staffFile, auditFile }));
  app.use("/api/admin/catalog", requireAdminSession({ staffFile }), createAdminCatalogRouter({ isProd: false, dataDir, auditFile }));
  app.use("/api/admin/requests", requireAdminSession({ staffFile }), createAdminRequestsRouter({
    isProd: false,
    requestsFile: path.join(tmpDir, "requests.jsonl"),
    stateFile: path.join(tmpDir, "request-state.json"),
    templatesFile: path.join(tmpDir, "reply-templates.json"),
    auditFile,
  }));
  app.use("/api/admin/messages", requireAdminSession({ staffFile }), createAdminMessagesRouter({
    isProd: false,
    messagesFile: path.join(tmpDir, "contact.jsonl"),
    stateFile: path.join(tmpDir, "contact-state.json"),
    auditFile,
  }));
  app.use("/api/admin/dashboard", requireAdminSession({ staffFile }), createAdminDashboardRouter({
    isProd: false,
    requestsFile: path.join(tmpDir, "requests.jsonl"),
    reqStateFile: path.join(tmpDir, "request-state.json"),
    messagesFile: path.join(tmpDir, "contact.jsonl"),
    msgStateFile: path.join(tmpDir, "contact-state.json"),
    dataDir,
    privateDir: tmpDir,
    auditFile,
    staffFile,
  }));
  app.use("/api/admin", requireAdminSession({ staffFile }), (req, res) => res.status(404).json({ error: "Not found" }));

  const PUBLIC_ADMIN_PATHS = new Set(["/login.html", "/2fa.html", "/2fa-setup.html"]);
  app.use(
    "/admin",
    async (req, res, next) => {
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("X-Robots-Tag", "noindex");
      const relPath = req.path || "/";
      if (PUBLIC_ADMIN_PATHS.has(relPath) || /\.(css|js)$/i.test(relPath)) return next();
      const session = await verifyAdminSession(req, { staffFile });
      if (!session) return res.redirect(302, "/admin/login.html");
      return next();
    },
    express.static(path.join(ROOT_DIR, "admin"))
  );
  app.use(express.static(path.join(ROOT_DIR, "public")));

  const { server, baseUrl } = await startServer(app);
  const results = [];

  try {
    // 1. 401 without session
    {
      const r1 = await apiReq(`${baseUrl}/api/admin/catalog/plans`);
      assert.strictEqual(r1.status, 401);
      const r2 = await apiReq(`${baseUrl}/api/admin/catalog/plans/wood`, {
        method: "PUT",
        body: validPlanBody(),
        origin: baseUrl,
      });
      assert.strictEqual(r2.status, 401);
      results.push("PASS: 401 without session on catalog endpoints");
    }

    // Sign in via API to get admin cookie
    const loginRes = await apiReq(`${baseUrl}/api/admin/auth/login`, {
      method: "POST",
      body: { email: ownerEmail, password: ownerPass },
      origin: baseUrl,
    });
    assert.strictEqual(loginRes.status, 200);
    const pendingCookie = `arcteryx_admin_pending=${extractCookieValue(loginRes.setCookies, "arcteryx_admin_pending")}`;
    const twoFaRes = await apiReq(`${baseUrl}/api/admin/auth/2fa/verify`, {
      method: "POST",
      body: { code: totpAt(totpSecret) },
      origin: baseUrl,
      cookie: pendingCookie,
    });
    assert.strictEqual(twoFaRes.status, 200);
    const adminCookie = `arcteryx_admin=${extractCookieValue(twoFaRes.setCookies, "arcteryx_admin")}`;

    // 2. Reject wrong Origin
    {
      const r = await apiReq(`${baseUrl}/api/admin/catalog/plans/wood`, {
        method: "PUT",
        body: validPlanBody(),
        origin: "https://evil.example.com",
        cookie: adminCookie,
      });
      assert.strictEqual(r.status, 403);
      assert.strictEqual(r.json.error.code, "FORBIDDEN_ORIGIN");
      results.push("PASS: wrong Origin rejected");
    }

    // 3. Reject unknown fields and id change
    {
      const r1 = await apiReq(`${baseUrl}/api/admin/catalog/plans/wood`, {
        method: "PUT",
        body: validPlanBody({ id: "hacked" }),
        origin: baseUrl,
        cookie: adminCookie,
      });
      assert.strictEqual(r1.status, 400);
      const r2 = await apiReq(`${baseUrl}/api/admin/catalog/plans/wood`, {
        method: "PUT",
        body: validPlanBody({ placeholder: false }),
        origin: baseUrl,
        cookie: adminCookie,
      });
      assert.strictEqual(r2.status, 400);
      results.push("PASS: unknown fields and id change rejected");
    }

    // 4. Reject negative / decimal / huge prices, price 0 on enabled item, and enabled plan missing a price
    {
      for (const badPrices of [
        { NPR: -1, INR: 100 },
        { NPR: 99.5, INR: 100 },
        { NPR: 1000001, INR: 100 },
        { NPR: 0, INR: 100 },
        { NPR: 100, INR: null },
      ]) {
        const r = await apiReq(`${baseUrl}/api/admin/catalog/plans/wood`, {
          method: "PUT",
          body: validPlanBody({ prices: badPrices }),
          origin: baseUrl,
          cookie: adminCookie,
        });
        assert.strictEqual(r.status, 400);
        assert.strictEqual(r.json.error.code, "VALIDATION");
      }
      results.push("PASS: negative, decimal, huge, zero prices on enabled item, and missing price rejected");
    }

    // 5. Explicit pricesFinal rules:
    // (a) Editing name on a placeholder plan with unchanged dummy prices keeps placeholder=true
    // (b) pricesFinal=true with both prices clears placeholder
    // (c) Changing one price without pricesFinal sets placeholder=true
    // (d) Removing one price on disabled item restores placeholder=true
    {
      // (a) Name-only edit keeps placeholder=true
      const rNameOnly = await apiReq(`${baseUrl}/api/admin/catalog/plans/wood`, {
        method: "PUT",
        body: validPlanBody({ name: "Wood Starter", prices: { NPR: 479, INR: 299 } }),
        origin: baseUrl,
        cookie: adminCookie,
      });
      assert.strictEqual(rNameOnly.status, 200);
      assert.strictEqual(rNameOnly.json.item.placeholder, true);
      assert.strictEqual(rNameOnly.json.item.confirmed, false);
      results.push("PASS: name-only edit keeps placeholder=true");

      // (b) pricesFinal=true with both prices clears placeholder
      const rConfirm = await apiReq(`${baseUrl}/api/admin/catalog/plans/wood`, {
        method: "PUT",
        body: validPlanBody({ prices: { NPR: 599, INR: 375 }, pricesFinal: true }),
        origin: baseUrl,
        cookie: adminCookie,
      });
      assert.strictEqual(rConfirm.status, 200);
      assert.strictEqual(rConfirm.json.item.placeholder, false);
      assert.strictEqual(rConfirm.json.item.confirmed, true);
      results.push("PASS: pricesFinal=true with both prices clears placeholder");

      // (c) Changed price without pricesFinal sets placeholder=true
      const rPriceChangedNoFinal = await apiReq(`${baseUrl}/api/admin/catalog/plans/wood`, {
        method: "PUT",
        body: validPlanBody({ prices: { NPR: 610, INR: 375 }, pricesFinal: false }),
        origin: baseUrl,
        cookie: adminCookie,
      });
      assert.strictEqual(rPriceChangedNoFinal.status, 200);
      assert.strictEqual(rPriceChangedNoFinal.json.item.placeholder, true);
      assert.strictEqual(rPriceChangedNoFinal.json.item.confirmed, false);
      results.push("PASS: changed price without pricesFinal sets placeholder=true");

      // (d) pricesFinal=true with only one price set is rejected
      const rFinalOnePrice = await apiReq(`${baseUrl}/api/admin/catalog/addons/addon-ram-1gb`, {
        method: "PUT",
        body: { name: "+1 GB RAM", enabled: false, prices: { NPR: 200, INR: null }, pricesFinal: true },
        origin: baseUrl,
        cookie: adminCookie,
      });
      assert.strictEqual(rFinalOnePrice.status, 400);
      assert.strictEqual(rFinalOnePrice.json.error.code, "VALIDATION");
      results.push("PASS: pricesFinal=true with only one price set is rejected");

      // (e) Removing one price on disabled item restores placeholder=true
      const rUnconfirm = await apiReq(`${baseUrl}/api/admin/catalog/addons/addon-ram-1gb`, {
        method: "PUT",
        body: { name: "+1 GB RAM", enabled: false, prices: { NPR: 200, INR: null } },
        origin: baseUrl,
        cookie: adminCookie,
      });
      assert.strictEqual(rUnconfirm.status, 200);
      assert.strictEqual(rUnconfirm.json.item.placeholder, true);
      assert.strictEqual(rUnconfirm.json.item.confirmed, false);
      results.push("PASS: removing one price on disabled item restores placeholder=true");
    }

    // 5b. Public settings allowlist omits privateTestKey
    {
      const settingsRes = await apiReq(`${baseUrl}/api/public/settings`);
      assert.strictEqual(settingsRes.status, 200);
      assert.strictEqual(Object.prototype.hasOwnProperty.call(settingsRes.json, "privateTestKey"), false);
      assert.strictEqual(settingsRes.json.panelUrl, "https://panel.watermelonmc.fun");
      results.push("PASS: /api/public/settings allowlist omits privateTestKey");
    }

    // 6. Featured is exclusive
    {
      const r = await apiReq(`${baseUrl}/api/admin/catalog/plans/stone`, {
        method: "PUT",
        body: validPlanBody({ name: "Stone", featured: true, ramGb: 4, vCores: 2, storageGb: 20, backups: 3 }),
        origin: baseUrl,
        cookie: adminCookie,
      });
      assert.strictEqual(r.status, 200);
      const plansRes = await apiReq(`${baseUrl}/api/admin/catalog/plans`, { cookie: adminCookie });
      const featuredPlans = plansRes.json.filter((p) => p.featured === true);
      assert.strictEqual(featuredPlans.length, 1);
      assert.strictEqual(featuredPlans[0].id, "stone");
      results.push("PASS: featured is exclusive across plans");
    }

    // 7. Two parallel saves do not corrupt the file & public /api/public/plans reflects changes
    {
      const [p1, p2] = await Promise.all([
        apiReq(`${baseUrl}/api/admin/catalog/plans/wood`, {
          method: "PUT",
          body: validPlanBody({ prices: { NPR: 650, INR: 410 } }),
          origin: baseUrl,
          cookie: adminCookie,
        }),
        apiReq(`${baseUrl}/api/admin/catalog/plans/diamond`, {
          method: "PUT",
          body: validPlanBody({ name: "Diamond", ramGb: 8, vCores: 4, storageGb: 50, backups: 7, prices: { NPR: 2400, INR: 1500 } }),
          origin: baseUrl,
          cookie: adminCookie,
        }),
      ]);
      assert.strictEqual(p1.status, 200);
      assert.strictEqual(p2.status, 200);
      const pubRes = await apiReq(`${baseUrl}/api/public/plans`);
      assert.strictEqual(pubRes.status, 200);
      assert.strictEqual(pubRes.json.find((p) => p.id === "wood").prices.NPR, 650);
      assert.strictEqual(pubRes.json.find((p) => p.id === "diamond").prices.INR, 1500);
      results.push("PASS: parallel saves safe and /api/public/plans reflects changes");
    }

    // 8. Audit entry written with changedFields, pricesFinal, and no price values
    {
      const entries = readAllRequestsSync(auditFile);
      const catEntry = entries.find((e) => e.action === "catalog.update" && e.meta?.itemId === "wood" && e.meta?.pricesFinal === true);
      assert.ok(catEntry, "Expected catalog.update audit entry with pricesFinal");
      assert.ok(Array.isArray(catEntry.meta.changedFields));
      const rawMeta = JSON.stringify(catEntry.meta);
      assert.ok(!rawMeta.includes("599") && !rawMeta.includes("375"), "Audit entry meta must not contain price values");
      results.push("PASS: catalog.update audit entry contains field names, pricesFinal, and no price values");
    }

    // 8b. No public page, data file, robots.txt, or sitemap.xml contains "/admin"
    {
      const walk = (dir) => {
        const out = [];
        for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
          const p = path.join(dir, ent.name);
          if (ent.isDirectory()) out.push(...walk(p));
          else if (ent.isFile()) out.push(p);
        }
        return out;
      };
      for (const f of [...walk(path.join(ROOT_DIR, "public")), ...walk(REAL_DATA_DIR)]) {
        if (f.includes(`${path.sep}private${path.sep}`)) continue;
        if (!/\.(html|json|txt|xml)$/i.test(f)) continue;
        const content = fs.readFileSync(f, "utf8");
        assert.ok(!content.includes("/admin"), `Unexpected /admin reference in ${f}`);
      }
      results.push("PASS: no public page, data file, robots.txt, or sitemap.xml contains /admin");
    }

    // 9. Browser test: log in, edit a plan in catalog.html, check 375px & 1280px, verify public plans.html shows new price in both currencies
    const cdpPort = 9280 + Math.floor(Math.random() * 40);
    const chrome = spawn(
      CHROME_PATH,
      [
        "--headless=new",
        "--disable-gpu",
        `--remote-debugging-port=${cdpPort}`,
        `--user-data-dir=${userDataDir}`,
        "--no-first-run",
        "--no-default-browser-check",
        "about:blank",
      ],
      { stdio: "ignore" }
    );

    try {
      const wsUrl = await getWsUrl(cdpPort);
      const cdp = await createCdp(wsUrl);
      await cdp.send("Page.enable");
      await cdp.send("Runtime.enable");
      await cdp.send("Log.enable");

      const evalJs = async (expression) => {
        const res = await cdp.send("Runtime.evaluate", {
          expression,
          awaitPromise: true,
          returnByValue: true,
        });
        if (res.exceptionDetails) throw new Error(res.exceptionDetails.text || "Eval error");
        return res.result?.value;
      };
      const waitForUrl = async (substr) => {
        const deadline = Date.now() + 6000;
        while (Date.now() < deadline) {
          const href = await evalJs("window.location.href");
          if (href && href.includes(substr)) return href;
          await new Promise((r) => setTimeout(r, 100));
        }
        throw new Error(`Timed out waiting for ${substr}`);
      };

      await cdp.send("Page.navigate", { url: `${baseUrl}/admin/login.html` });
      await new Promise((r) => setTimeout(r, 300));
      await evalJs(`(() => {
        document.getElementById('loginEmail').value = ${JSON.stringify(ownerEmail)};
        document.getElementById('loginPassword').value = ${JSON.stringify(ownerPass)};
        document.getElementById('loginForm').dispatchEvent(new Event('submit', { cancelable: true }));
      })()`);
      await waitForUrl("/admin/2fa.html");
      await new Promise((r) => setTimeout(r, 300));

      // Wait briefly if same 30s step was just used above? Generate fresh code for next step or shift clock?
      // Better: reset lastTotpStep on ownerRec for the browser login or wait? No, we can just reset lastTotpStep in staffFile!
      ownerRec.lastTotpStep = null;
      await writeStaff([ownerRec], staffFile);

      const code = totpAt(totpSecret);
      await evalJs(`(() => {
        document.getElementById('twoFaCode').value = ${JSON.stringify(code)};
        document.getElementById('twoFaForm').dispatchEvent(new Event('submit', { cancelable: true }));
      })()`);
      await waitForUrl("/admin/index.html");

      await cdp.send("Page.navigate", { url: `${baseUrl}/admin/catalog.html` });
      await new Promise((r) => setTimeout(r, 500));

      await cdp.send("Emulation.setDeviceMetricsOverride", { width: 375, height: 812, deviceScaleFactor: 2, mobile: true });
      await new Promise((r) => setTimeout(r, 150));
      assert.strictEqual(await evalJs("document.documentElement.scrollWidth > document.documentElement.clientWidth"), false, "Overflow at 375px");

      await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
      await new Promise((r) => setTimeout(r, 150));

      // Click Edit on wood plan, update NPR to 777 and INR to 488, save
      await evalJs("document.querySelector('.edit-item-btn[data-id=\"wood\"]').click()");
      await evalJs(`(() => {
        document.getElementById('editPriceNpr').value = '777';
        document.getElementById('editPriceInr').value = '488';
        document.getElementById('editorForm').dispatchEvent(new Event('submit', { cancelable: true }));
      })()`);
      await new Promise((r) => setTimeout(r, 500));

      // Visit public plans.html and check both NPR and INR prices + header Login link (no /admin links)
      await cdp.send("Page.navigate", { url: `${baseUrl}/plans.html` });
      const nprText = await evalJs(`new Promise((res, rej) => {
        const start = Date.now();
        const iv = setInterval(() => {
          const grid = document.getElementById('plansGrid');
          const loginLink = document.querySelector('#headerAuthSlot a');
          if (grid && grid.textContent.includes('777') && loginLink) { clearInterval(iv); res(grid.textContent); }
          if (Date.now() - start > 5000) { clearInterval(iv); rej(new Error('plansGrid/Login did not render: ' + (grid ? grid.textContent : 'missing'))); }
        }, 50);
      })`);
      assert.ok(nprText.includes("777"), `Expected NPR 777 on plans.html, got ${nprText}`);

      const headerInfo = await evalJs(`(() => {
        const loginLink = document.querySelector('#headerAuthSlot a');
        const allHrefs = Array.from(document.querySelectorAll('a[href]')).map(a => a.getAttribute('href'));
        return {
          loginText: loginLink ? loginLink.textContent.trim() : '',
          loginHref: loginLink ? loginLink.getAttribute('href') : '',
          loginRel: loginLink ? loginLink.getAttribute('rel') : '',
          hasAdminLink: allHrefs.some(h => h && h.includes('/admin')),
        };
      })()`);
      assert.strictEqual(headerInfo.loginText, "Panel login");
      assert.strictEqual(headerInfo.loginHref, "https://panel.watermelonmc.fun");
      assert.strictEqual(headerInfo.loginRel, "noopener");
      assert.strictEqual(headerInfo.hasAdminLink, false);

      await evalJs("document.querySelector('[data-currency-btn=\"INR\"]').click()");
      await new Promise((r) => setTimeout(r, 200));
      const inrText = await evalJs("document.getElementById('plansGrid').textContent");
      assert.ok(inrText.includes("488"), `Expected INR 488 on plans.html, got ${inrText}`);

      assert.strictEqual(cdp.consoleErrors.length, 0, `Console errors: ${cdp.consoleErrors.join("; ")}`);
      results.push("PASS: browser test logged in, edited plan, verified public plans.html prices and header Panel login (no /admin link)");
      cdp.close();
    } finally {
      chrome.kill();
      await new Promise((r) => setTimeout(r, 200));
    }

    console.log(results.join("\n"));
    console.log(`\nAll ${results.length} admin catalog tests passed.`);
  } finally {
    await new Promise((res) => server.close(res));
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // Ignore Windows Chrome lockfile cleanup
    }
  }
}

run().catch((err) => {
  console.error("TEST FAILED:", err);
  process.exit(1);
});
