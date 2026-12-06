# Deploying ARCTERYX on Ubuntu 22.04

This guide walks through deploying ARCTERYX on a fresh Ubuntu 22.04 VPS.
ARCTERYX uses in-process file locks and JSON stores, so it **must run as exactly ONE Node.js process** (never use PM2 cluster mode or multiple workers).

## 1. Install Node.js 22 and Nginx
```bash
sudo apt update && sudo apt upgrade -y
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs nginx ufw
```

## 2. Create a Dedicated Non-Root User
```bash
sudo useradd --system --create-home --shell /usr/sbin/nologin arcteryx
sudo mkdir -p /opt/arcteryx
sudo chown -R arcteryx:arcteryx /opt/arcteryx
```

## 3. Copy the Application & Install Dependencies
Copy the repository to `/opt/arcteryx` (excluding `.env`, `node_modules/`, and local `data/private/`), then install production dependencies as `arcteryx`:
```bash
cd /opt/arcteryx
sudo -u arcteryx npm ci --omit=dev
```

## 4. Create `/etc/arcteryx.env` (Mode 600)
Copy `deploy/arcteryx.env.example` to `/etc/arcteryx.env`, fill in strong random secrets (at least 32 characters for `REQUEST_SALT` and `ADMIN_JWT_SECRET`), and lock down permissions:
```bash
sudo cp /opt/arcteryx/deploy/arcteryx.env.example /etc/arcteryx.env
sudo chmod 600 /etc/arcteryx.env
sudo chown root:arcteryx /etc/arcteryx.env
```
Key variables:
- `NODE_ENV=production`
- `PORT=3000`
- `SITE_ORIGIN=https://your-domain.example`
- `TRUST_PROXY=1` (see Section 6 below)

## 5. Create the Owner Account
```bash
cd /opt/arcteryx
sudo -u arcteryx npm run admin:create-owner
```

## 6. Proxy & `TRUST_PROXY` Setup
- **Behind Nginx alone:** set `TRUST_PROXY=1` in `/etc/arcteryx.env`. Nginx sets `X-Forwarded-For` and `X-Forwarded-Proto`.
- **Behind Cloudflare + Nginx:** keep `TRUST_PROXY=1`, and configure Nginx's `ngx_http_realip_module` using Cloudflare's published IP ranges (fetch from Cloudflare's official IP list; do not hard-code stale ranges) with `real_ip_header CF-Connecting-IP;` so rate limiting sees the real visitor IP.

Install `deploy/nginx-arcteryx.conf` into `/etc/nginx/sites-available/arcteryx`, replace `example.com` and TLS certificate paths, symlink to `/etc/nginx/sites-enabled/`, and reload:
```bash
sudo nginx -t && sudo systemctl reload nginx
```

## 7. Enable Systemd Service & Firewall
```bash
sudo cp /opt/arcteryx/deploy/arcteryx.service /etc/systemd/system/arcteryx.service
sudo systemctl daemon-reload
sudo systemctl enable --now arcteryx
sudo ufw allow OpenSSH
sudo ufw allow 'Nginx Full'
sudo ufw enable
```

## 8. Backups & Log Rotation
- Schedule `npm run backup` and off-server `rsync`/`scp` using `deploy/arcteryx.cron`.
- Install `deploy/arcteryx.logrotate` to `/etc/logrotate.d/arcteryx`.
