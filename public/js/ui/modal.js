/**
 * Modal Dialog Helper
 * Ported from SMART-Website admin.js openModal / closeModal pattern.
 */

let boundDelegatedHandlers = false;

export function openModal(id) {
  const overlay = document.getElementById(id);
  if (overlay) {
    overlay.classList.add("open");
    overlay.setAttribute("aria-hidden", "false");
  }
}

export function closeModal(id) {
  const overlay = document.getElementById(id);
  if (overlay) {
    overlay.classList.remove("open");
    overlay.setAttribute("aria-hidden", "true");
  }
}

export function initModals() {
  if (boundDelegatedHandlers) return;
  boundDelegatedHandlers = true;

  document.addEventListener("click", (e) => {
    if (e.target.classList && e.target.classList.contains("modal-overlay")) {
      e.target.classList.remove("open");
      e.target.setAttribute("aria-hidden", "true");
      return;
    }

    const closeBtn = e.target.closest("[data-close-modal]");
    if (closeBtn) {
      const overlay = closeBtn.closest(".modal-overlay");
      if (overlay) {
        overlay.classList.remove("open");
        overlay.setAttribute("aria-hidden", "true");
      }
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      document.querySelectorAll(".modal-overlay.open").forEach((overlay) => {
        overlay.classList.remove("open");
        overlay.setAttribute("aria-hidden", "true");
      });
    }
  });
}
