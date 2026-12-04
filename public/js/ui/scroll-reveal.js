/**
 * Scroll-Triggered Reveal Helper
 * Ported from SMART-Website public/script.js initScrollReveals() pattern.
 */

let revealObserver = null;

const DEFAULT_SELECTORS = [
  ".reveal-on-scroll",
  "[data-reveal]",
];

export function initScrollReveals(selectors = DEFAULT_SELECTORS) {
  const prefersReducedMotion =
    window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const elements = document.querySelectorAll(selectors.join(","));
  if (prefersReducedMotion) {
    elements.forEach((el) => el.classList.add("is-visible"));
    return;
  }

  if (!revealObserver && "IntersectionObserver" in window) {
    revealObserver = new IntersectionObserver(
      (entries, observer) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.08, rootMargin: "0px 0px -24px 0px" }
    );
  }

  elements.forEach((el) => {
    if (!el.classList.contains("reveal-on-scroll")) {
      el.classList.add("reveal-on-scroll");
    }
    if (revealObserver && !el.classList.contains("is-visible")) {
      revealObserver.observe(el);
    } else if (!revealObserver) {
      el.classList.add("is-visible");
    }
  });
}
