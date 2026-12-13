import { getFaq } from "../api.js";
import { escapeHtml } from "../ui/escape.js";
import { initScrollReveals } from "../ui/scroll-reveal.js";

let allFaq = [];
let activeCategory = "All";
let searchQuery = "";

function renderTabs() {
  const tabsEl = document.getElementById("faqCategoryTabs");
  if (!tabsEl) return;
  const cats = ["All", ...Array.from(new Set(allFaq.map((f) => f.category || "General")))];
  tabsEl.innerHTML = cats
    .map(
      (cat) => `
      <button type="button" class="faq-cat-tab${activeCategory === cat ? " is-active" : ""}" data-faq-cat="${escapeHtml(cat)}" role="tab" aria-selected="${activeCategory === cat}">
        ${escapeHtml(cat)}
      </button>
    `
    )
    .join("");
  tabsEl.querySelectorAll("[data-faq-cat]").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeCategory = btn.getAttribute("data-faq-cat");
      renderTabs();
      renderList();
    });
  });
}

function renderList() {
  const listEl = document.getElementById("faqAccordionList");
  const emptyEl = document.getElementById("faqEmpty");
  if (!listEl || !emptyEl) return;

  const q = searchQuery.toLowerCase();
  const filtered = allFaq.filter((item) => {
    if (activeCategory !== "All" && (item.category || "General") !== activeCategory) return false;
    if (q) {
      const hay = `${item.category || ""} ${item.question || ""} ${item.answer || ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  emptyEl.hidden = filtered.length > 0;
  listEl.innerHTML = filtered
    .map(
      (item) => `
      <details class="faq-item">
        <summary>
          <span>${escapeHtml(item.question)}</span>
          <span class="badge">${escapeHtml(item.category || "General")}</span>
        </summary>
        <div class="faq-answer">${escapeHtml(item.answer).replace(/\n/g, "<br>")}</div>
      </details>
    `
    )
    .join("");
}

async function init() {
  initScrollReveals();
  try {
    allFaq = await getFaq();
  } catch {
    allFaq = [];
  }
  renderTabs();
  renderList();

  const searchInput = document.getElementById("faqSearchInput");
  searchInput?.addEventListener("input", () => {
    searchQuery = searchInput.value.trim();
    renderList();
  });
}

init();
