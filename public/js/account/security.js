/**
 * ARCTERYX | NEXT-GEN HOST — Customer Security Page Script
 * Handles password change, session management, and sign-out
 */

import { api } from "/js/api.js";
import { showToast } from "/js/toast.js";

// ============================================================================
// State
// ============================================================================

const state = {
  user: null,
  sessions: [],
};

// ============================================================================
// DOM Elements
// ============================================================================

const els = {
  // Password
  passwordChangedAt: document.getElementById("passwordChangedAt"),
  passwordForm: document.getElementById("passwordForm"),
  currentPassword: document.getElementById("currentPassword"),
  newPassword: document.getElementById("newPassword"),
  confirmPassword: document.getElementById("confirmPassword"),
  passwordStrength: document.getElementById("passwordStrength"),
  strengthFill: document.getElementById("strengthFill"),
  strengthText: document.getElementById("strengthText"),

  // Sessions
  sessionsList: document.getElementById("sessionsList"),
  revokeAllBtn: document.getElementById("revokeAllBtn"),

  // Sign out
  signOutBtn: document.getElementById("signOutBtn"),
  signOutEverywhereBtn: document.getElementById("signOutEverywhereBtn"),
};

// ============================================================================
// Init
// ============================================================================

async function init() {
  await loadUser();
  await loadSessions();
  setupForms();
}

async function loadUser() {
  try {
    const res = await api.get("/api/account/me");
    if (res.ok) {
      state.user = await res.json();
      renderUserInfo();
    } else if (res.status === 401) {
      window.location.href = "/login.html?redirect=" + encodeURIComponent(window.location.pathname);
    }
  } catch (err) {
    console.warn("Failed to load user:", err);
  }
}

function renderUserInfo() {
  const u = state.user;
  if (!u) return;

  if (els.passwordChangedAt) {
    els.passwordChangedAt.textContent = u.passwordChangedAt
      ? new Date(u.passwordChangedAt).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" })
      : "Never";
  }
}

async function loadSessions() {
  try {
    const res = await api.get("/api/account/sessions");
    if (res.ok) {
      const data = await res.json();
      state.sessions = data.sessions || [];
      renderSessions();
    }
  } catch (err) {
    console.warn("Failed to load sessions:", err);
  }
}

function renderSessions() {
  if (!els.sessionsList) return;

  if (state.sessions.length === 0) {
    els.sessionsList.innerHTML = `
      <div class="empty-state" style="padding: var(--space-6);">
        <p class="empty-state-text">No active sessions</p>
      </div>
    `;
    return;
  }

  els.sessionsList.innerHTML = state.sessions.map(session => `
    <div class="session-item ${session.current ? "current" : ""}" data-session-id="${session.id}">
      <div class="session-info">
        <span class="session-device">${escapeHtml(session.device || "Unknown Device")}</span>
        <div class="session-meta">
          <span class="mono">${escapeHtml(session.ip || "Unknown IP")}</span>
          <span>${formatDateTime(session.lastActivity)}</span>
          ${session.current ? '<span class="session-badge">Current</span>' : ""}
        </div>
      </div>
      <div class="session-actions">
        ${!session.current ? `
        <button type="button" class="btn btn-ghost btn-sm" data-action="revoke" data-session-id="${session.id}">Revoke</button>
        ` : ""}
      </div>
    </div>
  `).join("");

  // Revoke handlers
  els.sessionsList.querySelectorAll("[data-action='revoke']").forEach(btn => {
    btn.addEventListener("click", () => revokeSession(btn.dataset.sessionId));
  });
}

function setupForms() {
  // Password strength meter
  els.newPassword?.addEventListener("input", () => {
    const password = els.newPassword.value;
    if (password.length > 0) {
      els.passwordStrength.hidden = false;
      updateStrengthMeter(password);
    } else {
      els.passwordStrength.hidden = true;
    }
  });

  // Password form
  els.passwordForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    await changePassword();
  });

  // Revoke all sessions
  els.revokeAllBtn?.addEventListener("click", async () => {
    if (!confirm("Revoke all other sessions? You'll stay logged in on this device.")) return;
    await revokeAllSessions();
  });

  // Sign out buttons
  els.signOutBtn?.addEventListener("click", () => signOut(false));
  els.signOutEverywhereBtn?.addEventListener("click", () => signOut(true));
}

function updateStrengthMeter(password) {
  let score = 0;
  let feedback = [];

  if (password.length >= 10) score += 1; else feedback.push("At least 10 characters");
  if (/[A-Z]/.test(password)) score += 1; else feedback.push("One uppercase letter");
  if (/[a-z]/.test(password)) score += 1; else feedback.push("One lowercase letter");
  if (/[0-9]/.test(password)) score += 1; else feedback.push("One number");
  if (/[^A-Za-z0-9]/.test(password)) score += 1; else feedback.push("One special character");

  const levels = [
    { class: "weak", text: "Weak" },
    { class: "weak", text: "Weak" },
    { class: "fair", text: "Fair" },
    { class: "good", text: "Good" },
    { class: "strong", text: "Strong" },
  ];

  const level = levels[Math.min(score, 4)];
  els.strengthFill.className = `strength-fill ${level.class}`;
  els.strengthText.textContent = level.text + (feedback.length > 0 ? ` — ${feedback.join(", ")}` : "");
}

async function changePassword() {
  const current = els.currentPassword.value;
  const newPass = els.newPassword.value;
  const confirm = els.confirmPassword.value;

  if (!current || !newPass || !confirm) {
    showToast("All fields are required", "warning");
    return;
  }

  if (newPass !== confirm) {
    showToast("New passwords do not match", "warning");
    return;
  }

  if (newPass.length < 10) {
    showToast("Password must be at least 10 characters", "warning");
    return;
  }

  const submitBtn = els.passwordForm.querySelector('button[type="submit"]');
  const originalText = submitBtn.textContent;
  submitBtn.disabled = true;
  submitBtn.textContent = "Updating...";

  try {
    const res = await api.put("/api/account/password", {
      currentPassword: current,
      newPassword: newPass,
    });

    if (res.ok) {
      showToast("Password updated successfully", "success");
      els.passwordForm.reset();
      els.passwordStrength.hidden = true;
      await loadUser();
    } else {
      const errData = await res.json();
      showToast(errData.error || "Failed to update password", "danger");
    }
  } catch (err) {
    showToast("Network error", "danger");
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = originalText;
  }
}

async function revokeSession(sessionId) {
  try {
    const res = await api.delete(`/api/account/sessions/${sessionId}`);
    if (res.ok) {
      showToast("Session revoked", "success");
      await loadSessions();
    } else {
      showToast("Failed to revoke session", "danger");
    }
  } catch (err) {
    showToast("Network error", "danger");
  }
}

async function revokeAllSessions() {
  try {
    const res = await api.delete("/api/account/sessions");
    if (res.ok) {
      showToast("All other sessions revoked", "success");
      await loadSessions();
    } else {
      showToast("Failed to revoke sessions", "danger");
    }
  } catch (err) {
    showToast("Network error", "danger");
  }
}

function signOut(everywhere) {
  if (everywhere && !confirm("Sign out of all devices? You'll need to log in again everywhere.")) return;

  const endpoint = everywhere ? "/api/auth/logout-all" : "/api/auth/logout";

  fetch(endpoint, { method: "POST", credentials: "include" })
    .then(() => window.location.href = "/login.html")
    .catch(() => showToast("Failed to sign out", "danger"));
}

// ============================================================================
// Helpers
// ============================================================================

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