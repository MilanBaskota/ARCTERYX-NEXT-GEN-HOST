# ARCTERYX Known Limits

1. **Single Node.js process only:** Concurrency control uses in-process write locks (`withFileLock`). Running multiple workers (e.g., PM2 cluster mode) will corrupt JSON/JSONL files.
2. **No automatic payment gateway:** All payments and refunds are verified manually in your own bank/wallet statements and entered by hand.
3. **No Pterodactyl API integration:** The admin panel does not contact Pterodactyl. Server creation, suspension, unsuspension, and deletion must be done manually in Pterodactyl and mirrored here.
4. **No outbound email sending:** Reply templates are copied to your clipboard and sent manually via your email or Discord client.
5. **JSON / JSONL file storage:** Data is stored in flat files under `data/` and `data/private/`. This is simple and portable for early access, but not suited for high-concurrency multi-server scaling.
6. **Manual / cron-driven backups:** Backups are created via `npm run backup` (or downloaded via **Backups**) and must be copied off-server (e.g., `rsync`/`scp`) to protect against VPS disk loss.
7. **Password-only admin login:** 2FA was intentionally removed by the owner; admin login is password-only, protected by a 12+ character password, lockout and rate limiting.
