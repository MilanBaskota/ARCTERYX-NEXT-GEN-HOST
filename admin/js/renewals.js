import { adminFetch } from "./adminFetch.js";
import { initAdminShell } from "./shell.js";
import { showToast } from "./toast.js";

const groupDueSoon = document.getElementById("groupDueSoon");
const groupOverdue = document.getElementById("groupOverdue");
const groupSuspendDue = document.getElementById("groupSuspendDue");
const groupDeleteDue = document.getElementById("groupDeleteDue");

const renDialog = document.getElementById("renewalPayDialog");
const renError = document.getElementById("renPayError");
const renReactivateWrap = document.getElementById("renReactivateWrap");
const renReactivate = document.getElementById("renReactivate");

function getTodayYmdKathmandu() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kathmandu",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function renderGroup(container, items, allowPay = true) {
  container.textContent = "";
  if (!items.length) {
    const p = document.createElement("p");
    p.className = "muted-text";
    p.textContent = "None";
    container.appendChild(p);
    return;
  }
  items.forEach((s) => {
    const div = document.createElement("div");
    div.className = "timeline-entry";
    const span = document.createElement("span");
    span.textContent = `${s.id} (${s.serverName || s.planName}) · ${s.status} · renews ${s.renewsOn} (grace ends ${s.renewalFlags?.graceEnds || "—"}) `;
    div.appendChild(span);
    if (allowPay && s.status !== "terminated") {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn btn-primary btn-sm";
      btn.textContent = "Record renewal payment";
      btn.addEventListener("click", () => openRenewalDialog(s));
      div.appendChild(btn);
    }
    container.appendChild(div);
  });
}

function openRenewalDialog(s) {
  renError.hidden = true;
  document.getElementById("renServerId").value = s.id;
  document.getElementById("renRequestRef").value = s.requestReference;
  document.getElementById("renCurrency").value = s.currency;
  document.getElementById("renAmount").value = ((s.quotedMinor || 0) / 100).toFixed(2);
  document.getElementById("renReceivedOn").value = getTodayYmdKathmandu();
  document.getElementById("renVerified").checked = false;
  renReactivate.checked = false;
  renReactivateWrap.hidden = s.status !== "suspended";
  renDialog.hidden = false;
  renDialog.focus();
}

async function loadRenewals() {
  const data = await adminFetch("/api/admin/servers?limit=100", { method: "GET" });
  const items = data.items || [];
  renderGroup(groupDueSoon, items.filter((s) => s.renewalFlags?.dueSoon));
  renderGroup(groupOverdue, items.filter((s) => s.renewalFlags?.overdue));
  renderGroup(groupSuspendDue, items.filter((s) => s.renewalFlags?.suspendDue));
  renderGroup(groupDeleteDue, items.filter((s) => s.renewalFlags?.deleteDue), false);
}

function bindEvents() {
  document.getElementById("closeRenPayBtn").addEventListener("click", () => {
    renDialog.hidden = true;
  });

  document.getElementById("renPayForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    renError.hidden = true;
    try {
      await adminFetch("/api/admin/payments", {
        method: "POST",
        body: JSON.stringify({
          kind: "payment",
          serverId: document.getElementById("renServerId").value,
          requestReference: document.getElementById("renRequestRef").value,
          currency: document.getElementById("renCurrency").value,
          amount: document.getElementById("renAmount").value.trim(),
          receivedOn: document.getElementById("renReceivedOn").value,
          method: document.getElementById("renMethod").value.trim(),
          txnRef: document.getElementById("renTxnRef").value.trim(),
          verifiedInOwnAccount: document.getElementById("renVerified").checked,
          reactivateServer: renReactivate.checked,
          clientKey: crypto.randomUUID(),
        }),
      });
      renDialog.hidden = true;
      e.target.reset();
      showToast("Renewal payment recorded.");
      await loadRenewals();
    } catch (err) {
      renError.textContent = err.message || "Could not record renewal payment.";
      renError.hidden = false;
    }
  });
}

async function init() {
  await initAdminShell("Renewals");
  bindEvents();
  await loadRenewals();
}

init().catch((err) => showToast(err.message || "Failed to load renewals.", "error"));
