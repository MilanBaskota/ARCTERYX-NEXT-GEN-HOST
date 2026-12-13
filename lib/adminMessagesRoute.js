const fs = require("fs");
const path = require("path");
const express = require("express");
const { withFileLock, readStateMapSync: readRawStateMap } = require("./stateStore");
const { writeStaffAtomic } = require("./staff");
const {
  DEFAULT_MESSAGES_FILE,
  DEFAULT_MESSAGE_STATE_FILE,
  ALL_MESSAGE_STATUSES,
  ALLOWED_MESSAGE_TRANSITIONS,
  readMessagesSafe,
  readMessageStateMapSync,
  getMessageState,
  updateMessageState,
  computeMessageFlags,
} = require("./messageState");
const { requirePermission } = require("./permissions");
const { DEFAULT_AUDIT_FILE, logAudit } = require("./audit");
const { applyAdminRouteSecurity } = require("./adminMiddleware");

function stripSensitiveAndMerge(record, state, nowMs = Date.now()) {
  const { ipHash: _omitted, ...safeRecord } = record;
  const flags = computeMessageFlags(record, state, nowMs);

  return {
    ...safeRecord,
    status: state.status,
    updatedAt: state.updatedAt || record.createdAt,
    stateVersion: state.version,
    overdueReply: flags.overdueReply,
    abuseReport: flags.abuseReport,
    openAbuseReport: flags.openAbuseReport,
    allowedMoves: Array.from(ALLOWED_MESSAGE_TRANSITIONS[state.status] || []),
  };
}

function createAdminMessagesRouter({
  isProd = false,
  messagesFile = DEFAULT_MESSAGES_FILE,
  stateFile = DEFAULT_MESSAGE_STATE_FILE,
  auditFile = DEFAULT_AUDIT_FILE,
  nowFn = () => Date.now(),
} = {}) {
  const router = express.Router();
  router.use(...applyAdminRouteSecurity({ isProd }));

  router.get("/", requirePermission("messages.read"), (req, res) => {
    const { records, corruptCount } = readMessagesSafe(messagesFile);
    const stateMap = readMessageStateMapSync(stateFile);
    const nowMs = nowFn();

    const counts = { all: records.length };
    for (const s of ALL_MESSAGE_STATUSES) counts[s] = 0;
    let openAbuseReports = 0;

    // Reverse chronological within abuse vs non-abuse groups
    const abuseItems = [];
    const regularItems = [];
    for (let i = records.length - 1; i >= 0; i -= 1) {
      const rec = records[i];
      const st = getMessageState(stateMap, rec.reference);
      if (counts[st.status] !== undefined) counts[st.status] += 1;
      const item = stripSensitiveAndMerge(rec, st, nowMs);
      if (item.openAbuseReport) openAbuseReports += 1;
      if (item.abuseReport) {
        abuseItems.push(item);
      } else {
        regularItems.push(item);
      }
    }

    const merged = [...abuseItems, ...regularItems];

    const statusFilter = typeof req.query.status === "string" ? req.query.status.trim() : "";
    const categoryFilter = typeof req.query.category === "string" ? req.query.category.trim() : "";
    const q = typeof req.query.q === "string" ? req.query.q.trim().toLowerCase() : "";

    let filtered = merged;
    if (statusFilter && statusFilter !== "all") {
      filtered = filtered.filter((item) => item.status === statusFilter);
    }
    if (categoryFilter && categoryFilter !== "all") {
      filtered = filtered.filter((item) => String(item.category || "") === categoryFilter);
    }
    if (q) {
      filtered = filtered.filter(
        (item) =>
          String(item.reference || "").toLowerCase().includes(q) ||
          String(item.name || "").toLowerCase().includes(q) ||
          String(item.email || "").toLowerCase().includes(q)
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
      openAbuseReports,
      corruptCount,
    });
  });

  router.get("/:reference", requirePermission("messages.read"), async (req, res) => {
    const reference = String(req.params.reference || "").trim();
    const { records } = readMessagesSafe(messagesFile);
    const rec = records.find((r) => r.reference === reference);
    if (!rec) {
      return res.status(404).json({ error: { code: "NOT_FOUND", message: "Message not found." } });
    }

    const stateMap = readMessageStateMapSync(stateFile);
    const st = getMessageState(stateMap, reference);
    const item = {
      ...stripSensitiveAndMerge(rec, st, nowFn()),
      history: st.history,
      stateNotes: st.notes,
    };

    await logAudit(
      req.admin?.id || "anonymous",
      "message.view",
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

  router.patch("/:reference", requirePermission("messages.write"), async (req, res) => {
    const reference = String(req.params.reference || "").trim();
    const { records } = readMessagesSafe(messagesFile);
    const rec = records.find((r) => r.reference === reference);
    if (!rec) {
      return res.status(404).json({ error: { code: "NOT_FOUND", message: "Message not found." } });
    }

    const body = req.body && typeof req.body === "object" ? req.body : {};
    const expectedVersion = body.expectedVersion;
    if (!Number.isInteger(expectedVersion) || expectedVersion < 0) {
      return res.status(400).json({
        error: { code: "VALIDATION", message: "expectedVersion must be a non-negative integer." },
      });
    }

    const status = typeof body.status === "string" ? body.status.trim() : undefined;
    const note = typeof body.note === "string" ? body.note.trim() : "";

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

    const outcome = await updateMessageState(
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
      "message.update",
      {
        result: "success",
        ip: req.ip,
        userAgent: req.get("user-agent"),
        reference,
        changedFields: outcome.changedFields,
      },
      auditFile
    );

    return res.json({
      ok: true,
      item: {
        ...stripSensitiveAndMerge(rec, outcome.state, nowFn()),
        history: outcome.state.history,
        stateNotes: outcome.state.notes,
      },
    });
  });

  router.delete("/:reference", requirePermission("messages.write"), async (req, res) => {
    const reference = String(req.params.reference || "").trim();
    const outcome = await withFileLock(messagesFile, async () => {
      const { records } = readMessagesSafe(messagesFile);
      const exists = records.some((r) => r && r.reference === reference);
      if (!exists) {
        return { ok: false, statusCode: 404, code: "NOT_FOUND", message: "Message not found." };
      }
      const nextRecords = records.filter((r) => r && r.reference !== reference);
      await fs.promises.mkdir(path.dirname(messagesFile), { recursive: true });
      const content = nextRecords.map((r) => JSON.stringify(r)).join("\n") + (nextRecords.length ? "\n" : "");
      const tmp = `${messagesFile}.tmp.${process.pid}`;
      await fs.promises.writeFile(tmp, content, "utf8");
      await fs.promises.rename(tmp, messagesFile);

      const stateMap = readRawStateMap(stateFile);
      if (Object.prototype.hasOwnProperty.call(stateMap, reference)) {
        delete stateMap[reference];
        await writeStaffAtomic(stateMap, stateFile);
      }
      return { ok: true };
    });

    if (!outcome.ok) {
      return res.status(outcome.statusCode).json({ error: { code: outcome.code, message: outcome.message } });
    }

    await logAudit(
      req.admin?.id || "anonymous",
      "message.delete",
      { result: "success", ip: req.ip, userAgent: req.get("user-agent"), reference },
      auditFile
    );

    return res.json({ ok: true });
  });

  return router;
}

module.exports = {
  createAdminMessagesRouter,
};
