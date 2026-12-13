# ARCTERYX | NEXT-GEN HOST — Launch Checklist

## 1. Automated Verification

- Run all test suites and confirm zero failures:
  - `npm run test:admin`, `test:customer-auth`, `test:admin-roles`, `test:admin-pages`, `test:admin-dashboard`, `test:admin-messages`, `test:admin-requests`, `test:admin-popups`, `test:admin-payments`, `test:admin-servers`, `test:admin-content`, `test:admin-catalog`, `test:requests`, `test:contact`, `test:public-6a`, `test:stage-6b`, `test:backup`, `test:deploy-config`
- Run `npm run sitemap` and `npm run check:launch` on the production server (must report **0 issues**).

## 2. Secrets & Environment Variables

- Copy `deploy/arcteryx.env.example` to `/etc/arcteryx.env` (never commit `.env`).
- Generate fresh, unique 32+ character random values for:
  - `ADMIN_JWT_SECRET`
  - `JWT_SECRET`
  - `REQUEST_SALT`
- Set `NODE_ENV=production`, `SITE_ORIGIN`, `SITE_URL`, `TRUST_PROXY`, `SESSION_COOKIE_NAME`, `TURNSTILE_SECRET_KEY`, and `DISCORD_WEBHOOK_URL`.
- **Rotate any secrets** that existed in local `.env` files before going live.

## 3. Infrastructure, SSL & DDoS Protection

- Follow [docs/DEPLOY.md](DEPLOY.md) for systemd, nginx (`deploy/nginx-arcteryx.conf`), Certbot/Origin SSL, and fail2ban (`deploy/fail2ban-arcteryx.conf`).
- Follow [docs/DDOS_AND_CLOUDFLARE_CHECKLIST.md](DDOS_AND_CLOUDFLARE_CHECKLIST.md) for Orange-Cloud proxy, SSL Full (strict), WAF rate-limit rules, Bot Fight Mode, Turnstile, and blocking direct origin access.
- Confirm game-port DDoS protection scope in writing with MoradoSolution.

## 4. Content & Owner Confirmations

- Set final plan & add-on prices in **Admin -> Plans & Add-ons** (clearing `placeholder: true` on `stone`, `iron`, `diamond` and updating `wood`).
- Confirm all items under **OWNER MUST CONFIRM** in [docs/PROGRESS.md](PROGRESS.md): location city, setup time, registration status, legal review date, Mojang EULA wording, Geyser support.
- Create your production owner account via `npm run admin:create-owner`.

## 5. Launch-Day Smoke Test

1. Visit `/`, `/plans.html`, `/features.html`, `/locations.html` (run ping test), `/faq.html`, `/status.html`, `/contact.html`.
2. Verify `/data/private/staff.json` and `/data/private/accounts.json` return `404`.
3. Register a test customer at `/login.html`, submit a plan request, verify it appears in `/admin/requests.html`, record a test payment or clean up test data, and sign out.
4. Configure daily cron for `npm run backup`.
