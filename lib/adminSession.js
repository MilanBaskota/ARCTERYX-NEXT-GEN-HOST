/**
 * ARCTERYX | NEXT-GEN HOST — Admin Session Management
 * JWT-based admin authentication with cookie sessions
 */

const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const { readStaffSync } = require("./staff");
const { readRolesSync } = require("./roles");
const { computeEffectivePermissions, normalizeStaffRoles } = require("./permissions");

const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours
const REMEMBER_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const DEV_FALLBACK_SECRET = crypto.randomBytes(32).toString("hex");

function getAdminCookieName() {
  const raw = typeof process.env.ADMIN_SESSION_COOKIE_NAME === "string" ? process.env.ADMIN_SESSION_COOKIE_NAME.trim() : "";
  return raw || "arcteryx_admin";
}

function getAdminJwtSecret() {
  const isDev = process.env.NODE_ENV === "development";
  const secret = typeof process.env.ADMIN_JWT_SECRET === "string" ? process.env.ADMIN_JWT_SECRET.trim() : "";
  if (!isDev && secret.length < 32) {
    throw new Error("ADMIN_JWT_SECRET must be set and at least 32 characters in production.");
  }
  return secret.length >= 32 ? secret : DEV_FALLBACK_SECRET;
}

function adminCookieOptions(isProd, rememberMe = false) {
  return {
    httpOnly: true,
    sameSite: "strict",
    secure: Boolean(isProd),
    path: "/",
    maxAge: rememberMe ? REMEMBER_TTL_MS : SESSION_TTL_MS,
  };
}

function issueAdminSession(res, staff, { isProd = false, rememberMe = false, iatMs = Date.now() } = {}) {
  const roles = normalizeStaffRoles(staff);
  const permissions = computeEffectivePermissions(staff, readRolesSync());
  const token = jwt.sign(
    {
      id: staff.id,
      iatMs,
      typ: "admin",
      role: staff.role,
      roles,
      permissions,
    },
    getAdminJwtSecret(),
    { expiresIn: rememberMe ? "30d" : "8h" }
  );
  res.cookie(getAdminCookieName(), token, adminCookieOptions(isProd, rememberMe));
  return token;
}

function clearAdminSession(res, { isProd = false } = {}) {
  res.clearCookie(getAdminCookieName(), {
    httpOnly: true,
    sameSite: "strict",
    secure: Boolean(isProd),
    path: "/",
  });
}

function verifyAdminSession(req, { staffFile, rolesFile } = {}) {
  const token = req.cookies && req.cookies[getAdminCookieName()];
  if (!token || typeof token !== "string") return null;

  let payload;
  try {
    payload = jwt.verify(token, getAdminJwtSecret());
  } catch {
    return null;
  }

  if (!payload || payload.typ !== "admin" || !payload.id || !Number.isFinite(payload.iatMs)) {
    return null;
  }

  const staff = readStaffSync(staffFile).find((s) => s.id === payload.id);
  if (!staff || staff.disabled === true) {
    return null;
  }

  if (staff.passwordChangedAt && payload.iatMs <= staff.passwordChangedAt) {
    return null;
  }
  if (staff.sessionsValidAfter && payload.iatMs <= staff.sessionsValidAfter) {
    return null;
  }

  const roles = normalizeStaffRoles(staff);
  const permissions = computeEffectivePermissions(staff, readRolesSync(rolesFile));

  return {
    staff,
    payload,
    staffId: staff.id,
    email: staff.email,
    role: staff.role,
    roles,
    permissions,
  };
}

function requireAdminSession({ staffFile, rolesFile, allowMustChangePassword = false } = {}) {
  return (req, res, next) => {
    const session = verifyAdminSession(req, { staffFile, rolesFile });
    const isApi = (req.originalUrl || req.path || "").startsWith("/api/");
    if (!session) {
      if (isApi) {
        return res.status(401).json({
          error: { code: "UNAUTHORIZED", message: "Please sign in to continue." },
        });
      }
      return res.redirect(302, "/login.html");
    }

    if (!allowMustChangePassword && session.staff.mustChangePassword) {
      if (isApi) {
        return res.status(403).json({
          error: { code: "PASSWORD_CHANGE_REQUIRED", message: "You must change your password before continuing." },
        });
      }
      return res.redirect(302, "/admin/account.html?mustChangePassword=1");
    }

    req.admin = {
      id: session.staff.id,
      name: session.staff.name,
      email: session.staff.email,
      role: session.staff.role,
      roles: session.roles,
      permissions: session.permissions,
      createdAt: session.staff.createdAt || null,
      lastLoginAt: session.staff.lastLoginAt || null,
    };
    req.adminStaff = session.staff;
    return next();
  };
}

function requireAdminPermission(permission) {
  return (req, res, next) => {
    if (!req.admin) {
      return res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Not authenticated" } });
    }
    const perms = req.admin.permissions || [];
    if (req.admin.role === "owner" || perms.includes("all") || perms.includes(permission)) {
      return next();
    }
    return res.status(403).json({ error: { code: "FORBIDDEN", message: "Insufficient permissions" } });
  };
}

module.exports = {
  getAdminCookieName,
  getAdminJwtSecret,
  issueAdminSession,
  clearAdminSession,
  issueFullSession: issueAdminSession,
  clearFullSession: clearAdminSession,
  verifyAdminSession,
  requireAdminSession,
  requireAdminPermission,
};