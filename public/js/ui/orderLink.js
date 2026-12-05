/**
 * Single Source of Truth for Plan Request Links
 * Returns "request.html?plan=<id>&currency=<code>" with both values URL-encoded.
 */

export function orderUrl(planId, currency) {
  const params = new URLSearchParams();
  if (planId !== undefined && planId !== null && String(planId).trim() !== "") {
    params.set("plan", String(planId).trim());
  }
  if (currency !== undefined && currency !== null && String(currency).trim() !== "") {
    params.set("currency", String(currency).trim());
  }
  const qs = params.toString();
  return qs ? `request.html?${qs}` : "request.html";
}
