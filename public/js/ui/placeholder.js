import { escapeHtml } from "./escape.js";

const OWNER_MARKER_PREFIX = "[TODO";

export function isPlaceholder(value) {
  if (value === null || value === undefined) return true;
  if (Array.isArray(value)) return value.length === 0;
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length === 0 || trimmed.startsWith(OWNER_MARKER_PREFIX);
  }
  return false;
}

export function isDevHost() {
  if (typeof window === "undefined" || !window.location) return false;
  const host = window.location.hostname;
  return host === "localhost" || host === "127.0.0.1";
}

export function missingDataTagHtml(fieldName) {
  if (!isDevHost()) return "";
  return ` <span class="missing-data-tag">missing data: ${escapeHtml(fieldName)}</span>`;
}

export function setFallbackContent(el, value, fieldName, fallback = "Not available yet") {
  if (!el) return;
  if (!isPlaceholder(value)) {
    el.textContent = String(value);
    return;
  }
  el.innerHTML = `${escapeHtml(fallback)}${missingDataTagHtml(fieldName)}`;
}
