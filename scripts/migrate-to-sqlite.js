/**
 * ARCTERYX | NEXT-GEN HOST — Data Migration Script
 * Migrates data from JSON files to SQLite database.
 */

const fs = require("fs");
const path = require("path");
const { db, transaction } = require("../lib/db");

const DATA_DIR = path.join(__dirname, "..", "data", "private");
const ACCOUNTS_FILE = path.join(DATA_DIR, "accounts.json");
const CUSTOMERS_FILE = path.join(DATA_DIR, "customers.json");
const SERVERS_FILE = path.join(DATA_DIR, "servers.json");
const PAYMENTS_FILE = path.join(DATA_DIR, "payments.json");
const REQUESTS_FILE = path.join(DATA_DIR, "requests.jsonl");

async function migrate() {
  console.log("Starting migration to SQLite...");

  transaction(() => {
    // 1. Migrate Accounts
    if (fs.existsSync(ACCOUNTS_FILE)) {
      const accounts = JSON.parse(fs.readFileSync(ACCOUNTS_FILE, "utf8"));
      const stmt = db.prepare(`
        INSERT OR IGNORE INTO accounts (
          id, name, email, password_hash, role, permissions, 
          failed_logins, locked_until, password_changed_at, 
          sessions_valid_after, reset_code_hash, reset_code_expires_at, 
          disabled, email_verified, last_login_at, preferences, 
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      for (const a of accounts) {
        stmt.run(
          a.id, a.name, a.email, a.passwordHash, a.role || 'customer',
          JSON.stringify(a.permissions || []),
          a.failedLogins || 0, a.lockedUntil, a.passwordChangedAt,
          a.sessionsValidAfter, a.resetCodeHash, a.resetCodeExpiresAt,
          a.disabled ? 1 : 0, a.emailVerified ? 1 : 0, a.lastLoginAt,
          JSON.stringify(a.preferences || {}),
          a.createdAt || new Date().toISOString(),
          a.updatedAt || a.createdAt || new Date().toISOString()
        );
      }
      console.log(`Migrated ${accounts.length} accounts.`);
    }

    // 2. Migrate Customers
    if (fs.existsSync(CUSTOMERS_FILE)) {
      const customers = JSON.parse(fs.readFileSync(CUSTOMERS_FILE, "utf8"));
      const stmt = db.prepare(`
        INSERT OR IGNORE INTO customers (
          id, account_id, display_name, contact_method, contact, 
          country, notes, status, version, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      for (const c of customers) {
        // Try to link to account by email if possible
        const account = db.prepare("SELECT id FROM accounts WHERE email = ?").get(c.contact);
        stmt.run(
          c.id, account?.id || null, c.displayName, c.contactMethod, c.contact,
          c.country, c.notes, c.status || 'active', c.version || 1,
          c.createdAt || new Date().toISOString(),
          c.updatedAt || c.createdAt || new Date().toISOString()
        );
      }
      console.log(`Migrated ${customers.length} customers.`);
    }

    // 3. Migrate Servers
    if (fs.existsSync(SERVERS_FILE)) {
      const servers = JSON.parse(fs.readFileSync(SERVERS_FILE, "utf8"));
      const stmt = db.prepare(`
        INSERT OR IGNORE INTO servers (
          id, customer_id, request_reference, plan_id, plan_name, 
          ram_mb, disk_gb, vcores, software, software_version, 
          server_name, panel_server_id, address, status, 
          period_start, renews_on, quoted_minor, currency, 
          terminated_on, version, history, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      for (const s of servers) {
        stmt.run(
          s.id, s.customerId, s.requestReference, s.planId, s.planName,
          s.ramMB, s.diskGB, s.vcores, s.software, s.softwareVersion,
          s.serverName, s.panelServerId, s.address, s.status || 'active',
          s.periodStart, s.renewsOn, s.quotedMinor || 0, s.currency || 'NPR',
          s.terminatedOn, s.version || 1, JSON.stringify(s.history || []),
          s.createdAt || new Date().toISOString(),
          s.updatedAt || s.createdAt || new Date().toISOString()
        );
      }
      console.log(`Migrated ${servers.length} servers.`);
    }

    // 4. Migrate Payments
    if (fs.existsSync(PAYMENTS_FILE)) {
      const payments = JSON.parse(fs.readFileSync(PAYMENTS_FILE, "utf8"));
      const stmt = db.prepare(`
        INSERT OR IGNORE INTO payments (
          id, customer_id, request_reference, server_id, kind, 
          amount_minor, currency, received_on, method, txn_ref, 
          txn_ref_key, note, invoice_number, status, 
          verified_in_own_account, voided_at, voided_by, 
          void_reason, client_key, created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      for (const p of payments) {
        stmt.run(
          p.id, p.customerId || '', p.requestReference, p.serverId, p.kind || 'payment',
          p.amountMinor, p.currency, p.receivedOn, p.method, p.txnRef,
          p.txnRefKey, p.note, p.invoiceNumber, p.status || 'pending',
          p.verifiedInOwnAccount ? 1 : 0, p.voidedAt, p.voidedBy,
          p.voidReason, p.clientKey, p.createdBy,
          p.createdAt || new Date().toISOString(),
          p.updatedAt || p.createdAt || new Date().toISOString()
        );
      }
      console.log(`Migrated ${payments.length} payments.`);
    }

    // 5. Migrate Requests
    if (fs.existsSync(REQUESTS_FILE)) {
      const lines = fs.readFileSync(REQUESTS_FILE, "utf8").split("\n").filter(l => l.trim());
      const stmt = db.prepare(`
        INSERT OR IGNORE INTO requests (
          reference, customer_id, name, contact_method, contact, 
          country, plan_id, plan_name, currency, quoted_price, 
          software, software_id, version, server_name, notes, 
          status, notified, ip_hash, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      for (const line of lines) {
        try {
          const r = JSON.parse(line);
          stmt.run(
            r.reference, r.customerId, r.name, r.contactMethod, r.contact,
            r.country, r.planId, r.planName, r.currency, r.quotedPrice,
            r.software, r.softwareId, r.version, r.serverName, r.notes,
            r.status || 'pending', r.notified ? 1 : 0, r.ipHash,
            r.createdAt || new Date().toISOString(),
            r.updatedAt || r.createdAt || new Date().toISOString()
          );
        } catch (e) {
          console.error("Failed to parse request line:", line);
        }
      }
      console.log(`Migrated ${lines.length} requests.`);
    }
  });

  console.log("Migration complete!");
}

migrate().catch(err => {
  console.error("Migration failed:", err);
  process.exit(1);
});
