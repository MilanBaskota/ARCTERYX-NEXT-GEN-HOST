import { adminFetch } from "./adminFetch.js";
import { escapeHtml } from "./escape.js";
import { initAdminShell, updateMessagesNavBadge, updateRequestsNavBadge } from "./shell.js";

const REFRESH_INTERVAL_MS = 60 * 1000;

const lastUpdatedText = document.getElementById("lastUpdatedText");
const refreshBtn = document.getElementById("refreshDashboardBtn");
const errorBox = document.getElementById("dashboardErrorBox");
const errorText = document.getElementById("dashboardErrorText");
const retryBtn = document.getElementById("retryDashboardBtn");
const attentionStrip = document.getElementById("attentionStrip");
const attentionList = document.getElementById("attentionList");
const statCardsGrid = document.getElementById("statCardsGrid");
const quickActionsList = document.getElementById("quickActionsList");
const healthCard = document.getElementById("healthCard");
const healthSummaryList = document.getElementById("healthSummaryList");

const recentMessagesPanel = document.getElementById("recentMessagesPanel");
const recentMessagesList = document.getElementById("recentMessagesList");
const recentRequestsPanel = document.getElementById("recentRequestsPanel");
const recentRequestsList = document.getElementById("recentRequestsList");
const recentPaymentsPanel = document.getElementById("recentPaymentsPanel");
const recentPaymentsList = document.getElementById("recentPaymentsList");

let userPerms = new Set();

const QUICK_ACTIONS = [
  { perm: "messages.read", href: "/admin/messages.html", title: "View messages", desc: "Read customer inquiries and abuse reports." },
  { perm: "requests.read", href: "/admin/requests.html", title: "Review requests", desc: "Process pending server applications." },
  { perm: "catalog.write", href: "/admin/catalog.html", title: "Edit plans", desc: "Update server plans, specs, and add-ons." },
  { perm: "payments.write", href: "/admin/payments.html", title: "Record a payment", desc: "Log verified bank, eSewa, or UPI payments." },
  { perm: "content.write", href: "/admin/content.html", title: "Post an announcement", desc: "Publish site notices and status updates." },
  { perm: "popups.write", href: "/admin/popups.html", title: "Configure popups", desc: "Manage promotional or notice overlays." },
  { perm: "faq.write", href: "/admin/content.html", title: "Edit FAQ", desc: "Update frequently asked questions." },
  { perm: "staff.read", href: "/admin/staff.html", title: "Manage staff", desc: "Assign roles and per-staff permissions." },
];

function makeHealthRow(label, ok, okText = "OK", warnText = "Needs attention") {
  const row = document.createElement("div");
  row.className = "health-row";
  const lbl = document.createElement("span");
  lbl.textContent = label;
  const val = document.createElement("span");
  val.textContent = ok ? okText : warnText;
  row.appendChild(lbl);
  row.appendChild(val);
  return row;
}

function makeStatCard({ href, icon, value, label, badge = "" }) {
  const a = document.createElement("a");
  a.href = href;
  a.className = "stat-card";
  a.innerHTML = `
    <div class="stat-card-top">
      <span class="stat-icon" aria-hidden="true">${escapeHtml(icon)}</span>
      ${badge ? `<span class="stat-badge">${escapeHtml(badge)}</span>` : ""}
    </div>
    <div class="stat-value">${escapeHtml(String(value))}</div>
    <div class="stat-label">${escapeHtml(label)}</div>
  `;
  return a;
}

function renderQuickActions() {
  if (!quickActionsList) return;
  const visible = QUICK_ACTIONS.filter((qa) => userPerms.has(qa.perm));
  quickActionsList.innerHTML = visible.length
    ? visible
        .map(
          (qa) => `
          <a href="${escapeHtml(qa.href)}" class="quick-action-card">
            <span class="quick-action-title">${escapeHtml(qa.title)}</span>
            <span class="quick-action-desc">${escapeHtml(qa.desc)}</span>
          </a>
        `
        )
        .join("")
    : '<p class="muted-text">No quick actions available for your role.</p>';
}

function renderAttention(data) {
  attentionList.textContent = "";
  const problems = [];

  if (data.requests?.overdueReply > 0) {
    problems.push({ href: "/admin/requests.html?status=new", text: `${data.requests.overdueReply} request reply overdue (>8h)` });
  }
  if (data.requests?.overduePayment > 0) {
    problems.push({ href: "/admin/requests.html?status=awaiting_payment", text: `${data.requests.overduePayment} payment overdue (>3d)` });
  }
  if (data.messages?.openAbuseReports > 0) {
    problems.push({ href: "/admin/messages.html?status=new", text: `${data.messages.openAbuseReports} open abuse report(s)` });
  }
  if (data.messages?.overdueReply > 0) {
    problems.push({ href: "/admin/messages.html?status=new", text: `${data.messages.overdueReply} message reply overdue (>8h)` });
  }
  if (data.dataHealth?.requestsCorruptLines > 0) {
    problems.push({ href: "/admin/requests.html", text: `${data.dataHealth.requestsCorruptLines} corrupt line(s) in requests.jsonl` });
  }
  if (data.dataHealth?.messagesCorruptLines > 0) {
    problems.push({ href: "/admin/messages.html", text: `${data.dataHealth.messagesCorruptLines} corrupt line(s) in contact.jsonl` });
  }
  if (data.dataHealth && data.dataHealth.privateFolderWritable === false) {
    problems.push({ href: "/admin/index.html", text: "Private data folder is not writable" });
  }

  if (!problems.length) {
    attentionStrip.hidden = true;
    return;
  }

  problems.forEach((p) => {
    const a = document.createElement("a");
    a.href = p.href;
    a.className = "attention-item";
    a.textContent = p.text;
    attentionList.appendChild(a);
  });
  attentionStrip.hidden = false;
}

function renderStatCards(data) {
  statCardsGrid.textContent = "";

  if (data.requests) {
    const c = data.requests.counts || {};
    statCardsGrid.appendChild(
      makeStatCard({
        href: "/admin/requests.html?status=new",
        icon: "R",
        value: c.new || 0,
        label: "New requests",
        badge: c.new > 0 ? `${c.new} new` : "",
      })
    );
    updateRequestsNavBadge(c.new || 0);
  }

  if (data.messages) {
    const c = data.messages.counts || {};
    statCardsGrid.appendChild(
      makeStatCard({
        href: "/admin/messages.html?status=new",
        icon: "M",
        value: c.new || 0,
        label: "Unread messages",
        badge: c.new > 0 ? `${c.new} new` : "",
      })
    );
    updateMessagesNavBadge(c.new || 0);
  }

  if (data.catalog) {
    const pl = data.catalog.plans || {};
    statCardsGrid.appendChild(
      makeStatCard({
        href: "/admin/catalog.html",
        icon: "P",
        value: `${pl.enabled || 0}/${pl.total || 0}`,
        label: "Active plans",
      })
    );
  }

  if (data.servers) {
    statCardsGrid.appendChild(
      makeStatCard({
        href: "/admin/servers.html",
        icon: "S",
        value: data.servers.active || 0,
        label: "Active servers",
      })
    );
  }

  if (data.customers) {
    statCardsGrid.appendChild(
      makeStatCard({
        href: "/admin/customers.html",
        icon: "C",
        value: data.customers.total || 0,
        label: "Customers",
      })
    );
  }

  if (data.payments && data.requests) {
    statCardsGrid.appendChild(
      makeStatCard({
        href: "/admin/requests.html?status=awaiting_payment",
        icon: "!",
        value: data.requests.counts?.awaiting_payment || 0,
        label: "Pending payments",
      })
    );
  }

  if (data.payments?.available && data.payments.summary) {
    const npr = data.payments.summary.NPR?.netFormatted || "0";
    statCardsGrid.appendChild(
      makeStatCard({
        href: "/admin/payments.html",
        icon: "$",
        value: `NPR ${npr}`,
        label: `Revenue (${data.payments.month})`,
      })
    );
  }

  if (data.capacity?.available) {
    statCardsGrid.appendChild(
      makeStatCard({
        href: "/admin/capacity.html",
        icon: "%",
        value: `${data.capacity.percent || 0}%`,
        label: "Capacity used",
      })
    );
  }

  if (data.renewals?.available) {
    statCardsGrid.appendChild(
      makeStatCard({
        href: "/admin/renewals.html",
        icon: "T",
        value: data.renewals.dueSoon || 0,
        label: "Renewals due soon",
        badge: data.renewals.overdue > 0 ? `${data.renewals.overdue} overdue` : "",
      })
    );
  }

  if (userPerms.has("popups.read")) {
    statCardsGrid.appendChild(
      makeStatCard({
        href: "/admin/popups.html",
        icon: "O",
        value: data.popups?.available ? data.popups.active : "—",
        label: "Active popups",
      })
    );
  }
}

function renderHealth(data) {
  if (!data.settingsHealth && !data.dataHealth) {
    healthCard.hidden = true;
    return;
  }
  healthCard.hidden = false;
  healthSummaryList.textContent = "";
  const sh = data.settingsHealth;
  const dh = data.dataHealth;
  if (sh) {
    healthSummaryList.appendChild(makeHealthRow("Company legal name", Boolean(sh.companyLegalNameSet), "Set", "Missing"));
    healthSummaryList.appendChild(makeHealthRow("Legal pages reviewed", Boolean(sh.legalReviewed), "Reviewed", "Pending"));
    healthSummaryList.appendChild(makeHealthRow("Search indexing", Boolean(sh.indexing), "On", "Off"));
    healthSummaryList.appendChild(makeHealthRow("Turnstile configured", Boolean(sh.turnstileConfigured), "Configured", "Not set"));
  }
  if (dh) {
    healthSummaryList.appendChild(makeHealthRow("Private folder writable", Boolean(dh.privateFolderWritable), "Writable", "Not writable"));
  }
}

async function loadRecentPanel(panelEl, listEl, url, emptyText, renderRow) {
  panelEl.hidden = false;
  try {
    const data = await adminFetch(url, { method: "GET" }, { redirectOn401: false });
    const items = Array.isArray(data?.items) ? data.items.slice(0, 3) : [];
    if (!items.length) {
      listEl.innerHTML = `<p class="muted-text">${escapeHtml(emptyText)}</p>`;
      return;
    }
    listEl.innerHTML = items.map(renderRow).join("");
  } catch {
    listEl.innerHTML = '<p class="muted-text">&mdash; Could not load. <button type="button" class="btn-link" data-retry-recent>Retry</button></p>';
    listEl.querySelector("[data-retry-recent]")?.addEventListener("click", () => loadRecentPanel(panelEl, listEl, url, emptyText, renderRow));
  }
}

async function loadRecentPanels() {
  const tasks = [];
  if (userPerms.has("messages.read")) {
    tasks.push(
      loadRecentPanel(recentMessagesPanel, recentMessagesList, "/api/admin/messages?limit=3", "No messages yet.", (m) => `
        <div class="recent-item">
          <div class="recent-item-meta">
            <span class="recent-item-title">${escapeHtml(m.name || m.reference)}</span>
            <span class="muted-text">${escapeHtml(m.category || "")}</span>
          </div>
          <span class="status-pill status-pill--${escapeHtml(m.status)}">${escapeHtml(m.status)}</span>
        </div>
      `)
    );
  }
  if (userPerms.has("requests.read")) {
    tasks.push(
      loadRecentPanel(recentRequestsPanel, recentRequestsList, "/api/admin/requests?limit=3", "No requests yet.", (r) => `
        <div class="recent-item">
          <div class="recent-item-meta">
            <span class="recent-item-title">${escapeHtml(r.name || r.reference)}</span>
            <span class="muted-text">${escapeHtml(r.planName || r.planId || "")}</span>
          </div>
          <span class="status-pill status-pill--${escapeHtml(r.status)}">${escapeHtml(r.status)}</span>
        </div>
      `)
    );
  }
  if (userPerms.has("payments.read")) {
    tasks.push(
      loadRecentPanel(recentPaymentsPanel, recentPaymentsList, "/api/admin/payments?limit=3", "No payments yet.", (p) => `
        <div class="recent-item">
          <div class="recent-item-meta">
            <span class="recent-item-title">${escapeHtml(p.requestReference || p.id)}</span>
            <span class="muted-text">${escapeHtml(p.currency)} ${escapeHtml(String((p.amountMinor || 0) / 100))}</span>
          </div>
          <span class="status-pill">${escapeHtml(p.status)}</span>
        </div>
      `)
    );
  }
  await Promise.allSettled(tasks);
}

async function loadDashboard() {
  try {
    const data = await adminFetch("/api/admin/dashboard", { method: "GET" });
    errorBox.hidden = true;
    renderAttention(data);
    renderStatCards(data);
    renderHealth(data);
    lastUpdatedText.textContent = `Last updated: ${new Date().toLocaleTimeString("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })}`;
  } catch (err) {
    errorText.textContent = err.message || "Failed to load dashboard.";
    errorBox.hidden = false;
  }
}

async function init() {
  const user = await initAdminShell("Dashboard", { subtitle: "Operations overview" });
  if (user?.forbidden) return;
  userPerms = new Set(Array.isArray(user?.permissions) ? user.permissions : []);

  const welcomeEl = document.getElementById("dashboardWelcome");
  if (welcomeEl && user?.email) {
    welcomeEl.textContent = `Welcome back, ${user.email}`;
  }

  renderQuickActions();
  refreshBtn.addEventListener("click", () => {
    loadDashboard();
    loadRecentPanels();
  });
  retryBtn.addEventListener("click", () => {
    loadDashboard();
    loadRecentPanels();
  });

  await Promise.all([loadDashboard(), loadRecentPanels()]);
  window.setInterval(loadDashboard, REFRESH_INTERVAL_MS);
}

init();
