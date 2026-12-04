/**
 * Contact & Support Request Page Script (contact.html)
 * Loads support settings via api.js, optionally loads Turnstile when configured,
 * validates form fields with accessible errors, enforces honeypot check, and calls createSupportRequest().
 */

import { createSupportRequest, getSettings } from "../api.js";
import { escapeHtml } from "../ui/escape.js";
import { initScrollReveals } from "../ui/scroll-reveal.js";

const MAX_MESSAGE_LEN = 2000;

function applyContactSidebar(settings) {
  if (!settings || typeof settings !== "object") return;

  const emailEl = document.getElementById("contactSidebarEmail");
  const mail = String(settings.supportEmail || settings.email || "").trim();
  if (emailEl && mail) {
    emailEl.innerHTML = mail.includes("@") && !mail.startsWith("[TODO")
      ? `<a href="mailto:${escapeHtml(mail)}">${escapeHtml(mail)}</a>`
      : escapeHtml(mail);
  }

  const hoursEl = document.getElementById("contactSupportHours");
  if (hoursEl && settings.supportHours) {
    hoursEl.textContent = settings.supportHours;
  }

  const promiseEl = document.getElementById("contactSuccessPromise");
  if (promiseEl && settings.supportPromise) {
    promiseEl.textContent = settings.supportPromise;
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
    ["contactName", "contactNameError", (v) => !v && "Please enter your name."],
    ["contactEmail", "contactEmailError", (v) => (!v || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) && "Please enter a valid email address."],
    ["contactCategory", "contactCategoryError", (v) => !v && "Please choose a category."],
    [
      "contactMessage",
      "contactMessageError",
      (v) => (!v && "Please enter your message.") || (v.length > MAX_MESSAGE_LEN && `Message must be ${MAX_MESSAGE_LEN} characters or fewer.`),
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
  });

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
        errorBox.textContent = (result && result.error) || "Could not send support request. Please try again.";
        errorBox.hidden = false;
        return;
      }

      refCodeEl.textContent = result.reference || "REQ-PENDING";
      successBox.hidden = false;
      form.reset();
      counterEl.textContent = `0 / ${MAX_MESSAGE_LEN}`;
    } catch (err) {
      errorBox.textContent = err.message || "Could not send support request. Please try again.";
      errorBox.hidden = false;
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = "Submit request";
    }
  });
}

async function initContactPage() {
  initScrollReveals();
  bindSupportForm();

  try {
    const settings = await getSettings();
    applyContactSidebar(settings);
    initTurnstileIfConfigured(settings.turnstileSiteKey);
  } catch {
    // Keep safe defaults
  }
}

initContactPage();
