/**
 * Plan Details Popup (CSP-safe)
 * Shows big plan name, big price, all specs, and a Request Server button
 * that redirects to /request.html (with plan + currency saved in sessionStorage)
 * where the customer chooses optional add-ons and submits their request.
 */

import { formatPrice, getCurrency } from "../currency.js";
import { escapeHtml } from "./escape.js";
import { orderUrl, savePendingPlanSelection } from "./orderLink.js";
import { buildPlanSpecRowsHtml, getPlanSpecEntries } from "./planCard.js";

function formatCountdown(endsAt) {
  if (!endsAt) return "";
  const ms = Date.parse(endsAt) - Date.now();
  if (!Number.isFinite(ms) || ms <= 0) return "";
  const days = Math.floor(ms / (24 * 60 * 60 * 1000));
  const hrs = Math.floor((ms % (24 * 60 * 60 * 1000)) / (60 * 60 * 1000));
  return days > 0 ? `Ends in ${days}d ${hrs}h` : `Ends in ${Math.max(1, hrs)}h`;
}

export function buildPlanPriceHtml(plan, currency) {
  const selling = formatPrice(plan.prices, currency);
  const pct = plan.discountPercent?.[currency] || 0;
  const regVal = plan.regularPrices?.[currency];
  if (plan.offer?.enabled && pct > 0 && regVal) {
    const regStr = formatPrice({ [currency]: regVal }, currency);
    const label = plan.offer.label ? escapeHtml(plan.offer.label) : "Offer";
    const countdown = formatCountdown(plan.offer.endsAt);
    return `
      <div class="plan-price-block">
        <div class="plan-price-top">
          <span class="plan-offer-label">${label}</span>
          <span class="plan-save-pill">Save ${pct}%</span>
          ${countdown ? `<span class="plan-offer-countdown">${escapeHtml(countdown)}</span>` : ""}
        </div>
        <p class="plan-price">
          <strong class="plan-price-amount">${escapeHtml(selling)}</strong>
          <del class="plan-price-regular">${escapeHtml(regStr)}</del>
          <span class="plan-price-cycle">/ month</span>
        </p>
      </div>
    `;
  }
  return `
    <p class="plan-price">
      <strong class="plan-price-amount">${escapeHtml(selling)}</strong>
      <span class="plan-price-cycle">/ month</span>
    </p>
  `;
}

export async function openPlanPopup(plan) {
  if (!plan) return;

  let overlay = document.getElementById("planDetailOverlay");
  if (!overlay) {
    overlay = document.createElement("div");
    overlay.id = "planDetailOverlay";
    overlay.className = "modal-overlay";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-hidden", "true");
    overlay.setAttribute("aria-labelledby", "planModalTitle");
    document.body.appendChild(overlay);
  }

  const currency = getCurrency();
  const lastFocused = document.activeElement;

  overlay.innerHTML = `
    <div class="modal-card plan-popup-modal">
      <div class="plan-modal-head">
        <div>
          <p class="eyebrow">Plan Details</p>
          <h2 id="planModalTitle" class="plan-modal-title-lg">${escapeHtml(plan.name)}</h2>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" id="planModalCloseBtn" aria-label="Close">Close</button>
      </div>
      <div class="plan-modal-body">
        <div class="plan-modal-price-hero">
          ${buildPlanPriceHtml(plan, currency)}
        </div>
        <dl class="plan-specs">
          ${buildPlanSpecRowsHtml(getPlanSpecEntries(plan))}
        </dl>
        <div class="plan-modal-cta">
          <a href="${orderUrl()}" class="btn btn-primary btn-block btn-lg" id="planModalRequestLink">Request Server</a>
        </div>
      </div>
    </div>
  `;

  const close = () => {
    overlay.classList.remove("open");
    overlay.setAttribute("aria-hidden", "true");
    document.removeEventListener("keydown", onKeyDown);
    if (lastFocused && typeof lastFocused.focus === "function") lastFocused.focus();
  };
  const onKeyDown = (e) => {
    if (e.key === "Escape") close();
  };

  document.getElementById("planModalCloseBtn")?.addEventListener("click", close);
  document.getElementById("planModalRequestLink")?.addEventListener("click", (e) => {
    e.preventDefault();
    savePendingPlanSelection(plan.id, currency);
    window.location.href = `/${orderUrl()}`;
  });
  overlay.onclick = (e) => {
    if (e.target === overlay) close();
  };
  document.addEventListener("keydown", onKeyDown);

  overlay.classList.add("open");
  overlay.setAttribute("aria-hidden", "false");
  document.getElementById("planModalRequestLink")?.focus();
}
