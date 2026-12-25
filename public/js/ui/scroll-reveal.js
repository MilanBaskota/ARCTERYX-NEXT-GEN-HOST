/**
 * Scroll-Reveal compatibility helper.
 * Generic section fade-ups were intentionally removed so animations
 * only respond to the visitor or explain something.
 */

export function initScrollReveals(selectors = [".reveal-on-scroll", "[data-reveal]"]) {
  const elements = document.querySelectorAll(selectors.join(","));
  elements.forEach((el) => el.classList.add("is-visible"));
}
