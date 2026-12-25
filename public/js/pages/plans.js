/**
 * Plans Page Script (plans.html)
 * Loads plans, add-ons, and settings through api.js, builds the cards grid,
 * RAM filter/sort bar, Plan Finder guidance, comparison table, and grouped add-ons.
 */

import { getAddons, getPlans, getSettings } from "../api.js";
import { formatPrice, getCurrency, setCurrency } from "../currency.js";
import { escapeHtml } from "../ui/escape.js";
import { createPlanCard, getPlanSpecEntries } from "../ui/planCard.js";
import { openPlanPopup } from "../ui/planModal.js";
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
let activeRamFilter = "all";
let activeSort = "ram-asc";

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

function getFilteredSortedPlans() {
  const currency = getCurrency();
  const filtered = cachedPlans.filter((p) => {
    const ram = Number(p.ramGb) || 0;
    if (activeRamFilter === "small") return ram >= 4 && ram <= 8;
    if (activeRamFilter === "large") return ram >= 12;
    return true;
  });
  return [...filtered].sort((a, b) => {
    if (activeSort === "ram-desc") return (Number(b.ramGb) || 0) - (Number(a.ramGb) || 0);
    if (activeSort === "price-asc") {
      return (Number(a.prices?.[currency]) || 0) - (Number(b.prices?.[currency]) || 0);
    }
    return (Number(a.ramGb) || 0) - (Number(b.ramGb) || 0);
  });
}

function renderPlanCards() {
  const grid = document.getElementById("plansGrid");
  const empty = document.getElementById("plansEmpty");
  if (!grid || !empty) return;

  const list = getFilteredSortedPlans();
  grid.innerHTML = "";
  if (list.length === 0) {
    empty.hidden = false;
    return;
  }

  empty.hidden = true;
  const maxRam = Math.max(1, ...cachedPlans.map((p) => Number(p.ramGb) || 0));
  list.forEach((plan) => {
    grid.appendChild(createPlanCard(plan, maxRam));
  });
}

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
      ${cachedPlans.map((p) => `<th scope="col">${p.icon ? `${escapeHtml(p.icon)} ` : ""}${escapeHtml(p.name)}</th>`).join("")}
    </tr>
  `;

  const specLabels = [
    { key: "ram", label: "RAM" },
    { key: "cpu", label: "CPU" },
    { key: "nvme", label: "NVMe storage" },
    { key: "location", label: "Location" },
    { key: "ports", label: "Ports" },
    { key: "backups", label: "Backups" },
    { key: "mysql", label: "MySQL databases" },
  ];

  const rows = specLabels.map((spec) => ({
    label: spec.label,
    getValue: (p) => {
      const entry = getPlanSpecEntries(p).find((e) => e.key === spec.key);
      return entry ? entry.value : "—";
    },
  }));

  rows.push({
    label: "Price",
    getValue: (p) => {
      const base = `${formatPrice(p.prices, currency)} / month`;
      const pct = p.discountPercent?.[currency] || 0;
      return p.offer?.enabled && pct > 0 ? `${base} (Save ${pct}%)` : base;
    },
  });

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

function updatePlanFinder() {
  const playersEl = document.getElementById("finderPlayers");
  const typeEl = document.getElementById("finderType");
  const resultEl = document.getElementById("planFinderResult");
  if (!playersEl || !typeEl || !resultEl || cachedPlans.length === 0) return;

  const targetRam = Number(playersEl.value || 4) + Number(typeEl.value || 0);
  const sorted = [...cachedPlans].sort((a, b) => (Number(a.ramGb) || 0) - (Number(b.ramGb) || 0));
  const match = sorted.find((p) => (Number(p.ramGb) || 0) >= targetRam) || sorted[sorted.length - 1];
  const currency = getCurrency();

  resultEl.innerHTML = `
    <span class="muted-note">Suggested tier:</span>
    <strong>${match.icon ? `${escapeHtml(match.icon)} ` : ""}${escapeHtml(match.name)} (${escapeHtml(match.ramGb)} GB RAM · ${escapeHtml(formatPrice(match.prices, currency))}/mo)</strong>
    <button type="button" class="btn btn-secondary btn-sm" id="finderOpenBtn">View ${escapeHtml(match.name)}</button>
  `;
  document.getElementById("finderOpenBtn")?.addEventListener("click", () => openPlanPopup(match));
}

function bindFilterAndFinder() {
  document.querySelectorAll("[data-ram-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeRamFilter = btn.getAttribute("data-ram-filter") || "all";
      document.querySelectorAll("[data-ram-filter]").forEach((b) => {
        const active = b === btn;
        b.classList.toggle("is-active", active);
        b.setAttribute("aria-pressed", String(active));
      });
      renderPlanCards();
    });
  });

  document.getElementById("plansSortSelect")?.addEventListener("change", (e) => {
    activeSort = e.target.value || "ram-asc";
    renderPlanCards();
  });

  document.getElementById("finderPlayers")?.addEventListener("change", updatePlanFinder);
  document.getElementById("finderType")?.addEventListener("change", updatePlanFinder);
}

function applyPlansSettings(settings) {
  if (!settings || typeof settings !== "object") return;
  const discordLink = document.getElementById("plansDiscordLink");
  if (discordLink && typeof settings.discordUrl === "string" && /^https?:\/\//i.test(settings.discordUrl.trim())) {
    discordLink.setAttribute("href", settings.discordUrl.trim());
    discordLink.hidden = false;
  }

  const payText = document.getElementById("plansPaymentMethodsText");
  if (payText && Array.isArray(settings.paymentMethods) && settings.paymentMethods.length > 0) {
    payText.textContent = `Pay using ${settings.paymentMethods.join(", ")}. Payment instructions are sent privately after we review your request.`;
  }

  const setupText = document.getElementById("plansSetupTimeText");
  if (setupText && typeof settings.setupTime === "string" && settings.setupTime.trim()) {
    setupText.textContent = `We provision your server by hand (typical setup: ${settings.setupTime.trim()}) and notify you when it is ready.`;
  }
}

function renderAllPricingViews() {
  syncLocalCurrencyButtons();
  renderPlanCards();
  renderComparisonTable();
  renderAddons();
  updatePlanFinder();
}

async function initPlansPage() {
  initScrollReveals();
  bindLocalCurrencyButtons();
  bindFilterAndFinder();

  const [plansRes, addonsRes, settingsRes] = await Promise.allSettled([getPlans(), getAddons(), getSettings()]);
  cachedPlans = plansRes.status === "fulfilled" ? plansRes.value : [];
  cachedAddons = addonsRes.status === "fulfilled" ? addonsRes.value : [];
  if (settingsRes.status === "fulfilled") {
    applyPlansSettings(settingsRes.value);
  }

  renderAllPricingViews();
  window.addEventListener("currencychange", renderAllPricingViews);
}

initPlansPage();
