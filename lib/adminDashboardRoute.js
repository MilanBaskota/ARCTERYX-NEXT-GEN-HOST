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
const { DEFAULT_CUSTOMERS_FILE, readCustomersSync } = require("./customerStore");
const { currentMonthKathmandu } = require("./dates");
const { isPopupActiveNow } = require("./publicData");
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

function adminHasPerm(req, perm) {
  if (req.admin && Array.isArray(req.admin.permissions)) {
    return req.admin.permissions.includes(perm);
  }
  return Boolean(req.admin?.role && hasPermission(req.admin.role, perm));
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
  customersFile = DEFAULT_CUSTOMERS_FILE,
  serversFile = DEFAULT_SERVERS_FILE,
  capacityFile = DEFAULT_CAPACITY_FILE,
  nowFn = () => Date.now(),
} = {}) {
  const router = express.Router();
  router.use(...applyAdminRouteSecurity({ isProd }));

  router.get("/", requirePermission("dashboard.read"), (req, res) => {
    const nowMs = nowFn();
    const out = {
      generatedAt: new Date(nowMs).toISOString(),
    };

    const reqData = adminHasPerm(req, "requests.read") ? readRequestsSafe(requestsFile) : null;
    if (reqData) {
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
      out.requests = {
        counts: reqCounts,
        overdueReply: reqOverdueReply,
        overduePayment: reqOverduePayment,
      };
    }

    const msgData = adminHasPerm(req, "messages.read") ? readMessagesSafe(messagesFile) : null;
    if (msgData) {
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
      out.messages = {
        counts: msgCounts,
        openAbuseReports,
        overdueReply: msgOverdueReply,
      };
    }

    if (adminHasPerm(req, "catalog.read")) {
      const plans = readJsonSafe(path.join(dataDir, "plans.json"), []);
      const addons = readJsonSafe(path.join(dataDir, "addons.json"), []);
      out.catalog = {
        plans: summarizeCatalog(plans),
        addons: summarizeCatalog(addons),
      };
    }

    if (adminHasPerm(req, "settings.write")) {
      const settings = readJsonSafe(path.join(dataDir, "settings.json"), {});
      out.settingsHealth = {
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
    }

    out.dataHealth = {
      ...(reqData ? { requestsCorruptLines: reqData.corruptCount } : {}),
      ...(msgData ? { messagesCorruptLines: msgData.corruptCount } : {}),
      privateFolderWritable: checkPrivateWritable(privateDir),
    };

    if (adminHasPerm(req, "audit.read")) {
      out.recentActivity = readRecentActivity(auditFile, staffFile, 10);
    }

    if (adminHasPerm(req, "payments.read")) {
      const month = currentMonthKathmandu(nowMs);
      out.payments = {
        available: true,
        month,
        summary: summarizePaymentsByMonth(readPaymentsSync(paymentsFile), month),
      };
    } else {
      out.payments = { available: false };
    }

    if (adminHasPerm(req, "customers.read")) {
      const customers = readCustomersSync(customersFile);
      out.customers = { total: customers.length };
    }

    const needServers = adminHasPerm(req, "servers.read") || adminHasPerm(req, "renewals.read") || adminHasPerm(req, "capacity.read");
    const servers = needServers ? readServersSync(serversFile) : [];

    if (adminHasPerm(req, "servers.read")) {
      out.servers = {
        total: servers.length,
        active: servers.filter((s) => s && s.status === "active").length,
      };
    }

    if (adminHasPerm(req, "renewals.read")) {
      const renewalSummary = summarizeRenewals(servers, nowMs);
      out.renewals = {
        available: true,
        dueSoon: renewalSummary.dueSoon,
        overdue: renewalSummary.overdue,
        suspendDue: renewalSummary.suspendDue,
        deleteDue: renewalSummary.deleteDue,
      };
    }

    if (adminHasPerm(req, "capacity.read")) {
      const cap = readCapacitySync(capacityFile);
      const usedMB = computeUsedRamMB(servers);
      out.capacity = {
        available: true,
        usedMB,
        sellableMB: cap.sellableMB,
        percent: cap.sellableMB > 0 ? Math.round((usedMB / cap.sellableMB) * 100) : 0,
      };
    }

    if (adminHasPerm(req, "popups.read")) {
      const popups = readJsonSafe(path.join(dataDir, "popups.json"), []);
      const activeCount = Array.isArray(popups)
        ? popups.filter((p) => isPopupActiveNow(p, nowMs, "Asia/Kathmandu")).length
        : 0;
      out.popups = { available: true, total: Array.isArray(popups) ? popups.length : 0, active: activeCount };
    }

    return res.json(out);
  });

  return router;
}

module.exports = {
  createAdminDashboardRouter,
};
