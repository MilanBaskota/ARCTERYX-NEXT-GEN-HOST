/**
 * ARCTERYX | NEXT-GEN HOST — Admin Dashboard Page Script
 * Loads and renders dashboard stats, recent items, quick actions, health checks
 */

import { api, showToast, loadBadges } from "/admin/js/layout.js";

// ============================================================================
// State
// ============================================================================

const state = {
  stats: null,
  recentMessages: [],
  recentRequests: [],
  recentPayments: [],
  health: null,
};

// ============================================================================
// DOM Elements
// ============================================================================

const els = {
  statCardsGrid: document.getElementById("statCardsGrid"),
  attentionStrip: document.getElementById("attentionStrip"),
  attentionList: document.getElementById("attentionList"),
  recentMessagesPanel: document.getElementById("recentMessagesPanel"),
  recentMessagesList: document.getElementById("recentMessagesList"),
  recentRequestsPanel: document.getElementById("recentRequestsPanel"),
  recentRequestsList: document.getElementById("recentRequestsList"),
  recentPaymentsPanel: document.getElementById("recentPaymentsPanel"),
  recentPaymentsList: document.getElementById("recentPaymentsList"),
  quickActionsList: document.getElementById("quickActionsList"),
  healthCard: document.getElementById("healthCard"),
  healthSummaryList: document.getElementById("healthSummaryList"),
  lastUpdatedText: document.getElementById("lastUpdatedText"),
  refreshDashboardBtn: document.getElementById("refreshDashboardBtn"),
  retryDashboardBtn: document.getElementById("retryDashboardBtn"),
  dashboardErrorBox: document.getElementById("dashboardErrorBox"),
  dashboardErrorText: document.getElementById("dashboardErrorText"),
};

// ============================================================================
// Init
// ============================================================================

async function init() {
  els.refreshDashboardBtn?.addEventListener("click", loadDashboard);
  els.retryDashboardBtn?.addEventListener("click", loadDashboard);
  await loadDashboard();
}

async function loadDashboard() {
  showLoading(true);
  hideError();

  try {
    await Promise.all([
      loadStats(),
      loadRecentMessages(),
      loadRecentRequests(),
      loadRecentPayments(),
      loadHealth(),
    ]);
    renderAll();
    updateLastUpdated();
  } catch (err) {
    console.error("Dashboard load failed:", err);
    showError("Failed to load dashboard. Please try again.");
  } finally {
    showLoading(false);
  }
}

function showLoading(show) {
  // Could add loading skeletons here
}

function showError(message) {
  if (els.dashboardErrorBox) {
    els.dashboardErrorText.textContent = message;
    els.dashboardErrorBox.hidden = false;
  }
}

function hideError() {
  if (els.dashboardErrorBox) els.dashboardErrorBox.hidden = true;
}

function updateLastUpdated() {
  if (els.lastUpdatedText) {
    els.lastUpdatedText.textContent = `Last updated: ${new Date().toLocaleTimeString()}`;
  }
}

// ============================================================================
// Data Loading
// ============================================================================

async function loadStats() {
  try {
    const res = await api.get("/api/admin/dashboard/stats");
    if (res.ok) state.stats = await res.json();
  } catch (err) {
    console.warn("Failed to load stats:", err);
  }
}

async function loadRecentMessages() {
  try {
    const res = await api.get("/api/admin/messages?limit=5&status=unread");
    if (res.ok) {
      const data = await res.json();
      state.recentMessages = data.messages || [];
    }
  } catch (err) {
    console.warn("Failed to load recent messages:", err);
  }
}

async function loadRecentRequests() {
  try {
    const res = await api.get("/api/admin/requests?limit=5&status=pending");
    if (res.ok) {
      const data = await res.json();
      state.recentRequests = data.requests || [];
    }
  } catch (err) {
    console.warn("Failed to load recent requests:", err);
  }
}

async function loadRecentPayments() {
  try {
    const res = await api.get("/api/admin/payments?limit=5&status=pending");
    if (res.ok) {
      const data = await res.json();
      state.recentPayments = data.payments || [];
    }
  } catch (err) {
    console.warn("Failed to load recent payments:", err);
  }
}

async function loadHealth() {
  try {
    const res = await api.get("/api/admin/health");
    if (res.ok) state.health = await res.json();
  } catch (err) {
    console.warn("Failed to load health:", err);
  }
}

// ============================================================================
// Renderers
// ============================================================================

function renderAll() {
  renderStats();
  renderAttentionStrip();
  renderRecentMessages();
  renderRecentRequests();
  renderRecentPayments();
  renderQuickActions();
  renderHealth();
  loadBadges(); // Update sidebar badges
}

function renderStats() {
  const s = state.stats;
  if (!s || !els.statCardsGrid) return;

  const cards = [
    {
      label: "Total Customers",
      value: s.totalCustomers ?? 0,
      icon: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/></svg>`,
      trend: s.customerTrend,
      class: "",
    },
    {
      label: "Active Servers",
      value: s.activeServers ?? 0,
      icon: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="2" width="20" height="8" rx="2"/><rect x="2" y="14" width="20" height="8" rx="2"/></svg>`,
      trend: s.serverTrend,
      class: "success",
    },
    {
      label: "Pending Requests",
      value: s.pendingRequests ?? 0,
      icon: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/></svg>`,
      trend: s.requestTrend,
      class: "info",
    },
    {
      label: "Open Tickets",
      value: s.openTickets ?? 0,
      icon: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>`,
      trend: s.ticketTrend,
      class: "danger",
    },
    {
      label: "Pending Payments",
      value: s.pendingPayments ?? 0,
      icon: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>`,
      trend: s.paymentTrend,
      class: "warning",
    },
    {
      label: "Due Renewals",
      value: s.dueRenewals ?? 0,
      icon: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/></svg>`,
      trend: s.renewalTrend,
      class: "warning",
    },
    {
      label: "Monthly Revenue (NPR)",
      value: s.monthlyRevenueNPR ?? 0,
      icon: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>`,
      trend: s.revenueTrendNPR,
      class: "success",
    },
    {
      label: "Monthly Revenue (INR)",
      value: s.monthlyRevenueINR ?? 0,
      icon: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>`,
      trend: s.revenueTrendINR,
      class: "success",
    },
  ];

  els.statCardsGrid.innerHTML = cards.map(c => `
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

function renderAttentionStrip() {
  if (!els.attentionStrip || !els.attentionList) return;

  const items = [];
  const s = state.stats;

  if (s && s.dueRenewals > 0) {
    items.push({ label: `${s.dueRenewals} server${s.dueRenewals !== 1 ? "s" : ""} due for renewal`, badge: "warning", badgeText: "Renewals", link: "/admin/renewals.html" });
  }
  if (s && s.overdueRenewals > 0) {
    items.push({ label: `${s.overdueRenewals} server${s.overdueRenewals !== 1 ? "s" : ""} overdue`, badge: "danger", badgeText: "Overdue", link: "/admin/renewals.html" });
  }
  if (s && s.pendingPayments > 0) {
    items.push({ label: `${s.pendingPayments} payment${s.pendingPayments !== 1 ? "s" : ""} awaiting verification`, badge: "warning", badgeText: "Payments", link: "/admin/payments.html" });
  }
  if (s && s.openTickets > 0) {
    items.push({ label: `${s.openTickets} open support ticket${s.openTickets !== 1 ? "s" : ""}`, badge: "info", badgeText: "Tickets", link: "/admin/tickets.html" });
  }
  if (s && s.pendingRequests > 0) {
    items.push({ label: `${s.pendingRequests} pending server request${s.pendingRequests !== 1 ? "s" : ""}`, badge: "info", badgeText: "Requests", link: "/admin/requests.html" });
  }

  if (items.length === 0) {
    els.attentionStrip.hidden = true;
    return;
  }

  els.attentionStrip.hidden = false;
  els.attentionList.innerHTML = items.map(item => `
    <a href="${item.link}" class="attention-item">
      <span class="badge badge-${item.badge}">${item.badgeText}</span>
      <span>${escapeHtml(item.label)}</span>
    </a>
  `).join("");
}

function renderRecentMessages() {
  if (!els.recentMessagesPanel || !els.recentMessagesList) return;

  if (state.recentMessages.length === 0) {
    els.recentMessagesPanel.hidden = true;
    return;
  }

  els.recentMessagesPanel.hidden = false;
  els.recentMessagesList.innerHTML = state.recentMessages.map(msg => `
    <div class="recent-item">
      <div class="recent-info">
        <span class="recent-title">${escapeHtml(msg.subject || "No subject")}</span>
        <div class="recent-meta">
          <span class="badge badge-info">${escapeHtml(msg.department || "General")}</span>
          <span class="mono">${escapeHtml(msg.customerEmail || "Unknown")}</span>
          <span>${formatRelativeTime(msg.createdAt)}</span>
        </div>
      </div>
      <div class="recent-actions">
        <a href="/admin/messages.html?id=${msg.id}" class="btn btn-secondary btn-sm">View</a>
      </div>
    </div>
  `).join("");
}

function renderRecentRequests() {
  if (!els.recentRequestsPanel || !els.recentRequestsList) return;

  if (state.recentRequests.length === 0) {
    els.recentRequestsPanel.hidden = true;
    return;
  }

  els.recentRequestsPanel.hidden = false;
  els.recentRequestsList.innerHTML = state.recentRequests.map(req => `
    <div class="recent-item">
      <div class="recent-info">
        <span class="recent-title">${escapeHtml(req.reference)} — ${escapeHtml(req.planName)}</span>
        <div class="recent-meta">
          <span class="mono">${escapeHtml(req.contact)}</span>
          <span>${escapeHtml(req.currency)} ${formatPrice(req.quotedPrice)}</span>
          <span>${formatRelativeTime(req.createdAt)}</span>
        </div>
      </div>
      <div class="recent-actions">
        <a href="/admin/requests.html?id=${req.id}" class="btn btn-secondary btn-sm">Review</a>
      </div>
    </div>
  `).join("");
}

function renderRecentPayments() {
  if (!els.recentPaymentsPanel || !els.recentPaymentsList) return;

  if (state.recentPayments.length === 0) {
    els.recentPaymentsPanel.hidden = true;
    return;
  }

  els.recentPaymentsPanel.hidden = false;
  els.recentPaymentsList.innerHTML = state.recentPayments.map(pay => `
    <div class="recent-item">
      <div class="recent-info">
        <span class="recent-title">${escapeHtml(pay.id)} — ${formatCurrency(pay.amountMinor, pay.currency)}</span>
        <div class="recent-meta">
          <span>${escapeHtml(pay.method)}</span>
          <span class="mono">${escapeHtml(pay.requestReference || "—")}</span>
          <span>${formatRelativeTime(pay.createdAt)}</span>
        </div>
      </div>
      <div class="recent-actions">
        <a href="/admin/payments.html?id=${pay.id}" class="btn btn-secondary btn-sm">Verify</a>
      </div>
    </div>
  `).join("");
}

function renderQuickActions() {
  if (!els.quickActionsList) return;

  const actions = [
    { label: "Create Customer", icon: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><line x1="19" y1="8" x2="19" y2="14"/><line x1="22" y1="11" x2="16" y2="11"/></svg>`, url: "/admin/customers.html?new=1", class: "" },
    { label: "Create Server", icon: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="2" width="20" height="8" rx="2"/><rect x="2" y="14" width="20" height="8" rx="2"/><line x1="12" y1="6" x2="12" y2="10"/><line x1="12" y1="18" x2="12" y2="22"/></svg>`, url: "/admin/servers.html?new=1", class: "" },
    { label: "Record Payment", icon: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/><line x1="12" y1="8" x2="12" y2="12"/></svg>`, url: "/admin/payments.html?new=1", class: "" },
    { label: "Send Announcement", icon: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><line x1="12" y1="8" x2="12" y2="12"/></svg>`, url: "/admin/content.html?announcement=1", class: "" },
    { label: "Check Capacity", icon: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="2" width="20" height="8" rx="2"/><rect x="2" y="14" width="20" height="8" rx="2"/></svg>`, url: "/admin/capacity.html", class: "" },
    { label: "Run Backup", icon: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 21v-2a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v2"/><circle cx="8.5" cy="17.5" r="1.5"/></svg>`, url: "/admin/backup.html?run=1", class: "warning" },
    { label: "View Audit Log", icon: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/></svg>`, url: "/admin/audit.html", class: "info" },
  ];

  els.quickActionsList.innerHTML = actions.map(action => `
    <button class="quick-action-btn ${action.class}" onclick="window.location.href='${action.url}'">
      <div class="action-icon">${action.icon}</div>
      <span>${action.label}</span>
    </button>
  `).join("");
}

function renderHealth() {
  if (!els.healthCard || !els.healthSummaryList || !state.health) return;

  const h = state.health;
  const checks = [
    { key: "database", label: "Database Connection", ok: h.database },
    { key: "diskSpace", label: "Disk Space", ok: h.diskSpace },
    { key: "backupAge", label: "Recent Backup", ok: h.backupAge },
    { key: "turnstile", label: "Turnstile Config", ok: h.turnstile },
    { key: "discordWebhook", label: "Discord Webhook", ok: h.discordWebhook },
    { key: "smtp", label: "SMTP Config", ok: h.smtp },
  ];

  const hasIssues = checks.some(c => !c.ok);

  if (!hasIssues) {
    els.healthCard.hidden = true;
    return;
  }

  els.healthCard.hidden = false;
  els.healthSummaryList.innerHTML = checks.map(check => `
    <div class="health-item ${check.ok ? "ok" : "error"}">
      <span class="health-label">${escapeHtml(check.label)}</span>
      <span class="health-value">${check.ok ? "OK" : "Needs Attention"}</span>
    </div>
  `).join("");
}

// ============================================================================
// Helpers
// ============================================================================

function formatNumber(num) {
  if (num >= 1000000) return (num / 1000000).toFixed(1) + "M";
  if (num >= 1000) return (num / 1000).toFixed(1) + "K";
  return String(num);
}

function formatPrice(minor) {
  return (minor / 100).toFixed(2);
}

function formatCurrency(minor, currency) {
  const symbols = { NPR: "₨", INR: "₹", USD: "$" };
  const symbol = symbols[currency] || currency;
  return `${symbol}${(minor / 100).toLocaleString()}`;
}

function formatRelativeTime(iso) {
  const date = new Date(iso);
  const now = new Date();
  const diffMs = now - date;
  const diffSec = Math.floor(diffMs / 1000);
  const diffMin = Math.floor(diffSec / 60);
  const diffHour = Math.floor(diffMin / 60);
  const diffDay = Math.floor(diffHour / 24);

  if (diffSec < 60) return "Just now";
  if (diffMin < 60) return `${diffMin}m ago`;
  if (diffHour < 24) return `${diffHour}h ago`;
  if (diffDay < 7) return `${diffDay}d ago`;
  return date.toLocaleDateString();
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