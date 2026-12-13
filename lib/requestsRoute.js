const express = require("express");
const {
  getClientIp,
  createJsonRateLimiter,
  verifyTurnstile,
  rejectUnexpectedMethods,
  requireJsonContentType,
  jsonBodyErrorHandler,
} = require("./security");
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
const { verifyCustomerSession } = require("./customerSession");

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

function createRequestsRouter({
  readSeedJson,
  isProd = false,
  storageFile = DEFAULT_STORAGE_FILE,
  sendDiscordImpl = sendDiscord,
  verifyTurnstileImpl,
} = {}) {
  const router = express.Router();

  const hourlyLimiter = createJsonRateLimiter({
    windowMs: 60 * 60 * 1000,
    max: 5,
    message: "Too many server requests from this IP. Please try again later.",
  });

  const dailyLimiter = createJsonRateLimiter({
    windowMs: 24 * 60 * 60 * 1000,
    max: 20,
    message: "Too many server requests from this IP. Please try again later.",
  });

  router.use(rejectUnexpectedMethods(["POST"]));
  router.use(requireJsonContentType);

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
    const clientIp = getClientIp(req);

    const turnstileRes = await verifyTurnstile(body.cfTurnstileToken, clientIp, {
      isProd,
      fetchImpl: verifyTurnstileImpl,
    });
    if (!turnstileRes.ok) {
      return res.status(turnstileRes.statusCode).json({
        error: {
          code: turnstileRes.code,
          message: turnstileRes.message,
        },
      });
    }

    // Duplicate guard: same contact + plan within 10 minutes returns existing reference
    const existingRef = findRecentDuplicate(clean.contact, clean.planId, 10 * 60 * 1000, storageFile);
    if (existingRef) {
      return res.json({ ok: true, reference: existingRef });
    }

    const custSession = await verifyCustomerSession(req).catch(() => null);
    const reference = makeReference(null, storageFile);
    const record = {
      reference,
      createdAt: new Date().toISOString(),
      name: clean.name,
      contactMethod: clean.contactMethod,
      contact: clean.contact,
      ...(custSession?.account?.email ? { accountEmail: custSession.account.email } : {}),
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
      ipHash: hashIp(clientIp),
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
  router.use(jsonBodyErrorHandler);

  return router;
}

module.exports = {
  createRequestsRouter,
  isAllowedOrigin,
};
