/**
 * Shared accessible confirmation modal (replaces window.confirm, CSP-safe).
 */

export function confirmModal({
  title = "Confirm action",
  message = "Are you sure?",
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  danger = false,
} = {}) {
  return new Promise((resolve) => {
    let backdrop = document.getElementById("sharedConfirmBackdrop");
    if (backdrop) backdrop.remove();

    backdrop = document.createElement("div");
    backdrop.id = "sharedConfirmBackdrop";
    backdrop.className = "admin-modal-backdrop";

    const dialog = document.createElement("div");
    dialog.className = "admin-modal admin-modal--sm";
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("aria-labelledby", "sharedConfirmTitle");

    const head = document.createElement("div");
    head.className = "admin-modal-head";
    const h2 = document.createElement("h2");
    h2.id = "sharedConfirmTitle";
    h2.textContent = title;
    head.appendChild(h2);

    const body = document.createElement("div");
    body.className = "admin-modal-body";
    const p = document.createElement("p");
    p.textContent = message;
    body.appendChild(p);

    const foot = document.createElement("div");
    foot.className = "admin-modal-foot";
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-secondary btn-sm";
    cancelBtn.textContent = cancelLabel;

    const okBtn = document.createElement("button");
    okBtn.type = "button";
    okBtn.className = danger ? "btn btn-danger btn-sm" : "btn btn-primary btn-sm";
    okBtn.textContent = confirmLabel;

    foot.appendChild(cancelBtn);
    foot.appendChild(okBtn);
    dialog.appendChild(head);
    dialog.appendChild(body);
    dialog.appendChild(foot);
    backdrop.appendChild(dialog);
    document.body.appendChild(backdrop);

    const prevFocus = document.activeElement;

    function cleanup(result) {
      document.removeEventListener("keydown", onKeyDown);
      backdrop.remove();
      if (prevFocus && typeof prevFocus.focus === "function") {
        prevFocus.focus();
      }
      resolve(result);
    }

    function onKeyDown(e) {
      if (e.key === "Escape") {
        e.preventDefault();
        cleanup(false);
      }
    }

    cancelBtn.addEventListener("click", () => cleanup(false));
    okBtn.addEventListener("click", () => cleanup(true));
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) cleanup(false);
    });
    document.addEventListener("keydown", onKeyDown);
    okBtn.focus();
  });
}
