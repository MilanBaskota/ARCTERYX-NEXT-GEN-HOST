const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const express = require("express");
const multer = require("multer");
const { withFileLock } = require("./stateStore");
const { writeStaffAtomic } = require("./staff");
const { requirePermission } = require("./permissions");
const { DEFAULT_AUDIT_FILE, logAudit } = require("./audit");
const { applyAdminRouteSecurity } = require("./adminMiddleware");
const { isAllowedOrigin } = require("./requestsRoute");
const { createJsonRateLimiter } = require("./security");

const DEFAULT_POPUPS_FILE = path.join(__dirname, "..", "data", "popups.json");
const DEFAULT_DATA_DIR = path.join(__dirname, "..", "data");
const DEFAULT_UPLOADS_DIR = path.join(__dirname, "..", "public", "uploads", "popups");
const MAX_IMAGE_BYTES = 300 * 1024;
const ALLOWED_SOURCES = new Set(["custom", "announcement", "plan"]);
const ALLOWED_FREQS = new Set(["everyLoad", "oncePerSession", "oncePerDay"]);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^\d{2}:\d{2}$/;

function detectImageType(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: ".jpg", mime: "image/jpeg" };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { ext: ".png", mime: "image/png" };
  }
  // WebP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString("ascii") === "RIFF" &&
    buf.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return { ext: ".webp", mime: "image/webp" };
  }
  return null;
}

function isAllowedCtaLink(link) {
  if (!link) return true;
  const trimmed = String(link).trim();
  if (!trimmed) return true;
  if (/^(javascript|data|vbscript):/i.test(trimmed)) return false;
  return trimmed.startsWith("https://") || trimmed.startsWith("/") || trimmed.startsWith("#");
}

function isAllowedImageUrl(url) {
  if (!url) return true;
  const trimmed = String(url).trim();
  if (!trimmed) return true;
  if (/^(javascript|data|vbscript):/i.test(trimmed)) return false;
  return trimmed.startsWith("https://") || trimmed.startsWith("/uploads/popups/");
}

async function safeDeleteUpload(imageUrl, uploadsDir = DEFAULT_UPLOADS_DIR) {
  if (typeof imageUrl !== "string" || !imageUrl.startsWith("/uploads/popups/")) return;
  const rawName = imageUrl.slice("/uploads/popups/".length);
  const base = path.basename(rawName);
  if (!base || base !== rawName) return;
  const resolvedDir = path.resolve(uploadsDir);
  const target = path.resolve(resolvedDir, base);
  if (!target.startsWith(resolvedDir + path.sep)) return;
  try {
    await fs.promises.unlink(target);
  } catch {
    // Ignore if already deleted
  }
}

function readJsonArraySafe(filePath) {
  try {
    if (!fs.existsSync(filePath)) return [];
    const raw = fs.readFileSync(filePath, "utf8").trim();
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function validatePopupPayload(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, message: "Popup payload must be an object." };
  }
  const internalName = typeof body.internalName === "string" ? body.internalName.trim() : "";
  if (internalName.length < 1 || internalName.length > 80) {
    return { ok: false, message: "Internal name must be 1-80 characters." };
  }
  const source = typeof body.source === "string" && ALLOWED_SOURCES.has(body.source) ? body.source : "custom";
  const enabled = Boolean(body.enabled);
  const title = typeof body.title === "string" ? body.title.trim().slice(0, 120) : "";
  const message = typeof body.message === "string" ? body.message.trim().slice(0, 2000) : "";
  const tag = typeof body.tag === "string" ? body.tag.trim().slice(0, 40) : "";
  const image = typeof body.image === "string" ? body.image.trim().slice(0, 300) : "";
  const ctaLabel = typeof body.ctaLabel === "string" ? body.ctaLabel.trim().slice(0, 40) : "";
  const ctaLink = typeof body.ctaLink === "string" ? body.ctaLink.trim().slice(0, 300) : "";
  const frequency = typeof body.frequency === "string" && ALLOWED_FREQS.has(body.frequency) ? body.frequency : "oncePerDay";
  const announcementId = typeof body.announcementId === "string" ? body.announcementId.trim().slice(0, 80) : "";
  const planId = typeof body.planId === "string" ? body.planId.trim().slice(0, 80) : "";

  if (source === "custom" && !title) {
    return { ok: false, message: "Title is required for custom popups." };
  }
  if (!isAllowedCtaLink(ctaLink)) {
    return { ok: false, message: "Button link must start with https://, /, or #." };
  }
  if (!isAllowedImageUrl(image)) {
    return { ok: false, message: "Image URL must be an uploaded popup image or https:// URL." };
  }

  const startDate = typeof body.startDate === "string" ? body.startDate.trim() : "";
  const endDate = typeof body.endDate === "string" ? body.endDate.trim() : "";
  const startTime = typeof body.startTime === "string" ? body.startTime.trim() : "";
  const endTime = typeof body.endTime === "string" ? body.endTime.trim() : "";

  if (startDate && !DATE_RE.test(startDate)) return { ok: false, message: "Invalid start date (YYYY-MM-DD)." };
  if (endDate && !DATE_RE.test(endDate)) return { ok: false, message: "Invalid end date (YYYY-MM-DD)." };
  if (startDate && endDate && startDate > endDate) return { ok: false, message: "End date must be on or after start date." };
  if (startTime && !TIME_RE.test(startTime)) return { ok: false, message: "Invalid start time (HH:MM)." };
  if (endTime && !TIME_RE.test(endTime)) return { ok: false, message: "Invalid end time (HH:MM)." };

  const weekdays = Array.isArray(body.weekdays)
    ? Array.from(new Set(body.weekdays.map((d) => Number(d)).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)))
    : [];

  return {
    ok: true,
    data: {
      internalName,
      enabled,
      source,
      announcementId,
      planId,
      tag,
      title,
      message,
      image,
      ctaLabel,
      ctaLink,
      frequency,
      startDate,
      endDate,
      weekdays,
      startTime,
      endTime,
    },
  };
}

function createAdminPopupsRouter({
  isProd = false,
  popupsFile = DEFAULT_POPUPS_FILE,
  dataDir = DEFAULT_DATA_DIR,
  uploadsDir = DEFAULT_UPLOADS_DIR,
  auditFile = DEFAULT_AUDIT_FILE,
} = {}) {
  const router = express.Router();

  const uploadLimiter = createJsonRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 30,
    message: "Too many image uploads. Please try again later.",
  });

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_IMAGE_BYTES, files: 1 },
  });

  // Image upload route (multipart/form-data, mounted before JSON-only middleware)
  router.post(
    "/upload",
    (req, res, next) => {
      res.setHeader("Cache-Control", "no-store");
      const origin = req.get("origin");
      if (!isAllowedOrigin(origin, isProd)) {
        return res.status(403).json({ error: { code: "FORBIDDEN_ORIGIN", message: "Request origin is not allowed." } });
      }
      return next();
    },
    requirePermission("popups.write"),
    uploadLimiter,
    (req, res, next) => {
      upload.single("image")(req, res, (err) => {
        if (err) {
          if (err.code === "LIMIT_FILE_SIZE") {
            return res.status(413).json({ error: { code: "PAYLOAD_TOO_LARGE", message: "Image must be 300 KB or smaller." } });
          }
          return res.status(400).json({ error: { code: "UPLOAD_ERROR", message: err.message || "Invalid file upload." } });
        }
        return next();
      });
    },
    async (req, res) => {
      if (!req.file || !Buffer.isBuffer(req.file.buffer)) {
        return res.status(400).json({ error: { code: "VALIDATION", message: "Please select an image file." } });
      }
      const detected = detectImageType(req.file.buffer);
      if (!detected) {
        return res.status(400).json({
          error: { code: "INVALID_IMAGE_TYPE", message: "Only JPG, PNG, and WebP images are allowed." },
        });
      }

      await fs.promises.mkdir(uploadsDir, { recursive: true });
      const filename = `${crypto.randomBytes(16).toString("hex")}${detected.ext}`;
      const targetPath = path.join(uploadsDir, filename);
      await fs.promises.writeFile(targetPath, req.file.buffer);

      const url = `/uploads/popups/${filename}`;
      await logAudit(
        req.admin?.id || "anonymous",
        "popup.upload",
        { result: "success", ip: req.ip, userAgent: req.get("user-agent"), filename, mime: detected.mime, size: req.file.buffer.length },
        auditFile
      );

      return res.status(201).json({ ok: true, url });
    }
  );

  // JSON CRUD routes
  router.use(...applyAdminRouteSecurity({ isProd }));

  router.get("/", requirePermission("popups.read"), (req, res) => {
    const items = readJsonArraySafe(popupsFile);
    const announcements = readJsonArraySafe(path.join(dataDir, "announcements.json"));
    const plans = readJsonArraySafe(path.join(dataDir, "plans.json"));
    return res.json({ items, announcements, plans });
  });

  router.post("/", requirePermission("popups.write"), async (req, res) => {
    const check = validatePopupPayload(req.body);
    if (!check.ok) {
      return res.status(400).json({ error: { code: "VALIDATION", message: check.message } });
    }

    const created = await withFileLock(popupsFile, async () => {
      const list = readJsonArraySafe(popupsFile);
      const item = {
        id: `popup-${crypto.randomBytes(4).toString("hex")}`,
        priority: list.length,
        ...check.data,
        updatedAt: new Date().toISOString(),
      };
      list.push(item);
      await writeStaffAtomic(list, popupsFile);
      return item;
    });

    await logAudit(
      req.admin?.id || "anonymous",
      "popup.create",
      { result: "success", ip: req.ip, userAgent: req.get("user-agent"), id: created.id },
      auditFile
    );

    return res.status(201).json({ ok: true, item: created });
  });

  router.patch("/reorder", requirePermission("popups.write"), async (req, res) => {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(String) : null;
    if (!ids) {
      return res.status(400).json({ error: { code: "VALIDATION", message: "ids array is required." } });
    }

    const reordered = await withFileLock(popupsFile, async () => {
      const list = readJsonArraySafe(popupsFile);
      const byId = new Map(list.map((p) => [p.id, p]));
      const next = [];
      for (const id of ids) {
        if (byId.has(id)) {
          next.push(byId.get(id));
          byId.delete(id);
        }
      }
      for (const leftover of byId.values()) {
        next.push(leftover);
      }
      const normalized = next.map((p, idx) => ({ ...p, priority: idx }));
      await writeStaffAtomic(normalized, popupsFile);
      return normalized;
    });

    await logAudit(
      req.admin?.id || "anonymous",
      "popup.reorder",
      { result: "success", ip: req.ip, userAgent: req.get("user-agent"), count: reordered.length },
      auditFile
    );

    return res.json({ ok: true, items: reordered });
  });

  router.put("/:id", requirePermission("popups.write"), async (req, res) => {
    const id = String(req.params.id || "").trim();
    const check = validatePopupPayload(req.body);
    if (!check.ok) {
      return res.status(400).json({ error: { code: "VALIDATION", message: check.message } });
    }

    const outcome = await withFileLock(popupsFile, async () => {
      const list = readJsonArraySafe(popupsFile);
      const idx = list.findIndex((p) => p && p.id === id);
      if (idx === -1) return { ok: false };
      const oldImage = list[idx].image;
      const updated = {
        ...list[idx],
        ...check.data,
        id,
        priority: idx,
        updatedAt: new Date().toISOString(),
      };
      list[idx] = updated;
      await writeStaffAtomic(list, popupsFile);
      return { ok: true, item: updated, oldImage };
    });

    if (!outcome.ok) {
      return res.status(404).json({ error: { code: "NOT_FOUND", message: "Popup not found." } });
    }

    if (outcome.oldImage && outcome.oldImage !== outcome.item.image) {
      await safeDeleteUpload(outcome.oldImage, uploadsDir);
    }

    await logAudit(
      req.admin?.id || "anonymous",
      "popup.update",
      { result: "success", ip: req.ip, userAgent: req.get("user-agent"), id },
      auditFile
    );

    return res.json({ ok: true, item: outcome.item });
  });

  router.delete("/:id", requirePermission("popups.write"), async (req, res) => {
    const id = String(req.params.id || "").trim();
    const outcome = await withFileLock(popupsFile, async () => {
      const list = readJsonArraySafe(popupsFile);
      const target = list.find((p) => p && p.id === id);
      if (!target) return { ok: false };
      const next = list.filter((p) => p && p.id !== id).map((p, idx) => ({ ...p, priority: idx }));
      await writeStaffAtomic(next, popupsFile);
      return { ok: true, oldImage: target.image };
    });

    if (!outcome.ok) {
      return res.status(404).json({ error: { code: "NOT_FOUND", message: "Popup not found." } });
    }

    if (outcome.oldImage) {
      await safeDeleteUpload(outcome.oldImage, uploadsDir);
    }

    await logAudit(
      req.admin?.id || "anonymous",
      "popup.delete",
      { result: "success", ip: req.ip, userAgent: req.get("user-agent"), id },
      auditFile
    );

    return res.json({ ok: true });
  });

  return router;
}

module.exports = {
  DEFAULT_POPUPS_FILE,
  DEFAULT_UPLOADS_DIR,
  MAX_IMAGE_BYTES,
  detectImageType,
  isAllowedCtaLink,
  safeDeleteUpload,
  createAdminPopupsRouter,
};
