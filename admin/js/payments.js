import { adminFetch } from "./adminFetch.js";
import { initAdminShell } from "./shell.js";
import { showToast } from "./toast.js";

const PAGE_LIMIT = 25;
let currentPage = 1;
let totalItems = 0;
let pendingPayload = null;
let voidTargetId = null;

const summaryMonthNpr = document.getElementById("summaryMonthNpr");
const summaryMonthInr = document.getElementById("summaryMonthInr");
const summaryNprText = document.getElementById("summaryNprText");
const summaryInrText = document.getElementById("summaryInrText");

const form = document.getElementById("recordPaymentForm");
const formError = document.getElementById("paymentFormError");
const warningsBox = document.getElementById("paymentWarningsBox");
const warningsText = document.getElementById("paymentWarningsText");
const saveAnywayBtn = document.getElementById("saveAnywayBtn");
const cancelWarningBtn = document.getElementById("cancelWarningBtn");

const filterMonth = document.getElementById("filterMonth");
const filterCurrency = document.getElementById("filterCurrency");
const filterKind = document.getElementById("filterKind");
const filterStatus = document.getElementById("filterStatus");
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
  if (filterCurrency.value !== "ALL") params.set("currency", filterCurrency.value);
  if (filterKind.value !== "all") params.set("kind", filterKind.value);
  if (filterStatus.value !== "all") params.set("status", filterStatus.value);
  const q = searchInput.value.trim();
  if (q) params.set("q", q);
  return params;
}

async function loadSummary() {
  const m = filterMonth.value || getTodayYmdKathmandu().slice(0, 7);
  const data = await adminFetch(`/api/admin/payments/summary?month=${encodeURIComponent(m)}`, { method: "GET" });
  summaryMonthNpr.textContent = data.month;
  summaryMonthInr.textContent = data.month;
  const npr = data.summary?.NPR || { netMinor: 0, paymentsMinor: 0, refundsMinor: 0, count: 0 };
  const inr = data.summary?.INR || { netMinor: 0, paymentsMinor: 0, refundsMinor: 0, count: 0 };
  summaryNprText.textContent = `Net: ${fmtMinor(npr.netMinor, "NPR")} · ${npr.count} recorded`;
  summaryInrText.textContent = `Net: ${fmtMinor(inr.netMinor, "INR")} · ${inr.count} recorded`;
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
    pill.textContent = p.status === "voided" ? "⊘ voided" : "✓ recorded";
    stTd.appendChild(pill);
    tr.appendChild(stTd);

    const actTd = document.createElement("td");
    if (p.status === "recorded") {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn btn-danger btn-sm";
      btn.textContent = "Void";
      btn.addEventListener("click", () => {
        voidTargetId = p.id;
        voidTargetText.textContent = `Void ${p.id} (${fmtMinor(p.amountMinor, p.currency)} for ${p.requestReference})?`;
        voidReasonInput.value = "";
        voidErrorBox.hidden = true;
        voidPanel.hidden = false;
        voidPanel.focus();
      });
      actTd.appendChild(btn);
    } else {
      actTd.textContent = p.voidReason ? `Voided: ${p.voidReason}` : "Voided";
    }
    tr.appendChild(actTd);

    tbodyEl.appendChild(tr);
  });
}

function collectPayload() {
  return {
    kind: document.getElementById("payKind").value,
    requestReference: document.getElementById("payRequestRef").value.trim(),
    currency: document.getElementById("payCurrency").value,
    amount: document.getElementById("payAmount").value.trim(),
    receivedOn: document.getElementById("payReceivedOn").value,
    method: document.getElementById("payMethod").value.trim(),
    txnRef: document.getElementById("payTxnRef").value.trim(),
    serverId: document.getElementById("payServerId").value.trim() || undefined,
    note: document.getElementById("payNote").value.trim(),
    verifiedInOwnAccount: document.getElementById("payVerified").checked,
    clientKey: crypto.randomUUID(),
  };
}

async function submitPayment(payload, bypassDryRun = false) {
  formError.hidden = true;
  warningsBox.hidden = true;
  try {
    if (!bypassDryRun) {
      const dry = await adminFetch("/api/admin/payments", {
        method: "POST",
        body: JSON.stringify({ ...payload, dryRun: true }),
      });
      if (Array.isArray(dry.warnings) && dry.warnings.length > 0) {
        pendingPayload = payload;
        warningsText.textContent = `⚠ ${dry.warnings.join(" ")}`;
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
    showToast("Payment recorded.");
    await Promise.all([loadPayments(), loadSummary()]);
  } catch (err) {
    formError.textContent = err.message || "Could not record payment.";
    formError.hidden = false;
  }
}

function bindEvents() {
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    submitPayment(collectPayload(), false);
  });

  saveAnywayBtn.addEventListener("click", () => {
    if (pendingPayload) submitPayment(pendingPayload, true);
  });
  cancelWarningBtn.addEventListener("click", () => {
    pendingPayload = null;
    warningsBox.hidden = true;
  });

  [filterMonth, filterCurrency, filterKind, filterStatus].forEach((el) => {
    el.addEventListener("change", () => {
      currentPage = 1;
      Promise.all([loadPayments(), loadSummary()]);
    });
  });

  let timer = null;
  searchInput.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      currentPage = 1;
      loadPayments();
    }, 200);
  });

  prevPageBtn.addEventListener("click", () => {
    if (currentPage > 1) {
      currentPage -= 1;
      loadPayments();
    }
  });
  nextPageBtn.addEventListener("click", () => {
    const totalPages = Math.max(1, Math.ceil(totalItems / PAGE_LIMIT));
    if (currentPage < totalPages) {
      currentPage += 1;
      loadPayments();
    }
  });

  exportCsvBtn.addEventListener("click", () => {
    const params = buildFilterParams();
    window.location.href = `/api/admin/payments/export.csv?${params.toString()}`;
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
      await Promise.all([loadPayments(), loadSummary()]);
    } catch (err) {
      voidErrorBox.textContent = err.message || "Could not void payment.";
      voidErrorBox.hidden = false;
    }
  });

  document.getElementById("cancelVoidBtn").addEventListener("click", () => {
    voidPanel.hidden = true;
    voidTargetId = null;
  });
}

async function init() {
  const params = new URLSearchParams(window.location.search);
  const preRef = params.get("requestReference");
  const preServer = params.get("serverId");
  const preCurrency = params.get("currency");
  if (preRef) document.getElementById("payRequestRef").value = preRef;
  if (preServer) document.getElementById("payServerId").value = preServer;
  if (preCurrency === "NPR" || preCurrency === "INR") document.getElementById("payCurrency").value = preCurrency;

  const today = getTodayYmdKathmandu();
  document.getElementById("payReceivedOn").value = today;
  filterMonth.value = today.slice(0, 7);

  await initAdminShell("Payments");
  bindEvents();
  await Promise.all([loadSummary(), loadPayments()]);
}

init().catch((err) => {
  showToast(err.message || "Failed to load payments.", "error");
});
