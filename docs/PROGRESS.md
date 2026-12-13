# ARCTERYX build progress

Updated: 2026-12-13. This file tracks the staged admin and launch work. `docs/ADMIN_PANEL_SPEC.md` is not in this repo (the stage prompt treats it as a feature reference from another project; do not copy a foreign file layout).

## Stages

| Stage | Status |
| --- | --- |
| 0 Audit | Done (prior chat; not repeated) |
| 1 Security foundation | Done (tiered rate limits, slowloris timeouts, Turnstile helper, public serializers, nginx/fail2ban/Cloudflare checklist, POST-only audit) |
| 2 Multi-role staff | Done (`roles.json`, grants/denies, effective permissions per request, 403 screen) |
| 3 Unified login + customer accounts | Done (`/login.html`, real accounts in `data/private/accounts.json`, separate cookies/secrets, staff-issued reset codes, mock API removed, `features.accounts` true) |
| 4A Admin UI: Dashboard, Inquiries, Requests | Already in the working tree. Verified 2026-12-13 against the stage prompt and the existing admin tests. Not rebuilt this session. |
| 4B Popups + FAQ manager | Code and `test:admin-popups` are present. Not signed off against the stage prompt. |
| 4C Payments UI | Code and `test:admin-payments` are present. Not signed off against the stage prompt. |
| 5 Plans, pricing, discount, currency | Discount serializer, hover-expand cards, and catalog price fields are present. `test:requests` and `test:admin-catalog` pass. Not signed off. Wood is `placeholder: false` with NPR/INR prices of `1` (see OWNER MUST CONFIRM). |
| 6A Features, Locations, Knowledge Base | Ping endpoint, locations page, and article helpful-vote endpoint are present. Not signed off. |
| 6B FAQ page, Status uptime, Contact | Public FAQ shell exists. `data/faq.json` is a short seed, not 25–30 published questions. No `data/private/uptime.jsonl` self-check. `data/status.json` `updated` is still `[TODO: set by owner]`. |
| 7 Launch cleanup | Not started. Legal `[TODO]` markers, catalog `TODO (6E)` comment, and a one-line `README.md` remain. |

**Next stage to run:** 4B, after the owner replies OK to 4A. On that pass, audit the existing popups/FAQ code against the 4B prompt instead of rebuilding it blindly.

## Decisions already made

- Customer accounts are real. No email verification at launch (no outbound email). Staff-issued one-time reset codes. Turnstile + rate limits. Mock API deleted.
- "My requests" is matched by account email.
- Popup images: multer, max 300 KB, JPG/PNG/WebP, magic-byte check, non-executable folder. Schedules use Asia/Kathmandu.
- `catalog.write` stays one permission.
- Uptime: only real self-check data. "Collecting data" before 7 days. Never fabricate numbers.
- DDoS wording on the site: only "DDoS protection included by our hosting provider" until confirmed in writing. Checklist: `docs/DDOS_AND_CLOUDFLARE_CHECKLIST.md`.
- Discounts: owner sets the selling price. The struck-through regular price must be a real post-offer price. Percent is computed. End date is optional.
- Ping test: show measured best / average / jitter only. Do not adjust the numbers.
- Copy is positive but truthful. Unconfirmed facts stay under OWNER MUST CONFIRM. Legal, refund, and terms content stays accurate.

## 4A notes (already in tree)

- Dashboard: welcome line, stat cards, three recent panels, quick actions, permission-gated API fields, real settings/data health rows, error alert with Retry.
- Welcome text uses the staff **email**. Staff records have no name field.
- Inquiries chips: All, Unread, Read, Replied, plus Closed and Spam (those statuses exist in `lib/messageState.js`). `lib/messageState.js` was not changed.
- Requests chips follow `lib/requestState.js`. There is no `cancelled` status. Cleanup deletes unlinked **rejected** and **expired** requests older than 30/60/90 days or all, after a dry-run count. Linked customer/server/payment requests are skipped.
- Shared toasts (`admin/js/toast.js`) and confirm modal (`admin/js/confirm.js`). No `window.confirm` in admin JS.
- Active popups card reads live popup data because the popups module already exists.

## Known failing tests

None on 2026-12-13. Node v26.5.0. Every `test:*` script in `package.json` passed:

- `test:requests` 12
- `test:contact` 8
- `test:admin` 10
- `test:customer-auth` 7
- `test:admin-pages` 6
- `test:admin-catalog` 15
- `test:admin-requests` 8
- `test:admin-messages` 8
- `test:admin-dashboard` 4
- `test:admin-payments` 6
- `test:admin-servers` 6
- `test:admin-content` 4
- `test:admin-popups` 5
- `test:backup` 3
- `test:admin-roles` 3
- `test:deploy-config` 6

`git` is not on PATH on this machine, so status and recent commits were not read.

## OWNER MUST CONFIRM (open)

- Legal review date for every `public/legal/*.html` "Last updated" line (`legalLastUpdated`).
- Mojang / EULA wording in `public/legal/minecraft-notice.html`.
- Terms sentence stays ("provided as described, no uptime SLA"); the `[TODO: legal review]` tag stays until confirmed.
- Real setup time (home page and `data/faq.json`).
- Geyser / Bedrock support, panel first-login steps, and plugin install method (`public/java-vs-bedrock.html`, `data/articles.json`).
- `settings.json`: registration status vs "Business registration pending", `showPanelLogin`, and the India city name.
- Final plan and add-on prices. Wood is `placeholder: false` and `confirmed: true` but `prices` are NPR `1` and INR `1`, and the note still says "Draft seed plan". Do not treat `1` as a launch price.
- Whether the dashboard should greet staff by email until a name field exists.
