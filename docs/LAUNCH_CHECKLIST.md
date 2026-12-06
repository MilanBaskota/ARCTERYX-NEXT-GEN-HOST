# ARCTERYX Launch Checklist

Complete every item before switching `indexing` to `true` and announcing public launch.

- [ ] **Pterodactyl test server:** Provision a test server on Pterodactyl and verify joining it from Minecraft (Java & Bedrock if advertised).
- [ ] **Real prices confirmed:** Confirm all plan and add-on prices in `/admin/catalog.html` with `pricesFinal` checked (no placeholder badges remaining).
- [ ] **Nepal registration & PAN + legal review:** Complete Nepal business registration and PAN, and have a lawyer or accountant review all `public/legal/*.html` pages; mark `legalReviewed` true in Settings.
- [ ] **Trademark check:** Verify there are no trademark conflicts for **ARCTERYX** in your operating jurisdictions.
- [ ] **Mojang / Minecraft EULA compliance:** Review Mojang's Minecraft Commercial Usage Guidelines and EULA rules for selling hosting.
- [ ] **MoradoSolution answers & renewal price:** Obtain MoradoSolution's written answers on node specs, SLA/support, and confirmed renewal pricing.
- [ ] **Close/restrict database port 3306:** Ensure port `3306` on the VPS is closed publicly or restricted to localhost/private network via `ufw`.
- [ ] **Discord invite:** Set the public Discord invite link to **never expire** and update `discordUrl` in Settings.
- [ ] **Final domain & indexing:** Point final domain DNS, verify HTTPS/TLS, update `siteUrl` in Settings, and toggle `indexing` ON (confirm with `ENABLE`).
- [ ] **Remove all TODO text:** Resolve every remaining `[TODO]` marker in `public/` and `data/` (`npm run check:launch` reports 0 TODO markers).
- [ ] **Secrets rotated & owner created on server:** Generate fresh `REQUEST_SALT` and `ADMIN_JWT_SECRET` in `/etc/arcteryx.env` (mode `600`) and run `npm run admin:create-owner` on the production VPS.
- [ ] **Off-server backups tested:** Run `npm run backup`, copy the snapshot off-server, and test `npm run restore` in a staging/temp directory.
- [ ] **One Node process only:** Confirm `deploy/arcteryx.service` runs a single `node server.js` process (no cluster mode).
- [ ] **Written payment-verification procedure:** Write and share the broker SOP: *always confirm money has arrived in your own bank/eSewa/UPI account before recording a payment.*
