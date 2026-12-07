import { getMyRequests, getSettings } from "../api.js";
import { escapeHtml } from "../ui/escape.js";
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

  const [settingsRes, reqsRes] = await Promise.allSettled([getSettings(), getMyRequests()]);

  const panelBtn = document.getElementById("openGamePanelBtn");
  const panelUnavail = document.getElementById("gamePanelUnavailable");
  const panelUrl = settingsRes.status === "fulfilled" ? String(settingsRes.value?.panelUrl || "").trim() : "";
  if (panelBtn && /^https:\/\//i.test(panelUrl)) {
    panelBtn.href = panelUrl;
    panelBtn.hidden = false;
  } else if (panelUnavail) {
    panelUnavail.hidden = false;
  }

  const listEl = document.getElementById("myRequestsList");
  if (listEl) {
    const items = reqsRes.status === "fulfilled" && Array.isArray(reqsRes.value?.items)
      ? reqsRes.value.items
      : [];
    if (items.length === 0) {
      listEl.innerHTML = '<p class="muted-note">No requests found for your email yet.</p>';
    } else {
      listEl.innerHTML = items
        .map(
          (r) => `
          <div class="dash-request-row">
            <strong>${escapeHtml(r.reference)}</strong>
            <span>${escapeHtml(r.planName)} &middot; ${escapeHtml(r.currency)} ${escapeHtml(r.quotedPrice)} &middot; ${escapeHtml(r.software || "")}</span>
            <span class="badge">${escapeHtml(r.status)}</span>
          </div>
        `
        )
        .join("");
    }
  }
}

initDashboard();
