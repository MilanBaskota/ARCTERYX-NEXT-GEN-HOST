/**
 * Order Flow Page Script (account/order.html)
 * Guarded by requireLogin(). Drives the 6-step order stepper, idempotency key lifecycle,
 * live validation, and order creation via api.js.
 */

import { createOrder, getCatalog } from "../api.js";
import { getCurrency, setCurrency } from "../currency.js";
import { renderAddonsStep, renderLocationsStep, renderPlansStep, renderSoftwareStep } from "../ui/orderSteps.js";
import { renderOrderSummary } from "../ui/orderSummary.js";
import { requireLogin } from "../ui/requireLogin.js";

const state = {
  step: 1,
  planId: "",
  billingPeriod: "monthly",
  addons: {},
  softwareId: "",
  version: "",
  serverName: "",
  locationId: "",
  idempotencyKey: crypto.randomUUID(),
};

let catalog = { plans: [], addons: [], software: [], locations: [] };

function resetIdempotencyKey() {
  state.idempotencyKey = crypto.randomUUID();
}

function updateSummary() {
  renderOrderSummary(document.getElementById("orderSummaryBody"), state, catalog);
  if (state.step === 6) {
    renderOrderSummary(document.getElementById("reviewDetails"), state, catalog);
  }
}

function showStep(nextStep) {
  state.step = Math.max(1, Math.min(6, nextStep));
  document.querySelectorAll("[data-step-panel]").forEach((panel) => {
    panel.hidden = Number(panel.getAttribute("data-step-panel")) !== state.step;
  });
  document.querySelectorAll("[data-step-tab]").forEach((tab) => {
    const isCurrent = Number(tab.getAttribute("data-step-tab")) === state.step;
    tab.setAttribute("aria-current", isCurrent ? "step" : "false");
  });
  document.getElementById("stepBackBtn").hidden = state.step === 1;
  document.getElementById("stepNextBtn").hidden = state.step === 6;
  document.getElementById("placeOrderBtn").hidden = state.step !== 6;
  updateSummary();
}

function refreshCatalogSteps() {
  renderPlansStep(state, catalog, (planId) => {
    state.planId = planId;
    resetIdempotencyKey();
    refreshCatalogSteps();
    updateSummary();
  });
  renderAddonsStep(state, catalog, () => {
    resetIdempotencyKey();
    updateSummary();
  });
  renderSoftwareStep(state, catalog, (swId) => {
    state.softwareId = swId;
    resetIdempotencyKey();
    refreshCatalogSteps();
    updateSummary();
  });
  renderLocationsStep(state, catalog, (locId) => {
    state.locationId = locId;
    resetIdempotencyKey();
    updateSummary();
  });
}

async function handlePlaceOrder() {
  const refundCheck = document.getElementById("refundAgreeCheck");
  const refundErr = document.getElementById("refundAgreeError");
  const errBox = document.getElementById("orderErrorBox");
  const errText = document.getElementById("orderErrorText");
  const errStep1Btn = document.getElementById("orderErrorStep1Btn");
  errBox.hidden = true;
  errStep1Btn.hidden = true;

  if (!refundCheck.checked) {
    refundErr.textContent = "Please confirm you have read the refund policy.";
    refundCheck.focus();
    return;
  }
  refundErr.textContent = "";

  const btn = document.getElementById("placeOrderBtn");
  btn.disabled = true;
  btn.textContent = "Placing order...";
  try {
    const addonsPayload = Object.entries(state.addons)
      .filter(([, q]) => q > 0)
      .map(([id, quantity]) => ({ id, quantity }));
    const res = await createOrder(
      {
        planId: state.planId,
        billingPeriod: state.billingPeriod,
        addons: addonsPayload,
        softwareId: state.softwareId,
        version: state.version,
        serverName: state.serverName.trim(),
        locationId: state.locationId,
        currency: getCurrency(),
      },
      state.idempotencyKey
    );
    resetIdempotencyKey();
    window.location.href = `/account/invoice.html?order=${encodeURIComponent(res.order.id)}`;
  } catch (err) {
    if (err.code === "OUT_OF_CAPACITY") {
      errText.textContent = "This plan is sold out right now. Please pick another plan or try again later.";
      errStep1Btn.hidden = false;
    } else if (err.code === "PLAN_UNAVAILABLE") {
      errText.textContent = err.message || "This plan is unavailable. Please pick another plan.";
      errStep1Btn.hidden = false;
    } else {
      errText.textContent = err.message || "Could not place order.";
      if (err.details?.step) showStep(Number(err.details.step));
    }
    errBox.hidden = false;
  } finally {
    btn.disabled = false;
    btn.textContent = "Place order";
  }
}

async function initOrderPage() {
  const user = await requireLogin();
  if (!user) return;

  const params = new URLSearchParams(window.location.search);
  const qCurr = params.get("currency");
  if (qCurr === "INR" || qCurr === "NPR") setCurrency(qCurr);

  catalog = await getCatalog().catch(() => catalog);
  const qPlan = params.get("plan");
  if (qPlan) state.planId = qPlan;

  refreshCatalogSteps();
  showStep(1);

  document.getElementById("billingPeriodSelect").addEventListener("change", (e) => {
    state.billingPeriod = e.target.value;
    resetIdempotencyKey();
    updateSummary();
  });
  document.getElementById("softwareVersionSelect").addEventListener("change", (e) => {
    state.version = e.target.value;
    resetIdempotencyKey();
    updateSummary();
  });
  const nameInput = document.getElementById("serverNameInput");
  const nameErr = document.getElementById("serverNameError");
  nameInput.addEventListener("input", () => {
    state.serverName = nameInput.value.trim();
    const ok = /^[a-zA-Z0-9-]{3,32}$/.test(state.serverName);
    nameErr.textContent = state.serverName && !ok ? "Use 3 to 32 letters, numbers, or hyphens." : "";
    resetIdempotencyKey();
    updateSummary();
  });

  document.querySelectorAll("[data-step-tab]").forEach((tab) => {
    tab.addEventListener("click", () => showStep(Number(tab.getAttribute("data-step-tab"))));
  });
  document.getElementById("stepBackBtn").addEventListener("click", () => showStep(state.step - 1));
  document.getElementById("stepNextBtn").addEventListener("click", () => {
    if (state.step === 4 && !/^[a-zA-Z0-9-]{3,32}$/.test(state.serverName.trim())) {
      nameErr.textContent = "Server name must be 3 to 32 letters, numbers, or hyphens.";
      nameInput.focus();
      return;
    }
    showStep(state.step + 1);
  });
  document.getElementById("orderErrorStep1Btn").addEventListener("click", () => showStep(1));
  document.getElementById("placeOrderBtn").addEventListener("click", handlePlaceOrder);
  document.querySelectorAll(".review-head [data-currency-btn]").forEach((btn) => {
    btn.addEventListener("click", () => setCurrency(btn.getAttribute("data-currency-btn")));
  });
  window.addEventListener("currencychange", () => {
    refreshCatalogSteps();
    updateSummary();
  });
}

initOrderPage();
