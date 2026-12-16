/**
 * ARCTERYX | NEXT-GEN HOST — Customer Servers Page Script
 * Loads and renders server list with filtering, sorting, pagination, and detail modal
 */

import { api } from "/js/api.js";
import { showToast } from "/js/toast.js";

// ============================================================================
// State
// ============================================================================

const state = {
  servers: [],
  filteredServers: [],
  currentPage: 1,
  pageSize: 9,
  statusFilter: "",
  sortBy: "renewal",
};

// ============================================================================
// DOM Elements
// ============================================================================

const els = {
  serversGrid: document.getElementById("serversGrid"),
  noServersState: document.getElementById("noServersState"),
  statusFilter: document.getElementById("statusFilter"),
  sortFilter: document.getElementById("sortFilter"),
  pagination: document.getElementById("pagination"),
  prevPage: document.getElementById("prevPage"),
  nextPage: document.getElementById("nextPage"),
  pageInfo: document.getElementById("pageInfo"),
  serversBadge: document.getElementById("serversBadge"),
};

// ============================================================================
// Init
// ============================================================================

async function init() {
  await loadServers();
  setupFilters();
  renderAll();
}

async function loadServers() {
  try {
    const res = await api.get("/api/account/servers");
    if (res.ok) {
      const data = await res.json();
      state.servers = data.servers || [];
      applyFilters();
    }
  } catch (err) {
    console.warn("Failed to load servers:", err);
    showToast("Failed to load servers", "danger");
  }
}

function setupFilters() {
  els.statusFilter?.addEventListener("change", () => {
    state.statusFilter = els.statusFilter.value;
    state.currentPage = 1;
    applyFilters();
    renderAll();
  });

  els.sortFilter?.addEventListener("change", () => {
    state.sortBy = els.sortFilter.value;
    applyFilters();
    renderAll();
  });

  els.prevPage?.addEventListener("click", () => {
    if (state.currentPage > 1) {
      state.currentPage--;
      renderAll();
    }
  });

  els.nextPage?.addEventListener("click", () => {
    const totalPages = Math.ceil(state.filteredServers.length / state.pageSize);
    if (state.currentPage < totalPages) {
      state.currentPage++;
      renderAll();
    }
  });
}

function applyFilters() {
  let filtered = [...state.servers];

  // Status filter
  if (state.statusFilter) {
    filtered = filtered.filter(s => s.status === state.statusFilter);
  }

  // Sort
  filtered.sort((a, b) => {
    switch (state.sortBy) {
      case "name":
        return (a.name || "").localeCompare(b.name || "");
      case "created":
        return new Date(b.createdAt) - new Date(a.createdAt);
      case "renewal":
      default:
        const aDate = a.renewsOn ? new Date(a.renewsOn) : new Date(0);
        const bDate = b.renewsOn ? new Date(b.renewsOn) : new Date(0);
        return aDate - bDate;
    }
  });

  state.filteredServers = filtered;
}

function renderAll() {
  renderServersGrid();
  renderPagination();
  updateBadge();
}

function renderServersGrid() {
  if (!els.serversGrid) return;

  const start = (state.currentPage - 1) * state.pageSize;
  const end = start + state.pageSize;
  const pageServers = state.filteredServers.slice(start, end);

  if (pageServers.length === 0) {
    els.serversGrid.innerHTML = "";
    els.noServersState.hidden = false;
    return;
  }

  els.noServersState.hidden = true;
  els.serversGrid.innerHTML = pageServers.map(server => renderServerCard(server)).join("");

  // Add click handlers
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
          ${server.panelServerId ? `
          <div class="server-detail-row">
            <span class="server-detail-label">Panel ID</span>
            <span class="server-detail-value mono">${escapeHtml(server.panelServerId)}</span>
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

function renderPagination() {
  if (!els.pagination) return;

  const totalPages = Math.ceil(state.filteredServers.length / state.pageSize);

  if (totalPages <= 1) {
    els.pagination.hidden = true;
    return;
  }

  els.pagination.hidden = false;
  els.prevPage.disabled = state.currentPage === 1;
  els.nextPage.disabled = state.currentPage === totalPages;
  els.pageInfo.textContent = `Page ${state.currentPage} of ${totalPages} (${state.filteredServers.length} servers)`;
}

function updateBadge() {
  if (els.serversBadge) {
    const activeCount = state.servers.filter(s => s.status === "active").length;
    els.serversBadge.textContent = activeCount;
    els.serversBadge.hidden = activeCount === 0;
  }
}

// ============================================================================
// Actions
// ============================================================================

function handleServerAction(e) {
  const btn = e.currentTarget;
  const action = btn.dataset.action;
  const serverId = btn.dataset.serverId;

  switch (action) {
    case "panel":
      // Link handles itself
      break;
    case "details":
      openServerDetailModal(serverId);
      break;
    case "renew":
      window.location.href = `/account/billing.html?renew=${serverId}`;
      break;
  }
}

function openServerDetailModal(serverId) {
  const server = state.servers.find(s => s.id === serverId);
  if (!server) return;

  // Create modal
  const modalHtml = `
    <div class="modal-backdrop" id="serverDetailBackdrop"></div>
    <div class="modal server-detail-modal" id="serverDetailModal" role="dialog" aria-modal="true" aria-labelledby="serverDetailTitle">
      <div class="modal-header">
        <h3 class="modal-title" id="serverDetailTitle">Server Details</h3>
        <button class="modal-close" id="serverDetailClose" aria-label="Close">&times;</button>
      </div>
      <div class="modal-body">
        ${renderServerDetailContent(server)}
      </div>
      <div class="modal-footer">
        ${server.panelUrl ? `<a href="${escapeHtml(server.panelUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary">Open Game Panel</a>` : ""}
        <button class="btn btn-secondary" id="serverDetailCloseBtn">Close</button>
      </div>
    </div>
  `;

  document.body.insertAdjacentHTML("beforeend", modalHtml);

  const backdrop = document.getElementById("serverDetailBackdrop");
  const modal = document.getElementById("serverDetailModal");
  const closeBtn = document.getElementById("serverDetailClose");
  const closeBtn2 = document.getElementById("serverDetailCloseBtn");

  const close = () => {
    backdrop.remove();
    modal.remove();
  };

  backdrop.addEventListener("click", close);
  closeBtn.addEventListener("click", close);
  closeBtn2.addEventListener("click", close);

  // Tab switching
  modal.querySelectorAll(".server-detail-tab").forEach(tab => {
    tab.addEventListener("click", () => {
      modal.querySelectorAll(".server-detail-tab").forEach(t => t.classList.remove("active"));
      modal.querySelectorAll(".server-detail-panel").forEach(p => p.classList.remove("active"));
      tab.classList.add("active");
      document.getElementById(`panel-${tab.dataset.tab}`).classList.add("active");
    });
  });

  // Show with animation
  requestAnimationFrame(() => {
    backdrop.classList.add("open");
    modal.classList.add("open");
  });

  // Trap focus
  const focusable = modal.querySelectorAll('button, a, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
  const first = focusable[0];
  const last = focusable[focusable.length - 1];

  modal.addEventListener("keydown", e => {
    if (e.key === "Tab") {
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
    if (e.key === "Escape") close();
  });

  first?.focus();
}

function renderServerDetailContent(server) {
  const statusClass = getStatusClass(server.status);
  const statusLabel = formatStatus(server.status);
  const daysUntilRenewal = server.renewsOn ? getDaysUntil(server.renewsOn) : null;
  const renewalClass = daysUntilRenewal !== null && daysUntilRenewal <= 7 ? "warning" : (daysUntilRenewal !== null && daysUntilRenewal < 0 ? "danger" : "");
  const renewalText = daysUntilRenewal !== null
    ? (daysUntilRenewal < 0 ? `Overdue ${Math.abs(daysUntilRenewal)} days` : daysUntilRenewal === 0 ? "Due today" : `${daysUntilRenewal} days left`)
    : "Not set";

  const avatarLetter = (server.name || server.id || "S").charAt(0).toUpperCase();

  return `
    <div class="server-detail-header">
      <div class="server-detail-avatar">${avatarLetter}</div>
      <div class="server-detail-title">
        <h3>${escapeHtml(server.name || "Unnamed Server")}</h3>
        <div class="server-id">${escapeHtml(server.id)}</div>
      </div>
      <span class="status-badge status-${statusClass}">${statusLabel}</span>
    </div>

    <div class="server-detail-tabs" role="tablist">
      <button class="server-detail-tab active" data-tab="overview" role="tab" aria-selected="true">Overview</button>
      <button class="server-detail-tab" data-tab="specs" role="tab" aria-selected="false">Specifications</button>
      <button class="server-detail-tab" data-tab="billing" role="tab" aria-selected="false">Billing</button>
      <button class="server-detail-tab" data-tab="history" role="tab" aria-selected="false">History</button>
    </div>

    <div class="server-detail-panel active" id="panel-overview" role="tabpanel">
      <div class="detail-section">
        <h4>Server Information</h4>
        <div class="detail-grid">
          <div class="detail-field">
            <span class="detail-field-label">Plan</span>
            <span class="detail-field-value">${escapeHtml(server.planName || server.planId)}</span>
          </div>
          <div class="detail-field">
            <span class="detail-field-label">Software</span>
            <span class="detail-field-value">${escapeHtml(server.software)} ${server.softwareVersion ? `(${server.softwareVersion})` : ""}</span>
          </div>
          <div class="detail-field">
            <span class="detail-field-label">Server Name</span>
            <span class="detail-field-value">${escapeHtml(server.serverName || "—")}</span>
          </div>
          <div class="detail-field">
            <span class="detail-field-label">Status</span>
            <span class="detail-field-value"><span class="status-badge status-${statusClass}">${statusLabel}</span></span>
          </div>
          <div class="detail-field">
            <span class="detail-field-label">Renewal Date</span>
            <span class="detail-field-value ${renewalClass}">${server.renewsOn ? formatDate(server.renewsOn) : "—"} (${renewalText})</span>
          </div>
          <div class="detail-field">
            <span class="detail-field-label">Period Start</span>
            <span class="detail-field-value">${server.periodStart ? formatDate(server.periodStart) : "—"}</span>
          </div>
          ${server.address ? `
          <div class="detail-field" style="grid-column: 1 / -1;">
            <span class="detail-field-label">Connection Address</span>
            <span class="detail-field-value mono">${escapeHtml(server.address)}</span>
          </div>
          ` : ""}
          ${server.panelServerId ? `
          <div class="detail-field">
            <span class="detail-field-label">Panel Server ID</span>
            <span class="detail-field-value mono">${escapeHtml(server.panelServerId)}</span>
          </div>
          ` : ""}
          ${server.panelUrl ? `
          <div class="detail-field">
            <span class="detail-field-label">Game Panel</span>
            <span class="detail-field-value"><a href="${escapeHtml(server.panelUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-sm">Open Panel</a></span>
          </div>
          ` : ""}
        </div>
      </div>
    </div>

    <div class="server-detail-panel" id="panel-specs" role="tabpanel">
      <div class="detail-section">
        <h4>Resources</h4>
        <div class="detail-grid">
          <div class="detail-field">
            <span class="detail-field-label">RAM</span>
            <span class="detail-field-value">${formatRAM(server.ramMB)}</span>
          </div>
          <div class="detail-field">
            <span class="detail-field-label">Storage</span>
            <span class="detail-field-value">${server.diskGB} GB</span>
          </div>
          <div class="detail-field">
            <span class="detail-field-label">vCores</span>
            <span class="detail-field-value">${server.vcores}</span>
          </div>
        </div>
      </div>
      <div class="detail-section">
        <h4>Plan Details</h4>
        <div class="detail-grid">
          <div class="detail-field">
            <span class="detail-field-label">Plan ID</span>
            <span class="detail-field-value mono">${escapeHtml(server.planId)}</span>
          </div>
          <div class="detail-field">
            <span class="detail-field-label">Quoted Price</span>
            <span class="detail-field-value">${server.currency} ${formatPrice(server.quotedMinor)}</span>
          </div>
          <div class="detail-field">
            <span class="detail-field-label">Currency</span>
            <span class="detail-field-value">${server.currency}</span>
          </div>
        </div>
      </div>
    </div>

    <div class="server-detail-panel" id="panel-billing" role="tabpanel">
      <div class="detail-section">
        <h4>Billing Information</h4>
        <div class="detail-grid">
          <div class="detail-field">
            <span class="detail-field-label">Monthly Price</span>
            <span class="detail-field-value">${server.currency} ${formatPrice(server.quotedMinor)}</span>
          </div>
          <div class="detail-field">
            <span class="detail-field-label">Next Renewal</span>
            <span class="detail-field-value ${renewalClass}">${server.renewsOn ? formatDate(server.renewsOn) : "—"}</span>
          </div>
          <div class="detail-field">
            <span class="detail-field-label">Status</span>
            <span class="detail-field-value">${server.status === "active" ? "Active" : server.status === "suspended" ? "Suspended (overdue)" : "Terminated"}</span>
          </div>
        </div>
      </div>
      <div class="detail-section">
        <a href="/account/billing.html?server=${server.id}" class="btn btn-primary btn-sm">View Full Billing History</a>
      </div>
    </div>

    <div class="server-detail-panel" id="panel-history" role="tabpanel">
      <div class="detail-section">
        <h4>Status History</h4>
        <div class="history-list" id="historyList">
          ${renderHistory(server.history || [])}
        </div>
      </div>
    </div>
  `;
}

function renderHistory(history) {
  if (!history || history.length === 0) {
    return `<div class="empty-state" style="padding: var(--space-6);"><p class="empty-state-text">No history available</p></div>`;
  }

  return history.slice().reverse().map(entry => `
    <div class="history-item">
      <div class="history-time">${formatDateTime(entry.at)}</div>
      <div class="history-content">
        <div class="history-transition">
          <span class="history-from">${entry.from || "Created"}</span>
          <span class="history-arrow">→</span>
          <span class="history-to">${entry.to}</span>
        </div>
        ${entry.note ? `<div class="history-note">${escapeHtml(entry.note)}</div>` : ""}
        <div class="history-by">By ${escapeHtml(entry.by || "System")}</div>
      </div>
    </div>
  `).join("");
}

// ============================================================================
// Helpers
// ============================================================================

function getStatusClass(status) {
  const map = { active: "active", suspended: "suspended", terminated: "terminated", pending: "pending", provisioning: "pending" };
  return map[status] || "pending";
}

function formatStatus(status) {
  return status.charAt(0).toUpperCase() + status.slice(1);
}

function getDaysUntil(dateStr) {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const target = new Date(dateStr); target.setHours(0, 0, 0, 0);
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