/**
 * 404 Page Script (404.html)
 * Triggers the one-shot void block drop scene unless reduced motion is set.
 */

import { initScrollReveals } from "../ui/scroll-reveal.js";

initScrollReveals();

const svg = document.getElementById("voidSvg");
if (svg) {
  const reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduced) {
    svg.classList.add("is-ready");
  } else {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => svg.classList.add("is-ready"));
    });
  }
}
