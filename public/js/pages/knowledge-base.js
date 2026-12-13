import { getArticles } from "../api.js";
import { escapeHtml } from "../ui/escape.js";
import { initScrollReveals } from "../ui/scroll-reveal.js";

let allArticles = [];
let activeCategory = "All";
let searchTerm = "";

function estimateReadMinutes(article) {
  const blocks = Array.isArray(article?.blocks) ? article.blocks : [];
  let words = String(article?.summary || "").split(/\s+/).filter(Boolean).length;
  for (const b of blocks) {
    if (b?.text) words += String(b.text).split(/\s+/).filter(Boolean).length;
    if (Array.isArray(b?.items)) words += b.items.join(" ").split(/\s+/).filter(Boolean).length;
  }
  return Math.max(1, Math.ceil(words / 180));
}

function renderCardHtml(article) {
  const mins = estimateReadMinutes(article);
  return `
    <article class="card kb-card">
      <div class="kb-card-top">
        <span class="badge">${escapeHtml(article.category || "General")}</span>
        <span class="muted-note">${mins} min read</span>
      </div>
      <h3>${escapeHtml(article.title)}</h3>
      <p>${escapeHtml(article.summary || "")}</p>
      <a href="/article.html?slug=${encodeURIComponent(article.slug)}" class="kb-card-link">Read article &rarr;</a>
    </article>
  `;
}

function renderCategoryCardsAndChips() {
  const counts = new Map();
  allArticles.forEach((a) => {
    const cat = a.category || "General";
    counts.set(cat, (counts.get(cat) || 0) + 1);
  });

  const cardsEl = document.getElementById("kbCategoryCards");
  if (cardsEl) {
    cardsEl.innerHTML = Array.from(counts.entries())
      .map(
        ([cat, count]) => `
        <button type="button" class="card kb-cat-card${activeCategory === cat ? " is-active" : ""}" data-kb-cat="${escapeHtml(cat)}">
          <strong>${escapeHtml(cat)}</strong>
          <span class="muted-note">${count} guide${count === 1 ? "" : "s"}</span>
        </button>
      `
      )
      .join("");
    cardsEl.querySelectorAll("[data-kb-cat]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeCategory = btn.getAttribute("data-kb-cat");
        renderCategoryCardsAndChips();
        renderArticles();
      });
    });
  }

  const chipsEl = document.getElementById("kbCategoryChips");
  if (chipsEl) {
    const cats = ["All", ...Array.from(counts.keys())];
    chipsEl.innerHTML = cats
      .map(
        (cat) => `
        <button type="button" class="kb-chip${activeCategory === cat ? " is-active" : ""}" data-kb-chip="${escapeHtml(cat)}">
          ${escapeHtml(cat)}
        </button>
      `
      )
      .join("");
    chipsEl.querySelectorAll("[data-kb-chip]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeCategory = btn.getAttribute("data-kb-chip");
        renderCategoryCardsAndChips();
        renderArticles();
      });
    });
  }
}

function renderPopularRow() {
  const rowEl = document.getElementById("kbPopularRow");
  const wrapEl = document.getElementById("kbHighlightsWrap");
  if (!rowEl || !wrapEl) return;
  const popular = allArticles.slice(0, 3);
  wrapEl.hidden = popular.length === 0 || Boolean(searchTerm) || activeCategory !== "All";
  rowEl.innerHTML = popular.map(renderCardHtml).join("");
}

function renderArticles() {
  const grid = document.getElementById("kbArticlesGrid");
  const empty = document.getElementById("kbEmpty");
  const noResults = document.getElementById("kbNoResults");
  if (!grid || !empty || !noResults) return;

  renderPopularRow();

  if (allArticles.length === 0) {
    grid.innerHTML = "";
    empty.hidden = false;
    noResults.hidden = true;
    return;
  }

  empty.hidden = true;
  const q = searchTerm.toLowerCase();
  const filtered = allArticles.filter((a) => {
    if (activeCategory !== "All" && (a.category || "General") !== activeCategory) return false;
    if (q) {
      const hay = `${a.title || ""} ${a.summary || ""} ${a.category || ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  noResults.hidden = filtered.length > 0;
  grid.innerHTML = filtered.map(renderCardHtml).join("");
}

async function init() {
  initScrollReveals();
  const params = new URLSearchParams(window.location.search);
  const catParam = params.get("category");
  if (catParam) activeCategory = catParam;

  try {
    allArticles = await getArticles();
  } catch {
    allArticles = [];
  }

  renderCategoryCardsAndChips();
  renderArticles();

  const searchInput = document.getElementById("kbSearchInput");
  searchInput?.addEventListener("input", () => {
    searchTerm = searchInput.value.trim();
    renderArticles();
  });
}

init();
