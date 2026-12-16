/**
 * ARCTERYX | NEXT-GEN HOST — Database Utility
 * Handles SQLite connection, migrations, and shared queries.
 */

const path = require("path");
const Database = require("better-sqlite3");
const fs = require("fs");

const DB_PATH = path.join(__dirname, "..", "data", "private", "arcteryx.db");

// Ensure data directory exists
if (!fs.existsSync(path.dirname(DB_PATH))) {
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
}

const db = new Database(DB_PATH);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

/**
 * Initialize database schema
 */
function initDb() {
  db.exec(`
    -- Accounts table (Authentication)
    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT DEFAULT 'customer',
      permissions TEXT, -- JSON array
      failed_logins INTEGER DEFAULT 0,
      locked_until TEXT,
      password_changed_at INTEGER,
      sessions_valid_after INTEGER,
      reset_code_hash TEXT,
      reset_code_expires_at TEXT,
      disabled INTEGER DEFAULT 0,
      email_verified INTEGER DEFAULT 0,
      last_login_at TEXT,
      preferences TEXT, -- JSON object
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    -- Customers table (Business records)
    CREATE TABLE IF NOT EXISTS customers (
      id TEXT PRIMARY KEY, -- CUS-XXXXXX
      account_id TEXT REFERENCES accounts(id) ON DELETE SET NULL,
      display_name TEXT NOT NULL,
      contact_method TEXT NOT NULL,
      contact TEXT NOT NULL,
      country TEXT,
      notes TEXT,
      status TEXT DEFAULT 'active',
      version INTEGER DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    -- Servers table
    CREATE TABLE IF NOT EXISTS servers (
      id TEXT PRIMARY KEY, -- SRV-XXXXXX
      customer_id TEXT NOT NULL REFERENCES accounts(id),
      request_reference TEXT,
      plan_id TEXT NOT NULL,
      plan_name TEXT NOT NULL,
      ram_mb INTEGER NOT NULL,
      disk_gb INTEGER NOT NULL,
      vcores INTEGER NOT NULL,
      software TEXT NOT NULL,
      software_version TEXT,
      server_name TEXT,
      panel_server_id TEXT,
      address TEXT,
      status TEXT DEFAULT 'active',
      period_start TEXT,
      renews_on TEXT,
      quoted_minor INTEGER DEFAULT 0,
      currency TEXT DEFAULT 'NPR',
      terminated_on TEXT,
      version INTEGER DEFAULT 1,
      history TEXT, -- JSON array
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    -- Payments & Invoices table
    CREATE TABLE IF NOT EXISTS payments (
      id TEXT PRIMARY KEY, -- PAY-XXXXXX
      customer_id TEXT NOT NULL REFERENCES accounts(id),
      request_reference TEXT,
      server_id TEXT REFERENCES servers(id),
      kind TEXT DEFAULT 'payment', -- 'payment' or 'refund'
      amount_minor INTEGER NOT NULL,
      currency TEXT NOT NULL,
      received_on TEXT NOT NULL,
      method TEXT NOT NULL,
      txn_ref TEXT UNIQUE NOT NULL,
      txn_ref_key TEXT UNIQUE NOT NULL,
      note TEXT,
      invoice_number TEXT,
      status TEXT DEFAULT 'pending', -- 'pending', 'recorded', 'voided'
      verified_in_own_account INTEGER DEFAULT 0,
      voided_at TEXT,
      voided_by TEXT,
      void_reason TEXT,
      client_key TEXT,
      screenshot_path TEXT,
      created_by TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    -- Requests table (JSONL migration)
    CREATE TABLE IF NOT EXISTS requests (
      reference TEXT PRIMARY KEY, -- ARC-XXXXXX
      customer_id TEXT REFERENCES accounts(id),
      name TEXT NOT NULL,
      contact_method TEXT NOT NULL,
      contact TEXT NOT NULL,
      country TEXT,
      plan_id TEXT NOT NULL,
      plan_name TEXT NOT NULL,
      currency TEXT NOT NULL,
      quoted_price REAL NOT NULL,
      software TEXT NOT NULL,
      software_id TEXT,
      version TEXT,
      server_name TEXT NOT NULL,
      notes TEXT,
      status TEXT DEFAULT 'pending',
      notified INTEGER DEFAULT 0,
      ip_hash TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    -- Tickets table
    CREATE TABLE IF NOT EXISTS tickets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      reference TEXT UNIQUE NOT NULL, -- TIC-XXXXXX
      customer_id TEXT NOT NULL REFERENCES accounts(id),
      server_id TEXT REFERENCES servers(id),
      department TEXT NOT NULL,
      priority TEXT NOT NULL,
      subject TEXT NOT NULL,
      status TEXT DEFAULT 'open',
      last_reply_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    -- Ticket Messages table
    CREATE TABLE IF NOT EXISTS ticket_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_id INTEGER NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
      author_id TEXT NOT NULL, -- account_id or staff_id
      author_type TEXT NOT NULL, -- 'customer' or 'staff'
      author_name TEXT NOT NULL,
      body TEXT NOT NULL,
      attachments TEXT, -- JSON array
      is_internal INTEGER DEFAULT 0,
      created_at TEXT NOT NULL
    );

    -- Notifications table
    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL REFERENCES accounts(id),
      type TEXT NOT NULL, -- 'billing', 'server', 'ticket', 'system'
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      link TEXT,
      is_read INTEGER DEFAULT 0,
      created_at TEXT NOT NULL
    );

    -- Settings table (Dynamic app settings)
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT -- JSON value
    );
  `);
}

/**
 * Run a transaction
 */
function transaction(fn) {
  return db.transaction(fn)();
}

// Initialize on load
initDb();

module.exports = {
  db,
  transaction,
};
