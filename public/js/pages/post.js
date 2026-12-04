/**
 * Single Blog Post Page Script (post.html)
 * Loads one post by ?slug= via api.js and renders structured blocks safely.
 */

import { getPost } from "../api.js";
import { renderContentBlocks } from "../ui/blocks.js";
import { initScrollReveals } from "../ui/scroll-reveal.js";

function updatePageMeta(post) {
  document.title = `${post.title} — Blog — ARCTERYX | NEXT-GEN HOST`;
  const desc = document.querySelector('meta[name="description"]');
  if (desc && post.summary) {
    desc.setAttribute("content", post.summary);
  }
}

async function initPostPage() {
  initScrollReveals();

  const params = new URLSearchParams(window.location.search);
  const slug = (params.get("slug") || "").trim();

  const bodyWrap = document.getElementById("postBodyWrap");
  const notFound = document.getElementById("postNotFound");
  if (!bodyWrap || !notFound) return;

  if (!slug) {
    notFound.hidden = false;
    return;
  }

  let post = null;
  try {
    post = await getPost(slug);
  } catch {
    post = null;
  }

  if (!post) {
    document.title = "Post Not Found — ARCTERYX | NEXT-GEN HOST";
    notFound.hidden = false;
    return;
  }

  updatePageMeta(post);
  document.getElementById("postDate").textContent = post.date || "";
  document.getElementById("postTitle").textContent = post.title;
  document.getElementById("postSummary").textContent = post.summary || "";
  renderContentBlocks(document.getElementById("postBlocks"), post.blocks);

  bodyWrap.hidden = false;
}

initPostPage();
