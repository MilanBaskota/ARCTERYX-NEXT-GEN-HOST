/**
 * Blog List Page Script (blog.html)
 * Loads posts via api.js, sorts newest first, and shows "No posts yet" when empty.
 */

import { getPosts } from "../api.js";
import { escapeHtml } from "../ui/escape.js";
import { initScrollReveals } from "../ui/scroll-reveal.js";

function renderPosts(posts) {
  const grid = document.getElementById("blogPostsGrid");
  const empty = document.getElementById("blogEmpty");
  if (!grid || !empty) return;

  if (!Array.isArray(posts) || posts.length === 0) {
    grid.innerHTML = "";
    empty.hidden = false;
    return;
  }

  empty.hidden = true;
  const sorted = [...posts].sort((a, b) =>
    String(b.date || "").localeCompare(String(a.date || ""))
  );

  grid.innerHTML = sorted
    .map(
      (post) => `
        <article class="card blog-card">
          <p class="muted-note mono">${escapeHtml(post.date || "")}</p>
          <h2>${escapeHtml(post.title)}</h2>
          <p>${escapeHtml(post.summary || "")}</p>
          <a href="/post.html?slug=${encodeURIComponent(post.slug)}" class="blog-card-link">Read post</a>
        </article>
      `
    )
    .join("");
}

async function initBlogPage() {
  initScrollReveals();

  try {
    const posts = await getPosts();
    renderPosts(posts);
  } catch {
    renderPosts([]);
  }
}

initBlogPage();
