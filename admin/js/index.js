import { adminFetch } from "./adminFetch.js";
import { initAdminShell, updateMessagesNavBadge, updateRequestsNavBadge } from "./shell.js";

const REFRESH_INTERVAL_MS = 60 * 1000;

const lastUpdatedText = document.getElementById("lastUpdatedText");
const refreshBtn = document.getElementById("refreshDashboardBtn");
const errorBox = document.getElementById("dashboardErrorBox");
const errorText = document.getElementById("dashboardErrorText");
const retryBtn = document.getElementById("retryDashboardBtn");
const attentionStrip = document.getElementById("attentionStrip");
const attentionList = document.getElementById("attentionList");

const requestsSummaryRow = document.getElementById("requestsSummaryRow");
const requestsFlagsText = document.getElementById("requestsFlagsText");
const messagesSummaryRow = document.getElementById("messagesSummaryRow");
const messagesFlagsText = document.getElementById("messagesFlagsText");
const catalogSummaryList = document.getElementById("catalogSummaryList");
const healthSummaryList = document.getElementById("healthSummaryList");
const paymentsCardBody = document.getElementById("paymentsCardBody");
const renewalsCardBody = document.getElementById("renewalsCardBody");
const capacityCardBody = document.getElementById("capacityCardBody");
const recentActivityList = document.getElementById("recentActivityList");

function makeStatLink(href, label, count) {
  const a = document.createElement("a");
  a.href = href;
  a.className = "dash-stat-link";
  a.textContent = `${label}: ${count}`;
  return a;
}

function makeHealthRow(label, ok, okText = "✓ OK", warnText = "⚠ Needs attention") {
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

function renderAttention(data) {
  attentionList.textContent = "";
  const problems = [];

  if (data.requests?.overdueReply > 0) {
    problems.push({
      href: "/admin/requests.html?status=new",
      text: `⚠ ${data.requests.overdueReply} request reply overdue (>8h)`,
    });
  }
  if (data.requests?.overduePayment > 0) {
    problems.push({
      href: "/admin/requests.html?status=awaiting_payment",
      text: `⚠ ${data.requests.overduePayment} payment overdue (>3d)`,
    });
  }
  if (data.messages?.openAbuseReports > 0) {
    problems.push({
      href: "/admin/messages.html?status=new",
      text: `⚠ ${data.messages.openAbuseReports} open abuse report(s)`,
    });
  }
  if (data.messages?.overdueReply > 0) {
    problems.push({
      href: "/admin/messages.html?status=new",
      text: `⚠ ${data.messages.overdueReply} message reply overdue (>8h)`,
    });
  }
  if (data.dataHealth?.requestsCorruptLines > 0) {
    problems.push({
      href: "/admin/requests.html",
      text: `⚠ ${data.dataHealth.requestsCorruptLines} corrupt line(s) in requests.jsonl`,
    });
  }
  if (data.dataHealth?.messagesCorruptLines > 0) {
    problems.push({
      href: "/admin/messages.html",
      text: `⚠ ${data.dataHealth.messagesCorruptLines} corrupt line(s) in contact.jsonl`,
    });
  }
  if (data.dataHealth && data.dataHealth.privateFolderWritable === false) {
    problems.push({
      href: "/admin/index.html",
      text: "⚠ Private data folder is not writable",
    });
  }
  if (data.catalog?.plans?.stillPlaceholder > 0 || data.catalog?.addons?.stillPlaceholder > 0) {
    const totalPl = (data.catalog?.plans?.stillPlaceholder || 0) + (data.catalog?.addons?.stillPlaceholder || 0);
    problems.push({
      href: "/admin/catalog.html",
      text: `⚠ ${totalPl} catalog item(s) still have placeholder prices`,
    });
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

function renderDashboard(data) {
  errorBox.hidden = true;
  renderAttention(data);

  const reqC = data.requests?.counts || {};
  requestsSummaryRow.textContent = "";
  requestsSummaryRow.appendChild(makeStatLink("/admin/requests.html?status=new", "New", reqC.new || 0));
  requestsSummaryRow.appendChild(makeStatLink("/admin/requests.html?status=contacted", "Contacted", reqC.contacted || 0));
  requestsSummaryRow.appendChild(makeStatLink("/admin/requests.html?status=awaiting_payment", "Awaiting payment", reqC.awaiting_payment || 0));
  requestsSummaryRow.appendChild(makeStatLink("/admin/requests.html?status=all", "All", reqC.all || 0));
  requestsFlagsText.textContent = `Overdue reply (>8h): ${data.requests?.overdueReply || 0} · Overdue payment (>3d): ${data.requests?.overduePayment || 0}`;
  updateRequestsNavBadge(reqC.new || 0);

  const msgC = data.messages?.counts || {};
  messagesSummaryRow.textContent = "";
  messagesSummaryRow.appendChild(makeStatLink("/admin/messages.html?status=new", "New", msgC.new || 0));
  messagesSummaryRow.appendChild(makeStatLink("/admin/messages.html?status=in_progress", "In progress", msgC.in_progress || 0));
  messagesSummaryRow.appendChild(makeStatLink("/admin/messages.html?status=answered", "Answered", msgC.answered || 0));
  messagesSummaryRow.appendChild(makeStatLink("/admin/messages.html?status=all", "All", msgC.all || 0));
  messagesFlagsText.textContent = `Open abuse reports: ${data.messages?.openAbuseReports || 0} · Overdue reply (>8h): ${data.messages?.overdueReply || 0}`;
  updateMessagesNavBadge(msgC.new || 0);

  catalogSummaryList.textContent = "";
  const pl = data.catalog?.plans || {};
  const ad = data.catalog?.addons || {};
  catalogSummaryList.appendChild(makeHealthRow(`Plans (${pl.enabled || 0}/${pl.total || 0} enabled)`, (pl.stillPlaceholder || 0) === 0, "✓ All final", `⚠ ${pl.stillPlaceholder || 0} placeholder`));
  catalogSummaryList.appendChild(makeHealthRow(`Add-ons (${ad.enabled || 0}/${ad.total || 0} enabled)`, (ad.stillPlaceholder || 0) === 0, "✓ All final", `⚠ ${ad.stillPlaceholder || 0} placeholder`));

  healthSummaryList.textContent = "";
  const sh = data.settingsHealth || {};
  const dh = data.dataHealth || {};
  healthSummaryList.appendChild(makeHealthRow("Company legal name", Boolean(sh.companyLegalNameSet), "✓ Set", "⚠ TODO"));
  healthSummaryList.appendChild(makeHealthRow("Legal pages reviewed", Boolean(sh.legalReviewed), "✓ Reviewed", "⚠ Pending"));
  healthSummaryList.appendChild(makeHealthRow("Search indexing", Boolean(sh.indexing), "✓ On", "Off"));
  healthSummaryList.appendChild(makeHealthRow("Private folder writable", Boolean(dh.privateFolderWritable), "✓ Writable", "⚠ Not writable"));

  renderUnavailableOrData(paymentsCardBody, data.payments, (p) => {
    const wrap = document.createElement("div");
    wrap.className = "health-list";
    const s = p.summary || {};
    for (const cur of ["NPR", "INR"]) {
      const b = s[cur] || { netMinor: 0, count: 0 };
      const row = document.createElement("div");
      row.className = "health-row";
      const lbl = document.createElement("span");
      lbl.textContent = `${cur} (${p.month})`;
      const val = document.createElement("span");
      val.textContent = `${cur} ${(b.netMinor / 100).toFixed(2)} (${b.count} txns)`;
      row.appendChild(lbl);
      row.appendChild(val);
      wrap.appendChild(row);
    }
    return wrap;
  });
  renderUnavailableOrData(renewalsCardBody, data.renewals, (r) => {
    const pEl = document.createElement("p");
    pEl.textContent = `Due within 7d: ${r.dueSoon || 0} · Overdue: ${r.overdue || 0} · Suspend due: ${r.suspendDue || 0}`;
    return pEl;
  });
  renderUnavailableOrData(capacityCardBody, data.capacity, (c) => {
    const pEl = document.createElement("p");
    pEl.textContent = `Used: ${c.usedMB || 0} MB / ${c.sellableMB || 0} MB (${c.percent || 0}%)`;
    return pEl;
  });

  recentActivityList.textContent = "";
  const activity = Array.isArray(data.recentActivity) ? data.recentActivity : [];
  if (!activity.length) {
    const p = document.createElement("p");
    p.className = "muted-text";
    p.textContent = "No recent audit activity.";
    recentActivityList.appendChild(p);
  } else {
    activity.forEach((a) => {
      const div = document.createElement("div");
      div.className = "timeline-entry";
      const timeStr = a.time ? new Date(a.time).toLocaleString("en-GB", { dateStyle: "short", timeStyle: "short" }) : "—";
      div.textContent = `${timeStr} · ${a.action} · ${a.result} (${a.actor})`;
      recentActivityList.appendChild(div);
    });
  }

  const nowStr = new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  lastUpdatedText.textContent = `Last updated: ${nowStr}`;
}

function renderUnavailableOrData(container, section, buildContent) {
  container.textContent = "";
  if (!section || !section.available) {
    const p = document.createElement("p");
    p.className = "muted-text";
    p.textContent = section?.label || "Not available yet";
    container.appendChild(p);
    return;
  }
  container.appendChild(buildContent(section));
}

async function loadDashboard() {
  try {
    const data = await adminFetch("/api/admin/dashboard", { method: "GET" });
    renderDashboard(data);
  } catch (err) {
    errorText.textContent = err.message || "Failed to load dashboard.";
    errorBox.hidden = false;
  }
}

async function init() {
  try {
    const user = await initAdminShell("Dashboard");
    const welcomeEl = document.getElementById("dashboardWelcome");
    if (welcomeEl && user?.email) {
      welcomeEl.textContent = `Welcome, ${user.email}.`;
    }
    refreshBtn?.addEventListener("click", loadDashboard);
    retryBtn?.addEventListener("click", loadDashboard);
    await loadDashboard();

    window.setInterval(() => {
      if (document.visibilityState === "visible") {
        loadDashboard();
      }
    }, REFRESH_INTERVAL_MS);
  } catch {
    // 401 redirects to login inside adminFetch
  }
}

init();
