const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const express = require("express");
const {
  DEFAULT_REQUESTS_FILE,
  DEFAULT_STATE_FILE,
  ALL_STATUSES,
  readRequestsSafe,
  readStateMapSync,
  getRequestState,
  computeRequestFlags,
} = require("./requestState");
const {
  DEFAULT_MESSAGES_FILE,
  DEFAULT_MESSAGE_STATE_FILE,
  ALL_MESSAGE_STATUSES,
  readMessagesSafe,
  readMessageStateMapSync,
  getMessageState,
  computeMessageFlags,
} = require("./messageState");
const { DEFAULT_AUDIT_FILE } = require("./audit");
const { DEFAULT_STAFF_FILE, readStaffSync } = require("./staff");
const { readAllRequestsSync } = require("./requests");
const { DEFAULT_PAYMENTS_FILE, readPaymentsSync, summarizePaymentsByMonth } = require("./paymentStore");
const {
  DEFAULT_SERVERS_FILE,
  DEFAULT_CAPACITY_FILE,
  readServersSync,
  readCapacitySync,
  computeUsedRamMB,
  summarizeRenewals,
} = require("./serverStore");
const { currentMonthKathmandu } = require("./dates");
const { requirePermission, hasPermission } = require("./permissions");
const { applyAdminRouteSecurity } = require("./adminMiddleware");

const DEFAULT_DATA_DIR = path.join(__dirname, "..", "data");
const DEFAULT_PRIVATE_DIR = path.join(__dirname, "..", "data", "private");

function readJsonSafe(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return fallback;
  }
}

function summarizeCatalog(items) {
  const arr = Array.isArray(items) ? items : [];
  let enabled = 0;
  let stillPlaceholder = 0;
  for (const item of arr) {
    if (item && item.enabled === true) enabled += 1;
    if (item && item.placeholder === true) stillPlaceholder += 1;
  }
  return { total: arr.length, enabled, stillPlaceholder };
}

function checkPrivateWritable(privateDir) {
  try {
    fs.mkdirSync(privateDir, { recursive: true });
    const probe = path.join(privateDir, `.health-${crypto.randomBytes(6).toString("hex")}.tmp`);
    fs.writeFileSync(probe, "ok", "utf8");
    fs.unlinkSync(probe);
    return true;
  } catch {
    return false;
  }
}

function readRecentActivity(auditFile, staffFile, limit = 10) {
  const entries = readAllRequestsSync(auditFile);
  if (!entries.length) return [];
  const staff = readStaffSync(staffFile);
  const emailById = new Map();
  for (const s of staff) {
    if (s && s.id && s.email) emailById.set(s.id, s.email);
  }

  return entries
    .slice(-limit)
    .reverse()
    .map((e) => {
      const actorId = typeof e.actor === "string" ? e.actor : "anonymous";
      const actorEmail = emailById.get(actorId) || (actorId.includes("@") ? actorId : actorId);
      return {
        time: e.time || null,
        action: String(e.action || "unknown"),
        result: String(e.result || "info"),
        actor: actorEmail,
      };
    });
}

function createAdminDashboardRouter({
  isProd = false,
  requestsFile = DEFAULT_REQUESTS_FILE,
  reqStateFile = DEFAULT_STATE_FILE,
  messagesFile = DEFAULT_MESSAGES_FILE,
  msgStateFile = DEFAULT_MESSAGE_STATE_FILE,
  dataDir = DEFAULT_DATA_DIR,
  privateDir = DEFAULT_PRIVATE_DIR,
  auditFile = DEFAULT_AUDIT_FILE,
  staffFile = DEFAULT_STAFF_FILE,
  paymentsFile = DEFAULT_PAYMENTS_FILE,
  serversFile = DEFAULT_SERVERS_FILE,
  capacityFile = DEFAULT_CAPACITY_FILE,
  nowFn = () => Date.now(),
} = {}) {
  const router = express.Router();
  router.use(...applyAdminRouteSecurity({ isProd }));

  router.get("/", requirePermission("dashboard.read"), (req, res) => {
    const nowMs = nowFn();

    // Requests summary using the same functions as the tracker
    const reqData = readRequestsSafe(requestsFile);
    const reqStateMap = readStateMapSync(reqStateFile);
    const reqCounts = { all: reqData.records.length };
    for (const s of ALL_STATUSES) reqCounts[s] = 0;
    let reqOverdueReply = 0;
    let reqOverduePayment = 0;

    for (const rec of reqData.records) {
      const st = getRequestState(reqStateMap, rec.reference);
      if (reqCounts[st.status] !== undefined) reqCounts[st.status] += 1;
      const flags = computeRequestFlags(rec, st, nowMs);
      if (flags.overdueReply) reqOverdueReply += 1;
      if (flags.overduePayment) reqOverduePayment += 1;
    }

    // Messages summary using the same functions as the inbox
    const msgData = readMessagesSafe(messagesFile);
    const msgStateMap = readMessageStateMapSync(msgStateFile);
    const msgCounts = { all: msgData.records.length };
    for (const s of ALL_MESSAGE_STATUSES) msgCounts[s] = 0;
    let openAbuseReports = 0;
    let msgOverdueReply = 0;

    for (const rec of msgData.records) {
      const st = getMessageState(msgStateMap, rec.reference);
      if (msgCounts[st.status] !== undefined) msgCounts[st.status] += 1;
      const flags = computeMessageFlags(rec, st, nowMs);
      if (flags.openAbuseReport) openAbuseReports += 1;
      if (flags.overdueReply) msgOverdueReply += 1;
    }

    // Catalog summary
    const plans = readJsonSafe(path.join(dataDir, "plans.json"), []);
    const addons = readJsonSafe(path.join(dataDir, "addons.json"), []);

    // Settings health (booleans only)
    const settings = readJsonSafe(path.join(dataDir, "settings.json"), {});
    const settingsHealth = {
      companyLegalNameSet:
        typeof settings.companyLegalName === "string" &&
        settings.companyLegalName.trim().length > 0 &&
        !settings.companyLegalName.includes("[TODO]"),
      legalReviewed: settings.legalReviewed === true,
      indexing: settings.indexing === true,
      turnstileConfigured: typeof settings.turnstileSiteKey === "string" && settings.turnstileSiteKey.trim().length > 0,
      emailSet: typeof settings.email === "string" && settings.email.trim().length > 0,
      discordSet: typeof settings.discordUrl === "string" && settings.discordUrl.trim().length > 0,
    };

    const dataHealth = {
      requestsCorruptLines: reqData.corruptCount,
      messagesCorruptLines: msgData.corruptCount,
      privateFolderWritable: checkPrivateWritable(privateDir),
    };

    const recentActivity = readRecentActivity(auditFile, staffFile, 10);
    const canSeePayments = hasPermission(req.admin?.role, "payments.read");
    const month = currentMonthKathmandu(nowMs);
    const paymentsCard = canSeePayments
      ? {
          available: true,
          month,
          summary: summarizePaymentsByMonth(readPaymentsSync(paymentsFile), month),
        }
      : { available: false, label: "Not available for your role" };

    const servers = readServersSync(serversFile);
    const cap = readCapacitySync(capacityFile);
    const usedMB = computeUsedRamMB(servers);
    const renewalSummary = summarizeRenewals(servers, nowMs);

    return res.json({
      generatedAt: new Date(nowMs).toISOString(),
      requests: {
        counts: reqCounts,
        overdueReply: reqOverdueReply,
        overduePayment: reqOverduePayment,
      },
      messages: {
        counts: msgCounts,
        openAbuseReports,
        overdueReply: msgOverdueReply,
      },
      catalog: {
        plans: summarizeCatalog(plans),
        addons: summarizeCatalog(addons),
      },
      settingsHealth,
      dataHealth,
      recentActivity,
      payments: paymentsCard,
      renewals: {
        available: true,
        dueSoon: renewalSummary.dueSoon,
        overdue: renewalSummary.overdue,
        suspendDue: renewalSummary.suspendDue,
        deleteDue: renewalSummary.deleteDue,
      },
      capacity: {
        available: true,
        usedMB,
        sellableMB: cap.sellableMB,
        percent: cap.sellableMB > 0 ? Math.round((usedMB / cap.sellableMB) * 100) : 0,
      },
    });
  });

  return router;
}

module.exports = {
  createAdminDashboardRouter,
};
