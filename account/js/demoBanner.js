import { getDemoStatus } from "/js/api.js";

function renderDemoBanner() {
  if (document.getElementById("demoModeBanner")) return;
  const banner = document.createElement("div");
  banner.id = "demoModeBanner";
  banner.className = "demo-banner";
  banner.setAttribute("role", "status");
  banner.innerHTML = `
    <span class="demo-banner-text">Demo mode: accounts and orders are fake and reset when the server restarts.</span>
    <span class="demo-banner-actions" id="demoBannerActions"></span>
  `;
  document.body.appendChild(banner);
  document.body.classList.add("has-demo-banner");
}

async function initDemoBanner() {
  try {
    const isDemo = await getDemoStatus();
    if (isDemo === true) {
      renderDemoBanner();
    }
  } catch {
    // Ignore when mock-status endpoint is disabled
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initDemoBanner);
} else {
  initDemoBanner();
}
