import { getArticle, getArticles, submitArticleHelpful } from "../api.js";
import { renderContentBlocks } from "../ui/blocks.js";
import { escapeHtml } from "../ui/escape.js";
import { initScrollReveals } from "../ui/scroll-reveal.js";

function estimateReadMinutes(article) {
  const blocks = Array.isArray(article?.blocks) ? article.blocks : [];
  let words = String(article?.summary || "").split(/\s+/).filter(Boolean).length;
  for (const b of blocks) {
    if (b?.text) words += String(b.text).split(/\s+/).filter(Boolean).length;
    if (Array.isArray(b?.items)) words += b.items.join(" ").split(/\s+/).filter(Boolean).length;
  }
  return Math.max(1, Math.ceil(words / 180));
}

async function initArticlePage() {
  initScrollReveals();
  const params = new URLSearchParams(window.location.search);
  const slug = params.get("slug") || "";

  const bodyWrap = document.getElementById("articleBodyWrap");
  const notFound = document.getElementById("articleNotFound");

  let article = null;
  let allArticles = [];
  try {
    [article, allArticles] = await Promise.all([getArticle(slug), getArticles()]);
  } catch {
    article = null;
  }

  if (!article) {
    if (bodyWrap) bodyWrap.hidden = true;
    if (notFound) notFound.hidden = false;
    return;
  }

  document.title = `${article.title} — ARCTERYX | NEXT-GEN HOST`;
  document.getElementById("articleCategory").textContent = article.category || "General";
  document.getElementById("articleUpdated").textContent = `${estimateReadMinutes(article)} min read · Updated ${article.updated || ""}`;
  document.getElementById("articleTitle").textContent = article.title;
  document.getElementById("articleSummary").textContent = article.summary || "";
  renderContentBlocks(document.getElementById("articleBlocks"), article.blocks || []);

  // Related articles (same category or other guides)
  const relatedWrap = document.getElementById("relatedArticlesWrap");
  const relatedGrid = document.getElementById("relatedArticlesGrid");
  if (relatedWrap && relatedGrid) {
    const related = allArticles
      .filter((a) => a && a.slug !== article.slug)
      .sort((a, b) => (a.category === article.category ? -1 : 1) - (b.category === article.category ? -1 : 1))
      .slice(0, 3);
    if (related.length > 0) {
      relatedGrid.innerHTML = related
        .map(
          (r) => `
          <a href="/article.html?slug=${encodeURIComponent(r.slug)}" class="card related-article-card">
            <span class="badge">${escapeHtml(r.category || "General")}</span>
            <h3>${escapeHtml(r.title)}</h3>
          </a>
        `
        )
        .join("");
      relatedWrap.hidden = false;
    }
  }

  // "Was this helpful?" POST feedback
  const buttonsWrap = document.getElementById("helpfulButtons");
  const thanksEl = document.getElementById("helpfulThanks");
  buttonsWrap?.querySelectorAll("[data-helpful]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const isYes = btn.getAttribute("data-helpful") === "yes";
      buttonsWrap.querySelectorAll("button").forEach((b) => { b.disabled = true; });
      try {
        await submitArticleHelpful(article.slug, isYes);
      } catch {
        // Non-fatal
      }
      if (thanksEl) thanksEl.hidden = false;
    });
  });

  if (bodyWrap) bodyWrap.hidden = false;
  if (notFound) notFound.hidden = true;
}

initArticlePage();
