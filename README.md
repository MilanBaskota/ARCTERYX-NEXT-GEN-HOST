# ARCTERYX | NEXT-GEN HOST

Web platform, customer account portal, and staff admin panel for **ARCTERYX | NEXT-GEN HOST** (Minecraft server hosting for Nepal, India, and beyond).

## Architecture

- **Runtime:** Node.js 18+ (CommonJS back end in `server.js` + `lib/`), single process behind nginx + Cloudflare.
- **Storage:** Flat-file JSON/JSONL in `data/` (public/catalog/config) and `data/private/` (staff, roles, customer accounts, requests, messages, payments, servers, audit log, uptime checks) using `withFileLock` + atomic writes.
- **Front end:** Vanilla ES modules (`public/js/`, `account/`, `admin/`) with strict Helmet CSP (`script-src 'self' https://challenges.cloudflare.com`, `style-src 'self'`, no inline scripts or inline styles).

## Key Features

- **Unified Authentication (`/login.html`):** Single sign-in & account creation page; credentials determine staff (`/admin/index.html`) vs customer (`/account/dashboard.html`) with separate cookies and secrets (`ADMIN_JWT_SECRET` vs `JWT_SECRET`), per-IP + per-account lockouts, and Turnstile.
- **Multi-Role Staff RBAC:** Built-in and custom roles (`data/private/roles.json`) with per-staff `grants` and `denies` evaluated on every request.
- **Admin Panel (`/admin/`):**
  - Permission-aware Dashboard with real stats, recent activity, and quick actions
  - Inquiries (`messages.html`) & Applications (`requests.html`) with detail modals and audited cleanup
  - Site Popups (`popups.html`) with scheduling (`Asia/Kathmandu`) and `multer` JPG/PNG/WebP image uploads (<= 300 KB, magic-byte verified)
  - Payments (`payments.html`) with append-only ledger, 3-step recording, voiding, printable receipts, and CSV export
  - Catalog (`catalog.html`), Content & FAQ Manager (`content.html`), Customers (`customers.html`), Servers (`servers.html`), Staff & Roles (`staff.html`), Settings, Backups, Audit
- **Public Site (`/public/`):** Plans with hover-expand specs, modal POST-only request flow, NPR/INR currency toggle, real offer discounts, live edge ping test (`locations.html`), Knowledge Base with helpful votes, FAQ accordion (`faq.html`), Status page with 1-minute real uptime self-check (`status.html`), and Contact form.

## Quick Start (Development)

```bash
npm install
cp .env.example .env
npm run admin:create-owner
npm run dev
```

## Scripts

- `npm start` — Run server (`node server.js`)
- `npm run dev` — Run server in development mode
- `npm run sitemap` — Rebuild `public/sitemap.xml` and `public/robots.txt`
- `npm run check:launch` — Verify launch readiness (`[TODO]` scan, placeholder prices, production env)
- `npm run backup` / `npm run restore` — Encrypted/archive backup & restore of `data/`
- `npm run test:admin`, `test:customer-auth`, `test:admin-roles`, `test:admin-pages`, `test:admin-dashboard`, `test:admin-messages`, `test:admin-requests`, `test:admin-popups`, `test:admin-payments`, `test:admin-servers`, `test:admin-content`, `test:admin-catalog`, `test:requests`, `test:contact`, `test:public-6a`, `test:stage-6b`, `test:backup`, `test:deploy-config`

## Documentation

- [Owner Guide](docs/OWNER_GUIDE.md)
- [Deployment Guide](docs/DEPLOY.md)
- [Launch Checklist](docs/LAUNCH_CHECKLIST.md)
- [DDoS & Cloudflare Checklist](docs/DDOS_AND_CLOUDFLARE_CHECKLIST.md)
- [Known Limits](docs/KNOWN_LIMITS.md)
- [Progress & Owner Confirmations](docs/PROGRESS.md)
