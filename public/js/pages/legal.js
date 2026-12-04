/**
 * Shared Legal Pages Script (public/legal/*)
 * Loads settings via api.js to control the "Draft pending review" banner,
 * fill "Last updated", and populate settings-driven contact/company fields.
 */

import { getSettings } from "../api.js";
import { escapeHtml } from "../ui/escape.js";
import { initScrollReveals } from "../ui/scroll-reveal.js";

function applyLegalSettings(settings) {
  if (!settings || typeof settings !== "object") return;

  const draftNotice = document.getElementById("legalDraftNotice");
  if (draftNotice) {
    draftNotice.hidden = settings.legalReviewed === true;
  }

  const updatedEl = document.getElementById("legalLastUpdated");
  if (updatedEl) {
    updatedEl.textContent = settings.legalLastUpdated || "[TODO: set review date]";
  }

  const email = String(settings.supportEmail || settings.email || "").trim();
  const normalized = {
    ...settings,
    supportEmail: email,
  };

  document.querySelectorAll("[data-legal-setting]").forEach((el) => {
    const key = el.getAttribute("data-legal-setting");
    const val = normalized[key];
    if (val === undefined) return;

    if (key === "supportEmail" || key === "email") {
      if (typeof val === "string" && val.includes("@") && !val.startsWith("[TODO")) {
        el.innerHTML = `<a href="mailto:${escapeHtml(val)}" class="inline-link">${escapeHtml(val)}</a>`;
      } else {
        el.textContent = val || "[TODO]";
      }
      return;
    }

    if (key === "discordUrl") {
      const row = el.closest("[data-discord-row]");
      if (typeof val === "string" && /^https?:\/\//i.test(val.trim())) {
        el.innerHTML = `<a href="${escapeHtml(val.trim())}" target="_blank" rel="noopener noreferrer" class="inline-link">${escapeHtml(val.trim())}</a>`;
        if (row) row.hidden = false;
      } else {
        el.textContent = "";
        if (row) row.hidden = true;
      }
      return;
    }

    el.textContent = val === "" ? "[TODO]" : String(val);
  });
}

async function initLegalPage() {
  initScrollReveals();

  try {
    const settings = await getSettings();
    applyLegalSettings(settings);
  } catch {
    // Keep safe draft notice and defaults on failure
  }
}

initLegalPage();
