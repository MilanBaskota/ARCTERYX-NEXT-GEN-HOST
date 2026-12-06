import { adminFetch } from "./adminFetch.js";
import { initAdminShell } from "./shell.js";
import { showToast } from "./toast.js";

const LABELS = {
  faq: "FAQ",
  articles: "Articles",
  posts: "Posts",
  announcements: "Announcements",
  status: "Status page",
};

let activeSection = "faq";
const tabsEl = document.getElementById("contentTabs");
const errorBox = document.getElementById("contentErrorBox");
const heading = document.getElementById("sectionHeading");
const editor = document.getElementById("contentJsonEditor");

async function loadSection() {
  errorBox.hidden = true;
  heading.textContent = LABELS[activeSection] || activeSection;
  const res = await adminFetch(`/api/admin/content/${encodeURIComponent(activeSection)}`, { method: "GET" });
  editor.value = JSON.stringify(res.data, null, 2);
}

function bindEvents() {
  tabsEl.querySelectorAll("[data-section]").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeSection = btn.getAttribute("data-section");
      tabsEl.querySelectorAll("[data-section]").forEach((b) => {
        const active = b === btn;
        b.classList.toggle("is-active", active);
        b.setAttribute("aria-selected", String(active));
      });
      loadSection().catch((err) => {
        errorBox.textContent = err.message || "Failed to load section.";
        errorBox.hidden = false;
      });
    });
  });

  document.getElementById("reloadContentBtn").addEventListener("click", () => {
    loadSection().catch((err) => {
      errorBox.textContent = err.message || "Failed to reload.";
      errorBox.hidden = false;
    });
  });

  document.getElementById("saveContentBtn").addEventListener("click", async () => {
    errorBox.hidden = true;
    let parsed;
    try {
      parsed = JSON.parse(editor.value);
    } catch {
      errorBox.textContent = "Invalid JSON syntax.";
      errorBox.hidden = false;
      return;
    }
    try {
      const res = await adminFetch(`/api/admin/content/${encodeURIComponent(activeSection)}`, {
        method: "PUT",
        body: JSON.stringify({ data: parsed }),
      });
      editor.value = JSON.stringify(res.data, null, 2);
      showToast(`${LABELS[activeSection]} saved.`);
    } catch (err) {
      errorBox.textContent = err.message || "Could not save content.";
      errorBox.hidden = false;
    }
  });
}

async function init() {
  await initAdminShell("Content");
  bindEvents();
  await loadSection();
}

init().catch((err) => showToast(err.message || "Failed to load content.", "error"));
