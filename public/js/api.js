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
 *     companyLegalName: string,
 *     registrationStatus: string,
 *     legalReviewed: boolean,
 *     turnstileSiteKey: string,
 *     siteUrl: string,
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
 *     title: string,
 *     category: string,
 *     summary: string,
 *     updated: string,
 *     blocks: Array<{ type: "p"|"h2"|"ul"|"ol"|"code"|"note", text?: string, items?: string[] }>
 *   }>>
 * - getArticle(slug: string): Promise<object | null>
 * - getPosts(): Promise<Array<{
 *     id: string,
 *     slug: string,
 *     title: string,
 *     date: string,
 *     summary: string,
 *     blocks: Array<{ type: "p"|"h2"|"ul"|"ol"|"code"|"note", text?: string, items?: string[] }>
 *   }>>
 * - getPost(slug: string): Promise<object | null>
 * - getStatus(): Promise<{
 *     updated: string,
 *     components: Array<{ id: string, name: string, state: "operational"|"degraded"|"outage"|"maintenance" }>,
 *     incidents: Array<{ id: string, title: string, state: string, startedAt: string, resolvedAt: string|null, updates: Array<{ at: string, text: string }> }>,
 *     maintenance: Array<{ id: string, title: string, startsAt: string, endsAt: string, note: string }>
 *   }>
 * - createSupportRequest(payload: {
 *     name: string,
 *     email: string,
 *     category: string,
 *     serverName?: string,
 *     message: string,
 *     cfTurnstileToken?: string
 *   }): Promise<{ ok: boolean, reference?: string, error?: string }>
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
    credentials: "include",
    ...options,
  });

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const errObj = body && typeof body.error === "object" && body.error !== null ? body.error : null;
    const message = errObj?.message || (typeof body.error === "string" ? body.error : "") || `Request failed (${res.status})`;
    const err = new Error(message);
    err.code = errObj?.code || "UNKNOWN_ERROR";
    err.status = res.status;
    err.details = errObj || body;
    throw err;
  }

  return res.json();
}

export async function getDemoStatus() {
  try {
    const data = await requestJson("/api/public/mock-status");
    return Boolean(data && data.demoMode);
  } catch {
    return false;
  }
}

export async function getFeatures() {
  const data = await requestJson("/api/public/features");
  return {
    trial: Boolean(data && data.trial),
    reviews: Boolean(data && data.reviews),
    accounts: Boolean(data && data.accounts),
    requests: Boolean(data && data.requests),
    contact: Boolean(data && data.contact),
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

export async function getArticle(slug) {
  const articles = await getArticles();
  return articles.find((item) => item.slug === slug) || null;
}

export async function getArticleBySlug(slug) {
  return getArticle(slug);
}

export async function getPosts() {
  const data = await requestJson("/api/public/posts");
  return Array.isArray(data) ? data : [];
}

export async function getPost(slug) {
  const posts = await getPosts();
  return posts.find((item) => item.slug === slug) || null;
}

export async function getStatus() {
  return requestJson("/api/public/status");
}

export async function createSupportRequest(payload) {
  return requestJson("/api/contact", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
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

// --- Auth API ---

export async function register(payload) {
  return requestJson("/api/auth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export async function verifyEmail(token) {
  return requestJson("/api/auth/verify-email", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token }),
  });
}

export async function resendVerification(email) {
  return requestJson("/api/auth/resend-verification", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email }),
  });
}

export async function login(payload) {
  return requestJson("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export async function logout() {
  return requestJson("/api/auth/logout", {
    method: "POST",
  });
}

export async function getMe() {
  return requestJson("/api/auth/me");
}

export async function forgotPassword(email) {
  return requestJson("/api/auth/forgot", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email }),
  });
}

export async function resetPassword(payload) {
  return requestJson("/api/auth/reset", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export async function changePassword(payload) {
  return requestJson("/api/auth/change-password", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

// --- Catalog, Orders & Provisioning API ---

export async function getCatalog() {
  return requestJson("/api/catalog");
}

export async function createOrder(payload, idempotencyKey) {
  const headers = { "Content-Type": "application/json" };
  if (idempotencyKey) {
    headers["Idempotency-Key"] = idempotencyKey;
  }
  return requestJson("/api/orders", {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });
}

export async function getOrder(id) {
  return requestJson(`/api/orders/${encodeURIComponent(id)}`);
}

export async function getServerStatus(id) {
  return requestJson(`/api/servers/${encodeURIComponent(id)}/status`);
}

export async function markDemoServerPaid(serverId) {
  return requestJson(`/api/mock/servers/${encodeURIComponent(serverId)}/mark-paid`, {
    method: "POST",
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

// --- Early-Access Server Requests ---

export async function createRequest(payload) {
  return requestJson("/api/requests", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}
