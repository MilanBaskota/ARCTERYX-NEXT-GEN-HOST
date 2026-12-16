# ARCTERYX | NEXT-GEN HOST — Implementation Progress

Last updated: 2026-12-13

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

1. **Disabled Placeholders & Offers:** Fill specs/prices for disabled placeholders (`spark`, `nova`) and set real `regularPrices` / `offer` details in **Admin -> Plans & Add-ons** if running promotions.
2. **Capacity Exceeded Warning:** `data/private/capacity.json` currently records `sellableMB: 20480` (20 GB). Published plan `arcteryx` (24 GB = 24,576 MB) and disabled placeholder `nova` (32 GB = 32,768 MB) exceed this recorded VPS capacity — update `sellableMB` in **Admin -> Capacity** when capacity is expanded.
3. **Payment Methods & Setup Time:** Populate `paymentMethods` and `setupTime` in `data/settings.json` (currently empty) so How It Works displays exact payment channels and setup duration.
4. **Locations City:** Confirm the Indian city name for `data/locations.json` (currently `"India"`).
5. **Business Registration & Legal Review:** Confirm whether business registration is `"In progress"` or `"Registered"` (`data/settings.json`), set `legalLastUpdated` review date, confirm Mojang EULA wording (`public/legal/minecraft-notice.html`), and legal review of `public/legal/terms.html`.
6. **Geyser / Bedrock & Panel Steps:** Confirm Geyser cross-play support (`public/java-vs-bedrock.html`) and any specific Pterodactyl first-login/plugin upload notes (`data/articles.json`).
7. **MoradoSolution Game-Port DDoS:** Confirm written L3/L4 game-port DDoS mitigation scope from your VPS provider before claiming game-server DDoS protection.
8. **Secrets Before Go-Live:** Rotate `ADMIN_JWT_SECRET`, `JWT_SECRET`, `REQUEST_SALT`, `TURNSTILE_SECRET_KEY`, and `DISCORD_WEBHOOK_URL` in production `.env`.
