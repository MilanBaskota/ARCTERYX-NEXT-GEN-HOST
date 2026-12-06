import { adminFetch } from "./adminFetch.js";
import { initAdminShell } from "./shell.js";
import { showToast } from "./toast.js";

let currentServer = null;
let pendingStatus = null;

const statusFilter = document.getElementById("serverStatusFilter");
const dueFilter = document.getElementById("serverDueFilter");
const searchInput = document.getElementById("serverSearchInput");
const tbody = document.getElementById("serversTableBody");
const detailPanel = document.getElementById("serverDetailPanel");
const detailHeading = document.getElementById("srvDetailHeading");
const detailStatus = document.getElementById("srvDetailStatus");
const detailError = document.getElementById("srvDetailError");
const detailMeta = document.getElementById("srvDetailMeta");
const editPanelId = document.getElementById("srvEditPanelId");
const editAddress = document.getElementById("srvEditAddress");
const editRenewsOn = document.getElementById("srvEditRenewsOn");
const editNote = document.getElementById("srvEditNote");
const statusActions = document.getElementById("srvStatusActions");
const confirmBox = document.getElementById("srvConfirmBox");
const confirmText = document.getElementById("srvConfirmText");
const historyList = document.getElementById("srvHistoryList");

async function loadServers() {
  const params = new URLSearchParams();
  if (statusFilter.value !== "all") params.set("status", statusFilter.value);
  if (dueFilter.value !== "all") params.set("due", dueFilter.value);
  const q = searchInput.value.trim();
  if (q) params.set("q", q);
  const data = await adminFetch(`/api/admin/servers?${params.toString()}`, { method: "GET" });
  tbody.textContent = "";
  const items = data.items || [];
  if (!items.length) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = 6;
    td.textContent = "No servers match this filter.";
    tr.appendChild(td);
    tbody.appendChild(tr);
    return;
  }
  items.forEach((s) => {
    const tr = document.createElement("tr");
    const idTd = document.createElement("td");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn-link mono";
    btn.textContent = s.id;
    btn.addEventListener("click", () => renderDetail(s));
    idTd.appendChild(btn);
    tr.appendChild(idTd);

    [s.serverName || "—", s.planName, `${s.ramMB} MB`, s.renewsOn, s.status].forEach((val) => {
      const td = document.createElement("td");
      td.textContent = val;
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  });
}

function renderDetail(s) {
  currentServer = s;
  detailError.hidden = true;
  confirmBox.hidden = true;
  pendingStatus = null;

  detailHeading.textContent = `${s.id} — ${s.serverName || s.planName}`;
  detailStatus.className = `status-pill ${s.status === "active" ? "status-pill--answered" : s.status === "suspended" ? "status-pill--contacted" : "status-pill--rejected"}`;
  detailStatus.textContent = s.status;

  detailMeta.textContent = "";
  [
    ["Customer", s.customerId],
    ["Request", s.requestReference],
    ["Plan", `${s.planName} (${s.ramMB} MB, ${s.diskGB} GB, ${s.vcores} vCores)`],
    ["Software", `${s.software} ${s.softwareVersion || ""}`.trim()],
    ["Period start", s.periodStart],
    ["Price", `${s.currency} ${(s.quotedMinor / 100).toFixed(2)}`],
  ].forEach(([k, v]) => {
    const div = document.createElement("div");
    div.className = "detail-item";
    const dt = document.createElement("dt");
    dt.textContent = k;
    const dd = document.createElement("dd");
    dd.textContent = v;
    div.appendChild(dt);
    div.appendChild(dd);
    detailMeta.appendChild(div);
  });

  editPanelId.value = s.panelServerId || "";
  editAddress.value = s.address || "";
  editRenewsOn.value = s.renewsOn || "";
  editNote.value = "";

  statusActions.textContent = "";
  (s.allowedMoves || []).forEach((nextStatus) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = nextStatus === "terminated" ? "btn btn-danger btn-sm" : "btn btn-primary btn-sm";
    btn.textContent = `Mark ${nextStatus}`;
    btn.addEventListener("click", () => {
      if (nextStatus === "terminated") {
        pendingStatus = nextStatus;
        confirmText.textContent = `Terminate ${s.id}? This is final and cannot be undone.`;
        confirmBox.hidden = false;
      } else {
        patchServer({ status: nextStatus });
      }
    });
    statusActions.appendChild(btn);
  });

  historyList.textContent = "";
  (s.history || []).forEach((h) => {
    const div = document.createElement("div");
    div.className = "timeline-entry";
    div.textContent = `${h.at} · ${h.from || "new"} → ${h.to} (${h.by})${h.note ? ` — ${h.note}` : ""}`;
    historyList.appendChild(div);
  });

  detailPanel.hidden = false;
  detailPanel.focus();
}

async function patchServer(fields) {
  if (!currentServer) return;
  detailError.hidden = true;
  try {
    const res = await adminFetch(`/api/admin/servers/${encodeURIComponent(currentServer.id)}`, {
      method: "PATCH",
      body: JSON.stringify({ ...fields, expectedVersion: currentServer.version }),
    });
    renderDetail(res.server);
    await loadServers();
    showToast("Server updated.");
  } catch (err) {
    detailError.textContent = err.message || "Could not update server.";
    detailError.hidden = false;
  }
}

function bindEvents() {
  statusFilter.addEventListener("change", loadServers);
  dueFilter.addEventListener("change", loadServers);
  let t = null;
  searchInput.addEventListener("input", () => {
    clearTimeout(t);
    t = setTimeout(loadServers, 200);
  });
  document.getElementById("closeSrvDetailBtn").addEventListener("click", () => {
    detailPanel.hidden = true;
    currentServer = null;
  });
  document.getElementById("saveSrvFieldsBtn").addEventListener("click", () => {
    patchServer({
      panelServerId: editPanelId.value.trim(),
      address: editAddress.value.trim(),
      renewsOn: editRenewsOn.value,
      note: editNote.value.trim(),
    });
  });
  document.getElementById("srvConfirmYesBtn").addEventListener("click", () => {
    if (pendingStatus) {
      const next = pendingStatus;
      pendingStatus = null;
      confirmBox.hidden = true;
      patchServer({ status: next });
    }
  });
  document.getElementById("srvConfirmNoBtn").addEventListener("click", () => {
    pendingStatus = null;
    confirmBox.hidden = true;
  });
}

async function init() {
  await initAdminShell("Servers");
  bindEvents();
  await loadServers();
}

init().catch((err) => showToast(err.message || "Failed to load servers.", "error"));
