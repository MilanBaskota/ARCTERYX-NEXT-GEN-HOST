const express = require("express");
const {
  DEFAULT_SERVERS_FILE,
  DEFAULT_CAPACITY_FILE,
  readServersSync,
  readCapacitySync,
  writeCapacity,
  computeUsedRamMB,
} = require("./serverStore");
const { requirePermission } = require("./permissions");
const { DEFAULT_AUDIT_FILE, logAudit } = require("./audit");
const { applyAdminRouteSecurity } = require("./adminMiddleware");

function createAdminCapacityRouter({
  isProd = false,
  serversFile = DEFAULT_SERVERS_FILE,
  capacityFile = DEFAULT_CAPACITY_FILE,
  auditFile = DEFAULT_AUDIT_FILE,
} = {}) {
  const router = express.Router();
  router.use(...applyAdminRouteSecurity({ isProd }));

  router.get("/", requirePermission("capacity.read"), (req, res) => {
    const cap = readCapacitySync(capacityFile);
    const servers = readServersSync(serversFile);
    const activeOrSuspended = servers.filter((s) => s && (s.status === "active" || s.status === "suspended"));
    const usedMB = computeUsedRamMB(servers);
    const percent = cap.sellableMB > 0 ? Math.round((usedMB / cap.sellableMB) * 100) : 0;

    const byPlanMap = new Map();
    for (const s of activeOrSuspended) {
      const key = s.planName || s.planId || "Custom";
      const prev = byPlanMap.get(key) || { planName: key, count: 0, ramMB: 0 };
      prev.count += 1;
      prev.ramMB += Number(s.ramMB) || 0;
      byPlanMap.set(key, prev);
    }

    return res.json({
      sellableMB: cap.sellableMB,
      usedMB,
      percent,
      byPlan: Array.from(byPlanMap.values()),
      servers: activeOrSuspended.map((s) => ({
        id: s.id,
        serverName: s.serverName,
        planName: s.planName,
        ramMB: s.ramMB,
        status: s.status,
      })),
    });
  });

  router.put("/", requirePermission("capacity.write"), async (req, res) => {
    const sellableMB = req.body && req.body.sellableMB;
    const outcome = await writeCapacity(sellableMB, capacityFile);
    if (!outcome.ok) {
      return res.status(outcome.statusCode).json({ error: { code: outcome.code, message: outcome.message } });
    }
    await logAudit(
      req.admin?.id || "anonymous",
      "capacity.update",
      {
        result: "success",
        ip: req.ip,
        userAgent: req.get("user-agent"),
        sellableMB: outcome.capacity.sellableMB,
      },
      auditFile
    );
    return res.json({ ok: true, capacity: outcome.capacity });
  });

  return router;
}

module.exports = {
  createAdminCapacityRouter,
};
