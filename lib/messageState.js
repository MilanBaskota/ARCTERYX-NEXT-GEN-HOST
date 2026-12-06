const path = require("path");
const { createStateStore, readJsonlSafe, readStateMapSync } = require("./stateStore");

const DEFAULT_MESSAGES_FILE = path.join(__dirname, "..", "data", "private", "contact.jsonl");
const DEFAULT_MESSAGE_STATE_FILE = path.join(__dirname, "..", "data", "private", "contact-state.json");

const MESSAGE_REPLY_OVERDUE_MS = 8 * 60 * 60 * 1000;

const ALL_MESSAGE_STATUSES = [
  "new",
  "in_progress",
  "answered",
  "closed",
  "spam",
];

const ALLOWED_MESSAGE_TRANSITIONS = {
  new: new Set(["in_progress", "answered", "closed", "spam"]),
  in_progress: new Set(["answered", "closed", "spam"]),
  answered: new Set(["closed", "in_progress"]),
  closed: new Set(["in_progress"]),
  spam: new Set(["in_progress"]),
};

const messageStore = createStateStore({
  file: DEFAULT_MESSAGE_STATE_FILE,
  transitions: ALLOWED_MESSAGE_TRANSITIONS,
  initialStatus: "new",
  conflictMessage: "This message changed. Reload.",
  itemLabel: "message",
});

function readMessagesSafe(messagesFile = DEFAULT_MESSAGES_FILE) {
  return readJsonlSafe(messagesFile);
}

function getMessageState(stateMap, reference) {
  return messageStore.getState(stateMap, reference);
}

function validateMessageTransition(fromStatus, toStatus) {
  return messageStore.validateTransition(fromStatus, toStatus);
}

async function updateMessageState(reference, opts, stateFile = DEFAULT_MESSAGE_STATE_FILE) {
  return messageStore.updateState(reference, opts, stateFile);
}

function isAbuseReport(record) {
  return String(record?.category || "").trim() === "Report abuse";
}

function computeMessageFlags(record, state, nowMs = Date.now()) {
  const createdMs = Date.parse(record.createdAt);
  const overdueReply =
    state.status === "new" && Number.isFinite(createdMs) && nowMs - createdMs > MESSAGE_REPLY_OVERDUE_MS;
  const abuseReport = isAbuseReport(record);
  const openAbuseReport = abuseReport && (state.status === "new" || state.status === "in_progress");
  return { overdueReply, abuseReport, openAbuseReport };
}

module.exports = {
  DEFAULT_MESSAGES_FILE,
  DEFAULT_MESSAGE_STATE_FILE,
  MESSAGE_REPLY_OVERDUE_MS,
  ALL_MESSAGE_STATUSES,
  ALLOWED_MESSAGE_TRANSITIONS,
  readMessagesSafe,
  readMessageStateMapSync: readStateMapSync,
  getMessageState,
  validateMessageTransition,
  updateMessageState,
  isAbuseReport,
  computeMessageFlags,
};
