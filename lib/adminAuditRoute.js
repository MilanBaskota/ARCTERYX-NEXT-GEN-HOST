const express = require("express");
const { DEFAULT_AUDIT_FILE } = require("./audit");
const { DEFAULT_STAFF_FILE, readStaffSync } = require("./staff");
const { readAllRequestsSync } = require("./requests");
const { requirePermission } = require("./permissions");
const { applyAdminRouteSecurity } = require("./adminMiddleware");

function createAdminAuditRouter({
  isProd = false,
  auditFile = DEFAULT_AUDIT_FILE,
  staffFile = DEFAULT_STAFF_FILE,
} = {}) {
  const router = express.Router();
  router.use(...applyAdminRouteSecurity({ isProd }));

  router.get("/", requirePermission("audit.read"), (req, res) => {
    const entries = readAllRequestsSync(auditFile);
    const staff = readStaffSync(staffFile);
    const emailById = new Map();
    for (const s of staff) {
      if (s && s.id && s.email) emailById.set(s.id, s.email);
    }

    const actionFilter = typeof req.query.action === "string" ? req.query.action.trim().toLowerCase() : "";
    const actorFilter = typeof req.query.actor === "string" ? req.query.actor.trim().toLowerCase() : "";
    const resultFilter = typeof req.query.result === "string" ? req.query.result.trim().toLowerCase() : "";
    const dateFilter = typeof req.query.date === "string" ? req.query.date.trim() : "";

    const sanitized = [];
    for (let i = entries.length - 1; i >= 0; i -= 1) {
      const e = entries[i];
      if (!e || typeof e !== "object") continue;
      const actorId = typeof e.actor === "string" ? e.actor : "anonymous";
      const actorEmail = emailById.get(actorId) || actorId;
      const item = {
        time: e.time || null,
        action: String(e.action || "unknown"),
        result: String(e.result || "info"),
        actor: actorEmail,
        meta: e.meta || undefined,
      };

      if (actionFilter && !item.action.toLowerCase().includes(actionFilter)) continue;
      if (actorFilter && !item.actor.toLowerCase().includes(actorFilter) && !actorId.toLowerCase().includes(actorFilter)) continue;
      if (resultFilter && resultFilter !== "all" && item.result.toLowerCase() !== resultFilter) continue;
      if (dateFilter && (!item.time || !String(item.time).startsWith(dateFilter))) continue;

      sanitized.push(item);
    }

    const rawLimit = Number(req.query.limit);
    const limit = Number.isInteger(rawLimit) && rawLimit >= 1 ? Math.min(100, rawLimit) : 25;
    const rawPage = Number(req.query.page);
    const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1;
    const total = sanitized.length;
    const start = (page - 1) * limit;
    const items = sanitized.slice(start, start + limit);

    return res.json({ items, total, page, limit });
  });

  return router;
}

module.exports = {
  createAdminAuditRouter,
};
