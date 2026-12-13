/**
 * Plans Page Script (plans.html)
 * Loads plans and add-ons through api.js, builds the cards grid,
 * comparison table, and grouped add-ons, and re-renders on currency change.
 */

import { getAddons, getPlans } from "../api.js";
import { formatPrice, getCurrency, setCurrency } from "../currency.js";
import { escapeHtml } from "../ui/escape.js";
import { createPlanCard } from "../ui/planCard.js";
import { initScrollReveals } from "../ui/scroll-reveal.js";

const ADDON_GROUP_LABELS = [
  { key: "ram", label: "RAM" },
  { key: "storage", label: "Storage" },
  { key: "cpu", label: "CPU" },
  { key: "backups", label: "Backups" },
  { key: "network", label: "Network" },
];

let cachedPlans = [];
let cachedAddons = [];

// Keep the page's local currency toggle synced with the active currency
function syncLocalCurrencyButtons() {
  const active = getCurrency();
  document.querySelectorAll("[data-currency-btn]").forEach((btn) => {
    const isActive = btn.getAttribute("data-currency-btn") === active;
    btn.classList.toggle("is-active", isActive);
    btn.setAttribute("aria-pressed", String(isActive));
  });
}

function bindLocalCurrencyButtons() {
  document.querySelectorAll(".plans-currency-box [data-currency-btn]").forEach((btn) => {
    btn.addEventListener("click", () => {
      setCurrency(btn.getAttribute("data-currency-btn"));
      syncLocalCurrencyButtons();
    });
  });
}

// Render the reusable plan cards grid
function renderPlanCards() {
  const grid = document.getElementById("plansGrid");
  const empty = document.getElementById("plansEmpty");
  if (!grid || !empty) return;

  grid.innerHTML = "";
  if (cachedPlans.length === 0) {
    empty.hidden = false;
    return;
  }

  empty.hidden = true;
  cachedPlans.forEach((plan) => {
    grid.appendChild(createPlanCard(plan, { includeCurrency: true, showUnconfirmedLabel: true }));
  });
}

// Render the sticky-first-column comparison table
function renderComparisonTable() {
  const wrap = document.getElementById("comparisonTableWrap");
  const head = document.getElementById("comparisonHead");
  const body = document.getElementById("comparisonBody");
  const empty = document.getElementById("comparisonEmpty");
  if (!wrap || !head || !body || !empty) return;

  if (cachedPlans.length === 0) {
    wrap.hidden = true;
    empty.hidden = false;
    return;
  }

  wrap.hidden = false;
  empty.hidden = true;
  const currency = getCurrency();

  head.innerHTML = `
    <tr>
      <th scope="col">Spec</th>
      ${cachedPlans.map((p) => `<th scope="col">${escapeHtml(p.name)}</th>`).join("")}
    </tr>
  `;

  const yesNo = (flag) => (flag === false ? "No" : "Included (per software)");
  const rows = [
    { label: "RAM", getValue: (p) => `${p.ramGb} GB` },
    { label: "vCPU allocation", getValue: (p) => p.vCoreLabel || `${p.vCores} efficient vCore` },
    { label: "Disk (NVMe)", getValue: (p) => `${p.storageGb} GB ${p.storageType || "NVMe"}` },
    { label: "Backups", getValue: (p) => `${p.backups} slots` },
    { label: "Plugins", getValue: (p) => yesNo(p.supportsPlugins) },
    { label: "Mods", getValue: (p) => yesNo(p.supportsMods) },
    { label: "Java", getValue: (p) => (p.supportsJava === false ? "No" : "Yes") },
    { label: "Bedrock", getValue: (p) => (p.supportsBedrock === false ? "No" : "Yes") },
    {
      label: "Price",
      getValue: (p) => {
        const base = `${formatPrice(p.prices, currency)} / month`;
        const pct = p.discountPercent?.[currency] || 0;
        return p.offer?.enabled && pct > 0 ? `${base} (Save ${pct}%)` : base;
      },
    },
  ];

  body.innerHTML = rows
    .map(
      (row) => `
        <tr>
          <th scope="row">${escapeHtml(row.label)}</th>
          ${cachedPlans.map((p) => `<td>${escapeHtml(row.getValue(p))}</td>`).join("")}
        </tr>
      `
    )
    .join("");
}

// Render add-ons grouped by type; hide disabled items and hide section when none enabled
function renderAddons() {
  const section = document.getElementById("addonsSection");
  const groupsEl = document.getElementById("addonsGroups");
  const emptyEl = document.getElementById("addonsEmpty");
  if (!section || !groupsEl || !emptyEl) return;

  const enabled = cachedAddons.filter((item) => item && item.enabled !== false);
  if (enabled.length === 0) {
    groupsEl.innerHTML = "";
    emptyEl.hidden = false;
    section.hidden = true;
    return;
  }

  section.hidden = false;
  emptyEl.hidden = true;
  const currency = getCurrency();

  const cardsMarkup = ADDON_GROUP_LABELS.map((group) => {
    const items = enabled.filter(
      (addon) => String(addon.category || "").toLowerCase() === group.key
    );
    if (items.length === 0) return "";

    const isDev = window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1";
    const listMarkup = items
      .map(
        (addon) => `
          <li>
            <span>${escapeHtml(addon.name)}:</span>
            <span class="addon-price" data-addon-price>${escapeHtml(formatPrice(addon.prices, currency))} per month</span>
          </li>
        `
      )
      .join("");

    return `
      <article class="card addon-group-card">
        <h3>${escapeHtml(group.label)}</h3>
        <ul class="addon-items">${listMarkup}</ul>
      </article>
    `;
  }).join("");

  groupsEl.innerHTML = cardsMarkup;
}

function renderAllPricingViews() {
  syncLocalCurrencyButtons();
  renderPlanCards();
  renderComparisonTable();
  renderAddons();
}

async function initPlansPage() {
  initScrollReveals();
  bindLocalCurrencyButtons();

  const [plansRes, addonsRes] = await Promise.allSettled([getPlans(), getAddons()]);
  cachedPlans = plansRes.status === "fulfilled" ? plansRes.value : [];
  cachedAddons = addonsRes.status === "fulfilled" ? addonsRes.value : [];

  renderAllPricingViews();
  window.addEventListener("currencychange", renderAllPricingViews);
}

initPlansPage();
