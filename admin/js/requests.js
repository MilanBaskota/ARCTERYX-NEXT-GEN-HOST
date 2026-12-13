import { adminFetch } from "./adminFetch.js";
import { confirmModal } from "./confirm.js";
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
let canWrite = false;

const summaryTextEl = document.getElementById("requestsSummaryText");
const refreshBtn = document.getElementById("refreshRequestsBtn");
const openCleanupBtn = document.getElementById("openCleanupBtn");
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
const detailStatusSelect = document.getElementById("detailStatusSelect");
const updateStatusBtn = document.getElementById("updateStatusBtn");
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
const modalDeleteBtn = document.getElementById("modalDeleteBtn");

const templatesListEl = document.getElementById("templatesList");
const templatesErrorBox = document.getElementById("templatesErrorBox");
const saveTemplatesBtn = document.getElementById("saveTemplatesBtn");

// Cleanup modal
const cleanupBackdrop = document.getElementById("cleanupBackdrop");
const cleanupErrorBox = document.getElementById("cleanupErrorBox");
const cleanupWindowSelect = document.getElementById("cleanupWindowSelect");
const cleanupCountText = document.getElementById("cleanupCountText");
const cleanupConfirmBtn = document.getElementById("cleanupConfirmBtn");

function formatShortDate(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-GB", { dateStyle: "short", timeStyle: "short" });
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

function renderRequestsTable(items) {
  tbodyEl.textContent = "";
  if (!items.length) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = 7;
    td.textContent = "No requests match this filter.";
    tr.appendChild(td);
    tbodyEl.appendChild(tr);
    return;
  }

  items.forEach((item) => {
    const tr = document.createElement("tr");

    // Customer (name + reference button)
    const custTd = document.createElement("td");
    const nameStrong = document.createElement("strong");
    nameStrong.textContent = item.name || "—";
    custTd.appendChild(nameStrong);
    const refDiv = document.createElement("div");
    const refBtn = document.createElement("button");
    refBtn.type = "button";
    refBtn.className = "btn-link mono";
    refBtn.textContent = item.reference;
    refBtn.addEventListener("click", () => openDetail(item.reference, refBtn));
    refDiv.appendChild(refBtn);
    custTd.appendChild(refDiv);
    tr.appendChild(custTd);

    // Plan
    const planTd = document.createElement("td");
    const planName = item.planName || item.planId || "—";
    const priceStr = typeof item.quotedPrice === "number" ? ` · ${item.currency} ${item.quotedPrice}` : "";
    planTd.textContent = `${planName}${priceStr}`;
    tr.appendChild(planTd);

    // Contact & details
    const contactTd = document.createElement("td");
    contactTd.textContent = `${item.contactMethod ? `${item.contactMethod}: ` : ""}${item.contact || "—"}`;
    tr.appendChild(contactTd);

    // Payment proof
    const proofTd = document.createElement("td");
    if (item.paymentProofUrl) {
      const a = document.createElement("a");
      a.href = item.paymentProofUrl;
      a.className = "btn-link";
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.textContent = "Download proof";
      proofTd.appendChild(a);
    } else {
      proofTd.className = "muted-text";
      proofTd.textContent = "No file";
    }
    tr.appendChild(proofTd);

    // Status
    const statusTd = document.createElement("td");
    const pill = document.createElement("span");
    pill.className = `status-pill status-pill--${item.status}`;
    pill.textContent = String(item.status || "").replace(/_/g, " ");
    statusTd.appendChild(pill);
    tr.appendChild(statusTd);

    // Date
    const dateTd = document.createElement("td");
    dateTd.textContent = formatShortDate(item.createdAt);
    tr.appendChild(dateTd);

    // Actions (View + Delete)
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
      delBtn.addEventListener("click", () => deleteRequest(item.reference));
      row.appendChild(delBtn);
    }

    actTd.appendChild(row);
    tr.appendChild(actTd);
    tbodyEl.appendChild(tr);
  });
}

async function loadRequests() {
  const params = new URLSearchParams({
    status: activeStatus,
    q: searchQuery,
    page: String(currentPage),
    limit: String(PAGE_LIMIT),
  });
  const data = await adminFetch(`/api/admin/requests?${params.toString()}`, { method: "GET" });

  totalItems = data.total || 0;
  const counts = data.counts || {};
  const pendingCount = (counts.new || 0) + (counts.contacted || 0) + (counts.awaiting_payment || 0);
  if (summaryTextEl) {
    summaryTextEl.textContent = `${counts.all || 0} total · ${pendingCount} pending`;
  }

  renderStatusTabs(counts);
  renderRequestsTable(data.items || []);
  updateRequestsNavBadge(counts.new || 0);

  if (data.corruptCount > 0) {
    corruptNotice.textContent = `${data.corruptCount} malformed line(s) in requests.jsonl were skipped.`;
    corruptNotice.hidden = false;
  } else {
    corruptNotice.hidden = true;
  }

  const totalPages = Math.max(1, Math.ceil(totalItems / PAGE_LIMIT));
  pageInfoText.textContent = `Page ${currentPage} of ${totalPages} (${totalItems} total)`;
  prevPageBtn.disabled = currentPage <= 1;
  nextPageBtn.disabled = currentPage >= totalPages;
}

function addDetailField(label, value, { downloadUrl = "" } = {}) {
  const dt = document.createElement("dt");
  dt.textContent = label;
  const dd = document.createElement("dd");
  if (downloadUrl) {
    const a = document.createElement("a");
    a.href = downloadUrl;
    a.className = "btn btn-secondary btn-sm";
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.textContent = "Download proof";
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
    .replace(/\{\{plan\}\}/g, currentDetail.planName || currentDetail.planId || "")
    .replace(/\{\{price\}\}/g, currentDetail.quotedPrice != null ? String(currentDetail.quotedPrice) : "")
    .replace(/\{\{currency\}\}/g, currentDetail.currency || "");
  replyPreviewText.value = text;
}

function renderDetail(item) {
  currentDetail = item;
  detailErrorBox.hidden = true;
  shortfallBox.hidden = true;
  capacityOverrideBox.hidden = true;
  detailHeading.textContent = `Request details — ${item.reference}`;
  detailStatusBadge.className = `status-pill status-pill--${item.status}`;
  detailStatusBadge.textContent = String(item.status || "").replace(/_/g, " ");

  const addonsText = Array.isArray(item.addons) && item.addons.length
    ? item.addons.join(", ")
    : item.addonIds && Array.isArray(item.addonIds) && item.addonIds.length
      ? item.addonIds.join(", ")
      : "None";

  detailMetaGrid.textContent = "";
  addDetailField("Customer name", item.name);
  addDetailField("Plan", `${item.planName || item.planId} (${item.currency || ""} ${item.quotedPrice ?? "—"})`);
  addDetailField("Contact method", item.contactMethod);
  addDetailField("Contact", item.contact);
  addDetailField("Add-ons", addonsText);
  addDetailField("Notes", item.notes || "None");
  addDetailField("Applied on", formatShortDate(item.createdAt));
  addDetailField("Payment proof", item.paymentProofUrl ? "" : "No file", { downloadUrl: item.paymentProofUrl || "" });

  detailStatusSelect.textContent = "";
  const allowed = Array.isArray(item.allowedMoves) ? item.allowedMoves : [];
  const curOpt = document.createElement("option");
  curOpt.value = item.status;
  curOpt.textContent = String(item.status || "").replace(/_/g, " ");
  detailStatusSelect.appendChild(curOpt);
  allowed.forEach((nextStatus) => {
    const opt = document.createElement("option");
    opt.value = nextStatus;
    opt.textContent = nextStatus.replace(/_/g, " ");
    detailStatusSelect.appendChild(opt);
  });
  detailStatusSelect.value = item.status;
  if (updateStatusBtn) updateStatusBtn.disabled = !canWrite || allowed.length === 0;
  if (modalDeleteBtn) modalDeleteBtn.hidden = !canWrite;

  createServerBox.hidden = !(item.status === "paid" && !item.server);
  if (recordPaymentLink) {
    recordPaymentLink.href = `/admin/payments.html?ref=${encodeURIComponent(item.reference)}`;
  }

  detailPaymentsSummaryText.textContent = item.paymentSummary
    ? `Net recorded: ${item.currency || ""} ${(item.paymentSummary.netMinor || 0) / 100}`
    : "No payments recorded yet.";

  detailPaymentsList.textContent = "";
  (item.payments || []).forEach((p) => {
    const div = document.createElement("div");
    div.className = "timeline-entry";
    div.textContent = `${p.receivedDate || ""} · ${p.kind} · ${p.currency} ${p.amountFormatted || ""} · ${p.method} (${p.status})`;
    detailPaymentsList.appendChild(div);
  });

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

async function deleteRequest(reference) {
  const ok = await confirmModal({
    title: "Delete request",
    message: `Delete ${reference}? Requests linked to a customer, server, or payment cannot be deleted.`,
    confirmLabel: "Delete",
    danger: true,
  });
  if (!ok) return;
  try {
    await adminFetch(`/api/admin/requests/${encodeURIComponent(reference)}`, {
      method: "DELETE",
      body: "{}",
    });
    if (currentDetail && currentDetail.reference === reference) {
      closeDetail();
    }
    showToast("Request deleted.");
    await loadRequests();
  } catch (err) {
    showToast(err.message || "Could not delete request.", "error");
  }
}

async function previewCleanup() {
  cleanupErrorBox.hidden = true;
  cleanupConfirmBtn.disabled = true;
  cleanupCountText.textContent = "Checking matching requests...";
  const raw = cleanupWindowSelect.value;
  const olderThanDays = raw === "all" ? "all" : Number(raw);
  try {
    const res = await adminFetch("/api/admin/requests/cleanup", {
      method: "POST",
      body: JSON.stringify({ olderThanDays, dryRun: true }),
    });
    const count = res.count || 0;
    cleanupCountText.textContent = count === 0
      ? "No unlinked rejected/expired requests match this filter."
      : `${count} unlinked rejected/expired request(s) will be permanently deleted.`;
    cleanupConfirmBtn.disabled = count === 0;
  } catch (err) {
    cleanupErrorBox.textContent = err.message || "Failed to preview cleanup.";
    cleanupErrorBox.hidden = false;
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
  templates = res.templates || [];
  renderTemplatesEditor();
}

function bindEvents() {
  refreshBtn?.addEventListener("click", () => loadRequests().catch(() => {}));

  mainTabRequests?.addEventListener("click", () => {
    mainTabRequests.classList.add("is-active");
    mainTabTemplates.classList.remove("is-active");
    requestsView.hidden = false;
    templatesView.hidden = true;
  });
  mainTabTemplates?.addEventListener("click", () => {
    mainTabTemplates.classList.add("is-active");
    mainTabRequests.classList.remove("is-active");
    templatesView.hidden = false;
    requestsView.hidden = true;
  });

  let searchTimer = null;
  searchInput.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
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

  document.getElementById("closeDetailBtn")?.addEventListener("click", closeDetail);
  document.getElementById("modalFooterCloseBtn")?.addEventListener("click", closeDetail);
  detailPanel?.addEventListener("click", (e) => {
    if (e.target === detailPanel) closeDetail();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (!detailPanel.hidden) closeDetail();
      if (cleanupBackdrop && !cleanupBackdrop.hidden) cleanupBackdrop.hidden = true;
    }
  });

  updateStatusBtn?.addEventListener("click", async () => {
    if (!currentDetail) return;
    const nextStatus = detailStatusSelect.value;
    if (!nextStatus || nextStatus === currentDetail.status) return;
    if (nextStatus === "rejected" || nextStatus === "expired") {
      const ok = await confirmModal({
        title: `Mark as ${nextStatus}`,
        message: `Are you sure you want to mark ${currentDetail.reference} as ${nextStatus}?`,
        confirmLabel: "Confirm",
        danger: true,
      });
      if (!ok) return;
    }
    submitPatch({ status: nextStatus });
  });

  document.getElementById("shortfallConfirmBtn")?.addEventListener("click", () => {
    const reason = shortfallReasonInput.value.trim();
    submitPatch({ status: "paid", acceptShortfall: true, shortfallReason: reason });
  });
  document.getElementById("shortfallCancelBtn")?.addEventListener("click", () => {
    shortfallBox.hidden = true;
  });

  document.getElementById("createServerSubmitBtn")?.addEventListener("click", () => {
    submitPatch({
      status: "server_created",
      server: {
        panelServerId: srvPanelIdInput.value.trim(),
        address: srvAddressInput.value.trim(),
        renewsOn: srvRenewsOnInput.value.trim(),
      },
    });
  });
  document.getElementById("capacityOverrideConfirmBtn")?.addEventListener("click", () => {
    submitPatch({
      status: "server_created",
      server: {
        panelServerId: srvPanelIdInput.value.trim(),
        address: srvAddressInput.value.trim(),
        renewsOn: srvRenewsOnInput.value.trim(),
      },
      overrideCapacityReason: capacityOverrideReasonInput.value.trim(),
    });
  });
  document.getElementById("capacityOverrideCancelBtn")?.addEventListener("click", () => {
    capacityOverrideBox.hidden = true;
  });

  document.getElementById("saveNoteBtn")?.addEventListener("click", () => {
    const note = detailNoteInput.value.trim();
    if (!note) return;
    submitPatch({ note });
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
    if (currentDetail) deleteRequest(currentDetail.reference);
  });

  // Cleanup modal
  openCleanupBtn?.addEventListener("click", () => {
    cleanupBackdrop.hidden = false;
    previewCleanup();
  });
  document.getElementById("cleanupCloseBtn")?.addEventListener("click", () => {
    cleanupBackdrop.hidden = true;
  });
  document.getElementById("cleanupCancelBtn")?.addEventListener("click", () => {
    cleanupBackdrop.hidden = true;
  });
  cleanupWindowSelect?.addEventListener("change", previewCleanup);
  cleanupConfirmBtn?.addEventListener("click", async () => {
    const raw = cleanupWindowSelect.value;
    const olderThanDays = raw === "all" ? "all" : Number(raw);
    cleanupErrorBox.hidden = true;
    try {
      const res = await adminFetch("/api/admin/requests/cleanup", {
        method: "POST",
        body: JSON.stringify({ olderThanDays, dryRun: false }),
      });
      cleanupBackdrop.hidden = true;
      showToast(`Deleted ${res.deletedCount || 0} old request(s).`);
      await loadRequests();
    } catch (err) {
      cleanupErrorBox.textContent = err.message || "Cleanup failed.";
      cleanupErrorBox.hidden = false;
    }
  });

  saveTemplatesBtn?.addEventListener("click", async () => {
    templatesErrorBox.hidden = true;
    const nextTemplates = templates.map((tpl, idx) => ({
      id: tpl.id,
      title: document.querySelector(`[data-tpl-title="${idx}"]`)?.value.trim() || tpl.title,
      body: document.querySelector(`[data-tpl-body="${idx}"]`)?.value || tpl.body,
    }));
    try {
      const res = await adminFetch("/api/admin/requests/templates", {
        method: "PUT",
        body: JSON.stringify({ templates: nextTemplates }),
      });
      templates = res.templates || nextTemplates;
      renderTemplatesEditor();
      showToast("Templates saved.");
    } catch (err) {
      templatesErrorBox.textContent = err.message || "Could not save templates.";
      templatesErrorBox.hidden = false;
    }
  });
}

async function init() {
  const user = await initAdminShell("Requests", { subtitle: "Server applications & templates" });
  if (user?.forbidden) return;
  canWrite = Array.isArray(user?.permissions) && user.permissions.includes("requests.write");
  if (openCleanupBtn) openCleanupBtn.hidden = !canWrite;

  const params = new URLSearchParams(window.location.search);
  const initialStatus = params.get("status");
  if (initialStatus && STATUS_LABELS.some((s) => s.key === initialStatus)) {
    activeStatus = initialStatus;
  }

  bindEvents();
  await Promise.all([loadRequests(), loadTemplates().catch(() => {})]);
}

init().catch((err) => showToast(err.message || "Failed to load requests.", "error"));
