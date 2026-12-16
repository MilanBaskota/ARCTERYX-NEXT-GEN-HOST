/**
 * ARCTERYX | NEXT-GEN HOST — Customer Orders Page Script
 * Loads and renders order tracking with timeline view
 */

import { api } from "/js/api.js";
import { showToast } from "/js/toast.js";

// ============================================================================
// State
// ============================================================================

const state = {
  orders: [],
  currentPage: 1,
  pageSize: 10,
};

// ============================================================================
// DOM Elements
// ============================================================================

const els = {
  ordersList: document.getElementById("ordersList"),
  ordersPagination: document.getElementById("ordersPagination"),

  // Modal
  orderDetailBackdrop: document.getElementById("orderDetailBackdrop"),
  orderDetailModal: document.getElementById("orderDetailModal"),
  orderDetailBody: document.getElementById("orderDetailBody"),
  orderDetailClose: document.getElementById("orderDetailClose"),
  orderDetailCloseBtn: document.getElementById("orderDetailCloseBtn"),
};

// ============================================================================
// Init
// ============================================================================

async function init() {
  await loadOrders();
  setupModal();
}

async function loadOrders() {
  try {
    const res = await api.get("/api/account/orders");
    if (res.ok) {
      const data = await res.json();
      state.orders = data.orders || [];
      renderOrders();
    }
  } catch (err) {
    console.warn("Failed to load orders:", err);
    showToast("Failed to load orders", "danger");
  }
}

function setupModal() {
  const close = () => {
    els.orderDetailBackdrop.classList.remove("open");
    els.orderDetailModal.classList.remove("open");
    setTimeout(() => {
      els.orderDetailBackdrop.hidden = true;
      els.orderDetailModal.hidden = true;
    }, 200);
  };

  els.orderDetailClose?.addEventListener("click", close);
  els.orderDetailCloseBtn?.addEventListener("click", close);
  els.orderDetailBackdrop?.addEventListener("click", close);

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !els.orderDetailModal.hidden) close();
  });
}

// ============================================================================
// Renderers
// ============================================================================

function renderOrders() {
  if (!els.ordersList) return;

  const start = (state.currentPage - 1) * state.pageSize;
  const end = start + state.pageSize;
  const pageOrders = state.orders.slice(start, end);

  if (pageOrders.length === 0) {
    els.ordersList.innerHTML = `
      <div class="empty-state" style="padding: var(--space-12);">
        <svg class="empty-state-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
          <polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/>
        </svg>
        <h3 class="empty-state-title">No orders yet</h3>
        <p class="empty-state-text">Your server orders will appear here once you submit a request.</p>
        <a href="/plans.html" class="btn btn-primary" style="margin-top: var(--space-4);">Browse Plans</a>
      </div>
    `;
    els.ordersPagination.hidden = true;
    return;
  }

  els.ordersList.innerHTML = pageOrders.map(order => renderOrderCard(order)).join("");

  // Click handlers
  els.ordersList.querySelectorAll("[data-action='view']").forEach(btn => {
    btn.addEventListener("click", () => openOrderDetail(btn.dataset.orderId));
  });

  renderPagination();
}

function renderOrderCard(order) {
  const statusClass = getOrderStatusClass(order.status);
  const statusLabel = formatOrderStatus(order.status);

  // Build timeline steps based on order status
  const steps = buildTimelineSteps(order);

  return `
    <article class="order-card" data-order-id="${order.id}">
      <div class="order-header">
        <div>
          <div class="order-ref">${escapeHtml(order.reference)}</div>
          <div class="order-plan">${escapeHtml(order.planName)} • ${order.currency} ${formatPrice(order.quotedPrice)}</div>
        </div>
        <span class="status-badge status-${statusClass}">${statusLabel}</span>
      </div>
      <div class="order-body">
        <div class="order-timeline">
          ${steps.map((step, idx) => `
            <div class="timeline-item ${step.class}">
              <div class="timeline-marker">${step.icon}</div>
              <div class="timeline-content">
                <div class="timeline-label">${step.label}</div>
                <div class="timeline-time">${step.time}</div>
                ${step.details ? `<div class="timeline-details">${step.details}</div>` : ""}
              </div>
            </div>
          `).join("")}
        </div>
      </div>
      <div style="padding: var(--space-4) var(--space-5); border-top: 1px solid var(--color-border); background: var(--color-surface-alt); display: flex; justify-content: flex-end;">
        <button class="btn btn-secondary btn-sm" data-action="view" data-order-id="${order.id}">View Details</button>
      </div>
    </article>
  `;
}

function buildTimelineSteps(order) {
  const steps = [
    {
      key: "requested",
      label: "Request Submitted",
      icon: "✓",
      time: order.createdAt ? formatDateTime(order.createdAt) : "—",
      details: `Plan: ${order.planName}, Software: ${order.software}`,
    },
    {
      key: "payment",
      label: "Payment Pending",
      icon: "$",
      time: order.paymentReceivedAt ? formatDateTime(order.paymentReceivedAt) : "Waiting for payment",
      details: order.paymentReceivedAt ? `Received: ${formatCurrency(order.paidAmount || 0, order.currency)}` : "Submit payment confirmation in Billing",
    },
    {
      key: "verified",
      label: "Payment Verified",
      icon: "✓",
      time: order.paymentVerifiedAt ? formatDateTime(order.paymentVerifiedAt) : "Pending verification",
      details: order.paymentVerifiedAt ? "Verified by admin" : "Admin will verify within 24h",
    },
    {
      key: "provisioning",
      label: "Server Provisioning",
      icon: "⚙",
      time: order.provisioningAt ? formatDateTime(order.provisioningAt) : "Queued",
      details: order.provisioningAt ? "Setting up your server" : "Will begin after payment verification",
    },
    {
      key: "active",
      label: "Server Active",
      icon: "▶",
      time: order.activatedAt ? formatDateTime(order.activatedAt) : "Not yet active",
      details: order.activatedAt ? `Address: ${order.address || "—"}` : "You'll receive connection details",
    },
  ];

  // Determine current step based on order status
  const statusOrder = ["requested", "payment", "verified", "provisioning", "active"];
  const currentIndex = statusOrder.indexOf(order.status) !== -1 ? statusOrder.indexOf(order.status) : 0;

  return steps.map((step, idx) => ({
    ...step,
    class: idx < currentIndex ? "completed" : idx === currentIndex ? "current" : "pending",
  }));
}

async function openOrderDetail(orderId) {
  const order = state.orders.find(o => o.id === orderId);
  if (!order) return;

  const statusClass = getOrderStatusClass(order.status);
  const statusLabel = formatOrderStatus(order.status);

  els.orderDetailBody.innerHTML = `
    <div class="order-detail-header">
      <div>
        <div class="order-detail-ref">${escapeHtml(order.reference)}</div>
        <div class="order-detail-plan">${escapeHtml(order.planName)} • ${order.currency} ${formatPrice(order.quotedPrice)}</div>
      </div>
      <span class="status-badge status-${statusClass}">${statusLabel}</span>
    </div>

    <div class="order-detail-grid">
      <div class="order-detail-section">
        <h4>Order Information</h4>
        <div class="order-detail-field">
          <span class="order-detail-field-label">Reference</span>
          <span class="order-detail-field-value mono">${escapeHtml(order.reference)}</span>
        </div>
        <div class="order-detail-field">
          <span class="order-detail-field-label">Plan</span>
          <span class="order-detail-field-value">${escapeHtml(order.planName)}</span>
        </div>
        <div class="order-detail-field">
          <span class="order-detail-field-label">Software</span>
          <span class="order-detail-field-value">${escapeHtml(order.software)} ${order.softwareVersion ? `(${order.softwareVersion})` : ""}</span>
        </div>
        <div class="order-detail-field">
          <span class="order-detail-field-label">Server Name</span>
          <span class="order-detail-field-value">${escapeHtml(order.serverName || "—")}</span>
        </div>
        <div class="order-detail-field">
          <span class="order-detail-field-label">Status</span>
          <span class="order-detail-field-value"><span class="status-badge status-${statusClass}">${statusLabel}</span></span>
        </div>
        <div class="order-detail-field">
          <span class="order-detail-field-label">Submitted</span>
          <span class="order-detail-field-value">${formatDateTime(order.createdAt)}</span>
        </div>
      </div>

      <div class="order-detail-section">
        <h4>Billing</h4>
        <div class="order-detail-field">
          <span class="order-detail-field-label">Quoted Price</span>
          <span class="order-detail-field-value">${order.currency} ${formatPrice(order.quotedPrice)}</span>
        </div>
        <div class="order-detail-field">
          <span class="order-detail-field-label">Amount Paid</span>
          <span class="order-detail-field-value">${formatCurrency(order.paidAmount || 0, order.currency)}</span>
        </div>
        <div class="order-detail-field">
          <span class="order-detail-field-label">Balance Due</span>
          <span class="order-detail-field-value" style="color: ${(order.quotedPrice - (order.paidAmount || 0)) > 0 ? 'var(--color-danger)' : 'var(--color-success)'};">${formatCurrency(Math.max(0, order.quotedPrice - (order.paidAmount || 0)), order.currency)}</span>
        </div>
        <div class="order-detail-field">
          <span class="order-detail-field-label">Payment Status</span>
          <span class="order-detail-field-value">${order.paymentStatus || "Pending"}</span>
        </div>
        <div class="order-detail-field">
          <span class="order-detail-field-label">Payment Received</span>
          <span class="order-detail-field-value">${order.paymentReceivedAt ? formatDateTime(order.paymentReceivedAt) : "—"}</span>
        </div>
        <div class="order-detail-field">
          <span class="order-detail-field-label">Payment Verified</span>
          <span class="order-detail-field-value">${order.paymentVerifiedAt ? formatDateTime(order.paymentVerifiedAt) : "—"}</span>
        </div>
      </div>

      <div class="order-detail-section">
        <h4>Provisioning</h4>
        <div class="order-detail-field">
          <span class="order-detail-field-label">Provisioning Started</span>
          <span class="order-detail-field-value">${order.provisioningAt ? formatDateTime(order.provisioningAt) : "—"}</span>
        </div>
        <div class="order-detail-field">
          <span class="order-detail-field-label">Activated</span>
          <span class="order-detail-field-value">${order.activatedAt ? formatDateTime(order.activatedAt) : "—"}</span>
        </div>
        <div class="order-detail-field">
          <span class="order-detail-field-label">Server ID</span>
          <span class="order-detail-field-value mono">${escapeHtml(order.serverId || "—")}</span>
        </div>
        <div class="order-detail-field">
          <span class="order-detail-field-label">Panel Server ID</span>
          <span class="order-detail-field-value mono">${escapeHtml(order.panelServerId || "—")}</span>
        </div>
        <div class="order-detail-field">
          <span class="order-detail-field-label">Connection Address</span>
          <span class="order-detail-field-value mono">${escapeHtml(order.address || "—")}</span>
        </div>
        ${order.panelUrl ? `
        <div class="order-detail-field">
          <span class="order-detail-field-label">Game Panel</span>
          <span class="order-detail-field-value"><a href="${escapeHtml(order.panelUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-sm">Open Panel</a></span>
        </div>
        ` : ""}
      </div>

      ${order.notes ? `
      <div class="order-detail-section" style="grid-column: 1 / -1;">
        <h4>Notes</h4>
        <div class="order-detail-field">
          <span class="order-detail-field-value" style="white-space: pre-wrap;">${escapeHtml(order.notes)}</span>
        </div>
      </div>
      ` : ""}
    </div>
  `;

  els.orderDetailBackdrop.hidden = false;
  els.orderDetailModal.hidden = false;
  requestAnimationFrame(() => {
    els.orderDetailBackdrop.classList.add("open");
    els.orderDetailModal.classList.add("open");
  });
}

function renderPagination() {
  if (!els.ordersPagination) return;

  const totalPages = Math.ceil(state.orders.length / state.pageSize);
  if (totalPages <= 1) { els.ordersPagination.hidden = true; return; }

  els.ordersPagination.hidden = false;
  let html = `<button class="btn btn-secondary btn-sm" ${state.currentPage === 1 ? "disabled" : ""} data-page="${state.currentPage - 1}">Previous</button>`;

  const maxPages = 5;
  let startPage = Math.max(1, state.currentPage - Math.floor(maxPages / 2));
  let endPage = Math.min(totalPages, startPage + maxPages - 1);
  if (endPage - startPage + 1 < maxPages) startPage = Math.max(1, endPage - maxPages + 1);

  if (startPage > 1) { html += `<button class="btn btn-secondary btn-sm" data-page="1">1</button>`; if (startPage > 2) html += `<span class="pagination-ellipsis">…</span>`; }
  for (let i = startPage; i <= endPage; i++) { html += `<button class="btn ${i === state.currentPage ? "btn-primary" : "btn-secondary"} btn-sm" data-page="${i}">${i}</button>`; }
  if (endPage < totalPages) { if (endPage < totalPages - 1) html += `<span class="pagination-ellipsis">…</span>`; html += `<button class="btn btn-secondary btn-sm" data-page="${totalPages}">${totalPages}</button>`; }

  html += `<button class="btn btn-secondary btn-sm" ${state.currentPage === totalPages ? "disabled" : ""} data-page="${state.currentPage + 1}">Next</button>`;

  els.ordersPagination.innerHTML = html;
  els.ordersPagination.querySelectorAll("[data-page]").forEach(btn => {
    btn.addEventListener("click", () => {
      const page = parseInt(btn.dataset.page, 10);
      if (!isNaN(page) && page !== state.currentPage) {
        state.currentPage = page;
        renderOrders();
      }
    });
  });
}

// ============================================================================
// Helpers
// ============================================================================

function getOrderStatusClass(status) {
  const map = { requested: "pending", payment: "pending", verified: "info", provisioning: "info", active: "success", cancelled: "muted" };
  return map[status] || "pending";
}

function formatOrderStatus(status) {
  const map = { requested: "Request Submitted", payment: "Payment Pending", verified: "Payment Verified", provisioning: "Provisioning", active: "Active", cancelled: "Cancelled" };
  return map[status] || status;
}

function formatPrice(minor) {
  return (minor / 100).toFixed(2);
}

function formatCurrency(minor, currency) {
  const symbols = { NPR: "₨", INR: "₹", USD: "$" };
  const symbol = symbols[currency] || currency;
  return `${symbol}${(minor / 100).toLocaleString()}`;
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