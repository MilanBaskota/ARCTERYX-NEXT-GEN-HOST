const rateLimit = require("express-rate-limit");

const TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

/**
 * Resolve client IP safely. Only trusts CF-Connecting-IP when Express `trust proxy`
 * is enabled (i.e. TRUST_PROXY is configured), preventing header spoofing.
 */
function getClientIp(req) {
  const trustProxy = req.app && req.app.get("trust proxy");
  if (trustProxy) {
    const cfIp = typeof req.get === "function" ? req.get("cf-connecting-ip") : null;
    if (typeof cfIp === "string" && cfIp.trim()) {
      return cfIp.trim();
    }
    return req.ip || (req.socket && req.socket.remoteAddress) || "unknown";
  }
  return (req.socket && req.socket.remoteAddress) || req.ip || "unknown";
}

function createJsonRateLimiter({
  windowMs = 15 * 60 * 1000,
  max = 100,
  message = "Too many requests. Please try again later.",
  skip,
  keyGenerator,
} = {}) {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: true,
    keyGenerator: typeof keyGenerator === "function" ? keyGenerator : (req) => getClientIp(req),
    skip,
    handler: (req, res, _next, options) => {
      const effectiveWindow = (options && options.windowMs) || windowMs;
      const resetMs =
        req.rateLimit && req.rateLimit.resetTime instanceof Date
          ? req.rateLimit.resetTime.getTime() - Date.now()
          : effectiveWindow;
      const retryAfter = Math.max(1, Math.ceil(resetMs / 1000));
      if (!res.getHeader("Retry-After")) {
        res.setHeader("Retry-After", String(retryAfter));
      }
      res.status(429).json({
        error: {
          code: "RATE_LIMITED",
          message,
          retryAfter,
        },
      });
    },
  });
}

/**
 * Verify a Cloudflare Turnstile token server-side.
 * Fails closed in production when TURNSTILE_SECRET_KEY is missing.
 */
async function verifyTurnstile(token, remoteIp, { isProd = false, fetchImpl = fetch } = {}) {
  const secret = typeof process.env.TURNSTILE_SECRET_KEY === "string"
    ? process.env.TURNSTILE_SECRET_KEY.trim()
    : "";

  if (!secret) {
    if (isProd) {
      return {
        ok: false,
        statusCode: 503,
        code: "TURNSTILE_NOT_CONFIGURED",
        message: "Security verification is temporarily unavailable.",
      };
    }
    return { ok: true, skipped: true };
  }

  const trimmedToken = typeof token === "string" ? token.trim() : "";
  if (!trimmedToken) {
    return {
      ok: false,
      statusCode: 400,
      code: "TURNSTILE_REQUIRED",
      message: "Please complete the security verification.",
    };
  }

  try {
    const body = new URLSearchParams({
      secret,
      response: trimmedToken,
    });
    if (remoteIp && remoteIp !== "unknown") {
      body.set("remoteip", remoteIp);
    }

    const res = await fetchImpl(TURNSTILE_VERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    });
    if (!res.ok) {
      return {
        ok: false,
        statusCode: 502,
        code: "TURNSTILE_UNAVAILABLE",
        message: "Could not verify security check. Please try again.",
      };
    }
    const data = await res.json();
    if (!data || data.success !== true) {
      return {
        ok: false,
        statusCode: 400,
        code: "TURNSTILE_FAILED",
        message: "Security verification failed. Please try again.",
      };
    }
    return { ok: true };
  } catch {
    return {
      ok: false,
      statusCode: 502,
      code: "TURNSTILE_UNAVAILABLE",
      message: "Could not verify security check. Please try again.",
    };
  }
}

/**
 * In-memory per-IP failure tracker for progressive login delays and
 * conditional Turnstile enforcement on admin login.
 */
function createIpFailureTracker({ windowMs = 15 * 60 * 1000, maxEntries = 5000 } = {}) {
  const entries = new Map();

  function prune(now) {
    if (entries.size <= maxEntries) return;
    for (const [key, val] of entries.entries()) {
      if (val.resetAt <= now) entries.delete(key);
    }
    while (entries.size > maxEntries) {
      const oldestKey = entries.keys().next().value;
      if (oldestKey === undefined) break;
      entries.delete(oldestKey);
    }
  }

  function getFailures(ip, now = Date.now()) {
    const rec = entries.get(ip);
    if (!rec || rec.resetAt <= now) {
      if (rec) entries.delete(ip);
      return 0;
    }
    return rec.count;
  }

  function recordFailure(ip, now = Date.now()) {
    prune(now);
    const cur = getFailures(ip, now);
    const next = cur + 1;
    entries.set(ip, { count: next, resetAt: now + windowMs });
    return next;
  }

  function clear(ip) {
    entries.delete(ip);
  }

  return { getFailures, recordFailure, clear };
}

function computeProgressiveDelayMs(failures) {
  if (!Number.isFinite(failures) || failures <= 2) return 0;
  return Math.min(2000, (failures - 2) * 250);
}

function sleep(ms) {
  if (!ms || ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function rejectUnexpectedMethods(allowedMethods) {
  const allowed = new Set(allowedMethods.map((m) => m.toUpperCase()));
  const allowHeader = Array.from(allowed).join(", ");
  return (req, res, next) => {
    if (!allowed.has(req.method.toUpperCase())) {
      res.setHeader("Allow", allowHeader);
      return res.status(405).json({
        error: {
          code: "METHOD_NOT_ALLOWED",
          message: "HTTP method not allowed on this endpoint.",
        },
      });
    }
    return next();
  };
}

function requireJsonContentType(req, res, next) {
  const method = req.method.toUpperCase();
  if (method === "POST" || method === "PUT" || method === "PATCH") {
    if (!req.is("application/json")) {
      return res.status(415).json({
        error: {
          code: "UNSUPPORTED_MEDIA_TYPE",
          message: "Content-Type must be application/json.",
        },
      });
    }
  }
  return next();
}

function jsonBodyErrorHandler(err, req, res, next) {
  if (!err) return next();
  if (err.type === "entity.too.large" || err.status === 413) {
    return res.status(413).json({
      error: {
        code: "PAYLOAD_TOO_LARGE",
        message: "Request body is too large.",
      },
    });
  }
  if (err.type === "entity.parse.failed" || (err instanceof SyntaxError && err.status === 400)) {
    return res.status(400).json({
      error: {
        code: "INVALID_JSON",
        message: "Malformed JSON request body.",
      },
    });
  }
  return next(err);
}

module.exports = {
  getClientIp,
  createJsonRateLimiter,
  verifyTurnstile,
  createIpFailureTracker,
  computeProgressiveDelayMs,
  sleep,
  rejectUnexpectedMethods,
  requireJsonContentType,
  jsonBodyErrorHandler,
};
