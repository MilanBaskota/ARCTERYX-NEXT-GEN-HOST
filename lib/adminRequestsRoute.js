const fs = require("fs");
const path = require("path");
const express = require("express");
const { withFileLock, readStateMapSync: readRawStateMap } = require("./stateStore");
const { writeStaffAtomic } = require("./staff");
const {
  DEFAULT_REQUESTS_FILE,
  DEFAULT_STATE_FILE,
  ALL_STATUSES,
  ALLOWED_TRANSITIONS,
  readRequestsSafe,
  readStateMapSync,
  getRequestState,
  updateRequestState,
  computeRequestFlags,
} = require("./requestState");
const {
  DEFAULT_TEMPLATES_FILE,
  readTemplatesSync,
  validateTemplates,
  saveTemplates,
} = require("./replyTemplates");
const {
  DEFAULT_PAYMENTS_FILE,
  readPaymentsSync,
  computeNetRecordedMinor,
} = require("./paymentStore");
const { DEFAULT_CUSTOMERS_FILE, readCustomersSync, ensureCustomerForRequest } = require("./customerStore");
const {
  DEFAULT_SERVERS_FILE,
  DEFAULT_CAPACITY_FILE,
  DEFAULT_PLANS_FILE,
  readServersSync,
  createServerForRequest,
} = require("./serverStore");
const { requirePermission, hasPermission } = require("./permissions");
const { DEFAULT_AUDIT_FILE, logAudit } = require("./audit");
const { applyAdminRouteSecurity } = require("./adminMiddleware");

function stripSensitiveAndMerge(record, state, nowMs = Date.now()) {
  const { ipHash: _omitted, ...safeRecord } = record;
  const { overdueReply, overduePayment } = computeRequestFlags(record, state, nowMs);

  return {
    ...safeRecord,
    status: state.status,
    updatedAt: state.updatedAt || record.createdAt,
    stateVersion: state.version,
    overdueReply,
    overduePayment,
    allowedMoves: Array.from(ALLOWED_TRANSITIONS[state.status] || []),
  };
}

function getQuotedMinor(rec) {
  const qp = Number(rec?.quotedPrice);
  return Number.isFinite(qp) && qp > 0 ? Math.round(qp * 100) : 0;
}

function createAdminRequestsRouter({
  isProd = false,
  requestsFile = DEFAULT_REQUESTS_FILE,
  stateFile = DEFAULT_STATE_FILE,
  templatesFile = DEFAULT_TEMPLATES_FILE,
  paymentsFile = DEFAULT_PAYMENTS_FILE,
  customersFile = DEFAULT_CUSTOMERS_FILE,
  serversFile = DEFAULT_SERVERS_FILE,
  capacityFile = DEFAULT_CAPACITY_FILE,
  plansFile = DEFAULT_PLANS_FILE,
  auditFile = DEFAULT_AUDIT_FILE,
  nowFn = () => Date.now(),
} = {}) {
  const router = express.Router();
  router.use(...applyAdminRouteSecurity({ isProd }));

  // Templates routes (mounted before /:reference so "templates" is not treated as a reference)
  router.get("/templates", requirePermission("templates.read"), (req, res) => {
    return res.json({ templates: readTemplatesSync(templatesFile) });
  });

  router.put("/templates", requirePermission("templates.write"), async (req, res) => {
    const incoming = req.body && Array.isArray(req.body.templates) ? req.body.templates : req.body;
    const validation = validateTemplates(incoming);
    if (!validation.ok) {
      return res.status(400).json({
        error: { code: "VALIDATION", message: validation.message, fields: validation.fields },
      });
    }

    await saveTemplates(validation.data, templatesFile);
    await logAudit(
      req.admin?.id || "anonymous",
      "templates.update",
      {
        result: "success",
        ip: req.ip,
        userAgent: req.get("user-agent"),
        count: validation.data.length,
      },
      auditFile
    );

    return res.json({ ok: true, templates: validation.data });
  });

  function getLinkedReferenceSet() {
    const linked = new Set();
    for (const c of readCustomersSync(customersFile)) {
      if (c && Array.isArray(c.requestReferences)) {
        c.requestReferences.forEach((ref) => ref && linked.add(ref));
      }
    }
    for (const s of readServersSync(serversFile)) {
      if (s && s.requestReference) linked.add(s.requestReference);
    }
    for (const p of readPaymentsSync(paymentsFile)) {
      if (p && p.requestReference) linked.add(p.requestReference);
    }
    return linked;
  }

  router.post("/cleanup", requirePermission("requests.write"), async (req, res) => {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const rawWindow = body.olderThanDays;
    const dryRun = body.dryRun !== false;

    let cutoffMs = null;
    if (rawWindow === "all") {
      cutoffMs = Infinity;
    } else if (rawWindow === 30 || rawWindow === 60 || rawWindow === 90) {
      cutoffMs = nowFn() - rawWindow * 24 * 60 * 60 * 1000;
    } else {
      return res.status(400).json({
        error: { code: "VALIDATION", message: "olderThanDays must be 30, 60, 90, or 'all'." },
      });
    }

    const computeMatches = () => {
      const { records } = readRequestsSafe(requestsFile);
      const stateMap = readStateMapSync(stateFile);
      const linked = getLinkedReferenceSet();
      const matchedRefs = new Set();
      for (const rec of records) {
        if (!rec || !rec.reference || linked.has(rec.reference)) continue;
        const st = getRequestState(stateMap, rec.reference);
        if (st.status !== "rejected" && st.status !== "expired") continue;
        if (cutoffMs !== Infinity) {
          const ts = Date.parse(st.updatedAt || rec.createdAt);
          if (!Number.isFinite(ts) || ts > cutoffMs) continue;
        }
        matchedRefs.add(rec.reference);
      }
      return { records, matchedRefs };
    };

    if (dryRun) {
      const { matchedRefs } = computeMatches();
      return res.json({ ok: true, dryRun: true, count: matchedRefs.size, references: Array.from(matchedRefs) });
    }

    const deletedCount = await withFileLock(requestsFile, async () => {
      const { records, matchedRefs } = computeMatches();
      if (matchedRefs.size === 0) return 0;
      const nextRecords = records.filter((r) => r && !matchedRefs.has(r.reference));
      await fs.promises.mkdir(path.dirname(requestsFile), { recursive: true });
      const content = nextRecords.map((r) => JSON.stringify(r)).join("\n") + (nextRecords.length ? "\n" : "");
      const tmp = `${requestsFile}.tmp.${process.pid}`;
      await fs.promises.writeFile(tmp, content, "utf8");
      await fs.promises.rename(tmp, requestsFile);

      const rawState = readRawStateMap(stateFile);
      let stateChanged = false;
      for (const ref of matchedRefs) {
        if (Object.prototype.hasOwnProperty.call(rawState, ref)) {
          delete rawState[ref];
          stateChanged = true;
        }
      }
      if (stateChanged) {
        await writeStaffAtomic(rawState, stateFile);
      }
      return matchedRefs.size;
    });

    await logAudit(
      req.admin?.id || "anonymous",
      "request.cleanup",
      { result: "success", ip: req.ip, userAgent: req.get("user-agent"), olderThanDays: rawWindow, deletedCount },
      auditFile
    );

    return res.json({ ok: true, dryRun: false, deletedCount });
  });

  router.delete("/:reference", requirePermission("requests.write"), async (req, res) => {
    const reference = String(req.params.reference || "").trim();
    const outcome = await withFileLock(requestsFile, async () => {
      const { records } = readRequestsSafe(requestsFile);
      if (!records.some((r) => r && r.reference === reference)) {
        return { ok: false, statusCode: 404, code: "NOT_FOUND", message: "Request not found." };
      }
      if (getLinkedReferenceSet().has(reference)) {
        return { ok: false, statusCode: 409, code: "LINKED_RECORD", message: "Cannot delete a request linked to a customer, server, or payment." };
      }
      const nextRecords = records.filter((r) => r && r.reference !== reference);
      await fs.promises.mkdir(path.dirname(requestsFile), { recursive: true });
      const content = nextRecords.map((r) => JSON.stringify(r)).join("\n") + (nextRecords.length ? "\n" : "");
      const tmp = `${requestsFile}.tmp.${process.pid}`;
      await fs.promises.writeFile(tmp, content, "utf8");
      await fs.promises.rename(tmp, requestsFile);

      const rawState = readRawStateMap(stateFile);
      if (Object.prototype.hasOwnProperty.call(rawState, reference)) {
        delete rawState[reference];
        await writeStaffAtomic(rawState, stateFile);
      }
      return { ok: true };
    });

    if (!outcome.ok) {
      return res.status(outcome.statusCode).json({ error: { code: outcome.code, message: outcome.message } });
    }

    await logAudit(
      req.admin?.id || "anonymous",
      "request.delete",
      { result: "success", ip: req.ip, userAgent: req.get("user-agent"), reference },
      auditFile
    );
    return res.json({ ok: true });
  });

  router.get("/", requirePermission("requests.read"), (req, res) => {
    const { records, corruptCount } = readRequestsSafe(requestsFile);
    const stateMap = readStateMapSync(stateFile);
    const nowMs = Date.now();

    const counts = { all: records.length };
    for (const s of ALL_STATUSES) counts[s] = 0;

    // Reverse chronological (newest first)
    const merged = [];
    for (let i = records.length - 1; i >= 0; i -= 1) {
      const rec = records[i];
      const st = getRequestState(stateMap, rec.reference);
      if (counts[st.status] !== undefined) counts[st.status] += 1;
      merged.push(stripSensitiveAndMerge(rec, st, nowMs));
    }

    const statusFilter = typeof req.query.status === "string" ? req.query.status.trim() : "";
    const q = typeof req.query.q === "string" ? req.query.q.trim().toLowerCase() : "";

    let filtered = merged;
    if (statusFilter && statusFilter !== "all") {
      filtered = filtered.filter((item) => item.status === statusFilter);
    }
    if (q) {
      filtered = filtered.filter(
        (item) =>
          String(item.reference || "").toLowerCase().includes(q) ||
          String(item.name || "").toLowerCase().includes(q) ||
          String(item.contact || "").toLowerCase().includes(q)
      );
    }

    const rawLimit = Number(req.query.limit);
    const limit = Number.isInteger(rawLimit) && rawLimit >= 1 ? Math.min(100, rawLimit) : 25;
    const rawPage = Number(req.query.page);
    const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1;
    const total = filtered.length;
    const start = (page - 1) * limit;
    const items = filtered.slice(start, start + limit);

    return res.json({
      items,
      total,
      page,
      limit,
      counts,
      corruptCount,
    });
  });

  router.get("/:reference", requirePermission("requests.read"), async (req, res) => {
    const reference = String(req.params.reference || "").trim();
    const { records } = readRequestsSafe(requestsFile);
    const rec = records.find((r) => r.reference === reference);
    if (!rec) {
      return res.status(404).json({ error: { code: "NOT_FOUND", message: "Request not found." } });
    }

    const stateMap = readStateMapSync(stateFile);
    const st = getRequestState(stateMap, reference);
    const allPayments = readPaymentsSync(paymentsFile);
    const reqPayments = allPayments.filter((p) => p && p.requestReference === reference);
    const quotedMinor = getQuotedMinor(rec);
    const netMinor = computeNetRecordedMinor(allPayments, reference, rec.currency);
    const linkedServer = readServersSync(serversFile).find((s) => s && s.requestReference === reference) || null;

    const item = {
      ...stripSensitiveAndMerge(rec, st),
      history: st.history,
      stateNotes: st.notes,
      server: linkedServer,
      paymentsSummary: {
        quotedMinor,
        netMinor,
        currency: rec.currency || "NPR",
        items: reqPayments.map((p) => ({
          id: p.id,
          kind: p.kind,
          amountMinor: p.amountMinor,
          currency: p.currency,
          receivedOn: p.receivedOn,
          method: p.method,
          txnRef: p.txnRef,
          status: p.status,
        })),
      },
    };

    await logAudit(
      req.admin?.id || "anonymous",
      "request.view",
      {
        result: "success",
        ip: req.ip,
        userAgent: req.get("user-agent"),
        reference,
      },
      auditFile
    );

    return res.json({ item });
  });

  router.patch("/:reference", requirePermission("requests.read"), async (req, res) => {
    const reference = String(req.params.reference || "").trim();
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const status = typeof body.status === "string" ? body.status.trim() : undefined;

    const neededPerm =
      status === "paid"
        ? "requests.mark_paid"
        : status === "server_created"
          ? "servers.create"
          : "requests.write";
    if (!hasPermission(req.admin?.role, neededPerm)) {
      return res.status(403).json({
        error: { code: "FORBIDDEN", message: "Insufficient permissions." },
      });
    }

    const { records } = readRequestsSafe(requestsFile);
    const rec = records.find((r) => r.reference === reference);
    if (!rec) {
      return res.status(404).json({ error: { code: "NOT_FOUND", message: "Request not found." } });
    }

    const expectedVersion = body.expectedVersion;
    if (!Number.isInteger(expectedVersion) || expectedVersion < 0) {
      return res.status(400).json({
        error: { code: "VALIDATION", message: "expectedVersion must be a non-negative integer." },
      });
    }

    let note = typeof body.note === "string" ? body.note.trim() : "";
    if (note.length > 1000) {
      return res.status(400).json({
        error: { code: "VALIDATION", message: "Note must be 1000 characters or fewer." },
      });
    }
    if (!status && !note) {
      return res.status(400).json({
        error: { code: "VALIDATION", message: "Provide a status change or a note." },
      });
    }

    let shortfallAccepted = false;
    if (status === "paid") {
      const stateMap = readStateMapSync(stateFile);
      const current = getRequestState(stateMap, reference);
      if (current.status !== "awaiting_payment") {
        return res.status(400).json({
          error: {
            code: "TRANSITION_NOT_ALLOWED",
            message: `Cannot move request from ${current.status} to paid.`,
          },
        });
      }
      const allPayments = readPaymentsSync(paymentsFile);
      const netMinor = computeNetRecordedMinor(allPayments, reference, rec.currency);
      const quotedMinor = getQuotedMinor(rec);
      if (netMinor < quotedMinor) {
        const acceptShortfall = body.acceptShortfall === true;
        const shortfallReason = typeof body.shortfallReason === "string" ? body.shortfallReason.trim() : "";
        if (!acceptShortfall || shortfallReason.length < 10) {
          return res.status(400).json({
            error: {
              code: "PAYMENT_SHORTFALL",
              message: "Recorded payments are below the quoted amount.",
              netMinor,
              quotedMinor,
              shortfallMinor: quotedMinor - netMinor,
              currency: rec.currency || "NPR",
            },
          });
        }
        shortfallAccepted = true;
        note = note ? `${note} | Shortfall accepted: ${shortfallReason}` : `Shortfall accepted: ${shortfallReason}`;
        if (note.length > 1000) note = note.slice(0, 1000);
      }
    }

    let createdServer = null;
    if (status === "server_created") {
      const stateMap = readStateMapSync(stateFile);
      const current = getRequestState(stateMap, reference);
      if (current.status !== "paid" && current.status !== "server_created") {
        return res.status(400).json({
          error: {
            code: "TRANSITION_NOT_ALLOWED",
            message: `Cannot move request from ${current.status} to server_created.`,
          },
        });
      }
      if (!body.server || typeof body.server !== "object" || Array.isArray(body.server)) {
        return res.status(400).json({
          error: { code: "VALIDATION", message: "body.server object is required." },
        });
      }
      if (current.version !== expectedVersion) {
        return res.status(409).json({
          error: { code: "CONFLICT", message: "This request changed. Reload." },
        });
      }

      const actorId = req.admin?.id || "anonymous";
      const nowMs = nowFn();
      const custOut = await ensureCustomerForRequest(rec, { nowMs, customersFile });
      const srvOut = await createServerForRequest(rec, custOut.customer.id, body.server, {
        actorId,
        overrideCapacityReason: body.overrideCapacityReason,
        nowMs,
        serversFile,
        capacityFile,
        plansFile,
      });
      if (!srvOut.ok) {
        return res.status(srvOut.statusCode).json({
          error: {
            code: srvOut.code,
            message: srvOut.message,
            usedMB: srvOut.usedMB,
            sellableMB: srvOut.sellableMB,
            neededMB: srvOut.neededMB,
          },
        });
      }
      createdServer = srvOut.server;

      if (current.status === "server_created") {
        return res.json({
          ok: true,
          idempotent: true,
          server: createdServer,
          item: {
            ...stripSensitiveAndMerge(rec, current),
            history: current.history,
            stateNotes: current.notes,
            server: createdServer,
          },
        });
      }

      note = note ? `${note} | Server ${createdServer.id} created` : `Server ${createdServer.id} created`;
      if (note.length > 1000) note = note.slice(0, 1000);

      await logAudit(
        actorId,
        "server.create",
        {
          result: "success",
          ip: req.ip,
          userAgent: req.get("user-agent"),
          id: createdServer.id,
          customerId: custOut.customer.id,
          requestReference: reference,
          capacityOverridden: srvOut.capacityOverridden,
        },
        auditFile
      );
    }

    const outcome = await updateRequestState(
      reference,
      { status, note, expectedVersion, actorId: req.admin?.id || "anonymous" },
      stateFile
    );

    if (!outcome.ok) {
      return res.status(outcome.statusCode).json({
        error: { code: outcome.code, message: outcome.message },
      });
    }

    await logAudit(
      req.admin?.id || "anonymous",
      "request.update",
      {
        result: "success",
        ip: req.ip,
        userAgent: req.get("user-agent"),
        reference,
        changedFields: outcome.changedFields,
        ...(shortfallAccepted ? { shortfallAccepted: true } : {}),
      },
      auditFile
    );

    return res.json({
      ok: true,
      ...(createdServer ? { server: createdServer } : {}),
      item: {
        ...stripSensitiveAndMerge(rec, outcome.state),
        history: outcome.state.history,
        stateNotes: outcome.state.notes,
        ...(createdServer ? { server: createdServer } : {}),
      },
    });
  });

  return router;
}

module.exports = {
  createAdminRequestsRouter,
  getQuotedMinor,
};
