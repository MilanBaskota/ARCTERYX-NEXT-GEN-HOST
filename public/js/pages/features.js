/**
 * Features Page Script (features.html)
 * Renders software options from getSoftware() and hardware/support facts from getSettings().
 */

import { getSettings, getSoftware } from "../api.js";
import { escapeHtml } from "../ui/escape.js";
import { getIconSvg } from "../ui/icons.js";
import { isPlaceholder, missingDataTagHtml } from "../ui/placeholder.js";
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
      const hasVersions = Array.isArray(sw.versions) && sw.versions.length > 0;
      const versionsHtml = hasVersions
        ? `<span class="mono">${escapeHtml(sw.versions.join(", "))}</span>`
        : `Not available yet${missingDataTagHtml("software.versions")}`;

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
          <p class="muted-note">Versions: ${versionsHtml}</p>
          ${sw.note ? `<p>${escapeHtml(sw.note)}</p>` : ""}
        </article>
      `;
    })
    .join("");
}

// Apply factual settings (support channels; hide Discord link if empty)
function applySettings(settings) {
  if (!settings || typeof settings !== "object") return;

  const promiseEl = document.getElementById("featuresSupportPromise");
  const replyPromise = settings.supportReplyPromise || settings.supportPromise;
  if (promiseEl && replyPromise) {
    promiseEl.textContent = replyPromise;
  }

  const hoursEl = document.getElementById("featuresSupportHours");
  if (hoursEl) {
    const bh = String(settings.businessHours || "").trim();
    if (bh && !isPlaceholder(bh)) {
      hoursEl.textContent = `Business hours: ${bh}`;
      hoursEl.hidden = false;
    } else {
      hoursEl.textContent = "";
      hoursEl.hidden = true;
    }
  }

  const discordEl = document.getElementById("featuresDiscord");
  if (discordEl) {
    const val = String(settings.discordUrl || "").trim();
    if (/^https?:\/\//i.test(val)) {
      discordEl.innerHTML = `<a href="${escapeHtml(val)}" target="_blank" rel="noopener noreferrer">Discord community</a>`;
      discordEl.hidden = false;
    } else {
      discordEl.textContent = "";
      discordEl.hidden = true;
    }
  }

  const emailEl = document.getElementById("featuresEmail");
  if (emailEl) {
    const mail = String(settings.email || "").trim();
    if (mail.includes("@") && !isPlaceholder(mail)) {
      emailEl.innerHTML = `<a href="mailto:${escapeHtml(mail)}">${escapeHtml(mail)}</a>`;
      emailEl.hidden = false;
    } else {
      emailEl.textContent = "";
      emailEl.hidden = true;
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
