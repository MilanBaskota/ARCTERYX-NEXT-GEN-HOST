# ARCTERYX | NEXT-GEN HOST: product spec (draft, owner is still pruning)

## Business facts
Automated Minecraft server hosting (Java + Bedrock). Customers pick a plan, pay, and a server is provisioned in Pterodactyl. Solo owner, one VPS (control plane + game node, India location). Market: Nepal, India, global. Prices shown in NPR and INR with a toggle button; every price is set by hand per currency (no auto conversion). Business registration is pending: the site must not claim a registered company, VAT numbers or guarantees. No uptime SLA is promised. Support promise: tickets answered within 24 hours, plus a Discord community and a status page.

## Launch payment model
Manual QR payment: the invoice page shows the owner's QR code (uploaded in admin settings), a UNIQUE reference code per invoice, and a form to submit the payment reference and an optional screenshot (stored privately, never public). An admin or billing staff member marks the invoice paid, then provisioning starts. Everything else in billing is automatic: invoices, reminders, grace period, suspension, termination. Gateways (eSewa, Khalti, international cards) come later through a payment-gateway adapter, so build the UI around a "payment method" list.

## Sitemap (public)
Home; Plans & pricing (plan cards, add-ons, comparison table, NPR/INR toggle); Features; Locations & ping; Java vs Bedrock; Mods/plugins/modpacks; Knowledge base (articles list + article page); FAQ; Blog; About; Contact; Status page; Reviews (hidden until real reviews exist); Legal: Terms, Privacy, Refund policy, Acceptable use (no DDoS tools, no crypto mining), Honest service statement (no SLA), Minecraft/Mojang notice.
Accounts: Register, verify email, Login, Forgot/Reset password, Profile (2FA optional later).
Order flow: plan > add-ons > software and version > server name > region > payment > provisioning progress.
Customer dashboard: My servers (status, IP:port, plan, renewal date), Open panel (first-time password setup), Invoices, Pay/Renew, Upgrade/Downgrade, Add-ons, Backups info, Support requests, Coupons.
Admin dashboard: Dashboard (new orders, pending payments, node capacity), Customers, Orders, Payments (approval queue), Servers (actions), Plans & add-ons editor, Coupons, Announcements, Popups, Support requests, Free trials (hidden by feature flag), Capacity and ports, Alerts, Audit log, Staff and roles, Settings (brand, contact, Discord link, QR code, footer content, social links, support hours).

## Staff roles (multi-level admin)
Owner (only person who can invite, change or revoke staff; cannot be removed or demoted; at least one Owner must exist), Admin, Billing (approve payments, refunds), Support (view customers and servers, restart/suspend, reply), Viewer (read-only). Rules: revocation takes effect on the next request (check the staff record every request), mandatory 2FA for all staff, immutable audit log of every admin action, invites by email with expiry, no shared logins, server secrets and API keys never shown in any screen, payment approval only for Owner and Billing and logged with amount + reference.

## Draft plans (NOT FINAL; seed data only, shown as unconfirmed in admin)
Wood 2 GB / 1 shared vCore / 10 GB NVMe / 2 backups; Stone 4 GB / 2 vCore / 20 GB / 3; Iron 6 GB / 3 vCore / 35 GB / 5; Diamond 8 GB / 4 vCore / 50 GB / 7. Draft monthly numbers 299 / 549 / 949 / 1399 (currency not confirmed; treat as INR for seed values and put a placeholder NPR value, both flagged "placeholder": true). Add-ons (RAM, storage, CPU, backups, dedicated IP) are data-driven and may be removed. Do NOT write marketing claims for "AI features", "advanced panel" or "priority support" (undefined). Define "shared vCore" honestly in the FAQ (up to one thread, fair use).

## Content rules
No invented testimonials, uptime numbers, customer counts, company registration or awards. Use "[TODO: ...]" markers for anything the owner must supply. Free trial exists in the code behind a feature flag that defaults to OFF.
