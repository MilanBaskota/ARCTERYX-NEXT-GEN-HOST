/**
 * Locations Page Script (locations.html)
 * Loads our single location entry from getLocations() and shows node region from settings.
 */

import { getLocations, getSettings } from "../api.js";
import { escapeHtml } from "../ui/escape.js";
import { getIconSvg } from "../ui/icons.js";
import { isPlaceholder, missingDataTagHtml } from "../ui/placeholder.js";
import { initScrollReveals } from "../ui/scroll-reveal.js";

// Render location cards from data/locations.json
function renderLocations(locations, settings) {
  const container = document.getElementById("locationsList");
  const empty = document.getElementById("locationsEmpty");
  if (!container || !empty) return;

  if (!Array.isArray(locations) || locations.length === 0) {
    container.innerHTML = "";
    empty.hidden = false;
    return;
  }

  empty.hidden = true;
  const regionName = settings && settings.nodeLocation ? settings.nodeLocation : "India";

  container.innerHTML = locations
    .map(
      (loc) => `
        <article class="card location-card">
          <div class="location-card-head">
            <div>
              <p class="eyebrow">${escapeHtml(regionName)}</p>
              <h2>${isPlaceholder(loc.cityCountry) ? `Not available yet${missingDataTagHtml("locations.cityCountry")}` : escapeHtml(loc.cityCountry)}</h2>
            </div>
            <span class="location-icon">${getIconSvg("globe")}</span>
          </div>
          <p>${escapeHtml(loc.note || "")}</p>
          <p class="muted-note mono">ID: ${escapeHtml(loc.id)}</p>
        </article>
      `
    )
    .join("");
}

async function initLocationsPage() {
  initScrollReveals();

  const [locationsRes, settingsRes] = await Promise.allSettled([
    getLocations(),
    getSettings(),
  ]);

  const locations = locationsRes.status === "fulfilled" ? locationsRes.value : [];
  const settings = settingsRes.status === "fulfilled" ? settingsRes.value : null;

  renderLocations(locations, settings);
}

initLocationsPage();
