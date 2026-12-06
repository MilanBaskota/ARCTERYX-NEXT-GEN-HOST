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
const { totpAt } = require("../lib/totp");
const { createAdminAuthRouter } = require("../lib/adminAuthRoute");
const { createAdminRequestsRouter } = require("../lib/adminRequestsRoute");
const { createAdminMessagesRouter } = require("../lib/adminMessagesRoute");
const { createAdminDashboardRouter } = require("../lib/adminDashboardRoute");
const { verifyAdminSession, requireAdminSession } = require("../lib/adminSession");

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
    const consoleLogs = [];
    let ignoreExpectedHttp = false;

    ws.addEventListener("open", () => {
      resolve({
        consoleErrors,
        consoleLogs,
        setIgnoreExpectedHttp(val) {
          ignoreExpectedHttp = Boolean(val);
        },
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
      } else if (msg.method === "Runtime.consoleAPICalled") {
        const text = (msg.params.args || []).map((a) => a.value || a.description || "").join(" ");
        consoleLogs.push(text);
        if (msg.params.type === "error") consoleErrors.push(text);
      } else if (msg.method === "Log.entryAdded" && msg.params?.entry?.level === "error") {
        const txt = msg.params.entry.text || "";
        if (ignoreExpectedHttp && /status of (401|429)/.test(txt)) return;
        consoleErrors.push(txt);
      }
    });

    ws.addEventListener("error", reject);
  });
}

async function run() {
  process.env.NODE_ENV = "development";
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "arcteryx-admin-pages-"));
  const staffFile = path.join(tmpDir, "staff.json");
  const auditFile = path.join(tmpDir, "audit.jsonl");
  const userDataDir = path.join(tmpDir, "chrome-profile");

  const ownerEmail = "owner@arcteryx.test";
  const pass1 = "Owner-Strong-Password-1234!";
  const pass2 = "Owner-New-Strong-Pass-5678!";
  const ownerHash = await hashPassword(pass1);
  await writeStaff([createStaffRecord({ email: ownerEmail, passwordHash: ownerHash, role: "owner" })], staffFile);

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
  app.use("/css", express.static(path.join(ROOT_DIR, "public", "css")));

  app.use("/api/admin", (req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Robots-Tag", "noindex");
    next();
  });
  app.use("/api/admin/auth", createAdminAuthRouter({ isProd: false, staffFile, auditFile }));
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
    dataDir: path.join(ROOT_DIR, "data"),
    privateDir: tmpDir,
    auditFile,
    staffFile,
  }));
  app.use("/api/admin", requireAdminSession({ staffFile }), (req, res) => {
    res.status(404).json({ error: "API route not found" });
  });

  const PUBLIC_ADMIN_PATHS = new Set(["/login.html", "/2fa.html", "/2fa-setup.html"]);
  app.use(
    "/admin",
    async (req, res, next) => {
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("X-Robots-Tag", "noindex");
      const relPath = req.path || "/";
      if (PUBLIC_ADMIN_PATHS.has(relPath) || /\.(css|js)$/i.test(relPath)) {
        return next();
      }
      const session = await verifyAdminSession(req, { staffFile });
      if (!session) return res.redirect(302, "/admin/login.html");
      return next();
    },
    express.static(path.join(ROOT_DIR, "admin"))
  );

  const { server, baseUrl } = await startServer(app);
  const cdpPort = 9240 + Math.floor(Math.random() * 50);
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

  const results = [];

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
      if (res.exceptionDetails) {
        throw new Error(res.exceptionDetails.text || "Eval error");
      }
      return res.result?.value;
    };

    const waitForUrl = async (substr, timeoutMs = 6000) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const href = await evalJs("window.location.href");
        if (href && href.includes(substr)) return href;
        await new Promise((r) => setTimeout(r, 100));
      }
      throw new Error(`Timed out waiting for URL containing ${substr}; got ${await evalJs("window.location.href")}`);
    };

    const typeText = async (text) => {
      await cdp.send("Input.insertText", { text });
    };

    const pressKey = async (key, code, keyCode, charText = "") => {
      await cdp.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key, code, windowsVirtualKeyCode: keyCode });
      if (charText) {
        await cdp.send("Input.dispatchKeyEvent", { type: "char", text: charText, unmodifiedText: charText });
      }
      await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode: keyCode });
    };

    const checkNoOverflowAt = async (width, label) => {
      await cdp.send("Emulation.setDeviceMetricsOverride", {
        width,
        height: 812,
        deviceScaleFactor: width < 500 ? 2 : 1,
        mobile: width < 500,
      });
      await new Promise((r) => setTimeout(r, 150));
      const overflow = await evalJs("document.documentElement.scrollWidth > document.documentElement.clientWidth");
      assert.strictEqual(overflow, false, `Horizontal overflow at ${width}px on ${label}`);
    };

    // 1. Navigate to login.html, check 375px & 1280px, test keyboard-only login -> 2fa-setup.html
    await cdp.send("Page.navigate", { url: `${baseUrl}/admin/login.html` });
    await new Promise((r) => setTimeout(r, 400));
    await checkNoOverflowAt(375, "login.html");
    await checkNoOverflowAt(1280, "login.html");

    // Keyboard-only login: focus email, type, Tab, type password, Enter
    await evalJs("document.getElementById('loginEmail').focus()");
    await typeText(ownerEmail);
    await pressKey("Tab", "Tab", 9);
    await typeText(pass1);
    await pressKey("Enter", "Enter", 13, "\r");

    await waitForUrl("/admin/2fa-setup.html");
    await new Promise((r) => setTimeout(r, 400));
    await checkNoOverflowAt(375, "2fa-setup.html");
    await checkNoOverflowAt(1280, "2fa-setup.html");

    const secretGroups = await evalJs("document.getElementById('setupSecretText').textContent");
    const secret = secretGroups.replace(/\s+/g, "");
    assert.ok(secret.length >= 16, "Expected 2FA setup secret");

    // Enter TOTP code via keyboard and submit
    const totp1 = totpAt(secret);
    await evalJs("document.getElementById('setupCodeInput').focus()");
    await typeText(totp1);
    await pressKey("Enter", "Enter", 13, "\r");

    await evalJs(`new Promise((res, rej) => {
      const start = Date.now();
      const iv = setInterval(() => {
        if (!document.getElementById('recoveryWrap').hidden) { clearInterval(iv); res(true); }
        if (Date.now() - start > 5000) { clearInterval(iv); rej(new Error('Recovery wrap not visible')); }
      }, 50);
    })`);

    const recoveryCodes = await evalJs(
      "Array.from(document.querySelectorAll('#recoveryGrid .recovery-code')).map(el => el.textContent)"
    );
    assert.strictEqual(recoveryCodes.length, 8);

    // Check no secret/recovery code in localStorage, sessionStorage, URL, or console
    const storageDump = await evalJs("JSON.stringify({ ls: localStorage, ss: sessionStorage, url: location.href })");
    const combinedLogs = `${storageDump}\n${cdp.consoleLogs.join("\n")}`;
    assert.ok(!combinedLogs.includes(secret), "Secret leaked into storage/URL/console");
    for (const rc of recoveryCodes) {
      assert.ok(!combinedLogs.includes(rc), "Recovery code leaked into storage/URL/console");
    }

    // Check the required checkbox and press Continue via keyboard
    await evalJs("document.getElementById('savedCodesCheck').focus()");
    await pressKey(" ", "Space", 32, " ");
    await pressKey("Tab", "Tab", 9);
    await pressKey("Enter", "Enter", 13, "\r");

    await waitForUrl("/admin/index.html");
    await new Promise((r) => setTimeout(r, 400));
    await checkNoOverflowAt(375, "index.html");
    await checkNoOverflowAt(1280, "index.html");

    const welcomeText = await evalJs("document.getElementById('dashboardWelcome').textContent");
    assert.ok(welcomeText.includes(ownerEmail));
    const navLabels = await evalJs("Array.from(document.querySelectorAll('.sidebar-nav .nav-link')).map(a => a.childNodes[0].textContent.trim())");
    assert.ok(navLabels.includes("Dashboard") && navLabels.includes("Requests") && navLabels.includes("Plans & add-ons"));
    results.push("PASS: keyboard-only login, 2FA enrolment, one-time recovery codes, and dashboard shell");

    // 2. Log out and confirm Back button does not show the dashboard (no-store)
    await evalJs("document.getElementById('userMenuBtn').click()");
    await evalJs("document.getElementById('adminLogoutBtn').click()");
    await waitForUrl("/admin/login.html");

    await cdp.send("Runtime.evaluate", { expression: "window.history.back()" });
    await new Promise((r) => setTimeout(r, 600));
    const afterBackUrl = await evalJs("window.location.href");
    assert.ok(afterBackUrl.includes("/admin/login.html"), `Expected Back button to stay/redirect to login, got ${afterBackUrl}`);
    results.push("PASS: logout and Back button do not expose cached dashboard");

    // 3. Wrong password shows generic message; lock appears after repeated failures
    const submitAndWaitForError = async (passwordVal) => {
      await evalJs(`(() => {
        document.getElementById('loginError').hidden = true;
        document.getElementById('loginEmail').value = ${JSON.stringify(ownerEmail)};
        document.getElementById('loginPassword').value = ${JSON.stringify(passwordVal)};
        document.getElementById('loginForm').dispatchEvent(new Event('submit', { cancelable: true }));
      })()`);
      return evalJs(`new Promise((res, rej) => {
        const start = Date.now();
        const iv = setInterval(() => {
          const el = document.getElementById('loginError');
          if (el && !el.hidden && el.textContent) { clearInterval(iv); res(el.textContent); }
          if (Date.now() - start > 5000) { clearInterval(iv); rej(new Error('loginError did not appear')); }
        }, 40);
      })`);
    };

    cdp.setIgnoreExpectedHttp(true);
    await cdp.send("Page.navigate", { url: `${baseUrl}/admin/login.html` });
    await new Promise((r) => setTimeout(r, 300));
    for (let i = 1; i <= 8; i += 1) {
      const errText = await submitAndWaitForError("wrong-pass-attempt");
      if (i === 1) {
        assert.strictEqual(errText, "Invalid email or password.");
      }
    }
    // 9th attempt triggers lock message
    const lockText = await submitAndWaitForError(pass1);
    cdp.setIgnoreExpectedHttp(false);
    assert.ok(/locked/i.test(lockText), `Expected lock message, got: ${lockText}`);
    results.push("PASS: wrong password shows generic message and lockout message appears after failures");

    // 4. Unlock in staffFile for account page tests (change password + log-out-all + 2fa.html check)
    const staff2 = await hashPassword(pass1);
    const rec2 = createStaffRecord({ email: ownerEmail, passwordHash: staff2, role: "owner" });
    rec2.totpEnabled = true;
    rec2.totpSecret = secret;
    await writeStaff([rec2], staffFile);

    // Clear IP rate limiter by hitting a fresh server? We only did 9 attempts + 1 enrol = 10? Wait: loginIpLimiter allows 10 per 15m;
    // let's create a fresh app2 for the second login -> 2fa -> account -> logout-all check so IP limiter doesn't block us!
    await cdp.close();
    await new Promise((res) => server.close(res));

    const app2 = express();
    app2.use(express.json());
    app2.use(cookieParser());
    app2.use("/css", express.static(path.join(ROOT_DIR, "public", "css")));
    app2.use("/api/admin/auth", createAdminAuthRouter({ isProd: false, staffFile, auditFile }));
    app2.use("/api/admin/requests", requireAdminSession({ staffFile }), createAdminRequestsRouter({
      isProd: false,
      requestsFile: path.join(tmpDir, "requests.jsonl"),
      stateFile: path.join(tmpDir, "request-state.json"),
      templatesFile: path.join(tmpDir, "reply-templates.json"),
      auditFile,
    }));
    app2.use("/api/admin/messages", requireAdminSession({ staffFile }), createAdminMessagesRouter({
      isProd: false,
      messagesFile: path.join(tmpDir, "contact.jsonl"),
      stateFile: path.join(tmpDir, "contact-state.json"),
      auditFile,
    }));
    app2.use("/api/admin/dashboard", requireAdminSession({ staffFile }), createAdminDashboardRouter({
      isProd: false,
      requestsFile: path.join(tmpDir, "requests.jsonl"),
      reqStateFile: path.join(tmpDir, "request-state.json"),
      messagesFile: path.join(tmpDir, "contact.jsonl"),
      msgStateFile: path.join(tmpDir, "contact-state.json"),
      dataDir: path.join(ROOT_DIR, "data"),
      privateDir: tmpDir,
      auditFile,
      staffFile,
    }));
    app2.use(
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

    const { server: srv2, baseUrl: baseUrl2 } = await startServer(app2);
    try {
      const wsUrl2 = await getWsUrl(cdpPort);
      const cdp2 = await createCdp(wsUrl2);
      await cdp2.send("Page.enable");
      await cdp2.send("Runtime.enable");
      await cdp2.send("Log.enable");

      const eval2 = async (expression) => {
        const res = await cdp2.send("Runtime.evaluate", {
          expression,
          awaitPromise: true,
          returnByValue: true,
        });
        if (res.exceptionDetails) throw new Error(res.exceptionDetails.text || "Eval error");
        return res.result?.value;
      };
      const wait2 = async (substr) => {
        const deadline = Date.now() + 6000;
        while (Date.now() < deadline) {
          const href = await eval2("window.location.href");
          if (href && href.includes(substr)) return href;
          await new Promise((r) => setTimeout(r, 100));
        }
        throw new Error(`Timed out waiting for ${substr}`);
      };

      await cdp2.send("Page.navigate", { url: `${baseUrl2}/admin/login.html` });
      await new Promise((r) => setTimeout(r, 300));
      await eval2(`(() => {
        document.getElementById('loginEmail').value = ${JSON.stringify(ownerEmail)};
        document.getElementById('loginPassword').value = ${JSON.stringify(pass1)};
        document.getElementById('loginForm').dispatchEvent(new Event('submit', { cancelable: true }));
      })()`);
      await wait2("/admin/2fa.html");
      await new Promise((r) => setTimeout(r, 300));

      const overflow2fa = await eval2("document.documentElement.scrollWidth > document.documentElement.clientWidth");
      assert.strictEqual(overflow2fa, false);

      const code2 = totpAt(secret);
      await eval2(`(() => {
        document.getElementById('twoFaCode').value = ${JSON.stringify(code2)};
        document.getElementById('twoFaForm').dispatchEvent(new Event('submit', { cancelable: true }));
      })()`);
      await wait2("/admin/index.html");

      // Navigate to account.html
      await cdp2.send("Page.navigate", { url: `${baseUrl2}/admin/account.html` });
      await new Promise((r) => setTimeout(r, 400));
      const overflowAcc = await eval2("document.documentElement.scrollWidth > document.documentElement.clientWidth");
      assert.strictEqual(overflowAcc, false);

      // Change password
      await eval2(`(() => {
        document.getElementById('currentPassword').value = ${JSON.stringify(pass1)};
        document.getElementById('newPassword').value = ${JSON.stringify(pass2)};
        document.getElementById('confirmPassword').value = ${JSON.stringify(pass2)};
        document.getElementById('changePasswordForm').dispatchEvent(new Event('submit', { cancelable: true }));
      })()`);
      await eval2(`new Promise((res, rej) => {
        const start = Date.now();
        const iv = setInterval(() => {
          if (!document.getElementById('pwSuccess').hidden) { clearInterval(iv); res(true); }
          if (Date.now() - start > 5000) { clearInterval(iv); rej(new Error('pwSuccess not shown')); }
        }, 50);
      })`);
      results.push("PASS: change password on account.html works and keeps session");

      // Log out of all devices using in-page confirmation box
      await eval2("document.getElementById('logoutAllTriggerBtn').click()");
      const confirmVisible = await eval2("!document.getElementById('logoutAllConfirmBox').hidden");
      assert.strictEqual(confirmVisible, true);
      await eval2("document.getElementById('logoutAllConfirmBtn').click()");
      await wait2("/admin/login.html");
      results.push("PASS: log-out-all on account.html redirects to login.html");

      const unexpectedCdp1 = cdp.consoleErrors.filter(
        (e) => !/Failed to load resource: the server responded with a status of (401|429)/.test(e)
      );
      const unexpectedCdp2 = cdp2.consoleErrors.filter(
        (e) => !/Failed to load resource: the server responded with a status of (401|429)/.test(e)
      );
      assert.strictEqual(unexpectedCdp1.length, 0, `Console errors: ${unexpectedCdp1.join("; ")}`);
      assert.strictEqual(unexpectedCdp2.length, 0, `Console errors: ${unexpectedCdp2.join("; ")}`);
      results.push("PASS: zero console errors and zero horizontal scroll at 375px & 1280px");

      cdp2.close();
    } finally {
      await new Promise((res) => srv2.close(res));
    }

    console.log(results.join("\n"));
    console.log(`\nAll ${results.length} admin-pages browser tests passed.`);
  } finally {
    chrome.kill();
    await new Promise((r) => setTimeout(r, 200));
    try {
      server.close();
    } catch {
      // already closed
    }
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // Windows Chrome may briefly hold lockfiles on user-data-dir
    }
  }
}

run().catch((err) => {
  console.error("TEST FAILED:", err);
  process.exit(1);
});
