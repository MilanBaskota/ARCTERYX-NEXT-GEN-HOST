/**
 * Early-Access Server Request Page Script (request.html)
 * Loads plans, software, and settings via api.js, syncs with currency toggle,
 * validates inputs client-side, submits via createRequest(), and renders the reference view.
 */

import { createRequest, getAddons, getPlans, getSettings, getSoftware } from "../api.js";
import { formatPrice, getCurrency, setCurrency } from "../currency.js";
import { escapeHtml } from "../ui/escape.js";
import { consumePendingPlanSelection } from "../ui/orderLink.js";
import { isPlaceholder } from "../ui/placeholder.js";
import { initScrollReveals } from "../ui/scroll-reveal.js";

const MAX_NOTES_LEN = 1000;
const RENDERED_AT = Date.now();

const CONTACT_HINTS = {
  Discord: "Your Discord username (for example, @yourname).",
  Email: "An email address we can reply to.",
  WhatsApp: "Your phone number with country code (for example, +977... or +91...).",
};

let plansList = [];
let addonsList = [];
let softwareList = [];
let cachedSettings = null;

function setFieldError(inputId, errorId, message) {
  const input = document.getElementById(inputId);
  const errorEl = document.getElementById(errorId);
  if (input) {
    if (message) input.setAttribute("aria-invalid", "true");
    else input.removeAttribute("aria-invalid");
  }
  if (errorEl) errorEl.textContent = message || "";
}

function clearAllFieldErrors() {
  const pairs = [
    ["reqName", "reqNameError"],
    ["reqContactMethod", "reqContactMethodError"],
    ["reqContact", "reqContactError"],
    ["reqCountry", "reqCountryError"],
    ["reqCountryOther", "reqCountryOtherError"],
    ["reqPlan", "reqPlanError"],
    ["reqCurrency", "reqCurrencyError"],
    ["reqSoftware", "reqSoftwareError"],
    ["reqVersion", "reqVersionError"],
    ["reqServerName", "reqServerNameError"],
    ["reqNotes", "reqNotesError"],
    ["reqAgreeTerms", "reqAgreeTermsError"],
  ];
  pairs.forEach(([inputId, errorId]) => setFieldError(inputId, errorId, ""));
}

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

function populatePlans(plans, preselectedId) {
  const select = document.getElementById("reqPlan");
  if (!select) return;
  select.textContent = "";

  const enabled = plans.filter((p) => p && p.enabled !== false);
  enabled.forEach((plan) => {
    const opt = document.createElement("option");
    opt.value = plan.id;
    opt.textContent = `${plan.name} (${plan.ramGb} GB RAM)`;
    select.appendChild(opt);
  });

  if (preselectedId && enabled.some((p) => p.id === preselectedId)) {
    select.value = preselectedId;
  }
}

function populateSoftware(software) {
  const select = document.getElementById("reqSoftware");
  if (!select) return;
  select.textContent = "";

  const javaGroup = document.createElement("optgroup");
  javaGroup.label = "Java Edition";

  const bedrockGroup = document.createElement("optgroup");
  bedrockGroup.label = "Bedrock Edition";

  software.forEach((item) => {
    if (!item) return;
    const opt = document.createElement("option");
    opt.value = item.id;
    opt.textContent = item.name;
    if (item.edition === "bedrock") {
      bedrockGroup.appendChild(opt);
    } else {
      javaGroup.appendChild(opt);
    }
  });

  if (javaGroup.children.length > 0) select.appendChild(javaGroup);
  if (bedrockGroup.children.length > 0) select.appendChild(bedrockGroup);
}

function updateRequestProgress(forceComplete = false) {
  const wrap = document.getElementById("reqProgress");
  if (!wrap) return;

  const name = (document.getElementById("reqName")?.value || "").trim();
  const method = document.getElementById("reqContactMethod")?.value || "Discord";
  const contact = (document.getElementById("reqContact")?.value || "").trim();
  const country = document.getElementById("reqCountry")?.value || "Nepal";
  const countryOther = (document.getElementById("reqCountryOther")?.value || "").trim();
  const contactValid = contact.length >= 3 && (method !== "Email" || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact));
  const countryValid = country !== "Other" || countryOther.length >= 2;
  const step1 = forceComplete || (name.length >= 2 && contactValid && countryValid);

  const plan = Boolean(document.getElementById("reqPlan")?.value);
  const currency = Boolean(document.getElementById("reqCurrency")?.value);
  const step2 = forceComplete || (plan && currency);

  const software = Boolean(document.getElementById("reqSoftware")?.value);
  const serverName = (document.getElementById("reqServerName")?.value || "").trim();
  const step3 = forceComplete || (software && /^[a-zA-Z0-9-]{3,32}$/.test(serverName));

  const step4 = forceComplete || Boolean(document.getElementById("reqAgreeTerms")?.checked);

  const states = [step1, step2, step3, step4];
  const doneCount = states.filter(Boolean).length;
  wrap.setAttribute("data-progress", String(doneCount));

  states.forEach((done, idx) => {
    const li = wrap.querySelector(`.req-step[data-step="${idx + 1}"]`);
    if (li) {
      li.classList.toggle("is-done", done);
    }
  });
}

function updateSummary() {
  const planId = document.getElementById("reqPlan")?.value || "";
  const currency = document.getElementById("reqCurrency")?.value || getCurrency();
  const softwareId = document.getElementById("reqSoftware")?.value || "";
  const version = (document.getElementById("reqVersion")?.value || "").trim() || "Latest stable";

  const plan = plansList.find((p) => p && p.id === planId) || null;
  const sw = softwareList.find((s) => s && s.id === softwareId) || null;

  const planEl = document.getElementById("summaryPlanName");
  const specsEl = document.getElementById("summaryPlanSpecs");
  const swEl = document.getElementById("summarySoftware");
  const priceEl = document.getElementById("summaryPrice");

  if (planEl) planEl.textContent = plan ? `${plan.icon ? `${plan.icon} ` : ""}${plan.name}` : "—";
  if (specsEl) {
    if (!plan) {
      specsEl.textContent = "—";
    } else {
      const cpu = plan.cpuPercent ? `${plan.cpuPercent}% CPU` : plan.vCoreLabel || `${plan.vCores} vCore`;
      specsEl.textContent = [
        `${plan.ramGb} GB RAM`,
        cpu,
        `${plan.storageGb} GB ${plan.storageType || "NVMe"}`,
        plan.location || "India (INSG)",
        `${plan.ports ?? "—"} ports`,
        `${plan.backups ?? "—"} backups`,
        `${plan.mysqlDatabases ?? "—"} MySQL DB`,
      ].join(" · ");
    }
  }
  if (swEl) swEl.textContent = sw ? `${sw.name} (${version})` : "—";
  if (priceEl) {
    const baseAmount = plan && plan.prices ? plan.prices[currency] : null;
    const selectedAddons = getSelectedAddons();
    const addonsTotal = selectedAddons.reduce((sum, a) => {
      const p = a && a.prices ? Number(a.prices[currency]) : 0;
      return sum + (Number.isFinite(p) ? p : 0);
    }, 0);
    if (typeof baseAmount === "number") {
      const totalObj = { [currency]: baseAmount + addonsTotal };
      priceEl.textContent = selectedAddons.length
        ? `${formatPrice(totalObj, currency)} / month (incl. ${selectedAddons.length} add-on${selectedAddons.length === 1 ? "" : "s"})`
        : `${formatPrice(plan.prices, currency)} / month`;
    } else {
      priceEl.textContent = "—";
    }
  }
  updateRequestProgress();
}

function getSelectedAddons() {
  const checked = Array.from(document.querySelectorAll("input[name='reqAddon']:checked")).map((cb) => cb.value);
  return addonsList.filter((a) => a && checked.includes(a.id));
}

function populateAddons() {
  const wrap = document.getElementById("reqAddonsWrap");
  const list = document.getElementById("reqAddonsList");
  if (!wrap || !list) return;
  const enabled = addonsList.filter((a) => a && a.enabled !== false);
  if (!enabled.length) {
    wrap.hidden = true;
    return;
  }
  const currency = document.getElementById("reqCurrency")?.value || getCurrency();
  const prevChecked = new Set(Array.from(list.querySelectorAll("input[name='reqAddon']:checked")).map((cb) => cb.value));
  list.innerHTML = enabled
    .map((a) => `
      <label class="plan-addon-check">
        <input type="checkbox" name="reqAddon" value="${escapeHtml(a.id)}"${prevChecked.has(a.id) ? " checked" : ""}>
        <span>${escapeHtml(a.name)} <strong>(${escapeHtml(formatPrice(a.prices, currency))}/mo)</strong></span>
      </label>
    `)
    .join("");
  list.querySelectorAll("input[name='reqAddon']").forEach((cb) => {
    cb.addEventListener("change", updateSummary);
  });
  wrap.hidden = false;
}

function updateContactHint() {
  const method = document.getElementById("reqContactMethod")?.value || "Discord";
  const hintEl = document.getElementById("reqContactHint");
  if (hintEl) {
    hintEl.textContent = CONTACT_HINTS[method] || "";
  }
}

function updateCountryOtherVisibility() {
  const country = document.getElementById("reqCountry")?.value || "Nepal";
  const wrap = document.getElementById("reqCountryOtherWrap");
  const input = document.getElementById("reqCountryOther");
  if (!wrap) return;
  const isOther = country === "Other";
  wrap.hidden = !isOther;
  if (input) input.required = isOther;
  if (!isOther) setFieldError("reqCountryOther", "reqCountryOtherError", "");
}

function validateClientForm() {
  clearAllFieldErrors();
  const errors = [];

  const name = document.getElementById("reqName").value.trim();
  if (name.length < 2 || name.length > 80) {
    errors.push(["reqName", "reqNameError", "Full name must be between 2 and 80 characters."]);
  }

  const contactMethod = document.getElementById("reqContactMethod").value;
  const contact = document.getElementById("reqContact").value.trim();
  if (contact.length < 3 || contact.length > 120) {
    errors.push(["reqContact", "reqContactError", "Contact details must be between 3 and 120 characters."]);
  } else if (contactMethod === "Email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact)) {
    errors.push(["reqContact", "reqContactError", "Please enter a valid email address."]);
  }

  const country = document.getElementById("reqCountry").value;
  if (country === "Other") {
    const countryOther = document.getElementById("reqCountryOther").value.trim();
    if (countryOther.length < 2 || countryOther.length > 60) {
      errors.push(["reqCountryOther", "reqCountryOtherError", "Please enter your country (2–60 characters)."]);
    }
  }

  if (!document.getElementById("reqPlan").value) {
    errors.push(["reqPlan", "reqPlanError", "Please select a plan."]);
  }

  const serverName = document.getElementById("reqServerName").value.trim();
  if (!/^[a-zA-Z0-9-]{3,32}$/.test(serverName)) {
    errors.push(["reqServerName", "reqServerNameError", "Use 3–32 letters, numbers, or hyphens."]);
  }

  const notes = document.getElementById("reqNotes").value.trim();
  if (notes.length > MAX_NOTES_LEN) {
    errors.push(["reqNotes", "reqNotesError", `Notes must be ${MAX_NOTES_LEN} characters or fewer.`]);
  }

  if (!document.getElementById("reqAgreeTerms").checked) {
    errors.push(["reqAgreeTerms", "reqAgreeTermsError", "Please agree to the Terms and Privacy Policy."]);
  }

  errors.forEach(([inputId, errorId, msg]) => setFieldError(inputId, errorId, msg));
  if (errors.length > 0) {
    document.getElementById(errors[0][0])?.focus();
    return false;
  }
  return true;
}

function applyServerFieldErrors(fields) {
  if (!fields || typeof fields !== "object") return;
  const map = {
    name: ["reqName", "reqNameError"],
    contactMethod: ["reqContactMethod", "reqContactMethodError"],
    contact: ["reqContact", "reqContactError"],
    country: ["reqCountry", "reqCountryError"],
    countryOther: ["reqCountryOther", "reqCountryOtherError"],
    planId: ["reqPlan", "reqPlanError"],
    currency: ["reqCurrency", "reqCurrencyError"],
    softwareId: ["reqSoftware", "reqSoftwareError"],
    version: ["reqVersion", "reqVersionError"],
    serverName: ["reqServerName", "reqServerNameError"],
    notes: ["reqNotes", "reqNotesError"],
    agreeTerms: ["reqAgreeTerms", "reqAgreeTermsError"],
  };
  let firstInput = null;
  Object.entries(fields).forEach(([key, message]) => {
    const target = map[key];
    if (target) {
      setFieldError(target[0], target[1], String(message));
      if (!firstInput) firstInput = target[0];
    }
  });
  if (firstInput) document.getElementById(firstInput)?.focus();
}

function showSuccessView(reference, contactMethod) {
  const form = document.getElementById("serverRequestForm");
  const errorBox = document.getElementById("requestErrorBox");
  const successBox = document.getElementById("requestSuccessBox");
  const refEl = document.getElementById("reqSuccessRef");
  const contactEl = document.getElementById("reqSuccessContact");

  if (errorBox) errorBox.hidden = true;
  if (form) form.hidden = true;
  updateRequestProgress(true);
  if (refEl) refEl.textContent = reference;
  if (contactEl) {
    const discordUrl = String(cachedSettings?.discordUrl || "").trim();
    const supportEmail = String(cachedSettings?.supportEmail || cachedSettings?.email || "").trim();
    const hasDiscord = !isPlaceholder(discordUrl) && /^https?:\/\//i.test(discordUrl);
    const hasEmail = !isPlaceholder(supportEmail) && supportEmail.includes("@");
    const discordLink = hasDiscord
      ? `<a href="${escapeHtml(discordUrl)}" target="_blank" rel="noopener noreferrer">Discord server</a>`
      : "";
    const emailLink = hasEmail
      ? `<a href="mailto:${escapeHtml(supportEmail)}">${escapeHtml(supportEmail)}</a>`
      : "";

    if (contactMethod === "Discord" && hasDiscord) {
      contactEl.innerHTML = `We will contact you on Discord, within 8 hours (${discordLink}).`;
    } else if (contactMethod === "Email" && hasEmail) {
      contactEl.innerHTML = `We will contact you by Email within 8 hours from ${emailLink}.`;
    } else if (hasDiscord && hasEmail) {
      contactEl.innerHTML = `We will contact you within 8 hours using the contact details you gave. You can also contact us on our ${discordLink} or email ${emailLink}.`;
    } else if (hasDiscord) {
      contactEl.innerHTML = `We will contact you within 8 hours using the contact details you gave, or you can contact us on our ${discordLink}.`;
    } else {
      contactEl.textContent = "We will contact you within 8 hours using the contact details you gave.";
    }
  }
  if (successBox) {
    successBox.hidden = false;
    successBox.scrollIntoView({ behavior: "smooth", block: "start" });
  }
}

function bindEvents() {
  const form = document.getElementById("serverRequestForm");
  const contactMethodEl = document.getElementById("reqContactMethod");
  const countryEl = document.getElementById("reqCountry");
  const planEl = document.getElementById("reqPlan");
  const currencyEl = document.getElementById("reqCurrency");
  const softwareEl = document.getElementById("reqSoftware");
  const versionEl = document.getElementById("reqVersion");
  const notesEl = document.getElementById("reqNotes");
  const counterEl = document.getElementById("reqNotesCounter");
  const submitBtn = document.getElementById("reqSubmitBtn");
  const errorBox = document.getElementById("requestErrorBox");
  const copyBtn = document.getElementById("reqCopyRefBtn");

  contactMethodEl?.addEventListener("change", updateContactHint);
  countryEl?.addEventListener("change", updateCountryOtherVisibility);
  planEl?.addEventListener("change", updateSummary);
  softwareEl?.addEventListener("change", updateSummary);
  versionEl?.addEventListener("input", updateSummary);

  currencyEl?.addEventListener("change", () => {
    setCurrency(currencyEl.value);
    updateSummary();
  });

  window.addEventListener("currencychange", (e) => {
    const nextCurrency = e.detail?.currency || getCurrency();
    if (currencyEl && currencyEl.value !== nextCurrency) {
      currencyEl.value = nextCurrency;
    }
    updateSummary();
  });

  notesEl?.addEventListener("input", () => {
    if (counterEl) {
      counterEl.textContent = `${notesEl.value.length} / ${MAX_NOTES_LEN}`;
    }
  });

  ["reqName", "reqContact", "reqCountryOther", "reqServerName"].forEach((id) => {
    document.getElementById(id)?.addEventListener("input", () => updateRequestProgress());
  });
  ["reqContactMethod", "reqCountry", "reqPlan", "reqCurrency", "reqSoftware", "reqAgreeTerms"].forEach((id) => {
    document.getElementById(id)?.addEventListener("change", () => updateRequestProgress());
  });

  copyBtn?.addEventListener("click", async () => {
    const refText = document.getElementById("reqSuccessRef")?.textContent || "";
    if (!refText) return;
    try {
      await navigator.clipboard.writeText(refText);
      copyBtn.textContent = "Copied!";
      setTimeout(() => {
        copyBtn.textContent = "Copy";
      }, 2000);
    } catch {
      copyBtn.textContent = "Copy failed";
    }
  });

  form?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (errorBox) {
      errorBox.hidden = true;
      errorBox.textContent = "";
    }

    if (!validateClientForm()) return;

    const selectedAddons = getSelectedAddons();
    const rawNotes = notesEl.value.trim();
    const combinedNotes = selectedAddons.length
      ? `${rawNotes ? `${rawNotes}\n` : ""}Selected add-ons: ${selectedAddons.map((a) => a.name || a.id).join(", ")}`
      : rawNotes;

    const turnstileInput = form.querySelector('input[name="cf-turnstile-response"]');
    const payload = {
      website: document.getElementById("reqWebsite")?.value || "",
      renderedAt: RENDERED_AT,
      name: document.getElementById("reqName").value.trim(),
      contactMethod: contactMethodEl.value,
      contact: document.getElementById("reqContact").value.trim(),
      country: countryEl.value,
      countryOther: document.getElementById("reqCountryOther")?.value.trim() || "",
      planId: planEl.value,
      currency: currencyEl.value,
      softwareId: softwareEl.value,
      version: versionEl.value.trim() || "Latest stable",
      serverName: document.getElementById("reqServerName").value.trim(),
      notes: combinedNotes,
      agreeTerms: document.getElementById("reqAgreeTerms").checked,
      cfTurnstileToken: turnstileInput ? turnstileInput.value : "",
    };

    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = "Sending request...";
    }

    try {
      const res = await createRequest(payload);
      showSuccessView(res.reference, payload.contactMethod);
    } catch (err) {
      if (err.details && err.details.fields) {
        applyServerFieldErrors(err.details.fields);
      }
      if (errorBox) {
        errorBox.textContent = err.message || "Could not submit your request. Please try again.";
        errorBox.hidden = false;
      }
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = "Submit server request";
      }
    }
  });
}

async function init() {
  initScrollReveals();

  const pending = consumePendingPlanSelection();
  const queryPlan = pending?.planId || "";
  const queryCurrency = (pending?.currency || "").toUpperCase();

  if (window.location.search) {
    window.history.replaceState({}, document.title, window.location.pathname);
  }

  if (queryCurrency === "NPR" || queryCurrency === "INR") {
    setCurrency(queryCurrency);
  }
  const currencyEl = document.getElementById("reqCurrency");
  if (currencyEl) {
    currencyEl.value = getCurrency();
  }
  const syncReqCurrencyBtns = () => {
    const active = getCurrency();
    document.querySelectorAll(".summary-card [data-currency-btn]").forEach((btn) => {
      const isAct = btn.getAttribute("data-currency-btn") === active;
      btn.classList.toggle("is-active", isAct);
      btn.setAttribute("aria-pressed", String(isAct));
    });
  };
  document.querySelectorAll(".summary-card [data-currency-btn]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const next = setCurrency(btn.getAttribute("data-currency-btn"));
      if (currencyEl) currencyEl.value = next;
      syncReqCurrencyBtns();
      populateAddons();
      updateSummary();
    });
  });
  syncReqCurrencyBtns();

  try {
    const [plans, addons, software, settings] = await Promise.all([
      getPlans(),
      getAddons().catch(() => []),
      getSoftware(),
      getSettings(),
    ]);
    plansList = plans;
    addonsList = Array.isArray(addons) ? addons : [];
    softwareList = software;
    cachedSettings = settings || null;
    populatePlans(plansList, queryPlan);
    populateAddons();
    populateSoftware(softwareList);
    initTurnstileIfConfigured(settings?.turnstileSiteKey);
  } catch {
    const errorBox = document.getElementById("requestErrorBox");
    if (errorBox) {
      errorBox.textContent = "Could not load plans and software right now. Please refresh the page.";
      errorBox.hidden = false;
    }
  }

  updateContactHint();
  updateCountryOtherVisibility();
  updateSummary();
  bindEvents();
}

init();
