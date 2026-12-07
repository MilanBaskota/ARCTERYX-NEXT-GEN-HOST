/**
 * Shared Plan Card Renderer
 * Used by both index.html (plans preview) and plans.html (full plans grid).
 */

import { formatPrice, getCurrency } from "../currency.js";
import { escapeHtml } from "./escape.js";
import { orderUrl, savePendingPlanSelection } from "./orderLink.js";

/**
 * Build a plan card DOM node from a plan seed object.
 * @param {object} plan
 * @param {{ includeCurrency?: boolean, showUnconfirmedLabel?: boolean }} options
 */
export function createPlanCard(plan, options = {}) {
  const { includeCurrency = false, showUnconfirmedLabel = false } = options;
  const currency = getCurrency();
  const isDev = window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1";
  const unconfirmedTag = showUnconfirmedLabel && isDev && plan.placeholder
    ? `<span class="unconfirmed-price-tag">unconfirmed price</span>`
    : "";
  const card = document.createElement("article");
  card.className = plan.featured ? "card plan-card plan-card--featured" : "card plan-card";

  const orderHref = orderUrl();

  const highlights = Array.isArray(plan.highlights) ? plan.highlights : [];
  const highlightsMarkup = highlights
    .map((item) => `<li>${escapeHtml(item)}</li>`)
    .join("");

  const badgeMarkup = plan.featured
    ? `<span class="badge badge-brand">Popular</span>`
    : "";

  const draftNote = plan.placeholder
    ? `<span class="plan-draft-tag">Draft seed</span>`
    : "";

  card.innerHTML = `
    <div class="plan-card-head">
      <div>
        <h3 class="plan-name">${escapeHtml(plan.name)}</h3>
        ${draftNote}
      </div>
      ${badgeMarkup}
    </div>
    <p class="plan-price">
      <strong class="plan-price-amount">${escapeHtml(formatPrice(plan.prices, currency))}</strong>
      <span class="plan-price-cycle">/ month</span>
      ${unconfirmedTag}
    </p>
    <dl class="plan-specs">
      <div><dt>RAM</dt><dd>${escapeHtml(plan.ramGb)} GB</dd></div>
      <div><dt>CPU</dt><dd>${escapeHtml(plan.vCoreLabel || `${plan.vCores} vCore`)}</dd></div>
      <div><dt>Disk</dt><dd>${escapeHtml(plan.storageGb)} GB ${escapeHtml(plan.storageType || "NVMe")}</dd></div>
      <div><dt>Backups</dt><dd>${escapeHtml(plan.backups)} slots</dd></div>
    </dl>
    ${highlightsMarkup ? `<ul class="plan-highlights">${highlightsMarkup}</ul>` : ""}
    <div class="plan-card-actions">
      <a href="${orderHref}" class="btn btn-primary btn-block" data-request-plan>Request this plan</a>
    </div>
  `;

  const reqBtn = card.querySelector("[data-request-plan]");
  if (reqBtn) {
    reqBtn.addEventListener("click", () => {
      savePendingPlanSelection(plan.id, getCurrency());
    });
  }

  return card;
}
