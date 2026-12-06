const crypto = require("crypto");
const express = require("express");
const bcrypt = require("bcryptjs");
const rateLimit = require("express-rate-limit");

const {
  DEFAULT_STAFF_FILE,
  normalizeEmail,
  findStaffByEmail,
  findStaffById,
  updateStaffById,
  hashPassword,
  verifyPassword,
} = require("./staff");
const { generateSecret, formatSecretGroups, otpauthUrl, verifyTotp } = require("./totp");
const {
  issueFullSession,
  clearFullSession,
  issuePendingSession,
  clearPendingSession,
  verifyPendingToken,
  recordPendingFailure,
  consumePendingToken,
  verifyAdminSession,
  requireAdminSession,
} = require("./adminSession");
const { DEFAULT_AUDIT_FILE, logAudit } = require("./audit");
const { getPermissionsForRole } = require("./permissions");
const { isAllowedOrigin } = require("./requestsRoute");

const RECOVERY_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const MAX_FAILED_LOGINS = 8;
const LOCK_DURATION_MS = 15 * 60 * 1000;

function generateRecoveryCodes(count = 8) {
  const codes = [];
  for (let i = 0; i < count; i += 1) {
    let raw = "";
    for (let j = 0; j < 8; j += 1) {
      raw += RECOVERY_ALPHABET[crypto.randomInt(0, RECOVERY_ALPHABET.length)];
    }
    codes.push(`${raw.slice(0, 4)}-${raw.slice(4)}`);
  }
  return codes;
}

function normalizeRecoveryCode(code) {
  return String(code || "")
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, "");
}

function createAdminAuthRouter({
  isProd = false,
  staffFile = DEFAULT_STAFF_FILE,
  auditFile = DEFAULT_AUDIT_FILE,
} = {}) {
  const router = express.Router();

  const loginIpLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) => {
      res.status(429).json({
        error: {
          code: "RATE_LIMITED",
          message: "Too many login attempts. Please try again later.",
        },
      });
    },
  });

  router.use(express.json({ limit: "20kb" }));

  // Enforce Origin and Content-Type: application/json on all POST endpoints
  router.use((req, res, next) => {
    if (req.method !== "POST") return next();
    const origin = req.get("origin");
    if (!isAllowedOrigin(origin, isProd)) {
      return res.status(403).json({
        error: { code: "FORBIDDEN_ORIGIN", message: "Request origin is not allowed." },
      });
    }
    if (!req.is("application/json")) {
      return res.status(415).json({
        error: { code: "UNSUPPORTED_MEDIA_TYPE", message: "Content-Type must be application/json." },
      });
    }
    return next();
  });

  router.post("/login", loginIpLimiter, async (req, res) => {
    const email = normalizeEmail(req.body?.email);
    const password = typeof req.body?.password === "string" ? req.body.password : "";
    const meta = { ip: req.ip, userAgent: req.get("user-agent") };

    if (!email || !password) {
      await verifyPassword(password, null);
      await logAudit("anonymous", "login", { ...meta, result: "failure" }, auditFile);
      return res.status(401).json({
        error: { code: "INVALID_CREDENTIALS", message: "Invalid email or password." },
      });
    }

    const staff = await findStaffByEmail(email, staffFile);
    if (!staff) {
      await verifyPassword(password, null);
      await logAudit("anonymous", "login", { ...meta, result: "failure" }, auditFile);
      return res.status(401).json({
        error: { code: "INVALID_CREDENTIALS", message: "Invalid email or password." },
      });
    }

    if (staff.lockedUntil && Date.now() < staff.lockedUntil) {
      await verifyPassword(password, null);
      await logAudit(staff.id, "login", { ...meta, result: "locked" }, auditFile);
      return res.status(429).json({
        error: { code: "ACCOUNT_LOCKED", message: "Account is temporarily locked. Please try again later." },
      });
    }

    const passwordOk = await verifyPassword(password, staff.passwordHash);
    if (!passwordOk || staff.disabled === true) {
      let lockedNow = false;
      await updateStaffById(
        staff.id,
        (rec) => {
          const nextFailures = (rec.failedLogins || 0) + 1;
          if (nextFailures >= MAX_FAILED_LOGINS) {
            lockedNow = true;
            return {
              ...rec,
              failedLogins: 0,
              lockedUntil: Date.now() + LOCK_DURATION_MS,
            };
          }
          return { ...rec, failedLogins: nextFailures };
        },
        staffFile
      );

      await logAudit(staff.id, lockedNow ? "lockout" : "login", { ...meta, result: "failure" }, auditFile);
      return res.status(401).json({
        error: { code: "INVALID_CREDENTIALS", message: "Invalid email or password." },
      });
    }

    await updateStaffById(
      staff.id,
      (rec) => ({ ...rec, failedLogins: 0, lockedUntil: null }),
      staffFile
    );

    issuePendingSession(res, staff, { isProd });
    await logAudit(staff.id, "login", { ...meta, result: "success" }, auditFile);

    return res.json({
      ok: true,
      step: staff.totpEnabled ? "2fa" : "enrol",
    });
  });

  router.post("/2fa/verify", async (req, res) => {
    const meta = { ip: req.ip, userAgent: req.get("user-agent") };
    const pending = verifyPendingToken(req);
    if (!pending) {
      return res.status(401).json({
        error: { code: "UNAUTHORIZED", message: "2FA session expired or invalid. Please log in again." },
      });
    }

    const staff = await findStaffById(pending.id, staffFile);
    if (!staff || staff.disabled === true || !staff.totpEnabled || !staff.totpSecret) {
      clearPendingSession(res, { isProd });
      return res.status(401).json({
        error: { code: "UNAUTHORIZED", message: "2FA verification unavailable." },
      });
    }

    const rawCode = typeof req.body?.code === "string" ? req.body.code.trim() : "";
    let verified = false;
    let matchedStep = null;
    let usedRecoveryIndex = -1;

    if (/^\d{6}$/.test(rawCode.replace(/\s+/g, ""))) {
      const check = verifyTotp(staff.totpSecret, rawCode, {
        lastAcceptedStep: staff.lastTotpStep,
      });
      if (check.valid) {
        verified = true;
        matchedStep = check.step;
      }
    } else if (rawCode.length >= 6 && Array.isArray(staff.recoveryCodeHashes) && staff.recoveryCodeHashes.length > 0) {
      const normalized = normalizeRecoveryCode(rawCode);
      for (let i = 0; i < staff.recoveryCodeHashes.length; i += 1) {
        if (await bcrypt.compare(normalized, staff.recoveryCodeHashes[i])) {
          verified = true;
          usedRecoveryIndex = i;
          break;
        }
      }
    }

    if (!verified) {
      const destroyed = recordPendingFailure(pending.jti);
      if (destroyed) clearPendingSession(res, { isProd });
      await logAudit(staff.id, "2fa_verify", { ...meta, result: "failure" }, auditFile);
      return res.status(401).json({
        error: {
          code: "INVALID_2FA_CODE",
          message: destroyed ? "Too many invalid codes. Please log in again." : "Invalid verification code.",
        },
      });
    }

    await updateStaffById(
      staff.id,
      (rec) => {
        const next = { ...rec };
        if (matchedStep !== null) {
          next.lastTotpStep = matchedStep;
        }
        if (usedRecoveryIndex !== -1 && Array.isArray(next.recoveryCodeHashes)) {
          next.recoveryCodeHashes = next.recoveryCodeHashes.filter((_, idx) => idx !== usedRecoveryIndex);
        }
        return next;
      },
      staffFile
    );

    consumePendingToken(pending.jti);
    clearPendingSession(res, { isProd });
    issueFullSession(res, staff, { isProd });
    await logAudit(staff.id, "2fa_verify", { ...meta, result: "success" }, auditFile);

    return res.json({ ok: true, email: staff.email, role: staff.role });
  });

  router.post("/2fa/enrol/start", async (req, res) => {
    const meta = { ip: req.ip, userAgent: req.get("user-agent") };
    const pending = verifyPendingToken(req);
    if (!pending) {
      return res.status(401).json({
        error: { code: "UNAUTHORIZED", message: "2FA enrolment session expired. Please log in again." },
      });
    }

    const staff = await findStaffById(pending.id, staffFile);
    if (!staff || staff.disabled === true) {
      clearPendingSession(res, { isProd });
      return res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Account unavailable." } });
    }
    if (staff.totpEnabled) {
      return res.status(400).json({ error: { code: "ALREADY_ENROLLED", message: "2FA is already enabled." } });
    }

    const secret = generateSecret();
    await updateStaffById(
      staff.id,
      (rec) => ({ ...rec, pendingTotpSecret: secret }),
      staffFile
    );
    await logAudit(staff.id, "2fa_enrol_start", { ...meta, result: "success" }, auditFile);

    return res.json({
      ok: true,
      secret: formatSecretGroups(secret),
      otpauthUrl: otpauthUrl(staff.email, secret, "ARCTERYX"),
    });
  });

  router.post("/2fa/enrol/confirm", async (req, res) => {
    const meta = { ip: req.ip, userAgent: req.get("user-agent") };
    const pending = verifyPendingToken(req);
    if (!pending) {
      return res.status(401).json({
        error: { code: "UNAUTHORIZED", message: "2FA enrolment session expired. Please log in again." },
      });
    }

    const staff = await findStaffById(pending.id, staffFile);
    if (!staff || staff.disabled === true || staff.totpEnabled || !staff.pendingTotpSecret) {
      return res.status(400).json({
        error: { code: "ENROLMENT_NOT_STARTED", message: "Start 2FA enrolment first." },
      });
    }

    const code = typeof req.body?.code === "string" ? req.body.code.trim() : "";
    const check = verifyTotp(staff.pendingTotpSecret, code);
    if (!check.valid) {
      const destroyed = recordPendingFailure(pending.jti);
      if (destroyed) clearPendingSession(res, { isProd });
      await logAudit(staff.id, "2fa_enrol_confirm", { ...meta, result: "failure" }, auditFile);
      return res.status(401).json({
        error: { code: "INVALID_2FA_CODE", message: "Invalid verification code." },
      });
    }

    const recoveryCodes = generateRecoveryCodes(8);
    const recoveryCodeHashes = await Promise.all(
      recoveryCodes.map((c) => bcrypt.hash(normalizeRecoveryCode(c), 10))
    );

    await updateStaffById(
      staff.id,
      (rec) => ({
        ...rec,
        totpSecret: rec.pendingTotpSecret,
        pendingTotpSecret: null,
        totpEnabled: true,
        lastTotpStep: check.step,
        recoveryCodeHashes,
      }),
      staffFile
    );

    consumePendingToken(pending.jti);
    clearPendingSession(res, { isProd });
    issueFullSession(res, staff, { isProd });
    await logAudit(staff.id, "2fa_enrol_confirm", { ...meta, result: "success" }, auditFile);

    return res.json({ ok: true, recoveryCodes });
  });

  router.post("/logout", async (req, res) => {
    const meta = { ip: req.ip, userAgent: req.get("user-agent") };
    const session = await verifyAdminSession(req, { staffFile });
    clearFullSession(res, { isProd });
    clearPendingSession(res, { isProd });
    await logAudit(session ? session.staff.id : "anonymous", "logout", { ...meta, result: "success" }, auditFile);
    return res.json({ ok: true });
  });

  router.post("/logout-all", requireAdminSession({ staffFile, allowMustChangePassword: true }), async (req, res) => {
    const meta = { ip: req.ip, userAgent: req.get("user-agent") };
    const now = Date.now();
    await updateStaffById(
      req.admin.id,
      (rec) => ({ ...rec, sessionsValidAfter: now }),
      staffFile
    );
    clearFullSession(res, { isProd });
    await logAudit(req.admin.id, "logout_all", { ...meta, result: "success" }, auditFile);
    return res.json({ ok: true });
  });

  router.post("/change-password", requireAdminSession({ staffFile, allowMustChangePassword: true }), async (req, res) => {
    const meta = { ip: req.ip, userAgent: req.get("user-agent") };
    const current = typeof req.body?.current === "string" ? req.body.current : "";
    const nextPass = typeof req.body?.next === "string" ? req.body.next : "";

    const staff = req.adminStaff;
    const currentOk = await verifyPassword(current, staff.passwordHash);
    if (!currentOk) {
      await logAudit(staff.id, "password_change", { ...meta, result: "failure" }, auditFile);
      return res.status(401).json({
        error: { code: "INVALID_CREDENTIALS", message: "Current password is incorrect." },
      });
    }

    if (nextPass.length < 12) {
      return res.status(400).json({
        error: { code: "VALIDATION", message: "New password must be at least 12 characters." },
      });
    }
    if (nextPass.trim().toLowerCase() === staff.email) {
      return res.status(400).json({
        error: { code: "VALIDATION", message: "New password must be different from your email." },
      });
    }

    const nextHash = await hashPassword(nextPass);
    const changedAt = Date.now();
    await updateStaffById(
      staff.id,
      (rec) => ({
        ...rec,
        passwordHash: nextHash,
        passwordChangedAt: changedAt,
        mustChangePassword: false,
      }),
      staffFile
    );

    issueFullSession(res, staff, { isProd, iatMs: changedAt + 1 });
    await logAudit(staff.id, "password_change", { ...meta, result: "success" }, auditFile);
    return res.json({ ok: true });
  });

  router.get("/me", requireAdminSession({ staffFile, allowMustChangePassword: true }), (req, res) => {
    return res.json({
      email: req.admin.email,
      role: req.admin.role,
      permissions: getPermissionsForRole(req.admin.role),
      mustChangePassword: Boolean(req.adminStaff?.mustChangePassword),
    });
  });

  return router;
}

module.exports = {
  createAdminAuthRouter,
};
