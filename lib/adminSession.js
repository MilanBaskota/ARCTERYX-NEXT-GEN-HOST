/**
 * ARCTERYX | NEXT-GEN HOST — Admin Session Management
 * JWT-based admin authentication with cookie sessions
 */

const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const { readStaffSync } = require("./staff");

const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours
const REMEMBER_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const DEV_FALLBACK_SECRET = crypto.randomBytes(32).toString("hex");

function getAdminCookieName() {
  const raw = typeof process.env.ADMIN_SESSION_COOKIE_NAME === "string" ? process.env.ADMIN_SESSION_COOKIE_NAME.trim() : "";
  return raw || "arcteryx_admin_session";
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
    path: "/admin",
    maxAge: rememberMe ? REMEMBER_TTL_MS : SESSION_TTL_MS,
  };
}

function issueAdminSession(res, staff, { isProd = false, rememberMe = false, iatMs = Date.now() } = {}) {
  const token = jwt.sign(
    {
      id: staff.id,
      iatMs,
      typ: "admin",
      role: staff.role,
      permissions: staff.permissions || [],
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
    path: "/admin",
  });
}

async function verifyAdminSession(req, { staffFile } = {}) {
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

  const staff = readStaffSync(staffFile).find(s => s.id === payload.id);
  if (!staff || staff.disabled === true) {
    return null;
  }

  if (staff.passwordChangedAt && payload.iatMs <= staff.passwordChangedAt) {
    return null;
  }
  if (staff.sessionsValidAfter && payload.iatMs <= staff.sessionsValidAfter) {
    return null;
  }

  return { staff, payload };
}

function requireAdminSession({ staffFile } = {}) {
  return async (req, res, next) => {
    const session = await verifyAdminSession(req, { staffFile });
    if (!session) {
      // Check if it's an API request
      if (req.path.startsWith("/api/")) {
        return res.status(401).json({
          error: { code: "UNAUTHORIZED", message: "Please sign in to continue." },
        });
      }
      // Redirect to login for page requests
      return res.redirect("/admin/login.html?redirect=" + encodeURIComponent(req.originalUrl));
    }

    req.admin = {
      id: session.staff.id,
      name: session.staff.name,
      email: session.staff.email,
      role: session.staff.role,
      permissions: session.staff.permissions || [],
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
  verifyAdminSession,
  requireAdminSession,
  requireAdminPermission,
};