import { adminFetch } from "./adminFetch.js";
import { confirmModal } from "./confirm.js";
import { escapeMentions } from "./escape.js";
import { initAdminShell, updateMessagesNavBadge } from "./shell.js";
import { showToast } from "./toast.js";

const STATUS_TABS = [
  { key: "all", label: "All" },
  { key: "new", label: "Unread" },
  { key: "in_progress", label: "Read" },
  { key: "answered", label: "Replied" },
  { key: "closed", label: "Closed" },
  { key: "spam", label: "Spam" },
];

const DISPLAY_STATUS = {
  new: "Unread",
  in_progress: "Read",
  answered: "Replied",
  closed: "Closed",
  spam: "Spam",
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
let canWrite = false;

const summaryTextEl = document.getElementById("inquiriesSummaryText");
const refreshBtn = document.getElementById("refreshMessagesBtn");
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
const detailStatusSelect = document.getElementById("detailStatusSelect");
const updateStatusBtn = document.getElementById("updateStatusBtn");
const detailNoteInput = document.getElementById("detailNoteInput");
const detailHistoryList = document.getElementById("detailHistoryList");
const replyTemplateSelect = document.getElementById("replyTemplateSelect");
const replyPreviewText = document.getElementById("replyPreviewText");
const modalDeleteBtn = document.getElementById("modalDeleteBtn");

function formatShortDate(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-GB", { dateStyle: "short", timeStyle: "short" });
}

function renderStatusTabs(counts = {}) {
  statusTabsEl.textContent = "";
  STATUS_TABS.forEach(({ key, label }) => {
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

function renderMessagesTable(items) {
  tbodyEl.textContent = "";
  if (!items.length) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = 6;
    td.textContent = "No inquiries match this filter.";
    tr.appendChild(td);
    tbodyEl.appendChild(tr);
    return;
  }

  items.forEach((item) => {
    const tr = document.createElement("tr");

    // Sender (name + reference button)
    const senderTd = document.createElement("td");
    const nameStrong = document.createElement("strong");
    nameStrong.textContent = item.name || "—";
    senderTd.appendChild(nameStrong);
    const refDiv = document.createElement("div");
    const refBtn = document.createElement("button");
    refBtn.type = "button";
    refBtn.className = "btn-link mono";
    refBtn.textContent = item.reference;
    refBtn.addEventListener("click", () => openDetail(item.reference, refBtn));
    refDiv.appendChild(refBtn);
    senderTd.appendChild(refDiv);
    tr.appendChild(senderTd);

    // Contact
    const contactTd = document.createElement("td");
    contactTd.textContent = item.email || "—";
    tr.appendChild(contactTd);

    // Subject (category + abuse badge)
    const subjTd = document.createElement("td");
    if (item.abuseReport) {
      const badge = document.createElement("span");
      badge.className = "abuse-badge";
      badge.textContent = "Abuse report";
      subjTd.appendChild(badge);
    } else {
      subjTd.textContent = item.category || "—";
    }
    tr.appendChild(subjTd);

    // Date received
    const dateTd = document.createElement("td");
    dateTd.textContent = formatShortDate(item.createdAt);
    tr.appendChild(dateTd);

    // Status badge
    const statusTd = document.createElement("td");
    const pill = document.createElement("span");
    pill.className = `status-pill status-pill--${item.status}`;
    pill.textContent = DISPLAY_STATUS[item.status] || item.status;
    statusTd.appendChild(pill);
    tr.appendChild(statusTd);

    // Actions (View + Trash)
    const actTd = document.createElement("td");
    const row = document.createElement("div");
    row.className = "action-row";

    const viewBtn = document.createElement("button");
    viewBtn.type = "button";
    viewBtn.className = "btn btn-secondary btn-sm";
    viewBtn.textContent = "View";
    viewBtn.addEventListener("click", () => openDetail(item.reference, viewBtn));
    row.appendChild(viewBtn);

    if (canWrite) {
      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn btn-danger btn-sm";
      delBtn.textContent = "Delete";
      delBtn.addEventListener("click", () => deleteMessage(item.reference));
      row.appendChild(delBtn);
    }

    actTd.appendChild(row);
    tr.appendChild(actTd);
    tbodyEl.appendChild(tr);
  });
}

async function loadMessages() {
  const params = new URLSearchParams({
    status: activeStatus,
    category: activeCategory,
    q: searchQuery,
    page: String(currentPage),
    limit: String(PAGE_LIMIT),
  });
  const data = await adminFetch(`/api/admin/messages?${params.toString()}`, { method: "GET" });

  totalItems = data.total || 0;
  const counts = data.counts || {};
  const totalAll = counts.all || 0;
  const unreadCount = counts.new || 0;
  const showingCount = (data.items || []).length;
  if (summaryTextEl) {
    summaryTextEl.textContent = `${totalAll} total (${unreadCount} unread) · Showing ${showingCount}`;
  }

  renderStatusTabs(counts);
  renderMessagesTable(data.items || []);
  updateMessagesNavBadge(unreadCount);

  if (data.corruptCount > 0) {
    corruptNotice.textContent = `${data.corruptCount} malformed line(s) in contact.jsonl were skipped.`;
    corruptNotice.hidden = false;
  } else {
    corruptNotice.hidden = true;
  }

  const totalPages = Math.max(1, Math.ceil(totalItems / PAGE_LIMIT));
  pageInfoText.textContent = `Page ${currentPage} of ${totalPages} (${totalItems} total)`;
  prevPageBtn.disabled = currentPage <= 1;
  nextPageBtn.disabled = currentPage >= totalPages;
}

function addDetailField(label, value, { isEmail = false } = {}) {
  const dt = document.createElement("dt");
  dt.textContent = label;
  const dd = document.createElement("dd");
  if (isEmail && value) {
    const a = document.createElement("a");
    a.href = `mailto:${value}`;
    a.className = "btn-link";
    a.textContent = value;
    dd.appendChild(a);
  } else {
    dd.textContent = value || "—";
  }
  detailMetaGrid.appendChild(dt);
  detailMetaGrid.appendChild(dd);
}

function updateReplyPreview() {
  if (!currentDetail) return;
  const tpl = templates.find((t) => t.id === replyTemplateSelect.value) || templates[0];
  if (!tpl) {
    replyPreviewText.value = "";
    return;
  }
  const safeName = escapeMentions(currentDetail.name || "");
  const text = String(tpl.body || "")
    .replace(/\{\{name\}\}/g, safeName)
    .replace(/\{\{reference\}\}/g, currentDetail.reference || "")
    .replace(/\{\{plan\}\}/g, "")
    .replace(/\{\{price\}\}/g, "")
    .replace(/\{\{currency\}\}/g, "");
  replyPreviewText.value = text;
}

function renderDetail(item) {
  currentDetail = item;
  detailErrorBox.hidden = true;
  detailHeading.textContent = `Inquiry ${item.reference}`;
  detailStatusBadge.className = `status-pill status-pill--${item.status}`;
  detailStatusBadge.textContent = DISPLAY_STATUS[item.status] || item.status;

  detailMetaGrid.textContent = "";
  addDetailField("Sender", item.name);
  addDetailField("Contact", item.email, { isEmail: true });
  addDetailField("Subject", item.abuseReport ? "Abuse report" : item.category);
  addDetailField("Server name", item.serverName);
  addDetailField("Date received", formatShortDate(item.createdAt));

  detailMessageText.textContent = item.message || "";

  detailStatusSelect.textContent = "";
  const allowed = Array.isArray(item.allowedMoves) ? item.allowedMoves : [];
  const curOpt = document.createElement("option");
  curOpt.value = item.status;
  curOpt.textContent = DISPLAY_STATUS[item.status] || item.status;
  detailStatusSelect.appendChild(curOpt);
  allowed.forEach((nextStatus) => {
    const opt = document.createElement("option");
    opt.value = nextStatus;
    opt.textContent = DISPLAY_STATUS[nextStatus] || nextStatus;
    detailStatusSelect.appendChild(opt);
  });
  detailStatusSelect.value = item.status;
  if (updateStatusBtn) updateStatusBtn.disabled = !canWrite || allowed.length === 0;
  if (modalDeleteBtn) modalDeleteBtn.hidden = !canWrite;

  detailHistoryList.textContent = "";
  const history = Array.isArray(item.history) ? item.history : [];
  if (!history.length) {
    const p = document.createElement("p");
    p.className = "muted-text";
    p.textContent = "No status changes yet.";
    detailHistoryList.appendChild(p);
  } else {
    history.forEach((h) => {
      const div = document.createElement("div");
      div.className = "timeline-entry";
      const summary = `${formatShortDate(h.at)} · ${h.from} -> ${h.to} (by ${h.by})`;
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
  let item = res.item;

  // Auto-mark unread (new) as read (in_progress) when opened
  if (canWrite && item && item.status === "new" && Array.isArray(item.allowedMoves) && item.allowedMoves.includes("in_progress")) {
    try {
      const patched = await adminFetch(`/api/admin/messages/${encodeURIComponent(reference)}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "in_progress", expectedVersion: item.stateVersion }),
      });
      item = patched.item;
      loadMessages().catch(() => {});
    } catch {
      // Keep original item if auto-read fails
    }
  }

  renderDetail(item);
}

function closeDetail() {
  detailPanel.hidden = true;
  currentDetail = null;
  detailNoteInput.value = "";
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
    showToast("Inquiry updated.");
  } catch (err) {
    detailErrorBox.textContent = err.message || "Could not update inquiry.";
    detailErrorBox.hidden = false;
  }
}

async function deleteMessage(reference) {
  const ok = await confirmModal({
    title: "Delete inquiry",
    message: `Are you sure you want to permanently delete ${reference}?`,
    confirmLabel: "Delete",
    danger: true,
  });
  if (!ok) return;
  try {
    await adminFetch(`/api/admin/messages/${encodeURIComponent(reference)}`, {
      method: "DELETE",
      body: "{}",
    });
    if (currentDetail && currentDetail.reference === reference) {
      closeDetail();
    }
    showToast("Inquiry deleted.");
    await loadMessages();
  } catch (err) {
    showToast(err.message || "Failed to delete inquiry.", "error");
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
  refreshBtn?.addEventListener("click", () => loadMessages().catch(() => {}));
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
    currentPage += 1;
    loadMessages();
  });

  document.getElementById("closeDetailBtn")?.addEventListener("click", closeDetail);
  document.getElementById("modalFooterCloseBtn")?.addEventListener("click", closeDetail);
  detailPanel?.addEventListener("click", (e) => {
    if (e.target === detailPanel) closeDetail();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !detailPanel.hidden) {
      closeDetail();
    }
  });

  updateStatusBtn?.addEventListener("click", async () => {
    if (!currentDetail) return;
    const nextStatus = detailStatusSelect.value;
    if (!nextStatus || nextStatus === currentDetail.status) return;
    if (nextStatus === "closed" || nextStatus === "spam") {
      const ok = await confirmModal({
        title: `Mark as ${DISPLAY_STATUS[nextStatus] || nextStatus}`,
        message: `Are you sure you want to mark ${currentDetail.reference} as ${DISPLAY_STATUS[nextStatus] || nextStatus}?`,
        confirmLabel: "Confirm",
        danger: true,
      });
      if (!ok) return;
    }
    submitPatch({ status: nextStatus });
  });

  document.getElementById("saveNoteBtn")?.addEventListener("click", () => {
    const note = detailNoteInput.value.trim();
    if (!note) return;
    submitPatch({ note });
  });

  document.getElementById("copyMessageBtn")?.addEventListener("click", async () => {
    if (!currentDetail) return;
    try {
      await navigator.clipboard.writeText(currentDetail.message || "");
      showToast("Message copied to clipboard.");
    } catch {
      showToast("Copy failed.", "error");
    }
  });

  replyTemplateSelect.addEventListener("change", updateReplyPreview);
  document.getElementById("copyReplyBtn")?.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(replyPreviewText.value || "");
      showToast("Reply copied to clipboard.");
    } catch {
      showToast("Copy failed.", "error");
    }
  });

  modalDeleteBtn?.addEventListener("click", () => {
    if (currentDetail) deleteMessage(currentDetail.reference);
  });
}

async function init() {
  const user = await initAdminShell("Inquiries", { subtitle: "Contact messages & abuse reports" });
  if (user?.forbidden) return;
  canWrite = Array.isArray(user?.permissions) && user.permissions.includes("messages.write");

  const params = new URLSearchParams(window.location.search);
  const initialStatus = params.get("status");
  if (initialStatus && STATUS_TABS.some((s) => s.key === initialStatus)) {
    activeStatus = initialStatus;
  }

  bindEvents();
  await Promise.all([loadMessages(), loadTemplates().catch(() => {})]);
}

init().catch((err) => showToast(err.message || "Failed to load inquiries.", "error"));
