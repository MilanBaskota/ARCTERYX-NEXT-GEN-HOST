const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const { DEFAULT_ACCOUNTS_FILE, findAccountById } = require("./accounts");

const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const REMEMBER_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const DEV_FALLBACK_SECRET = crypto.randomBytes(32).toString("hex");

function getCustomerCookieName() {
  const raw = typeof process.env.SESSION_COOKIE_NAME === "string" ? process.env.SESSION_COOKIE_NAME.trim() : "";
  return raw || "arcteryx_session";
}

function getCustomerJwtSecret() {
  const isDev = process.env.NODE_ENV === "development";
  const secret = typeof process.env.JWT_SECRET === "string" ? process.env.JWT_SECRET.trim() : "";
  if (!isDev && secret.length < 32) {
    throw new Error("JWT_SECRET must be set and at least 32 characters in production.");
  }
  return secret.length >= 32 ? secret : DEV_FALLBACK_SECRET;
}

function customerCookieOptions(isProd, rememberMe = false) {
  return {
    httpOnly: true,
    sameSite: "strict",
    secure: Boolean(isProd),
    path: "/",
    maxAge: rememberMe ? REMEMBER_TTL_MS : SESSION_TTL_MS,
  };
}

function issueCustomerSession(res, account, { isProd = false, rememberMe = false, iatMs = Date.now() } = {}) {
  const token = jwt.sign(
    {
      id: account.id,
      iatMs,
      typ: "customer",
    },
    getCustomerJwtSecret(),
    { expiresIn: rememberMe ? "30d" : "8h" }
  );
  res.cookie(getCustomerCookieName(), token, customerCookieOptions(isProd, rememberMe));
  return token;
}

function clearCustomerSession(res, { isProd = false } = {}) {
  res.clearCookie(getCustomerCookieName(), {
    httpOnly: true,
    sameSite: "strict",
    secure: Boolean(isProd),
    path: "/",
  });
}

async function verifyCustomerSession(req, { accountsFile = DEFAULT_ACCOUNTS_FILE } = {}) {
  const token = req.cookies && req.cookies[getCustomerCookieName()];
  if (!token || typeof token !== "string") return null;

  let payload;
  try {
    payload = jwt.verify(token, getCustomerJwtSecret());
  } catch {
    return null;
  }

  if (!payload || payload.typ !== "customer" || !payload.id || !Number.isFinite(payload.iatMs)) {
    return null;
  }

  const account = await findAccountById(payload.id, accountsFile);
  if (!account || account.disabled === true) {
    return null;
  }

  if (account.passwordChangedAt && payload.iatMs <= account.passwordChangedAt) {
    return null;
  }
  if (account.sessionsValidAfter && payload.iatMs <= account.sessionsValidAfter) {
    return null;
  }

  return { account, payload };
}

function requireCustomerSession({ accountsFile = DEFAULT_ACCOUNTS_FILE } = {}) {
  return async (req, res, next) => {
    const session = await verifyCustomerSession(req, { accountsFile });
    if (!session) {
      return res.status(401).json({
        error: { code: "UNAUTHORIZED", message: "Please sign in to continue." },
      });
    }
    req.customer = {
      id: session.account.id,
      name: session.account.name,
      email: session.account.email,
      createdAt: session.account.createdAt || null,
    };
    req.customerAccount = session.account;
    return next();
  };
}

module.exports = {
  getCustomerCookieName,
  getCustomerJwtSecret,
  issueCustomerSession,
  clearCustomerSession,
  verifyCustomerSession,
  requireCustomerSession,
};
