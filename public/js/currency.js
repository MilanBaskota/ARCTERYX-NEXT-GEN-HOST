/**
 * Currency state & formatting (NPR | INR)
 * - Default currency: NPR
 * - Persists in localStorage inside try/catch so blocked storage never breaks the page
 * - Exposes formatPrice(prices) where prices = { NPR: number|null, INR: number|null }
 * - Emits a "currencychange" CustomEvent on window whenever currency changes
 */

const STORAGE_KEY = "arcteryx_currency";
const SUPPORTED_CURRENCIES = ["NPR", "INR"];
const DEFAULT_CURRENCY = "NPR";

let memoryCurrency = null;
let lastSwitchAt = 0;

function isReducedMotion() {
  return Boolean(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
}

export function isCurrencyRolling() {
  return !isReducedMotion() && lastSwitchAt > 0 && Date.now() - lastSwitchAt < 350;
}

function triggerPriceRoll(root = document) {
  if (isReducedMotion()) return;
  const targets = root.querySelectorAll(
    ".plan-price-amount, .summary-price, .addon-price, [data-price-npr], [data-price-inr], [data-prices]"
  );
  targets.forEach((el) => {
    el.classList.remove("is-price-rolling");
    void el.offsetWidth;
    el.classList.add("is-price-rolling");
  });
}

function readStoredCurrency() {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved && SUPPORTED_CURRENCIES.includes(saved)) {
      return saved;
    }
  } catch {
    // Storage may be blocked in private browsing or strict browser settings
  }
  return memoryCurrency || DEFAULT_CURRENCY;
}

function writeStoredCurrency(code) {
  memoryCurrency = code;
  try {
    window.localStorage.setItem(STORAGE_KEY, code);
  } catch {
    // Ignore storage quota/security errors; in-memory fallback stays active
  }
}

export function getCurrency() {
  return readStoredCurrency();
}

export function setCurrency(nextCurrency) {
  const normalized = String(nextCurrency || "").toUpperCase();
  if (!SUPPORTED_CURRENCIES.includes(normalized)) {
    return getCurrency();
  }

  const prev = getCurrency();
  writeStoredCurrency(normalized);

  if (prev !== normalized) {
    lastSwitchAt = Date.now();
    updateBoundPrices(document);
    triggerPriceRoll(document);
    window.dispatchEvent(
      new CustomEvent("currencychange", {
        detail: { currency: normalized, previous: prev },
      })
    );
  } else {
    updateBoundPrices(document);
  }

  return normalized;
}

/**
 * Format a prices object { NPR: number|null, INR: number|null } in the active currency.
 * Returns "Price on request" if the selected currency's value is null/missing.
 */
export function formatPrice(prices, currencyOverride) {
  const code = currencyOverride && SUPPORTED_CURRENCIES.includes(currencyOverride)
    ? currencyOverride
    : getCurrency();

  if (!prices || typeof prices !== "object") {
    return "Price on request";
  }

  const amount = prices[code];
  if (amount === null || amount === undefined || !Number.isFinite(Number(amount))) {
    return "Price on request";
  }

  const formattedNumber = Number(amount).toLocaleString("en-IN");
  return `${code} ${formattedNumber}`;
}

/**
 * Updates any DOM nodes carrying data-price-npr / data-price-inr (or data-prices JSON)
 * so declarative price elements update immediately on currencychange.
 */
export function updateBoundPrices(root = document) {
  const code = getCurrency();

  root.querySelectorAll("[data-price-npr], [data-price-inr], [data-prices]").forEach((el) => {
    let prices = null;

    if (el.dataset.prices) {
      try {
        prices = JSON.parse(el.dataset.prices);
      } catch {
        prices = null;
      }
    } else {
      const parseVal = (raw) => {
        if (raw === undefined || raw === "" || raw === "null") return null;
        const num = Number(raw);
        return Number.isFinite(num) ? num : null;
      };
      prices = {
        NPR: parseVal(el.dataset.priceNpr),
        INR: parseVal(el.dataset.priceInr),
      };
    }

    el.textContent = formatPrice(prices, code);
  });
}

// Re-bind prices automatically whenever currency changes or DOM loads
if (typeof window !== "undefined") {
  window.addEventListener("currencychange", () => updateBoundPrices(document));
  window.formatPrice = formatPrice;
  window.ArcteryxCurrency = {
    getCurrency,
    setCurrency,
    formatPrice,
    updateBoundPrices,
  };
}
