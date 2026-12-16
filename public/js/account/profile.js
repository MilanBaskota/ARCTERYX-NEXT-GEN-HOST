/**
 * ARCTERYX | NEXT-GEN HOST — Customer Profile Page Script
 * Handles profile information, preferences, and account deletion
 */

import { api } from "/js/api.js";
import { showToast } from "/js/toast.js";

// ============================================================================
// State
// ============================================================================

const state = {
  user: null,
};

// ============================================================================
// DOM Elements
// ============================================================================

const els = {
  // Profile form
  profileForm: document.getElementById("profileForm"),
  profileName: document.getElementById("profileName"),
  profileEmail: document.getElementById("profileEmail"),
  profileContactMethod: document.getElementById("profileContactMethod"),
  profileContact: document.getElementById("profileContact"),
  profileCountry: document.getElementById("profileCountry"),
  profileCountryOther: document.getElementById("profileCountryOther"),
  profileCountryOtherGroup: document.getElementById("profileCountryOtherGroup"),

  // Account info
  accountInfo: document.getElementById("accountInfo"),

  // Preferences
  preferencesForm: document.getElementById("preferencesForm"),
  prefEmailNotifications: document.getElementById("prefEmailNotifications"),
  prefMarketingEmails: document.getElementById("prefMarketingEmails"),
  prefMaintenanceAlerts: document.getElementById("prefMaintenanceAlerts"),
  prefAutoRenew: document.getElementById("prefAutoRenew"),

  // Delete account
  deleteAccountBtn: document.getElementById("deleteAccountBtn"),
  deleteAccountBackdrop: document.getElementById("deleteAccountBackdrop"),
  deleteAccountModal: document.getElementById("deleteAccountModal"),
  deleteAccountClose: document.getElementById("deleteAccountClose"),
  deleteAccountCancelBtn: document.getElementById("deleteAccountCancelBtn"),
  deleteAccountConfirmBtn: document.getElementById("deleteAccountConfirmBtn"),
  deleteConfirm: document.getElementById("deleteConfirm"),
};

// ============================================================================
// Init
// ============================================================================

async function init() {
  await loadProfile();
  setupForms();
  setupDeleteModal();
}

async function loadProfile() {
  try {
    const res = await api.get("/api/account/me");
    if (res.ok) {
      state.user = await res.json();
      renderProfile();
      renderAccountInfo();
      loadPreferences();
    } else if (res.status === 401) {
      window.location.href = "/login.html?redirect=" + encodeURIComponent(window.location.pathname);
    }
  } catch (err) {
    console.warn("Failed to load profile:", err);
    showToast("Failed to load profile", "danger");
  }
}

function renderProfile() {
  const u = state.user;
  if (!u) return;

  els.profileName.value = u.name || "";
  els.profileEmail.value = u.email || "";
  els.profileContactMethod.value = u.contactMethod || "email";
  els.profileContact.value = u.contact || "";
  els.profileCountry.value = u.country || "nepal";

  if (u.country && u.country !== "nepal" && u.country !== "india") {
    els.profileCountry.value = "other";
    els.profileCountryOther.value = u.country;
    els.profileCountryOtherGroup.hidden = false;
  }
}

function renderAccountInfo() {
  const u = state.user;
  if (!u || !els.accountInfo) return;

  els.accountInfo.innerHTML = `
    <div class="account-info-item">
      <span class="account-info-label">Account ID</span>
      <span class="account-info-value mono">${escapeHtml(u.id)}</span>
    </div>
    <div class="account-info-item">
      <span class="account-info-label">Member Since</span>
      <span class="account-info-value">${formatDate(u.createdAt)}</span>
    </div>
    <div class="account-info-item">
      <span class="account-info-label">Email Verified</span>
      <span class="account-info-value">${u.emailVerified ? "Yes" : "No"}</span>
    </div>
    <div class="account-info-item">
      <span class="account-info-label">Last Login</span>
      <span class="account-info-value">${u.lastLoginAt ? formatDateTime(u.lastLoginAt) : "Never"}</span>
    </div>
  `;
}

async function loadPreferences() {
  try {
    const res = await api.get("/api/account/preferences");
    if (res.ok) {
      const prefs = await res.json();
      els.prefEmailNotifications.checked = prefs.emailNotifications !== false;
      els.prefMarketingEmails.checked = prefs.marketingEmails === true;
      els.prefMaintenanceAlerts.checked = prefs.maintenanceAlerts !== false;
      els.prefAutoRenew.checked = prefs.autoRenew === true;
    }
  } catch (err) {
    console.warn("Failed to load preferences:", err);
  }
}

function setupForms() {
  // Country other toggle
  els.profileCountry?.addEventListener("change", () => {
    els.profileCountryOtherGroup.hidden = els.profileCountry.value !== "other";
  });

  // Profile form
  els.profileForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    await saveProfile();
  });

  // Preferences form
  els.preferencesForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    await savePreferences();
  });

  // Individual preference changes (auto-save)
  [els.prefEmailNotifications, els.prefMarketingEmails, els.prefMaintenanceAlerts, els.prefAutoRenew].forEach(el => {
    el?.addEventListener("change", savePreferences);
  });
}

async function saveProfile() {
  const data = {
    name: els.profileName.value.trim(),
    email: els.profileEmail.value.trim(),
    contactMethod: els.profileContactMethod.value,
    contact: els.profileContact.value.trim(),
    country: els.profileCountry.value === "other" ? els.profileCountryOther.value.trim() : els.profileCountry.value,
  };

  if (!data.name || !data.email) {
    showToast("Name and email are required", "warning");
    return;
  }

  const submitBtn = els.profileForm.querySelector('button[type="submit"]');
  const originalText = submitBtn.textContent;
  submitBtn.disabled = true;
  submitBtn.textContent = "Saving...";

  try {
    const res = await api.put("/api/account/me", data);
    if (res.ok) {
      showToast("Profile updated", "success");
      state.user = { ...state.user, ...data };
      renderProfile();
    } else {
      const errData = await res.json();
      showToast(errData.error || "Failed to update profile", "danger");
    }
  } catch (err) {
    showToast("Network error", "danger");
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = originalText;
  }
}

async function savePreferences() {
  const prefs = {
    emailNotifications: els.prefEmailNotifications.checked,
    marketingEmails: els.prefMarketingEmails.checked,
    maintenanceAlerts: els.prefMaintenanceAlerts.checked,
    autoRenew: els.prefAutoRenew.checked,
  };

  try {
    const res = await api.put("/api/account/preferences", prefs);
    if (!res.ok) {
      showToast("Failed to save preferences", "danger");
      // Revert checkboxes
      loadPreferences();
    }
  } catch (err) {
    showToast("Network error", "danger");
    loadPreferences();
  }
}

function setupDeleteModal() {
  const open = () => {
    els.deleteAccountBackdrop.hidden = false;
    els.deleteAccountModal.hidden = false;
    requestAnimationFrame(() => {
      els.deleteAccountBackdrop.classList.add("open");
      els.deleteAccountModal.classList.add("open");
    });
    els.deleteConfirm.value = "";
    els.deleteAccountConfirmBtn.disabled = true;
  };

  const close = () => {
    els.deleteAccountBackdrop.classList.remove("open");
    els.deleteAccountModal.classList.remove("open");
    setTimeout(() => {
      els.deleteAccountBackdrop.hidden = true;
      els.deleteAccountModal.hidden = true;
    }, 200);
  };

  els.deleteAccountBtn?.addEventListener("click", open);
  els.deleteAccountClose?.addEventListener("click", close);
  els.deleteAccountCancelBtn?.addEventListener("click", close);
  els.deleteAccountBackdrop?.addEventListener("click", close);

  els.deleteConfirm?.addEventListener("input", () => {
    els.deleteAccountConfirmBtn.disabled = els.deleteConfirm.value !== "DELETE";
  });

  els.deleteAccountConfirmBtn?.addEventListener("click", async () => {
    if (els.deleteConfirm.value !== "DELETE") return;

    const btn = els.deleteAccountConfirmBtn;
    const originalText = btn.textContent;
    btn.disabled = true;
    btn.textContent = "Deleting...";

    try {
      const res = await api.delete("/api/account/me");
      if (res.ok) {
        showToast("Account deleted", "success");
        setTimeout(() => window.location.href = "/login.html", 1500);
      } else {
        showToast("Failed to delete account", "danger");
      }
    } catch (err) {
      showToast("Network error", "danger");
    } finally {
      btn.disabled = false;
      btn.textContent = originalText;
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !els.deleteAccountModal.hidden) close();
  });
}

// ============================================================================
// Helpers
// ============================================================================

function formatDate(iso) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });
}

function formatDateTime(iso) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function escapeHtml(str) {
  if (!str) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

// ============================================================================
// Init
// ============================================================================

document.addEventListener("DOMContentLoaded", init);