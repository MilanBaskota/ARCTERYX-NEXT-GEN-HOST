/**
 * Order Summary & Review Renderer (used by account/order.js)
 * Renders itemised choices and estimated total without moving focus.
 */

import { formatPrice, getCurrency } from "../currency.js";
import { escapeHtml } from "./escape.js";

export function computeEstimatedTotal(state, catalog) {
  const currency = getCurrency();
  const plan = catalog.plans.find((p) => p.id === state.planId);
  if (!plan) return { currency, total: null, hasUnknown: true };

  const basePrice = plan.prices?.[currency];
  let total = basePrice === null || basePrice === undefined ? 0 : Number(basePrice);
  let hasUnknown = basePrice === null || basePrice === undefined;

  Object.entries(state.addons).forEach(([addonId, qty]) => {
    if (!qty) return;
    const addon = catalog.addons.find((a) => a.id === addonId);
    const unitPrice = addon?.prices?.[currency];
    if (unitPrice === null || unitPrice === undefined) {
      hasUnknown = true;
    } else {
      total += Number(unitPrice) * qty;
    }
  });

  return { currency, total, hasUnknown };
}

export function renderOrderSummary(container, state, catalog) {
  if (!container) return;
  const currency = getCurrency();
  const isDev = window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1";
  const plan = catalog.plans.find((p) => p.id === state.planId);
  const sw = catalog.software.find((s) => s.id === state.softwareId);
  const loc = catalog.locations.find((l) => l.id === state.locationId);
  const { total, hasUnknown } = computeEstimatedTotal(state, catalog);

  const addonRows = Object.entries(state.addons)
    .filter(([, qty]) => qty > 0)
    .map(([id, qty]) => {
      const addon = catalog.addons.find((a) => a.id === id);
      const unitLabel = addon ? formatPrice(addon.prices, currency) : "Price on request";
      const tag = isDev && addon?.placeholder ? ' <span class="unconfirmed-price-tag">unconfirmed price</span>' : "";
      return `<div class="summary-row"><span>${escapeHtml(addon?.name || id)} &times; ${qty}</span><span>${escapeHtml(unitLabel)}${tag}</span></div>`;
    })
    .join("");

  const planTag = isDev && plan?.placeholder ? ' <span class="unconfirmed-price-tag">unconfirmed price</span>' : "";
  const estText = plan
    ? hasUnknown && total === 0
      ? "Price on request"
      : `${currency} ${Number(total).toLocaleString("en-IN")}${hasUnknown ? " + add-ons" : ""}`
    : "—";

  container.innerHTML = `
    <div class="summary-list">
      <div class="summary-row"><span>Plan</span><span>${escapeHtml(plan ? `${plan.name} (${state.billingPeriod})` : "None")}</span></div>
      <div class="summary-row"><span>Plan price</span><span>${escapeHtml(plan ? formatPrice(plan.prices, currency) : "—")}${planTag}</span></div>
      ${addonRows}
      <div class="summary-row"><span>Software</span><span>${escapeHtml(sw ? `${sw.name} (${state.version})` : "—")}</span></div>
      <div class="summary-row"><span>Server name</span><span>${escapeHtml(state.serverName || "—")}</span></div>
      <div class="summary-row"><span>Location</span><span>${escapeHtml(loc?.cityCountry || "—")}</span></div>
    </div>
    <div class="summary-total">
      <span>Estimated total, confirmed on your invoice</span>
      <span>${escapeHtml(estText)}${planTag}</span>
    </div>
  `;
}
