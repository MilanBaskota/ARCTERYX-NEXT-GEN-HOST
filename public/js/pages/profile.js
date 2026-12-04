/**
 * Profile Page Script (account/profile.html)
 * Protected by requireLogin(). Shows read-only name/email, change-password form, and logout button.
 */

import { changePassword, logout } from "../api.js";
import { bindPasswordField, MIN_PASSWORD_LEN } from "../ui/passwordField.js";
import { requireLogin } from "../ui/requireLogin.js";
import { initScrollReveals } from "../ui/scroll-reveal.js";

async function initProfilePage() {
  const user = await requireLogin();
  if (!user) return;

  initScrollReveals();
  document.getElementById("profileName").textContent = user.name;
  document.getElementById("profileEmail").textContent = user.email;

  bindPasswordField("newPassword", "newPwToggle", "newPwStrength");

  document.getElementById("profileLogoutBtn").addEventListener("click", async (e) => {
    e.currentTarget.disabled = true;
    try {
      await logout();
    } catch { /* ignore */ }
    window.location.href = "/index.html";
  });

  const form = document.getElementById("changePasswordForm");
  const btn = document.getElementById("pwSubmitBtn");
  const successBox = document.getElementById("pwSuccessBox");
  const errorBox = document.getElementById("pwErrorBox");

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    successBox.hidden = true;
    errorBox.hidden = true;

    const currentPassword = document.getElementById("currentPassword").value;
    const newPassword = document.getElementById("newPassword").value;
    document.getElementById("currentPasswordError").textContent = !currentPassword ? "Enter your current password." : "";
    document.getElementById("newPasswordError").textContent =
      newPassword.length < MIN_PASSWORD_LEN ? `Password must be at least ${MIN_PASSWORD_LEN} characters.` : "";
    if (!currentPassword || newPassword.length < MIN_PASSWORD_LEN) return;

    btn.disabled = true;
    btn.textContent = "Updating...";
    try {
      const res = await changePassword({ currentPassword, newPassword });
      successBox.textContent = res.message || "Password updated.";
      successBox.hidden = false;
      form.reset();
    } catch (err) {
      errorBox.textContent = err.message || "Could not update password.";
      errorBox.hidden = false;
    } finally {
      btn.disabled = false;
      btn.textContent = "Update password";
    }
  });
}

initProfilePage();
