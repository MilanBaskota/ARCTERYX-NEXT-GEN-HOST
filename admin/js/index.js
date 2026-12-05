import { initAdminShell } from "./shell.js";

async function init() {
  try {
    const user = await initAdminShell("Dashboard");
    const welcomeEl = document.getElementById("dashboardWelcome");
    if (welcomeEl && user?.email) {
      welcomeEl.textContent = `Welcome, ${user.email}.`;
    }
  } catch {
    // 401 redirects to login inside adminFetch
  }
}

init();
