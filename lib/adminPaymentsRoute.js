const express = require("express");
const {
  DEFAULT_PAYMENTS_FILE,
  readPaymentsSync,
  computeNetRecordedMinor,
  summarizePaymentsByMonth,
  createPayment,
  voidPayment,
} = require("./paymentStore");
const {
  DEFAULT_REQUESTS_FILE,
  DEFAULT_STATE_FILE,
  readRequestsSafe,
  readStateMapSync,
  getRequestState,
  updateRequestState,
  computeRequestFlags,
} = require("./requestState");
const { DEFAULT_SERVERS_FILE, readServersSync, applyRenewalPayment } = require("./serverStore");
const { currentMonthKathmandu } = require("./dates");
const { formatAmount } = require("./money");
const { requirePermission } = require("./permissions");
const { DEFAULT_AUDIT_FILE, logAudit } = require("./audit");
const { applyAdminRouteSecurity } = require("./adminMiddleware");

function csvCell(val) {
  const str = val === null || val === undefined ? "" : String(val);
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function filterPayments(records, query) {
  const currency = typeof query.currency === "string" ? query.currency.trim().toUpperCase() : "";
  const kind = typeof query.kind === "string" ? query.kind.trim() : "";
  const status = typeof query.status === "string" ? query.status.trim() : "";
  const method = typeof query.method === "string" ? query.method.trim().toLowerCase() : "";
  const month = typeof query.month === "string" ? query.month.trim() : "";
  const dateFrom = typeof query.dateFrom === "string" ? query.dateFrom.trim() : "";
  const dateTo = typeof query.dateTo === "string" ? query.dateTo.trim() : "";
  const requestReference = typeof query.requestReference === "string" ? query.requestReference.trim() : "";
  const q = typeof query.q === "string" ? query.q.trim().toLowerCase() : "";

  return [...records]
    .reverse()
    .filter((r) => {
      if (!r) return false;
      if (currency && currency !== "ALL" && r.currency !== currency) return false;
      if (kind && kind !== "all" && r.kind !== kind) return false;
      if (status && status !== "all" && r.status !== status) return false;
      if (method && method !== "all" && !String(r.method || "").toLowerCase().includes(method)) return false;
      if (month && String(r.receivedOn || "").slice(0, 7) !== month) return false;
      if (dateFrom && String(r.receivedOn || "") < dateFrom) return false;
      if (dateTo && String(r.receivedOn || "") > dateTo) return false;
      if (requestReference && r.requestReference !== requestReference) return false;
      if (q) {
        const last4 = String(r.txnRef || "").slice(-4).toLowerCase();
        const refMatch = String(r.requestReference || "").toLowerCase().includes(q);
        const idMatch = String(r.id || "").toLowerCase().includes(q);
        const methodMatch = String(r.method || "").toLowerCase().includes(q);
        if (!last4.includes(q) && !refMatch && !idMatch && !methodMatch) return false;
      }
      return true;
    });
}

function createAdminPaymentsRouter({
  isProd = false,
  paymentsFile = DEFAULT_PAYMENTS_FILE,
  requestsFile = DEFAULT_REQUESTS_FILE,
  reqStateFile = DEFAULT_STATE_FILE,
  serversFile = DEFAULT_SERVERS_FILE,
  auditFile = DEFAULT_AUDIT_FILE,
  nowFn = () => Date.now(),
} = {}) {
  const router = express.Router();
  router.use(...applyAdminRouteSecurity({ isProd }));

  router.get("/", requirePermission("payments.read"), (req, res) => {
    const records = readPaymentsSync(paymentsFile);
    const filtered = filterPayments(records, req.query || {});
    const rawLimit = Number(req.query.limit);
    const limit = Number.isInteger(rawLimit) && rawLimit >= 1 ? Math.min(100, rawLimit) : 25;
    const rawPage = Number(req.query.page);
    const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1;
    const total = filtered.length;
    const start = (page - 1) * limit;
    const items = filtered.slice(start, start + limit);

    return res.json({ items, total, page, limit });
  });

  router.get("/summary", requirePermission("payments.read"), (req, res) => {
    const nowMs = nowFn();
    const month =
      typeof req.query.month === "string" && /^\d{4}-\d{2}$/.test(req.query.month.trim())
        ? req.query.month.trim()
        : currentMonthKathmandu(nowMs);
    const records = readPaymentsSync(paymentsFile);
    const { records: reqs } = readRequestsSafe(requestsFile);
    const stateMap = readStateMapSync(reqStateFile);
    let pendingCount = 0;
    let overdueCount = 0;
    for (const r of reqs) {
      const st = getRequestState(stateMap, r.reference);
      if (st.status === "awaiting_payment") {
        pendingCount += 1;
        if (computeRequestFlags(r, st, nowMs).overduePayment) overdueCount += 1;
      }
    }
    return res.json({
      month,
      summary: summarizePaymentsByMonth(records, month),
      pendingCount,
      overdueCount,
      totalRecordedCount: records.filter((r) => r && r.status === "recorded").length,
    });
  });

  router.get("/candidates", requirePermission("payments.read"), (req, res) => {
    const q = typeof req.query.q === "string" ? req.query.q.trim().toLowerCase() : "";
    const { records } = readRequestsSafe(requestsFile);
    const stateMap = readStateMapSync(reqStateFile);
    const items = [];
    for (let i = records.length - 1; i >= 0 && items.length < 30; i -= 1) {
      const r = records[i];
      if (!r) continue;
      const st = getRequestState(stateMap, r.reference);
      if (q) {
        const hay = `${r.reference} ${r.name || ""} ${r.contact || ""} ${r.planName || ""}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }
      items.push({
        reference: r.reference,
        name: r.name,
        planName: r.planName || r.planId,
        currency: r.currency,
        quotedPrice: r.quotedPrice,
        status: st.status,
      });
    }
    return res.json({ items });
  });

  router.get("/export.csv", requirePermission("payments.export"), async (req, res) => {
    const records = readPaymentsSync(paymentsFile);
    const rows = filterPayments(records, req.query || {});
    const header = [
      "id",
      "createdAt",
      "kind",
      "status",
      "requestReference",
      "serverId",
      "currency",
      "amount",
      "receivedOn",
      "method",
      "txnRef",
      "note",
      "voidReason",
    ].join(",");

    const lines = rows.map((r) =>
      [
        r.id,
        r.createdAt,
        r.kind,
        r.status,
        r.requestReference,
        r.serverId || "",
        r.currency,
        formatAmount(r.amountMinor),
        r.receivedOn,
        r.method,
        r.txnRef,
        r.note || "",
        r.voidReason || "",
      ]
        .map(csvCell)
        .join(",")
    );

    await logAudit(
      req.admin?.id || "anonymous",
      "payment.export",
      {
        result: "success",
        ip: req.ip,
        userAgent: req.get("user-agent"),
        count: rows.length,
      },
      auditFile
    );

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="payments.csv"');
    res.setHeader("Cache-Control", "no-store");
    return res.send([header, ...lines].join("\r\n"));
  });

  router.post("/", requirePermission("payments.write"), async (req, res) => {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const requestReference = typeof body.requestReference === "string" ? body.requestReference.trim() : "";
    const serverId = typeof body.serverId === "string" && body.serverId.trim() ? body.serverId.trim() : null;

    const { records: reqRecords } = readRequestsSafe(requestsFile);
    const reqRec = reqRecords.find((r) => r.reference === requestReference);
    if (!reqRec) {
      return res.status(404).json({
        error: { code: "NOT_FOUND", message: "Request reference not found." },
      });
    }

    let targetServer = null;
    if (serverId) {
      targetServer = readServersSync(serversFile).find((s) => s && s.id === serverId);
      if (!targetServer) {
        return res.status(404).json({
          error: { code: "NOT_FOUND", message: "Server not found." },
        });
      }
    }

    const expectedCurrency = targetServer ? targetServer.currency : reqRec.currency;
    const quotedMinor = Number.isFinite(Number(reqRec.quotedPrice)) ? Math.round(Number(reqRec.quotedPrice) * 100) : 0;

    const outcome = await createPayment(body, {
      actorId: req.admin?.id || "anonymous",
      expectedCurrency,
      quotedMinor,
      requestCreatedAt: reqRec.createdAt,
      nowMs: nowFn(),
      paymentsFile,
    });

    if (!outcome.ok) {
      return res.status(outcome.statusCode).json({
        error: {
          code: outcome.code,
          message: outcome.message,
          fields: outcome.fields,
          existingId: outcome.existingId,
        },
      });
    }

    let renewedServer = null;
    if (!outcome.idempotent && !outcome.dryRun) {
      if (targetServer && outcome.record.kind === "payment") {
        const ren = await applyRenewalPayment(targetServer.id, {
          reactivateServer: body.reactivateServer === true,
          actorId: req.admin?.id || "anonymous",
          nowMs: nowFn(),
          serversFile,
        });
        if (ren.ok) renewedServer = ren.server;
      }
      await logAudit(
        req.admin?.id || "anonymous",
        "payment.create",
        {
          result: "success",
          ip: req.ip,
          userAgent: req.get("user-agent"),
          id: outcome.record.id,
          requestReference: outcome.record.requestReference,
          kind: outcome.record.kind,
          currency: outcome.record.currency,
          amountMinor: outcome.record.amountMinor,
          txnRefLast4: outcome.record.txnRef.slice(-4),
          ...(renewedServer ? { renewedServerId: renewedServer.id } : {}),
        },
        auditFile
      );
    }

    return res.status(outcome.idempotent || outcome.dryRun ? 200 : 201).json({
      ok: true,
      dryRun: Boolean(outcome.dryRun),
      idempotent: outcome.idempotent,
      record: outcome.record,
      renewedServer,
      warnings: outcome.warnings,
    });
  });

  router.post("/:id/void", requirePermission("payments.void"), async (req, res) => {
    const id = String(req.params.id || "").trim();
    const reason = req.body && typeof req.body.reason === "string" ? req.body.reason : "";
    const actorId = req.admin?.id || "anonymous";

    const outcome = await voidPayment(id, {
      reason,
      actorId,
      nowMs: nowFn(),
      paymentsFile,
    });

    if (!outcome.ok) {
      return res.status(outcome.statusCode).json({
        error: { code: outcome.code, message: outcome.message },
      });
    }

    let requestReverted = false;
    const ref = outcome.record.requestReference;
    const { records: reqRecords } = readRequestsSafe(requestsFile);
    const reqRec = reqRecords.find((r) => r.reference === ref);
    if (reqRec) {
      const stateMap = readStateMapSync(reqStateFile);
      const st = getRequestState(stateMap, ref);
      if (st.status === "paid") {
        const quotedMinor = Number.isFinite(Number(reqRec.quotedPrice)) ? Math.round(Number(reqRec.quotedPrice) * 100) : 0;
        const netMinor = computeNetRecordedMinor(outcome.records, ref, reqRec.currency);
        if (netMinor < quotedMinor) {
          const rev = await updateRequestState(
            ref,
            {
              status: "awaiting_payment",
              note: `Payment ${id} voided; net payments below quote.`,
              expectedVersion: st.version,
              actorId,
            },
            reqStateFile
          );
          if (rev.ok) requestReverted = true;
        }
      }
    }

    await logAudit(
      actorId,
      "payment.void",
      {
        result: "success",
        ip: req.ip,
        userAgent: req.get("user-agent"),
        id: outcome.record.id,
        requestReference: outcome.record.requestReference,
        requestReverted,
      },
      auditFile
    );

    return res.json({
      ok: true,
      record: outcome.record,
      requestReverted,
    });
  });

  return router;
}

module.exports = {
  createAdminPaymentsRouter,
};
