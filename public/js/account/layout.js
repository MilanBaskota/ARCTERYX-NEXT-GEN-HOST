/**
 * ARCTERYX | NEXT-GEN HOST — Customer Account Layout Script
 * Handles sidebar, topbar, theme, notifications, user menu, auth state
 */

import { api } from "/js/api.js";
import { showToast } from "/js/toast.js";

// ============================================================================
// State
// ============================================================================

const state = {
  user: null,
  notifications: [],
  unreadCount: 0,
  sidebarOpen: false,
  sidebarCollapsed: false,
};

// ============================================================================
// DOM Elements
// ============================================================================

const els = {
  // Sidebar
  sidebar: document.getElementById("sidebar"),
  sidebarToggle: document.getElementById("sidebarToggle"),
  sidebarBackdrop: document.getElementById("sidebarBackdrop"),
  mobileMenuBtn: document.getElementById("mobileMenuBtn"),

  // Topbar
  pageTitle: document.getElementById("pageTitle"),
  themeToggle: document.getElementById("themeToggle"),

  // Notifications
  notificationsBtn: document.getElementById("notificationsBtn"),
  notificationsMenu: document.getElementById("notificationsMenu"),
  notificationList: document.getElementById("notificationList"),
  notificationCount: document.getElementById("notificationCount"),
  notificationDot: document.getElementById("notificationDot"),
  markAllReadBtn: document.getElementById("markAllReadBtn"),

  // User Menu
  userMenuBtn: document.getElementById("userMenuBtn"),
  userMenu: document.getElementById("userMenu"),
  topbarUserAvatar: document.getElementById("topbarUserAvatar"),
  topbarUserName: document.getElementById("topbarUserName"),
  dropdownUserAvatar: document.getElementById("dropdownUserAvatar"),
  dropdownUserName: document.getElementById("dropdownUserName"),
  dropdownUserEmail: document.getElementById("dropdownUserEmail"),
  signOutBtn: document.getElementById("signOutBtn"),
  signOutEverywhereBtn: document.getElementById("signOutEverywhereBtn"),

  // Sidebar User Info
  userAvatar: document.getElementById("userAvatar"),
  userName: document.getElementById("userName"),
  userEmail: document.getElementById("userEmail"),
  profileLink: document.getElementById("profileLink"),

  // Main Content
  mainContent: document.getElementById("mainContent"),
};

// ============================================================================
// Theme Management
// ============================================================================

function initTheme() {
  const saved = localStorage.getItem("theme");
  const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  const theme = saved || (prefersDark ? "dark" : "light");
  applyTheme(theme);
}

function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  localStorage.setItem("theme", theme);
  updateThemeIcons(theme);
}

function toggleTheme() {
  const current = document.documentElement.getAttribute("data-theme") || "dark";
  applyTheme(current === "dark" ? "light" : "dark");
}

function updateThemeIcons(theme) {
  // Icons are handled via CSS
}

// ============================================================================
// Sidebar Management
// ============================================================================

function initSidebar() {
  // Load collapsed state
  const collapsed = localStorage.getItem("sidebarCollapsed") === "true";
  if (collapsed) {
    els.sidebar.classList.add("collapsed");
    state.sidebarCollapsed = true;
    els.sidebarToggle.setAttribute("aria-expanded", "true");
  }

  // Toggle collapsed (desktop)
  els.sidebarToggle?.addEventListener("click", () => {
    const isCollapsed = els.sidebar.classList.toggle("collapsed");
    state.sidebarCollapsed = isCollapsed;
    localStorage.setItem("sidebarCollapsed", isCollapsed);
    els.sidebarToggle.setAttribute("aria-expanded", isCollapsed);
  });

  // Mobile menu toggle
  els.mobileMenuBtn?.addEventListener("click", () => {
    state.sidebarOpen = !state.sidebarOpen;
    els.sidebar.classList.toggle("open", state.sidebarOpen);
    els.sidebarBackdrop.classList.toggle("visible", state.sidebarOpen);
    els.mobileMenuBtn.setAttribute("aria-expanded", state.sidebarOpen);
    document.body.style.overflow = state.sidebarOpen ? "hidden" : "";
  });

  // Close on backdrop click
  els.sidebarBackdrop?.addEventListener("click", () => {
    state.sidebarOpen = false;
    els.sidebar.classList.remove("open");
    els.sidebarBackdrop.classList.remove("visible");
    els.mobileMenuBtn.setAttribute("aria-expanded", "false");
    document.body.style.overflow = "";
  });

  // Close on nav link click (mobile)
  document.querySelectorAll(".nav-link").forEach(link => {
    link.addEventListener("click", () => {
      if (window.innerWidth <= 1024) {
        state.sidebarOpen = false;
        els.sidebar.classList.remove("open");
        els.sidebarBackdrop.classList.remove("visible");
        els.mobileMenuBtn.setAttribute("aria-expanded", "false");
        document.body.style.overflow = "";
      }
    });
  });

  // Highlight active nav link
  highlightActiveNav();
}

function highlightActiveNav() {
  const path = window.location.pathname;
  document.querySelectorAll(".nav-link").forEach(link => {
    const href = link.getAttribute("href");
    if (href && (path === href || (href !== "/account/dashboard.html" && path.startsWith(href)))) {
      link.classList.add("active");
      const title = link.querySelector(".nav-label")?.textContent || "Dashboard";
      els.pageTitle.textContent = title;
    }
  });
}

// ============================================================================
// Dropdown Management
// ============================================================================

const openDropdowns = new Set();

function toggleDropdown(btnId, menuId) {
  const btn = document.getElementById(btnId);
  const menu = document.getElementById(menuId);
  if (!btn || !menu) return;

  const isOpen = btn.getAttribute("aria-expanded") === "true";

  // Close all other dropdowns
  closeAllDropdowns();

  if (!isOpen) {
    btn.setAttribute("aria-expanded", "true");
    menu.hidden = false;
    openDropdowns.add(menuId);
    // Position menu
    requestAnimationFrame(() => positionDropdown(btn, menu));
  }
}

function closeAllDropdowns() {
  openDropdowns.forEach(id => {
    const menu = document.getElementById(id);
    const btn = document.querySelector(`[aria-controls="${id}"]`) || document.querySelector(`#${id.replace("Menu", "Btn")}`);
    if (menu) menu.hidden = true;
    if (btn) btn.setAttribute("aria-expanded", "false");
  });
  openDropdowns.clear();
}

function positionDropdown(btn, menu) {
  const rect = btn.getBoundingClientRect();
  const menuRect = menu.getBoundingClientRect();
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;

  // Horizontal positioning
  let left = rect.right - menuRect.width;
  if (left < 8) left = 8;
  if (left + menuRect.width > viewportWidth - 8) left = viewportWidth - menuRect.width - 8;
  menu.style.left = `${left}px`;
  menu.style.right = "auto";

  // Vertical positioning
  const spaceBelow = viewportHeight - rect.bottom;
  if (spaceBelow < menuRect.height && rect.top > menuRect.height) {
    menu.style.top = "auto";
    menu.style.bottom = `${viewportHeight - rect.top + 8}px`;
    menu.classList.add("dropdown-up");
  } else {
    menu.style.top = `${rect.bottom + 8}px`;
    menu.style.bottom = "auto";
    menu.classList.remove("dropdown-up");
  }
}

// Close dropdowns on outside click
document.addEventListener("click", e => {
  if (!e.target.closest(".dropdown")) {
    closeAllDropdowns();
  }
});

// Close on Escape
document.addEventListener("keydown", e => {
  if (e.key === "Escape") closeAllDropdowns();
});

// ============================================================================
// Notifications
// ============================================================================

async function loadNotifications() {
  try {
    const res = await api.get("/api/account/notifications");
    if (res.ok) {
      const data = await res.json();
      state.notifications = data.notifications || [];
      state.unreadCount = data.unreadCount || 0;
      renderNotifications();
      updateNotificationBadge();
    }
  } catch (err) {
    console.warn("Failed to load notifications:", err);
  }
}

function renderNotifications() {
  const list = els.notificationList;
  if (!list) return;

  if (state.notifications.length === 0) {
    list.innerHTML = `
      <div class="empty-state" style="padding: var(--space-6);">
        <p class="empty-state-text">No notifications yet</p>
      </div>
    `;
    return;
  }

  list.innerHTML = state.notifications.map(n => `
    <a href="${n.link || "#"}" class="notification-item ${n.read ? "" : "unread"}" data-id="${n.id}" role="menuitem">
      <div class="notification-icon">
        ${getNotificationIcon(n.type)}
      </div>
      <div class="notification-content">
        <p class="notification-title">${escapeHtml(n.title)}</p>
        <p class="notification-message">${escapeHtml(n.message)}</p>
        <time class="notification-time">${formatRelativeTime(n.createdAt)}</time>
      </div>
    </a>
  `).join("");

  // Mark as read on click
  list.querySelectorAll(".notification-item.unread").forEach(item => {
    item.addEventListener("click", async () => {
      const id = item.dataset.id;
      await markNotificationRead(id);
      item.classList.remove("unread");
      state.unreadCount = Math.max(0, state.unreadCount - 1);
      updateNotificationBadge();
    });
  });
}

function getNotificationIcon(type) {
  const icons = {
    billing: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>`,
    server: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="2" width="20" height="8" rx="2"/><rect x="2" y="14" width="20" height="8" rx="2"/></svg>`,
    ticket: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>`,
    system: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/></svg>`,
    default: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/></svg>`,
  };
  return icons[type] || icons.default;
}

function updateNotificationBadge() {
  if (state.unreadCount > 0) {
    els.notificationCount.textContent = state.unreadCount > 99 ? "99+" : state.unreadCount;
    els.notificationCount.hidden = false;
    els.notificationDot.hidden = false;
  } else {
    els.notificationCount.hidden = true;
    els.notificationDot.hidden = true;
  }
}

async function markNotificationRead(id) {
  try {
    await api.post(`/api/account/notifications/${id}/read`);
  } catch (err) {
    console.warn("Failed to mark notification read:", err);
  }
}

async function markAllNotificationsRead() {
  try {
    const res = await api.post("/api/account/notifications/read-all");
    if (res.ok) {
      state.notifications.forEach(n => n.read = true);
      state.unreadCount = 0;
      renderNotifications();
      updateNotificationBadge();
      showToast("All notifications marked as read", "success");
    }
  } catch (err) {
    showToast("Failed to mark all read", "danger");
  }
}

els.markAllReadBtn?.addEventListener("click", markAllNotificationsRead);

// ============================================================================
// User Menu & Auth
// ============================================================================

async function loadUser() {
  try {
    const res = await api.get("/api/account/me");
    if (res.ok) {
      state.user = await res.json();
      renderUser();
    } else if (res.status === 401) {
      // Not logged in, redirect to login
      window.location.href = "/login.html?redirect=" + encodeURIComponent(window.location.pathname);
    }
  } catch (err) {
    console.warn("Failed to load user:", err);
  }
}

function renderUser() {
  const u = state.user;
  if (!u) return;

  const initials = getInitials(u.name || u.email);
  const avatarHtml = `<span class="avatar">${initials}</span>`;
  const avatarHtmlLg = `<span class="avatar avatar-lg">${initials}</span>`;

  // Topbar
  els.topbarUserAvatar.innerHTML = avatarHtml;
  els.topbarUserName.textContent = u.name || "User";

  // Dropdown
  els.dropdownUserAvatar.innerHTML = avatarHtmlLg;
  els.dropdownUserName.textContent = u.name || "User";
  els.dropdownUserEmail.textContent = u.email;

  // Sidebar
  els.userAvatar.innerHTML = avatarHtmlLg;
  els.userName.textContent = u.name || "User";
  els.userEmail.textContent = u.email;
}

function getInitials(name) {
  return name
    .split(" ")
    .map(n => n[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);
}

// Sign out
els.signOutBtn?.addEventListener("click", async () => {
  closeAllDropdowns();
  try {
    await api.post("/api/auth/logout");
    window.location.href = "/login.html";
  } catch (err) {
    showToast("Failed to sign out", "danger");
  }
});

// Sign out everywhere
els.signOutEverywhereBtn?.addEventListener("click", async () => {
  closeAllDropdowns();
  if (!confirm("Sign out of all devices? You'll need to log in again everywhere.")) return;
  try {
    await api.post("/api/auth/logout-all");
    window.location.href = "/login.html";
  } catch (err) {
    showToast("Failed to sign out everywhere", "danger");
  }
});

// ============================================================================
// Utility Functions
// ============================================================================

function escapeHtml(str) {
  if (!str) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function formatRelativeTime(iso) {
  const date = new Date(iso);
  const now = new Date();
  const diffMs = now - date;
  const diffSec = Math.floor(diffMs / 1000);
  const diffMin = Math.floor(diffSec / 60);
  const diffHour = Math.floor(diffMin / 60);
  const diffDay = Math.floor(diffHour / 24);

  if (diffSec < 60) return "Just now";
  if (diffMin < 60) return `${diffMin}m ago`;
  if (diffHour < 24) return `${diffHour}h ago`;
  if (diffDay < 7) return `${diffDay}d ago`;
  return date.toLocaleDateString();
}

// ============================================================================
// Init
// ============================================================================

async function init() {
  initTheme();
  initSidebar();
  await loadUser();
  await loadNotifications();

  // Theme toggle
  els.themeToggle?.addEventListener("click", toggleTheme);

  // Notification dropdown
  els.notificationsBtn?.addEventListener("click", () => toggleDropdown("notificationsBtn", "notificationsMenu"));

  // User dropdown
  els.userMenuBtn?.addEventListener("click", () => toggleDropdown("userMenuBtn", "userMenu"));

  // Listen for theme changes from other tabs
  window.addEventListener("storage", e => {
    if (e.key === "theme") applyTheme(e.newValue || "dark");
  });
}

document.addEventListener("DOMContentLoaded", init);

// Export for page scripts
export { state, api, showToast, loadNotifications, renderUser };