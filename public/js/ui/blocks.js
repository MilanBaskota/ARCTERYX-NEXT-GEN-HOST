/**
 * Safe Structured Content Block Renderer
 * Renders article/post blocks ({ type: "p"|"h2"|"ul"|"ol"|"code"|"note", text|items })
 * using escapeHtml() so raw HTML/scripts inside data are never executed.
 */

import { escapeHtml } from "./escape.js";

export function renderContentBlocks(container, blocks) {
  if (!container) return;
  if (!Array.isArray(blocks) || blocks.length === 0) {
    container.innerHTML = "";
    return;
  }

  container.innerHTML = blocks
    .map((block) => {
      if (!block || typeof block !== "object") return "";
      const type = block.type;

      if (type === "h2") {
        return `<h2>${escapeHtml(block.text)}</h2>`;
      }
      if (type === "p") {
        return `<p>${escapeHtml(block.text)}</p>`;
      }
      if (type === "code") {
        return `<pre class="doc-code"><code>${escapeHtml(block.text)}</code></pre>`;
      }
      if (type === "note") {
        return `<div class="callout doc-note"><p>${escapeHtml(block.text)}</p></div>`;
      }
      if (type === "ul" || type === "ol") {
        const items = Array.isArray(block.items) ? block.items : [];
        const tag = type === "ol" ? "ol" : "ul";
        return `<${tag} class="doc-list">${items.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</${tag}>`;
      }
      return "";
    })
    .join("");
}
