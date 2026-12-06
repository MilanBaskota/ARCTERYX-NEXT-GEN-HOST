const CURRENCIES = new Set(["NPR", "INR"]);
const MAX_AMOUNT_MINOR = 1000000000; // 10,000,000.00 in minor units

function tryParseAmount(input) {
  if (typeof input !== "string") {
    return { ok: false, message: "Amount must be a string." };
  }
  const trimmed = input.trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(trimmed)) {
    return { ok: false, message: "Amount must be digits with up to 2 decimal places (no commas or signs)." };
  }
  const [wholeStr, fracStr = ""] = trimmed.split(".");
  if (wholeStr.length > 10) {
    return { ok: false, message: "Amount exceeds 10,000,000.00." };
  }
  const whole = Number(wholeStr);
  const frac = Number(fracStr.padEnd(2, "0"));
  const minor = whole * 100 + frac;
  if (!Number.isSafeInteger(minor) || minor <= 0) {
    return { ok: false, message: "Amount must be greater than 0." };
  }
  if (minor > MAX_AMOUNT_MINOR) {
    return { ok: false, message: "Amount must be at most 10,000,000.00." };
  }
  return { ok: true, minor };
}

function parseAmount(input) {
  const res = tryParseAmount(input);
  if (!res.ok) {
    throw new Error(res.message);
  }
  return res.minor;
}

function formatAmount(minor, currency = "") {
  if (!Number.isInteger(minor)) return "—";
  const neg = minor < 0;
  const abs = Math.abs(minor);
  const whole = Math.trunc(abs / 100);
  const frac = String(abs % 100).padStart(2, "0");
  const wholeFormatted = whole.toLocaleString("en-US");
  const numStr = `${neg ? "-" : ""}${wholeFormatted}.${frac}`;
  return currency ? `${currency} ${numStr}` : numStr;
}

module.exports = {
  CURRENCIES,
  MAX_AMOUNT_MINOR,
  tryParseAmount,
  parseAmount,
  formatAmount,
};
