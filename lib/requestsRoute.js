const express = require("express");
const rateLimit = require("express-rate-limit");
const {
  DEFAULT_STORAGE_FILE,
  validate,
  makeReference,
  hashIp,
  findRecentDuplicate,
  saveRequest,
  markRequestNotified,
} = require("./requests");
const { sendDiscord } = require("./notify");

function isAllowedOrigin(origin, isProd) {
  if (!origin || typeof origin !== "string") return false;
  const trimmed = origin.trim();
  const configured = (process.env.SITE_ORIGIN || "").trim().replace(/\/+$/, "");
  if (configured && trimmed === configured) {
    return true;
  }
  if (!isProd) {
    return /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(trimmed);
  }
  return false;
}

function createRateLimitHandler() {
  return (req, res) => {
    res.status(429).json({
      error: {
        code: "RATE_LIMITED",
        message: "Too many server requests from this IP. Please try again later.",
      },
    });
  };
}

function createRequestsRouter({
  readSeedJson,
  isProd = false,
  storageFile = DEFAULT_STORAGE_FILE,
  sendDiscordImpl = sendDiscord,
} = {}) {
  const router = express.Router();

  const hourlyLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    max: 5,
    standardHeaders: true,
    legacyHeaders: false,
    handler: createRateLimitHandler(),
  });

  const dailyLimiter = rateLimit({
    windowMs: 24 * 60 * 60 * 1000,
    max: 20,
    standardHeaders: true,
    legacyHeaders: false,
    handler: createRateLimitHandler(),
  });

  // Enforce 20 kb JSON body limit for /api/requests
  router.use(express.json({ limit: "20kb" }));

  // Origin check before rate limiters or body processing
  router.use((req, res, next) => {
    const origin = req.get("origin");
    if (!isAllowedOrigin(origin, isProd)) {
      return res.status(403).json({
        error: {
          code: "FORBIDDEN_ORIGIN",
          message: "Request origin is not allowed.",
        },
      });
    }
    return next();
  });

  router.post("/", hourlyLimiter, dailyLimiter, async (req, res) => {
    const body = req.body && typeof req.body === "object" ? req.body : {};

    // Honeypot check: pretend success with a fake reference and save nothing
    if (typeof body.website === "string" && body.website.trim().length > 0) {
      return res.json({ ok: true, reference: makeReference(new Set()) });
    }

    // Minimum 3-second form render-to-submit check
    const renderedAt = Number(body.renderedAt);
    if (!Number.isFinite(renderedAt) || Date.now() - renderedAt < 3000) {
      return res.status(400).json({
        error: {
          code: "VALIDATION",
          message: "Please wait a moment before submitting the form.",
          fields: { form: "Submitted too quickly. Please review your details and try again." },
        },
      });
    }

    const plans = typeof readSeedJson === "function" ? readSeedJson("plans") : [];
    const softwareList = typeof readSeedJson === "function" ? readSeedJson("software") : [];

    const result = validate(body, { plans, softwareList });
    if (!result.ok) {
      return res.status(400).json({
        error: {
          code: "VALIDATION",
          message: "Please fix the highlighted fields.",
          fields: result.errors,
        },
      });
    }

    const clean = result.data;

    // Duplicate guard: same contact + plan within 10 minutes returns existing reference
    const existingRef = findRecentDuplicate(clean.contact, clean.planId, 10 * 60 * 1000, storageFile);
    if (existingRef) {
      return res.json({ ok: true, reference: existingRef });
    }

    const reference = makeReference(null, storageFile);
    const record = {
      reference,
      createdAt: new Date().toISOString(),
      name: clean.name,
      contactMethod: clean.contactMethod,
      contact: clean.contact,
      country: clean.country,
      planId: clean.planId,
      planName: clean.planName,
      currency: clean.currency,
      quotedPrice: clean.quotedPrice,
      software: clean.software,
      version: clean.version,
      serverName: clean.serverName,
      notes: clean.notes,
      status: "new",
      notified: false,
      ipHash: hashIp(req.ip),
    };

    try {
      await saveRequest(record, storageFile);
    } catch {
      console.error("Failed to persist server request.");
      return res.status(500).json({
        error: {
          code: "SAVE_FAILED",
          message: "Could not save your request. Please try again later.",
        },
      });
    }

    // Notify second: a failed notification must never fail the saved request
    let notified = false;
    try {
      notified = Boolean(await sendDiscordImpl(record));
    } catch {
      console.warn("Discord notification failed for a new server request.");
      notified = false;
    }

    if (notified) {
      try {
        await markRequestNotified(reference, true, storageFile);
      } catch {
        // Non-fatal if updating the notified flag fails
      }
    }

    return res.json({ ok: true, reference });
  });

  // Handle oversized body or malformed JSON on /api/requests
  router.use((err, req, res, next) => {
    if (err && err.type === "entity.too.large") {
      return res.status(413).json({
        error: {
          code: "VALIDATION",
          message: "Request payload exceeds the 20 KB limit.",
        },
      });
    }
    if (err && err.type === "entity.parse.failed") {
      return res.status(400).json({
        error: {
          code: "VALIDATION",
          message: "Invalid JSON payload.",
        },
      });
    }
    return next(err);
  });

  return router;
}

module.exports = {
  createRequestsRouter,
  isAllowedOrigin,
};
