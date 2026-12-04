/**
 * Shared Password Input Helper
 * Binds show/hide toggle button and live strength hint for >= 10 char passwords.
 */

export const MIN_PASSWORD_LEN = 10;

export function bindPasswordField(inputId, toggleId, hintId) {
  const input = document.getElementById(inputId);
  const toggle = document.getElementById(toggleId);
  const hint = document.getElementById(hintId);
  if (!input) return;

  if (toggle) {
    toggle.addEventListener("click", () => {
      const show = input.type === "password";
      input.type = show ? "text" : "password";
      toggle.textContent = show ? "Hide" : "Show";
      toggle.setAttribute("aria-pressed", String(show));
    });
  }

  if (hint) {
    input.addEventListener("input", () => {
      const len = input.value.length;
      if (len === 0) hint.textContent = `At least ${MIN_PASSWORD_LEN} characters required.`;
      else if (len < MIN_PASSWORD_LEN) hint.textContent = `${MIN_PASSWORD_LEN - len} more character(s) needed.`;
      else if (len >= 14 && /[0-9]/.test(input.value) && /[^a-zA-Z0-9]/.test(input.value)) {
        hint.textContent = "Strength: Strong";
      } else {
        hint.textContent = "Strength: Good (meets minimum length)";
      }
    });
  }
}
