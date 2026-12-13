/**
 * Shared Plan Card Renderer (Hover-expand + Click opens plan popup)
 * Used by both index.html (plans preview) and plans.html (full plans grid).
 */

import { getCurrency } from "../currency.js";
import { escapeHtml } from "./escape.js";
import { orderUrl, savePendingPlanSelection } from "./orderLink.js";
import { buildPlanPriceHtml, openPlanPopup } from "./planModal.js";

export function createPlanCard(plan) {
  const currency = getCurrency();
  const card = document.createElement("article");
  card.className = plan.featured ? "card plan-card plan-card--featured" : "card plan-card";
  card.tabIndex = 0;

  const highlights = Array.isArray(plan.highlights) ? plan.highlights : [];
  const highlightsMarkup = highlights.map((item) => `<li>${escapeHtml(item)}</li>`).join("");

  const badgeMarkup = plan.featured ? `<span class="badge badge-brand">Popular</span>` : "";

  const editionText = [
    plan.supportsJava !== false ? "Java" : "",
    plan.supportsBedrock !== false ? "Bedrock" : "",
  ].filter(Boolean).join(" & ");

  const modsText = [
    plan.supportsPlugins ? "Plugins" : "",
    plan.supportsMods ? "Mods" : "",
  ].filter(Boolean).join(" & ") || "Vanilla / standard";

  card.innerHTML = `
    <div class="plan-card-head">
      <div>
        <h3 class="plan-name">${escapeHtml(plan.name)}</h3>
      </div>
      ${badgeMarkup}
    </div>
    ${buildPlanPriceHtml(plan, currency)}
    <dl class="plan-specs">
      <div><dt>RAM</dt><dd>${escapeHtml(plan.ramGb)} GB</dd></div>
      <div><dt>CPU</dt><dd>${escapeHtml(plan.vCoreLabel || `${plan.vCores} efficient vCore`)}</dd></div>
      <div><dt>Disk</dt><dd>${escapeHtml(plan.storageGb)} GB ${escapeHtml(plan.storageType || "NVMe")}</dd></div>
      <div><dt>Backups</dt><dd>${escapeHtml(plan.backups)} slots</dd></div>
    </dl>
    <div class="plan-card-extra">
      <p class="muted-note">Supports ${escapeHtml(editionText)} &middot; ${escapeHtml(modsText)}</p>
      ${highlightsMarkup ? `<ul class="plan-highlights">${highlightsMarkup}</ul>` : ""}
    </div>
    <div class="plan-card-actions">
      <a href="${orderUrl()}" class="btn btn-primary btn-block" data-request-plan>Request this plan</a>
    </div>
  `;

  const reqBtn = card.querySelector("[data-request-plan]");
  if (reqBtn) {
    reqBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      savePendingPlanSelection(plan.id, getCurrency());
      openPlanPopup(plan);
    });
  }

  // Touch first-tap expand; desktop/second-tap opens popup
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
