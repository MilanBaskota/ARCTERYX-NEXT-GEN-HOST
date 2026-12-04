/**
 * Java vs Bedrock Page Script (java-vs-bedrock.html)
 * Initializes scroll reveals and lists available software options per edition from api.js.
 */

import { getSoftware } from "../api.js";
import { escapeHtml } from "../ui/escape.js";
import { initScrollReveals } from "../ui/scroll-reveal.js";

function renderEditionSoftware(items) {
  const listEl = document.getElementById("editionSoftwareList");
  const emptyEl = document.getElementById("editionSoftwareEmpty");
  if (!listEl || !emptyEl) return;

  if (!Array.isArray(items) || items.length === 0) {
    listEl.innerHTML = "";
    emptyEl.hidden = false;
    return;
  }

  emptyEl.hidden = true;
  listEl.innerHTML = items
    .map((sw) => {
      const capabilities = [];
      if (sw.supportsPlugins) capabilities.push("plugins");
      if (sw.supportsMods) capabilities.push("mods");
      const capText = capabilities.length ? ` (${capabilities.join(", ")})` : "";
      const noteText = sw.note ? ` — ${sw.note}` : "";
      return `<li><strong>${escapeHtml(sw.name)}</strong> [${escapeHtml(sw.edition)}]${escapeHtml(capText)}${escapeHtml(noteText)}</li>`;
    })
    .join("");
}

async function initJavaVsBedrockPage() {
  initScrollReveals();

  try {
    const software = await getSoftware();
    renderEditionSoftware(software);
  } catch {
    renderEditionSoftware([]);
  }
}

initJavaVsBedrockPage();
