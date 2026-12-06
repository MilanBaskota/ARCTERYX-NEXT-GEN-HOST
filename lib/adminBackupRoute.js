const path = require("path");
const express = require("express");
const { buildExportPayload } = require("./backup");
const { readAllRequestsSync } = require("./requests");
const { todayKathmandu } = require("./dates");
const { requirePermission } = require("./permissions");
const { DEFAULT_AUDIT_FILE, logAudit } = require("./audit");
const { applyAdminRouteSecurity } = require("./adminMiddleware");

const DEFAULT_DATA_DIR = path.join(__dirname, "..", "data");
const DEFAULT_PRIVATE_DIR = path.join(__dirname, "..", "data", "private");

function createAdminBackupRouter({
  isProd = false,
  dataDir = DEFAULT_DATA_DIR,
  privateDir = DEFAULT_PRIVATE_DIR,
  auditFile = DEFAULT_AUDIT_FILE,
  nowFn = () => Date.now(),
} = {}) {
  const router = express.Router();
  router.use(...applyAdminRouteSecurity({ isProd }));

  router.get("/status", requirePermission("backups.export"), (req, res) => {
    const entries = readAllRequestsSync(auditFile);
    let lastExportAt = null;
    for (let i = entries.length - 1; i >= 0; i -= 1) {
      if (entries[i] && entries[i].action === "backup.export" && entries[i].result === "success") {
        lastExportAt = entries[i].time || null;
        break;
      }
    }
    return res.json({ lastExportAt });
  });

  router.get("/export", requirePermission("backups.export"), async (req, res) => {
    const nowMs = nowFn();
    const payload = buildExportPayload({ dataDir, privateDir, nowMs });
    const ymd = todayKathmandu(nowMs);

    await logAudit(
      req.admin?.id || "anonymous",
      "backup.export",
      {
        result: "success",
        ip: req.ip,
        userAgent: req.get("user-agent"),
        publicCount: Object.keys(payload.publicData).length,
        privateCount: Object.keys(payload.privateData).length,
      },
      auditFile
    );

    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="arcteryx-export-${ymd}.json"`);
    return res.send(JSON.stringify(payload, null, 2));
  });

  return router;
}

module.exports = {
  createAdminBackupRouter,
};
