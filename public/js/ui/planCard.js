/**
 * Shared Plan Card Renderer (Hover-expand + Click opens plan popup)
 * Used by both index.html (plans preview) and plans.html (full plans grid).
 */

import { getCurrency, isCurrencyRolling } from "../currency.js";
import { escapeHtml } from "./escape.js";
import { ICONS } from "./icons.js";
import { orderUrl, savePendingPlanSelection } from "./orderLink.js";
import { buildPlanPriceHtml, openPlanPopup } from "./planModal.js";

export function getPlanSpecEntries(plan) {
  const cpuText = plan.cpuPercent ? `${plan.cpuPercent}%` : plan.vCoreLabel || `${plan.vCores ?? "—"} vCore`;
  const nvmeText = plan.storageGb !== null && plan.storageGb !== undefined
    ? `${plan.storageGb} GB ${plan.storageType || "NVMe"}`
    : "—";
  return [
    { key: "ram", label: "RAM", value: plan.ramGb !== null && plan.ramGb !== undefined ? `${plan.ramGb} GB` : "—", icon: ICONS.panel },
    { key: "cpu", label: "CPU", value: cpuText, icon: ICONS.editions },
    { key: "nvme", label: "NVMe storage", value: nvmeText, icon: ICONS.storage },
    { key: "location", label: "Location", value: plan.location || "—", icon: ICONS.globe },
    { key: "ports", label: "Ports", value: plan.ports !== null && plan.ports !== undefined ? String(plan.ports) : "—", icon: ICONS.plugins },
    { key: "backups", label: "Backups", value: plan.backups !== null && plan.backups !== undefined ? String(plan.backups) : "—", icon: ICONS.backups },
    { key: "mysql", label: "MySQL databases", value: plan.mysqlDatabases !== null && plan.mysqlDatabases !== undefined ? String(plan.mysqlDatabases) : "—", icon: ICONS.storage },
  ];
}

export function buildPlanSpecRowsHtml(entries) {
  return entries
    .map(
      (row) => `
      <div class="plan-spec-row">
        <dt><span class="plan-spec-icon">${row.icon}</span>${escapeHtml(row.label)}</dt>
        <dd>${escapeHtml(row.value)}</dd>
      </div>`
    )
    .join("");
}

function computeRamStep(ramGb, maxRamGb) {
  const ram = Math.max(0, Number(ramGb) || 0);
  const max = Math.max(ram, Number(maxRamGb) || 16);
  if (max <= 0 || ram <= 0) return 5;
  const pct = Math.round(((ram / max) * 100) / 5) * 5;
  return Math.max(5, Math.min(100, pct));
}

export function createPlanCard(plan, maxRamGb = 16) {
  const currency = getCurrency();
  const isPopular = Boolean(plan.popular || plan.featured);
  const card = document.createElement("article");
  card.className = isPopular ? "card plan-card plan-card--featured" : "card plan-card";
  card.tabIndex = 0;

  const badgeMarkup = isPopular ? `<span class="badge badge-brand">${plan.popular ? "Most popular" : "Recommended"}</span>` : "";
  const entries = getPlanSpecEntries(plan);
  const primarySpecs = entries.slice(0, 4);
  const extraSpecs = entries.slice(4);
  const ramVal = Number(plan.ramGb) || 0;
  const ramStep = computeRamStep(ramVal, maxRamGb);
  const ramLabel = ramVal > 0 ? `${ramVal} GB / ${Math.max(ramVal, Number(maxRamGb) || ramVal)} GB max` : "—";

  card.innerHTML = `
    <div class="plan-card-head">
      <div>
        <h3 class="plan-name">${escapeHtml(plan.name)}</h3>
      </div>
      ${badgeMarkup}
    </div>
    ${buildPlanPriceHtml(plan, currency)}
    <div class="plan-ram-meter" aria-hidden="true">
      <div class="plan-ram-label">
        <span>RAM allocation</span>
        <span>${escapeHtml(ramLabel)}</span>
      </div>
      <div class="plan-ram-track">
        <span class="plan-ram-fill" data-ram-step="${ramStep}"></span>
      </div>
    </div>
    <dl class="plan-specs">
      ${buildPlanSpecRowsHtml(primarySpecs)}
    </dl>
    <div class="plan-card-extra">
      <dl class="plan-specs plan-specs--extra">
        ${buildPlanSpecRowsHtml(extraSpecs)}
      </dl>
    </div>
    <div class="plan-card-actions">
      <a href="${orderUrl()}" class="btn btn-primary btn-block" data-request-plan>Request this plan</a>
    </div>
  `;

  if (isCurrencyRolling()) {
    card.querySelectorAll(".plan-price-amount").forEach((el) => el.classList.add("is-price-rolling"));
  }

  const reqBtn = card.querySelector("[data-request-plan]");
  if (reqBtn) {
    reqBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      savePendingPlanSelection(plan.id, getCurrency());
      openPlanPopup(plan);
    });
  }

  let touchExpanded = false;
  card.addEventListener("touchend", (e) => {
    if (e.target.closest("a, button")) return;
    if (!touchExpanded && !card.classList.contains("is-expanded")) {
      e.preventDefault();
      touchExpanded = true;
      card.classList.add("is-expanded");
    }
  }, { passive: false });

  card.addEventListener("click", (e) => {
    if (e.target.closest("a, button")) return;
    savePendingPlanSelection(plan.id, getCurrency());
    openPlanPopup(plan);
  });

  return card;
}
