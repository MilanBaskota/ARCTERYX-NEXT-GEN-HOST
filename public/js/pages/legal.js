/**
 * Shared Legal Pages Script (public/legal/*)
 * Loads settings via api.js to control the "Draft pending review" banner,
 * fill "Last updated", and populate settings-driven contact/company fields.
 */

import { getSettings } from "../api.js";
import { escapeHtml } from "../ui/escape.js";
import { isPlaceholder, setFallbackContent } from "../ui/placeholder.js";
import { initScrollReveals } from "../ui/scroll-reveal.js";

function applyLegalSettings(settings) {
  if (!settings || typeof settings !== "object") return;

  const draftNotice = document.getElementById("legalDraftNotice");
  if (draftNotice) {
    draftNotice.hidden = settings.legalReviewed === true;
  }

  const updatedEl = document.getElementById("legalLastUpdated");
  if (updatedEl) {
    setFallbackContent(updatedEl, settings.legalLastUpdated, "legalLastUpdated");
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
      const row = el.closest("[data-email-row]");
      if (typeof val === "string" && val.includes("@") && !isPlaceholder(val)) {
        el.innerHTML = `<a href="mailto:${escapeHtml(val)}" class="inline-link">${escapeHtml(val)}</a>`;
        if (row) row.hidden = false;
      } else {
        el.textContent = "";
        if (row) row.hidden = true;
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

    if (key === "businessHours" || key === "supportHours") {
      const row = el.closest("[data-hours-row]");
      if (typeof val === "string" && !isPlaceholder(val)) {
        el.textContent = val.trim();
        if (row) row.hidden = false;
      } else {
        el.textContent = "";
        if (row) row.hidden = true;
      }
      return;
    }

    setFallbackContent(el, val, key);
  });

  // Render contact channels in legal copy (e.g. privacy deletion request)
  const discordUrl = String(settings.discordUrl || "").trim();
  const hasDiscord = !isPlaceholder(discordUrl) && /^https?:\/\//i.test(discordUrl);
  const hasEmail = email.includes("@") && !isPlaceholder(email);
  document.querySelectorAll("[data-legal-contact]").forEach((el) => {
    const parts = [];
    if (hasDiscord) {
      parts.push(`contact us on our <a href="${escapeHtml(discordUrl)}" target="_blank" rel="noopener noreferrer" class="inline-link">Discord server</a>`);
    }
    if (hasEmail) {
      parts.push(`email <a href="mailto:${escapeHtml(email)}" class="inline-link">${escapeHtml(email)}</a>`);
    }
    if (parts.length > 0) {
      el.innerHTML = parts.join(" or ");
    } else {
      el.textContent = "contact us through our support page";
    }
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
