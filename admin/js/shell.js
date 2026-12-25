import { adminFetch } from "./adminFetch.js";
import { escapeHtml } from "./escape.js";
import { ADMIN_NAV } from "./nav.js";

const IDLE_TIMEOUT_MS = 30 * 60 * 1000;

function startIdleLogoutTimer() {
  // Convenience-only idle logout: not a security boundary (the server enforces the 8-hour limit).
  let timer = null;
  const reset = () => {
    if (timer) window.clearTimeout(timer);
    timer = window.setTimeout(async () => {
      try {
        await adminFetch("/api/admin/auth/logout", { method: "POST", body: "{}" }, { redirectOn401: false });
      } catch {
        // Ignore network errors during idle logout
      }
      window.location.replace("/admin/login.html");
    }, IDLE_TIMEOUT_MS);
  };

  ["mousemove", "keydown", "click", "scroll", "touchstart"].forEach((evt) => {
    window.addEventListener(evt, reset, { passive: true });
  });
  reset();
}

export async function initAdminShell(pageTitle = "Dashboard", { subtitle = "" } = {}) {
  const user = await adminFetch("/api/admin/auth/me", { method: "GET" }, { redirectOn401: true });

  const currentPath = window.location.pathname;
  if (user?.mustChangePassword === true && currentPath !== "/admin/account.html") {
    window.location.replace("/admin/account.html?mustChangePassword=1");
    return user;
  }

  const permSet = new Set(Array.isArray(user?.permissions) ? user.permissions : []);
  const sidebar = document.getElementById("adminSidebar");
  const topbar = document.getElementById("adminTopbar");

  if (sidebar) {
    const enabledItems = ADMIN_NAV.filter(
      (item) => item.enabled === true && (!item.permission || permSet.has(item.permission))
    );
    const groups = ["OVERVIEW", "MANAGE", "CONFIGURE"];
    const navSections = groups
      .map((grp) => {
        const items = enabledItems.filter((item) => (item.group || "MANAGE") === grp);
        if (!items.length) return "";
        const links = items
          .map((item) => {
            const isActive = currentPath === item.href || (currentPath === "/admin/" && item.href.endsWith("/index.html"));
            const badgeHtml = item.badgeId ? ` <span class="nav-badge" id="${escapeHtml(item.badgeId)}" hidden>0</span>` : "";
            return `<li><a href="${escapeHtml(item.href)}" class="nav-link${isActive ? " is-active" : ""}">${escapeHtml(item.label)}${badgeHtml}</a></li>`;
          })
          .join("");
        return `<div class="sidebar-group"><p class="sidebar-group-label">${escapeHtml(grp)}</p><ul class="sidebar-nav">${links}</ul></div>`;
      })
      .join("");

    sidebar.innerHTML = `
      <div class="sidebar-brand">
        <span class="brand-title">ARCTERYX</span>
        <span class="brand-sub">Admin</span>
      </div>
      <nav aria-label="Admin navigation">
        ${navSections}
      </nav>
    `;
  }

  if (topbar) {
    const avatarInitial = escapeHtml((user?.email || "A").trim().charAt(0).toUpperCase() || "A");
    const subHtml = subtitle ? `<span class="topbar-sub">${escapeHtml(subtitle)}</span>` : "";
    topbar.innerHTML = `
      <div class="topbar-left">
        <button type="button" class="mobile-menu-btn" id="adminMenuBtn" aria-label="Toggle navigation" aria-expanded="false">&#9776;</button>
        <div class="topbar-heading">
          <span class="topbar-title">${escapeHtml(pageTitle)}</span>
          ${subHtml}
        </div>
      </div>
      <div class="user-menu-wrap">
        <button type="button" class="user-menu-btn" id="userMenuBtn" aria-expanded="false" aria-haspopup="menu">
          <span class="avatar-circle" aria-hidden="true">${avatarInitial}</span>
          <span class="user-email">${escapeHtml(user.email)}</span>
          <span class="role-badge">${escapeHtml(Array.isArray(user.roles) && user.roles.length ? user.roles.join(", ") : user.role)}</span>
        </button>
        <div class="user-dropdown" id="userDropdown" role="menu" hidden>
          <a href="/admin/account.html" class="dropdown-item" role="menuitem">Account</a>
          <button type="button" class="dropdown-item dropdown-danger" id="adminLogoutBtn" role="menuitem">Log out</button>
        </div>
      </div>
    `;
  }

  const backdrop = document.getElementById("sidebarBackdrop");
  const menuBtn = document.getElementById("adminMenuBtn");
  const setSidebarOpen = (open) => {
    sidebar?.classList.toggle("is-open", open);
    if (backdrop) {
      backdrop.hidden = !open;
      backdrop.classList.toggle("is-open", open);
    }
    menuBtn?.setAttribute("aria-expanded", String(open));
  };

  menuBtn?.addEventListener("click", () => {
    setSidebarOpen(!sidebar?.classList.contains("is-open"));
  });
  backdrop?.addEventListener("click", () => setSidebarOpen(false));

  const userMenuBtn = document.getElementById("userMenuBtn");
  const userDropdown = document.getElementById("userDropdown");
  userMenuBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    const nextOpen = Boolean(userDropdown?.hidden);
    if (userDropdown) userDropdown.hidden = !nextOpen;
    userMenuBtn.setAttribute("aria-expanded", String(nextOpen));
  });

  document.addEventListener("click", (e) => {
    if (userDropdown && !userDropdown.hidden && !userDropdown.contains(e.target) && e.target !== userMenuBtn) {
      userDropdown.hidden = true;
      userMenuBtn?.setAttribute("aria-expanded", "false");
    }
  });

  document.getElementById("adminLogoutBtn")?.addEventListener("click", async () => {
    try {
      await adminFetch("/api/admin/auth/logout", { method: "POST", body: "{}" }, { redirectOn401: false });
    } catch {
      // Redirect even on error
    }
    window.location.replace("/admin/login.html");
  });

  startIdleLogoutTimer();

  const matchedNav = ADMIN_NAV.find(
    (item) => item.enabled === true && (currentPath === item.href || (currentPath === "/admin/" && item.href.endsWith("/index.html")))
  );
  if (matchedNav && matchedNav.permission && !permSet.has(matchedNav.permission)) {
    const mainEl = document.querySelector("main.content");
    if (mainEl) {
      mainEl.innerHTML = `
        <section class="card forbidden-card" role="alert">
          <h1>403 &mdash; Access denied</h1>
          <p class="page-lead">Your account does not have permission to view <strong>${escapeHtml(pageTitle)}</strong>.</p>
          <div class="action-row">
            <a href="/admin/index.html" class="btn btn-primary btn-sm">Back to Dashboard</a>
            <a href="/admin/account.html" class="btn btn-secondary btn-sm">My Account</a>
          </div>
        </section>
      `;
    }
    return { ...user, forbidden: true };
  }

  // Populate new-requests count badge on the Requests nav link
  if (permSet.size === 0 || permSet.has("requests.read")) {
    adminFetch("/api/admin/requests?limit=1", { method: "GET" }, { redirectOn401: false })
      .then((data) => {
        updateRequestsNavBadge(data?.counts?.new);
      })
      .catch(() => {
        // Ignore if endpoint is unavailable
      });
  }

  // Populate new-messages count badge on the Messages nav link
  if (permSet.size === 0 || permSet.has("messages.read")) {
    adminFetch("/api/admin/messages?limit=1", { method: "GET" }, { redirectOn401: false })
      .then((data) => {
        updateMessagesNavBadge(data?.counts?.new);
      })
      .catch(() => {
        // Ignore if endpoint is unavailable
      });
  }

  return user;
}

function setNavBadge(badgeId, count) {
  const badge = document.getElementById(badgeId);
  if (!badge) return;
  if (typeof count === "number" && count > 0) {
    badge.textContent = String(count);
    badge.hidden = false;
  } else {
    badge.textContent = "0";
    badge.hidden = true;
  }
}

export function updateRequestsNavBadge(count) {
  setNavBadge("navRequestsBadge", count);
}

export function updateMessagesNavBadge(count) {
  setNavBadge("navMessagesBadge", count);
}

// Ctrl+K (or Cmd+K): jump to any admin page you can see in the menu.
document.addEventListener("keydown", (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "k") return;
  e.preventDefault();
  if (document.querySelector("dialog.quick")) return;
  const links = new Map();
  document.querySelectorAll('aside a[href], nav a[href]').forEach((a) => {
    const name = a.textContent.trim();
    if (name) links.set(a.href, name);
  });
  const box = document.createElement("dialog");
  box.className = "quick";
  const input = document.createElement("input");
  input.placeholder = "Go to page…";
  input.setAttribute("aria-label", "Go to page");
  const list = document.createElement("div");
  for (const [href, name] of links) {
    const a = document.createElement("a");
    a.href = href;
    a.textContent = name;
    list.append(a);
  }
  input.addEventListener("input", () => {
    for (const a of list.children) a.hidden = !a.textContent.toLowerCase().includes(input.value.toLowerCase());
  });
  input.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter") [...list.children].find((a) => !a.hidden)?.click();
  });
  box.addEventListener("close", () => box.remove());
  box.append(input, list);
  document.body.append(box);
  box.showModal();
});
