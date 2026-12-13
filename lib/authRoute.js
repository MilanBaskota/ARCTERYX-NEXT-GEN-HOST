const express = require("express");
const {
  getClientIp,
  createJsonRateLimiter,
  verifyTurnstile,
  createIpFailureTracker,
  computeProgressiveDelayMs,
  sleep,
  requireJsonContentType,
  jsonBodyErrorHandler,
} = require("./security");
const { isAllowedOrigin } = require("./requestsRoute");
const {
  DEFAULT_STAFF_FILE,
  findStaffByEmail,
  updateStaffById,
  verifyPassword,
} = require("./staff");
const { issueFullSession } = require("./adminSession");
const { DEFAULT_AUDIT_FILE, logAudit } = require("./audit");
const {
  DEFAULT_ACCOUNTS_FILE,
  normalizeEmail,
  readAccountsSync,
  writeAccountsAtomic,
  withAccountsLock,
  findAccountByEmail,
  updateAccountById,
  hashCustomerPassword,
  createAccountRecord,
  verifyResetCodeHash,
} = require("./accounts");
const {
  issueCustomerSession,
  clearCustomerSession,
  requireCustomerSession,
} = require("./customerSession");
const {
  DEFAULT_REQUESTS_FILE,
  DEFAULT_STATE_FILE,
  readRequestsSafe,
  readStateMapSync,
  getRequestState,
} = require("./requestState");

const MAX_FAILED_LOGINS = 8;
const LOCK_DURATION_MS = 15 * 60 * 1000;
const TURNSTILE_THRESHOLD = 3;
const MIN_PASSWORD_LEN = 10;
const MAX_PASSWORD_LEN = 128;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function createAuthRouter({
  isProd = false,
  staffFile = DEFAULT_STAFF_FILE,
  accountsFile = DEFAULT_ACCOUNTS_FILE,
  auditFile = DEFAULT_AUDIT_FILE,
  requestsFile = DEFAULT_REQUESTS_FILE,
  reqStateFile = DEFAULT_STATE_FILE,
  verifyTurnstileImpl,
  nowFn = () => Date.now(),
} = {}) {
  const router = express.Router();
  const ipFailures = createIpFailureTracker({ windowMs: LOCK_DURATION_MS });

  const loginIpLimiter = createJsonRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 10,
    message: "Too many sign-in attempts. Please try again later.",
  });

  const registerIpLimiter = createJsonRateLimiter({
    windowMs: 60 * 60 * 1000,
    max: 5,
    message: "Too many registration attempts from this IP. Please try again later.",
  });

  const resetIpLimiter = createJsonRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 10,
    message: "Too many password reset attempts. Please try again later.",
  });

  router.use(express.json({ limit: "20kb" }));

  router.use((req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    if (req.method !== "POST") return next();
    const origin = req.get("origin");
    if (!isAllowedOrigin(origin, isProd)) {
      return res.status(403).json({
        error: { code: "FORBIDDEN_ORIGIN", message: "Request origin is not allowed." },
      });
    }
    return requireJsonContentType(req, res, next);
  });

  router.post("/login", loginIpLimiter, async (req, res) => {
    const email = normalizeEmail(req.body?.email);
    const password = typeof req.body?.password === "string" ? req.body.password : "";
    const rememberMe = Boolean(req.body?.rememberMe);
    const clientIp = getClientIp(req);
    const meta = { ip: clientIp, userAgent: req.get("user-agent") };
    const priorFailures = ipFailures.getFailures(clientIp, nowFn());
    const hasTurnstileSecret = Boolean((process.env.TURNSTILE_SECRET_KEY || "").trim());

    if (priorFailures >= TURNSTILE_THRESHOLD && hasTurnstileSecret) {
      const turnstileRes = await verifyTurnstile(req.body?.cfTurnstileToken, clientIp, {
        isProd,
        fetchImpl: verifyTurnstileImpl,
      });
      if (!turnstileRes.ok) {
        return res.status(turnstileRes.statusCode).json({
          error: {
            code: turnstileRes.code,
            message: turnstileRes.message,
            requireTurnstile: true,
          },
        });
      }
    }

    if (!email || !password) {
      await verifyPassword(password, null);
      await verifyPassword(password, null);
      const count = ipFailures.recordFailure(clientIp, nowFn());
      await sleep(computeProgressiveDelayMs(count));
      return res.status(401).json({
        error: {
          code: "INVALID_CREDENTIALS",
          message: "Incorrect email or password.",
          ...(count >= TURNSTILE_THRESHOLD && hasTurnstileSecret ? { requireTurnstile: true } : {}),
        },
      });
    }

    const staff = await findStaffByEmail(email, staffFile);
    const account = await findAccountByEmail(email, accountsFile);

    // Run bcrypt compare on both stores so response timing does not leak which store holds the email
    const [staffPassOk, custPassOk] = await Promise.all([
      verifyPassword(password, staff ? staff.passwordHash : null),
      verifyPassword(password, account ? account.passwordHash : null),
    ]);

    const nowMs = nowFn();

    if (staff) {
      if (staff.lockedUntil && nowMs < staff.lockedUntil) {
        await logAudit(staff.id, "login", { ...meta, result: "locked" }, auditFile);
        return res.status(429).json({
          error: { code: "ACCOUNT_LOCKED", message: "Account is temporarily locked. Please try again later." },
        });
      }

      if (!staffPassOk || staff.disabled === true) {
        let lockedNow = false;
        await updateStaffById(
          staff.id,
          (rec) => {
            const nextFailures = (rec.failedLogins || 0) + 1;
            if (nextFailures >= MAX_FAILED_LOGINS) {
              lockedNow = true;
              return { ...rec, failedLogins: 0, lockedUntil: nowMs + LOCK_DURATION_MS };
            }
            return { ...rec, failedLogins: nextFailures };
          },
          staffFile
        );
        const count = ipFailures.recordFailure(clientIp, nowMs);
        await sleep(computeProgressiveDelayMs(count));
        await logAudit(staff.id, "login", { ...meta, result: lockedNow ? "locked" : "failure" }, auditFile);
        return res.status(401).json({
          error: {
            code: "INVALID_CREDENTIALS",
            message: "Incorrect email or password.",
            ...(count >= TURNSTILE_THRESHOLD && hasTurnstileSecret ? { requireTurnstile: true } : {}),
          },
        });
      }

      ipFailures.clear(clientIp);
      await updateStaffById(
        staff.id,
        (rec) => ({ ...rec, failedLogins: 0, lockedUntil: null, lastLoginAt: new Date(nowMs).toISOString() }),
        staffFile
      );
      issueFullSession(res, staff, { isProd, iatMs: nowMs });
      await logAudit(staff.id, "login", { ...meta, result: "success" }, auditFile);
      return res.json({
        ok: true,
        kind: "staff",
        redirect: "/admin/index.html",
        mustChangePassword: Boolean(staff.mustChangePassword),
      });
    }

    if (account) {
      if (account.lockedUntil && nowMs < account.lockedUntil) {
        return res.status(429).json({
          error: { code: "ACCOUNT_LOCKED", message: "Account is temporarily locked. Please try again later." },
        });
      }

      if (!custPassOk || account.disabled === true) {
        await updateAccountById(
          account.id,
          (rec) => {
            const nextFailures = (rec.failedLogins || 0) + 1;
            if (nextFailures >= MAX_FAILED_LOGINS) {
              return { ...rec, failedLogins: 0, lockedUntil: nowMs + LOCK_DURATION_MS };
            }
            return { ...rec, failedLogins: nextFailures };
          },
          accountsFile
        );
        const count = ipFailures.recordFailure(clientIp, nowMs);
        await sleep(computeProgressiveDelayMs(count));
        return res.status(401).json({
          error: {
            code: "INVALID_CREDENTIALS",
            message: "Incorrect email or password.",
            ...(count >= TURNSTILE_THRESHOLD && hasTurnstileSecret ? { requireTurnstile: true } : {}),
          },
        });
      }

      ipFailures.clear(clientIp);
      await updateAccountById(
        account.id,
        (rec) => ({ ...rec, failedLogins: 0, lockedUntil: null, lastLoginAt: new Date(nowMs).toISOString() }),
        accountsFile
      );
      issueCustomerSession(res, account, { isProd, rememberMe, iatMs: nowMs });
      return res.json({
        ok: true,
        kind: "customer",
        redirect: "/account/dashboard.html",
      });
    }

    const count = ipFailures.recordFailure(clientIp, nowMs);
    await sleep(computeProgressiveDelayMs(count));
    return res.status(401).json({
      error: {
        code: "INVALID_CREDENTIALS",
        message: "Incorrect email or password.",
        ...(count >= TURNSTILE_THRESHOLD && hasTurnstileSecret ? { requireTurnstile: true } : {}),
      },
    });
  });

  router.post("/register", registerIpLimiter, async (req, res) => {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const email = normalizeEmail(body.email);
    const password = typeof body.password === "string" ? body.password : "";
    const clientIp = getClientIp(req);

    const turnstileRes = await verifyTurnstile(body.cfTurnstileToken, clientIp, {
      isProd,
      fetchImpl: verifyTurnstileImpl,
    });
    if (!turnstileRes.ok) {
      return res.status(turnstileRes.statusCode).json({
        error: { code: turnstileRes.code, message: turnstileRes.message },
      });
    }

    const fields = {};
    if (name.length < 2 || name.length > 80) {
      fields.name = "Display name must be between 2 and 80 characters.";
    }
    if (!email || email.length > 120 || !EMAIL_RE.test(email)) {
      fields.email = "Please enter a valid email address.";
    }
    if (password.length < MIN_PASSWORD_LEN || password.length > MAX_PASSWORD_LEN) {
      fields.password = `Password must be between ${MIN_PASSWORD_LEN} and ${MAX_PASSWORD_LEN} characters.`;
    }
    if (Object.keys(fields).length > 0) {
      return res.status(400).json({
        error: { code: "VALIDATION", message: "Please fix the highlighted fields.", fields },
      });
    }

    const genericSuccess = {
      ok: true,
      message: "Account created. You can now sign in.",
    };

    const existingStaff = await findStaffByEmail(email, staffFile);
    if (existingStaff) {
      await hashCustomerPassword(password);
      return res.status(201).json(genericSuccess);
    }

    const passwordHash = await hashCustomerPassword(password);
    await withAccountsLock(async () => {
      const records = readAccountsSync(accountsFile);
      if (records.some((a) => a && normalizeEmail(a.email) === email)) {
        return;
      }
      records.push(createAccountRecord({ name, email, passwordHash }));
      await writeAccountsAtomic(records, accountsFile);
    });

    return res.status(201).json(genericSuccess);
  });

  router.post("/logout", (req, res) => {
    clearCustomerSession(res, { isProd });
    return res.json({ ok: true });
  });

  router.get("/me", requireCustomerSession({ accountsFile }), (req, res) => {
    return res.json({ user: req.customer });
  });

  router.post("/change-password", requireCustomerSession({ accountsFile }), async (req, res) => {
    const currentPassword = typeof req.body?.currentPassword === "string" ? req.body.currentPassword : "";
    const newPassword = typeof req.body?.newPassword === "string" ? req.body.newPassword : "";

    if (!currentPassword) {
      return res.status(400).json({
        error: { code: "VALIDATION", message: "Please enter your current password." },
      });
    }
    if (newPassword.length < MIN_PASSWORD_LEN || newPassword.length > MAX_PASSWORD_LEN) {
      return res.status(400).json({
        error: { code: "VALIDATION", message: `New password must be between ${MIN_PASSWORD_LEN} and ${MAX_PASSWORD_LEN} characters.` },
      });
    }

    const passOk = await verifyPassword(currentPassword, req.customerAccount.passwordHash);
    if (!passOk) {
      return res.status(401).json({
        error: { code: "INVALID_PASSWORD", message: "Current password is incorrect." },
      });
    }

    const nextHash = await hashCustomerPassword(newPassword);
    const changedAt = nowFn();
    const updated = await updateAccountById(
      req.customer.id,
      (rec) => ({
        ...rec,
        passwordHash: nextHash,
        passwordChangedAt: changedAt,
        sessionsValidAfter: changedAt,
      }),
      accountsFile
    );

    issueCustomerSession(res, updated || req.customerAccount, { isProd, iatMs: changedAt + 1 });
    return res.json({ ok: true, message: "Password updated. Other sessions have been signed out." });
  });

  router.post("/reset-with-code", resetIpLimiter, async (req, res) => {
    const email = normalizeEmail(req.body?.email);
    const code = typeof req.body?.code === "string" ? req.body.code.trim() : "";
    const newPassword = typeof req.body?.newPassword === "string" ? req.body.newPassword : "";

    if (!email || !EMAIL_RE.test(email) || !code || newPassword.length < MIN_PASSWORD_LEN || newPassword.length > MAX_PASSWORD_LEN) {
      return res.status(400).json({
        error: {
          code: "VALIDATION",
          message: `Enter a valid email, reset code, and a new password (${MIN_PASSWORD_LEN}+ characters).`,
        },
      });
    }

    const account = await findAccountByEmail(email, accountsFile);
    const nowMs = nowFn();
    const codeValid = Boolean(
      account &&
      account.disabled !== true &&
      account.resetCodeHash &&
      account.resetCodeExpiresAt &&
      nowMs <= account.resetCodeExpiresAt &&
      verifyResetCodeHash(code, account.resetCodeHash)
    );

    if (!codeValid) {
      return res.status(400).json({
        error: { code: "INVALID_RESET_CODE", message: "Invalid or expired reset code." },
      });
    }

    const nextHash = await hashCustomerPassword(newPassword);
    await updateAccountById(
      account.id,
      (rec) => ({
        ...rec,
        passwordHash: nextHash,
        resetCodeHash: null,
        resetCodeExpiresAt: null,
        failedLogins: 0,
        lockedUntil: null,
        passwordChangedAt: nowMs,
        sessionsValidAfter: nowMs,
      }),
      accountsFile
    );

    return res.json({ ok: true, message: "Password reset. You can now sign in." });
  });

  router.get("/requests", requireCustomerSession({ accountsFile }), (req, res) => {
    const email = normalizeEmail(req.customer.email);
    const { records } = readRequestsSafe(requestsFile);
    const stateMap = readStateMapSync(reqStateFile);
    const items = records
      .filter(
        (r) =>
          r &&
          (normalizeEmail(r.accountEmail) === email ||
            (String(r.contactMethod || "").trim().toLowerCase() === "email" &&
              normalizeEmail(r.contact) === email))
      )
      .reverse()
      .map((r) => ({
        reference: r.reference,
        createdAt: r.createdAt,
        planName: r.planName || r.planId,
        currency: r.currency,
        quotedPrice: r.quotedPrice,
        software: r.software,
        serverName: r.serverName,
        status: getRequestState(stateMap, r.reference).status,
      }));
    return res.json({ items });
  });

  router.use(jsonBodyErrorHandler);
  return router;
}

module.exports = {
  createAuthRouter,
};
