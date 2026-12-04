/**
 * Shared Auth Forms Script (register, login, forgot, reset)
 * Handles validation, safe ?next= redirect, honeypot + optional Turnstile, and api.js calls.
 */

import { forgotPassword, getDemoStatus, getSettings, login, register, resendVerification, resetPassword } from "../api.js";
import { escapeHtml } from "../ui/escape.js";
import { bindPasswordField, MIN_PASSWORD_LEN } from "../ui/passwordField.js";
import { initScrollReveals } from "../ui/scroll-reveal.js";

function safeNextUrl(rawNext) {
  const val = String(rawNext || "").trim();
  return /^\/(?!\/)/.test(val) ? val : "/account/dashboard.html";
}

function setFieldError(inputId, errorId, msg) {
  const input = document.getElementById(inputId);
  const errEl = document.getElementById(errorId);
  if (input) msg ? input.setAttribute("aria-invalid", "true") : input.removeAttribute("aria-invalid");
  if (errEl) errEl.textContent = msg || "";
}

async function initTurnstileIfConfigured() {
  const box = document.getElementById("turnstileContainer");
  if (!box) return;
  try {
    const settings = await getSettings();
    const siteKey = String(settings?.turnstileSiteKey || "").trim();
    if (!siteKey) return;
    box.hidden = false;
    const s = document.createElement("script");
    s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js";
    s.async = true;
    s.defer = true;
    s.onload = () => window.turnstile?.render?.(box, { sitekey: siteKey });
    document.head.appendChild(s);
  } catch { /* Skip Turnstile */ }
}

function initRegisterForm() {
  const form = document.getElementById("registerForm");
  if (!form) return;
  bindPasswordField("regPassword", "regPwToggle", "regPwStrength");
  initTurnstileIfConfigured();

  const btn = document.getElementById("regSubmitBtn");
  const errBox = document.getElementById("authErrorBox");
  const successBox = document.getElementById("registerSuccessBox");
  const demoVerifyBox = document.getElementById("demoVerifyBox");

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    errBox.hidden = true;
    if (document.getElementById("regWebsite")?.value.trim()) {
      form.hidden = true;
      successBox.hidden = false;
      return;
    }

    const name = document.getElementById("regName").value.trim();
    const email = document.getElementById("regEmail").value.trim();
    const password = document.getElementById("regPassword").value;
    const agree = document.getElementById("regAgree").checked;
    const checks = [
      ["regName", "regNameError", !name ? "Please enter your name." : ""],
      ["regEmail", "regEmailError", !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? "Please enter a valid email." : ""],
      ["regPassword", "regPasswordError", password.length < MIN_PASSWORD_LEN ? `Password must be at least ${MIN_PASSWORD_LEN} characters.` : ""],
      ["regAgree", "regAgreeError", !agree ? "You must agree to the Terms and Privacy Policy." : ""],
    ];
    let firstBad = null;
    checks.forEach(([id, errId, msg]) => {
      setFieldError(id, errId, msg);
      if (msg && !firstBad) firstBad = id;
    });
    if (firstBad) return document.getElementById(firstBad)?.focus();

    btn.disabled = true;
    btn.textContent = "Creating account...";
    try {
      const [res, isDemo] = await Promise.all([register({ name, email, password }), getDemoStatus()]);
      form.hidden = true;
      successBox.hidden = false;
      if (isDemo && res.demoVerificationUrl && demoVerifyBox) {
        demoVerifyBox.hidden = false;
        demoVerifyBox.innerHTML = `<strong>Demo only:</strong> <a class="inline-link" href="${escapeHtml(res.demoVerificationUrl)}">Verify this account now</a>`;
      }
    } catch (err) {
      errBox.textContent = err.message || "Could not create account.";
      errBox.hidden = false;
    } finally {
      btn.disabled = false;
      btn.textContent = "Create account";
    }
  });
}

function initLoginForm() {
  const form = document.getElementById("loginForm");
  if (!form) return;
  bindPasswordField("loginPassword", "loginPwToggle");

  const params = new URLSearchParams(window.location.search);
  const noticeBox = document.getElementById("authNoticeBox");
  if (noticeBox && (params.get("reset") === "1" || params.get("verified") === "1")) {
    noticeBox.textContent = params.get("reset") === "1" ? "Password updated. You can now log in." : "Email verified. You can now log in.";
    noticeBox.hidden = false;
  }

  const btn = document.getElementById("loginSubmitBtn");
  const errBox = document.getElementById("authErrorBox");
  const resendWrap = document.getElementById("loginResendWrap");
  const resendBtn = document.getElementById("loginResendBtn");
  const resendStatus = document.getElementById("loginResendStatus");

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    errBox.hidden = true;
    if (resendWrap) resendWrap.hidden = true;
    const email = document.getElementById("loginEmail").value.trim();
    const password = document.getElementById("loginPassword").value;
    setFieldError("loginEmail", "loginEmailError", !email ? "Please enter your email." : "");
    setFieldError("loginPassword", "loginPasswordError", !password ? "Please enter your password." : "");
    if (!email || !password) return;

    btn.disabled = true;
    btn.textContent = "Logging in...";
    try {
      await login({ email, password });
      window.location.href = safeNextUrl(params.get("next"));
    } catch (err) {
      errBox.textContent = err.message || "Login failed.";
      errBox.hidden = false;
      if (err.code === "EMAIL_NOT_VERIFIED" && resendWrap) resendWrap.hidden = false;
    } finally {
      btn.disabled = false;
      btn.textContent = "Log in";
    }
  });

  resendBtn?.addEventListener("click", async () => {
    resendBtn.disabled = true;
    try {
      const res = await resendVerification(document.getElementById("loginEmail").value.trim());
      resendStatus.textContent = res.message || "Verification link sent.";
      if (res.demoVerificationUrl) resendStatus.innerHTML += ` <a class="inline-link" href="${escapeHtml(res.demoVerificationUrl)}">Demo only: Verify link</a>`;
      resendStatus.hidden = false;
    } catch (err) {
      resendStatus.textContent = err.message || "Could not resend link.";
      resendStatus.hidden = false;
    } finally { resendBtn.disabled = false; }
  });
}

function initForgotAndResetForms() {
  const forgotForm = document.getElementById("forgotForm");
  if (forgotForm) {
    const btn = document.getElementById("forgotSubmitBtn");
    const successBox = document.getElementById("forgotSuccessBox");
    const errBox = document.getElementById("authErrorBox");
    forgotForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      errBox.hidden = true;
      const email = document.getElementById("forgotEmail").value.trim();
      const bad = !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
      setFieldError("forgotEmail", "forgotEmailError", bad ? "Please enter a valid email address." : "");
      if (bad) return;
      btn.disabled = true;
    try {
      const res = await forgotPassword(email);
      successBox.textContent = res.message;
      successBox.hidden = false;
      forgotForm.reset();
    } catch (err) { errBox.textContent = err.message || "Request failed."; errBox.hidden = false; }
    finally { btn.disabled = false; }
  });
}

  const resetForm = document.getElementById("resetForm");
  if (resetForm) {
    bindPasswordField("resetPassword", "resetPwToggle", "resetPwStrength");
    const token = new URLSearchParams(window.location.search).get("token") || "";
    const btn = document.getElementById("resetSubmitBtn");
    const errBox = document.getElementById("authErrorBox");
    resetForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      errBox.hidden = true;
      const password = document.getElementById("resetPassword").value;
      const bad = password.length < MIN_PASSWORD_LEN;
      setFieldError("resetPassword", "resetPasswordError", bad ? `Password must be at least ${MIN_PASSWORD_LEN} characters.` : "");
      if (bad) return;
      btn.disabled = true;
      try {
        await resetPassword({ token, password });
        window.location.href = "/account/login.html?reset=1";
      } catch (err) {
        errBox.textContent = err.message || "Could not reset password.";
        errBox.hidden = false;
      } finally { btn.disabled = false; }
    });
  }
}

initScrollReveals();
initRegisterForm();
initLoginForm();
initForgotAndResetForms();
