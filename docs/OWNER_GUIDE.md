# ARCTERYX Owner Guide (Daily Routine)

Welcome to the ARCTERYX admin panel. Keep this guide handy for day-to-day operations.

## 1. Processing a Server Request End-to-End
1. Open **Requests** (`/admin/requests.html`). Look for **New** requests (flagged if >8 hours old).
2. Click the reference (e.g. `ARC-XXXXXX`), review the customer's plan, software, and contact details.
3. Use **Copy reply** to pick a template (such as *First reply* or *Payment instructions*), send it to the customer privately, and click **Mark contacted** or **Mark awaiting payment**.
4. Once the customer pays, record the payment (see Section 2), then click **Mark paid** on the request.
5. After provisioning the server in Pterodactyl, fill in the **Create server record** box (optional Panel Server ID, server address, and renewal date) and click **Create server record**. This creates/links the customer record and checks RAM capacity.

## 2. Recording a Payment
1. Open **Payments** (`/admin/payments.html`) or click **Record payment** from the request detail.
2. **Always confirm the money has actually arrived in your own bank/eSewa/UPI statement** before ticking the verification checkbox.
3. Enter the exact amount, date received, method, and transaction reference (must be unique across all records, including voided ones).
4. Never delete payments. If a mistake was made, use **Void** with a clear reason (owner only).

## 3. Renewals & Overdue Servers
1. Open **Renewals** (`/admin/renewals.html`) to view servers **Due within 7 days**, **Overdue**, **Suspend due** (>3 days past renewal), and **Delete due** (>=7 days after termination).
2. **Important:** This panel never contacts Pterodactyl and never suspends or deletes anything automatically—you must perform panel actions yourself and update the server status in **Servers**.
3. When a renewal payment arrives, click **Record renewal payment** on the server in **Renewals**. This advances `renewsOn` by one month. If the server was suspended, tick **Re-activate this suspended server now** only after confirming you also unsuspended it on Pterodactyl.

## 4. Handling Contact Messages & Abuse Reports
1. Open **Messages** (`/admin/messages.html`). **Abuse reports** are automatically sorted to the top and marked with a warning badge.
2. Copy the sender's email using **Copy email**, reply from your email client, and update the status (`in_progress` -> `answered` -> `closed`, or `spam`).

## 5. Backups & Restore
- **Quick JSON export:** Open **Backups** (`/admin/backup.html`) and click **Download JSON export** (excludes `staff.json`).
- **Full VPS backup:** SSH into the server and run `npm run backup` (add `--include-staff` if you also want `staff.json`). Copy the `backups/YYYY-MM-DD-HHMMSS/` folder off-server via `scp` or `rsync`.
- **Restore:** Run `npm run restore -- backups/<folder>` and type `RESTORE` when prompted. SHA-256 hashes are verified before any file is overwritten.

## 6. Owner Account, Staff & 2FA Resets
- **Create owner (CLI only):** `npm run admin:create-owner`
- **Reset owner 2FA (CLI):** `npm run admin:reset-2fa`
- **Staff members:** Use **Staff** (`/admin/staff.html`) to add `admin`, `billing`, `support`, or `viewer` accounts, reset their 2FA, disable accounts immediately, or force logout everywhere.

## 7. What to Do If the VPS Dies
1. Provision a fresh Ubuntu 22.04 VPS following `docs/DEPLOY.md`.
2. Restore your latest off-server backup (`data/` and `data/private/`) using `npm run restore -- <folder>`.
3. Recreate `/etc/arcteryx.env` with rotated secrets, run `npm run admin:create-owner` if `staff.json` was not backed up, and start `systemctl enable --now arcteryx`.

## 8. Admin Login Troubleshooting
- **Exact email & password length:** Log in with the exact email shown by `npm run admin:list-staff`. Passwords must be at least 12 characters.
- **8-failure lockout:** After 8 failed login attempts, the account locks temporarily (`locked: true`). Clear the lock with `npm run admin:unlock -- <email>`.
- **First-login 2FA setup:** New accounts prompt for TOTP authenticator enrolment on first login and show one-time recovery codes.
- **Useful CLI commands:**
  - `npm run admin:list-staff` — list staff emails, roles, disabled state, 2FA state, failed logins, and lock status.
  - `npm run admin:unlock -- <email>` — clear `failedLogins` and `lockedUntil`.
  - `npm run admin:create-owner -- --force` — replace/recreate the owner account if you forgot the password or want a different email.
  - `npm run admin:reset-2fa` — disable 2FA on an account so it can re-enrol on next login.
