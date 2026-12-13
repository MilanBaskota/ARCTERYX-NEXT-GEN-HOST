import { adminFetch } from "./adminFetch.js";
import { escapeHtml } from "./escape.js";
import { initAdminShell } from "./shell.js";
import { showToast } from "./toast.js";

let activeTab = "plans";
let plans = [];
let addons = [];
let inrToNprRate = 1.6;
let editingItem = null;
let isDirty = false;
let pendingAction = null;

const tabPlansBtn = document.getElementById("tabPlans");
const tabAddonsBtn = document.getElementById("tabAddons");
const theadEl = document.getElementById("catalogTableHead");
const tbodyEl = document.getElementById("catalogTableBody");
const editorPanel = document.getElementById("editorPanel");
const editorTitle = document.getElementById("editorTitle");
const editorPlaceholderBadge = document.getElementById("editorPlaceholderBadge");
const editorErrorBox = document.getElementById("editorErrorBox");
const editorForm = document.getElementById("editorForm");
const planOnlyFields = document.getElementById("planOnlyFields");
const editFeaturedWrap = document.getElementById("editFeaturedWrap");
const saveItemBtn = document.getElementById("saveItemBtn");
const unsavedConfirmBox = document.getElementById("unsavedConfirmBox");

function clearFieldErrors() {
  ["errName", "errEnabled", "errFeatured", "errPriceNpr", "errPriceInr", "errPrices", "errRamGb", "errCpuPercent", "errVCores", "errStorageGb", "errPorts", "errBackups", "errMysqlDatabases", "errHighlights", "errNotes"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.textContent = "";
  });
  editorErrorBox.hidden = true;
  editorErrorBox.textContent = "";
}

function formatPriceCell(val, code) {
  return typeof val === "number" ? `${code} ${val.toLocaleString("en-US")}` : "—";
}

function renderTable() {
  if (activeTab === "plans") {
    theadEl.innerHTML = `
      <tr>
        <th>Plan</th>
        <th>Specs</th>
        <th>NPR</th>
        <th>INR</th>
        <th>Status</th>
        <th>Action</th>
      </tr>
    `;
    tbodyEl.innerHTML = plans
      .map(
        (p) => `
        <tr>
          <td>
            <strong>${escapeHtml(p.name)}</strong>
            ${p.featured ? '<span class="badge-pill badge-popular">Popular</span>' : ""}
          </td>
          <td>${escapeHtml(`${p.ramGb ?? "—"} GB RAM · ${p.cpuPercent ? `${p.cpuPercent}% CPU` : "—"} · ${p.storageGb ?? "—"} GB NVMe`)}</td>
          <td>${escapeHtml(formatPriceCell(p.prices?.NPR, "NPR"))}${p.nprCalculated && !p.nprOverride ? ' <span class="muted-text">(calc)</span>' : ""}</td>
          <td>${escapeHtml(formatPriceCell(p.prices?.INR, "INR"))}</td>
          <td>
            ${p.enabled ? "Enabled" : '<span class="badge-pill badge-off">Disabled</span>'}
            ${p.placeholder ? '<span class="badge-pill badge-placeholder">Placeholder price</span>' : ""}
          </td>
          <td>
            <button type="button" class="btn btn-secondary btn-sm edit-item-btn" data-id="${escapeHtml(p.id)}">Edit</button>
          </td>
        </tr>
      `
      )
      .join("");
  } else {
    theadEl.innerHTML = `
      <tr>
        <th>Add-on</th>
        <th>Unit</th>
        <th>NPR</th>
        <th>INR</th>
        <th>Status</th>
        <th>Action</th>
      </tr>
    `;
    tbodyEl.innerHTML = addons
      .map(
        (a) => `
        <tr>
          <td><strong>${escapeHtml(a.name)}</strong></td>
          <td>${escapeHtml(a.unit || "—")}</td>
          <td>${escapeHtml(formatPriceCell(a.prices?.NPR, "NPR"))}</td>
          <td>${escapeHtml(formatPriceCell(a.prices?.INR, "INR"))}</td>
          <td>
            ${a.enabled ? "Enabled" : '<span class="badge-pill badge-off">Disabled</span>'}
            ${a.placeholder ? '<span class="badge-pill badge-placeholder">Placeholder price</span>' : ""}
          </td>
          <td>
            <button type="button" class="btn btn-secondary btn-sm edit-item-btn" data-id="${escapeHtml(a.id)}">Edit</button>
          </td>
        </tr>
      `
      )
      .join("");
  }
}

function openEditor(id) {
  const list = activeTab === "plans" ? plans : addons;
  const item = list.find((x) => x && x.id === id);
  if (!item) return;

  editingItem = item;
  isDirty = false;
  unsavedConfirmBox.hidden = true;
  clearFieldErrors();

  editorTitle.textContent = `Edit ${activeTab === "plans" ? "plan" : "add-on"}: ${item.name}`;
  editorPlaceholderBadge.hidden = !item.placeholder;
  const finalStateBadge = document.getElementById("editPricesFinalStateBadge");
  if (finalStateBadge) {
    finalStateBadge.hidden = !item.placeholder;
  }
  const pricesFinalBox = document.getElementById("editPricesFinal");
  if (pricesFinalBox) {
    pricesFinalBox.checked = false;
  }

  document.getElementById("editName").value = item.name || "";
  document.getElementById("editEnabled").checked = Boolean(item.enabled);
  document.getElementById("editPriceNpr").value = typeof item.prices?.NPR === "number" ? String(item.prices.NPR) : "";
  document.getElementById("editPriceInr").value = typeof item.prices?.INR === "number" ? String(item.prices.INR) : "";

  const isPlan = activeTab === "plans";
  planOnlyFields.hidden = !isPlan;
  editFeaturedWrap.hidden = !isPlan;

  if (isPlan) {
    document.getElementById("editFeatured").checked = Boolean(item.featured);
    document.getElementById("editNprOverride").checked = Boolean(item.nprOverride);
    document.getElementById("editIcon").value = item.icon || "";
    document.getElementById("editLocation").value = item.location || "";
    document.getElementById("editRegPriceNpr").value = typeof item.regularPrices?.NPR === "number" ? String(item.regularPrices.NPR) : "";
    document.getElementById("editRegPriceInr").value = typeof item.regularPrices?.INR === "number" ? String(item.regularPrices.INR) : "";
    document.getElementById("editOfferEnabled").checked = Boolean(item.offer?.enabled);
    document.getElementById("editOfferLabel").value = item.offer?.label || "";
    document.getElementById("editOfferEndsAt").value = item.offer?.endsAt ? String(item.offer.endsAt).slice(0, 10) : "";
    updateDiscountReadout();
    document.getElementById("editRamGb").value = String(item.ramGb ?? "");
    document.getElementById("editCpuPercent").value = String(item.cpuPercent ?? "");
    document.getElementById("editVCores").value = String(item.vCores ?? "");
    document.getElementById("editStorageGb").value = String(item.storageGb ?? "");
    document.getElementById("editPorts").value = String(item.ports ?? "");
    document.getElementById("editBackups").value = String(item.backups ?? "");
    document.getElementById("editMysqlDatabases").value = String(item.mysqlDatabases ?? "");
    document.getElementById("editHighlights").value = Array.isArray(item.highlights) ? item.highlights.join("\n") : "";
    document.getElementById("editNotes").value = item.notes || "";
  }

  editorPanel.hidden = false;
  editorPanel.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function closeEditor() {
  editingItem = null;
  isDirty = false;
  editorPanel.hidden = true;
  unsavedConfirmBox.hidden = true;
  clearFieldErrors();
}

function guardUnsaved(fn) {
  if (editorPanel.hidden || !isDirty) {
    fn();
    return;
  }
  pendingAction = fn;
  unsavedConfirmBox.hidden = false;
}

function switchTab(nextTab) {
  if (activeTab === nextTab) return;
  guardUnsaved(() => {
    closeEditor();
    activeTab = nextTab;
    tabPlansBtn.classList.toggle("is-active", nextTab === "plans");
    tabAddonsBtn.classList.toggle("is-active", nextTab === "addons");
    tabPlansBtn.setAttribute("aria-selected", String(nextTab === "plans"));
    tabAddonsBtn.setAttribute("aria-selected", String(nextTab === "addons"));
    renderTable();
  });
}

function parseOptionalInt(raw) {
  const trimmed = String(raw ?? "").trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : NaN;
}

function applyFieldErrors(fields) {
  if (!fields || typeof fields !== "object") return;
  const map = {
    name: "errName",
    enabled: "errEnabled",
    featured: "errFeatured",
    "prices.NPR": "errPriceNpr",
    "prices.INR": "errPriceInr",
    prices: "errPrices",
    ramGb: "errRamGb",
    vCores: "errVCores",
    storageGb: "errStorageGb",
    backups: "errBackups",
    highlights: "errHighlights",
    notes: "errNotes",
  };
  Object.entries(fields).forEach(([key, msg]) => {
    const target = document.getElementById(map[key] || "");
    if (target) target.textContent = String(msg);
  });
}

async function loadCatalog() {
  const [plansRes, addonsRes, rateRes] = await Promise.all([
    adminFetch("/api/admin/catalog/plans", { method: "GET" }),
    adminFetch("/api/admin/catalog/addons", { method: "GET" }),
    adminFetch("/api/admin/catalog/rate", { method: "GET" }).catch(() => ({ inrToNprRate: 1.6 })),
  ]);
  plans = Array.isArray(plansRes) ? plansRes : [];
  addons = Array.isArray(addonsRes) ? addonsRes : [];
  if (rateRes && typeof rateRes.inrToNprRate === "number") {
    inrToNprRate = rateRes.inrToNprRate;
    const rateInput = document.getElementById("inrToNprRateInput");
    if (rateInput) rateInput.value = String(inrToNprRate);
  }
  renderTable();
}

function updateDiscountReadout() {
  const el = document.getElementById("discountReadoutText");
  if (!el) return;
  const sellNpr = parseOptionalInt(document.getElementById("editPriceNpr").value);
  const regNpr = parseOptionalInt(document.getElementById("editRegPriceNpr")?.value);
  const sellInr = parseOptionalInt(document.getElementById("editPriceInr").value);
  const regInr = parseOptionalInt(document.getElementById("editRegPriceInr")?.value);
  const pct = (reg, sell) => (reg && sell && reg > sell ? Math.round(((reg - sell) / reg) * 100) : 0);
  const dNpr = pct(regNpr, sellNpr);
  const dInr = pct(regInr, sellInr);
  el.textContent = `Discount: NPR ${dNpr}% · INR ${dInr}%`;
}

function bindEvents() {
  tabPlansBtn.addEventListener("click", () => switchTab("plans"));
  tabAddonsBtn.addEventListener("click", () => switchTab("addons"));

  tbodyEl.addEventListener("click", (e) => {
    const btn = e.target.closest(".edit-item-btn");
    if (!btn) return;
    const id = btn.getAttribute("data-id");
    guardUnsaved(() => openEditor(id));
  });

  document.getElementById("saveRateBtn")?.addEventListener("click", async () => {
    const rateInput = document.getElementById("inrToNprRateInput");
    const nextRate = Number(rateInput?.value);
    if (!Number.isFinite(nextRate) || nextRate < 0.1 || nextRate > 10) {
      showToast("Conversion rate must be between 0.1 and 10.", "error");
      return;
    }
    try {
      await adminFetch("/api/admin/catalog/rate", {
        method: "PUT",
        body: JSON.stringify({ inrToNprRate: nextRate }),
      });
      await loadCatalog();
      showToast("INR → NPR rate updated and non-overridden plans recalculated.");
    } catch (err) {
      showToast(err.message || "Could not update conversion rate.", "error");
    }
  });

  document.getElementById("editPriceInr")?.addEventListener("input", () => {
    if (activeTab !== "plans") return;
    if (document.getElementById("editNprOverride")?.checked) return;
    const inrVal = parseOptionalInt(document.getElementById("editPriceInr").value);
    if (typeof inrVal === "number" && inrVal >= 0) {
      document.getElementById("editPriceNpr").value = String(Math.round((inrVal * inrToNprRate) / 5) * 5);
    }
  });

  editorForm.addEventListener("input", () => {
    isDirty = true;
    updateDiscountReadout();
  });
  editorForm.addEventListener("change", () => {
    isDirty = true;
  });

  document.getElementById("closeEditorBtn").addEventListener("click", () => guardUnsaved(closeEditor));
  document.getElementById("cancelEditBtn").addEventListener("click", () => guardUnsaved(closeEditor));

  document.getElementById("discardChangesBtn").addEventListener("click", () => {
    const fn = pendingAction;
    pendingAction = null;
    isDirty = false;
    unsavedConfirmBox.hidden = true;
    if (typeof fn === "function") fn();
  });

  document.getElementById("keepEditingBtn").addEventListener("click", () => {
    pendingAction = null;
    unsavedConfirmBox.hidden = true;
  });

  editorForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!editingItem) return;
    clearFieldErrors();

    const payload = {
      name: document.getElementById("editName").value.trim(),
      enabled: document.getElementById("editEnabled").checked,
      pricesFinal: Boolean(document.getElementById("editPricesFinal")?.checked),
      prices: {
        NPR: parseOptionalInt(document.getElementById("editPriceNpr").value),
        INR: parseOptionalInt(document.getElementById("editPriceInr").value),
      },
    };

    if (activeTab === "plans") {
      payload.featured = document.getElementById("editFeatured").checked;
      payload.nprOverride = document.getElementById("editNprOverride").checked;
      payload.icon = document.getElementById("editIcon").value.trim();
      payload.location = document.getElementById("editLocation").value.trim();
      payload.regularPrices = {
        NPR: parseOptionalInt(document.getElementById("editRegPriceNpr").value),
        INR: parseOptionalInt(document.getElementById("editRegPriceInr").value),
      };
      payload.offer = {
        enabled: document.getElementById("editOfferEnabled").checked,
        label: document.getElementById("editOfferLabel").value.trim(),
        endsAt: document.getElementById("editOfferEndsAt").value.trim() || null,
      };
      payload.ramGb = parseOptionalInt(document.getElementById("editRamGb").value);
      payload.cpuPercent = parseOptionalInt(document.getElementById("editCpuPercent").value);
      payload.vCores = parseOptionalInt(document.getElementById("editVCores").value);
      payload.storageGb = parseOptionalInt(document.getElementById("editStorageGb").value);
      payload.ports = parseOptionalInt(document.getElementById("editPorts").value);
      payload.backups = parseOptionalInt(document.getElementById("editBackups").value);
      payload.mysqlDatabases = parseOptionalInt(document.getElementById("editMysqlDatabases").value);
      payload.notes = document.getElementById("editNotes").value.trim();
    }

    saveItemBtn.disabled = true;
    saveItemBtn.textContent = "Saving...";

    try {
      const endpoint =
        activeTab === "plans"
          ? `/api/admin/catalog/plans/${encodeURIComponent(editingItem.id)}`
          : `/api/admin/catalog/addons/${encodeURIComponent(editingItem.id)}`;

      await adminFetch(endpoint, {
        method: "PUT",
        body: JSON.stringify(payload),
      });

      await loadCatalog();
      closeEditor();
      showToast("Catalog item saved.");
    } catch (err) {
      applyFieldErrors(err.details?.fields);
      editorErrorBox.textContent = err.message || "Could not save changes.";
      editorErrorBox.hidden = false;
    } finally {
      saveItemBtn.disabled = false;
      saveItemBtn.textContent = "Save changes";
    }
  });
}

async function init() {
  try {
    await initAdminShell("Plans & add-ons");
    bindEvents();
    await loadCatalog();
  } catch {
    // 401 handled by adminFetch
  }
}

init();
