/**
 * ARCTERYX | NEXT-GEN HOST — Customer Support Page Script
 * Handles ticket listing, creation, detail view, and replies
 */

import { api } from "/js/api.js";
import { showToast } from "/js/toast.js";

// ============================================================================
// State
// ============================================================================

const state = {
  tickets: [],
  servers: [],
  currentPage: 1,
  pageSize: 10,
  currentTicketId: null,
};

// ============================================================================
// DOM Elements
// ============================================================================

const els = {
  // Tabs
  supportTabs: document.getElementById("supportTabs"),

  // My Tickets
  ticketsBody: document.getElementById("ticketsBody"),
  ticketsPagination: document.getElementById("ticketsPagination"),

  // New Ticket Form (inline)
  ticketForm: document.getElementById("ticketForm"),
  ticketDepartment: document.getElementById("ticketDepartment"),
  ticketPriority: document.getElementById("ticketPriority"),
  ticketSubject: document.getElementById("ticketSubject"),
  ticketServer: document.getElementById("ticketServer"),
  ticketMessage: document.getElementById("ticketMessage"),
  ticketAttachments: document.getElementById("ticketAttachments"),

  // Modals
  ticketDetailBackdrop: document.getElementById("ticketDetailBackdrop"),
  ticketDetailModal: document.getElementById("ticketDetailModal"),
  ticketDetailBody: document.getElementById("ticketDetailBody"),
  ticketDetailClose: document.getElementById("ticketDetailClose"),
  ticketDetailCloseBtn: document.getElementById("ticketDetailCloseBtn"),

  newTicketBackdrop: document.getElementById("newTicketBackdrop"),
  newTicketModal: document.getElementById("newTicketModal"),
  newTicketClose: document.getElementById("newTicketClose"),
  newTicketCancelBtn: document.getElementById("newTicketCancelBtn"),
  newTicketSubmitBtn: document.getElementById("newTicketSubmitBtn"),
  modalTicketForm: document.getElementById("modalTicketForm"),
  modalTicketDepartment: document.getElementById("modalTicketDepartment"),
  modalTicketPriority: document.getElementById("modalTicketPriority"),
  modalTicketSubject: document.getElementById("modalTicketSubject"),
  modalTicketServer: document.getElementById("modalTicketServer"),
  modalTicketMessage: document.getElementById("modalTicketMessage"),
  modalTicketAttachments: document.getElementById("modalTicketAttachments"),
};

// ============================================================================
// Init
// ============================================================================

async function init() {
  setupTabs();
  await Promise.all([
    loadTickets(),
    loadServers(),
  ]);
  setupForms();
  setupModals();
}

function setupTabs() {
  const tabs = els.supportTabs?.querySelectorAll(".tab-btn");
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

function setupForms() {
  // Inline ticket form
  els.ticketForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    await submitTicket({
      department: els.ticketDepartment.value,
      priority: els.ticketPriority.value,
      subject: els.ticketSubject.value.trim(),
      serverId: els.ticketServer.value || null,
      message: els.ticketMessage.value.trim(),
      attachments: els.ticketAttachments.files,
    });
    els.ticketForm.reset();
  });

  // Modal ticket form
  els.newTicketSubmitBtn?.addEventListener("click", async () => {
    await submitTicket({
      department: els.modalTicketDepartment.value,
      priority: els.modalTicketPriority.value,
      subject: els.modalTicketSubject.value.trim(),
      serverId: els.modalTicketServer.value || null,
      message: els.modalTicketMessage.value.trim(),
      attachments: els.modalTicketAttachments.files,
    });
    closeNewTicketModal();
  });
}

function setupModals() {
  // Ticket detail modal
  const closeDetail = () => {
    els.ticketDetailBackdrop.hidden = true;
    els.ticketDetailModal.hidden = true;
    state.currentTicketId = null;
  };

  els.ticketDetailClose?.addEventListener("click", closeDetail);
  els.ticketDetailCloseBtn?.addEventListener("click", closeDetail);
  els.ticketDetailBackdrop?.addEventListener("click", closeDetail);

  // New ticket modal
  const closeNew = () => {
    els.newTicketBackdrop.hidden = true;
    els.newTicketModal.hidden = true;
    els.modalTicketForm?.reset();
  };

  els.newTicketClose?.addEventListener("click", closeNew);
  els.newTicketCancelBtn?.addEventListener("click", closeNew);
  els.newTicketBackdrop?.addEventListener("click", closeNew);

  // Escape key
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (!els.ticketDetailModal.hidden) closeDetail();
      if (!els.newTicketModal.hidden) closeNew();
    }
  });
}

// ============================================================================
// Data Loading
// ============================================================================

async function loadTickets() {
  try {
    const res = await api.get("/api/account/tickets");
    if (res.ok) {
      const data = await res.json();
      state.tickets = data.tickets || [];
      renderTickets();
    }
  } catch (err) {
    console.warn("Failed to load tickets:", err);
    showToast("Failed to load tickets", "danger");
  }
}

async function loadServers() {
  try {
    const res = await api.get("/api/account/servers");
    if (res.ok) {
      const data = await res.json();
      state.servers = data.servers || [];
      populateServerSelects();
    }
  } catch (err) {
    console.warn("Failed to load servers:", err);
  }
}

function populateServerSelects() {
  const options = state.servers.map(s => `<option value="${s.id}">${escapeHtml(s.name || "Unnamed")} (${s.id})</option>`).join("");

  if (els.ticketServer) {
    els.ticketServer.innerHTML = '<option value="">None</option>' + options;
  }
  if (els.modalTicketServer) {
    els.modalTicketServer.innerHTML = '<option value="">None</option>' + options;
  }
}

// ============================================================================
// Renderers
// ============================================================================

function renderTickets() {
  if (!els.ticketsBody) return;

  const start = (state.currentPage - 1) * state.pageSize;
  const end = start + state.pageSize;
  const pageTickets = state.tickets.slice(start, end);

  if (pageTickets.length === 0) {
    els.ticketsBody.innerHTML = `
      <tr>
        <td colspan="7" style="text-align: center; padding: var(--space-8);">
          <div class="empty-state" style="padding: var(--space-4);">
            <p class="empty-state-text">No tickets yet</p>
            <button class="btn btn-primary btn-sm" style="margin-top: var(--space-3);" onclick="openNewTicketModal()">Create Ticket</button>
          </div>
        </td>
      </tr>
    `;
    els.ticketsPagination.hidden = true;
    return;
  }

  els.ticketsBody.innerHTML = pageTickets.map(ticket => `
    <tr>
      <td><span class="mono" style="font-weight: 600;">${escapeHtml(ticket.reference)}</span></td>
      <td style="max-width: 300px;">
        <div style="font-weight: 500;">${escapeHtml(ticket.subject)}</div>
        <div class="muted-note" style="font-size: 0.8rem;">${escapeHtml(ticket.preview || "")}</div>
      </td>
      <td><span class="badge dept-${ticket.department}">${formatDepartment(ticket.department)}</span></td>
      <td><span class="badge priority-${ticket.priority}">${ticket.priority.charAt(0).toUpperCase() + ticket.priority.slice(1)}</span></td>
      <td><span class="status-badge status-${getTicketStatusClass(ticket.status)}">${formatTicketStatus(ticket.status)}</span></td>
      <td>${formatDate(ticket.updatedAt)}</td>
      <td>
        <div class="table-actions">
          <button class="btn btn-secondary btn-sm" data-action="view" data-ticket-id="${ticket.id}">View</button>
        </div>
      </td>
    </tr>
  `).join("");

  els.ticketsBody.querySelectorAll("[data-action='view']").forEach(btn => {
    btn.addEventListener("click", () => openTicketDetail(btn.dataset.ticketId));
  });

  renderPagination(els.ticketsPagination, state.tickets.length, state.currentPage, (page) => {
    state.currentPage = page;
    renderTickets();
  });
}

// ============================================================================
// Actions
// ============================================================================

async function submitTicket(data) {
  if (!data.subject || !data.message) {
    showToast("Subject and message are required", "warning");
    return;
  }

  const formData = new FormData();
  formData.append("department", data.department);
  formData.append("priority", data.priority);
  formData.append("subject", data.subject);
  if (data.serverId) formData.append("serverId", data.serverId);
  formData.append("message", data.message);

  if (data.attachments && data.attachments.length > 0) {
    for (let i = 0; i < data.attachments.length; i++) {
      formData.append("attachments", data.attachments[i]);
    }
  }

  const submitBtn = els.newTicketSubmitBtn || els.ticketForm?.querySelector('button[type="submit"]');
  const originalText = submitBtn?.textContent;
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = "Submitting...";
  }

  try {
    const res = await api.upload("/api/account/tickets", formData);
    if (res.ok) {
      showToast("Ticket created successfully", "success");
      await loadTickets();
    } else {
      const errData = await res.json();
      showToast(errData.error || "Failed to create ticket", "danger");
    }
  } catch (err) {
    showToast("Network error. Please try again.", "danger");
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = originalText;
    }
  }
}

function openNewTicketModal() {
  els.newTicketBackdrop.hidden = false;
  els.newTicketModal.hidden = false;
  requestAnimationFrame(() => {
    els.newTicketBackdrop.classList.add("open");
    els.newTicketModal.classList.add("open");
  });
  els.modalTicketSubject?.focus();
}

function closeNewTicketModal() {
  els.newTicketBackdrop.classList.remove("open");
  els.newTicketModal.classList.remove("open");
  setTimeout(() => {
    els.newTicketBackdrop.hidden = true;
    els.newTicketModal.hidden = true;
    els.modalTicketForm?.reset();
  }, 200);
}

async function openTicketDetail(ticketId) {
  state.currentTicketId = ticketId;

  try {
    const res = await api.get(`/api/account/tickets/${ticketId}`);
    if (!res.ok) throw new Error("Failed to load ticket");

    const ticket = await res.json();
    renderTicketDetail(ticket);

    els.ticketDetailBackdrop.hidden = false;
    els.ticketDetailModal.hidden = false;
    requestAnimationFrame(() => {
      els.ticketDetailBackdrop.classList.add("open");
      els.ticketDetailModal.classList.add("open");
    });
  } catch (err) {
    showToast("Failed to load ticket details", "danger");
  }
}

function renderTicketDetail(ticket) {
  const statusClass = getTicketStatusClass(ticket.status);
  const priorityClass = `priority-${ticket.priority}`;
  const deptClass = `dept-${ticket.department}`;

  els.ticketDetailBody.innerHTML = `
    <div class="ticket-header">
      <div class="ticket-meta">
        <div class="ticket-subject">${escapeHtml(ticket.subject)}</div>
        <div class="ticket-badges">
          <span class="badge ${deptClass}">${formatDepartment(ticket.department)}</span>
          <span class="badge ${priorityClass}">${ticket.priority.charAt(0).toUpperCase() + ticket.priority.slice(1)}</span>
          <span class="status-badge status-${statusClass}">${formatTicketStatus(ticket.status)}</span>
        </div>
        <div class="muted-note" style="font-size: 0.8rem;">
          <span class="mono">${escapeHtml(ticket.reference)}</span>
          ${ticket.serverId ? ` • Server: ${escapeHtml(ticket.serverId)}` : ""}
          • Created: ${formatDateTime(ticket.createdAt)}
          • Updated: ${formatDateTime(ticket.updatedAt)}
        </div>
      </div>
    </div>

    <div class="ticket-messages" id="ticketMessages">
      ${ticket.messages.map(msg => renderMessage(msg)).join("")}
    </div>

    ${ticket.status !== "closed" && ticket.status !== "resolved" ? `
    <form class="ticket-reply-form" id="replyForm">
      <h4>Add Reply</h4>
      <div class="form-group">
        <textarea class="form-textarea reply-textarea" id="replyMessage" placeholder="Type your reply..." required maxlength="5000"></textarea>
      </div>
      <div class="form-group">
        <input type="file" id="replyAttachments" class="form-input" accept=".txt,.log,.png,.jpg,.jpeg,.pdf,.zip" multiple>
        <p class="form-hint">Max 5 files, 10MB each</p>
      </div>
      <button type="submit" class="btn btn-primary">Send Reply</button>
    </form>
    ` : `
    <div class="callout" style="margin-top: var(--space-6);">
      <p class="muted-note">This ticket is ${ticket.status}. You cannot add new replies.</p>
    </div>
    `}
  `;

  // Reply form handler
  const replyForm = document.getElementById("replyForm");
  replyForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const message = document.getElementById("replyMessage").value.trim();
    const attachments = document.getElementById("replyAttachments").files;

    if (!message) return;

    const formData = new FormData();
    formData.append("message", message);
    for (let i = 0; i < attachments.length; i++) {
      formData.append("attachments", attachments[i]);
    }

    const submitBtn = replyForm.querySelector('button[type="submit"]');
    const originalText = submitBtn.textContent;
    submitBtn.disabled = true;
    submitBtn.textContent = "Sending...";

    try {
      const res = await api.upload(`/api/account/tickets/${ticketId}/reply`, formData);
      if (res.ok) {
        showToast("Reply sent", "success");
        await openTicketDetail(ticketId); // Refresh
      } else {
        showToast("Failed to send reply", "danger");
      }
    } catch (err) {
      showToast("Network error", "danger");
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = originalText;
    }
  });
}

function renderMessage(msg) {
  const isStaff = msg.authorType === "staff";
  const avatarLetter = (msg.authorName || "U").charAt(0).toUpperCase();

  return `
    <div class="ticket-message ${isStaff ? "staff" : "customer"}">
      <div class="message-avatar">
        <span class="avatar">${avatarLetter}</span>
      </div>
      <div class="message-content">
        <div class="message-header">
          <span class="message-author">${escapeHtml(msg.authorName)}</span>
          <span class="message-role">${isStaff ? "Staff" : "Customer"}</span>
          <time class="message-time">${formatDateTime(msg.createdAt)}</time>
        </div>
        <div class="message-body">${escapeHtml(msg.body)}</div>
        ${msg.attachments && msg.attachments.length > 0 ? `
        <div class="message-attachments">
          ${msg.attachments.map(att => `
            <a href="${escapeHtml(att.url)}" target="_blank" rel="noopener noreferrer" class="message-attachment">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
              ${escapeHtml(att.name)} (${formatFileSize(att.size)})
            </a>
          `).join("")}
        </div>
        ` : ""}
      </div>
    </div>
  `;
}

// ============================================================================
// Helpers
// ============================================================================

function getTicketStatusClass(status) {
  const map = { open: "open", "in-progress": "in-progress", "waiting-customer": "waiting-customer", resolved: "resolved", closed: "closed" };
  return map[status] || "open";
}

function formatTicketStatus(status) {
  const map = { open: "Open", "in-progress": "In Progress", "waiting-customer": "Waiting on You", resolved: "Resolved", closed: "Closed" };
  return map[status] || status;
}

function formatDepartment(dept) {
  const map = { billing: "Billing", technical: "Technical", sales: "Sales", general: "General" };
  return map[dept] || dept;
}

function formatDate(iso) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function formatDateTime(iso) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function formatFileSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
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

function renderPagination(container, totalItems, currentPage, onPageChange) {
  if (!container) return;

  const totalPages = Math.ceil(totalItems / state.pageSize);
  if (totalPages <= 1) { container.hidden = true; return; }

  container.hidden = false;
  let html = `<button class="btn btn-secondary btn-sm" ${currentPage === 1 ? "disabled" : ""} data-page="${currentPage - 1}">Previous</button>`;

  const maxPages = 5;
  let startPage = Math.max(1, currentPage - Math.floor(maxPages / 2));
  let endPage = Math.min(totalPages, startPage + maxPages - 1);
  if (endPage - startPage + 1 < maxPages) startPage = Math.max(1, endPage - maxPages + 1);

  if (startPage > 1) { html += `<button class="btn btn-secondary btn-sm" data-page="1">1</button>`; if (startPage > 2) html += `<span class="pagination-ellipsis">…</span>`; }
  for (let i = startPage; i <= endPage; i++) { html += `<button class="btn ${i === currentPage ? "btn-primary" : "btn-secondary"} btn-sm" data-page="${i}">${i}</button>`; }
  if (endPage < totalPages) { if (endPage < totalPages - 1) html += `<span class="pagination-ellipsis">…</span>`; html += `<button class="btn btn-secondary btn-sm" data-page="${totalPages}">${totalPages}</button>`; }

  html += `<button class="btn btn-secondary btn-sm" ${currentPage === totalPages ? "disabled" : ""} data-page="${currentPage + 1}">Next</button>`;

  container.innerHTML = html;
  container.querySelectorAll("[data-page]").forEach(btn => {
    btn.addEventListener("click", () => { const page = parseInt(btn.dataset.page, 10); if (!isNaN(page) && page !== currentPage) onPageChange(page); });
  });
}

// Global function for inline onclick
window.openNewTicketModal = openNewTicketModal;

// ============================================================================
// Init
// ============================================================================

document.addEventListener("DOMContentLoaded", init);