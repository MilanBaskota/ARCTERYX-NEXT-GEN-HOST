import { adminFetch } from "./adminFetch.js";

const form = document.getElementById("loginForm");
const emailEl = document.getElementById("loginEmail");
const passwordEl = document.getElementById("loginPassword");
const toggleBtn = document.getElementById("togglePasswordBtn");
const submitBtn = document.getElementById("loginSubmitBtn");
const errorBox = document.getElementById("loginError");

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

    if (res.step === "enrol") {
      window.location.assign("/admin/2fa-setup.html");
      return;
    }
    if (res.step === "2fa") {
      window.location.assign("/admin/2fa.html");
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
