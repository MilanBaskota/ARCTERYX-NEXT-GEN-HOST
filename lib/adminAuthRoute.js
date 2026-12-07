const express = require("express");
const rateLimit = require("express-rate-limit");

const {
  DEFAULT_STAFF_FILE,
  normalizeEmail,
  findStaffByEmail,
  updateStaffById,
  hashPassword,
  verifyPassword,
} = require("./staff");
const {
  issueFullSession,
  clearFullSession,
  verifyAdminSession,
  requireAdminSession,
} = require("./adminSession");
const { DEFAULT_AUDIT_FILE, logAudit } = require("./audit");
const { getPermissionsForRole } = require("./permissions");
const { isAllowedOrigin } = require("./requestsRoute");

const MAX_FAILED_LOGINS = 8;
const LOCK_DURATION_MS = 15 * 60 * 1000;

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
      await logAudit(staff.id, "login", { ...meta, result: lockedNow ? "locked" : "failure" }, auditFile);
      return res.status(401).json({
        error: { code: "INVALID_CREDENTIALS", message: "Invalid email or password." },
      });
    }

    await updateStaffById(
      staff.id,
      (rec) => ({ ...rec, failedLogins: 0, lockedUntil: null, lastLoginAt: new Date().toISOString() }),
      staffFile
    );

    issueFullSession(res, staff, { isProd });
    await logAudit(staff.id, "login", { ...meta, result: "success" }, auditFile);

    return res.json({
      ok: true,
      redirectTo: "/admin/index.html",
      mustChangePassword: Boolean(staff.mustChangePassword),
    });
  });

  router.post("/logout", async (req, res) => {
    const meta = { ip: req.ip, userAgent: req.get("user-agent") };
    const session = await verifyAdminSession(req, { staffFile });
    clearFullSession(res, { isProd });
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
