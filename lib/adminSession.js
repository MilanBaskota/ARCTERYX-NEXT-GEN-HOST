const path = require("path");
const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const { DEFAULT_STAFF_FILE, findStaffById } = require("./staff");
const { readRolesSync } = require("./roles");
const { computeEffectivePermissions, normalizeStaffRoles } = require("./permissions");

const ADMIN_COOKIE_NAME = "arcteryx_admin";
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;

const DEV_FALLBACK_SECRET = crypto.randomBytes(32).toString("hex");

function getAdminJwtSecret() {
  const isDev = process.env.NODE_ENV === "development";
  const secret = typeof process.env.ADMIN_JWT_SECRET === "string" ? process.env.ADMIN_JWT_SECRET.trim() : "";
  if (!isDev && secret.length < 32) {
    throw new Error("ADMIN_JWT_SECRET must be set and at least 32 characters in production.");
  }
  return secret.length >= 32 ? secret : DEV_FALLBACK_SECRET;
}

function fullCookieOptions(isProd) {
  return {
    httpOnly: true,
    sameSite: "strict",
    secure: Boolean(isProd),
    path: "/",
    maxAge: SESSION_TTL_MS,
  };
}

function issueFullSession(res, staff, { isProd = false, iatMs = Date.now() } = {}) {
  const token = jwt.sign(
    {
      id: staff.id,
      iatMs,
      typ: "admin",
    },
    getAdminJwtSecret(),
    { expiresIn: "8h" }
  );
  res.cookie(ADMIN_COOKIE_NAME, token, fullCookieOptions(isProd));
  return token;
}

function clearFullSession(res, { isProd = false } = {}) {
  res.clearCookie(ADMIN_COOKIE_NAME, {
    httpOnly: true,
    sameSite: "strict",
    secure: Boolean(isProd),
    path: "/",
  });
}

async function verifyAdminSession(req, { staffFile = DEFAULT_STAFF_FILE } = {}) {
  const token = req.cookies && req.cookies[ADMIN_COOKIE_NAME];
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

  const staff = await findStaffById(payload.id, staffFile);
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

function requireAdminSession({ staffFile = DEFAULT_STAFF_FILE, rolesFile, allowMustChangePassword = false } = {}) {
  const resolvedRolesFile = rolesFile || path.join(path.dirname(staffFile), "roles.json");
  return async (req, res, next) => {
    const session = await verifyAdminSession(req, { staffFile });
    if (!session) {
      return res.status(401).json({
        error: { code: "UNAUTHORIZED", message: "Admin authentication required." },
      });
    }
    if (!allowMustChangePassword && session.staff.mustChangePassword === true) {
      return res.status(403).json({
        error: {
          code: "PASSWORD_CHANGE_REQUIRED",
          message: "You must change your temporary password before continuing.",
        },
      });
    }
    const rolesList = readRolesSync(resolvedRolesFile);
    const staffRoles = normalizeStaffRoles(session.staff);
    const effectivePermissions = computeEffectivePermissions(session.staff, rolesList);
    req.admin = {
      id: session.staff.id,
      email: session.staff.email,
      role: staffRoles[0] || session.staff.role,
      roles: staffRoles,
      permissions: effectivePermissions,
    };
    req.adminStaff = session.staff;
    return next();
  };
}

module.exports = {
  ADMIN_COOKIE_NAME,
  getAdminJwtSecret,
  issueFullSession,
  clearFullSession,
  verifyAdminSession,
  requireAdminSession,
};
