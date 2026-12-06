# ARCTERYX Admin & Launch Build Progress

## STEP 0 Summary
- Existing modules: `lib/requestState.js`, `lib/adminRequestsRoute.js`, `lib/permissions.js`, `lib/audit.js`, `lib/adminCatalogRoute.js`, `admin/js/nav.js`.
- Missing (to build): `lib/adminMessages*`, `lib/adminDashboard*`, `lib/paymentStore*`, `lib/customerStore*`, `lib/serverStore*`, `lib/adminContent*`, `scripts/backup.js`, `lib/adminStaff*`, `deploy/`.
- Existing test counts:
  - `test:requests`: 11 passed
  - `test:contact`: 8 passed
  - `test:admin`: 14 passed
  - `test:admin-pages`: 6 passed
  - `test:admin-catalog`: 15 passed
  - `test:admin-requests`: 7 passed
- Git status: clean ignore rules for `.env`, `node_modules/`, `data/private/` (none untracked/unignored).

## Phases
- P1 (6C-1b Contact Inbox): **done** (7/7 `test:admin-messages` passed; all 68 tests across 7 suites passed).
  - Files: `lib/stateStore.js`, `lib/requestState.js`, `lib/messageState.js`, `lib/adminMiddleware.js`, `lib/adminMessagesRoute.js`, `lib/replyTemplates.js`, `lib/permissions.js`, `admin/messages.html`, `admin/js/messages.js`, `admin/js/escape.js`, `admin/js/requests.js`, `admin/js/nav.js`, `admin/js/shell.js`, `admin/admin.css`, `server.js`, `scripts/test-admin-messages.js`.
  - Test harness note (rule D): updated `test-admin-pages.js`, `test-admin-catalog.js`, and `test-admin-requests.js` to mount `createAdminMessagesRouter` so `shell.js` badge fetch does not 404, and updated `test-admin-pages.js` nav check to verify required links via `includes()` as new nav items are enabled.
- P2 (6D-1 Dashboard): **done** (4/4 `test:admin-dashboard` passed; all 72 tests across 8 suites passed).
  - Files: `lib/adminDashboardRoute.js`, `lib/permissions.js`, `admin/index.html`, `admin/js/index.js`, `admin/js/requests.js`, `admin/js/messages.js`, `admin/admin.css`, `server.js`, `scripts/test-admin-dashboard.js`.
  - Test harness note (rule D): mounted `createAdminDashboardRouter` in `test-admin-pages.js` so `/admin/index.html` does not 404 on `/api/admin/dashboard`.
- P3 (6C-2a Payment Ledger): **done** (6/6 `test:admin-payments` passed; all 78 tests across 9 suites passed).
  - Files: `lib/dates.js`, `lib/money.js`, `lib/paymentStore.js`, `lib/adminPaymentsRoute.js`, `lib/requestState.js`, `lib/adminRequestsRoute.js`, `lib/adminDashboardRoute.js`, `lib/permissions.js`, `admin/payments.html`, `admin/js/payments.js`, `admin/requests.html`, `admin/js/requests.js`, `admin/js/index.js`, `admin/js/nav.js`, `server.js`, `scripts/test-admin-payments.js`.
  - Test harness note (rule D): updated `test-admin-dashboard.js` to expect live `payments` summary (per P2 spec); updated `test-admin-requests.js` to expect `"Cannot move request from new to paid."` (now that `paid` is live) and mounted `createAdminDashboardRouter` in `test-admin-catalog.js` and `test-admin-requests.js` so post-login redirect to `index.html` does not 404.
- P4 (6C-2b Customers, Servers, Renewals, Capacity): **done** (6/6 `test:admin-servers` passed; all 84 tests across 10 suites passed).
  - Files: `lib/customerStore.js`, `lib/serverStore.js`, `lib/adminCustomersRoute.js`, `lib/adminServersRoute.js`, `lib/adminCapacityRoute.js`, `lib/requestState.js`, `lib/adminRequestsRoute.js`, `lib/adminPaymentsRoute.js`, `lib/adminDashboardRoute.js`, `lib/permissions.js`, `admin/customers.html`, `admin/js/customers.js`, `admin/servers.html`, `admin/js/servers.js`, `admin/capacity.html`, `admin/js/capacity.js`, `admin/renewals.html`, `admin/js/renewals.js`, `admin/requests.html`, `admin/js/requests.js`, `admin/js/index.js`, `admin/js/nav.js`, `server.js`, `scripts/test-admin-servers.js`.
  - Test harness note (rule D): updated `test-admin-requests.js`, `test-admin-payments.js`, and `test-admin-dashboard.js` to reflect `server_created`, `renewals`, and `capacity` now being live in P4.
- P5 (6D-2a Content Editors): **done** (4/4 `test:admin-content` passed; all 88 tests across 11 suites passed).
  - Files: `lib/publicSettings.js`, `lib/adminContentRoute.js`, `lib/permissions.js`, `admin/content.html`, `admin/js/content.js`, `admin/settings.html`, `admin/js/settings.js`, `admin/js/nav.js`, `server.js`, `scripts/test-admin-content.js`.
- P6 (6D-2b Backup and Export): **done** (3/3 `test:backup` passed; all 91 tests across 12 suites passed).
  - Files: `.gitignore`, `lib/backup.js`, `scripts/backup.js`, `scripts/restore.js`, `lib/adminBackupRoute.js`, `lib/permissions.js`, `admin/backup.html`, `admin/js/backup.js`, `admin/js/nav.js`, `server.js`, `package.json`, `scripts/test-backup.js`.
- P7 (6E Staff, Roles, Audit Screen): **done** (3/3 `test:admin-roles` passed; all 94 tests across 13 suites passed).
  - Files: `lib/permissions.js`, `lib/adminCatalogRoute.js`, `lib/adminSession.js`, `lib/adminAuthRoute.js`, `lib/adminStaffRoute.js`, `lib/adminAuditRoute.js`, `admin/staff.html`, `admin/js/staff.js`, `admin/audit.html`, `admin/js/audit.js`, `admin/js/nav.js`, `admin/js/shell.js`, `server.js`, `package.json`, `scripts/test-admin-roles.js`.
  - Test harness note (rule D): updated `test-admin-auth.js` `/me` assertion to expect `permissions` and `mustChangePassword` fields added in P7.
- P8 (Deployment Preparation): **done** (3/3 `test:deploy-config` passed).
  - Files: `docs/DEPLOY.md`, `deploy/nginx-arcteryx.conf`, `deploy/arcteryx.service`, `deploy/arcteryx.env.example`, `deploy/arcteryx.cron`, `deploy/arcteryx.logrotate`, `server.js`, `package.json`, `scripts/test-deploy-config.js`.
- P9 (Final Docs & Launch Check): **done** (complete 14-suite run verified; `npm run check:launch` reported expected 34 pre-launch items: 21 TODOs, 9 placeholder prices, 4 missing prod env vars, 1 indexing warning).
  - Files: `docs/OWNER_GUIDE.md`, `docs/KNOWN_LIMITS.md`, `docs/LAUNCH_CHECKLIST.md`.
- P7 (6E Staff, Roles, Audit Screen): pending
- P8 (Deployment Preparation): pending
- P9 (Final Docs & Launch Check): pending
