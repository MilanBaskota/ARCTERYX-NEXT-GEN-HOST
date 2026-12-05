import { adminFetch } from "./adminFetch.js";
import { initAdminShell } from "./shell.js";
import { showToast } from "./toast.js";

let signedInUser = null;

async function init() {
  try {
    signedInUser = await initAdminShell("Account");
  } catch {
    return;
  }

  const emailEl = document.getElementById("accountEmail");
  const roleEl = document.getElementById("accountRole");
  if (emailEl) emailEl.textContent = signedInUser.email || "—";
  if (roleEl) roleEl.textContent = signedInUser.role || "—";

  const form = document.getElementById("changePasswordForm");
  const currentEl = document.getElementById("currentPassword");
  const nextEl = document.getElementById("newPassword");
  const confirmEl = document.getElementById("confirmPassword");
  const submitBtn = document.getElementById("changePwSubmitBtn");
  const errBox = document.getElementById("pwError");
  const okBox = document.getElementById("pwSuccess");

  form?.addEventListener("submit", async (e) => {
    e.preventDefault();
    errBox.hidden = true;
    okBox.hidden = true;
    errBox.textContent = "";
    okBox.textContent = "";

    const current = currentEl.value;
    const next = nextEl.value;
    const confirm = confirmEl.value;

    if (!current || !next || !confirm) {
      errBox.textContent = "Please fill in all password fields.";
      errBox.hidden = false;
      return;
    }
    if (next.length < 12) {
      errBox.textContent = "New password must be at least 12 characters.";
      errBox.hidden = false;
      return;
    }
    if (next.trim().toLowerCase() === (signedInUser?.email || "").toLowerCase()) {
      errBox.textContent = "New password must be different from your email.";
      errBox.hidden = false;
      return;
    }
    if (next !== confirm) {
      errBox.textContent = "New password and confirmation do not match.";
      errBox.hidden = false;
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = "Updating...";

    try {
      await adminFetch(
        "/api/admin/auth/change-password",
        {
          method: "POST",
          body: JSON.stringify({ current, next }),
        },
        { redirectOn401: false }
      );
      form.reset();
      okBox.textContent = "Password updated. Your current session remains active.";
      okBox.hidden = false;
      showToast("Password updated.");
    } catch (err) {
      errBox.textContent = err.message || "Could not update password.";
      errBox.hidden = false;
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = "Update password";
    }
  });

  const triggerBtn = document.getElementById("logoutAllTriggerBtn");
  const confirmBox = document.getElementById("logoutAllConfirmBox");
  const confirmBtn = document.getElementById("logoutAllConfirmBtn");
  const cancelBtn = document.getElementById("logoutAllCancelBtn");

  triggerBtn?.addEventListener("click", () => {
    if (confirmBox) confirmBox.hidden = false;
  });

  cancelBtn?.addEventListener("click", () => {
    if (confirmBox) confirmBox.hidden = true;
  });

  confirmBtn?.addEventListener("click", async () => {
    confirmBtn.disabled = true;
    try {
      await adminFetch("/api/admin/auth/logout-all", { method: "POST", body: "{}" }, { redirectOn401: false });
      window.location.replace("/admin/login.html");
    } catch (err) {
      showToast(err.message || "Could not log out of all devices.", "danger");
      confirmBtn.disabled = false;
    }
  });
}

init();
