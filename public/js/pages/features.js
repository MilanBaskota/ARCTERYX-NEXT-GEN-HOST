/**
 * Features Page Script (features.html)
 * Renders software options from getSoftware() and hardware/support facts from getSettings().
 */

import { getSettings, getSoftware } from "../api.js";
import { escapeHtml } from "../ui/escape.js";
import { getIconSvg } from "../ui/icons.js";
import { initScrollReveals } from "../ui/scroll-reveal.js";

function populateIcons() {
  const map = {
    iconPanel: "panel",
    iconBackups: "backups",
    iconStorage: "storage",
    iconShield: "shield",
  };
  Object.entries(map).forEach(([id, iconName]) => {
    const el = document.getElementById(id);
    if (el) el.innerHTML = getIconSvg(iconName);
  });
}

// Render supported server software cards
function renderSoftwareList(items) {
  const grid = document.getElementById("featuresSoftwareGrid");
  const empty = document.getElementById("featuresSoftwareEmpty");
  if (!grid || !empty) return;

  if (!Array.isArray(items) || items.length === 0) {
    grid.innerHTML = "";
    empty.hidden = false;
    return;
  }

  empty.hidden = true;
  grid.innerHTML = items
    .map((sw) => {
      const versionsText = Array.isArray(sw.versions) && sw.versions.length
        ? sw.versions.join(", ")
        : "[TODO]";

      return `
        <article class="card software-card">
          <div class="software-card-head">
            <h3>${escapeHtml(sw.name)}</h3>
            <span class="badge">${escapeHtml(sw.edition)}</span>
          </div>
          <div class="software-badges">
            <span class="badge ${sw.supportsPlugins ? "badge-success" : ""}">
              Plugins: ${sw.supportsPlugins ? "Yes" : "No"}
            </span>
            <span class="badge ${sw.supportsMods ? "badge-success" : ""}">
              Mods: ${sw.supportsMods ? "Yes" : "No"}
            </span>
          </div>
          <p class="muted-note">Versions: <span class="mono">${escapeHtml(versionsText)}</span></p>
          ${sw.note ? `<p>${escapeHtml(sw.note)}</p>` : ""}
        </article>
      `;
    })
    .join("");
}

// Apply factual settings (node location and support channels)
function applySettings(settings) {
  if (!settings || typeof settings !== "object") return;

  const nodeEl = document.getElementById("featuresNodeLocation");
  if (nodeEl) {
    nodeEl.textContent = settings.nodeLocation || "[TODO]";
  }

  const promiseEl = document.getElementById("featuresSupportPromise");
  if (promiseEl && settings.supportPromise) {
    promiseEl.textContent = settings.supportPromise;
  }

  const hoursEl = document.getElementById("featuresSupportHours");
  if (hoursEl && settings.supportHours) {
    hoursEl.textContent = `Support hours: ${settings.supportHours}`;
  }

  const discordEl = document.getElementById("featuresDiscord");
  if (discordEl && settings.discordUrl) {
    const val = String(settings.discordUrl).trim();
    if (/^https?:\/\//i.test(val)) {
      discordEl.innerHTML = `<a href="${escapeHtml(val)}" target="_blank" rel="noopener noreferrer">Discord community</a>`;
    } else {
      discordEl.textContent = `Discord: ${val}`;
    }
  }

  const emailEl = document.getElementById("featuresEmail");
  if (emailEl && settings.email) {
    const mail = String(settings.email).trim();
    if (mail.includes("@") && !mail.startsWith("[TODO")) {
      emailEl.innerHTML = `<a href="mailto:${escapeHtml(mail)}">${escapeHtml(mail)}</a>`;
    } else {
      emailEl.textContent = `Email: ${mail}`;
    }
  }

  const statusLink = document.getElementById("featuresStatusLink");
  if (statusLink && settings.statusPageUrl) {
    statusLink.setAttribute("href", settings.statusPageUrl);
  }
}

async function initFeaturesPage() {
  initScrollReveals();
  populateIcons();

  const [softwareRes, settingsRes] = await Promise.allSettled([
    getSoftware(),
    getSettings(),
  ]);

  renderSoftwareList(
    softwareRes.status === "fulfilled" ? softwareRes.value : []
  );

  if (settingsRes.status === "fulfilled") {
    applySettings(settingsRes.value);
  }
}

initFeaturesPage();
