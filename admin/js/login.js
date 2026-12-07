import { adminFetch } from "./adminFetch.js";

function isPlaceholderUrl(value) {
  if (typeof value !== "string") return true;
  const trimmed = value.trim();
  return trimmed.length === 0 || trimmed.startsWith("[TODO");
}

const form = document.getElementById("loginForm");
const emailEl = document.getElementById("loginEmail");
const passwordEl = document.getElementById("loginPassword");
const toggleBtn = document.getElementById("togglePasswordBtn");
const submitBtn = document.getElementById("loginSubmitBtn");
const errorBox = document.getElementById("loginError");
const turnstileContainer = document.getElementById("adminTurnstileContainer");
let cachedTurnstileSiteKey = "";
let turnstileLoaded = false;

function showAdminTurnstile() {
  if (!turnstileContainer || !cachedTurnstileSiteKey) return;
  turnstileContainer.hidden = false;
  if (turnstileLoaded) {
    if (window.turnstile && typeof window.turnstile.reset === "function") {
      window.turnstile.reset();
    }
    return;
  }
  turnstileLoaded = true;
  const script = document.createElement("script");
  script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js";
  script.async = true;
  script.defer = true;
  script.onload = () => {
    if (window.turnstile && typeof window.turnstile.render === "function") {
      window.turnstile.render(turnstileContainer, { sitekey: cachedTurnstileSiteKey });
    }
  };
  document.head.appendChild(script);
}

async function loadLoginSettings() {
  try {
    const res = await fetch("/api/public/settings", { headers: { Accept: "application/json" } });
    if (!res.ok) return;
    const settings = await res.json();
    cachedTurnstileSiteKey = typeof settings?.turnstileSiteKey === "string" ? settings.turnstileSiteKey.trim() : "";
  } catch {
    // Ignore if settings unavailable
  }
}

loadLoginSettings();

toggleBtn?.addEventListener("click", () => {
  const isHidden = passwordEl.type === "password";
  passwordEl.type = isHidden ? "text" : "password";
  toggleBtn.textContent = isHidden ? "Hide" : "Show";
  toggleBtn.setAttribute("aria-pressed", String(isHidden));
});

form?.addEventListener("submit", async (e) => {
  e.preventDefault();
  errorBox.hidden = true;
  errorBox.textContent = "";

  const email = emailEl.value.trim();
  const password = passwordEl.value;
  if (!email || !password) {
    errorBox.textContent = "Invalid email or password.";
    errorBox.hidden = false;
    return;
  }

  submitBtn.disabled = true;
  submitBtn.textContent = "Signing in...";

  try {
    const tokenInput = document.querySelector('input[name="cf-turnstile-response"]');
    const cfTurnstileToken = tokenInput ? tokenInput.value.trim() : "";
    const res = await adminFetch(
      "/api/admin/auth/login",
      {
        method: "POST",
        body: JSON.stringify({ email, password, ...(cfTurnstileToken ? { cfTurnstileToken } : {}) }),
      },
      { redirectOn401: false }
    );

    if (res.ok) {
      window.location.assign(res.redirectTo || "/admin/index.html");
      return;
    }

    errorBox.textContent = "Unexpected response from server.";
    errorBox.hidden = false;
  } catch (err) {
    if (err.details?.requireTurnstile) {
      showAdminTurnstile();
    }
    if (err.code === "ACCOUNT_LOCKED") {
      errorBox.textContent = "Account is temporarily locked after too many failed attempts. Please try again in 15 minutes.";
    } else if (err.code === "RATE_LIMITED") {
      errorBox.textContent = "Too many sign-in attempts from this network. Please try again later.";
    } else if (err.code === "TURNSTILE_REQUIRED" || err.code === "TURNSTILE_FAILED") {
      errorBox.textContent = err.message || "Please complete the security verification.";
    } else {
      errorBox.textContent = "Invalid email or password.";
    }
    errorBox.hidden = false;
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = "Sign in";
  }
});
