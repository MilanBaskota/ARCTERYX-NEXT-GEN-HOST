/**
 * Knowledge Base Page Script (knowledge-base.html)
 * Loads articles from api.js, provides debounced search and category chips,
 * and keeps search/category state synced in the URL query string.
 */

import { getArticles } from "../api.js";
import { escapeHtml } from "../ui/escape.js";
import { initScrollReveals } from "../ui/scroll-reveal.js";

let allArticles = [];
let activeCategory = "all";
let searchQuery = "";
let debounceTimer = null;

// Read initial ?q= and ?category= values from the URL so shared links open filtered
function readQueryState() {
  const params = new URLSearchParams(window.location.search);
  searchQuery = params.get("q") || "";
  activeCategory = params.get("category") || "all";
}

// Push current search/category filters into the URL without reloading
function syncUrlState() {
  const params = new URLSearchParams();
  if (searchQuery.trim()) params.set("q", searchQuery.trim());
  if (activeCategory && activeCategory !== "all") params.set("category", activeCategory);
  const query = params.toString();
  const nextUrl = query ? `${window.location.pathname}?${query}` : window.location.pathname;
  window.history.replaceState(null, "", nextUrl);
}

// Build category filter chips from the loaded articles
function renderCategoryChips() {
  const container = document.getElementById("kbCategoryChips");
  if (!container) return;

  const categories = Array.from(
    new Set(allArticles.map((a) => a.category).filter(Boolean))
  );

  if (activeCategory !== "all" && !categories.includes(activeCategory)) {
    activeCategory = "all";
  }

  const chipList = ["all", ...categories];
  container.innerHTML = chipList
    .map((cat) => {
      const label = cat === "all" ? "All" : cat;
      const selected = activeCategory === cat;
      return `<button type="button" class="kb-chip ${selected ? "is-active" : ""}" data-category="${escapeHtml(cat)}" aria-pressed="${selected}">${escapeHtml(label)}</button>`;
    })
    .join("");

  container.querySelectorAll(".kb-chip").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeCategory = btn.getAttribute("data-category") || "all";
      syncUrlState();
      container.querySelectorAll(".kb-chip").forEach((chip) => {
        const isSelected = (chip.getAttribute("data-category") || "all") === activeCategory;
        chip.classList.toggle("is-active", isSelected);
        chip.setAttribute("aria-pressed", String(isSelected));
      });
      renderArticles();
    });
  });
}

// Filter and display article cards, or show empty / no-results states
function renderArticles() {
  const grid = document.getElementById("kbArticlesGrid");
  const emptyEl = document.getElementById("kbEmpty");
  const noResultsEl = document.getElementById("kbNoResults");
  if (!grid || !emptyEl || !noResultsEl) return;

  if (allArticles.length === 0) {
    grid.innerHTML = "";
    emptyEl.hidden = false;
    noResultsEl.hidden = true;
    return;
  }

  emptyEl.hidden = true;
  const term = searchQuery.trim().toLowerCase();

  const filtered = allArticles.filter((article) => {
    const matchesCategory = activeCategory === "all" || article.category === activeCategory;
    if (!matchesCategory) return false;
    if (!term) return true;
    const hay = `${article.title || ""} ${article.summary || ""}`.toLowerCase();
    return hay.includes(term);
  });

  if (filtered.length === 0) {
    grid.innerHTML = "";
    noResultsEl.hidden = false;
    return;
  }

  noResultsEl.hidden = true;
  grid.innerHTML = filtered
    .map(
      (article) => `
        <article class="card kb-card">
          <div class="kb-card-meta">
            <span class="badge">${escapeHtml(article.category || "General")}</span>
            <span class="muted-note mono">${escapeHtml(article.updated || "")}</span>
          </div>
          <h2>${escapeHtml(article.title)}</h2>
          <p>${escapeHtml(article.summary)}</p>
          <a href="/article.html?slug=${encodeURIComponent(article.slug)}" class="kb-card-link">Read article</a>
        </article>
      `
    )
    .join("");
}

function bindSearchInput() {
  const input = document.getElementById("kbSearchInput");
  if (!input) return;

  input.value = searchQuery;
  input.addEventListener("input", () => {
    window.clearTimeout(debounceTimer);
    debounceTimer = window.setTimeout(() => {
      searchQuery = input.value;
      syncUrlState();
      renderArticles();
    }, 180);
  });
}

async function initKnowledgeBase() {
  initScrollReveals();
  readQueryState();
  bindSearchInput();

  try {
    allArticles = await getArticles();
  } catch {
    allArticles = [];
  }

  renderCategoryChips();
  renderArticles();
}

initKnowledgeBase();
