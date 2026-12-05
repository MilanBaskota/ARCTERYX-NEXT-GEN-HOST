export function showToast(message, type = "success", durationMs = 2800) {
  let stack = document.querySelector(".toast-stack");
  if (!stack) {
    stack = document.createElement("div");
    stack.className = "toast-stack";
    stack.setAttribute("aria-live", "polite");
    document.body.appendChild(stack);
  }

  const safeType = type === "danger" || type === "warning" ? type : "success";
  const toast = document.createElement("div");
  toast.className = `toast ${safeType}`;
  toast.setAttribute("role", "status");
  toast.textContent = message == null ? "" : String(message);
  stack.appendChild(toast);

  window.setTimeout(() => {
    toast.classList.add("is-hiding");
    window.setTimeout(() => toast.remove(), 220);
  }, durationMs);

  return toast;
}
