import { adminFetch } from "./adminFetch.js";

const form = document.getElementById("twoFaForm");
const expiredBox = document.getElementById("twoFaExpiredBox");
const subtitle = document.getElementById("twoFaSubtitle");
const codeLabel = document.getElementById("twoFaCodeLabel");
const codeInput = document.getElementById("twoFaCode");
const submitBtn = document.getElementById("twoFaSubmitBtn");
const toggleBtn = document.getElementById("toggleRecoveryBtn");
const errorBox = document.getElementById("twoFaError");

let recoveryMode = false;

toggleBtn?.addEventListener("click", () => {
  recoveryMode = !recoveryMode;
  errorBox.hidden = true;
  codeInput.value = "";
  if (recoveryMode) {
    subtitle.textContent = "Enter one of your single-use 8-character recovery codes.";
    codeLabel.textContent = "Recovery code";
    codeInput.setAttribute("inputmode", "text");
    codeInput.setAttribute("autocomplete", "off");
    toggleBtn.textContent = "Use a 6-digit authenticator code instead";
  } else {
    subtitle.textContent = "Enter the 6-digit code from your authenticator app.";
    codeLabel.textContent = "6-digit code";
    codeInput.setAttribute("inputmode", "numeric");
    codeInput.setAttribute("autocomplete", "one-time-code");
    toggleBtn.textContent = "Use a recovery code instead";
  }
  codeInput.focus();
});

form?.addEventListener("submit", async (e) => {
  e.preventDefault();
  errorBox.hidden = true;
  errorBox.textContent = "";

  const code = codeInput.value.trim();
  if (!code) {
    errorBox.textContent = recoveryMode ? "Please enter a recovery code." : "Please enter your 6-digit code.";
    errorBox.hidden = false;
    return;
  }

  submitBtn.disabled = true;
  submitBtn.textContent = "Verifying...";

  try {
    await adminFetch(
      "/api/admin/auth/2fa/verify",
      {
        method: "POST",
        body: JSON.stringify({ code }),
      },
      { redirectOn401: false }
    );
    window.location.replace("/admin/index.html");
  } catch (err) {
    const msg = err.message || "Invalid verification code.";
    errorBox.textContent = msg;
    errorBox.hidden = false;

    if (err.code === "UNAUTHORIZED" || /log in again/i.test(msg)) {
      form.hidden = true;
      expiredBox.hidden = false;
    }
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = "Verify";
  }
});
