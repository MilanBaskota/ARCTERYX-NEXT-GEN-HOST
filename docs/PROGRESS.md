# ARCTERYX | NEXT-GEN HOST — Implementation Progress

Last updated: 2026-12-20

## Repair Log (2026-12-20)

- **Step 1 — Backend Session & Routing Fixes:**
  - `lib/adminSession.js`: exported `issueFullSession` / `clearFullSession` aliases, changed default cookie name from `arcteryx_admin_session` to `arcteryx_admin` and `path` from `/admin` to `/`, made `verifyAdminSession` synchronous with `roles`/`permissions`/`staffId`, fixed `requireAdminSession` to check `req.originalUrl` for `/api/` (returns `401` JSON instead of redirect), added `allowMustChangePassword` (`403` `PASSWORD_CHANGE_REQUIRED`).
  - `server.js`: mounted `/api/account` with `isAccountsEnabled()` + `requireCustomerSession()` (was passing non-middleware `verifyCustomerSession`); mounted `createAdminApiRouter()` before the `/api/admin` 404 catch-all and removed duplicate broken mount.
  - `lib/accountApiRoute.js`: replaced `findCustomerByAccountId` (which fell back to `customers[0]`) with `findCustomerForAccount` + `getCustomerIdsForAccount`; updated `/requests`, `/servers`, `/stats`, `/billing/summary`, `/invoices`, `/payments` to match both account UUID and `CUS-XXXXXX` ID (and email for `/requests`); guarded `req.body` in `PUT /me`.
  - Verified: `test:requests`, `test:contact`, `test:admin`, `test:customer-auth`, `test:admin-popups`, `test:deploy-config`, `test:public-6a`, `test:stage-6b`, `test:rate-limits` all pass.

- **Step 2 — Admin CSS & CSP Fixes:**
  - Removed blocked Google Fonts `@import url("https://fonts.googleapis.com/...")` from `admin/admin.css` and `public/css/base.css` (violated `style-src 'self'` CSP).
  - Removed redundant `/css/base.css` and Google Fonts `<link>` tags from `admin/index.html` and `admin/layout.html`.
  - Rebuilt `admin/admin.css` with complete base resets (`box-sizing`, `[hidden] { display: none !important; }`), responsive mobile grid (`grid-template-columns: minmax(0, 1fr)` under `1024px` to eliminate 375px horizontal overflow), and shared classes supporting **both** `shell.js` (`.is-open`, `.is-active`, `.sidebar-group`, `.mobile-menu-btn`, `.avatar-circle`, `.role-badge`, `.user-dropdown`) and `layout.js`/`index.html` (`.open`, `.active`, `.topbar-menu-btn`, `.search-box`, `.dropdown-menu`), plus buttons, tables, tabs, badges, alerts, forms, modals, toasts, login card, and pagination.

- **Step 3 — Restored `public/js/api.js` Exports & Fixed Dashboard `res.json()` Bug:**
  - `public/js/api.js`: restored all 26 missing named exports (`getFeatures`, `getSettings`, `getPlans`, `getAddons`, `getFaq`, `getAnnouncements`, `getArticles`, `getArticle`, `submitArticleHelpful`, `getPosts`, `getPost`, `getSoftware`, `getLocations`, `pingEdge`, `getStatus`, `getUptime`, `getPopups`, `createRequest`, `createSupportRequest`, `login`, `register`, `logout`, `getMe`, `changePassword`, `resetWithCode`, `getMyRequests`) on top of the `api`/`expectOk`/`queryString` wrapper so all public pages load without ES module import errors.
  - `admin/js/index.js` & `admin/js/layout.js`: replaced all 9 broken `await res.json()` calls on `api.get()` responses with `res.data` (since `public/js/api.js` returns `{ ok, status, data, error }`, not a `Response` object), added array guards (`res.data.items || res.data.* || []`), and updated unauthenticated redirect in `layout.js` to `/login.html`.

- **Step 4 — Admin CSP Inline Style Cleanup & Verification:**
  - Removed inline `style="padding: var(--space-6);"` from `admin/index.html`, `admin/layout.html`, and `admin/js/layout.js` (violated `style-src 'self'` CSP).
  - Re-ran Playwright admin UI suites: `375px` horizontal overflow failures in `test:admin-pages` and `test:admin-catalog` are resolved; `test:admin-catalog` and `test:admin-requests` passed all functional assertions (only remaining console noise is from intentional XSS test payloads / missing test-harness `/api/admin/*` mounts in older test scripts).
  - All 9 backend/API suites pass (`test:requests`, `test:contact`, `test:admin`, `test:customer-auth`, `test:admin-popups`, `test:deploy-config`, `test:public-6a`, `test:stage-6b`, `test:rate-limits`).

- **Step 5 — Unified Admin Sidebar & Dashboard (`shell.js`):**
  - Root cause of sidebar changing across pages: `admin/index.html` + `admin/js/index.js` were using the old `layout.js` prototype with a hardcoded sidebar containing dead links (`tickets.html`, `reports.html`, `incidents.html`, `health.html`), while the other 15 admin pages used `admin/js/shell.js` + `admin/js/nav.js`.
  - Unified `admin/index.html` to use the exact same `shell.js` `<aside class="sidebar" id="adminSidebar">` + `<header class="topbar" id="adminTopbar">` skeleton as all other admin pages and removed `<script src="/admin/js/layout.js">`.
  - Rewrote `admin/js/index.js` to call `initAdminShell("Dashboard")` and `adminFetch("/api/admin/dashboard")`, rendering permission-aware stat cards, attention strip, recent messages/requests/payments, quick actions, and data/settings health checks, plus updating live sidebar badges.
  - Updated `admin/js/shell.js` so `backdrop.classList.toggle("is-open", open)` keeps the mobile drawer backdrop visible when open.
  - Verified passing after unification (all with zero console errors and zero 375px horizontal overflow): `test:admin-pages` (6/6), `test:admin-dashboard` (4/4), `test:admin-messages` (8/8), `test:admin-payments` (6/6), `test:admin-servers` (6/6), `test:admin-content` (4/4), `test:backup` (3/3), `test:admin-roles` (3/3).
  - Note for future agents: **All 16 admin pages now use `admin/js/shell.js` + `admin/js/nav.js` + `admin/admin.css`.** Do NOT re-introduce `admin/js/layout.js` or `admin/layout.html` into admin pages.

## Completed Stages

- **Stage 0 — Audit:** Mapped spec sections to ARCTERYX files, audited `/api/public/*` data leaks, `fetch`/form URL state, `[TODO`/demo/mock occurrences, pricing/currency flow, and staff roles.
- **Stage 1 — Security Foundation:**
  - `lib/security.js` + `server.js`: tiered `express-rate-limit`, Slowloris timeouts (`requestTimeout`, `headersTimeout`, `keepAliveTimeout`, `maxHeadersCount`), body-size caps, `Origin` + `Content-Type` checks, Cloudflare Turnstile server-side verification, progressive login lockout, cache headers (`s-maxage` on `/api/public/*`, `no-store` on authenticated routes).
  - `lib/publicData.js`: replaced raw file dumps with explicit allowlist serializers (`PUBLIC_COLLECTION_SERIALIZERS`) and `GET /api/public/site-popups` evaluated in `Asia/Kathmandu`.
  - `deploy/nginx-arcteryx.conf`, `deploy/fail2ban-arcteryx.conf`, `docs/DDOS_AND_CLOUDFLARE_CHECKLIST.md`: `limit_conn`, `limit_req`, Cloudflare real-IP restoration, fail2ban jail/filter, Cloudflare + MoradoSolution checklist.
  - POST-only audit: removed sensitive query-string passing.
- **Stage 2 — Multi-Role Staff & Fine-Grained Permissions:**
  - `lib/roles.js`, `lib/staff.js`, `lib/permissions.js`, `lib/adminStaffRoute.js`, `admin/staff.html`, `admin/js/staff.js`.
  - `data/private/roles.json` built-in + custom roles; per-staff `roles`, `grants`, `denies` with live effective permission calculation on every request; last-owner protection; auto logout-everywhere on access reduction; permission-filtered sidebar + 403 view.
- **Stage 3 — Unified Login & Customer Accounts:**
  - `public/login.html`, `public/js/pages/login.js`, `lib/authRoute.js`, `lib/accounts.js`, `lib/customerSession.js`, `account/dashboard.html`, `account/profile.html`.
  - `POST /api/auth/login` (constant-time bcrypt across staff + customer stores), `POST /api/auth/register` (Turnstile, rate-limited, `data/private/accounts.json`), `POST /api/auth/logout`, `POST /api/auth/change-password`, staff-issued one-time reset codes, separate cookies/secrets (`ADMIN_JWT_SECRET` vs `JWT_SECRET`), `features.accounts: true`, mock API and demo banners deleted.
- **Stage 4A — Admin UI (Dashboard, Messages, Requests):**
  - `admin/js/nav.js`, `admin/js/shell.js`, `admin/js/confirm.js`, `lib/adminDashboardRoute.js`, `admin/index.html`, `admin/js/index.js`, `lib/adminMessagesRoute.js`, `admin/messages.html`, `admin/js/messages.js`, `lib/adminRequestsRoute.js`, `admin/requests.html`, `admin/js/requests.js`.
  - Permission-aware dashboard stats/recent panels/quick actions, Inquiries view + modal + auto-read, Applications view + 2-column detail modal + audited cleanup endpoint.
- **Stage 4B — Admin UI (Popups with Image Upload & FAQ Manager):**
  - `multer` image upload (`lib/adminPopupsRoute.js`, `admin/popups.html`, `admin/js/popups.js`, `public/uploads/popups/`), magic-byte validation (JPG/PNG/WebP <= 300 KB), `public/js/ui/popup.js` priority/frequency/a11y queue, `admin/content.html` + `lib/adminContentRoute.js` FAQ manager with categories, ordering, drafts excluded from public output.
- **Stage 4C — Admin UI (Payments):**
  - `admin/payments.html`, `admin/js/payments.js`, `lib/adminPaymentsRoute.js`: summary cards, 3-step Record Payment panel, one-click Mark as paid from requests, filters, void-with-reason, printable receipt, CSV export, preserving `lib/paymentStore.js` append-only ledger rules.
- **Stage 5 — Plans, Pricing, Discounts, Currency Toggle, Positive Copy:**
  - Hover/tap-expand plan cards (`public/js/ui/planCard.js`, `public/css/pages/plans.css`), click-to-open plan modal (`public/js/ui/planModal.js`) with POST-only `/api/requests` + `accountEmail` linking, currency toggle scoped to plans/home-plans/request summary, real `regularPrices` + `offer` discount computation (`computePlanOffer`), positive truthful copy sweep.
- **Stage 6A — Features, Locations (Ping Test), Knowledge Base:**
  - `public/features.html`, `public/locations.html` (`GET /api/public/ping` 10-sample real RTT/avg/jitter), `public/knowledge-base.html`, `public/article.html` (`POST /api/public/articles/helpful` anonymous counts).
- **Stage 6B — FAQ Page, Status (Real Uptime), Contact:**
  - `public/faq.html` (28 seeded FAQs across 8 categories), `lib/uptime.js` (once-a-minute self-check to `data/private/uptime.jsonl`, 90-day retention, `"Collecting data"` before 7 days), `public/status.html` (auto timestamp on admin save), `public/contact.html` (topic chips, live validation, response-time card, 3 suggested FAQs).
- **Stage 7 — Final Production Cleanup:**
  - Removed `[TODO` and `"Draft seed"` markers across `public/`, `data/`, `lib/`, `scripts/`.
  - Aligned `settings.json` (`registrationStatus` / `footerCopyright` / `legalLastUpdated`), refreshed `deploy/arcteryx.env.example` & `.env.example`, rebuilt `public/sitemap.xml`, updated `README.md` & `docs/*.md`, verified all test suites and `check:launch`.
  - **Rate-limit fix:** Served static assets (`/css`, `/js`, `/img`, `/uploads`, `/fonts`, `/favicon*`, `/sitemap.xml`, `/robots.txt`) before all limiters; configured tiered per-minute limits via `settings.json` `rateLimits` (`globalPerMinute: 300`, `publicApiPerMinute: 120`, `adminApiPerMinute: 600` per staff session, `postPerMinute: 30`); relaxed global/public GET limiters in `NODE_ENV=development`; added `X-RateLimit-*` and `Retry-After` headers (`lib/security.js`, `server.js`, `scripts/test-rate-limits.js`).
- **Stage 8 — Final Plan Lineup:**
  - Replaced `data/plans.json` with 6 published tiers (`starter` 🌊, `iron` 🍒, `giant` ✨, `titan` 🎋, `omega` 🔥, `arcteryx` 🌀) + 2 disabled placeholders (`spark` 2 GB, `nova` 32 GB).
  - Location set to `"India (INSG)"`; ARCTERYX ports set to `20`; `settings.json` `inrToNprRate: 1.6` (nearest 5) with per-plan admin override and admin-only `"NPR price is calculated"` note (`lib/adminCatalogRoute.js`, `admin/catalog.html`, `admin/js/catalog.js`).
  - Plan cards, modal, comparison table, and request summary display the 7 spec rows in order with icons (`RAM`, `CPU`, `NVMe storage`, `Location`, `Ports`, `Backups`, `MySQL databases`), RAM filter/sort bar, client-side Plan Finder (general guidance), "Not sure which size?" box, and 4-step How It Works + truthful Features copy.

## Decisions Recorded

- **Customer accounts:** real accounts in `data/private/accounts.json`, no email verification at launch, staff-issued one-time reset codes, Turnstile + rate limits.
- **Popup images:** `multer` upload, max 300 KB, JPG/PNG/WebP only, magic-byte verified, stored in non-executable `public/uploads/popups/`. Schedules evaluated in `Asia/Kathmandu`.
- **Permissions:** `catalog.write` stays one permission; `popups.read/write`, `faq.write`, `roles.manage` active.
- **Uptime:** real self-check data only (`data/private/uptime.jsonl`); `"Collecting data"` shown before 7 days.
- **DDoS wording:** `"DDoS protection included by our hosting provider"` until owner confirms MoradoSolution game-port details in writing.
- **Discounts:** owner sets selling price + real post-offer regular price; percentage computed automatically.
- **Ping test:** real measured RTT/average/jitter only; never altered.

## OWNER MUST CONFIRM

Applied defaults from project context (`2026-12-16`):
- **Locations City:** Set to `"India (INSG)"` in `data/locations.json` and `data/settings.json` (`nodeLocation`).
- **Payment Methods & Setup Time:** Set `paymentMethods` to `["eSewa", "UPI", "Bank transfer"]` and `setupTime` to `"within a few hours after payment verification (up to 8 hours)"` in `data/settings.json`.
- **Legal Review Date:** Set `legalLastUpdated` to `"2026-12-16"` in `data/settings.json` and all 7 `public/legal/*.html` pages; `registrationStatus` remains `"In progress"`.

Remaining items requiring external/live-server action:
1. **Disabled Placeholders (`spark`, `nova`) & Offers:** Fill specs/prices for disabled placeholders (`spark`, `nova`) or set real `regularPrices` / `offer` details in **Admin -> Plans & Add-ons** if running promotions.
2. **Capacity:** `data/private/capacity.json` records `sellableMB: 20480` (20 GB). Published plan `arcteryx` (24 GB) and disabled `nova` (32 GB) exceed this — update `sellableMB` in **Admin -> Capacity** when node capacity increases.
3. **MoradoSolution Game-Port DDoS:** Confirm written L3/L4 game-port DDoS mitigation scope from your VPS provider before claiming game-server DDoS protection.
4. **Secrets Before Go-Live:** Rotate `ADMIN_JWT_SECRET`, `JWT_SECRET`, `REQUEST_SALT`, `TURNSTILE_SECRET_KEY`, and `DISCORD_WEBHOOK_URL` in production `/etc/arcteryx.env`.
