# ARCTERYX DDoS & Cloudflare Hardening Checklist

Application code and nginx can stop slowloris attacks, form spam, and moderate HTTP floods, **but they cannot stop volumetric network-layer (L3/L4) floods** on their own. Network-layer protection relies on **Cloudflare** (for the website) and **MoradoSolution** (for the VPS and Minecraft game ports).

---

## 1. Cloudflare Dashboard Steps (Website)

1. **Orange-Cloud Proxy (DNS):**
   - Set the `A` / `AAAA` / `CNAME` record for your domain (e.g. `amd.watermelonmc.fun`) to **Proxied (Orange Cloud)**.
   - Never expose the origin VPS IP in DNS records (keep `mail` or game subdomains separate if needed).
2. **SSL/TLS Mode:**
   - Set **SSL/TLS → Overview** to **Full (strict)**.
   - Install a **Cloudflare Origin Certificate** (or valid Let's Encrypt cert) on nginx.
   - Enable **Always Use HTTPS** and **Automatic HTTPS Rewrites**.
3. **WAF & Managed Rules:**
   - Enable **Cloudflare Managed Ruleset** and **OWASP Core Ruleset** (under Security → WAF, as available on your plan).
4. **Rate-Limiting Rules (Security → WAF → Rate limiting rules):**
   - Rule 1 (Login & Auth): URI Path starts with `/api/admin/auth` or `/api/auth` → 10 requests per 1 minute per IP → **Block** (or Managed Challenge).
   - Rule 2 (Forms): URI Path equals `/api/contact` or `/api/requests` → 5 requests per 10 minutes per IP → **Managed Challenge / Block**.
5. **Bot Fight Mode:**
   - Enable **Security → Bots → Bot Fight Mode**.
   - Ensure **Cloudflare Turnstile** is configured: set `turnstileSiteKey` in Admin Settings and `TURNSTILE_SECRET_KEY` in `/etc/arcteryx.env`.
6. **Caching Rules (Caching → Cache Rules):**
   - Cache `/api/public/*` honoring origin `Cache-Control: public, max-age=60, s-maxage=300` so Cloudflare absorbs repeat catalog/FAQ/status reads.
   - Bypass cache for `/api/admin/*`, `/admin/*`, `/api/auth/*`, `/account/*`, `/api/contact`, `/api/requests`.
7. **Origin Firewall / Direct-IP Block:**
   - On the VPS, configure `ufw` or `/etc/nginx/conf.d/cloudflare-allow.conf` (using Cloudflare's official IPv4/IPv6 ranges from `https://www.cloudflare.com/ips-v4` and `https://www.cloudflare.com/ips-v6`) so ports **80** and **443** only accept connections from Cloudflare IPs.
   - Populate `/etc/nginx/conf.d/cloudflare-realip.conf` with `set_real_ip_from` for those same CIDRs and `real_ip_header CF-Connecting-IP;`, and keep `TRUST_PROXY=1` in `/etc/arcteryx.env`.

---

## 2. "Under Attack" Runbook

If the website experiences an active HTTP flood:
1. Open **Cloudflare Dashboard → Overview → Quick Actions → Under Attack Mode** and toggle it **ON**.
2. Check **Analytics & Logs → Security Events** to see targeted paths or ASNs.
3. Add a temporary **WAF Custom Rule** challenging or blocking offending countries/ASNs/User-Agents if needed.
4. Check `/var/log/nginx/arcteryx-access.log` and `sudo fail2ban-client status arcteryx-auth`.
5. Once traffic subsides, turn **Under Attack Mode** back **OFF** so normal visitors aren't delayed.

---

## 3. Game-Port DDoS Protection (MoradoSolution Verification)

Cloudflare's free/standard proxy **only protects HTTP/HTTPS web traffic**—it does **not** proxy or protect raw Minecraft TCP (`25565`) or Bedrock UDP (`19132`) game ports.

Before advertising any game-server DDoS protection claim on the website, confirm these details in writing with **MoradoSolution**:
1. Is always-on L3/L4 + Minecraft-aware (TCP/UDP) DDoS mitigation included on the VPS IP, or is it threshold/null-route based?
2. What is the mitigation capacity (Gbps / Mpps) and detection/mitigation latency?
3. Does UDP (Bedrock `19132`) receive the same protection as TCP (`25565`)?
4. Do we need to configure anything on our end (e.g. GRE tunnel, TCPShield, or firewall rules)?

> **Website copy rule:** Until MoradoSolution confirms those details, keep website claims accurate to what is verified (e.g. *"Website protected by Cloudflare"*).
