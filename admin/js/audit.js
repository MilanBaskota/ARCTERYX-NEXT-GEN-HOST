import { adminFetch } from "./adminFetch.js";
import { initAdminShell } from "./shell.js";
import { showToast } from "./toast.js";

let currentPage = 1;
let totalItems = 0;
const PAGE_LIMIT = 25;

const actionInput = document.getElementById("auditActionInput");
const actorInput = document.getElementById("auditActorInput");
const resultFilter = document.getElementById("auditResultFilter");
const dateInput = document.getElementById("auditDateInput");
const tbody = document.getElementById("auditTableBody");
const pageInfo = document.getElementById("auditPageInfo");
const prevBtn = document.getElementById("prevAuditBtn");
const nextBtn = document.getElementById("nextAuditBtn");

async function loadAudit() {
  const params = new URLSearchParams({ page: String(currentPage), limit: String(PAGE_LIMIT) });
  if (actionInput.value.trim()) params.set("action", actionInput.value.trim());
  if (actorInput.value.trim()) params.set("actor", actorInput.value.trim());
  if (resultFilter.value !== "all") params.set("result", resultFilter.value);
  if (dateInput.value) params.set("date", dateInput.value);

  const data = await adminFetch(`/api/admin/audit?${params.toString()}`, { method: "GET" });
  tbody.textContent = "";
  const items = data.items || [];
  if (!items.length) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = 5;
    td.textContent = "No audit entries match this filter.";
    tr.appendChild(td);
    tbody.appendChild(tr);
  } else {
    items.forEach((e) => {
      const tr = document.createElement("tr");
      [
        e.time ? new Date(e.time).toLocaleString("en-GB", { dateStyle: "short", timeStyle: "medium" }) : "—",
        e.actor,
        e.action,
        e.result,
        e.meta ? JSON.stringify(e.meta) : "—",
      ].forEach((val) => {
        const td = document.createElement("td");
        td.textContent = val;
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
  }

  totalItems = data.total || 0;
  const totalPages = Math.max(1, Math.ceil(totalItems / PAGE_LIMIT));
  pageInfo.textContent = `Page ${currentPage} of ${totalPages} (${totalItems} total)`;
  prevBtn.disabled = currentPage <= 1;
  nextBtn.disabled = currentPage >= totalPages;
}

function bindEvents() {
  let timer = null;
  const reload = () => {
    currentPage = 1;
    loadAudit();
  };
  [actionInput, actorInput].forEach((el) => {
    el.addEventListener("input", () => {
      clearTimeout(timer);
      timer = setTimeout(reload, 200);
    });
  });
  [resultFilter, dateInput].forEach((el) => el.addEventListener("change", reload));
  prevBtn.addEventListener("click", () => {
    if (currentPage > 1) {
      currentPage -= 1;
      loadAudit();
    }
  });
  nextBtn.addEventListener("click", () => {
    const totalPages = Math.max(1, Math.ceil(totalItems / PAGE_LIMIT));
    if (currentPage < totalPages) {
      currentPage += 1;
      loadAudit();
    }
  });
}

async function init() {
  await initAdminShell("Audit log");
  bindEvents();
  await loadAudit();
}

init().catch((err) => showToast(err.message || "Failed to load audit log.", "error"));
