import { adminFetch } from "./adminFetch.js";
import { escapeHtml } from "./escape.js";
import { initAdminShell } from "./shell.js";
import { showToast } from "./toast.js";

const PAGE_LIMIT = 25;
let currentPage = 1;
let totalItems = 0;
let pendingPayload = null;
let voidTargetId = null;
let candidatesCache = [];
let canVoid = false;

const summaryMonthNpr = document.getElementById("summaryMonthNpr");
const summaryMonthInr = document.getElementById("summaryMonthInr");
const summaryNprVal = document.getElementById("summaryNprVal");
const summaryInrVal = document.getElementById("summaryInrVal");
const summaryNprText = document.getElementById("summaryNprText");
const summaryInrText = document.getElementById("summaryInrText");
const summaryPendingVal = document.getElementById("summaryPendingVal");
const summaryOverdueVal = document.getElementById("summaryOverdueVal");

const recordPaymentPanel = document.getElementById("recordPaymentPanel");
const toggleRecordPanelBtn = document.getElementById("toggleRecordPanelBtn");
const candidateSearchInput = document.getElementById("payCandidateSearch");
const candidateSelect = document.getElementById("payCandidateSelect");
const payReviewSummary = document.getElementById("payReviewSummary");

const form = document.getElementById("recordPaymentForm");
const formError = document.getElementById("paymentFormError");
const warningsBox = document.getElementById("paymentWarningsBox");
const warningsText = document.getElementById("paymentWarningsText");
const saveAnywayBtn = document.getElementById("saveAnywayBtn");
const cancelWarningBtn = document.getElementById("cancelWarningBtn");

const filterMonth = document.getElementById("filterMonth");
const filterDateFrom = document.getElementById("filterDateFrom");
const filterDateTo = document.getElementById("filterDateTo");
const filterCurrency = document.getElementById("filterCurrency");
const filterKind = document.getElementById("filterKind");
const filterStatus = document.getElementById("filterStatus");
const filterMethod = document.getElementById("filterMethod");
const searchInput = document.getElementById("paymentSearchInput");
const exportCsvBtn = document.getElementById("exportCsvBtn");
const tbodyEl = document.getElementById("paymentsTableBody");
const prevPageBtn = document.getElementById("prevPageBtn");
const nextPageBtn = document.getElementById("nextPageBtn");
const pageInfoText = document.getElementById("pageInfoText");

const voidPanel = document.getElementById("voidPanel");
const voidErrorBox = document.getElementById("voidErrorBox");
const voidTargetText = document.getElementById("voidTargetText");
const voidReasonInput = document.getElementById("voidReasonInput");

const receiptBackdrop = document.getElementById("receiptModalBackdrop");
const receiptBody = document.getElementById("receiptBody");

function fmtMinor(minor, cur) {
  return `${cur} ${(Number(minor || 0) / 100).toFixed(2)}`;
}

function getTodayYmdKathmandu() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kathmandu",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function buildFilterParams() {
  const params = new URLSearchParams();
  if (filterMonth.value) params.set("month", filterMonth.value);
  if (filterDateFrom?.value) params.set("dateFrom", filterDateFrom.value);
  if (filterDateTo?.value) params.set("dateTo", filterDateTo.value);
  if (filterCurrency.value !== "ALL") params.set("currency", filterCurrency.value);
  if (filterKind.value !== "all") params.set("kind", filterKind.value);
  if (filterStatus.value !== "all") params.set("status", filterStatus.value);
  const method = filterMethod?.value.trim();
  if (method) params.set("method", method);
  const q = searchInput.value.trim();
  if (q) params.set("q", q);
  return params;
}

function updateReviewSummary() {
  if (!payReviewSummary) return;
  const ref = document.getElementById("payRequestRef").value.trim() || "—";
  const cur = document.getElementById("payCurrency").value;
  const amt = document.getElementById("payAmount").value.trim() || "0.00";
  const method = document.getElementById("payMethod").value.trim() || "—";
  const kind = document.getElementById("payKind").value;
  payReviewSummary.textContent = `${kind.toUpperCase()} for ${ref}: ${cur} ${amt} via ${method}`;
}

async function loadCandidates(q = "") {
  try {
    const data = await adminFetch(`/api/admin/payments/candidates?q=${encodeURIComponent(q)}`, { method: "GET" });
    candidatesCache = data.items || [];
    if (!candidateSelect) return;
    candidateSelect.innerHTML = '<option value="">-- Manual entry --</option>' +
      candidatesCache
        .map(
          (c) => `<option value="${escapeHtml(c.reference)}">${escapeHtml(c.reference)} · ${escapeHtml(c.name)} · ${escapeHtml(c.planName)} (${escapeHtml(c.currency)} ${escapeHtml(String(c.quotedPrice ?? ""))})</option>`
        )
        .join("");
  } catch {
    // Non-fatal
  }
}

async function loadSummary() {
  const m = filterMonth.value || getTodayYmdKathmandu().slice(0, 7);
  const data = await adminFetch(`/api/admin/payments/summary?month=${encodeURIComponent(m)}`, { method: "GET" });
  summaryMonthNpr.textContent = data.month;
  summaryMonthInr.textContent = data.month;
  const npr = data.summary?.NPR || { netMinor: 0, count: 0 };
  const inr = data.summary?.INR || { netMinor: 0, count: 0 };
  if (summaryNprVal) summaryNprVal.textContent = fmtMinor(npr.netMinor, "NPR");
  if (summaryInrVal) summaryInrVal.textContent = fmtMinor(inr.netMinor, "INR");
  if (summaryNprText) summaryNprText.textContent = `NPR (${data.month}) · ${npr.count} recorded`;
  if (summaryInrText) summaryInrText.textContent = `INR (${data.month}) · ${inr.count} recorded`;
  if (summaryPendingVal) summaryPendingVal.textContent = String(data.pendingCount ?? 0);
  if (summaryOverdueVal) summaryOverdueVal.textContent = String(data.overdueCount ?? 0);
}

async function loadPayments() {
  const params = buildFilterParams();
  params.set("page", String(currentPage));
  params.set("limit", String(PAGE_LIMIT));
  const data = await adminFetch(`/api/admin/payments?${params.toString()}`, { method: "GET" });
  renderTable(data.items || []);
  totalItems = data.total || 0;
  const totalPages = Math.max(1, Math.ceil(totalItems / PAGE_LIMIT));
  pageInfoText.textContent = `Page ${currentPage} of ${totalPages} (${totalItems} total)`;
  prevPageBtn.disabled = currentPage <= 1;
  nextPageBtn.disabled = currentPage >= totalPages;
}

function makeCell(text, cls = "") {
  const td = document.createElement("td");
  if (cls) td.className = cls;
  td.textContent = text == null ? "" : String(text);
  return td;
}

function openReceiptModal(p) {
  receiptBody.innerHTML = `
    <p class="eyebrow">ARCTERYX | NEXT-GEN HOST</p>
    <dl class="detail-kv-grid">
      <dt>Receipt ID</dt><dd class="mono">${escapeHtml(p.id)}</dd>
      <dt>Status</dt><dd>${escapeHtml(p.status)}${p.voidReason ? ` (${escapeHtml(p.voidReason)})` : ""}</dd>
      <dt>Request</dt><dd class="mono">${escapeHtml(p.requestReference)}</dd>
      <dt>Kind</dt><dd>${escapeHtml(p.kind)}</dd>
      <dt>Amount</dt><dd><strong>${escapeHtml(fmtMinor(p.amountMinor, p.currency))}</strong></dd>
      <dt>Received on</dt><dd>${escapeHtml(p.receivedOn)}</dd>
      <dt>Method</dt><dd>${escapeHtml(p.method)}</dd>
      <dt>Txn Ref</dt><dd class="mono">${escapeHtml(p.txnRef)}</dd>
      ${p.note ? `<dt>Note</dt><dd>${escapeHtml(p.note)}</dd>` : ""}
    </dl>
  `;
  receiptBackdrop.hidden = false;
}

function renderTable(items) {
  tbodyEl.textContent = "";
  if (!items.length) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = 9;
    td.textContent = "No payments match this filter.";
    tr.appendChild(td);
    tbodyEl.appendChild(tr);
    return;
  }

  items.forEach((p) => {
    const tr = document.createElement("tr");
    tr.appendChild(makeCell(p.id, "mono"));
    tr.appendChild(makeCell(p.receivedOn));
    tr.appendChild(makeCell(p.kind));
    tr.appendChild(makeCell(p.requestReference, "mono"));
    tr.appendChild(makeCell(fmtMinor(p.amountMinor, p.currency)));
    tr.appendChild(makeCell(p.method));
    tr.appendChild(makeCell(p.txnRef, "mono"));

    const stTd = document.createElement("td");
    const pill = document.createElement("span");
    pill.className = `status-pill ${p.status === "voided" ? "status-pill--rejected" : "status-pill--answered"}`;
    pill.textContent = p.status === "voided" ? `Voided${p.voidReason ? ` (${p.voidReason})` : ""}` : "Recorded";
    stTd.appendChild(pill);
    tr.appendChild(stTd);

    const actTd = document.createElement("td");
    const row = document.createElement("div");
    row.className = "action-row";

    const receiptBtn = document.createElement("button");
    receiptBtn.type = "button";
    receiptBtn.className = "btn btn-secondary btn-sm";
    receiptBtn.textContent = "Receipt";
    receiptBtn.addEventListener("click", () => openReceiptModal(p));
    row.appendChild(receiptBtn);

    if (p.status === "recorded" && canVoid) {
      const voidBtn = document.createElement("button");
      voidBtn.type = "button";
      voidBtn.className = "btn btn-danger btn-sm";
      voidBtn.textContent = "Void";
      voidBtn.addEventListener("click", () => {
        voidTargetId = p.id;
        voidErrorBox.hidden = true;
        voidReasonInput.value = "";
        voidTargetText.textContent = `Voiding ${p.id} (${fmtMinor(p.amountMinor, p.currency)} for ${p.requestReference}).`;
        voidPanel.hidden = false;
        voidPanel.focus();
      });
      row.appendChild(voidBtn);
    }

    actTd.appendChild(row);
    tr.appendChild(actTd);
    tbodyEl.appendChild(tr);
  });
}

function collectPayload(ackWarnings = false) {
  return {
    kind: document.getElementById("payKind").value,
    requestReference: document.getElementById("payRequestRef").value.trim(),
    currency: document.getElementById("payCurrency").value,
    amount: document.getElementById("payAmount").value.trim(),
    receivedOn: document.getElementById("payReceivedOn").value.trim(),
    method: document.getElementById("payMethod").value.trim(),
    txnRef: document.getElementById("payTxnRef").value.trim(),
    serverId: document.getElementById("payServerId").value.trim() || undefined,
    note: document.getElementById("payNote").value.trim(),
    verifiedInOwnAccount: document.getElementById("payVerified").checked,
    acknowledgeWarnings: ackWarnings,
    clientKey: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`,
  };
}

async function submitPayment(payload) {
  formError.hidden = true;
  warningsBox.hidden = true;
  try {
    if (!payload.acknowledgeWarnings) {
      const dry = await adminFetch("/api/admin/payments", {
        method: "POST",
        body: JSON.stringify({ ...payload, dryRun: true }),
      });
      if (dry.warnings && dry.warnings.length > 0) {
        pendingPayload = payload;
        warningsText.textContent = dry.warnings.join(" ");
        warningsBox.hidden = false;
        return;
      }
    }

    await adminFetch("/api/admin/payments", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    pendingPayload = null;
    form.reset();
    document.getElementById("payReceivedOn").value = getTodayYmdKathmandu();
    updateReviewSummary();
    showToast("Payment recorded.");
    await Promise.all([loadSummary(), loadPayments()]);
  } catch (err) {
    formError.textContent = err.message || "Could not record payment.";
    formError.hidden = false;
  }
}

function bindEvents() {
  toggleRecordPanelBtn?.addEventListener("click", () => {
    recordPaymentPanel.hidden = !recordPaymentPanel.hidden;
  });

  let candTimer = null;
  candidateSearchInput?.addEventListener("input", () => {
    clearTimeout(candTimer);
    candTimer = setTimeout(() => loadCandidates(candidateSearchInput.value.trim()), 200);
  });

  candidateSelect?.addEventListener("change", () => {
    const ref = candidateSelect.value;
    const found = candidatesCache.find((c) => c.reference === ref);
    if (!found) return;
    document.getElementById("payRequestRef").value = found.reference;
    if (found.currency === "NPR" || found.currency === "INR") {
      document.getElementById("payCurrency").value = found.currency;
    }
    if (typeof found.quotedPrice === "number") {
      document.getElementById("payAmount").value = String(found.quotedPrice);
    }
    updateReviewSummary();
  });

  ["payKind", "payRequestRef", "payCurrency", "payAmount", "payMethod"].forEach((id) => {
    document.getElementById(id)?.addEventListener("input", updateReviewSummary);
  });

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    submitPayment(collectPayload(false));
  });
  saveAnywayBtn.addEventListener("click", () => {
    if (pendingPayload) submitPayment({ ...pendingPayload, acknowledgeWarnings: true });
  });
  cancelWarningBtn.addEventListener("click", () => {
    pendingPayload = null;
    warningsBox.hidden = true;
  });

  [filterMonth, filterDateFrom, filterDateTo, filterCurrency, filterKind, filterStatus].forEach((el) => {
    el?.addEventListener("change", () => {
      currentPage = 1;
      loadSummary();
      loadPayments();
    });
  });

  let searchTimer = null;
  [searchInput, filterMethod].forEach((el) => {
    el?.addEventListener("input", () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        currentPage = 1;
        loadPayments();
      }, 200);
    });
  });

  prevPageBtn.addEventListener("click", () => {
    if (currentPage > 1) {
      currentPage -= 1;
      loadPayments();
    }
  });
  nextPageBtn.addEventListener("click", () => {
    currentPage += 1;
    loadPayments();
  });

  exportCsvBtn.addEventListener("click", () => {
    const params = buildFilterParams();
    window.location.href = `/api/admin/payments/export.csv?${params.toString()}`;
  });

  document.getElementById("cancelVoidBtn").addEventListener("click", () => {
    voidPanel.hidden = true;
    voidTargetId = null;
  });

  document.getElementById("confirmVoidBtn").addEventListener("click", async () => {
    if (!voidTargetId) return;
    voidErrorBox.hidden = true;
    try {
      await adminFetch(`/api/admin/payments/${encodeURIComponent(voidTargetId)}/void`, {
        method: "POST",
        body: JSON.stringify({ reason: voidReasonInput.value.trim() }),
      });
      voidPanel.hidden = true;
      voidTargetId = null;
      showToast("Payment voided.");
      await Promise.all([loadSummary(), loadPayments()]);
    } catch (err) {
      voidErrorBox.textContent = err.message || "Could not void payment.";
      voidErrorBox.hidden = false;
    }
  });

  document.getElementById("receiptCloseBtn")?.addEventListener("click", () => {
    receiptBackdrop.hidden = true;
  });
  document.getElementById("receiptFooterCloseBtn")?.addEventListener("click", () => {
    receiptBackdrop.hidden = true;
  });
}

async function init() {
  const user = await initAdminShell("Payments", { subtitle: "Append-only ledger & receipts" });
  if (user?.forbidden) return;
  canVoid = Array.isArray(user?.permissions) && user.permissions.includes("payments.void");

  document.getElementById("payReceivedOn").value = getTodayYmdKathmandu();
  const params = new URLSearchParams(window.location.search);
  const preRef = params.get("ref");
  if (preRef) {
    document.getElementById("payRequestRef").value = preRef;
  }

  bindEvents();
  await Promise.all([loadCandidates(), loadSummary(), loadPayments()]);
  if (preRef) {
    const match = candidatesCache.find((c) => c.reference === preRef);
    if (match) {
      if (match.currency === "NPR" || match.currency === "INR") {
        document.getElementById("payCurrency").value = match.currency;
      }
      if (typeof match.quotedPrice === "number") {
        document.getElementById("payAmount").value = String(match.quotedPrice);
      }
    }
    updateReviewSummary();
  }
}

init().catch((err) => showToast(err.message || "Failed to load payments.", "error"));
