/**
 * Empty State Helper
 * Standardized empty-state card used when collections (plans, announcements, invoices) are empty.
 */

export function createEmptyState({
  title = "Nothing here yet",
  message = "Check back soon or contact support if you expected items here.",
  actionLabel = "",
  actionHref = "",
} = {}) {
  const box = document.createElement("div");
  box.className = "empty-state";

  const heading = document.createElement("h3");
  heading.className = "empty-state-title";
  heading.textContent = title;
  box.appendChild(heading);

  if (message) {
    const p = document.createElement("p");
    p.className = "empty-state-message";
    p.textContent = message;
    box.appendChild(p);
  }

  if (actionLabel && actionHref) {
    const link = document.createElement("a");
    link.className = "primary-btn";
    link.style.marginTop = "16px";
    link.href = actionHref;
    link.textContent = actionLabel;
    box.appendChild(link);
  }

  return box;
}

export function renderEmptyState(container, options = {}) {
  if (!container) return null;
  container.innerHTML = "";
  const node = createEmptyState(options);
  container.appendChild(node);
  return node;
}
