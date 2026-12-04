/**
 * Order Stepper DOM Renderers (used by public/js/pages/order.js)
 * Renders Plan, Add-ons, Software/Version, and Location steps.
 */

import { formatPrice, getCurrency } from "../currency.js";
import { escapeHtml } from "./escape.js";

export function renderPlansStep(state, catalog, onChange) {
  const grid = document.getElementById("orderPlansGrid");
  const empty = document.getElementById("orderPlansEmpty");
  const enabledPlans = catalog.plans.filter((p) => p.enabled !== false);
  empty.hidden = enabledPlans.length > 0;
  if (!state.planId && enabledPlans[0]) state.planId = enabledPlans[0].id;

  const currency = getCurrency();
  grid.innerHTML = enabledPlans
    .map((p) => `
      <button type="button" class="choice-card ${p.id === state.planId ? "is-selected" : ""}" data-plan-choice="${escapeHtml(p.id)}">
        <strong>${escapeHtml(p.name)}</strong>
        <span>${escapeHtml(p.ramGb)} GB RAM &middot; ${escapeHtml(p.storageGb)} GB ${escapeHtml(p.storageType || "NVMe")}</span>
        <strong>${escapeHtml(formatPrice(p.prices, currency))} / month</strong>
      </button>
    `)
    .join("");

  grid.querySelectorAll("[data-plan-choice]").forEach((btn) => {
    btn.addEventListener("click", () => onChange(btn.getAttribute("data-plan-choice")));
  });

  const plan = catalog.plans.find((p) => p.id === state.planId);
  const periodSel = document.getElementById("billingPeriodSelect");
  const periods = Array.isArray(plan?.billingPeriods) && plan.billingPeriods.length ? plan.billingPeriods : ["monthly"];
  if (!periods.includes(state.billingPeriod)) state.billingPeriod = periods[0];
  periodSel.innerHTML = periods.map((per) => `<option value="${escapeHtml(per)}">${escapeHtml(per)}</option>`).join("");
  periodSel.value = state.billingPeriod;
}

export function renderAddonsStep(state, catalog, onQtyChange) {
  const listEl = document.getElementById("orderAddonsList");
  const emptyEl = document.getElementById("orderAddonsEmpty");
  const enabledAddons = catalog.addons.filter((a) => a.enabled !== false);
  emptyEl.hidden = enabledAddons.length > 0;
  const currency = getCurrency();

  listEl.innerHTML = enabledAddons
    .map((a) => {
      const min = Number.isFinite(a.min) ? a.min : 0;
      const qty = state.addons[a.id] ?? min;
      state.addons[a.id] = qty;
      return `
        <div class="addon-row">
          <div>
            <strong>${escapeHtml(a.name)}</strong>
            <div class="muted-note">${escapeHtml(formatPrice(a.prices, currency))} / month</div>
          </div>
          <div class="qty-controls">
            <button type="button" class="btn btn-secondary btn-sm" data-addon-dec="${escapeHtml(a.id)}" aria-label="Decrease ${escapeHtml(a.name)}">-</button>
            <span class="qty-value" id="qty-${escapeHtml(a.id)}">${qty}</span>
            <button type="button" class="btn btn-secondary btn-sm" data-addon-inc="${escapeHtml(a.id)}" aria-label="Increase ${escapeHtml(a.name)}">+</button>
          </div>
        </div>
      `;
    })
    .join("");

  listEl.querySelectorAll("[data-addon-dec], [data-addon-inc]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.getAttribute("data-addon-dec") || btn.getAttribute("data-addon-inc");
      const addon = enabledAddons.find((a) => a.id === id);
      const min = Number.isFinite(addon?.min) ? addon.min : 0;
      const max = Number.isFinite(addon?.max) ? addon.max : Infinity;
      const delta = btn.hasAttribute("data-addon-inc") ? 1 : -1;
      state.addons[id] = Math.max(min, Math.min(max, (state.addons[id] ?? min) + delta));
      document.getElementById(`qty-${id}`).textContent = String(state.addons[id]);
      onQtyChange();
    });
  });
}

export function renderSoftwareStep(state, catalog, onSoftwareChange) {
  const plan = catalog.plans.find((p) => p.id === state.planId);
  const allowPlugins = Boolean(plan?.supports?.plugins);
  const allowMods = Boolean(plan?.supports?.mods);
  const allowed = plan
    ? catalog.software.filter((sw) => (!sw.supportsPlugins || allowPlugins) && (!sw.supportsMods || allowMods))
    : [];

  const grid = document.getElementById("orderSoftwareGrid");
  const empty = document.getElementById("orderSoftwareEmpty");
  const hint = document.getElementById("softwarePlanHint");
  const verSel = document.getElementById("softwareVersionSelect");

  hint.textContent = plan ? `Compatible with ${plan.name} plan (${plan.supports?.mods ? "plugins and mods" : "plugins only"}).` : "";
  empty.hidden = allowed.length > 0;
  if (!allowed.find((s) => s.id === state.softwareId)) state.softwareId = allowed[0]?.id || "";

  grid.innerHTML = allowed
    .map((sw) => `
      <button type="button" class="choice-card ${sw.id === state.softwareId ? "is-selected" : ""}" data-sw-choice="${escapeHtml(sw.id)}">
        <strong>${escapeHtml(sw.name)}</strong>
        <span class="badge">${escapeHtml(sw.edition)}</span>
      </button>
    `)
    .join("");

  grid.querySelectorAll("[data-sw-choice]").forEach((btn) => {
    btn.addEventListener("click", () => onSoftwareChange(btn.getAttribute("data-sw-choice")));
  });

  const activeSw = allowed.find((s) => s.id === state.softwareId);
  const versions = Array.isArray(activeSw?.versions) ? activeSw.versions : [];
  if (!versions.includes(state.version)) state.version = versions[0] || "";
  verSel.innerHTML = versions.map((v) => `<option value="${escapeHtml(v)}">${escapeHtml(v)}</option>`).join("");
  verSel.value = state.version;
}

export function renderLocationsStep(state, catalog, onLocationChange) {
  const wrap = document.getElementById("orderLocationsWrap");
  const empty = document.getElementById("orderLocationsEmpty");
  const locs = catalog.locations;
  empty.hidden = locs.length > 0;
  if (!locs.length) return;
  if (!state.locationId) state.locationId = locs[0].id;

  if (locs.length === 1) {
    wrap.innerHTML = `<p><strong>${escapeHtml(locs[0].cityCountry)}</strong> — ${escapeHtml(locs[0].note || "")}</p>`;
    return;
  }
  wrap.innerHTML = locs
    .map((loc) => `
      <label class="checkbox-field">
        <input type="radio" name="orderLocation" value="${escapeHtml(loc.id)}" ${loc.id === state.locationId ? "checked" : ""}>
        <span><strong>${escapeHtml(loc.cityCountry)}</strong> — ${escapeHtml(loc.note || "")}</span>
      </label>
    `)
    .join("");
  wrap.querySelectorAll('input[name="orderLocation"]').forEach((r) => {
    r.addEventListener("change", () => onLocationChange(r.value));
  });
}
