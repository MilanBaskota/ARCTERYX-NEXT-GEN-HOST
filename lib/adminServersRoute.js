const express = require("express");
const {
  DEFAULT_SERVERS_FILE,
  SERVER_TRANSITIONS,
  readServersSync,
  computeRenewalFlags,
  updateServer,
} = require("./serverStore");
const { todayKathmandu } = require("./dates");
const { requirePermission } = require("./permissions");
const { DEFAULT_AUDIT_FILE, logAudit } = require("./audit");
const { applyAdminRouteSecurity } = require("./adminMiddleware");

function enrichServer(server, todayYmd) {
  return {
    ...server,
    renewalFlags: computeRenewalFlags(server, todayYmd),
    allowedMoves: Array.from(SERVER_TRANSITIONS[server.status] || []),
  };
}

function createAdminServersRouter({
  isProd = false,
  serversFile = DEFAULT_SERVERS_FILE,
  auditFile = DEFAULT_AUDIT_FILE,
  nowFn = () => Date.now(),
} = {}) {
  const router = express.Router();
  router.use(...applyAdminRouteSecurity({ isProd }));

  router.get("/", requirePermission("servers.read"), (req, res) => {
    const todayYmd = todayKathmandu(nowFn());
    const servers = readServersSync(serversFile).map((s) => enrichServer(s, todayYmd)).reverse();
    const status = typeof req.query.status === "string" ? req.query.status.trim() : "";
    const due = typeof req.query.due === "string" ? req.query.due.trim() : "";
    const q = typeof req.query.q === "string" ? req.query.q.trim().toLowerCase() : "";

    let filtered = servers;
    if (status && status !== "all") {
      filtered = filtered.filter((s) => s.status === status);
    }
    if (due && due !== "all") {
      filtered = filtered.filter((s) => Boolean(s.renewalFlags && s.renewalFlags[due]));
    }
    if (q) {
      filtered = filtered.filter(
        (s) =>
          String(s.id || "").toLowerCase().includes(q) ||
          String(s.serverName || "").toLowerCase().includes(q) ||
          String(s.requestReference || "").toLowerCase().includes(q) ||
          String(s.panelServerId || "").toLowerCase().includes(q) ||
          String(s.address || "").toLowerCase().includes(q)
      );
    }

    const rawLimit = Number(req.query.limit);
    const limit = Number.isInteger(rawLimit) && rawLimit >= 1 ? Math.min(100, rawLimit) : 25;
    const rawPage = Number(req.query.page);
    const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1;
    const total = filtered.length;
    const start = (page - 1) * limit;
    const items = filtered.slice(start, start + limit);

    return res.json({ items, total, page, limit, todayYmd });
  });

  router.get("/:id", requirePermission("servers.read"), (req, res) => {
    const id = String(req.params.id || "").trim();
    const todayYmd = todayKathmandu(nowFn());
    const server = readServersSync(serversFile).find((s) => s && s.id === id);
    if (!server) {
      return res.status(404).json({ error: { code: "NOT_FOUND", message: "Server not found." } });
    }
    return res.json({ server: enrichServer(server, todayYmd) });
  });

  router.patch("/:id", requirePermission("servers.write"), async (req, res) => {
    const id = String(req.params.id || "").trim();
    const body = req.body && typeof req.body === "object" ? req.body : {};
    if (!Number.isInteger(body.expectedVersion) || body.expectedVersion < 0) {
      return res.status(400).json({ error: { code: "VALIDATION", message: "expectedVersion must be a non-negative integer." } });
    }
    const nowMs = nowFn();
    const outcome = await updateServer(id, {
      status: body.status,
      renewsOn: body.renewsOn,
      panelServerId: body.panelServerId,
      address: body.address,
      note: body.note,
      expectedVersion: body.expectedVersion,
      actorId: req.admin?.id || "anonymous",
      nowMs,
      serversFile,
    });
    if (!outcome.ok) {
      return res.status(outcome.statusCode).json({ error: { code: outcome.code, message: outcome.message } });
    }
    await logAudit(
      req.admin?.id || "anonymous",
      "server.update",
      {
        result: "success",
        ip: req.ip,
        userAgent: req.get("user-agent"),
        id,
        changedFields: outcome.changedFields,
      },
      auditFile
    );
    return res.json({ ok: true, server: enrichServer(outcome.server, todayKathmandu(nowMs)) });
  });

  return router;
}

module.exports = {
  createAdminServersRouter,
};
