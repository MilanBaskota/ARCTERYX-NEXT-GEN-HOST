import { adminFetch } from "./adminFetch.js";
import { initAdminShell } from "./shell.js";
import { showToast } from "./toast.js";

let initialIndexing = false;

const errorBox = document.getElementById("settingsErrorBox");
const indexingCheckbox = document.getElementById("setIndexing");
const indexingConfirmWrap = document.getElementById("indexingConfirmWrap");
const indexingConfirmLabel = document.getElementById("indexingConfirmLabel");
const indexingConfirmInput = document.getElementById("setIndexingConfirm");

function applySettings(s) {
  document.getElementById("setBrandName").value = s.brandName || "";
  document.getElementById("setTagline").value = s.tagline || "";
  document.getElementById("setCompanyLegalName").value = s.companyLegalName || "";
  document.getElementById("setRegistrationStatus").value = s.registrationStatus || "";
  document.getElementById("setSiteUrl").value = s.siteUrl || "";
  document.getElementById("setEmail").value = s.email || "";
  document.getElementById("setDiscordUrl").value = s.discordUrl || "";
  document.getElementById("setPanelUrl").value = s.panelUrl || "";
  document.getElementById("setLegalReviewed").checked = s.legalReviewed === true;
  document.getElementById("setShowPanelLogin").checked = s.showPanelLogin === true;
  document.getElementById("setSeasonalEffect").value = s.seasonalEffect || "auto";
  initialIndexing = s.indexing === true;
  indexingCheckbox.checked = initialIndexing;
  indexingConfirmWrap.hidden = true;
  indexingConfirmInput.value = "";
}

async function loadSettings() {
  const res = await adminFetch("/api/admin/content/settings", { method: "GET" });
  applySettings(res.data || {});
}

function bindEvents() {
  indexingCheckbox.addEventListener("change", () => {
    const changed = indexingCheckbox.checked !== initialIndexing;
    indexingConfirmWrap.hidden = !changed;
    if (changed) {
      const word = indexingCheckbox.checked ? "ENABLE" : "DISABLE";
      indexingConfirmLabel.textContent = `Type ${word} to confirm changing search indexing`;
    }
  });

  document.getElementById("settingsForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    errorBox.hidden = true;
    const payload = {
      brandName: document.getElementById("setBrandName").value.trim(),
      tagline: document.getElementById("setTagline").value.trim(),
      companyLegalName: document.getElementById("setCompanyLegalName").value.trim(),
      registrationStatus: document.getElementById("setRegistrationStatus").value.trim(),
      siteUrl: document.getElementById("setSiteUrl").value.trim(),
      email: document.getElementById("setEmail").value.trim(),
      discordUrl: document.getElementById("setDiscordUrl").value.trim(),
      panelUrl: document.getElementById("setPanelUrl").value.trim(),
      seasonalEffect: document.getElementById("setSeasonalEffect").value,
      legalReviewed: document.getElementById("setLegalReviewed").checked,
      showPanelLogin: document.getElementById("setShowPanelLogin").checked,
      indexing: indexingCheckbox.checked,
    };
    if (indexingCheckbox.checked !== initialIndexing) {
      payload.confirmIndexing = indexingConfirmInput.value.trim();
    }

    try {
      const res = await adminFetch("/api/admin/content/settings", {
        method: "PUT",
        body: JSON.stringify(payload),
      });
      applySettings(res.data || {});
      showToast("Settings saved.");
    } catch (err) {
      errorBox.textContent = err.message || "Could not save settings.";
      errorBox.hidden = false;
    }
  });
}

async function init() {
  await initAdminShell("Settings");
  bindEvents();
  await loadSettings();
}

init().catch((err) => showToast(err.message || "Failed to load settings.", "error"));
