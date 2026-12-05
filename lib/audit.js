const path = require("path");
const { hashIp, saveRequest } = require("./requests");

const DEFAULT_AUDIT_FILE = path.join(__dirname, "..", "data", "private", "audit.jsonl");

function shortUserAgent(ua) {
  if (!ua || typeof ua !== "string") return "";
  return ua.replace(/[\r\n\t]+/g, " ").trim().slice(0, 120);
}

/**
 * Append an immutable audit event to data/private/audit.jsonl using a write lock + fsync.
 */
async function logAudit(actor, action, details = {}, auditFile = DEFAULT_AUDIT_FILE) {
  const { result = "info", ip = "", userAgent = "", ...rest } = details || {};
  const entry = {
    time: new Date().toISOString(),
    actor: actor || "anonymous",
    action: String(action || "unknown"),
    result: String(result),
    ipHash: hashIp(ip),
    userAgent: shortUserAgent(userAgent),
  };
  if (Object.keys(rest).length > 0) {
    entry.meta = rest;
  }
  await saveRequest(entry, auditFile);
  return entry;
}

module.exports = {
  DEFAULT_AUDIT_FILE,
  shortUserAgent,
  logAudit,
};
