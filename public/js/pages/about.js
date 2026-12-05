/**
 * About Page Script (about.html)
 * Loads companyLegalName, registrationStatus, and support details from settings.json via api.js.
 */

import { getSettings } from "../api.js";
import { escapeHtml } from "../ui/escape.js";
import { isPlaceholder } from "../ui/placeholder.js";
import { initScrollReveals } from "../ui/scroll-reveal.js";

function applyAboutSettings(settings) {
  if (!settings || typeof settings !== "object") return;

  const legalNameEl = document.getElementById("aboutLegalName");
  const regStatusEl = document.getElementById("aboutRegistrationStatus");
  const locEl = document.getElementById("aboutLocation");
  const promiseEl = document.getElementById("aboutSupportPromise");
  const emailEl = document.getElementById("aboutEmail");
  const discordEl = document.getElementById("aboutDiscord");

  if (legalNameEl && settings.companyLegalName !== undefined) {
    legalNameEl.textContent = settings.companyLegalName;
  }
  if (regStatusEl && settings.registrationStatus !== undefined) {
    regStatusEl.textContent = settings.registrationStatus;
  }
  if (locEl && settings.location) {
    locEl.textContent = settings.location;
  }
  const replyPromise = settings.supportReplyPromise || settings.supportPromise;
  if (promiseEl && replyPromise) {
    promiseEl.textContent = replyPromise;
  }

  const mail = String(settings.supportEmail || settings.email || "").trim();
  if (emailEl) {
    if (mail.includes("@") && !isPlaceholder(mail)) {
      emailEl.innerHTML = `Email: <a href="mailto:${escapeHtml(mail)}">${escapeHtml(mail)}</a>`;
      emailEl.hidden = false;
    } else {
      emailEl.textContent = "";
      emailEl.hidden = true;
    }
  }

  if (discordEl) {
    const url = String(settings.discordUrl || "").trim();
    if (/^https?:\/\//i.test(url)) {
      discordEl.innerHTML = `Discord: <a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">Join our Discord</a>`;
      discordEl.hidden = false;
    } else {
      discordEl.textContent = "";
      discordEl.hidden = true;
    }
  }
}

async function initAboutPage() {
  initScrollReveals();

  try {
    const settings = await getSettings();
    applyAboutSettings(settings);
  } catch {
    // Keep safe HTML defaults if settings fail to load
  }
}

initAboutPage();
