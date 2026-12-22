/**
 * ARCTERYX | NEXT-GEN HOST — Admin Layout Script
 * Handles sidebar, topbar, theme, global search, notifications, user menu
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
  searchQuery: "",
  searchResults: [],
  searchSelectedIndex: -1,
};

// ============================================================================
// DOM Elements
// ============================================================================

const els = {
  // Sidebar
  sidebar: document.getElementById("adminSidebar"),
  sidebarToggle: document.getElementById("sidebarToggle"),
  sidebarBackdrop: document.getElementById("sidebarBackdrop"),
  mobileMenuBtn: document.getElementById("mobileMenuBtn"),

  // Topbar
  pageTitle: document.getElementById("pageTitle"),
  themeToggle: document.getElementById("themeToggle"),

  // Global Search
  searchInput: document.getElementById("searchInput"),
  searchResults: document.getElementById("searchResults"),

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

  // Sidebar User Info
  userAvatar: document.getElementById("userAvatar"),
  userName: document.getElementById("userName"),
  userEmail: document.getElementById("userEmail"),

  // Badges
  customersBadge: document.getElementById("customersBadge"),
  serversBadge: document.getElementById("serversBadge"),
  requestsBadge: document.getElementById("requestsBadge"),
  ticketsBadge: document.getElementById("ticketsBadge"),
  paymentsBadge: document.getElementById("paymentsBadge"),
  renewalsBadge: document.getElementById("renewalsBadge"),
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
}

function toggleTheme() {
  const current = document.documentElement.getAttribute("data-theme") || "dark";
  applyTheme(current === "dark" ? "light" : "dark");
}

// ============================================================================
// Sidebar Management
// ============================================================================

function initSidebar() {
  const collapsed = localStorage.getItem("sidebarCollapsed") === "true";
  if (collapsed) {
    els.sidebar.classList.add("collapsed");
    state.sidebarCollapsed = true;
    els.sidebarToggle.setAttribute("aria-expanded", "true");
  }

  els.sidebarToggle?.addEventListener("click", () => {
    const isCollapsed = els.sidebar.classList.toggle("collapsed");
    state.sidebarCollapsed = isCollapsed;
    localStorage.setItem("sidebarCollapsed", isCollapsed);
    els.sidebarToggle.setAttribute("aria-expanded", isCollapsed);
  });

  els.mobileMenuBtn?.addEventListener("click", () => {
    state.sidebarOpen = !state.sidebarOpen;
    els.sidebar.classList.toggle("open", state.sidebarOpen);
    els.sidebarBackdrop.classList.toggle("visible", state.sidebarOpen);
    els.mobileMenuBtn.setAttribute("aria-expanded", state.sidebarOpen);
    document.body.style.overflow = state.sidebarOpen ? "hidden" : "";
  });

  els.sidebarBackdrop?.addEventListener("click", () => {
    state.sidebarOpen = false;
    els.sidebar.classList.remove("open");
    els.sidebarBackdrop.classList.remove("visible");
    els.mobileMenuBtn.setAttribute("aria-expanded", "false");
    document.body.style.overflow = "";
  });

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

  highlightActiveNav();
}

function highlightActiveNav() {
  const path = window.location.pathname;
  document.querySelectorAll(".nav-link").forEach(link => {
    const href = link.getAttribute("href");
    if (href && (path === href || (href !== "/admin/index.html" && path.startsWith(href)))) {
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
  closeAllDropdowns();

  if (!isOpen) {
    btn.setAttribute("aria-expanded", "true");
    menu.hidden = false;
    openDropdowns.add(menuId);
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

  let left = rect.right - menuRect.width;
  if (left < 8) left = 8;
  if (left + menuRect.width > viewportWidth - 8) left = viewportWidth - menuRect.width - 8;
  menu.style.left = `${left}px`;
  menu.style.right = "auto";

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

document.addEventListener("click", e => {
  if (!e.target.closest(".dropdown")) closeAllDropdowns();
});

document.addEventListener("keydown", e => {
  if (e.key === "Escape") closeAllDropdowns();
});

// ============================================================================
// Global Search (Ctrl+K)
// ============================================================================

function initGlobalSearch() {
  const searchInput = els.searchInput;
  const searchResults = els.searchResults;

  if (!searchInput || !searchResults) return;

  let debounceTimer = null;

  searchInput.addEventListener("input", () => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      state.searchQuery = searchInput.value.trim();
      if (state.searchQuery.length >= 2) {
        performSearch(state.searchQuery);
      } else {
        hideSearchResults();
      }
    }, 150);
  });

  searchInput.addEventListener("focus", () => {
    if (state.searchQuery.length >= 2) {
      performSearch(state.searchQuery);
    }
  });

  searchInput.addEventListener("keydown", (e) => {
    const items = searchResults.querySelectorAll(".search-result-item");
    if (items.length === 0) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      state.searchSelectedIndex = Math.min(state.searchSelectedIndex + 1, items.length - 1);
      updateSearchSelection(items);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      state.searchSelectedIndex = Math.max(state.searchSelectedIndex - 1, 0);
      updateSearchSelection(items);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (state.searchSelectedIndex >= 0 && items[state.searchSelectedIndex]) {
        items[state.searchSelectedIndex].click();
      }
    } else if (e.key === "Escape") {
      hideSearchResults();
      searchInput.blur();
    }
  });

  // Ctrl+K to focus search
  document.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "k") {
      e.preventDefault();
      searchInput.focus();
      searchInput.select();
    }
  });

  // Click outside to close
  document.addEventListener("click", (e) => {
    if (!e.target.closest(".search-box")) {
      hideSearchResults();
    }
  });
}

async function performSearch(query) {
  try {
    const res = await api.get(`/api/admin/search?q=${encodeURIComponent(query)}&limit=10`);
    if (res.ok && res.data) {
      const data = res.data;
      state.searchResults = Array.isArray(data.results) ? data.results : [];
      renderSearchResults();
    }
  } catch (err) {
    console.warn("Search failed:", err);
  }
}

function renderSearchResults() {
  const searchResults = els.searchResults;
  if (!searchResults) return;

  if (state.searchResults.length === 0) {
    searchResults.innerHTML = '<div class="search-results-empty">No results found</div>';
    searchResults.hidden = false;
    return;
  }

  const typeIcons = {
    customer: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>`,
    server: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="2" width="20" height="8" rx="2"/><rect x="2" y="14" width="20" height="8" rx="2"/></svg>`,
    ticket: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>`,
    payment: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>`,
    request: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/></svg>`,
  };

  const typeLabels = {
    customer: "Customer",
    server: "Server",
    ticket: "Ticket",
    payment: "Payment",
    request: "Request",
  };

  searchResults.innerHTML = state.searchResults.map((result, index) => `
    <a href="${escapeHtml(result.url)}" class="search-result-item" data-index="${index}" role="option">
      <div class="search-result-icon">${typeIcons[result.type] || typeIcons.customer}</div>
      <div class="search-result-content">
        <div class="search-result-title">${escapeHtml(result.title)}</div>
        <div class="search-result-subtitle">${escapeHtml(result.subtitle || "")}</div>
      </div>
      <span class="search-result-type">${typeLabels[result.type] || result.type}</span>
    </a>
  `).join("");

  searchResults.hidden = false;
  state.searchSelectedIndex = -1;

  // Click handlers
  searchResults.querySelectorAll(".search-result-item").forEach(item => {
    item.addEventListener("click", () => {
      hideSearchResults();
    });
  });
}

function updateSearchSelection(items) {
  items.forEach((item, index) => {
    item.classList.toggle("highlighted", index === state.searchSelectedIndex);
  });
  if (items[state.searchSelectedIndex]) {
    items[state.searchSelectedIndex].scrollIntoView({ block: "nearest" });
  }
}

function hideSearchResults() {
  els.searchResults.hidden = true;
  state.searchSelectedIndex = -1;
}

// ============================================================================
// Notifications
// ============================================================================

async function loadNotifications() {
  try {
    const res = await api.get("/api/admin/notifications");
    if (res.ok && res.data) {
      const data = res.data;
      state.notifications = Array.isArray(data.notifications) ? data.notifications : [];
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
    list.innerHTML = '<div class="empty-state"><p class="empty-state-text">No notifications</p></div>';
    return;
  }

  list.innerHTML = state.notifications.map(n => `
    <a href="${n.link || "#"}" class="notification-item ${n.read ? "" : "unread"}" data-id="${n.id}" role="menuitem">
      <div class="notification-icon">${getNotificationIcon(n.type)}</div>
      <div class="notification-content">
        <p class="notification-title">${escapeHtml(n.title)}</p>
        <p class="notification-message">${escapeHtml(n.message)}</p>
        <time class="notification-time">${formatRelativeTime(n.createdAt)}</time>
      </div>
    </a>
  `).join("");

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
    await api.post(`/api/admin/notifications/${id}/read`);
  } catch (err) {
    console.warn("Failed to mark notification read:", err);
  }
}

async function markAllNotificationsRead() {
  try {
    const res = await api.post("/api/admin/notifications/read-all");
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
    const res = await api.get("/api/admin/me");
    if (res.ok && res.data) {
      state.user = res.data;
      renderUser();
    } else if (res.status === 401) {
      window.location.href = "/login.html";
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

  els.topbarUserAvatar.innerHTML = avatarHtml;
  els.topbarUserName.textContent = u.name || "Admin";

  els.dropdownUserAvatar.innerHTML = avatarHtmlLg;
  els.dropdownUserName.textContent = u.name || "Admin";
  els.dropdownUserEmail.textContent = u.email;

  els.userAvatar.innerHTML = avatarHtmlLg;
  els.userName.textContent = u.name || "Admin";
  els.userEmail.textContent = u.email;
}

function getInitials(name) {
  return name.split(" ").map(n => n[0]).join("").toUpperCase().slice(0, 2);
}

// Sign out
els.signOutBtn?.addEventListener("click", async () => {
  closeAllDropdowns();
  try {
    await api.post("/api/auth/logout");
    window.location.href = "/admin/login.html";
  } catch (err) {
    showToast("Failed to sign out", "danger");
  }
});

// ============================================================================
// Badge Updates
// ============================================================================

async function loadBadges() {
  try {
    const res = await api.get("/api/admin/dashboard/stats");
    if (res.ok && res.data) {
      updateBadges(res.data);
    }
  } catch (err) {
    console.warn("Failed to load badges:", err);
  }
}

function updateBadges(stats) {
  const badges = {
    customersBadge: stats.totalCustomers,
    serversBadge: stats.activeServers,
    requestsBadge: stats.pendingRequests,
    ticketsBadge: stats.openTickets,
    paymentsBadge: stats.pendingPayments,
    renewalsBadge: stats.dueRenewals,
  };

  Object.entries(badges).forEach(([id, count]) => {
    const el = els[id];
    if (el) {
      el.textContent = count > 0 ? count : "";
      el.hidden = !count;
    }
  });
}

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
  initGlobalSearch();
  await loadUser();
  await loadNotifications();
  await loadBadges();

  els.themeToggle?.addEventListener("click", toggleTheme);
  els.notificationsBtn?.addEventListener("click", () => toggleDropdown("notificationsBtn", "notificationsMenu"));
  els.userMenuBtn?.addEventListener("click", () => toggleDropdown("userMenuBtn", "userMenu"));

  window.addEventListener("storage", e => {
    if (e.key === "theme") applyTheme(e.newValue || "dark");
  });
}

document.addEventListener("DOMContentLoaded", init);

// Export for page scripts
export { state, api, showToast, loadNotifications, renderUser, loadBadges };