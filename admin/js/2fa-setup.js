import { adminFetch } from "./adminFetch.js";
import { escapeHtml } from "./escape.js";

const errorBox = document.getElementById("setupError");
const expiredBox = document.getElementById("setupExpiredBox");
const stepsWrap = document.getElementById("setupStepsWrap");
const secretTextEl = document.getElementById("setupSecretText");
const copySecretBtn = document.getElementById("copySecretBtn");
const confirmForm = document.getElementById("confirmEnrolForm");
const codeInput = document.getElementById("setupCodeInput");
const confirmBtn = document.getElementById("confirmEnrolBtn");
const recoveryWrap = document.getElementById("recoveryWrap");
const recoveryGrid = document.getElementById("recoveryGrid");
const copyRecoveryBtn = document.getElementById("copyRecoveryBtn");
const downloadRecoveryBtn = document.getElementById("downloadRecoveryBtn");
const savedCodesCheck = document.getElementById("savedCodesCheck");
const continueBtn = document.getElementById("continueDashboardBtn");

let currentSecret = "";
let currentRecoveryCodes = [];

function clearSensitiveDom() {
  currentSecret = "";
  currentRecoveryCodes = [];
  if (secretTextEl) secretTextEl.textContent = "";
  if (recoveryGrid) recoveryGrid.textContent = "";
  if (codeInput) codeInput.value = "";
}

window.addEventListener("pagehide", clearSensitiveDom);

async function startEnrolment() {
  try {
    const res = await adminFetch(
      "/api/admin/auth/2fa/enrol/start",
      { method: "POST", body: "{}" },
      { redirectOn401: false }
    );
    currentSecret = res.secret || "";
    secretTextEl.textContent = currentSecret;
    copySecretBtn.disabled = !currentSecret;
  } catch (err) {
    errorBox.textContent = err.message || "Could not start 2FA setup.";
    errorBox.hidden = false;
    if (err.code === "UNAUTHORIZED") {
      stepsWrap.hidden = true;
      expiredBox.hidden = false;
    }
  }
}

copySecretBtn?.addEventListener("click", async () => {
  if (!currentSecret) return;
  try {
    await navigator.clipboard.writeText(currentSecret);
    copySecretBtn.textContent = "Copied!";
    window.setTimeout(() => {
      copySecretBtn.textContent = "Copy";
    }, 2000);
  } catch {
    copySecretBtn.textContent = "Copy failed";
  }
});

confirmForm?.addEventListener("submit", async (e) => {
  e.preventDefault();
  errorBox.hidden = true;
  errorBox.textContent = "";

  const code = codeInput.value.trim();
  if (!/^\d{6}$/.test(code)) {
    errorBox.textContent = "Please enter the 6-digit code from your authenticator app.";
    errorBox.hidden = false;
    return;
  }

  confirmBtn.disabled = true;
  confirmBtn.textContent = "Confirming...";

  try {
    const res = await adminFetch(
      "/api/admin/auth/2fa/enrol/confirm",
      { method: "POST", body: JSON.stringify({ code }) },
      { redirectOn401: false }
    );
    currentSecret = "";
    secretTextEl.textContent = "";
    currentRecoveryCodes = Array.isArray(res.recoveryCodes) ? res.recoveryCodes : [];
    recoveryGrid.innerHTML = currentRecoveryCodes
      .map((c) => `<div class="recovery-code">${escapeHtml(c)}</div>`)
      .join("");
    stepsWrap.hidden = true;
    recoveryWrap.hidden = false;
  } catch (err) {
    errorBox.textContent = err.message || "Invalid verification code.";
    errorBox.hidden = false;
    if (err.code === "UNAUTHORIZED" || /log in again/i.test(err.message || "")) {
      stepsWrap.hidden = true;
      expiredBox.hidden = false;
    }
  } finally {
    confirmBtn.disabled = false;
    confirmBtn.textContent = "Confirm and enable 2FA";
  }
});

copyRecoveryBtn?.addEventListener("click", async () => {
  if (!currentRecoveryCodes.length) return;
  try {
    await navigator.clipboard.writeText(currentRecoveryCodes.join("\n"));
    copyRecoveryBtn.textContent = "Copied!";
    window.setTimeout(() => {
      copyRecoveryBtn.textContent = "Copy codes";
    }, 2000);
  } catch {
    copyRecoveryBtn.textContent = "Copy failed";
  }
});

downloadRecoveryBtn?.addEventListener("click", () => {
  if (!currentRecoveryCodes.length) return;
  const content = [
    "ARCTERYX | NEXT-GEN HOST — Admin 2FA Recovery Codes",
    "Keep these single-use codes in a safe place.",
    "",
    ...currentRecoveryCodes,
    "",
  ].join("\n");
  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "arcteryx-recovery-codes.txt";
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
});

savedCodesCheck?.addEventListener("change", () => {
  continueBtn.disabled = !savedCodesCheck.checked;
});

continueBtn?.addEventListener("click", () => {
  if (!savedCodesCheck.checked) return;
  clearSensitiveDom();
  window.location.replace("/admin/index.html");
});

startEnrolment();
