/**
 * Plan Details & Inline POST Request Modal (CSP-safe)
 */

import { createRequest, getAddons, getSettings, getSoftware } from "../api.js";
import { formatPrice, getCurrency } from "../currency.js";
import { escapeHtml } from "./escape.js";

let cachedAddons = null;
let cachedSoftware = null;
let cachedSettings = null;
let modalTurnstileRendered = false;

function formatCountdown(endsAt) {
  if (!endsAt) return "";
  const ms = Date.parse(endsAt) - Date.now();
  if (!Number.isFinite(ms) || ms <= 0) return "";
  const days = Math.floor(ms / (24 * 60 * 60 * 1000));
  const hrs = Math.floor((ms % (24 * 60 * 60 * 1000)) / (60 * 60 * 1000));
  return days > 0 ? `Ends in ${days}d ${hrs}h` : `Ends in ${Math.max(1, hrs)}h`;
}

export function buildPlanPriceHtml(plan, currency) {
  const selling = formatPrice(plan.prices, currency);
  const pct = plan.discountPercent?.[currency] || 0;
  const regVal = plan.regularPrices?.[currency];
  if (plan.offer?.enabled && pct > 0 && regVal) {
    const regStr = formatPrice({ [currency]: regVal }, currency);
    const label = plan.offer.label ? escapeHtml(plan.offer.label) : "Offer";
    const countdown = formatCountdown(plan.offer.endsAt);
    return `
      <div class="plan-price-block">
        <div class="plan-price-top">
          <span class="plan-offer-label">${label}</span>
          <span class="plan-save-pill">Save ${pct}%</span>
          ${countdown ? `<span class="plan-offer-countdown">${escapeHtml(countdown)}</span>` : ""}
        </div>
        <p class="plan-price">
          <strong class="plan-price-amount">${escapeHtml(selling)}</strong>
          <del class="plan-price-regular">${escapeHtml(regStr)}</del>
          <span class="plan-price-cycle">/ month</span>
        </p>
      </div>
    `;
  }
  return `
    <p class="plan-price">
      <strong class="plan-price-amount">${escapeHtml(selling)}</strong>
      <span class="plan-price-cycle">/ month</span>
    </p>
  `;
}

async function ensureModalData() {
  const tasks = [];
  if (!cachedAddons) tasks.push(getAddons().then((d) => { cachedAddons = d; }).catch(() => { cachedAddons = []; }));
  if (!cachedSoftware) tasks.push(getSoftware().then((d) => { cachedSoftware = d; }).catch(() => { cachedSoftware = []; }));
  if (!cachedSettings) tasks.push(getSettings().then((d) => { cachedSettings = d; }).catch(() => { cachedSettings = {}; }));
  if (tasks.length) await Promise.all(tasks);
}

function initModalTurnstile(container, siteKey) {
  if (!container || !siteKey) return;
  container.hidden = false;
  const render = () => {
    if (!modalTurnstileRendered && window.turnstile && typeof window.turnstile.render === "function") {
      window.turnstile.render(container, { sitekey: siteKey });
      modalTurnstileRendered = true;
    } else if (modalTurnstileRendered && window.turnstile && typeof window.turnstile.reset === "function") {
      window.turnstile.reset();
    }
  };
  if (window.turnstile) {
    render();
    return;
  }
  const existing = document.querySelector('script[src*="challenges.cloudflare.com/turnstile"]');
  if (existing) {
    existing.addEventListener("load", render, { once: true });
    return;
  }
  const s = document.createElement("script");
  s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js";
  s.async = true;
  s.defer = true;
  s.onload = render;
  document.head.appendChild(s);
}

export async function openPlanPopup(plan) {
  if (!plan) return;
  await ensureModalData();

  let overlay = document.getElementById("planDetailOverlay");
  if (!overlay) {
    overlay = document.createElement("div");
    overlay.id = "planDetailOverlay";
    overlay.className = "modal-overlay";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-hidden", "true");
    overlay.setAttribute("aria-labelledby", "planModalTitle");
    document.body.appendChild(overlay);
  }

  const currency = getCurrency();
  const renderedAt = Date.now();
  const lastFocused = document.activeElement;
  const addons = (cachedAddons || []).filter((a) => a && a.enabled !== false);
  const software = cachedSoftware || [];

  const addonsHtml = addons.length
    ? `<div class="plan-modal-addons">
        <p class="plan-modal-subhead">Optional add-ons</p>
        ${addons.map((a) => `
          <label class="plan-addon-check">
            <input type="checkbox" name="modalAddon" value="${escapeHtml(a.id)}">
            <span>${escapeHtml(a.name)} (${escapeHtml(formatPrice(a.prices, currency))}/mo)</span>
          </label>
        `).join("")}
      </div>`
    : "";

  const swOptions = software.map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)}</option>`).join("");

  overlay.innerHTML = `
    <div class="modal-card plan-popup-modal">
      <div class="plan-modal-head">
        <div>
          <p class="eyebrow">Plan Details</p>
          <h2 id="planModalTitle">${escapeHtml(plan.name)}</h2>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" id="planModalCloseBtn" aria-label="Close">Close</button>
      </div>
      <div class="plan-modal-body">
        ${buildPlanPriceHtml(plan, currency)}
        <dl class="plan-specs">
          <div><dt>RAM</dt><dd>${escapeHtml(plan.ramGb)} GB</dd></div>
          <div><dt>CPU</dt><dd>${escapeHtml(plan.vCoreLabel || `${plan.vCores} efficient vCore`)}</dd></div>
          <div><dt>Disk</dt><dd>${escapeHtml(plan.storageGb)} GB ${escapeHtml(plan.storageType || "NVMe")}</dd></div>
          <div><dt>Backups</dt><dd>${escapeHtml(plan.backups)} slots</dd></div>
          <div><dt>Editions</dt><dd>${plan.supportsJava !== false ? "Java" : ""}${plan.supportsJava !== false && plan.supportsBedrock !== false ? " &amp; " : ""}${plan.supportsBedrock !== false ? "Bedrock" : ""}</dd></div>
          <div><dt>Plugins / Mods</dt><dd>${plan.supportsPlugins ? "Plugins" : "No plugins"} / ${plan.supportsMods ? "Mods" : "No mods"}</dd></div>
        </dl>
        ${addonsHtml}

        <div class="status-banner status-banner--success" id="planModalSuccess" role="status" hidden></div>
        <div class="status-banner status-banner--error" id="planModalError" role="alert" hidden></div>

        <form id="planModalRequestForm" class="plan-modal-form" novalidate>
          <div class="hp-field" aria-hidden="true"><input type="text" name="website" tabindex="-1" autocomplete="off"></div>
          <div class="plan-modal-grid">
            <div class="form-field">
              <label for="pmName">Your name</label>
              <input type="text" id="pmName" required maxlength="80">
            </div>
            <div class="form-field">
              <label for="pmMethod">Contact method</label>
              <select id="pmMethod">
                <option value="Discord">Discord</option>
                <option value="Email">Email</option>
                <option value="WhatsApp">WhatsApp</option>
              </select>
            </div>
            <div class="form-field">
              <label for="pmContact">Contact (username, email, or phone)</label>
              <input type="text" id="pmContact" required maxlength="120">
            </div>
            <div class="form-field">
              <label for="pmCountry">Country</label>
              <select id="pmCountry">
                <option value="Nepal">Nepal</option>
                <option value="India">India</option>
                <option value="Other">Other</option>
              </select>
            </div>
            <div class="form-field">
              <label for="pmSoftware">Server software</label>
              <select id="pmSoftware">${swOptions}</select>
            </div>
            <div class="form-field">
              <label for="pmServerName">Server name</label>
              <input type="text" id="pmServerName" required maxlength="40" placeholder="my-smp">
            </div>
          </div>
          <div class="form-field">
            <label for="pmNotes">Notes (optional)</label>
            <textarea id="pmNotes" rows="2" maxlength="1000"></textarea>
          </div>
          <label class="checkbox-field">
            <input type="checkbox" id="pmAgreeTerms" required>
            <span>I agree to the <a href="/legal/terms.html" target="_blank" rel="noopener noreferrer" class="inline-link">Terms of Service</a>.</span>
          </label>
          <div id="planModalTurnstile" class="turnstile-box" hidden></div>
          <div class="plan-modal-actions">
            <button type="submit" class="btn btn-primary" id="pmSubmitBtn">Request this plan</button>
          </div>
        </form>
      </div>
    </div>
  `;

  modalTurnstileRendered = false;
  const siteKey = typeof cachedSettings?.turnstileSiteKey === "string" ? cachedSettings.turnstileSiteKey.trim() : "";
  initModalTurnstile(document.getElementById("planModalTurnstile"), siteKey);

  const close = () => {
    overlay.classList.remove("open");
    overlay.setAttribute("aria-hidden", "true");
    document.removeEventListener("keydown", onKeyDown);
    if (lastFocused && typeof lastFocused.focus === "function") lastFocused.focus();
  };
  const onKeyDown = (e) => {
    if (e.key === "Escape") close();
  };

  document.getElementById("planModalCloseBtn")?.addEventListener("click", close);
  overlay.onclick = (e) => {
    if (e.target === overlay) close();
  };
  document.addEventListener("keydown", onKeyDown);

  const formEl = document.getElementById("planModalRequestForm");
  const errEl = document.getElementById("planModalError");
  const okEl = document.getElementById("planModalSuccess");
  const subBtn = document.getElementById("pmSubmitBtn");

  formEl?.addEventListener("submit", async (e) => {
    e.preventDefault();
    errEl.hidden = true;
    okEl.hidden = true;

    const selectedAddons = Array.from(overlay.querySelectorAll("input[name='modalAddon']:checked")).map((cb) => cb.value);
    const notesText = document.getElementById("pmNotes").value.trim();
    const combinedNotes = selectedAddons.length
      ? `${notesText ? `${notesText}\n` : ""}Selected add-ons: ${selectedAddons.join(", ")}`
      : notesText;

    const turnstileInput = overlay.querySelector('input[name="cf-turnstile-response"]');
    const payload = {
      name: document.getElementById("pmName").value.trim(),
      contactMethod: document.getElementById("pmMethod").value,
      contact: document.getElementById("pmContact").value.trim(),
      country: document.getElementById("pmCountry").value,
      planId: plan.id,
      currency,
      software: document.getElementById("pmSoftware").value || "paper",
      version: "Latest stable",
      serverName: document.getElementById("pmServerName").value.trim(),
      notes: combinedNotes,
      agreeTerms: document.getElementById("pmAgreeTerms").checked,
      website: formEl.querySelector('input[name="website"]')?.value || "",
      renderedAt,
      ...(turnstileInput?.value ? { cfTurnstileToken: turnstileInput.value.trim() } : {}),
    };

    subBtn.disabled = true;
    subBtn.textContent = "Submitting...";
    try {
      const res = await createRequest(payload);
      formEl.hidden = true;
      okEl.textContent = `Request submitted! Reference code: ${res.reference}. Save this code — we will send payment instructions privately.`;
      okEl.hidden = false;
    } catch (err) {
      errEl.textContent = err.message || "Could not submit request. Please check your details.";
      errEl.hidden = false;
    } finally {
      subBtn.disabled = false;
      subBtn.textContent = "Request this plan";
    }
  });

  overlay.classList.add("open");
  overlay.setAttribute("aria-hidden", "false");
  document.getElementById("planModalCloseBtn")?.focus();
}
