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
const clientPanelPrompt = document.getElementById("clientPanelPrompt");
const clientPanelLink = document.getElementById("clientPanelLink");

async function loadClientPanelLink() {
  if (!clientPanelPrompt || !clientPanelLink) return;
  try {
    const res = await fetch("/api/public/settings", { headers: { Accept: "application/json" } });
    if (!res.ok) return;
    const settings = await res.json();
    const panelUrl = String(settings?.panelUrl || "").trim();
    if (settings?.showPanelLogin === true && !isPlaceholderUrl(panelUrl) && /^https:\/\//i.test(panelUrl)) {
      clientPanelLink.setAttribute("href", panelUrl);
      clientPanelLink.setAttribute("target", "_blank");
      clientPanelLink.setAttribute("rel", "noopener noreferrer");
      clientPanelPrompt.hidden = false;
    }
  } catch {
    // Ignore if settings unavailable
  }
}

loadClientPanelLink();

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
    const res = await adminFetch(
      "/api/admin/auth/login",
      {
        method: "POST",
        body: JSON.stringify({ email, password }),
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
    if (err.code === "ACCOUNT_LOCKED") {
      errorBox.textContent = "Account is temporarily locked after too many failed attempts. Please try again in 15 minutes.";
    } else if (err.code === "RATE_LIMITED") {
      errorBox.textContent = "Too many sign-in attempts from this network. Please try again later.";
    } else {
      errorBox.textContent = "Invalid email or password.";
    }
    errorBox.hidden = false;
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = "Sign in";
  }
});
