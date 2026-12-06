const path = require("path");
const { createStateStore, readJsonlSafe, readStateMapSync } = require("./stateStore");

const DEFAULT_REQUESTS_FILE = path.join(__dirname, "..", "data", "private", "requests.jsonl");
const DEFAULT_STATE_FILE = path.join(__dirname, "..", "data", "private", "request-state.json");

const REPLY_OVERDUE_MS = 8 * 60 * 60 * 1000;
const PAYMENT_OVERDUE_MS = 3 * 24 * 60 * 60 * 1000;

const ALL_STATUSES = [
  "new",
  "contacted",
  "awaiting_payment",
  "rejected",
  "expired",
  "paid",
  "server_created",
];

const BLOCKED_FUTURE_STATUSES = new Map();

const ALLOWED_TRANSITIONS = {
  new: new Set(["contacted", "rejected", "expired"]),
  contacted: new Set(["awaiting_payment", "rejected", "expired"]),
  awaiting_payment: new Set(["paid", "rejected", "expired"]),
  paid: new Set(["awaiting_payment", "server_created"]),
  server_created: new Set([]),
  rejected: new Set(["contacted"]),
  expired: new Set(["contacted"]),
};

const requestStore = createStateStore({
  file: DEFAULT_STATE_FILE,
  transitions: ALLOWED_TRANSITIONS,
  initialStatus: "new",
  blockedStatuses: BLOCKED_FUTURE_STATUSES,
  conflictMessage: "This request changed. Reload.",
  itemLabel: "request",
});

function readRequestsSafe(requestsFile = DEFAULT_REQUESTS_FILE) {
  return readJsonlSafe(requestsFile);
}

function getRequestState(stateMap, reference) {
  return requestStore.getState(stateMap, reference);
}

function validateTransition(fromStatus, toStatus) {
  return requestStore.validateTransition(fromStatus, toStatus);
}

async function updateRequestState(reference, opts, stateFile = DEFAULT_STATE_FILE) {
  return requestStore.updateState(reference, opts, stateFile);
}

function computeRequestFlags(record, state, nowMs = Date.now()) {
  const createdMs = Date.parse(record.createdAt);
  const updatedMs = Date.parse(state.updatedAt || record.createdAt);
  const overdueReply = state.status === "new" && Number.isFinite(createdMs) && nowMs - createdMs > REPLY_OVERDUE_MS;
  const overduePayment =
    state.status === "awaiting_payment" && Number.isFinite(updatedMs) && nowMs - updatedMs > PAYMENT_OVERDUE_MS;
  return { overdueReply, overduePayment };
}

module.exports = {
  DEFAULT_REQUESTS_FILE,
  DEFAULT_STATE_FILE,
  REPLY_OVERDUE_MS,
  PAYMENT_OVERDUE_MS,
  ALL_STATUSES,
  ALLOWED_TRANSITIONS,
  readRequestsSafe,
  readStateMapSync,
  getRequestState,
  validateTransition,
  updateRequestState,
  computeRequestFlags,
};
