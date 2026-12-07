import { getSettings, login, register, resetWithCode } from "../api.js";
import { bindPasswordField, MIN_PASSWORD_LEN } from "../ui/passwordField.js";
import { initScrollReveals } from "../ui/scroll-reveal.js";

const titleEl = document.getElementById("authCardTitle");
const subtitleEl = document.getElementById("authCardSubtitle");
const successBox = document.getElementById("authSuccessBox");
const errorBox = document.getElementById("authErrorBox");

const signInForm = document.getElementById("signInForm");
const registerForm = document.getElementById("registerForm");
const resetCodeForm = document.getElementById("resetCodeForm");

const showRegisterBtn = document.getElementById("showRegisterBtn");
const showSignInBtn = document.getElementById("showSignInBtn");
const showResetFormBtn = document.getElementById("showResetFormBtn");

const loginTurnstileContainer = document.getElementById("loginTurnstileContainer");
const regTurnstileContainer = document.getElementById("regTurnstileContainer");

let turnstileSiteKey = "";
let turnstileScriptLoaded = false;
let loginWidgetRendered = false;
let regWidgetRendered = false;

function clearNotices() {
  if (successBox) {
    successBox.hidden = true;
    successBox.textContent = "";
  }
  if (errorBox) {
    errorBox.hidden = true;
    errorBox.textContent = "";
  }
}

function ensureTurnstileScript(onReady) {
  if (!turnstileSiteKey) return;
  if (window.turnstile && typeof window.turnstile.render === "function") {
    onReady();
    return;
  }
  if (turnstileScriptLoaded) {
    const iv = window.setInterval(() => {
      if (window.turnstile && typeof window.turnstile.render === "function") {
        window.clearInterval(iv);
        onReady();
      }
    }, 100);
    return;
  }
  turnstileScriptLoaded = true;
  const script = document.createElement("script");
  script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js";
  script.async = true;
  script.defer = true;
  script.onload = onReady;
  document.head.appendChild(script);
}

function renderTurnstileInto(container, alreadyRenderedFlagSetter, alreadyRendered) {
  if (!container || !turnstileSiteKey) return;
  container.hidden = false;
  ensureTurnstileScript(() => {
    if (!alreadyRendered && window.turnstile && typeof window.turnstile.render === "function") {
      window.turnstile.render(container, { sitekey: turnstileSiteKey });
      alreadyRenderedFlagSetter(true);
    }
  });
}

function getTurnstileToken(container) {
  const input = container ? container.querySelector('input[name="cf-turnstile-response"]') : null;
  return input ? input.value.trim() : "";
}

function setMode(mode) {
  clearNotices();
  signInForm.hidden = mode !== "signin";
  registerForm.hidden = mode !== "register";
  resetCodeForm.hidden = mode !== "reset";

  showRegisterBtn.hidden = mode === "register";
  showSignInBtn.hidden = mode === "signin";

  if (mode === "signin") {
    titleEl.textContent = "Sign in";
    subtitleEl.textContent = "Sign in to your customer account or staff workspace.";
  } else if (mode === "register") {
    titleEl.textContent = "Create account";
    subtitleEl.textContent = "Create a customer account to track your requests.";
    renderTurnstileInto(regTurnstileContainer, (v) => { regWidgetRendered = v; }, regWidgetRendered);
  } else {
    titleEl.textContent = "Reset password";
    subtitleEl.textContent = "Enter the one-time reset code provided by support.";
  }
}

async function init() {
  initScrollReveals();
  bindPasswordField("loginPassword", "loginPwToggle");
  bindPasswordField("regPassword", "regPwToggle", "regPwStrength");
  bindPasswordField("resetNewPassword", "resetPwToggle", "resetPwStrength");

  try {
    const settings = await getSettings();
    turnstileSiteKey = typeof settings?.turnstileSiteKey === "string" ? settings.turnstileSiteKey.trim() : "";
  } catch {
    turnstileSiteKey = "";
  }

  showRegisterBtn?.addEventListener("click", () => setMode("register"));
  showSignInBtn?.addEventListener("click", () => setMode("signin"));
  showResetFormBtn?.addEventListener("click", () => setMode("reset"));

  signInForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    clearNotices();

    const email = document.getElementById("loginEmail").value.trim();
    const password = document.getElementById("loginPassword").value;
    const rememberMe = Boolean(document.getElementById("rememberMeCheck")?.checked);
    document.getElementById("loginEmailError").textContent = !email ? "Please enter your email." : "";
    document.getElementById("loginPasswordError").textContent = !password ? "Please enter your password." : "";
    if (!email || !password) return;

    const btn = document.getElementById("loginSubmitBtn");
    btn.disabled = true;
    btn.textContent = "Signing in...";

    try {
      const cfTurnstileToken = getTurnstileToken(loginTurnstileContainer);
      const res = await login({
        email,
        password,
        rememberMe,
        ...(cfTurnstileToken ? { cfTurnstileToken } : {}),
      });
      if (res.mustChangePassword) {
        window.location.assign("/admin/account.html?mustChangePassword=1");
        return;
      }
      window.location.assign(res.redirect || "/account/dashboard.html");
    } catch (err) {
      if (err.details?.requireTurnstile) {
        renderTurnstileInto(loginTurnstileContainer, (v) => { loginWidgetRendered = v; }, loginWidgetRendered);
      }
      errorBox.textContent = err.message || "Incorrect email or password.";
      errorBox.hidden = false;
    } finally {
      btn.disabled = false;
      btn.textContent = "Sign in";
    }
  });

  registerForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    clearNotices();

    const name = document.getElementById("regName").value.trim();
    const email = document.getElementById("regEmail").value.trim();
    const password = document.getElementById("regPassword").value;

    const badName = name.length < 2 || name.length > 80;
    const badEmail = !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
    const badPass = password.length < MIN_PASSWORD_LEN;

    document.getElementById("regNameError").textContent = badName ? "Display name must be 2-80 characters." : "";
    document.getElementById("regEmailError").textContent = badEmail ? "Please enter a valid email address." : "";
    document.getElementById("regPasswordError").textContent = badPass ? `Password must be at least ${MIN_PASSWORD_LEN} characters.` : "";
    if (badName || badEmail || badPass) return;

    const btn = document.getElementById("regSubmitBtn");
    btn.disabled = true;
    btn.textContent = "Creating account...";

    try {
      const cfTurnstileToken = getTurnstileToken(regTurnstileContainer);
      const res = await register({
        name,
        email,
        password,
        ...(cfTurnstileToken ? { cfTurnstileToken } : {}),
      });
      registerForm.reset();
      setMode("signin");
      successBox.textContent = res.message || "Account created. You can now sign in.";
      successBox.hidden = false;
    } catch (err) {
      errorBox.textContent = err.message || "Could not create account.";
      errorBox.hidden = false;
    } finally {
      btn.disabled = false;
      btn.textContent = "Create account";
    }
  });

  resetCodeForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    clearNotices();

    const email = document.getElementById("resetEmail").value.trim();
    const code = document.getElementById("resetCode").value.trim();
    const newPassword = document.getElementById("resetNewPassword").value;
    if (!email || !code || newPassword.length < MIN_PASSWORD_LEN) {
      errorBox.textContent = `Enter your email, reset code, and a new password (${MIN_PASSWORD_LEN}+ characters).`;
      errorBox.hidden = false;
      return;
    }

    const btn = document.getElementById("resetSubmitBtn");
    btn.disabled = true;
    btn.textContent = "Resetting...";

    try {
      const res = await resetWithCode({ email, code, newPassword });
      resetCodeForm.reset();
      setMode("signin");
      successBox.textContent = res.message || "Password reset. You can now sign in.";
      successBox.hidden = false;
    } catch (err) {
      errorBox.textContent = err.message || "Invalid or expired reset code.";
      errorBox.hidden = false;
    } finally {
      btn.disabled = false;
      btn.textContent = "Reset password";
    }
  });
}

init();
