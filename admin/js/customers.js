import { adminFetch } from "./adminFetch.js";
import { initAdminShell } from "./shell.js";
import { showToast } from "./toast.js";

let currentCust = null;

const statusFilter = document.getElementById("customerStatusFilter");
const searchInput = document.getElementById("customerSearchInput");
const tbody = document.getElementById("customersTableBody");
const newCustomerBox = document.getElementById("newCustomerBox");
const newCustomerError = document.getElementById("newCustomerError");
const detailPanel = document.getElementById("customerDetailPanel");
const detailHeading = document.getElementById("custDetailHeading");
const detailStatus = document.getElementById("custDetailStatus");
const detailError = document.getElementById("custDetailError");
const detailMeta = document.getElementById("custDetailMeta");
const notesInput = document.getElementById("custNotesInput");
const statusSelect = document.getElementById("custStatusSelect");
const serversList = document.getElementById("custServersList");
const requestsList = document.getElementById("custRequestsList");

async function loadCustomers() {
  const params = new URLSearchParams();
  if (statusFilter.value !== "all") params.set("status", statusFilter.value);
  const q = searchInput.value.trim();
  if (q) params.set("q", q);
  const data = await adminFetch(`/api/admin/customers?${params.toString()}`, { method: "GET" });
  tbody.textContent = "";
  const items = data.items || [];
  if (!items.length) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = 6;
    td.textContent = "No customers found.";
    tr.appendChild(td);
    tbody.appendChild(tr);
    return;
  }
  items.forEach((c) => {
    const tr = document.createElement("tr");
    const idTd = document.createElement("td");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn-link mono";
    btn.textContent = c.id;
    btn.addEventListener("click", () => openCustomer(c.id));
    idTd.appendChild(btn);
    tr.appendChild(idTd);

    [c.displayName, `${c.contactMethod}: ${c.contact}`, c.country || "—", String((c.requestReferences || []).length), c.status].forEach((val) => {
      const td = document.createElement("td");
      td.textContent = val;
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  });
}

async function openCustomer(id) {
  const data = await adminFetch(`/api/admin/customers/${encodeURIComponent(id)}`, { method: "GET" });
  const c = data.customer;
  currentCust = c;
  detailError.hidden = true;
  detailHeading.textContent = `${c.id} — ${c.displayName}`;
  detailStatus.className = `status-pill ${c.status === "active" ? "status-pill--answered" : "status-pill--closed"}`;
  detailStatus.textContent = c.status;

  detailMeta.textContent = "";
  const totals = data.paymentTotals || { NPR: 0, INR: 0 };
  [
    ["Contact", `${c.contactMethod}: ${c.contact}`],
    ["Country", c.country || "—"],
    ["NPR total", `NPR ${(totals.NPR / 100).toFixed(2)}`],
    ["INR total", `INR ${(totals.INR / 100).toFixed(2)}`],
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

  notesInput.value = c.notes || "";
  statusSelect.value = c.status;

  serversList.textContent = "";
  (data.servers || []).forEach((s) => {
    const div = document.createElement("div");
    div.className = "timeline-entry";
    div.textContent = `${s.id} · ${s.serverName} · ${s.planName} (${s.ramMB} MB) · ${s.status} · renews ${s.renewsOn}`;
    serversList.appendChild(div);
  });
  if (!(data.servers || []).length) {
    const p = document.createElement("p");
    p.className = "muted-text";
    p.textContent = "No servers yet.";
    serversList.appendChild(p);
  }

  requestsList.textContent = "";
  (data.requests || []).forEach((r) => {
    const div = document.createElement("div");
    div.className = "timeline-entry";
    div.textContent = `${r.reference} · ${r.planName} · ${r.currency} ${r.quotedPrice} · ${r.status}`;
    requestsList.appendChild(div);
  });

  detailPanel.hidden = false;
  detailPanel.focus();
}

function bindEvents() {
  statusFilter.addEventListener("change", loadCustomers);
  let t = null;
  searchInput.addEventListener("input", () => {
    clearTimeout(t);
    t = setTimeout(loadCustomers, 200);
  });

  document.getElementById("newCustomerBtn").addEventListener("click", () => {
    newCustomerBox.hidden = false;
  });
  document.getElementById("cancelNewCustomerBtn").addEventListener("click", () => {
    newCustomerBox.hidden = true;
  });
  document.getElementById("newCustomerForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    newCustomerError.hidden = true;
    try {
      await adminFetch("/api/admin/customers", {
        method: "POST",
        body: JSON.stringify({
          displayName: document.getElementById("newCustName").value.trim(),
          contactMethod: document.getElementById("newCustMethod").value.trim(),
          contact: document.getElementById("newCustContact").value.trim(),
          country: document.getElementById("newCustCountry").value.trim(),
        }),
      });
      newCustomerBox.hidden = true;
      e.target.reset();
      showToast("Customer created.");
      await loadCustomers();
    } catch (err) {
      newCustomerError.textContent = err.message || "Could not create customer.";
      newCustomerError.hidden = false;
    }
  });

  document.getElementById("closeCustDetailBtn").addEventListener("click", () => {
    detailPanel.hidden = true;
    const resetBox = document.getElementById("custResetBox");
    if (resetBox) resetBox.hidden = true;
    currentCust = null;
  });

  document.getElementById("resetCustPwBtn")?.addEventListener("click", async () => {
    if (!currentCust) return;
    detailError.hidden = true;
    const resetBox = document.getElementById("custResetBox");
    const resetText = document.getElementById("custResetText");
    if (resetBox) resetBox.hidden = true;
    try {
      const res = await adminFetch(`/api/admin/customers/${encodeURIComponent(currentCust.id)}/reset-password`, {
        method: "POST",
        body: "{}",
      });
      if (resetText) {
        resetText.textContent = `One-time reset code for ${res.email} (expires in 30 minutes, shown once): ${res.resetCode}`;
      }
      if (resetBox) resetBox.hidden = false;
      showToast("Reset code generated.");
    } catch (err) {
      detailError.textContent = err.message || "Could not generate reset code.";
      detailError.hidden = false;
    }
  });

  document.getElementById("saveCustBtn").addEventListener("click", async () => {
    if (!currentCust) return;
    detailError.hidden = true;
    try {
      const res = await adminFetch(`/api/admin/customers/${encodeURIComponent(currentCust.id)}`, {
        method: "PATCH",
        body: JSON.stringify({
          notes: notesInput.value.trim(),
          status: statusSelect.value,
          expectedVersion: currentCust.version,
        }),
      });
      currentCust = res.customer;
      showToast("Customer updated.");
      await loadCustomers();
    } catch (err) {
      detailError.textContent = err.message || "Could not update customer.";
      detailError.hidden = false;
    }
  });
}

async function init() {
  await initAdminShell("Customers");
  bindEvents();
  await loadCustomers();
}

init().catch((err) => showToast(err.message || "Failed to load customers.", "error"));
