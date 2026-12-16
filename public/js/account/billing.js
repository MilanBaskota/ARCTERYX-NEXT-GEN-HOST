/**
 * ARCTERYX | NEXT-GEN HOST — Customer Billing Page Script
 * Handles invoices, payments, payment submission, and billing settings
 */

import { api } from "/js/api.js";
import { showToast } from "/js/toast.js";

// ============================================================================
// State
// ============================================================================

const state = {
  invoices: [],
  payments: [],
  paymentMethods: [],
  unpaidInvoices: [],
  currentInvoicePage: 1,
  currentPaymentPage: 1,
  pageSize: 10,
};

// ============================================================================
// DOM Elements
// ============================================================================

const els = {
  // Tabs
  billingTabs: document.getElementById("billingTabs"),

  // Invoices
  invoicesBody: document.getElementById("invoicesBody"),
  invoicesPagination: document.getElementById("invoicesPagination"),

  // Payments
  paymentsBody: document.getElementById("paymentsBody"),
  paymentsPagination: document.getElementById("paymentsPagination"),

  // Submit Payment
  paymentForm: document.getElementById("paymentForm"),
  payInvoice: document.getElementById("payInvoice"),
  payAmount: document.getElementById("payAmount"),
  payCurrency: document.getElementById("payCurrency"),
  payMethod: document.getElementById("payMethod"),
  payTxnRef: document.getElementById("payTxnRef"),
  payReceivedOn: document.getElementById("payReceivedOn"),
  payScreenshot: document.getElementById("payScreenshot"),
  paymentMethods: document.getElementById("paymentMethods"),

  // Settings
  billingEmailForm: document.getElementById("billingEmailForm"),
  billingEmail: document.getElementById("billingEmail"),
  autoRenew: document.getElementById("autoRenew"),
};

// ============================================================================
// Init
// ============================================================================

async function init() {
  setupTabs();
  await Promise.all([
    loadInvoices(),
    loadPayments(),
    loadPaymentMethods(),
    loadBillingSettings(),
  ]);
  setupForms();
  setDefaultDate();
}

function setupTabs() {
  const tabs = els.billingTabs?.querySelectorAll(".tab-btn");
  const panels = document.querySelectorAll(".tab-panel");

  tabs?.forEach(tab => {
    tab.addEventListener("click", () => {
      const target = tab.dataset.tab;

      tabs.forEach(t => {
        t.classList.remove("active");
        t.setAttribute("aria-selected", "false");
      });
      tab.classList.add("active");
      tab.setAttribute("aria-selected", "true");

      panels.forEach(p => {
        p.classList.remove("active");
        p.hidden = true;
      });
      const panel = document.getElementById(`panel-${target}`);
      if (panel) {
        panel.classList.add("active");
        panel.hidden = false;
      }
    });
  });
}

function setDefaultDate() {
  if (els.payReceivedOn) {
    const today = new Date().toISOString().split("T")[0];
    els.payReceivedOn.value = today;
    els.payReceivedOn.max = today;
  }
}

// ============================================================================
// Data Loading
// ============================================================================

async function loadInvoices() {
  try {
    const res = await api.get("/api/account/invoices");
    if (res.ok) {
      const data = await res.json();
      state.invoices = data.invoices || [];
      state.unpaidInvoices = state.invoices.filter(i => i.status !== "paid" && i.status !== "cancelled");
      renderInvoices();
      populateInvoiceSelect();
    }
  } catch (err) {
    console.warn("Failed to load invoices:", err);
    showToast("Failed to load invoices", "danger");
  }
}

async function loadPayments() {
  try {
    const res = await api.get("/api/account/payments");
    if (res.ok) {
      const data = await res.json();
      state.payments = data.payments || [];
      renderPayments();
    }
  } catch (err) {
    console.warn("Failed to load payments:", err);
  }
}

async function loadPaymentMethods() {
  try {
    const res = await api.get("/api/payment-methods");
    if (res.ok) {
      const data = await res.json();
      state.paymentMethods = data.methods || [];
      renderPaymentMethods();
    }
  } catch (err) {
    console.warn("Failed to load payment methods:", err);
  }
}

async function loadBillingSettings() {
  try {
    const res = await api.get("/api/account/billing/settings");
    if (res.ok) {
      const data = await res.json();
      if (els.billingEmail) els.billingEmail.value = data.billingEmail || "";
      if (els.autoRenew) els.autoRenew.checked = data.autoRenew === true;
    }
  } catch (err) {
    console.warn("Failed to load billing settings:", err);
  }
}

// ============================================================================
// Renderers
// ============================================================================

function renderInvoices() {
  if (!els.invoicesBody) return;

  const start = (state.currentInvoicePage - 1) * state.pageSize;
  const end = start + state.pageSize;
  const pageInvoices = state.invoices.slice(start, end);

  if (pageInvoices.length === 0) {
    els.invoicesBody.innerHTML = `
      <tr>
        <td colspan="6" style="text-align: center; padding: var(--space-8);">
          <div class="empty-state" style="padding: var(--space-4);">
            <p class="empty-state-text">No invoices found</p>
          </div>
        </td>
      </tr>
    `;
    els.invoicesPagination.hidden = true;
    return;
  }

  els.invoicesBody.innerHTML = pageInvoices.map(inv => `
    <tr>
      <td>
        <div class="invoice-ref">
          <span class="mono">${escapeHtml(inv.number)}</span>
          ${inv.serverId ? `<span class="muted-note mono" style="font-size: 0.75rem;">${escapeHtml(inv.serverId)}</span>` : ""}
        </div>
      </td>
      <td>${formatDate(inv.createdAt)}</td>
      <td>${formatDate(inv.dueDate)}</td>
      <td><span class="mono" style="font-weight: 600;">${formatCurrency(inv.amountMinor, inv.currency)}</span></td>
      <td><span class="status-badge status-${getInvoiceStatusClass(inv.status)}">${formatInvoiceStatus(inv.status)}</span></td>
      <td>
        <div class="table-actions">
          <button class="btn btn-secondary btn-sm" data-action="view" data-invoice-id="${inv.id}">View</button>
          ${inv.status !== "paid" && inv.status !== "cancelled" ? `
          <button class="btn btn-primary btn-sm" data-action="pay" data-invoice-id="${inv.id}">Pay</button>
          ` : ""}
          <button class="btn btn-ghost btn-sm" data-action="download" data-invoice-id="${inv.id}">PDF</button>
        </div>
      </td>
    </tr>
  `).join("");

  // Action handlers
  els.invoicesBody.querySelectorAll("[data-action]").forEach(btn => {
    btn.addEventListener("click", handleInvoiceAction);
  });

  renderPagination(els.invoicesPagination, state.invoices.length, state.currentInvoicePage, (page) => {
    state.currentInvoicePage = page;
    renderInvoices();
  });
}

function renderPayments() {
  if (!els.paymentsBody) return;

  const start = (state.currentPaymentPage - 1) * state.pageSize;
  const end = start + state.pageSize;
  const pagePayments = state.payments.slice(start, end);

  if (pagePayments.length === 0) {
    els.paymentsBody.innerHTML = `
      <tr>
        <td colspan="6" style="text-align: center; padding: var(--space-8);">
          <div class="empty-state" style="padding: var(--space-4);">
            <p class="empty-state-text">No payments found</p>
          </div>
        </td>
      </tr>
    `;
    els.paymentsPagination.hidden = true;
    return;
  }

  els.paymentsBody.innerHTML = pagePayments.map(pay => `
    <tr>
      <td><span class="mono">${escapeHtml(pay.id)}</span></td>
      <td>${formatDate(pay.receivedOn)}</td>
      <td>${escapeHtml(pay.method)}</td>
      <td><span class="mono" style="font-weight: 600;">${formatCurrency(pay.amountMinor, pay.currency)}</span></td>
      <td>${pay.invoiceNumber ? `<span class="mono">${escapeHtml(pay.invoiceNumber)}</span>` : "—"}</td>
      <td><span class="status-badge status-${getPaymentStatusClass(pay.status)}">${formatPaymentStatus(pay.status)}</span></td>
    </tr>
  `).join("");

  renderPagination(els.paymentsPagination, state.payments.length, state.currentPaymentPage, (page) => {
    state.currentPaymentPage = page;
    renderPayments();
  });
}

function renderPaymentMethods() {
  if (!els.paymentMethods) return;

  if (state.paymentMethods.length === 0) {
    els.paymentMethods.innerHTML = `
      <div class="callout">
        <p class="muted-note">Payment methods will be configured by the admin team.</p>
      </div>
    `;
    return;
  }

  els.paymentMethods.innerHTML = state.paymentMethods.map(method => `
    <div class="payment-method">
      <div class="payment-method-icon">
        ${getMethodIcon(method.type)}
      </div>
      <div class="payment-method-content">
        <div class="payment-method-name">${escapeHtml(method.name)}</div>
        <div class="payment-method-details">${escapeHtml(method.details)}</div>
      </div>
    </div>
  `).join("");
}

function populateInvoiceSelect() {
  if (!els.payInvoice) return;

  const currentValue = els.payInvoice.value;
  els.payInvoice.innerHTML = '<option value="">Select an unpaid invoice</option>';

  state.unpaidInvoices.forEach(inv => {
    const option = document.createElement("option");
    option.value = inv.id;
    option.textContent = `${inv.number} — ${formatCurrency(inv.amountMinor, inv.currency)} (Due: ${formatDate(inv.dueDate)})`;
    option.dataset.amount = inv.amountMinor;
    option.dataset.currency = inv.currency;
    els.payInvoice.appendChild(option);
  });

  // Restore selection if valid
  if (currentValue && [...els.payInvoice.options].some(o => o.value === currentValue)) {
    els.payInvoice.value = currentValue;
  }

  // Auto-fill amount/currency when invoice selected
  els.payInvoice.addEventListener("change", () => {
    const opt = els.payInvoice.options[els.payInvoice.selectedIndex];
    if (opt.dataset.amount) {
      els.payAmount.value = (opt.dataset.amount / 100).toFixed(2);
      els.payCurrency.value = opt.dataset.currency;
    }
  });
}

// ============================================================================
// Actions
// ============================================================================

function handleInvoiceAction(e) {
  const btn = e.currentTarget;
  const action = btn.dataset.action;
  const invoiceId = btn.dataset.invoiceId;

  switch (action) {
    case "view":
      openInvoiceDetailModal(invoiceId);
      break;
    case "pay":
      // Switch to submit tab and pre-select invoice
      switchToTab("submit");
      setTimeout(() => {
        els.payInvoice.value = invoiceId;
        els.payInvoice.dispatchEvent(new Event("change"));
      }, 50);
      break;
    case "download":
      downloadInvoicePDF(invoiceId);
      break;
  }
}

function switchToTab(tabName) {
  const tab = els.billingTabs?.querySelector(`[data-tab="${tabName}"]`);
  if (tab) tab.click();
}

async function openInvoiceDetailModal(invoiceId) {
  const invoice = state.invoices.find(i => i.id === invoiceId);
  if (!invoice) return;

  const modalHtml = `
    <div class="modal-backdrop" id="invoiceDetailBackdrop"></div>
    <div class="modal invoice-detail-modal" id="invoiceDetailModal" role="dialog" aria-modal="true" aria-labelledby="invoiceDetailTitle">
      <div class="modal-header">
        <h3 class="modal-title" id="invoiceDetailTitle">Invoice ${escapeHtml(invoice.number)}</h3>
        <button class="modal-close" id="invoiceDetailClose" aria-label="Close">&times;</button>
      </div>
      <div class="modal-body">
        ${renderInvoiceDetail(invoice)}
      </div>
      <div class="modal-footer">
        ${invoice.status !== "paid" && invoice.status !== "cancelled" ? `
        <button class="btn btn-primary" data-action="pay" data-invoice-id="${invoice.id}">Pay Now</button>
        ` : ""}
        <button class="btn btn-secondary" id="invoiceDetailCloseBtn">Close</button>
      </div>
    </div>
  `;

  document.body.insertAdjacentHTML("beforeend", modalHtml);

  const backdrop = document.getElementById("invoiceDetailBackdrop");
  const modal = document.getElementById("invoiceDetailModal");
  const closeBtn = document.getElementById("invoiceDetailClose");
  const closeBtn2 = document.getElementById("invoiceDetailCloseBtn");
  const payBtn = modal.querySelector("[data-action='pay']");

  const close = () => { backdrop.remove(); modal.remove(); };

  backdrop.addEventListener("click", close);
  closeBtn.addEventListener("click", close);
  closeBtn2.addEventListener("click", close);
  payBtn?.addEventListener("click", () => {
    close();
    switchToTab("submit");
    setTimeout(() => {
      els.payInvoice.value = invoiceId;
      els.payInvoice.dispatchEvent(new Event("change"));
    }, 50);
  });

  requestAnimationFrame(() => {
    backdrop.classList.add("open");
    modal.classList.add("open");
  });
}

function renderInvoiceDetail(invoice) {
  return `
    <div class="invoice-header">
      <div class="invoice-meta">
        <span class="invoice-number">${escapeHtml(invoice.number)}</span>
        <span class="invoice-date">Created: ${formatDateTime(invoice.createdAt)}</span>
      </div>
      <div class="invoice-total">
        <div class="invoice-total-label">Total Due</div>
        <div class="invoice-total-amount">${formatCurrency(invoice.amountMinor, invoice.currency)}</div>
      </div>
    </div>

    <div class="invoice-grid">
      <div class="invoice-section">
        <h4>Invoice Details</h4>
        <div class="invoice-field">
          <span class="invoice-field-label">Status</span>
          <span class="invoice-field-value"><span class="status-badge status-${getInvoiceStatusClass(invoice.status)}">${formatInvoiceStatus(invoice.status)}</span></span>
        </div>
        <div class="invoice-field">
          <span class="invoice-field-label">Due Date</span>
          <span class="invoice-field-value">${formatDate(invoice.dueDate)}</span>
        </div>
        <div class="invoice-field">
          <span class="invoice-field-label">Period</span>
          <span class="invoice-field-value">${invoice.periodStart ? formatDate(invoice.periodStart) : "—"} to ${invoice.periodEnd ? formatDate(invoice.periodEnd) : "—"}</span>
        </div>
        ${invoice.serverId ? `
        <div class="invoice-field">
          <span class="invoice-field-label">Server</span>
          <span class="invoice-field-value mono">${escapeHtml(invoice.serverId)}</span>
        </div>
        ` : ""}
        ${invoice.planName ? `
        <div class="invoice-field">
          <span class="invoice-field-label">Plan</span>
          <span class="invoice-field-value">${escapeHtml(invoice.planName)}</span>
        </div>
        ` : ""}
      </div>

      <div class="invoice-section">
        <h4>Billing Information</h4>
        <div class="invoice-field">
          <span class="invoice-field-label">Subtotal</span>
          <span class="invoice-field-value">${formatCurrency(invoice.subtotalMinor || invoice.amountMinor, invoice.currency)}</span>
        </div>
        <div class="invoice-field">
          <span class="invoice-field-label">Tax</span>
          <span class="invoice-field-value">${formatCurrency(invoice.taxMinor || 0, invoice.currency)}</span>
        </div>
        <div class="invoice-field">
          <span class="invoice-field-label">Discount</span>
          <span class="invoice-field-value">-${formatCurrency(invoice.discountMinor || 0, invoice.currency)}</span>
        </div>
        <div class="invoice-field">
          <span class="invoice-field-label">Total</span>
          <span class="invoice-field-value" style="font-size: 1.1rem; color: var(--color-brand);">${formatCurrency(invoice.amountMinor, invoice.currency)}</span>
        </div>
        <div class="invoice-field">
          <span class="invoice-field-label">Paid Amount</span>
          <span class="invoice-field-value">${formatCurrency(invoice.paidMinor || 0, invoice.currency)}</span>
        </div>
        <div class="invoice-field">
          <span class="invoice-field-label">Balance Due</span>
          <span class="invoice-field-value" style="color: ${(invoice.amountMinor - (invoice.paidMinor || 0)) > 0 ? 'var(--color-danger)' : 'var(--color-success)'};">${formatCurrency(Math.max(0, invoice.amountMinor - (invoice.paidMinor || 0)), invoice.currency)}</span>
        </div>
      </div>
    </div>

    ${invoice.items && invoice.items.length > 0 ? `
    <div class="invoice-items">
      <h4>Line Items</h4>
      <div class="table-wrap">
        <table class="table invoice-items-table">
          <thead>
            <tr><th>Description</th><th>Quantity</th><th>Unit Price</th><th>Total</th></tr>
          </thead>
          <tbody>
            ${invoice.items.map(item => `
              <tr>
                <td>${escapeHtml(item.description)}</td>
                <td>${item.quantity}</td>
                <td>${formatCurrency(item.unitPriceMinor, invoice.currency)}</td>
                <td>${formatCurrency(item.totalMinor, invoice.currency)}</td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    </div>
    ` : ""}

    <div class="invoice-footer">
      ${invoice.notes ? `<div class="invoice-notes">${escapeHtml(invoice.notes)}</div>` : ""}
      <div class="btn-group">
        <button class="btn btn-secondary" onclick="window.print()">Print</button>
        <a href="/api/account/invoices/${invoice.id}/pdf" target="_blank" class="btn btn-primary">Download PDF</a>
      </div>
    </div>
  `;
}

function setupForms() {
  // Payment submission form
  els.paymentForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    await submitPayment();
  });

  // Billing email form
  els.billingEmailForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    await saveBillingEmail();
  });

  // Auto-renew checkbox
  els.autoRenew?.addEventListener("change", async () => {
    await saveAutoRenew();
  });
}

async function submitPayment() {
  const formData = new FormData();
  formData.append("invoiceId", els.payInvoice.value);
  formData.append("amount", Math.round(parseFloat(els.payAmount.value) * 100).toString());
  formData.append("currency", els.payCurrency.value);
  formData.append("method", els.payMethod.value);
  formData.append("txnRef", els.payTxnRef.value.trim());
  formData.append("receivedOn", els.payReceivedOn.value);
  formData.append("verifiedInOwnAccount", "true");

  if (els.payScreenshot.files[0]) {
    formData.append("screenshot", els.payScreenshot.files[0]);
  }

  const submitBtn = els.paymentForm.querySelector('button[type="submit"]');
  const originalText = submitBtn.textContent;
  submitBtn.disabled = true;
  submitBtn.textContent = "Submitting...";

  try {
    const res = await api.upload("/api/account/payments/submit", formData);
    if (res.ok) {
      showToast("Payment submitted for verification", "success", "Success");
      els.paymentForm.reset();
      setDefaultDate();
      await loadInvoices();
      await loadPayments();
    } else {
      const data = await res.json();
      showToast(data.error || "Failed to submit payment", "danger");
    }
  } catch (err) {
    showToast("Network error. Please try again.", "danger");
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = originalText;
  }
}

async function saveBillingEmail() {
  try {
    const res = await api.put("/api/account/billing/settings", {
      billingEmail: els.billingEmail.value.trim(),
    });
    if (res.ok) {
      showToast("Billing email updated", "success");
    } else {
      showToast("Failed to update billing email", "danger");
    }
  } catch (err) {
    showToast("Network error", "danger");
  }
}

async function saveAutoRenew() {
  try {
    const res = await api.put("/api/account/billing/settings", {
      autoRenew: els.autoRenew.checked,
    });
    if (res.ok) {
      showToast(els.autoRenew.checked ? "Auto-renewal enabled" : "Auto-renewal disabled", "success");
    } else {
      showToast("Failed to update auto-renewal", "danger");
      els.autoRenew.checked = !els.autoRenew.checked; // Revert
    }
  } catch (err) {
    showToast("Network error", "danger");
    els.autoRenew.checked = !els.autoRenew.checked;
  }
}

async function downloadInvoicePDF(invoiceId) {
  try {
    window.open(`/api/account/invoices/${invoiceId}/pdf`, "_blank");
  } catch (err) {
    showToast("Failed to download PDF", "danger");
  }
}

// ============================================================================
// Pagination Helper
// ============================================================================

function renderPagination(container, totalItems, currentPage, onPageChange) {
  if (!container) return;

  const totalPages = Math.ceil(totalItems / state.pageSize);

  if (totalPages <= 1) {
    container.hidden = true;
    return;
  }

  container.hidden = false;
  let html = "";

  // Previous
  html += `<button class="btn btn-secondary btn-sm" ${currentPage === 1 ? "disabled" : ""} data-page="${currentPage - 1}">Previous</button>`;

  // Page numbers
  const maxPages = 5;
  let startPage = Math.max(1, currentPage - Math.floor(maxPages / 2));
  let endPage = Math.min(totalPages, startPage + maxPages - 1);

  if (endPage - startPage + 1 < maxPages) {
    startPage = Math.max(1, endPage - maxPages + 1);
  }

  if (startPage > 1) {
    html += `<button class="btn btn-secondary btn-sm" data-page="1">1</button>`;
    if (startPage > 2) html += `<span class="pagination-ellipsis">…</span>`;
  }

  for (let i = startPage; i <= endPage; i++) {
    html += `<button class="btn ${i === currentPage ? "btn-primary" : "btn-secondary"} btn-sm" data-page="${i}">${i}</button>`;
  }

  if (endPage < totalPages) {
    if (endPage < totalPages - 1) html += `<span class="pagination-ellipsis">…</span>`;
    html += `<button class="btn btn-secondary btn-sm" data-page="${totalPages}">${totalPages}</button>`;
  }

  // Next
  html += `<button class="btn btn-secondary btn-sm" ${currentPage === totalPages ? "disabled" : ""} data-page="${currentPage + 1}">Next</button>`;

  container.innerHTML = html;

  container.querySelectorAll("[data-page]").forEach(btn => {
    btn.addEventListener("click", () => {
      const page = parseInt(btn.dataset.page, 10);
      if (!isNaN(page) && page !== currentPage) onPageChange(page);
    });
  });
}

// ============================================================================
// Helpers
// ============================================================================

function getInvoiceStatusClass(status) {
  const map = { paid: "paid", pending: "pending", overdue: "overdue", draft: "draft", cancelled: "cancelled", partial: "partial" };
  return map[status] || "pending";
}

function formatInvoiceStatus(status) {
  const map = { paid: "Paid", pending: "Pending", overdue: "Overdue", draft: "Draft", cancelled: "Cancelled", partial: "Partial" };
  return map[status] || status;
}

function getPaymentStatusClass(status) {
  const map = { recorded: "paid", pending: "pending", voided: "cancelled", failed: "danger" };
  return map[status] || "pending";
}

function formatPaymentStatus(status) {
  const map = { recorded: "Recorded", pending: "Pending", voided: "Voided", failed: "Failed" };
  return map[status] || status;
}

function getMethodIcon(type) {
  const icons = {
    esewa: `<svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8z"/></svg>`,
    khalti: `<svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8z"/></svg>`,
    bank: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="5" width="20" height="14" rx="2"/><line x1="6" y1="9" x2="18" y2="9"/></svg>`,
    upi: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 8v8M8 12h8"/></svg>`,
    crypto: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 6v12M6 12h12"/></svg>`,
    other: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 12h6M12 9v6"/></svg>`,
  };
  return icons[type] || icons.other;
}

function formatCurrency(minor, currency) {
  const symbols = { NPR: "₨", INR: "₹", USD: "$" };
  const symbol = symbols[currency] || currency;
  return `${symbol}${(minor / 100).toLocaleString()}`;
}

function formatDate(iso) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function formatDateTime(iso) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function escapeHtml(str) {
  if (!str) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

// ============================================================================
// Init
// ============================================================================

document.addEventListener("DOMContentLoaded", init);