const fs = require("fs");
const path = require("path");
const express = require("express");
const { writeStaffAtomic } = require("./staff");
const { withFileLock } = require("./stateStore");
const { validateSettingsPatch } = require("./publicSettings");
const { requirePermission } = require("./permissions");
const { DEFAULT_AUDIT_FILE, logAudit } = require("./audit");
const { applyAdminRouteSecurity } = require("./adminMiddleware");

const DEFAULT_DATA_DIR = path.join(__dirname, "..", "data");
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ALLOWED_BLOCK_TYPES = new Set(["p", "h2", "ul", "ol", "code", "note"]);
const ALLOWED_COMPONENT_STATES = new Set([
  "operational",
  "degraded",
  "partial_outage",
  "major_outage",
  "maintenance",
]);
const ALLOWED_ANN_TYPES = new Set(["info", "warning", "success", "danger"]);

function readJsonFile(filePath, fallback) {
  if (!fs.existsSync(filePath)) return fallback;
  const raw = fs.readFileSync(filePath, "utf8").trim();
  if (!raw) return fallback;
  return JSON.parse(raw);
}

function validateFaq(list) {
  if (!Array.isArray(list) || list.length > 100) {
    return { ok: false, message: "FAQ must be an array of at most 100 items." };
  }
  const seen = new Set();
  const clean = [];
  for (let i = 0; i < list.length; i += 1) {
    const item = list[i];
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      return { ok: false, message: `FAQ item ${i + 1} must be an object.` };
    }
    const id = typeof item.id === "string" ? item.id.trim() : "";
    const category = typeof item.category === "string" && item.category.trim() ? item.category.trim() : "General";
    const question = typeof item.question === "string" ? item.question.trim() : "";
    const answer = typeof item.answer === "string" ? item.answer.trim() : "";
    const order = Number.isInteger(item.order) ? item.order : i;
    const published = item.published !== false;
    if (!SLUG_RE.test(id) || id.length > 60) {
      return { ok: false, message: `FAQ item ${i + 1} id must be a slug (max 60 chars).` };
    }
    if (seen.has(id)) {
      return { ok: false, message: `Duplicate FAQ id: ${id}` };
    }
    seen.add(id);
    if (category.length < 1 || category.length > 40) {
      return { ok: false, message: `FAQ item ${i + 1} category must be 1-40 chars.` };
    }
    if (question.length < 1 || question.length > 200) {
      return { ok: false, message: `FAQ item ${i + 1} question must be 1-200 chars.` };
    }
    if (answer.length < 1 || answer.length > 4000) {
      return { ok: false, message: `FAQ item ${i + 1} answer must be 1-4000 chars.` };
    }
    clean.push({ id, category, question, answer, order, published });
  }
  return { ok: true, data: clean };
}

function validateArticlesOrPosts(list, label = "articles") {
  if (!Array.isArray(list) || list.length > 100) {
    return { ok: false, message: `${label} must be an array of at most 100 items.` };
  }
  const seenSlugs = new Set();
  const seenIds = new Set();
  const clean = [];

  for (let i = 0; i < list.length; i += 1) {
    const item = list[i];
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      return { ok: false, message: `Item ${i + 1} must be an object.` };
    }
    const id = typeof item.id === "string" ? item.id.trim() : "";
    const slug = typeof item.slug === "string" ? item.slug.trim() : "";
    const title = typeof item.title === "string" ? item.title.trim() : "";
    const category = typeof item.category === "string" ? item.category.trim() : "";
    const summary = typeof item.summary === "string" ? item.summary.trim() : "";
    const updated = typeof item.updated === "string" ? item.updated.trim() : "";

    if (!SLUG_RE.test(id) || id.length > 60) {
      return { ok: false, message: `Item ${i + 1} id must be a slug (max 60 chars).` };
    }
    if (seenIds.has(id)) return { ok: false, message: `Duplicate id: ${id}` };
    seenIds.add(id);

    if (!SLUG_RE.test(slug) || slug.length < 2 || slug.length > 80) {
      return { ok: false, message: `Item ${i + 1} slug must be 2-80 lowercase letters, numbers, or hyphens.` };
    }
    if (seenSlugs.has(slug)) {
      return { ok: false, message: `Duplicate slug: ${slug}` };
    }
    seenSlugs.add(slug);

    if (title.length < 1 || title.length > 120) {
      return { ok: false, message: `Item ${i + 1} title must be 1-120 chars.` };
    }
    if (category.length > 40) {
      return { ok: false, message: `Item ${i + 1} category max 40 chars.` };
    }
    if (summary.length > 400) {
      return { ok: false, message: `Item ${i + 1} summary max 400 chars.` };
    }

    if (!Array.isArray(item.blocks) || item.blocks.length === 0 || item.blocks.length > 50) {
      return { ok: false, message: `Item ${i + 1} blocks must be a non-empty array (max 50).` };
    }
    const cleanBlocks = [];
    for (let b = 0; b < item.blocks.length; b += 1) {
      const blk = item.blocks[b];
      if (!blk || typeof blk !== "object" || Array.isArray(blk)) {
        return { ok: false, message: `Item ${i + 1} block ${b + 1} must be an object.` };
      }
      const type = typeof blk.type === "string" ? blk.type.trim() : "";
      if (!ALLOWED_BLOCK_TYPES.has(type)) {
        return { ok: false, message: `Block type "${type}" is not allowed.` };
      }
      if (type === "ul" || type === "ol") {
        if (!Array.isArray(blk.items) || blk.items.length === 0 || blk.items.length > 50) {
          return { ok: false, message: `List block ${b + 1} must have 1-50 items.` };
        }
        const items = blk.items.map((x) => (typeof x === "string" ? x.trim() : "")).filter(Boolean);
        if (items.length !== blk.items.length) {
          return { ok: false, message: `List block ${b + 1} items must be non-empty strings.` };
        }
        cleanBlocks.push({ type, items });
      } else {
        const text = typeof blk.text === "string" ? blk.text.trim() : "";
        if (text.length < 1 || text.length > 4000) {
          return { ok: false, message: `Block ${b + 1} text must be 1-4000 chars.` };
        }
        cleanBlocks.push({ type, text });
      }
    }

    clean.push({ id, slug, title, category, summary, updated, blocks: cleanBlocks });
  }
  return { ok: true, data: clean };
}

function validateAnnouncements(list) {
  if (!Array.isArray(list) || list.length > 50) {
    return { ok: false, message: "Announcements must be an array of at most 50 items." };
  }
  const seen = new Set();
  const clean = [];
  for (let i = 0; i < list.length; i += 1) {
    const item = list[i];
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      return { ok: false, message: `Announcement ${i + 1} must be an object.` };
    }
    const id = typeof item.id === "string" ? item.id.trim() : "";
    const title = typeof item.title === "string" ? item.title.trim() : "";
    const message = typeof item.message === "string" ? item.message.trim() : "";
    const type = typeof item.type === "string" ? item.type.trim() : "info";
    const active = item.active === true;
    const updated = typeof item.updated === "string" ? item.updated.trim() : "";
    if (!SLUG_RE.test(id) || id.length > 60) {
      return { ok: false, message: `Announcement ${i + 1} id must be a slug.` };
    }
    if (seen.has(id)) return { ok: false, message: `Duplicate announcement id: ${id}` };
    seen.add(id);
    if (title.length < 1 || title.length > 120) {
      return { ok: false, message: `Announcement ${i + 1} title must be 1-120 chars.` };
    }
    if (message.length < 1 || message.length > 1000) {
      return { ok: false, message: `Announcement ${i + 1} message must be 1-1000 chars.` };
    }
    if (!ALLOWED_ANN_TYPES.has(type)) {
      return { ok: false, message: `Announcement ${i + 1} type must be info, warning, success, or danger.` };
    }
    clean.push({ id, title, message, type, active, updated });
  }
  return { ok: true, data: clean };
}

function validateStatus(obj) {
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
    return { ok: false, message: "Status payload must be an object." };
  }
  const updated = typeof obj.updated === "string" ? obj.updated.trim() : "";
  if (!Array.isArray(obj.components) || obj.components.length > 30) {
    return { ok: false, message: "components must be an array." };
  }
  const components = [];
  for (const c of obj.components) {
    if (!c || typeof c !== "object") return { ok: false, message: "Invalid component." };
    const id = typeof c.id === "string" ? c.id.trim() : "";
    const name = typeof c.name === "string" ? c.name.trim() : "";
    const state = typeof c.state === "string" ? c.state.trim() : "";
    if (!SLUG_RE.test(id) || !name || !ALLOWED_COMPONENT_STATES.has(state)) {
      return { ok: false, message: `Invalid component "${id || name}".` };
    }
    components.push({ id, name, state });
  }

  const incidents = Array.isArray(obj.incidents)
    ? obj.incidents.map((inc) => ({
        id: String(inc?.id || "").trim(),
        title: String(inc?.title || "").trim().slice(0, 120),
        status: String(inc?.status || "investigating").trim(),
        impact: String(inc?.impact || "minor").trim(),
        createdAt: String(inc?.createdAt || "").trim(),
        updates: Array.isArray(inc?.updates)
          ? inc.updates.map((u) => ({
              at: String(u?.at || "").trim(),
              status: String(u?.status || "").trim(),
              message: String(u?.message || "").trim().slice(0, 1000),
            }))
          : [],
      }))
    : [];

  const maintenance = Array.isArray(obj.maintenance)
    ? obj.maintenance.map((m) => ({
        id: String(m?.id || "").trim(),
        title: String(m?.title || "").trim().slice(0, 120),
        status: String(m?.status || "scheduled").trim(),
        scheduledFor: String(m?.scheduledFor || "").trim(),
        message: String(m?.message || "").trim().slice(0, 1000),
      }))
    : [];

  return { ok: true, data: { updated, components, incidents, maintenance } };
}

function createAdminContentRouter({
  isProd = false,
  dataDir = DEFAULT_DATA_DIR,
  auditFile = DEFAULT_AUDIT_FILE,
} = {}) {
  const router = express.Router();
  router.use(...applyAdminRouteSecurity({ isProd }));

  const arrayConfigs = [
    { path: "/faq", file: "faq.json", fallback: [], validate: validateFaq, perm: "faq.write", audit: "content.faq.update" },
    { path: "/articles", file: "articles.json", fallback: [], validate: (d) => validateArticlesOrPosts(d, "articles"), perm: "content.write", audit: "content.articles.update" },
    { path: "/posts", file: "posts.json", fallback: [], validate: (d) => validateArticlesOrPosts(d, "posts"), perm: "content.write", audit: "content.posts.update" },
    { path: "/announcements", file: "announcements.json", fallback: [], validate: validateAnnouncements, perm: "content.write", audit: "content.announcements.update" },
    { path: "/status", file: "status.json", fallback: { updated: "", components: [], incidents: [], maintenance: [] }, validate: validateStatus, perm: "status.write", audit: "status.update", autoTimestamp: true },
  ];

  arrayConfigs.forEach((cfg) => {
    const filePath = path.join(dataDir, cfg.file);

    router.get(cfg.path, requirePermission("content.read"), (req, res) => {
      return res.json({ data: readJsonFile(filePath, cfg.fallback) });
    });

    router.put(cfg.path, requirePermission(cfg.perm), async (req, res) => {
      const payload = req.body && Object.prototype.hasOwnProperty.call(req.body, "data") ? req.body.data : req.body;
      const check = cfg.validate(payload);
      if (!check.ok) {
        return res.status(400).json({ error: { code: "VALIDATION", message: check.message } });
      }
      if (cfg.autoTimestamp && check.data && typeof check.data === "object") {
        check.data.updated = new Date().toISOString();
      }
      await withFileLock(filePath, async () => {
        await writeStaffAtomic(check.data, filePath);
      });
      await logAudit(
        req.admin?.id || "anonymous",
        cfg.audit,
        {
          result: "success",
          ip: req.ip,
          userAgent: req.get("user-agent"),
          count: Array.isArray(check.data) ? check.data.length : undefined,
        },
        auditFile
      );
      return res.json({ ok: true, data: check.data });
    });
  });

  const settingsFile = path.join(dataDir, "settings.json");
  router.get("/settings", requirePermission("content.read"), (req, res) => {
    return res.json({ data: readJsonFile(settingsFile, {}) });
  });

  router.put("/settings", requirePermission("settings.write"), async (req, res) => {
    const outcome = await withFileLock(settingsFile, async () => {
      const current = readJsonFile(settingsFile, {});
      const check = validateSettingsPatch(req.body, current);
      if (!check.ok) return check;
      await writeStaffAtomic(check.data, settingsFile);
      return check;
    });

    if (!outcome.ok) {
      return res.status(400).json({ error: { code: "VALIDATION", message: outcome.message, fields: outcome.fields } });
    }

    await logAudit(
      req.admin?.id || "anonymous",
      "settings.update",
      {
        result: "success",
        ip: req.ip,
        userAgent: req.get("user-agent"),
        changedFields: outcome.changedFields,
      },
      auditFile
    );
    return res.json({ ok: true, data: outcome.data });
  });

  return router;
}

module.exports = {
  createAdminContentRouter,
  validateFaq,
  validateArticlesOrPosts,
  validateAnnouncements,
  validateStatus,
};
