/**
 * ARCTERYX | NEXT-GEN HOST — Data Access Layer (API Contract)
 *
 * This module is the ONLY file in the front end allowed to call fetch() for data.
 * Right now, public read functions load seed JSON through the local dev server
 * (/api/public/*). Later, when the Fastify + PostgreSQL + Pterodactyl billing
 * backend is connected, only this file needs to be updated to point at it.
 *
 * API CONTRACT (return shapes):
 *
 * - getFeatures(): Promise<{ trial: boolean, reviews: boolean }>
 * - getSettings(): Promise<{
 *     brandName: string,
 *     tagline: string,
 *     location: string,
 *     nodeLocation: string,
 *     supportPromise: string,
 *     supportHours: string,
 *     email: string,
 *     discordUrl: string,
 *     statusPageUrl: string,
 *     qrCodeImage: string,
 *     socialLinks: Array<{ label: string, url: string, icon?: string }>,
 *     footerCtaText: string,
 *     footerCtaLabel: string,
 *     footerCtaLink: string,
 *     footerCopyright: string,
 *     footerNote: string
 *   }>
 * - getPlans(): Promise<Array<{
 *     id: string,
 *     name: string,
 *     ramGb: number,
 *     vCores: number,
 *     vCoreType: string,
 *     vCoreLabel: string,
 *     storageGb: number,
 *     storageType: string,
 *     backups: number,
 *     prices: { NPR: number | null, INR: number | null },
 *     billingCycle: "monthly" | "quarterly" | "annual",
 *     placeholder: boolean,
 *     confirmed: boolean,
 *     notes?: string
 *   }>>
 * - getAddons(): Promise<Array<{
 *     id: string,
 *     category: string,
 *     name: string,
 *     unit: string,
 *     prices: { NPR: number | null, INR: number | null },
 *     placeholder: boolean,
 *     confirmed: boolean
 *   }>>
 * - getAnnouncements(): Promise<Array<{
 *     id: string,
 *     title: string,
 *     body: string,
 *     severity?: "info" | "warning" | "maintenance",
 *     publishedAt: string
 *   }>>
 * - getFaq(): Promise<Array<{
 *     id: string,
 *     category: string,
 *     question: string,
 *     answer: string
 *   }>>
 * - getArticles(): Promise<Array<{
 *     id: string,
 *     slug: string,
 *     category: string,
 *     title: string,
 *     summary: string,
 *     body: string,
 *     updatedAt: string
 *   }>>
 * - getPopups(): Promise<Array<{
 *     id: string,
 *     tag?: string,
 *     title: string,
 *     message: string,
 *     image?: string,
 *     ctaLabel?: string,
 *     ctaLink?: string,
 *     frequency?: "everyLoad" | "oncePerSession" | "oncePerDay"
 *   }>>
 * - getSoftware(): Promise<Array<{
 *     id: string,
 *     name: string,
 *     edition: "java" | "bedrock",
 *     supportsPlugins: boolean,
 *     supportsMods: boolean,
 *     versions: string[],
 *     note?: string
 *   }>>
 * - getLocations(): Promise<Array<{
 *     id: string,
 *     cityCountry: string,
 *     note: string
 *   }>>
 * - createOrder(payload: {
 *     planId: string,
 *     addonIds?: string[],
 *     software: string,
 *     version: string,
 *     serverName: string,
 *     region: string,
 *     currency: "NPR" | "INR",
 *     couponCode?: string
 *   }): Promise<{ orderId: string, invoiceId: string, referenceCode: string, status: string }>
 * - listInvoices(): Promise<Array<{
 *     id: string,
 *     referenceCode: string,
 *     currency: "NPR" | "INR",
 *     amount: number,
 *     status: "unpaid" | "pending_verification" | "paid" | "cancelled",
 *     dueAt: string,
 *     createdAt: string
 *   }>>
 * - submitPaymentProof(invoiceId: string, payload: FormData | { referenceText: string }): Promise<{
 *     invoiceId: string,
 *     status: "pending_verification"
 *   }>
 */

const API_BASE = "";

async function requestJson(path, options = {}) {
  const res = await fetch(`${API_BASE}${path}`, {
    credentials: "same-origin",
    ...options,
  });

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const err = new Error(body.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.body = body;
    throw err;
  }

  return res.json();
}

export async function getFeatures() {
  const data = await requestJson("/api/public/features");
  return {
    trial: Boolean(data && data.trial),
    reviews: Boolean(data && data.reviews),
  };
}

export async function getSettings() {
  return requestJson("/api/public/settings");
}

export async function getPlans() {
  const data = await requestJson("/api/public/plans");
  return Array.isArray(data) ? data : [];
}

export async function getAddons() {
  const data = await requestJson("/api/public/addons");
  return Array.isArray(data) ? data : [];
}

export async function getAnnouncements() {
  const data = await requestJson("/api/public/announcements");
  return Array.isArray(data) ? data : [];
}

export async function getFaq() {
  const data = await requestJson("/api/public/faq");
  return Array.isArray(data) ? data : [];
}

export async function getArticles() {
  const data = await requestJson("/api/public/articles");
  return Array.isArray(data) ? data : [];
}

export async function getArticleBySlug(slug) {
  const articles = await getArticles();
  return articles.find((item) => item.slug === slug) || null;
}

export async function getPopups() {
  const data = await requestJson("/api/public/popups");
  return Array.isArray(data) ? data : [];
}

export async function getSoftware() {
  const data = await requestJson("/api/public/software");
  return Array.isArray(data) ? data : [];
}

export async function getLocations() {
  const data = await requestJson("/api/public/locations");
  return Array.isArray(data) ? data : [];
}

export async function createOrder(payload) {
  return requestJson("/api/orders", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export async function listInvoices() {
  const data = await requestJson("/api/invoices");
  return Array.isArray(data) ? data : [];
}

export async function submitPaymentProof(invoiceId, payload) {
  const isFormData = typeof FormData !== "undefined" && payload instanceof FormData;
  return requestJson(`/api/invoices/${encodeURIComponent(invoiceId)}/payment-proof`, {
    method: "POST",
    headers: isFormData ? undefined : { "Content-Type": "application/json" },
    body: isFormData ? payload : JSON.stringify(payload),
  });
}
