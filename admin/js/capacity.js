import { adminFetch } from "./adminFetch.js";
import { initAdminShell } from "./shell.js";
import { showToast } from "./toast.js";

const warnBox = document.getElementById("capacityWarnBox");
const summaryText = document.getElementById("capacitySummaryText");
const sellableInput = document.getElementById("sellableMbInput");
const errorBox = document.getElementById("capacityErrorBox");
const byPlanList = document.getElementById("byPlanList");
const serversBody = document.getElementById("capacityServersBody");

async function loadCapacity() {
  const data = await adminFetch("/api/admin/capacity", { method: "GET" });
  summaryText.textContent = `Used: ${data.usedMB} MB / ${data.sellableMB} MB (${data.percent}%)`;
  sellableInput.value = String(data.sellableMB);

  if (data.percent >= 90) {
    warnBox.textContent = `⚠ Critical capacity (${data.percent}%): above 90%. Split the panel and billing onto another VPS or expand capacity before provisioning more servers.`;
    warnBox.hidden = false;
  } else if (data.percent >= 70) {
    warnBox.textContent = `⚠ High capacity (${data.percent}%): above 70%. The plan is to split the panel and billing onto another VPS around 70%.`;
    warnBox.hidden = false;
  } else {
    warnBox.hidden = true;
  }

  byPlanList.textContent = "";
  const byPlan = data.byPlan || [];
  if (!byPlan.length) {
    const p = document.createElement("p");
    p.className = "muted-text";
    p.textContent = "No active or suspended servers.";
    byPlanList.appendChild(p);
  } else {
    byPlan.forEach((b) => {
      const row = document.createElement("div");
      row.className = "health-row";
      const l = document.createElement("span");
      l.textContent = `${b.planName} (${b.count} servers)`;
      const r = document.createElement("span");
      r.textContent = `${b.ramMB} MB`;
      row.appendChild(l);
      row.appendChild(r);
      byPlanList.appendChild(row);
    });
  }

  serversBody.textContent = "";
  (data.servers || []).forEach((s) => {
    const tr = document.createElement("tr");
    [s.id, s.serverName || "—", s.planName, String(s.ramMB), s.status].forEach((v) => {
      const td = document.createElement("td");
      td.textContent = v;
      tr.appendChild(td);
    });
    serversBody.appendChild(tr);
  });
}

async function init() {
  await initAdminShell("Capacity");
  document.getElementById("saveCapacityBtn").addEventListener("click", async () => {
    errorBox.hidden = true;
    try {
      await adminFetch("/api/admin/capacity", {
        method: "PUT",
        body: JSON.stringify({ sellableMB: Number(sellableInput.value) }),
      });
      showToast("Capacity updated.");
      await loadCapacity();
    } catch (err) {
      errorBox.textContent = err.message || "Could not update capacity.";
      errorBox.hidden = false;
    }
  });
  await loadCapacity();
}

init().catch((err) => showToast(err.message || "Failed to load capacity.", "error"));
