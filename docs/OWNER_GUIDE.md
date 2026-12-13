# ARCTERYX | NEXT-GEN HOST — Owner Guide

## 1. Unified Login & Staff Accounts

- Staff and customers both sign in at **`/login.html`** (`/admin/login.html` and `/account/login.html` redirect there).
- Credentials determine the destination: staff go to `/admin/index.html`, customers go to `/account/dashboard.html`.
- Manage staff and custom roles in **Admin -> Staff & Roles** (`staff.html`):
  - Assign multiple roles per staff member and fine-tune per-permission **Grant** or **Deny** overrides.
  - Reducing a staff member's access automatically revokes their active sessions.
  - The last active Owner cannot be demoted, disabled, or deleted.

## 2. Customer Accounts & Password Resets

- Customers register on `/login.html` (stored in `data/private/accounts.json`, protected by Turnstile + rate limits).
- Because outbound email is not enabled at launch, password resets are staff-issued: open **Admin -> Customers**, click **Reset password** to generate a single-use 30-minute reset code, and share it with the customer privately.

## 3. Plans, Pricing & Discounts

- Edit plans and add-ons in **Admin -> Plans & Add-ons** (`catalog.html`).
- Saving real prices clears `placeholder: true`.
- To run a discount, set **Regular price** (higher post-offer price) and **Selling price** (NPR/INR), enable the offer, and optionally set an end date. The discount percentage is computed automatically.

## 4. Popups & FAQ Manager

- **Site Popups (`popups.html`):** Create Custom, Announcement, or Plan offer popups, reorder display priority with ▲▼, set frequency, and schedule start/end dates & times (evaluated in `Asia/Kathmandu`). Uploaded images are limited to 300 KB (JPG, PNG, WebP).
- **FAQ Manager (`content.html` -> FAQ):** Organize questions by category, reorder with ▲▼, and toggle Published/Draft (drafts never appear on `/faq.html`).

## 5. Requests, Payments & Servers

- **Requests (`requests.html`):** Customers submit requests via POST (plan modal or `/request.html`). Use **Clean up** to purge old rejected/cancelled requests not linked to customer/payment/server records.
- **Payments (`payments.html`):** Append-only ledger (`data/private/payments.jsonl`). Record payments in 3 steps or click **Mark as paid** from a request. Voiding requires a reason (Owner/Billing only).

## 6. Status & Real Uptime Monitoring

- **Admin -> Content -> Status:** Updating components or incidents automatically sets the `updated` timestamp.
- A built-in once-a-minute self-check writes to `data/private/uptime.jsonl` (90-day retention). `/status.html` shows `"Collecting data"` until 7 days of data exist, then displays real calculated uptime percentages.

## 7. Backups

- Run `npm run backup` (or use **Admin -> Backups**) regularly to archive `data/` and `data/private/`.
- Test restores periodically with `npm run restore`.
