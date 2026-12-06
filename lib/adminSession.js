const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const { DEFAULT_STAFF_FILE, findStaffById } = require("./staff");

const ADMIN_COOKIE_NAME = "arcteryx_admin";
const PENDING_COOKIE_NAME = "arcteryx_admin_pending";
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const PENDING_TTL_MS = 5 * 60 * 1000;
const MAX_PENDING_ATTEMPTS = 5;

const DEV_FALLBACK_SECRET = crypto.randomBytes(32).toString("hex");
const pendingState = new Map();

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

function pendingCookieOptions(isProd) {
  return {
    httpOnly: true,
    sameSite: "strict",
    secure: Boolean(isProd),
    path: "/api/admin/auth/2fa",
    maxAge: PENDING_TTL_MS,
  };
}

function issueFullSession(res, staff, { isProd = false, iatMs = Date.now() } = {}) {
  const token = jwt.sign(
    {
      id: staff.id,
      role: staff.role,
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

function prunePendingState() {
  const now = Date.now();
  for (const [jti, entry] of pendingState.entries()) {
    if (entry.exp <= now) pendingState.delete(jti);
  }
}

function issuePendingSession(res, staff, { isProd = false } = {}) {
  prunePendingState();
  const jti = crypto.randomUUID();
  const iatMs = Date.now();
  pendingState.set(jti, { failures: 0, revoked: false, exp: iatMs + PENDING_TTL_MS });

  const token = jwt.sign(
    {
      id: staff.id,
      role: staff.role,
      iatMs,
      typ: "pending_2fa",
      jti,
    },
    getAdminJwtSecret(),
    { expiresIn: "5m" }
  );
  res.cookie(PENDING_COOKIE_NAME, token, pendingCookieOptions(isProd));
  return token;
}

function clearPendingSession(res, { isProd = false } = {}) {
  res.clearCookie(PENDING_COOKIE_NAME, {
    httpOnly: true,
    sameSite: "strict",
    secure: Boolean(isProd),
    path: "/api/admin/auth/2fa",
  });
}

function verifyPendingToken(req) {
  const token = req.cookies && req.cookies[PENDING_COOKIE_NAME];
  if (!token || typeof token !== "string") return null;
  try {
    const payload = jwt.verify(token, getAdminJwtSecret());
    if (!payload || payload.typ !== "pending_2fa" || !payload.jti) return null;
    const state = pendingState.get(payload.jti);
    if (!state || state.revoked || state.exp <= Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

function recordPendingFailure(jti) {
  const state = pendingState.get(jti);
  if (!state) return true;
  state.failures += 1;
  if (state.failures >= MAX_PENDING_ATTEMPTS) {
    state.revoked = true;
    return true;
  }
  return false;
}

function consumePendingToken(jti) {
  pendingState.delete(jti);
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

function requireAdminSession({ staffFile = DEFAULT_STAFF_FILE, allowMustChangePassword = false } = {}) {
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
    req.admin = {
      id: session.staff.id,
      email: session.staff.email,
      role: session.staff.role,
    };
    req.adminStaff = session.staff;
    return next();
  };
}

module.exports = {
  ADMIN_COOKIE_NAME,
  PENDING_COOKIE_NAME,
  getAdminJwtSecret,
  issueFullSession,
  clearFullSession,
  issuePendingSession,
  clearPendingSession,
  verifyPendingToken,
  recordPendingFailure,
  consumePendingToken,
  verifyAdminSession,
  requireAdminSession,
};
