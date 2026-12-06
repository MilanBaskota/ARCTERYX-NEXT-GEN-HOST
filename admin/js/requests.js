import { adminFetch } from "./adminFetch.js";
import { escapeMentions } from "./escape.js";
import { initAdminShell, updateRequestsNavBadge } from "./shell.js";
import { showToast } from "./toast.js";

const STATUS_LABELS = [
  { key: "all", label: "All" },
  { key: "new", label: "New" },
  { key: "contacted", label: "Contacted" },
  { key: "awaiting_payment", label: "Awaiting payment" },
  { key: "paid", label: "Paid" },
  { key: "server_created", label: "Server created" },
  { key: "rejected", label: "Rejected" },
  { key: "expired", label: "Expired" },
];

let activeStatus = "all";
let searchQuery = "";
let currentPage = 1;
let totalItems = 0;
const PAGE_LIMIT = 25;

let currentDetail = null;
let lastTriggerEl = null;
let templates = [];
let pendingConfirmStatus = null;

const mainTabRequests = document.getElementById("mainTabRequests");
const mainTabTemplates = document.getElementById("mainTabTemplates");
const requestsView = document.getElementById("requestsView");
const templatesView = document.getElementById("templatesView");

const statusTabsEl = document.getElementById("statusTabs");
const searchInput = document.getElementById("requestSearchInput");
const tbodyEl = document.getElementById("requestsTableBody");
const corruptNotice = document.getElementById("corruptNotice");
const prevPageBtn = document.getElementById("prevPageBtn");
const nextPageBtn = document.getElementById("nextPageBtn");
const pageInfoText = document.getElementById("pageInfoText");

const detailPanel = document.getElementById("detailPanel");
const detailHeading = document.getElementById("detailHeading");
const detailStatusBadge = document.getElementById("detailStatusBadge");
const detailErrorBox = document.getElementById("detailErrorBox");
const detailMetaGrid = document.getElementById("detailMetaGrid");
const detailCustomerNotes = document.getElementById("detailCustomerNotes");
const statusActionsRow = document.getElementById("statusActionsRow");
const statusConfirmBox = document.getElementById("statusConfirmBox");
const statusConfirmText = document.getElementById("statusConfirmText");
const shortfallBox = document.getElementById("shortfallBox");
const shortfallText = document.getElementById("shortfallText");
const shortfallReasonInput = document.getElementById("shortfallReasonInput");
const createServerBox = document.getElementById("createServerBox");
const srvPanelIdInput = document.getElementById("srvPanelIdInput");
const srvAddressInput = document.getElementById("srvAddressInput");
const srvRenewsOnInput = document.getElementById("srvRenewsOnInput");
const capacityOverrideBox = document.getElementById("capacityOverrideBox");
const capacityOverrideText = document.getElementById("capacityOverrideText");
const capacityOverrideReasonInput = document.getElementById("capacityOverrideReasonInput");
const detailPaymentsSummaryText = document.getElementById("detailPaymentsSummaryText");
const detailPaymentsList = document.getElementById("detailPaymentsList");
const recordPaymentLink = document.getElementById("recordPaymentLink");
const detailNoteInput = document.getElementById("detailNoteInput");
const detailHistoryList = document.getElementById("detailHistoryList");
const replyTemplateSelect = document.getElementById("replyTemplateSelect");
const replyPreviewText = document.getElementById("replyPreviewText");

const templatesListEl = document.getElementById("templatesList");
const templatesErrorBox = document.getElementById("templatesErrorBox");
const saveTemplatesBtn = document.getElementById("saveTemplatesBtn");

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
      loadRequests();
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

function renderRequestsTable(items) {
  tbodyEl.textContent = "";
  if (!items.length) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = 8;
    td.textContent = "No requests match this filter.";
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
    tr.appendChild(makeCell(`${item.contactMethod}: ${item.contact}`));
    tr.appendChild(makeCell(item.planName || item.planId));
    tr.appendChild(makeCell(`${item.currency} ${item.quotedPrice}`));

    const statusTd = document.createElement("td");
    const pill = document.createElement("span");
    pill.className = `status-pill status-pill--${item.status}`;
    pill.textContent = item.status.replace(/_/g, " ");
    statusTd.appendChild(pill);
    tr.appendChild(statusTd);

    const flagsTd = document.createElement("td");
    const ageSpan = document.createElement("span");
    ageSpan.textContent = formatAge(item.createdAt);
    flagsTd.appendChild(ageSpan);

    if (item.overdueReply) {
      const badge = document.createElement("span");
      badge.className = "overdue-badge";
      badge.textContent = "⚠ Overdue reply";
      flagsTd.appendChild(document.createTextNode(" "));
      flagsTd.appendChild(badge);
    } else if (item.overduePayment) {
      const badge = document.createElement("span");
      badge.className = "overdue-badge";
      badge.textContent = "⚠ Overdue payment";
      flagsTd.appendChild(document.createTextNode(" "));
      flagsTd.appendChild(badge);
    }
    tr.appendChild(flagsTd);

    tbodyEl.appendChild(tr);
  });
}

function renderPagination() {
  const totalPages = Math.max(1, Math.ceil(totalItems / PAGE_LIMIT));
  pageInfoText.textContent = `Page ${currentPage} of ${totalPages} (${totalItems} total)`;
  prevPageBtn.disabled = currentPage <= 1;
  nextPageBtn.disabled = currentPage >= totalPages;
}

async function loadRequests() {
  const params = new URLSearchParams({
    status: activeStatus,
    page: String(currentPage),
    limit: String(PAGE_LIMIT),
  });
  if (searchQuery) params.set("q", searchQuery);

  const data = await adminFetch(`/api/admin/requests?${params.toString()}`, { method: "GET" });
  const items = Array.isArray(data.items) ? data.items : [];
  totalItems = typeof data.total === "number" ? data.total : items.length;

  if (data.corruptCount > 0) {
    corruptNotice.textContent = `${data.corruptCount} malformed line(s) in requests.jsonl were skipped.`;
    corruptNotice.hidden = false;
  } else {
    corruptNotice.hidden = true;
  }

  renderStatusTabs(data.counts || {});
  updateRequestsNavBadge(data.counts?.new || 0);
  renderRequestsTable(items);
  renderPagination();
}

function addDetailField(label, value) {
  const div = document.createElement("div");
  div.className = "detail-item";
  const dt = document.createElement("dt");
  dt.textContent = label;
  const dd = document.createElement("dd");
  dd.textContent = value == null || value === "" ? "—" : String(value);
  div.appendChild(dt);
  div.appendChild(dd);
  detailMetaGrid.appendChild(div);
}

function fillTemplateText(body, item) {
  const map = {
    name: escapeMentions(item.name || ""),
    reference: escapeMentions(item.reference || ""),
    plan: escapeMentions(item.planName || item.planId || ""),
    price: escapeMentions(String(item.quotedPrice ?? "")),
    currency: escapeMentions(item.currency || ""),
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
  shortfallBox.hidden = true;
  capacityOverrideBox.hidden = true;
  createServerBox.hidden = item.status !== "paid";
  pendingConfirmStatus = null;

  detailHeading.textContent = `Request ${item.reference}`;
  detailStatusBadge.className = `status-pill status-pill--${item.status}`;
  detailStatusBadge.textContent = item.status.replace(/_/g, " ");

  detailMetaGrid.textContent = "";
  addDetailField("Name", item.name);
  addDetailField("Contact method", item.contactMethod);
  addDetailField("Contact", item.contact);
  addDetailField("Country", item.country);
  addDetailField("Plan", item.planName || item.planId);
  addDetailField("Price", `${item.currency} ${item.quotedPrice}`);
  addDetailField("Software", `${item.software} (${item.version})`);
  addDetailField("Server name", item.serverName);
  addDetailField("Created", formatShortDate(item.createdAt));

  detailCustomerNotes.textContent = item.notes || "No customer notes.";

  statusActionsRow.textContent = "";
  const allowed = Array.isArray(item.allowedMoves) ? item.allowedMoves : [];
  allowed.forEach((nextStatus) => {
    if (nextStatus === "server_created") return; // Handled by createServerBox
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = nextStatus === "rejected" || nextStatus === "expired" ? "btn btn-danger btn-sm" : "btn btn-primary btn-sm";
    btn.textContent = `Mark ${nextStatus.replace(/_/g, " ")}`;
    btn.addEventListener("click", () => {
      if (nextStatus === "rejected" || nextStatus === "expired") {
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
  const ps = item.paymentsSummary;
  if (ps) {
    const qStr = `${ps.currency} ${(ps.quotedMinor / 100).toFixed(2)}`;
    const nStr = `${ps.currency} ${(ps.netMinor / 100).toFixed(2)}`;
    detailPaymentsSummaryText.textContent = `Quoted: ${qStr} · Net recorded: ${nStr}`;
    recordPaymentLink.href = `/admin/payments.html?requestReference=${encodeURIComponent(item.reference)}&currency=${encodeURIComponent(ps.currency)}`;
    detailPaymentsList.textContent = "";
    (ps.items || []).forEach((p) => {
      const div = document.createElement("div");
      div.className = "timeline-entry";
      div.textContent = `${p.id} · ${p.receivedOn} · ${p.kind} · ${p.currency} ${(p.amountMinor / 100).toFixed(2)} · ${p.method} · ${p.status}`;
      detailPaymentsList.appendChild(div);
    });
  }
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

  updateReplyPreview();
  detailPanel.hidden = false;
  detailPanel.focus();
}

async function openDetail(reference, triggerEl) {
  lastTriggerEl = triggerEl || document.activeElement;
  const res = await adminFetch(`/api/admin/requests/${encodeURIComponent(reference)}`, { method: "GET" });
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

async function submitPatch({ status, note, acceptShortfall, shortfallReason, server, overrideCapacityReason }) {
  if (!currentDetail) return;
  detailErrorBox.hidden = true;
  try {
    const res = await adminFetch(`/api/admin/requests/${encodeURIComponent(currentDetail.reference)}`, {
      method: "PATCH",
      body: JSON.stringify({
        status,
        note,
        acceptShortfall,
        shortfallReason,
        server,
        overrideCapacityReason,
        expectedVersion: currentDetail.stateVersion,
      }),
    });
    detailNoteInput.value = "";
    shortfallBox.hidden = true;
    shortfallReasonInput.value = "";
    capacityOverrideBox.hidden = true;
    capacityOverrideReasonInput.value = "";
    renderDetail(res.item);
    await loadRequests();
    showToast("Request updated.");
  } catch (err) {
    if (err.code === "OUT_OF_CAPACITY") {
      capacityOverrideText.textContent = err.message || "Out of capacity.";
      capacityOverrideBox.hidden = false;
      return;
    }
    if (err.code === "PAYMENT_SHORTFALL") {
      shortfallText.textContent = err.message || "Recorded payments are below the quoted amount.";
      shortfallBox.hidden = false;
      return;
    }
    if (err.status === 409) {
      detailErrorBox.textContent = "This request changed. Reload.";
      detailErrorBox.hidden = false;
      await openDetail(currentDetail.reference, lastTriggerEl);
      await loadRequests();
      return;
    }
    detailErrorBox.textContent = err.message || "Could not update request.";
    detailErrorBox.hidden = false;
  }
}

function renderTemplatesEditor() {
  replyTemplateSelect.textContent = "";
  templatesListEl.textContent = "";

  templates.forEach((tpl, idx) => {
    const opt = document.createElement("option");
    opt.value = tpl.id;
    opt.textContent = tpl.title;
    replyTemplateSelect.appendChild(opt);

    const card = document.createElement("div");
    card.className = "card template-card";

    const titleField = document.createElement("div");
    titleField.className = "form-field";
    const titleLabel = document.createElement("label");
    titleLabel.textContent = `Title (${tpl.id})`;
    const titleInput = document.createElement("input");
    titleInput.type = "text";
    titleInput.value = tpl.title;
    titleInput.setAttribute("data-tpl-title", String(idx));
    titleField.appendChild(titleLabel);
    titleField.appendChild(titleInput);

    const bodyField = document.createElement("div");
    bodyField.className = "form-field";
    const bodyLabel = document.createElement("label");
    bodyLabel.textContent = "Body";
    const bodyArea = document.createElement("textarea");
    bodyArea.rows = 3;
    bodyArea.maxLength = 2000;
    bodyArea.value = tpl.body;
    bodyArea.setAttribute("data-tpl-body", String(idx));
    bodyField.appendChild(bodyLabel);
    bodyField.appendChild(bodyArea);

    card.appendChild(titleField);
    card.appendChild(bodyField);
    templatesListEl.appendChild(card);
  });

  updateReplyPreview();
}

async function loadTemplates() {
  const res = await adminFetch("/api/admin/requests/templates", { method: "GET" });
  templates = Array.isArray(res.templates) ? res.templates : [];
  renderTemplatesEditor();
}

function bindEvents() {
  mainTabRequests.addEventListener("click", () => {
    requestsView.hidden = false;
    templatesView.hidden = true;
    mainTabRequests.classList.add("is-active");
    mainTabTemplates.classList.remove("is-active");
    mainTabRequests.setAttribute("aria-selected", "true");
    mainTabTemplates.setAttribute("aria-selected", "false");
  });

  mainTabTemplates.addEventListener("click", () => {
    requestsView.hidden = true;
    templatesView.hidden = false;
    mainTabTemplates.classList.add("is-active");
    mainTabRequests.classList.remove("is-active");
    mainTabTemplates.setAttribute("aria-selected", "true");
    mainTabRequests.setAttribute("aria-selected", "false");
  });

  let searchTimer = null;
  searchInput.addEventListener("input", () => {
    window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => {
      searchQuery = searchInput.value.trim();
      currentPage = 1;
      loadRequests();
    }, 200);
  });

  prevPageBtn.addEventListener("click", () => {
    if (currentPage > 1) {
      currentPage -= 1;
      loadRequests();
    }
  });
  nextPageBtn.addEventListener("click", () => {
    currentPage += 1;
    loadRequests();
  });

  document.getElementById("closeDetailBtn").addEventListener("click", closeDetail);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !detailPanel.hidden) {
      closeDetail();
    }
  });

  document.getElementById("statusConfirmYesBtn").addEventListener("click", () => {
    if (pendingConfirmStatus) {
      const target = pendingConfirmStatus;
      pendingConfirmStatus = null;
      statusConfirmBox.hidden = true;
      submitPatch({ status: target });
    }
  });
  document.getElementById("statusConfirmNoBtn").addEventListener("click", () => {
    pendingConfirmStatus = null;
    statusConfirmBox.hidden = true;
  });

  document.getElementById("shortfallConfirmBtn").addEventListener("click", () => {
    submitPatch({
      status: "paid",
      acceptShortfall: true,
      shortfallReason: shortfallReasonInput.value.trim(),
    });
  });
  document.getElementById("shortfallCancelBtn").addEventListener("click", () => {
    shortfallBox.hidden = true;
    shortfallReasonInput.value = "";
  });

  document.getElementById("createServerSubmitBtn").addEventListener("click", () => {
    submitPatch({
      status: "server_created",
      server: {
        panelServerId: srvPanelIdInput.value.trim(),
        address: srvAddressInput.value.trim(),
        renewsOn: srvRenewsOnInput.value || undefined,
      },
    });
  });
  document.getElementById("capacityOverrideConfirmBtn").addEventListener("click", () => {
    submitPatch({
      status: "server_created",
      server: {
        panelServerId: srvPanelIdInput.value.trim(),
        address: srvAddressInput.value.trim(),
        renewsOn: srvRenewsOnInput.value || undefined,
      },
      overrideCapacityReason: capacityOverrideReasonInput.value.trim(),
    });
  });
  document.getElementById("capacityOverrideCancelBtn").addEventListener("click", () => {
    capacityOverrideBox.hidden = true;
    capacityOverrideReasonInput.value = "";
  });

  document.getElementById("saveNoteBtn").addEventListener("click", () => {
    const note = detailNoteInput.value.trim();
    if (!note) return;
    submitPatch({ note });
  });

  replyTemplateSelect.addEventListener("change", updateReplyPreview);

  document.getElementById("copyReplyBtn").addEventListener("click", async () => {
    const text = replyPreviewText.value;
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      showToast("Reply copied to clipboard.");
    } catch {
      replyPreviewText.select();
      document.execCommand("copy");
      showToast("Reply copied.");
    }
  });

  saveTemplatesBtn.addEventListener("click", async () => {
    templatesErrorBox.hidden = true;
    const nextList = templates.map((t, idx) => ({
      id: t.id,
      title: document.querySelector(`[data-tpl-title="${idx}"]`)?.value.trim() || "",
      body: document.querySelector(`[data-tpl-body="${idx}"]`)?.value.trim() || "",
    }));

    saveTemplatesBtn.disabled = true;
    try {
      const res = await adminFetch("/api/admin/requests/templates", {
        method: "PUT",
        body: JSON.stringify({ templates: nextList }),
      });
      templates = Array.isArray(res.templates) ? res.templates : nextList;
      renderTemplatesEditor();
      showToast("Templates saved.");
    } catch (err) {
      templatesErrorBox.textContent = err.message || "Could not save templates.";
      templatesErrorBox.hidden = false;
    } finally {
      saveTemplatesBtn.disabled = false;
    }
  });
}

async function init() {
  try {
    const params = new URLSearchParams(window.location.search);
    const initialStatus = params.get("status");
    if (initialStatus && STATUS_LABELS.some((s) => s.key === initialStatus)) {
      activeStatus = initialStatus;
    }
    await initAdminShell("Requests");
    bindEvents();
    await Promise.all([loadRequests(), loadTemplates()]);
  } catch {
    // 401 redirects to login inside adminFetch
  }
}

init();
