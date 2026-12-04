/**
 * Verify Email Page Script (account/verify-email.html)
 * Reads ?token from the URL, calls verifyEmail(), and handles TOKEN_INVALID with resend option.
 */

import { resendVerification, verifyEmail } from "../api.js";
import { escapeHtml } from "../ui/escape.js";
import { initScrollReveals } from "../ui/scroll-reveal.js";

async function initVerifyPage() {
  initScrollReveals();
  const token = new URLSearchParams(window.location.search).get("token") || "";
  const checkingEl = document.getElementById("verifyChecking");
  const successBox = document.getElementById("verifySuccessBox");
  const errorBox = document.getElementById("verifyErrorBox");
  const resendForm = document.getElementById("verifyResendForm");
  const resendBtn = document.getElementById("verifyResendBtn");
  const resendStatus = document.getElementById("verifyResendStatus");

  try {
    await verifyEmail(token);
    checkingEl.hidden = true;
    successBox.hidden = false;
  } catch (err) {
    checkingEl.hidden = true;
    errorBox.textContent = err.message || "This verification link is invalid or has expired.";
    errorBox.hidden = false;
    resendForm.hidden = false;
  }

  resendForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = document.getElementById("resendEmail").value.trim();
    if (!email) return;
    resendBtn.disabled = true;
    try {
      const res = await resendVerification(email);
      resendStatus.textContent = res.message || "Verification link sent.";
      if (res.demoVerificationUrl) {
        resendStatus.innerHTML += ` <a class="inline-link" href="${escapeHtml(res.demoVerificationUrl)}">Demo only: Verify link</a>`;
      }
      resendStatus.hidden = false;
    } catch (err) {
      resendStatus.textContent = err.message || "Could not resend link.";
      resendStatus.hidden = false;
    } finally {
      resendBtn.disabled = false;
    }
  });
}

initVerifyPage();
