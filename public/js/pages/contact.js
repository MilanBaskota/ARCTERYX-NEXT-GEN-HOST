/**
 * Contact & Support Request Page Script (contact.html)
 * Loads support settings via api.js, optionally loads Turnstile when configured,
 * validates form fields with accessible errors, enforces honeypot check, and calls createSupportRequest().
 */

import { createSupportRequest, getFaq, getSettings } from "../api.js";
import { escapeHtml } from "../ui/escape.js";
import { isPlaceholder } from "../ui/placeholder.js";
import { initScrollReveals } from "../ui/scroll-reveal.js";

const MAX_MESSAGE_LEN = 2000;
const RENDERED_AT = Date.now();

function applyContactSidebar(settings) {
  if (!settings || typeof settings !== "object") return;

  const emailRow = document.getElementById("contactEmailRow");
  const emailEl = document.getElementById("contactSidebarEmail");
  const mail = String(settings.supportEmail || settings.email || "").trim();
  if (emailEl) {
    if (mail.includes("@") && !isPlaceholder(mail)) {
      emailEl.innerHTML = `<a href="mailto:${escapeHtml(mail)}">${escapeHtml(mail)}</a>`;
      if (emailRow) emailRow.hidden = false;
    } else {
      emailEl.textContent = "";
      if (emailRow) emailRow.hidden = true;
    }
  }

  const hoursRow = document.getElementById("contactHoursRow");
  const hoursEl = document.getElementById("contactSupportHours");
  const bh = String(settings.businessHours || "").trim();
  if (hoursEl) {
    if (bh && !isPlaceholder(bh)) {
      hoursEl.textContent = bh;
      if (hoursRow) hoursRow.hidden = false;
    } else {
      hoursEl.textContent = "";
      if (hoursRow) hoursRow.hidden = true;
    }
  }

  const promiseEl = document.getElementById("contactSuccessPromise");
  const sidePromiseEl = document.getElementById("contactSidebarPromise");
  const replyPromise = settings.supportReplyPromise || settings.supportPromise;
  if (replyPromise) {
    if (promiseEl) promiseEl.textContent = replyPromise;
    if (sidePromiseEl) sidePromiseEl.textContent = replyPromise;
  }

  const discordRow = document.getElementById("contactDiscordRow");
  const discordEl = document.getElementById("contactDiscord");
  if (discordRow && discordEl) {
    const url = String(settings.discordUrl || "").trim();
    if (/^https?:\/\//i.test(url)) {
      discordEl.innerHTML = `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">Join our Discord</a>`;
      discordRow.hidden = false;
    } else {
      discordEl.textContent = "";
      discordRow.hidden = true;
    }
  }

  const statusLink = document.getElementById("contactStatusLink");
  if (statusLink && settings.statusPageUrl) {
    statusLink.setAttribute("href", settings.statusPageUrl);
  }
}

// Load Cloudflare Turnstile script only when a site key is configured
function initTurnstileIfConfigured(siteKey) {
  const container = document.getElementById("turnstileContainer");
  if (!container || !siteKey || !String(siteKey).trim()) return;

  container.hidden = false;
  const script = document.createElement("script");
  script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js";
  script.async = true;
  script.defer = true;
  script.onload = () => {
    if (window.turnstile && typeof window.turnstile.render === "function") {
      window.turnstile.render(container, { sitekey: String(siteKey).trim() });
    }
  };
  document.head.appendChild(script);
}

function setFieldError(inputId, errorId, message) {
  const input = document.getElementById(inputId);
  const errorEl = document.getElementById(errorId);
  if (input) {
    if (message) input.setAttribute("aria-invalid", "true");
    else input.removeAttribute("aria-invalid");
  }
  if (errorEl) errorEl.textContent = message || "";
}

function validateForm() {
  const rules = [
    ["contactName", "contactNameError", (v) => (v.length < 2 || v.length > 80) && "Name must be between 2 and 80 characters."],
    ["contactEmail", "contactEmailError", (v) => (!v || v.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) && "Please enter a valid email address."],
    ["contactCategory", "contactCategoryError", (v) => !v && "Please choose a category."],
    [
      "contactMessage",
      "contactMessageError",
      (v) => (v.length < 10 && "Message must be at least 10 characters.") || (v.length > MAX_MESSAGE_LEN && `Message must be ${MAX_MESSAGE_LEN} characters or fewer.`),
    ],
  ];

  let firstInvalid = null;
  rules.forEach(([inputId, errorId, check]) => {
    const val = document.getElementById(inputId).value.trim();
    const errorMsg = check(val) || "";
    setFieldError(inputId, errorId, errorMsg);
    if (errorMsg && !firstInvalid) firstInvalid = inputId;
  });

  if (firstInvalid) {
    document.getElementById(firstInvalid)?.focus();
    return false;
  }
  return true;
}

function bindSupportForm() {
  const form = document.getElementById("supportRequestForm");
  const msgInput = document.getElementById("contactMessage");
  const counterEl = document.getElementById("messageCounter");
  const submitBtn = document.getElementById("contactSubmitBtn");
  const successBox = document.getElementById("contactSuccessBox");
  const refCodeEl = document.getElementById("contactRefCode");
  const errorBox = document.getElementById("contactErrorBox");
  if (!form || !msgInput || !counterEl || !submitBtn) return;

  msgInput.addEventListener("input", () => {
    counterEl.textContent = `${msgInput.value.length} / ${MAX_MESSAGE_LEN}`;
    const v = msgInput.value.trim();
    if (v.length >= 10 && v.length <= MAX_MESSAGE_LEN) setFieldError("contactMessage", "contactMessageError", "");
  });

  // Live validation on blur/input
  const liveRules = [
    ["contactName", "contactNameError", (v) => (v.length < 2 || v.length > 80) && "Name must be between 2 and 80 characters."],
    ["contactEmail", "contactEmailError", (v) => (!v || v.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) && "Please enter a valid email address."],
    ["contactCategory", "contactCategoryError", (v) => !v && "Please choose a category."],
    ["contactMessage", "contactMessageError", (v) => (v.length < 10 && "Message must be at least 10 characters.") || (v.length > MAX_MESSAGE_LEN && `Message must be ${MAX_MESSAGE_LEN} characters or fewer.`)],
  ];
  liveRules.forEach(([inputId, errorId, check]) => {
    const el = document.getElementById(inputId);
    if (!el) return;
    const ev = el.tagName === "SELECT" ? "change" : "blur";
    el.addEventListener(ev, () => {
      const msg = check(el.value.trim()) || "";
      setFieldError(inputId, errorId, msg);
    });
  });

  // Topic chips prefill category
  const chipsWrap = document.getElementById("contactTopicChips");
  const categorySelect = document.getElementById("contactCategory");
  if (chipsWrap && categorySelect) {
    const syncChips = () => {
      chipsWrap.querySelectorAll(".topic-chip").forEach((btn) => {
        const active = btn.dataset.category === categorySelect.value;
        btn.classList.toggle("is-active", active);
        btn.setAttribute("aria-pressed", active ? "true" : "false");
      });
    };
    chipsWrap.addEventListener("click", (e) => {
      const btn = e.target.closest(".topic-chip");
      if (!btn) return;
      categorySelect.value = btn.dataset.category || "";
      setFieldError("contactCategory", "contactCategoryError", "");
      syncChips();
      document.getElementById("contactMessage")?.focus();
    });
    categorySelect.addEventListener("change", syncChips);
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    successBox.hidden = true;
    errorBox.hidden = true;

    // Honeypot check: pretend success and do not call the API
    const hp = document.getElementById("contactWebsite");
    if (hp && hp.value.trim() !== "") {
      refCodeEl.textContent = "REQ-000000";
      successBox.hidden = false;
      form.reset();
      counterEl.textContent = `0 / ${MAX_MESSAGE_LEN}`;
      return;
    }

    if (!validateForm()) return;

    const payload = {
      website: hp ? hp.value : "",
      renderedAt: RENDERED_AT,
      name: document.getElementById("contactName").value.trim(),
      email: document.getElementById("contactEmail").value.trim(),
      category: document.getElementById("contactCategory").value.trim(),
      serverName: document.getElementById("contactServerName").value.trim(),
      message: msgInput.value.trim(),
    };
    if (window.turnstile && typeof window.turnstile.getResponse === "function") {
      payload.cfTurnstileToken = window.turnstile.getResponse();
    }

    submitBtn.disabled = true;
    submitBtn.textContent = "Sending...";

    try {
      const result = await createSupportRequest(payload);
      if (!result || result.ok !== true) {
        errorBox.textContent = "Could not send support request. Please try again.";
        errorBox.hidden = false;
        return;
      }

      refCodeEl.textContent = result.reference || "MSG-PENDING";
      successBox.hidden = false;
      form.reset();
      counterEl.textContent = `0 / ${MAX_MESSAGE_LEN}`;
    } catch (err) {
      const fields = err.details && err.details.fields;
      if (fields && typeof fields === "object") {
        if (fields.name) setFieldError("contactName", "contactNameError", fields.name);
        if (fields.email) setFieldError("contactEmail", "contactEmailError", fields.email);
        if (fields.category) setFieldError("contactCategory", "contactCategoryError", fields.category);
        if (fields.message) setFieldError("contactMessage", "contactMessageError", fields.message);
      }
      errorBox.textContent = err.message || "Could not send support request. Please try again.";
      errorBox.hidden = false;
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = "Submit request";
    }
  });
}

async function loadSuggestedFaq() {
  const card = document.getElementById("contactFaqCard");
  const list = document.getElementById("contactFaqList");
  if (!card || !list) return;
  try {
    const items = await getFaq();
    if (!Array.isArray(items) || items.length === 0) return;
    const top = items.slice(0, 3);
    list.innerHTML = top
      .map(
        (item) =>
          `<li><a href="/faq.html">${escapeHtml(item.question || "")}</a></li>`,
      )
      .join("");
    card.hidden = false;
  } catch {
    // Non-critical sidebar enhancement
  }
}

async function initContactPage() {
  initScrollReveals();
  bindSupportForm();
  loadSuggestedFaq();

  try {
    const settings = await getSettings();
    applyContactSidebar(settings);
    initTurnstileIfConfigured(settings.turnstileSiteKey);
  } catch {
    // Keep safe defaults
  }
}

initContactPage();
