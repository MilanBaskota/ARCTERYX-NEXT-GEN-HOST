/**
 * Server Provisioning Progress Script (account/provisioning.html)
 * Guarded by requireLogin(). Polls GET /api/servers/:id/status every 5s when visible,
 * backs off to 15s after 2 minutes, and stops at 10 minutes with a Refresh button.
 */

import { getDemoStatus, getServerStatus, markDemoServerPaid } from "../api.js";
import { getIconSvg } from "../ui/icons.js";
import { setFallbackContent } from "../ui/placeholder.js";
import { requireLogin } from "../ui/requireLogin.js";
import { initScrollReveals } from "../ui/scroll-reveal.js";

const FINAL_STATES = new Set(["ACTIVE", "PROVISIONING_FAILED", "NEEDS_REVIEW", "SUSPENDED", "EXPIRED", "TERMINATED"]);
const BACKOFF_AFTER_MS = 2 * 60 * 1000;
const CAP_AFTER_MS = 10 * 60 * 1000;

const STATE_COPY = {
  PENDING_PAYMENT: { icon: "backups", badge: "Pending payment", msg: "Waiting for payment confirmation.", invoice: true },
  PROVISIONING: { icon: "panel", badge: "Provisioning", msg: "Setting up your server.", invoice: false },
  ACTIVE: { icon: "server", badge: "Active", msg: "Your server is ready.", invoice: false },
  PROVISIONING_FAILED: { icon: "shield", badge: "Needs check", msg: "We are checking your server. You do not need to pay again.", support: true },
  NEEDS_REVIEW: { icon: "shield", badge: "Needs review", msg: "We are checking your server. You do not need to pay again.", support: true },
  PAST_DUE: { icon: "backups", badge: "Past due", msg: "An invoice is overdue. Please pay to keep your server active.", invoice: true },
  SUSPENDED: { icon: "shield", badge: "Suspended", msg: "Your server is suspended due to an unpaid invoice or policy hold.", invoice: true },
  EXPIRED: { icon: "backups", badge: "Expired", msg: "Your billing period has expired. Renew your invoice to restore service.", invoice: true },
  TERMINATED: { icon: "shield", badge: "Terminated", msg: "This server has been terminated.", invoice: true },
};

let serverId = "";
let startedAt = Date.now();
let pollTimer = null;
let stopped = false;

function renderStatus(data, isDemo) {
  const info = STATE_COPY[data.state] || STATE_COPY.NEEDS_REVIEW;
  document.getElementById("provTitle").textContent = data.serverName || `Server ${data.id}`;
  document.getElementById("provIcon").innerHTML = getIconSvg(info.icon);
  document.getElementById("provStateBadge").textContent = info.badge;

  const extraRef = data.state === "PROVISIONING_FAILED" || data.state === "NEEDS_REVIEW"
    ? ` Contact support with this reference: ${data.id}`
    : "";
  document.getElementById("provMessage").textContent = `${info.msg}${extraRef}`;

  const details = document.getElementById("provDetails");
  if (data.state === "ACTIVE") {
    details.hidden = false;
    setFallbackContent(document.getElementById("provAddress"), data.address, "server.address");
    const panelBtn = document.getElementById("provPanelBtn");
    const panelTodo = document.getElementById("provPanelTodo");
    if (data.panelUrl && /^https?:\/\//i.test(data.panelUrl)) {
      panelBtn.href = data.panelUrl;
      panelBtn.hidden = false;
      panelTodo.hidden = true;
    } else {
      panelBtn.hidden = true;
      panelTodo.hidden = false;
    }
  } else {
    details.hidden = true;
  }

  const invLink = document.getElementById("provInvoiceLink");
  invLink.href = data.orderId ? `/account/invoice.html?order=${encodeURIComponent(data.orderId)}` : "/account/invoice.html";
  invLink.hidden = !info.invoice;
  document.getElementById("provSupportLink").hidden = !info.support;

  const demoActions = document.getElementById("demoBannerActions");
  if (demoActions) {
    demoActions.innerHTML = "";
    if (isDemo && data.state === "PENDING_PAYMENT") {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn btn-primary btn-sm";
      btn.textContent = "Mark as paid";
      btn.addEventListener("click", async () => {
        btn.disabled = true;
        await markDemoServerPaid(serverId).catch(() => {});
        pollOnce(isDemo);
      });
      demoActions.appendChild(btn);
    }
  }
}

async function pollOnce(isDemo) {
  window.clearTimeout(pollTimer);
  if (stopped) return;

  try {
    const data = await getServerStatus(serverId);
    renderStatus(data, isDemo);

    if (FINAL_STATES.has(data.state)) {
      stopped = true;
      document.getElementById("provPollNote").textContent = "";
      return;
    }
  } catch (err) {
    document.getElementById("provMessage").textContent = err.message || "Could not load server status.";
    stopped = true;
    document.getElementById("provRefreshBtn").hidden = false;
    return;
  }

  const elapsed = Date.now() - startedAt;
  if (elapsed >= CAP_AFTER_MS) {
    stopped = true;
    document.getElementById("provPollNote").textContent = "Automatic refresh paused after 10 minutes.";
    document.getElementById("provRefreshBtn").hidden = false;
    return;
  }

  const delay = elapsed >= BACKOFF_AFTER_MS ? 15000 : 5000;
  document.getElementById("provPollNote").textContent = `Checking automatically every ${delay / 1000}s...`;
  if (!document.hidden) {
    pollTimer = window.setTimeout(() => pollOnce(isDemo), delay);
  }
}

async function initProvisioningPage() {
  const user = await requireLogin();
  if (!user) return;
  initScrollReveals();

  serverId = new URLSearchParams(window.location.search).get("server") || "";
  if (!serverId) {
    document.getElementById("provTitle").textContent = "No server selected";
    document.getElementById("provMessage").textContent = "Pass ?server=<id> to view provisioning progress.";
    return;
  }

  const isDemo = await getDemoStatus();
  document.getElementById("provRefreshBtn").addEventListener("click", () => {
    stopped = false;
    startedAt = Date.now();
    document.getElementById("provRefreshBtn").hidden = true;
    pollOnce(isDemo);
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) window.clearTimeout(pollTimer);
    else if (!stopped) pollOnce(isDemo);
  });

  pollOnce(isDemo);
}

initProvisioningPage();
