/**
 * Site-Wide Popup Overlay (CSP-safe: no inline style attributes)
 * Consumes /api/public/site-popups, queues by priority, honours frequency,
 * closes on Escape/backdrop/button, traps focus, and respects reduced motion.
 */

import { getPopups } from "../api.js";

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const STORAGE_PREFIX = "arcteryx_popup_dismissed_";

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str == null ? "" : String(str);
  return div.innerHTML;
}

function nl2br(escapedStr) {
  return escapedStr.replace(/\n/g, "<br>");
}

function readStorage(storage, key) {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(storage, key, value) {
  try {
    storage.setItem(key, value);
  } catch {
    // Ignore storage errors if blocked
  }
}

function shouldDisplayPopup(popup) {
  if (!popup || !popup.id) return false;
  const freq = popup.frequency || "oncePerDay";
  const key = `${STORAGE_PREFIX}${popup.id}`;

  if (freq === "oncePerSession") {
    return !readStorage(window.sessionStorage, key);
  }
  if (freq === "once") {
    return !readStorage(window.localStorage, key);
  }
  if (freq === "oncePerDay") {
    const lastDismissed = readStorage(window.localStorage, key);
    if (!lastDismissed) return true;
    const parsed = parseInt(lastDismissed, 10);
    if (Number.isNaN(parsed)) return true;
    return Date.now() - parsed >= ONE_DAY_MS;
  }
  return true;
}

function rememberDismissedPopup(popup) {
  if (!popup || !popup.id) return;
  const freq = popup.frequency || "oncePerDay";
  const key = `${STORAGE_PREFIX}${popup.id}`;
  if (freq === "oncePerSession") {
    writeStorage(window.sessionStorage, key, "1");
    return;
  }
  writeStorage(window.localStorage, key, String(Date.now()));
}

function isSafeLink(url) {
  if (!url || typeof url !== "string") return false;
  const t = url.trim();
  if (/^(javascript|data|vbscript):/i.test(t)) return false;
  return t.startsWith("https://") || t.startsWith("/") || t.startsWith("#");
}

function ensurePopupElements() {
  let overlay = document.getElementById("sitePopupOverlay");
  if (overlay) return overlay;

  overlay = document.createElement("div");
  overlay.className = "site-popup-overlay";
  overlay.id = "sitePopupOverlay";
  overlay.setAttribute("aria-hidden", "true");
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("aria-labelledby", "sitePopupTitle");
  overlay.innerHTML = `
    <div class="site-popup-card" id="sitePopupCard">
      <button type="button" class="site-popup-close" id="sitePopupClose" aria-label="Close announcement">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>
      </button>
      <div class="site-popup-media" id="sitePopupMedia" hidden>
        <img id="sitePopupImage" src="" alt="Announcement banner">
      </div>
      <div class="site-popup-content">
        <span class="site-popup-tag" id="sitePopupTag" hidden></span>
        <h2 class="site-popup-title" id="sitePopupTitle"></h2>
        <div class="site-popup-body" id="sitePopupBody"></div>
        <div class="site-popup-actions">
          <a href="#" class="site-popup-cta" id="sitePopupCta" hidden>Learn more</a>
          <button type="button" class="site-popup-dismiss" id="sitePopupDismiss">Dismiss</button>
        </div>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);
  return overlay;
}

export async function initPopupOverlay({ loadPopups = getPopups } = {}) {
  let list = [];
  try {
    list = await loadPopups();
  } catch {
    return;
  }

  if (!Array.isArray(list) || list.length === 0) return;

  const queue = list.filter(shouldDisplayPopup);
  if (queue.length === 0) return;

  const overlay = ensurePopupElements();
  const closeBtn = document.getElementById("sitePopupClose");
  const dismissBtn = document.getElementById("sitePopupDismiss");
  const media = document.getElementById("sitePopupMedia");
  const img = document.getElementById("sitePopupImage");
  const tag = document.getElementById("sitePopupTag");
  const title = document.getElementById("sitePopupTitle");
  const body = document.getElementById("sitePopupBody");
  const ctaBtn = document.getElementById("sitePopupCta");

  let currentPopup = null;
  let lastFocused = null;
  const reducedMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function getFocusable() {
    return Array.from(overlay.querySelectorAll("a[href]:not([hidden]), button:not([disabled]):not([hidden])")).filter(
      (el) => !el.hidden
    );
  }

  function onKeyDown(e) {
    if (e.key === "Escape") {
      e.preventDefault();
      dismissCurrent();
      return;
    }
    if (e.key === "Tab") {
      const focusables = getFocusable();
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  }

  function dismissCurrent() {
    if (!currentPopup) return;
    overlay.classList.remove("active");
    overlay.setAttribute("aria-hidden", "true");
    document.removeEventListener("keydown", onKeyDown);
    rememberDismissedPopup(currentPopup);
    currentPopup = null;

    if (lastFocused && typeof lastFocused.focus === "function") {
      lastFocused.focus();
    }

    if (queue.length > 0) {
      window.setTimeout(showNext, reducedMotion ? 50 : 350);
    }
  }

  function showNext() {
    if (queue.length === 0) return;
    lastFocused = document.activeElement;
    currentPopup = queue.shift();

    if (currentPopup.tag) {
      tag.textContent = currentPopup.tag;
      tag.hidden = false;
    } else {
      tag.textContent = "";
      tag.hidden = true;
    }

    title.textContent = currentPopup.title || "Announcement";
    body.innerHTML = nl2br(escapeHtml(currentPopup.message || ""));

    if (currentPopup.image && isSafeLink(currentPopup.image)) {
      img.src = currentPopup.image;
      media.hidden = false;
    } else {
      img.src = "";
      media.hidden = true;
    }

    const ctaLink = currentPopup.ctaLink ? String(currentPopup.ctaLink).trim() : "";
    if (ctaLink && isSafeLink(ctaLink)) {
      ctaBtn.hidden = false;
      ctaBtn.textContent = currentPopup.ctaLabel ? String(currentPopup.ctaLabel).trim() : "Learn more";
      ctaBtn.href = ctaLink;
      const isExternal = /^https?:\/\//i.test(ctaLink) && !ctaLink.startsWith(window.location.origin);
      if (isExternal) {
        ctaBtn.target = "_blank";
        ctaBtn.rel = "noopener noreferrer";
      } else {
        ctaBtn.target = "_self";
        ctaBtn.removeAttribute("rel");
      }
    } else {
      ctaBtn.hidden = true;
    }

    closeBtn.onclick = dismissCurrent;
    dismissBtn.onclick = dismissCurrent;
    overlay.onclick = (e) => {
      if (e.target === overlay) dismissCurrent();
    };
    document.addEventListener("keydown", onKeyDown);

    overlay.classList.add("active");
    overlay.setAttribute("aria-hidden", "false");
    closeBtn.focus();
  }

  showNext();
}
