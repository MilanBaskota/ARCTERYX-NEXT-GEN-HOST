/**
 * Mods & Plugins Page Script (mods-plugins.html)
 * Loads software options from getSoftware() and renders cards grouped by edition.
 */

import { getSoftware } from "../api.js";
import { escapeHtml } from "../ui/escape.js";
import { isPlaceholder, missingDataTagHtml } from "../ui/placeholder.js";
import { initScrollReveals } from "../ui/scroll-reveal.js";

const EDITION_GROUPS = [
  { key: "java", title: "Java Edition" },
  { key: "bedrock", title: "Bedrock Edition" },
];

// Build markup for a single software card
function renderSoftwareCard(sw) {
  const hasVersions = Array.isArray(sw.versions) && sw.versions.length > 0;
  const versionsHtml = hasVersions
    ? `<span class="mono">${escapeHtml(sw.versions.join(", "))}</span>`
    : `Not available yet${missingDataTagHtml("software.versions")}`;

  return `
    <article class="card software-card">
      <div class="software-card-head">
        <h4>${escapeHtml(sw.name)}</h4>
        <span class="badge">${escapeHtml(sw.edition)}</span>
      </div>
      <div class="software-badges">
        <span class="badge ${sw.supportsPlugins ? "badge-success" : ""}">
          Plugins: ${sw.supportsPlugins ? "Supported" : "Not supported"}
        </span>
        <span class="badge ${sw.supportsMods ? "badge-success" : ""}">
          Mods: ${sw.supportsMods ? "Supported" : "Not supported"}
        </span>
      </div>
      <p class="muted-note">Versions: ${versionsHtml}</p>
      ${sw.note ? `<p>${escapeHtml(sw.note)}</p>` : ""}
    </article>
  `;
}

// Group software cards by edition (Java vs Bedrock)
function renderGroupedSoftware(items) {
  const container = document.getElementById("softwareEditionGroups");
  const empty = document.getElementById("softwareGroupsEmpty");
  if (!container || !empty) return;

  if (!Array.isArray(items) || items.length === 0) {
    container.innerHTML = "";
    empty.hidden = false;
    return;
  }

  empty.hidden = true;
  const groupsMarkup = EDITION_GROUPS.map((group) => {
    const groupItems = items.filter(
      (item) => String(item.edition || "").toLowerCase() === group.key
    );
    if (groupItems.length === 0) return "";

    return `
      <div class="edition-group">
        <h3 class="edition-group-title">${escapeHtml(group.title)}</h3>
        <div class="grid grid-3">
          ${groupItems.map(renderSoftwareCard).join("")}
        </div>
      </div>
    `;
  }).join("");

  container.innerHTML = groupsMarkup;
}

async function initModsPluginsPage() {
  initScrollReveals();

  try {
    const items = await getSoftware();
    renderGroupedSoftware(items);
  } catch {
    renderGroupedSoftware([]);
  }
}

initModsPluginsPage();
