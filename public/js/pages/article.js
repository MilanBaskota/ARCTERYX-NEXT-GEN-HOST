/**
 * Single Article Page Script (article.html)
 * Reads ?slug= from the URL, loads the article via api.js, renders safe escaped blocks,
 * updates document title/description, and handles the local helpfulness prompt.
 */

import { getArticle } from "../api.js";
import { renderContentBlocks } from "../ui/blocks.js";
import { initScrollReveals } from "../ui/scroll-reveal.js";

function updatePageMeta(article) {
  document.title = `${article.title} — Knowledge Base — ARCTERYX | NEXT-GEN HOST`;
  const desc = document.querySelector('meta[name="description"]');
  if (desc && article.summary) {
    desc.setAttribute("content", article.summary);
  }
}

// Show a thank-you note when either helpful button is clicked (no network or storage)
function bindHelpfulButtons() {
  const group = document.getElementById("helpfulButtons");
  const thanks = document.getElementById("helpfulThanks");
  if (!group || !thanks) return;

  group.querySelectorAll("[data-helpful]").forEach((btn) => {
    btn.addEventListener("click", () => {
      group.hidden = true;
      thanks.hidden = false;
    });
  });
}

async function initArticlePage() {
  initScrollReveals();
  bindHelpfulButtons();

  const params = new URLSearchParams(window.location.search);
  const slug = (params.get("slug") || "").trim();

  const bodyWrap = document.getElementById("articleBodyWrap");
  const notFound = document.getElementById("articleNotFound");
  if (!bodyWrap || !notFound) return;

  if (!slug) {
    notFound.hidden = false;
    return;
  }

  let article = null;
  try {
    article = await getArticle(slug);
  } catch {
    article = null;
  }

  if (!article) {
    document.title = "Article Not Found — ARCTERYX | NEXT-GEN HOST";
    notFound.hidden = false;
    return;
  }

  updatePageMeta(article);
  document.getElementById("articleCategory").textContent = article.category || "General";
  document.getElementById("articleUpdated").textContent = article.updated ? `Updated ${article.updated}` : "";
  document.getElementById("articleTitle").textContent = article.title;
  document.getElementById("articleSummary").textContent = article.summary || "";
  renderContentBlocks(document.getElementById("articleBlocks"), article.blocks);

  bodyWrap.hidden = false;
}

initArticlePage();
