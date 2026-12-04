/**
 * Route Guard for Protected /account/* Pages
 * Calls getMe() on load, shows a skeleton while checking (no personal data),
 * and redirects unauthenticated visitors to /account/login.html?next=<current path>.
 */

import { getMe } from "../api.js";

function ensureSkeleton(mainEl) {
  let skel = document.getElementById("accountGuardSkeleton");
  if (skel) return skel;

  skel = document.createElement("div");
  skel.id = "accountGuardSkeleton";
  skel.className = "site-container account-guard-skeleton";
  skel.setAttribute("aria-busy", "true");
  skel.innerHTML = `
    <div class="skeleton-line skeleton-title"></div>
    <div class="skeleton-line"></div>
    <div class="skeleton-line skeleton-short"></div>
  `;
  if (mainEl && mainEl.parentNode) {
    mainEl.parentNode.insertBefore(skel, mainEl);
  }
  return skel;
}

export async function requireLogin() {
  const mainEl = document.querySelector("main");
  const skel = ensureSkeleton(mainEl);
  if (mainEl) mainEl.hidden = true;
  skel.hidden = false;

  try {
    const data = await getMe();
    if (!data || !data.user) {
      throw new Error("UNAUTHENTICATED");
    }
    skel.hidden = true;
    if (mainEl) mainEl.hidden = false;
    return data.user;
  } catch {
    const nextPath = window.location.pathname + window.location.search;
    window.location.replace(`/account/login.html?next=${encodeURIComponent(nextPath)}`);
    return null;
  }
}
