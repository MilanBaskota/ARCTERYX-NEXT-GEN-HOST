/**
 * Toast Notification Helper
 * Ported from SMART-Website admin.js showToast() pattern.
 */

const TOAST_ICONS = {
  success:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>',
  warning:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 9v4M12 17h.01"/><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z"/></svg>',
  danger:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/></svg>',
};

export function showToast(message, type = "success", durationMs = 2800) {
  let stack = document.querySelector(".toast-stack");
  if (!stack) {
    stack = document.createElement("div");
    stack.className = "toast-stack";
    stack.setAttribute("aria-live", "polite");
    document.body.appendChild(stack);
  }

  const safeType = TOAST_ICONS[type] ? type : "success";
  const toast = document.createElement("div");
  toast.className = `toast ${safeType}`;
  toast.setAttribute("role", "status");

  const iconWrap = document.createElement("span");
  iconWrap.innerHTML = TOAST_ICONS[safeType];

  const textEl = document.createElement("span");
  textEl.textContent = message == null ? "" : String(message);

  toast.appendChild(iconWrap.firstElementChild || iconWrap);
  toast.appendChild(textEl);
  stack.appendChild(toast);

  window.setTimeout(() => {
    toast.style.transition = "opacity 0.2s ease";
    toast.style.opacity = "0";
    window.setTimeout(() => toast.remove(), 200);
  }, durationMs);

  return toast;
}
