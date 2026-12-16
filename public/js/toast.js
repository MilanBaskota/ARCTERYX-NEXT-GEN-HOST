/**
 * ARCTERYX | NEXT-GEN HOST — Toast Notifications
 * Lightweight, accessible toast system
 */

let toastRegion = null;

/** @type {HTMLDivElement} */
function getToastRegion() {
  if (!toastRegion) {
    toastRegion = document.getElementById("toastRegion");
    if (!toastRegion) {
      toastRegion = document.createElement("div");
      toastRegion.id = "toastRegion";
      toastRegion.className = "toast-region";
      toastRegion.setAttribute("aria-live", "polite");
      toastRegion.setAttribute("aria-label", "Notifications");
      document.body.appendChild(toastRegion);
    }
  }
  return toastRegion;
}

/**
 * Show a toast notification
 * @param {string} message
 * @param {"success"|"danger"|"warning"|"info"} [type="info"]
 * @param {string} [title]
 * @param {number} [duration=5000]
 */
export function showToast(message, type = "info", title, duration = 5000) {
  const region = getToastRegion();

  const toast = document.createElement("div");
  toast.className = `toast toast-${type}`;
  toast.setAttribute("role", "alert");
  toast.setAttribute("aria-live", "polite");

  toast.innerHTML = `
    <div class="toast-icon" aria-hidden="true">${getToastIcon(type)}</div>
    <div class="toast-content">
      ${title ? `<p class="toast-title">${escapeHtml(title)}</p>` : ""}
      <p class="toast-message">${escapeHtml(message)}</p>
    </div>
    <button class="toast-close" aria-label="Dismiss">&times;</button>
  `;

  const closeBtn = toast.querySelector(".toast-close");
  closeBtn.addEventListener("click", () => removeToast(toast));

  region.appendChild(toast);

  // Auto-remove
  if (duration > 0) {
    setTimeout(() => removeToast(toast), duration);
  }

  return toast;
}

/**
 * Remove a toast with animation
 * @param {HTMLElement} toast
 */
function removeToast(toast) {
  toast.style.animation = "slideOut 0.2s ease forwards";
  toast.addEventListener("animationend", () => toast.remove(), { once: true });
}

/**
 * Escape HTML to prevent XSS
 * @param {string} str
 * @returns {string}
 */
function escapeHtml(str) {
  if (!str) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

/**
 * Get SVG icon for toast type
 * @param {string} type
 * @returns {string}
 */
function getToastIcon(type) {
  const icons = {
    success: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>`,
    danger: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>`,
    warning: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`,
    info: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>`,
  };
  return icons[type] || icons.info;
}

/**
 * Convenience methods
 */
export const toast = {
  success: (msg, title, dur) => showToast(msg, "success", title, dur),
  danger: (msg, title, dur) => showToast(msg, "danger", title, dur),
  warning: (msg, title, dur) => showToast(msg, "warning", title, dur),
  info: (msg, title, dur) => showToast(msg, "info", title, dur),
};

/**
 * Clear all toasts
 */
export function clearToasts() {
  const region = getToastRegion();
  region.querySelectorAll(".toast").forEach(removeToast);
}