import { adminFetch } from "./adminFetch.js";
import { escapeMentions } from "./escape.js";
import { initAdminShell, updateMessagesNavBadge } from "./shell.js";
import { showToast } from "./toast.js";

const STATUS_LABELS = [
  { key: "all", label: "All" },
  { key: "new", label: "New" },
  { key: "in_progress", label: "In progress" },
  { key: "answered", label: "Answered" },
  { key: "closed", label: "Closed" },
  { key: "spam", label: "Spam" },
];

const STATUS_ICONS = {
  new: "●",
  in_progress: "◐",
  answered: "✓",
  closed: "■",
  spam: "⊘",
};

let activeStatus = "all";
let activeCategory = "all";
let searchQuery = "";
let currentPage = 1;
let totalItems = 0;
const PAGE_LIMIT = 25;

let currentDetail = null;
let lastTriggerEl = null;
let templates = [];
let pendingConfirmStatus = null;

const statusTabsEl = document.getElementById("statusTabs");
const categoryFilter = document.getElementById("categoryFilter");
const searchInput = document.getElementById("messageSearchInput");
const tbodyEl = document.getElementById("messagesTableBody");
const corruptNotice = document.getElementById("corruptNotice");
const prevPageBtn = document.getElementById("prevPageBtn");
const nextPageBtn = document.getElementById("nextPageBtn");
const pageInfoText = document.getElementById("pageInfoText");

const detailPanel = document.getElementById("detailPanel");
const detailHeading = document.getElementById("detailHeading");
const detailStatusBadge = document.getElementById("detailStatusBadge");
const detailErrorBox = document.getElementById("detailErrorBox");
const detailMetaGrid = document.getElementById("detailMetaGrid");
const detailMessageText = document.getElementById("detailMessageText");
const statusActionsRow = document.getElementById("statusActionsRow");
const statusConfirmBox = document.getElementById("statusConfirmBox");
const statusConfirmText = document.getElementById("statusConfirmText");
const detailNoteInput = document.getElementById("detailNoteInput");
const detailHistoryList = document.getElementById("detailHistoryList");
const replyTemplateSelect = document.getElementById("replyTemplateSelect");
const replyPreviewText = document.getElementById("replyPreviewText");

function formatShortDate(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-GB", { dateStyle: "short", timeStyle: "short" });
}

function formatAge(iso) {
  const ms = Date.now() - Date.parse(iso);
  if (!Number.isFinite(ms) || ms < 0) return "just now";
  const mins = Math.floor(ms / 60000);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 48) return `${hrs}h`;
  return `${Math.floor(hrs / 24)}d`;
}

function renderStatusTabs(counts = {}) {
  statusTabsEl.textContent = "";
  STATUS_LABELS.forEach(({ key, label }) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `tab-btn${activeStatus === key ? " is-active" : ""}`;
    btn.setAttribute("role", "tab");
    btn.setAttribute("aria-selected", String(activeStatus === key));
    const count = typeof counts[key] === "number" ? counts[key] : 0;
    btn.textContent = `${label} (${count})`;
    btn.addEventListener("click", () => {
      activeStatus = key;
      currentPage = 1;
      loadMessages();
    });
    statusTabsEl.appendChild(btn);
  });
}

function makeCell(text, className = "") {
  const td = document.createElement("td");
  if (className) td.className = className;
  td.textContent = text == null ? "" : String(text);
  return td;
}

function renderMessagesTable(items) {
  tbodyEl.textContent = "";
  if (!items.length) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = 7;
    td.textContent = "No messages match this filter.";
    tr.appendChild(td);
    tbodyEl.appendChild(tr);
    return;
  }

  items.forEach((item) => {
    const tr = document.createElement("tr");

    const refTd = document.createElement("td");
    const refBtn = document.createElement("button");
    refBtn.type = "button";
    refBtn.className = "btn-link mono";
    refBtn.textContent = item.reference;
    refBtn.addEventListener("click", () => openDetail(item.reference, refBtn));
    refTd.appendChild(refBtn);
    tr.appendChild(refTd);

    tr.appendChild(makeCell(formatShortDate(item.createdAt)));
    tr.appendChild(makeCell(item.name));
    tr.appendChild(makeCell(item.email));

    const catTd = document.createElement("td");
    if (item.abuseReport) {
      const badge = document.createElement("span");
      badge.className = "abuse-badge";
      badge.textContent = "⚠ Abuse report";
      catTd.appendChild(badge);
    } else {
      catTd.textContent = item.category || "—";
    }
    tr.appendChild(catTd);

    const statusTd = document.createElement("td");
    const pill = document.createElement("span");
    pill.className = `status-pill status-pill--${item.status}`;
    const icon = STATUS_ICONS[item.status] || "•";
    pill.textContent = `${icon} ${item.status.replace(/_/g, " ")}`;
    statusTd.appendChild(pill);
    tr.appendChild(statusTd);

    const ageTd = document.createElement("td");
    const ageSpan = document.createElement("span");
    ageSpan.textContent = formatAge(item.createdAt);
    ageTd.appendChild(ageSpan);

    if (item.overdueReply) {
      const flag = document.createElement("span");
      flag.className = "overdue-badge";
      flag.textContent = "⚠ Reply overdue (>8h)";
      ageTd.appendChild(document.createTextNode(" "));
      ageTd.appendChild(flag);
    }
    tr.appendChild(ageTd);

    tbodyEl.appendChild(tr);
  });
}

async function loadMessages() {
  const params = new URLSearchParams({
    page: String(currentPage),
    limit: String(PAGE_LIMIT),
  });
  if (activeStatus !== "all") params.set("status", activeStatus);
  if (activeCategory !== "all") params.set("category", activeCategory);
  if (searchQuery) params.set("q", searchQuery);

  const data = await adminFetch(`/api/admin/messages?${params.toString()}`, { method: "GET" });
  renderStatusTabs(data.counts || {});
  renderMessagesTable(data.items || []);
  updateMessagesNavBadge(data?.counts?.new || 0);

  if (data.corruptCount > 0) {
    corruptNotice.textContent = `Warning: ${data.corruptCount} malformed line(s) in contact.jsonl were skipped.`;
    corruptNotice.hidden = false;
  } else {
    corruptNotice.hidden = true;
  }

  totalItems = data.total || 0;
  const totalPages = Math.max(1, Math.ceil(totalItems / PAGE_LIMIT));
  pageInfoText.textContent = `Page ${currentPage} of ${totalPages} (${totalItems} total)`;
  prevPageBtn.disabled = currentPage <= 1;
  nextPageBtn.disabled = currentPage >= totalPages;
}

function addDetailField(label, value, { copyButton = false } = {}) {
  const div = document.createElement("div");
  div.className = "detail-item";
  const dt = document.createElement("dt");
  dt.textContent = label;
  const dd = document.createElement("dd");
  const textVal = value == null || value === "" ? "—" : String(value);

  if (copyButton && value) {
    const row = document.createElement("span");
    row.className = "inline-copy-row";
    const span = document.createElement("span");
    span.textContent = textVal;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn btn-secondary btn-sm";
    btn.textContent = "Copy email";
    btn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(textVal);
        showToast("Email copied.");
      } catch {
        showToast("Copy failed.", "error");
      }
    });
    row.appendChild(span);
    row.appendChild(btn);
    dd.appendChild(row);
  } else {
    dd.textContent = textVal;
  }

  div.appendChild(dt);
  div.appendChild(dd);
  detailMetaGrid.appendChild(div);
}

function fillTemplateText(body, item) {
  const map = {
    name: escapeMentions(item.name || ""),
    reference: escapeMentions(item.reference || ""),
    category: escapeMentions(item.category || ""),
  };
  return String(body || "").replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_, key) =>
    Object.prototype.hasOwnProperty.call(map, key) ? map[key] : ""
  );
}

function updateReplyPreview() {
  if (!currentDetail) return;
  const tpl = templates.find((t) => t.id === replyTemplateSelect.value) || templates[0];
  replyPreviewText.value = tpl ? fillTemplateText(tpl.body, currentDetail) : "";
}

function renderDetail(item) {
  currentDetail = item;
  detailErrorBox.hidden = true;
  statusConfirmBox.hidden = true;
  pendingConfirmStatus = null;

  detailHeading.textContent = `Message ${item.reference}`;
  detailStatusBadge.className = `status-pill status-pill--${item.status}`;
  const icon = STATUS_ICONS[item.status] || "•";
  detailStatusBadge.textContent = `${icon} ${item.status.replace(/_/g, " ")}`;

  detailMetaGrid.textContent = "";
  addDetailField("Name", item.name);
  addDetailField("Email", item.email, { copyButton: true });
  addDetailField("Category", item.abuseReport ? "⚠ Abuse report" : item.category);
  addDetailField("Server name", item.serverName);
  addDetailField("Created", formatShortDate(item.createdAt));

  detailMessageText.textContent = item.message || "";

  statusActionsRow.textContent = "";
  const allowed = Array.isArray(item.allowedMoves) ? item.allowedMoves : [];
  allowed.forEach((nextStatus) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = nextStatus === "closed" || nextStatus === "spam" ? "btn btn-danger btn-sm" : "btn btn-primary btn-sm";
    btn.textContent = `Mark ${nextStatus.replace(/_/g, " ")}`;
    btn.addEventListener("click", () => {
      if (nextStatus === "closed" || nextStatus === "spam") {
        pendingConfirmStatus = nextStatus;
        statusConfirmText.textContent = `Are you sure you want to mark ${item.reference} as ${nextStatus}?`;
        statusConfirmBox.hidden = false;
      } else {
        submitPatch({ status: nextStatus });
      }
    });
    statusActionsRow.appendChild(btn);
  });

  detailHistoryList.textContent = "";
  const history = Array.isArray(item.history) ? item.history : [];
  if (!history.length) {
    const p = document.createElement("p");
    p.textContent = "No status changes yet.";
    detailHistoryList.appendChild(p);
  } else {
    history.forEach((h) => {
      const div = document.createElement("div");
      div.className = "timeline-entry";
      const summary = `${formatShortDate(h.at)} · ${h.from} → ${h.to} (by ${h.by})`;
      div.textContent = h.note ? `${summary} — ${h.note}` : summary;
      detailHistoryList.appendChild(div);
    });
  }

  const preferredTplId = item.abuseReport ? "abuse-report-received" : "contact-reply";
  if (templates.some((t) => t.id === preferredTplId)) {
    replyTemplateSelect.value = preferredTplId;
  }
  updateReplyPreview();
  detailPanel.hidden = false;
  detailPanel.focus();
}

async function openDetail(reference, triggerEl) {
  lastTriggerEl = triggerEl || document.activeElement;
  const res = await adminFetch(`/api/admin/messages/${encodeURIComponent(reference)}`, { method: "GET" });
  renderDetail(res.item);
}

function closeDetail() {
  detailPanel.hidden = true;
  currentDetail = null;
  detailNoteInput.value = "";
  statusConfirmBox.hidden = true;
  if (lastTriggerEl && typeof lastTriggerEl.focus === "function") {
    lastTriggerEl.focus();
  }
}

async function submitPatch({ status, note }) {
  if (!currentDetail) return;
  detailErrorBox.hidden = true;
  try {
    const res = await adminFetch(`/api/admin/messages/${encodeURIComponent(currentDetail.reference)}`, {
      method: "PATCH",
      body: JSON.stringify({
        status,
        note,
        expectedVersion: currentDetail.stateVersion,
      }),
    });
    renderDetail(res.item);
    detailNoteInput.value = "";
    await loadMessages();
    showToast("Message updated.");
  } catch (err) {
    detailErrorBox.textContent = err.message || "Could not update message.";
    detailErrorBox.hidden = false;
  }
}

async function loadTemplates() {
  const data = await adminFetch("/api/admin/requests/templates", { method: "GET" });
  templates = data.templates || [];
  replyTemplateSelect.textContent = "";
  templates.forEach((tpl) => {
    const opt = document.createElement("option");
    opt.value = tpl.id;
    opt.textContent = tpl.title;
    replyTemplateSelect.appendChild(opt);
  });
  updateReplyPreview();
}

function bindEvents() {
  categoryFilter.addEventListener("change", () => {
    activeCategory = categoryFilter.value;
    currentPage = 1;
    loadMessages();
  });

  let searchTimer = null;
  searchInput.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      searchQuery = searchInput.value.trim();
      currentPage = 1;
      loadMessages();
    }, 200);
  });

  prevPageBtn.addEventListener("click", () => {
    if (currentPage > 1) {
      currentPage -= 1;
      loadMessages();
    }
  });
  nextPageBtn.addEventListener("click", () => {
    const totalPages = Math.max(1, Math.ceil(totalItems / PAGE_LIMIT));
    if (currentPage < totalPages) {
      currentPage += 1;
      loadMessages();
    }
  });

  document.getElementById("closeDetailBtn").addEventListener("click", closeDetail);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !detailPanel.hidden) {
      closeDetail();
    }
  });

  document.getElementById("statusConfirmYesBtn").addEventListener("click", () => {
    if (pendingConfirmStatus) {
      const next = pendingConfirmStatus;
      pendingConfirmStatus = null;
      statusConfirmBox.hidden = true;
      submitPatch({ status: next });
    }
  });
  document.getElementById("statusConfirmNoBtn").addEventListener("click", () => {
    pendingConfirmStatus = null;
    statusConfirmBox.hidden = true;
  });

  document.getElementById("saveNoteBtn").addEventListener("click", () => {
    const note = detailNoteInput.value.trim();
    if (!note) {
      detailErrorBox.textContent = "Please enter a note first.";
      detailErrorBox.hidden = false;
      return;
    }
    submitPatch({ note });
  });

  replyTemplateSelect.addEventListener("change", updateReplyPreview);

  document.getElementById("copyReplyBtn").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(replyPreviewText.value || "");
      showToast("Reply copied to clipboard.");
    } catch {
      showToast("Copy failed.", "error");
    }
  });
}

async function init() {
  const params = new URLSearchParams(window.location.search);
  const initialStatus = params.get("status");
  if (initialStatus && STATUS_LABELS.some((s) => s.key === initialStatus)) {
    activeStatus = initialStatus;
  }
  await initAdminShell("Messages");
  bindEvents();
  await Promise.all([loadMessages(), loadTemplates()]);
}

init().catch((err) => {
  showToast(err.message || "Failed to load messages.", "error");
});
