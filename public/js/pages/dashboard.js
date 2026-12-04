/**
 * Customer Dashboard Stub Script (account/dashboard.html)
 * Protected by requireLogin(). Shows "Welcome, <name>" and navigation cards.
 */

import { requireLogin } from "../ui/requireLogin.js";
import { initScrollReveals } from "../ui/scroll-reveal.js";

async function initDashboard() {
  const user = await requireLogin();
  if (!user) return;

  initScrollReveals();
  const welcomeEl = document.getElementById("dashboardWelcome");
  if (welcomeEl) {
    welcomeEl.textContent = `Welcome, ${user.name}`;
  }
}

initDashboard();
