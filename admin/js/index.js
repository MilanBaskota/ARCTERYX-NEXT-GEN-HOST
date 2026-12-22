/**
 * ARCTERYX | NEXT-GEN HOST — Admin Dashboard Page Script
 * Uses the unified shell.js sidebar/topbar and /api/admin/dashboard endpoint.
 */

import { adminFetch } from "./adminFetch.js";
import { escapeHtml } from "./escape.js";
import { initAdminShell, updateMessagesNavBadge, updateRequestsNavBadge } from "./shell.js";

const els = {
  welcome: document.getElementById("dashboardWelcome"),
  lastUpdated: document.getElementById("lastUpdatedText"),
  refreshBtn: document.getElementById("refreshDashboardBtn"),
  retryBtn: document.getElementById("retryDashboardBtn"),
  errorBox: document.getElementById("dashboardErrorBox"),
  errorText: document.getElementById("dashboardErrorText"),
  attentionStrip: document.getElementById("attentionStrip"),
  attentionList: document.getElementById("attentionList"),
  statGrid: document.getElementById("statCardsGrid"),
  recentMessagesPanel: document.getElementById("recentMessagesPanel"),
  recentMessagesList: document.getElementById("recentMessagesList"),
  recentRequestsPanel: document.getElementById("recentRequestsPanel"),
  recentRequestsList: document.getElementById("recentRequestsList"),
  recentPaymentsPanel: document.getElementById("recentPaymentsPanel"),
  recentPaymentsList: document.getElementById("recentPaymentsList"),
  quickActionsList: document.getElementById("quickActionsList"),
  healthCard: document.getElementById("healthCard"),
  healthList: document.getElementById("healthSummaryList"),
};

let currentUser = null;
let permSet = new Set();

function formatMinor(minor, currency = "NPR") {
  const value = Number(minor) || 0;
  const symbol = currency === "INR" ? "₹" : currency === "USD" ? "$" : "NPR ";
  return `${symbol}${(value / 100).toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

function formatDateShort(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function showError(msg) {
  if (els.errorText) els.errorText.textContent = msg;
  if (els.errorBox) els.errorBox.hidden = false;
}

function hideError() {
  if (els.errorBox) els.errorBox.hidden = true;
}

function renderAttention(data) {
  if (!els.attentionStrip || !els.attentionList) return;
  const items = [];

  const msgAbuse = Number(data?.messages?.openAbuseReports || 0);
  if (msgAbuse > 0) {
    items.push({
      href: "/admin/messages.html",
      badgeClass: "badge-danger",
      badge: "Abuse",
      text: `${msgAbuse} open abuse report${msgAbuse === 1 ? "" : "s"}`,
    });
  }

  const reqNew = Number(data?.requests?.counts?.new || 0);
  if (reqNew > 0) {
    items.push({
      href: "/admin/requests.html?status=new",
      badgeClass: "badge-info",
      badge: "Requests",
      text: `${reqNew} new server request${reqNew === 1 ? "" : "s"}`,
    });
  }

  const reqOverdue = Number(data?.requests?.overdueReply || 0);
  if (reqOverdue > 0) {
    items.push({
      href: "/admin/requests.html?status=new",
      badgeClass: "badge-warning",
      badge: "Overdue",
      text: `${reqOverdue} request${reqOverdue === 1 ? "" : "s"} overdue for reply`,
    });
  }

  const msgNew = Number(data?.messages?.counts?.new || 0);
  if (msgNew > 0) {
    items.push({
      href: "/admin/messages.html?status=new",
      badgeClass: "badge-warning",
      badge: "Messages",
      text: `${msgNew} unread inquiry message${msgNew === 1 ? "" : "s"}`,
    });
  }

  const dueSoon = Number(data?.renewals?.dueSoon || 0);
  if (dueSoon > 0) {
    items.push({
      href: "/admin/renewals.html",
      badgeClass: "badge-warning",
      badge: "Renewals",
      text: `${dueSoon} server${dueSoon === 1 ? "" : "s"} due for renewal soon`,
    });
  }

  const overdueRenewals = Number(data?.renewals?.overdue || 0);
  if (overdueRenewals > 0) {
    items.push({
      href: "/admin/renewals.html",
      badgeClass: "badge-danger",
      badge: "Overdue",
      text: `${overdueRenewals} overdue server renewal${overdueRenewals === 1 ? "" : "s"}`,
    });
  }

  if (!items.length) {
    els.attentionStrip.hidden = true;
    els.attentionList.innerHTML = "";
    return;
  }

  els.attentionList.innerHTML = items
    .map(
      (item) => `
      <a href="${escapeHtml(item.href)}" class="attention-item">
        <span class="badge ${escapeHtml(item.badgeClass)}">${escapeHtml(item.badge)}</span>
        <span>${escapeHtml(item.text)}</span>
      </a>`
    )
    .join("");
  els.attentionStrip.hidden = false;
}

function renderStats(data) {
  if (!els.statGrid) return;
  const cards = [];

  if (data.requests?.counts) {
    cards.push({
      label: "New requests",
      value: String(data.requests.counts.new || 0),
      sub: `${data.requests.counts.all || 0} total`,
      href: "/admin/requests.html?status=new",
    });
  }

  if (data.messages?.counts) {
    cards.push({
      label: "Unread messages",
      value: String(data.messages.counts.new || 0),
      sub: `${data.messages.counts.all || 0} total`,
      href: "/admin/messages.html?status=new",
    });
  }

  if (data.customers) {
    cards.push({
      label: "Customers",
      value: String(data.customers.total || 0),
      sub: "Total accounts",
      href: "/admin/customers.html",
    });
  }

  if (data.servers) {
    cards.push({
      label: "Active servers",
      value: String(data.servers.active || 0),
      sub: `${data.servers.total || 0} total`,
      href: "/admin/servers.html",
    });
  }

  if (data.renewals?.available) {
    cards.push({
      label: "Due renewals",
      value: String(data.renewals.dueSoon || 0),
      sub: `${data.renewals.overdue || 0} overdue`,
      href: "/admin/renewals.html",
    });
  }

  if (data.capacity?.available) {
    cards.push({
      label: "RAM capacity",
      value: `${data.capacity.percent || 0}%`,
      sub: `${data.capacity.usedMB || 0} / ${data.capacity.sellableMB || 0} MB`,
      href: "/admin/capacity.html",
    });
  }

  if (data.payments?.available && data.payments.summary) {
    const netNpr = data.payments.summary.NPR?.netMinor ?? data.payments.summary.netMinorByCurrency?.NPR ?? 0;
    const netInr = data.payments.summary.INR?.netMinor ?? data.payments.summary.netMinorByCurrency?.INR ?? 0;
    cards.push({
      label: `Revenue (${data.payments.month || "month"})`,
      value: formatMinor(netNpr, "NPR"),
      sub: `${formatMinor(netInr, "INR")} INR`,
      href: "/admin/payments.html",
    });
  }

  if (data.catalog?.plans) {
    cards.push({
      label: "Plans enabled",
      value: `${data.catalog.plans.enabled || 0} / ${data.catalog.plans.total || 0}`,
      sub: `${data.catalog.plans.stillPlaceholder || 0} placeholder`,
      href: "/admin/catalog.html",
    });
  }

  els.statGrid.innerHTML = cards
    .map(
      (c) => `
      <a href="${escapeHtml(c.href)}" class="stat-card">
        <span class="stat-label">${escapeHtml(c.label)}</span>
        <span class="stat-value">${escapeHtml(c.value)}</span>
        <span class="muted-text">${escapeHtml(c.sub)}</span>
      </a>`
    )
    .join("");
}

function renderRecentMessages(items) {
  if (!els.recentMessagesPanel || !els.recentMessagesList) return;
  if (!permSet.has("messages.read")) {
    els.recentMessagesPanel.hidden = true;
    return;
  }
  els.recentMessagesPanel.hidden = false;
  if (!items.length) {
    els.recentMessagesList.innerHTML = `<p class="muted-text">No messages yet.</p>`;
    return;
  }
  els.recentMessagesList.innerHTML = items
    .map(
      (m) => `
      <a href="/admin/messages.html" class="attention-item">
        <span class="badge ${m.category === "Report abuse" ? "badge-danger" : "badge-info"}">${escapeHtml(m.reference || "MSG")}</span>
        <span><strong>${escapeHtml(m.name || m.contact || "Sender")}</strong> &mdash; ${escapeHtml(m.subject || m.category || "Inquiry")}</span>
        <span class="muted-text">${escapeHtml(formatDateShort(m.createdAt))}</span>
      </a>`
    )
    .join("");
}

function renderRecentRequests(items) {
  if (!els.recentRequestsPanel || !els.recentRequestsList) return;
  if (!permSet.has("requests.read")) {
    els.recentRequestsPanel.hidden = true;
    return;
  }
  els.recentRequestsPanel.hidden = false;
  if (!items.length) {
    els.recentRequestsList.innerHTML = `<p class="muted-text">No requests yet.</p>`;
    return;
  }
  els.recentRequestsList.innerHTML = items
    .map(
      (r) => `
      <a href="/admin/requests.html" class="attention-item">
        <span class="badge badge-info">${escapeHtml(r.reference || "ARC")}</span>
        <span><strong>${escapeHtml(r.name || r.contact || "Customer")}</strong> &mdash; ${escapeHtml(r.planName || r.planId || "Plan")}</span>
        <span class="muted-text">${escapeHtml(formatDateShort(r.createdAt))}</span>
      </a>`
    )
    .join("");
}

function renderRecentPayments(items) {
  if (!els.recentPaymentsPanel || !els.recentPaymentsList) return;
  if (!permSet.has("payments.read")) {
    els.recentPaymentsPanel.hidden = true;
    return;
  }
  els.recentPaymentsPanel.hidden = false;
  if (!items.length) {
    els.recentPaymentsList.innerHTML = `<p class="muted-text">No payments recorded yet.</p>`;
    return;
  }
  els.recentPaymentsList.innerHTML = items
    .map(
      (p) => `
      <a href="/admin/payments.html" class="attention-item">
        <span class="badge badge-success">${escapeHtml(p.id || "PAY")}</span>
        <span><strong>${escapeHtml(p.method || "Payment")}</strong> &mdash; ${escapeHtml(formatMinor(p.amountMinor, p.currency))}</span>
        <span class="muted-text">${escapeHtml(p.receivedOn || formatDateShort(p.createdAt))}</span>
      </a>`
    )
    .join("");
}

function renderQuickActions() {
  if (!els.quickActionsList) return;
  const actions = [
    { label: "View new requests", href: "/admin/requests.html?status=new", perm: "requests.read" },
    { label: "Open messages inbox", href: "/admin/messages.html", perm: "messages.read" },
    { label: "Record payment", href: "/admin/payments.html", perm: "payments.write" },
    { label: "Manage plans & add-ons", href: "/admin/catalog.html", perm: "catalog.read" },
    { label: "Manage site popups", href: "/admin/popups.html", perm: "popups.read" },
    { label: "Edit FAQ & content", href: "/admin/content.html", perm: "content.read" },
    { label: "Download backup", href: "/admin/backup.html", perm: "backups.export" },
    { label: "Manage staff & roles", href: "/admin/staff.html", perm: "staff.read" },
  ].filter((a) => !a.perm || permSet.has(a.perm));

  els.quickActionsList.innerHTML = actions
    .map((a) => `<a href="${escapeHtml(a.href)}" class="btn btn-secondary btn-sm btn-block">${escapeHtml(a.label)}</a>`)
    .join("");
}

function renderHealth(data) {
  if (!els.healthCard || !els.healthList) return;
  const rows = [];
  if (data.dataHealth) {
    rows.push({
      label: "Private data folder writable",
      ok: data.dataHealth.privateFolderWritable === true,
    });
    if (typeof data.dataHealth.requestsCorruptLines === "number") {
      rows.push({
        label: `Requests log integrity (${data.dataHealth.requestsCorruptLines} corrupt lines)`,
        ok: data.dataHealth.requestsCorruptLines === 0,
      });
    }
    if (typeof data.dataHealth.messagesCorruptLines === "number") {
      rows.push({
        label: `Messages log integrity (${data.dataHealth.messagesCorruptLines} corrupt lines)`,
        ok: data.dataHealth.messagesCorruptLines === 0,
      });
    }
  }
  if (data.settingsHealth) {
    rows.push({ label: "Support email configured", ok: data.settingsHealth.emailSet === true });
    rows.push({ label: "Discord link configured", ok: data.settingsHealth.discordSet === true });
    rows.push({ label: "Turnstile configured", ok: data.settingsHealth.turnstileConfigured === true });
    rows.push({ label: "Search indexing enabled", ok: data.settingsHealth.indexing === true });
  }
  if (!rows.length) {
    els.healthCard.hidden = true;
    return;
  }
  els.healthList.innerHTML = rows
    .map(
      (r) => `
      <div class="attention-item">
        <span class="badge ${r.ok ? "badge-success" : "badge-warning"}">${r.ok ? "OK" : "Check"}</span>
        <span>${escapeHtml(r.label)}</span>
      </div>`
    )
    .join("");
  els.healthCard.hidden = false;
}

async function loadDashboard() {
  hideError();
  try {
    const data = await adminFetch("/api/admin/dashboard", { method: "GET" });

    if (data?.requests?.counts) updateRequestsNavBadge(data.requests.counts.new);
    if (data?.messages?.counts) updateMessagesNavBadge(data.messages.counts.new);

    renderAttention(data);
    renderStats(data);
    renderQuickActions();
    renderHealth(data);

    const [msgRes, reqRes, payRes] = await Promise.all([
      permSet.has("messages.read")
        ? adminFetch("/api/admin/messages?limit=5", { method: "GET" }, { redirectOn401: false }).catch(() => null)
        : Promise.resolve(null),
      permSet.has("requests.read")
        ? adminFetch("/api/admin/requests?limit=5", { method: "GET" }, { redirectOn401: false }).catch(() => null)
        : Promise.resolve(null),
      permSet.has("payments.read")
        ? adminFetch("/api/admin/payments?limit=5", { method: "GET" }, { redirectOn401: false }).catch(() => null)
        : Promise.resolve(null),
    ]);

    renderRecentMessages(Array.isArray(msgRes?.items) ? msgRes.items : []);
    renderRecentRequests(Array.isArray(reqRes?.items) ? reqRes.items : []);
    renderRecentPayments(Array.isArray(payRes?.items) ? payRes.items : []);

    if (els.lastUpdated) {
      els.lastUpdated.textContent = `Last updated: ${new Date().toLocaleTimeString()}`;
    }
  } catch (err) {
    showError(err?.message || "Failed to load dashboard.");
  }
}

async function init() {
  currentUser = await initAdminShell("Dashboard", { subtitle: "Operations overview" });
  if (!currentUser || currentUser.forbidden) return;

  permSet = new Set(Array.isArray(currentUser.permissions) ? currentUser.permissions : []);
  if (els.welcome && currentUser.email) {
    els.welcome.textContent = `Welcome back, ${currentUser.email}`;
  }

  els.refreshBtn?.addEventListener("click", loadDashboard);
  els.retryBtn?.addEventListener("click", loadDashboard);
  await loadDashboard();
}

init();
