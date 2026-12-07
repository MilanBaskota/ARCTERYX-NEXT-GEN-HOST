/**
 * Single Source of Truth for Plan Request Navigation (no plan/currency in URLs).
 * Stores selection in sessionStorage instead of query parameters.
 */

const SELECTED_PLAN_KEY = "arcteryx_selected_plan";

export function orderUrl() {
  return "request.html";
}

export function savePendingPlanSelection(planId, currency) {
  try {
    const payload = {
      planId: planId ? String(planId).trim() : "",
      currency: currency ? String(currency).trim().toUpperCase() : "",
    };
    window.sessionStorage.setItem(SELECTED_PLAN_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage errors if blocked
  }
}

export function consumePendingPlanSelection() {
  try {
    const raw = window.sessionStorage.getItem(SELECTED_PLAN_KEY);
    if (!raw) return null;
    window.sessionStorage.removeItem(SELECTED_PLAN_KEY);
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}
