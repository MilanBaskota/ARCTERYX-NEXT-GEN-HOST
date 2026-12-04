/**
 * Invoice Stub Page Script (account/invoice.html)
 * Protected by requireLogin(). Shows the order id, server-confirmed total, and link to provisioning.
 */

import { getOrder } from "../api.js";
import { requireLogin } from "../ui/requireLogin.js";
import { initScrollReveals } from "../ui/scroll-reveal.js";

async function initInvoiceStub() {
  const user = await requireLogin();
  if (!user) return;
  initScrollReveals();

  const orderId = new URLSearchParams(window.location.search).get("order") || "";
  document.getElementById("invoiceOrderId").textContent = orderId || "Not specified";
  if (!orderId) return;

  try {
    const res = await getOrder(orderId);
    const order = res?.order;
    if (!order) return;

    const totalLine = document.getElementById("invoiceTotalLine");
    const totalVal = document.getElementById("invoiceTotalValue");
    totalVal.textContent = `${order.currency} ${Number(order.estimatedTotal).toLocaleString("en-IN")}`;
    totalLine.hidden = false;

    const provLink = document.getElementById("invoiceProvisionLink");
    provLink.href = `/account/provisioning.html?server=${encodeURIComponent(order.serverId)}`;
    provLink.hidden = false;
  } catch {
    // Keep order ID visible even if order lookup fails
  }
}

initInvoiceStub();
