# ARCTERYX | NEXT-GEN HOST — Known Limits

1. **Single-process flat-file storage:** `data/` and `data/private/` use JSON/JSONL files with `withFileLock` and atomic writes. Run only **one** Node.js process (no PM2 cluster mode or multi-instance horizontal scaling).
2. **Manual payment & provisioning flow:** Customers submit plan requests (`POST /api/requests`), pay manually via the instructions provided, and staff verify payments and provision servers in Pterodactyl by hand.
3. **No automated outbound email (SMTP):** Contact replies, payment instructions, and customer password reset codes are handled manually via Discord/email/admin-issued one-time codes. There is no self-service email verification or emailed reset link at launch.
4. **Application-layer DDoS limits:** Node.js rate limits, timeouts, and nginx `limit_req`/`limit_conn`/fail2ban mitigate HTTP floods and slowloris attacks, but volumetric L3/L4 protection depends on Cloudflare (website) and MoradoSolution (VPS & Minecraft game ports).
5. **Uptime percentage threshold:** `/status.html` displays `"Collecting data"` until at least 7 days of real self-check records exist in `data/private/uptime.jsonl`.
6. **Direct-origin exposure:** If DNS is not proxied through Cloudflare and firewall rules do not restrict ports 80/443 to Cloudflare IPs, attackers can bypass Cloudflare WAF/rate limits.
