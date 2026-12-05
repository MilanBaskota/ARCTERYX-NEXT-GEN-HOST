const path = require("path");
const crypto = require("crypto");
const express = require("express");
const rateLimit = require("express-rate-limit");
const {
  hashIp,
  readAllRequestsSync,
  saveRequest,
  markRequestNotified,
} = require("./requests");
const { isAllowedOrigin } = require("./requestsRoute");
const { sendContactDiscord } = require("./notify");

const REF_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const DEFAULT_CONTACT_STORAGE = path.join(__dirname, "..", "data", "private", "contact.jsonl");
const ALLOWED_CATEGORIES = new Set([
  "Billing",
  "Technical",
  "Sales question",
  "Report abuse",
  "Other",
]);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function cleanText(val) {
  return typeof val === "string" ? val.trim() : "";
}

function validateContact(payload) {
  const input = payload && typeof payload === "object" ? payload : {};
  const errors = {};

  const name = cleanText(input.name);
  if (name.length < 2 || name.length > 80) {
    errors.name = "Name must be between 2 and 80 characters.";
  }

  const email = cleanText(input.email);
  if (!email || email.length > 120 || !EMAIL_RE.test(email)) {
    errors.email = "Please enter a valid email address (max 120 characters).";
  }

  const category = cleanText(input.category);
  if (!ALLOWED_CATEGORIES.has(category)) {
    errors.category = "Please choose a valid category.";
  }

  const serverName = cleanText(input.serverName);
  if (serverName.length > 60) {
    errors.serverName = "Server name must be 60 characters or fewer.";
  }

  const message = cleanText(input.message);
  if (message.length < 10 || message.length > 2000) {
    errors.message = "Message must be between 10 and 2000 characters.";
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    data: { name, email, category, serverName, message },
  };
}

function makeContactReference(existingRefs = null, storageFile = DEFAULT_CONTACT_STORAGE) {
  const taken = existingRefs instanceof Set
    ? existingRefs
    : new Set(readAllRequestsSync(storageFile).map((r) => r && r.reference).filter(Boolean));

  for (let attempt = 0; attempt < 25; attempt += 1) {
    let code = "";
    for (let i = 0; i < 6; i += 1) {
      code += REF_ALPHABET[crypto.randomInt(0, REF_ALPHABET.length)];
    }
    const ref = `MSG-${code}`;
    if (!taken.has(ref)) {
      taken.add(ref);
      return ref;
    }
  }
  throw new Error("Could not generate a unique contact reference");
}

function findRecentContactDuplicate(email, message, windowMs = 10 * 60 * 1000, storageFile = DEFAULT_CONTACT_STORAGE) {
  const needleEmail = cleanText(email).toLowerCase();
  const needleMessage = cleanText(message);
  const cutoff = Date.now() - windowMs;
  const records = readAllRequestsSync(storageFile);
  for (let i = records.length - 1; i >= 0; i -= 1) {
    const rec = records[i];
    if (!rec) continue;
    const createdMs = Date.parse(rec.createdAt);
    if (!Number.isFinite(createdMs) || createdMs < cutoff) continue;
    if (
      String(rec.email || "").trim().toLowerCase() === needleEmail &&
      String(rec.message || "").trim() === needleMessage
    ) {
      return rec.reference || null;
    }
  }
  return null;
}

function createRateLimitHandler() {
  return (req, res) => {
    res.status(429).json({
      error: {
        code: "RATE_LIMITED",
        message: "Too many messages from this IP. Please try again later.",
      },
    });
  };
}

function createContactRouter({
  isProd = false,
  storageFile = DEFAULT_CONTACT_STORAGE,
  sendDiscordImpl = sendContactDiscord,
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

  router.use(express.json({ limit: "20kb" }));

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

    if (typeof body.website === "string" && body.website.trim().length > 0) {
      return res.json({ ok: true, reference: makeContactReference(new Set()) });
    }

    const renderedAt = Number(body.renderedAt);
    if (!Number.isFinite(renderedAt) || Date.now() - renderedAt < 3000) {
      return res.status(400).json({
        error: {
          code: "VALIDATION",
          message: "Please wait a moment before submitting the form.",
          fields: { form: "Submitted too quickly. Please review your message and try again." },
        },
      });
    }

    const result = validateContact(body);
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
    const existingRef = findRecentContactDuplicate(clean.email, clean.message, 10 * 60 * 1000, storageFile);
    if (existingRef) {
      return res.json({ ok: true, reference: existingRef });
    }

    const reference = makeContactReference(null, storageFile);
    const record = {
      reference,
      createdAt: new Date().toISOString(),
      name: clean.name,
      email: clean.email,
      category: clean.category,
      serverName: clean.serverName,
      message: clean.message,
      status: "new",
      notified: false,
      ipHash: hashIp(req.ip),
    };

    try {
      await saveRequest(record, storageFile);
    } catch {
      console.error("Failed to persist contact message.");
      return res.status(500).json({
        error: {
          code: "SAVE_FAILED",
          message: "Could not save your message. Please try again later.",
        },
      });
    }

    let notified = false;
    try {
      notified = Boolean(await sendDiscordImpl(record));
    } catch {
      console.warn("Discord notification failed for a new contact message.");
      notified = false;
    }

    if (notified) {
      try {
        await markRequestNotified(reference, true, storageFile);
      } catch {
        // Non-fatal
      }
    }

    return res.json({ ok: true, reference });
  });

  router.use((err, req, res, next) => {
    if (err && err.type === "entity.too.large") {
      return res.status(413).json({
        error: {
          code: "VALIDATION",
          message: "Message payload exceeds the 20 KB limit.",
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
  DEFAULT_CONTACT_STORAGE,
  ALLOWED_CATEGORIES,
  validateContact,
  makeContactReference,
  createContactRouter,
};
