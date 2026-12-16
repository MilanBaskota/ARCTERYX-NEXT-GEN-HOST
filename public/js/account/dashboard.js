/**
 * ARCTERYX | NEXT-GEN HOST — Customer Dashboard Page Script
 * Loads and renders dashboard data: stats, servers, requests, billing, announcements
 */

import { api } from "/js/api.js";
import { showToast } from "/js/toast.js";

// ============================================================================
// State
// ============================================================================

const state = {
  stats: null,
  servers: [],
  requests: [],
  billing: null,
  announcements: [],
};

// ============================================================================
// DOM Elements
// ============================================================================

const els = {
  statsGrid: document.getElementById("statsGrid"),
  serversGrid: document.getElementById("serversGrid"),
  noServersState: document.getElementById("noServersState"),
  recentRequestsList: document.getElementById("recentRequestsList"),
  billingSummary: document.getElementById("billingSummary"),
  announcementsBanner: document.getElementById("announcementsBanner"),
  serversBadge: document.getElementById("serversBadge"),
  billingBadge: document.getElementById("billingBadge"),
  supportBadge: document.getElementById("supportBadge"),
};

// ============================================================================
// Init
// ============================================================================

async function init() {
  await Promise.all([
    loadStats(),
    loadServers(),
    loadRequests(),
    loadBilling(),
    loadAnnouncements(),
  ]);

  renderAll();
}

async function loadStats() {
  try {
    const res = await api.get("/api/account/stats");
    if (res.ok) state.stats = await res.json();
  } catch (err) {
    console.warn("Failed to load stats:", err);
  }
}

async function loadServers() {
  try {
    const res = await api.get("/api/account/servers");
    if (res.ok) {
      const data = await res.json();
      state.servers = data.servers || [];
    }
  } catch (err) {
    console.warn("Failed to load servers:", err);
  }
}

async function loadRequests() {
  try {
    const res = await api.get("/api/account/requests?limit=5");
    if (res.ok) {
      const data = await res.json();
      state.requests = data.requests || [];
    }
  } catch (err) {
    console.warn("Failed to load requests:", err);
  }
}

async function loadBilling() {
  try {
    const res = await api.get("/api/account/billing/summary");
    if (res.ok) state.billing = await res.json();
  } catch (err) {
    console.warn("Failed to load billing:", err);
  }
}

async function loadAnnouncements() {
  try {
    const res = await api.get("/api/announcements?active=true&limit=3");
    if (res.ok) {
      const data = await res.json();
      state.announcements = data.announcements || [];
    }
  } catch (err) {
    console.warn("Failed to load announcements:", err);
  }
}

function renderAll() {
  renderStats();
  renderServers();
  renderRequests();
  renderBilling();
  renderAnnouncements();
  updateBadges();
}

// ============================================================================
// Renderers
// ============================================================================

function renderStats() {
  const s = state.stats;
  if (!s || !els.statsGrid) return;

  const cards = [
    {
      label: "Active Servers",
      value: s.activeServers ?? 0,
      icon: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="2" width="20" height="8" rx="2"/><rect x="2" y="14" width="20" height="8" rx="2"/></svg>`,
      trend: s.serverTrend,
      class: "",
    },
    {
      label: "Pending Renewals",
      value: s.pendingRenewals ?? 0,
      icon: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/></svg>`,
      trend: s.renewalTrend,
      class: "warning",
    },
    {
      label: "Open Tickets",
      value: s.openTickets ?? 0,
      icon: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>`,
      trend: s.ticketTrend,
      class: "info",
    },
    {
      label: "Unpaid Invoices",
      value: s.unpaidInvoices ?? 0,
      icon: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>`,
      trend: s.invoiceTrend,
      class: "danger",
    },
  ];

  els.statsGrid.innerHTML = cards.map(c => `
    <article class="stat-card ${c.class}">
      <div class="stat-header">
        <div class="stat-icon">${c.icon}</div>
        ${c.trend ? `<span class="stat-trend ${c.trend.direction}">${c.trend.value > 0 ? "+" : ""}${c.trend.value}%</span>` : ""}
      </div>
      <div class="stat-body">
        <span class="stat-value">${formatNumber(c.value)}</span>
        <span class="stat-label">${c.label}</span>
      </div>
    </article>
  `).join("");
}

function renderServers() {
  if (!els.serversGrid) return;

  if (state.servers.length === 0) {
    els.serversGrid.innerHTML = "";
    els.noServersState.hidden = false;
    return;
  }

  els.noServersState.hidden = true;
  els.serversGrid.innerHTML = state.servers.slice(0, 3).map(server => renderServerCard(server)).join("");

  // Add click handlers for action buttons
  els.serversGrid.querySelectorAll("[data-action]").forEach(btn => {
    btn.addEventListener("click", handleServerAction);
  });
}

function renderServerCard(server) {
  const statusClass = getStatusClass(server.status);
  const statusLabel = formatStatus(server.status);
  const daysUntilRenewal = server.renewsOn ? getDaysUntil(server.renewsOn) : null;
  const renewalClass = daysUntilRenewal !== null && daysUntilRenewal <= 7 ? "warning" : (daysUntilRenewal !== null && daysUntilRenewal < 0 ? "danger" : "");
  const renewalText = daysUntilRenewal !== null
    ? (daysUntilRenewal < 0 ? `Overdue ${Math.abs(daysUntilRenewal)}d` : daysUntilRenewal === 0 ? "Due today" : `${daysUntilRenewal}d left`)
    : "—";

  const avatarLetter = (server.name || server.id || "S").charAt(0).toUpperCase();

  return `
    <article class="server-card" data-server-id="${server.id}">
      <div class="server-card-header">
        <div class="server-name-row">
          <div class="server-avatar">${avatarLetter}</div>
          <div class="server-info">
            <div class="server-display-name">${escapeHtml(server.name || "Unnamed Server")}</div>
            <div class="server-id">${escapeHtml(server.id)}</div>
          </div>
        </div>
        <span class="status-badge status-${statusClass}">${statusLabel}</span>
      </div>
      <div class="server-card-body">
        <div class="server-specs">
          <div class="server-spec">
            <span class="server-spec-label">RAM</span>
            <span class="server-spec-value">${formatRAM(server.ramMB)}</span>
          </div>
          <div class="server-spec">
            <span class="server-spec-label">Storage</span>
            <span class="server-spec-value">${server.diskGB} GB</span>
          </div>
          <div class="server-spec">
            <span class="server-spec-label">vCores</span>
            <span class="server-spec-value">${server.vcores}</span>
          </div>
        </div>
        <div class="server-details">
          <div class="server-detail-row">
            <span class="server-detail-label">Plan</span>
            <span class="server-detail-value">${escapeHtml(server.planName || server.planId)}</span>
          </div>
          <div class="server-detail-row">
            <span class="server-detail-label">Software</span>
            <span class="server-detail-value">${escapeHtml(server.software)} ${server.softwareVersion ? `(${server.softwareVersion})` : ""}</span>
          </div>
          <div class="server-detail-row">
            <span class="server-detail-label">Renewal</span>
            <span class="server-detail-value ${renewalClass}">${renewalText}</span>
          </div>
          ${server.address ? `
          <div class="server-detail-row">
            <span class="server-detail-label">Address</span>
            <span class="server-detail-value mono">${escapeHtml(server.address)}</span>
          </div>
          ` : ""}
        </div>
      </div>
      <div class="server-card-footer">
        ${server.panelUrl ? `
        <a href="${escapeHtml(server.panelUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-sm" data-action="panel" data-server-id="${server.id}">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="2" y="2" width="20" height="8" rx="2"/><rect x="2" y="14" width="20" height="8" rx="2"/></svg>
          Game Panel
        </a>
        ` : `
        <button class="btn btn-secondary btn-sm" disabled>Panel N/A</button>
        `}
        <button class="btn btn-secondary btn-sm" data-action="details" data-server-id="${server.id}">Details</button>
        <button class="btn btn-ghost btn-sm" data-action="renew" data-server-id="${server.id}">Renew</button>
      </div>
    </article>
  `;
}

function renderRequests() {
  if (!els.recentRequestsList) return;

  if (state.requests.length === 0) {
    els.recentRequestsList.innerHTML = `
      <div class="empty-state" style="padding: var(--space-6);">
        <p class="empty-state-text">No requests yet</p>
        <a href="/plans.html" class="btn btn-primary btn-sm" style="margin-top: var(--space-3);">Order a Server</a>
      </div>
    `;
    return;
  }

  els.recentRequestsList.innerHTML = state.requests.map(req => `
    <div class="request-item">
      <div class="request-main">
        <span class="request-ref">${escapeHtml(req.reference)}</span>
        <span class="request-plan">${escapeHtml(req.planName)} • ${req.currency} ${formatPrice(req.quotedPrice)}</span>
      </div>
      <span class="status-badge status-${getRequestStatusClass(req.status)}">${formatRequestStatus(req.status)}</span>
    </div>
  `).join("");
}

function renderBilling() {
  if (!els.billingSummary) return;

  const b = state.billing;
  if (!b) {
    els.billingSummary.innerHTML = `
      <div class="empty-state" style="padding: var(--space-6);">
        <p class="empty-state-text">Unable to load billing summary</p>
      </div>
    `;
    return;
  }

  const items = [];

  if (b.nextInvoice) {
    items.push({
      label: `Invoice ${b.nextInvoice.number}`,
      meta: `Due ${formatDate(b.nextInvoice.dueDate)}`,
      amount: formatCurrency(b.nextInvoice.amountMinor, b.nextInvoice.currency),
      amountClass: "due",
    });
  }

  if (b.unpaidInvoices && b.unpaidInvoices.length > 0) {
    b.unpaidInvoices.slice(0, 2).forEach(inv => {
      items.push({
        label: `Invoice ${inv.number}`,
        meta: `Due ${formatDate(inv.dueDate)}`,
        amount: formatCurrency(inv.amountMinor, inv.currency),
        amountClass: "due",
      });
    });
  }

  if (b.recentPayments && b.recentPayments.length > 0) {
    b.recentPayments.slice(0, 2).forEach(pay => {
      items.push({
        label: `Payment ${pay.id}`,
        meta: `${pay.method} • ${formatDate(pay.receivedOn)}`,
        amount: formatCurrency(pay.amountMinor, pay.currency),
        amountClass: "paid",
      });
    });
  }

  if (items.length === 0) {
    els.billingSummary.innerHTML = `
      <div class="empty-state" style="padding: var(--space-6);">
        <p class="empty-state-text">No billing activity yet</p>
        <a href="/account/billing.html" class="btn btn-primary btn-sm" style="margin-top: var(--space-3);">View Billing</a>
      </div>
    `;
    return;
  }

  els.billingSummary.innerHTML = items.map(item => `
    <div class="billing-item">
      <div class="billing-info">
        <span class="billing-label">${escapeHtml(item.label)}</span>
        <span class="billing-meta">${escapeHtml(item.meta)}</span>
      </div>
      <span class="billing-amount ${item.amountClass}">${item.amount}</span>
    </div>
  `).join("");
}

function renderAnnouncements() {
  if (!els.announcementsBanner) return;

  if (state.announcements.length === 0) {
    els.announcementsBanner.hidden = true;
    return;
  }

  // Show only the first unread announcement, or the latest
  const announcement = state.announcements[0];
  els.announcementsBanner.hidden = false;
  els.announcementsBanner.innerHTML = `
    <div class="announcement-item">
      <div class="announcement-icon">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/></svg>
      </div>
      <div class="announcement-content">
        <p class="announcement-title">${escapeHtml(announcement.title)}</p>
        <p class="announcement-message">${escapeHtml(announcement.message)}</p>
      </div>
      ${announcement.link ? `<a href="${escapeHtml(announcement.link)}" class="btn btn-ghost btn-sm" style="flex-shrink: 0;">Read More</a>` : ""}
      <button class="announcement-dismiss" aria-label="Dismiss announcement" data-announcement-id="${announcement.id}">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
      </button>
    </div>
  `;

  els.announcementsBanner.querySelector(".announcement-dismiss")?.addEventListener("click", async (e) => {
    const id = e.currentTarget.dataset.announcementId;
    await dismissAnnouncement(id);
    els.announcementsBanner.hidden = true;
  });
}

function updateBadges() {
  const s = state.stats;
  if (!s) return;

  if (els.serversBadge) {
    els.serversBadge.textContent = s.activeServers || 0;
    els.serversBadge.hidden = !s.activeServers;
  }
  if (els.billingBadge) {
    els.billingBadge.textContent = s.unpaidInvoices || 0;
    els.billingBadge.hidden = !s.unpaidInvoices;
  }
  if (els.supportBadge) {
    els.supportBadge.textContent = s.openTickets || 0;
    els.supportBadge.hidden = !s.openTickets;
  }
}

// ============================================================================
// Actions
// ============================================================================

async function handleServerAction(e) {
  const btn = e.currentTarget;
  const action = btn.dataset.action;
  const serverId = btn.dataset.serverId;

  switch (action) {
    case "panel":
      // Link handles itself
      break;
    case "details":
      window.location.href = `/account/servers.html?id=${serverId}`;
      break;
    case "renew":
      window.location.href = `/account/billing.html?renew=${serverId}`;
      break;
  }
}

async function dismissAnnouncement(id) {
  try {
    await api.post(`/api/announcements/${id}/dismiss`);
  } catch (err) {
    console.warn("Failed to dismiss announcement:", err);
  }
}

// ============================================================================
// Helpers
// ============================================================================

function getStatusClass(status) {
  const map = {
    active: "active",
    suspended: "suspended",
    terminated: "terminated",
    pending: "pending",
    provisioning: "pending",
  };
  return map[status] || "pending";
}

function formatStatus(status) {
  return status.charAt(0).toUpperCase() + status.slice(1);
}

function getRequestStatusClass(status) {
  const map = {
    pending: "pending",
    approved: "success",
    rejected: "danger",
    cancelled: "muted",
    completed: "success",
  };
  return map[status] || "pending";
}

function formatRequestStatus(status) {
  const map = {
    pending: "Pending",
    approved: "Approved",
    rejected: "Rejected",
    cancelled: "Cancelled",
    completed: "Completed",
  };
  return map[status] || status;
}

function getDaysUntil(dateStr) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(dateStr);
  target.setHours(0, 0, 0, 0);
  const diffMs = target - today;
  return Math.ceil(diffMs / (1000 * 60 * 60 * 24));
}

function formatRAM(mb) {
  if (mb >= 1024) return `${(mb / 1024).toFixed(mb % 1024 === 0 ? 0 : 1)} GB`;
  return `${mb} MB`;
}

function formatPrice(minor) {
  return (minor / 100).toFixed(2);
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

function formatNumber(num) {
  if (num >= 1000000) return (num / 1000000).toFixed(1) + "M";
  if (num >= 1000) return (num / 1000).toFixed(1) + "K";
  return String(num);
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