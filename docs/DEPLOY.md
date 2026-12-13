# ARCTERYX | NEXT-GEN HOST — Deployment Guide

## 1. Server Setup

1. Install Node.js 18+, nginx, certbot, and fail2ban on your Ubuntu/Debian VPS.
2. Clone the repository to `/opt/arcteryx` and run `npm ci --omit=dev`.
3. Create `/etc/arcteryx.env` from `deploy/arcteryx.env.example` with `chmod 600` and unique production secrets (`ADMIN_JWT_SECRET`, `JWT_SECRET`, `REQUEST_SALT`, `TURNSTILE_SECRET_KEY`, `SITE_ORIGIN`, `SITE_URL`, `TRUST_PROXY`).
4. Run `npm run admin:create-owner` to create the initial owner account.
5. Run `npm run sitemap` and `npm run check:launch` (must report 0 issues in production).

## 2. Systemd Service

- Install `deploy/arcteryx.service` to `/etc/systemd/system/arcteryx.service`.
- Enable and start:
  ```bash
  sudo systemctl daemon-reload
  sudo systemctl enable --now arcteryx
  ```
- Keep `ExecStart` running a **single** Node process (`server.js`), which also runs the once-a-minute uptime self-check (`lib/uptime.js`).

## 3. Nginx & Upload Hardening

- Copy `deploy/nginx-arcteryx.conf` to `/etc/nginx/sites-available/arcteryx` and symlink into `sites-enabled`.
- The nginx config includes:
  - `limit_conn` and `limit_req` zones for `/api/admin/auth/`, `/api/auth/`, `/api/contact`, `/api/requests`
  - Slowloris timeouts (`client_body_timeout`, `client_header_timeout`, `send_timeout`)
  - Non-executable static handling for `/uploads/popups/`
  - Real-IP restoration headers (`CF-Connecting-IP`)
- Reload nginx: `sudo nginx -t && sudo systemctl reload nginx`.

## 4. Fail2ban

- Install `deploy/fail2ban-arcteryx.conf` (filter + jail) so repeated 401/429 responses on login endpoints are banned at the firewall level.

## 5. Cloudflare & Backups

- Complete every step in [docs/DDOS_AND_CLOUDFLARE_CHECKLIST.md](DDOS_AND_CLOUDFLARE_CHECKLIST.md).
- Schedule daily backups via cron calling `node /opt/arcteryx/scripts/backup.js`.
