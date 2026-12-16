/**
 * ARCTERYX | NEXT-GEN HOST — Admin API Routes
 * Handles /api/admin/* endpoints
 */

const express = require("express");
const { requireAdminSession } = require("./adminSession");
const { readCustomersSync } = require("./customerStore");
const { readServersSync, readCapacitySync } = require("./serverStore");
const { readPaymentsSync } = require("./paymentStore");
const { readAllRequestsSync } = require("./requests");
const { readStaffSync } = require("./staff");
const { readAccountsSync } = require("./accounts");
const { readAuditSync } = require("./audit");
const { writeStaffAtomic } = require("./staff");
const { withFileLock } = require("./stateStore");
const fs = require("fs");
const path = require("path");

const router = express.Router();

// All routes require admin authentication
router.use(requireAdminSession());

// ============================================================================
// GET /api/admin/me - Get current admin user
// ============================================================================
router.get("/me", async (req, res) => {
  try {
    const admin = req.admin;
    res.json({
      id: admin.id,
      name: admin.name,
      email: admin.email,
      role: admin.role,
      permissions: admin.permissions || [],
      createdAt: admin.createdAt,
      lastLoginAt: admin.lastLoginAt,
    });
  } catch (err) {
    console.error("GET /admin/me error:", err);
    res.status(500).json({ error: "Failed to load admin profile" });
  }
});

// ============================================================================
// GET /api/admin/dashboard/stats - Get dashboard statistics
// ============================================================================
router.get("/dashboard/stats", async (req, res) => {
  try {
    const customers = readCustomersSync();
    const servers = readServersSync();
    const payments = readPaymentsSync();
    const requests = readAllRequestsSync();
    const capacity = readCapacitySync();

    const totalCustomers = customers.filter(c => c.status === "active").length;
    const activeServers = servers.filter(s => s.status === "active").length;
    const pendingRequests = requests.filter(r => r.status === "pending").length;
    const openTickets = 0; // TODO: implement tickets
    const pendingPayments = payments.filter(p => p.status === "pending").length;

    const now = new Date();
    const today = now.toISOString().split("T")[0];
    const dueRenewals = servers.filter(s => {
      if (s.status !== "active" || !s.renewsOn) return false;
      const renewDate = new Date(s.renewsOn);
      const diffDays = Math.ceil((renewDate - now) / (1000 * 60 * 60 * 24));
      return diffDays >= 0 && diffDays <= 7;
    }).length;
    const overdueRenewals = servers.filter(s => {
      if (s.status !== "active" || !s.renewsOn) return false;
      return new Date(s.renewsOn) < now;
    }).length;

    // Monthly revenue
    const currentMonth = now.toISOString().slice(0, 7);
    const monthlyPayments = payments.filter(p =>
      p.status === "recorded" && p.receivedOn.startsWith(currentMonth)
    );
    const monthlyRevenueNPR = monthlyPayments
      .filter(p => p.currency === "NPR")
      .reduce((sum, p) => sum + p.amountMinor, 0);
    const monthlyRevenueINR = monthlyPayments
      .filter(p => p.currency === "INR")
      .reduce((sum, p) => sum + p.amountMinor, 0);

    res.json({
      totalCustomers,
      activeServers,
      pendingRequests,
      openTickets,
      pendingPayments,
      dueRenewals,
      overdueRenewals,
      monthlyRevenueNPR,
      monthlyRevenueINR,
      capacityUsedMB: capacity.usedMB || 0,
      capacityTotalMB: capacity.sellableMB || 0,
      customerTrend: { value: 0, direction: "neutral" },
      serverTrend: { value: 0, direction: "neutral" },
      requestTrend: { value: 0, direction: "neutral" },
      ticketTrend: { value: 0, direction: "neutral" },
      paymentTrend: { value: 0, direction: "neutral" },
      renewalTrend: { value: 0, direction: "neutral" },
      revenueTrendNPR: { value: 0, direction: "neutral" },
      revenueTrendINR: { value: 0, direction: "neutral" },
    });
  } catch (err) {
    console.error("GET /dashboard/stats error:", err);
    res.status(500).json({ error: "Failed to load dashboard stats" });
  }
});

// ============================================================================
// GET /api/admin/search - Global search
// ============================================================================
router.get("/search", async (req, res) => {
  try {
    const q = req.query.q?.toLowerCase().trim() || "";
    const limit = parseInt(req.query.limit) || 10;

    if (q.length < 2) {
      return res.json({ results: [] });
    }

    const results = [];

    // Search customers
    const customers = readCustomersSync();
    for (const c of customers) {
      if (results.length >= limit) break;
      const searchable = `${c.id} ${c.displayName} ${c.contact} ${c.email || ""}`.toLowerCase();
      if (searchable.includes(q)) {
        results.push({
          type: "customer",
          id: c.id,
          title: c.displayName,
          subtitle: `${c.contact} (${c.id})`,
          url: `/admin/customers.html?id=${c.id}`,
        });
      }
    }

    // Search servers
    const servers = readServersSync();
    for (const s of servers) {
      if (results.length >= limit) break;
      const searchable = `${s.id} ${s.name} ${s.planName} ${s.address || ""} ${s.panelServerId || ""}`.toLowerCase();
      if (searchable.includes(q)) {
        results.push({
          type: "server",
          id: s.id,
          title: s.name || "Unnamed Server",
          subtitle: `${s.planName} • ${s.id}`,
          url: `/admin/servers.html?id=${s.id}`,
        });
      }
    }

    // Search requests
    const requests = readAllRequestsSync();
    for (const r of requests) {
      if (results.length >= limit) break;
      const searchable = `${r.reference} ${r.planName} ${r.contact} ${r.serverName}`.toLowerCase();
      if (searchable.includes(q)) {
        results.push({
          type: "request",
          id: r.reference,
          title: r.reference,
          subtitle: `${r.planName} • ${r.contact}`,
          url: `/admin/requests.html?id=${r.reference}`,
        });
      }
    }

    // Search payments
    const payments = readPaymentsSync();
    for (const p of payments) {
      if (results.length >= limit) break;
      const searchable = `${p.id} ${p.txnRef} ${p.requestReference} ${p.serverId || ""}`.toLowerCase();
      if (searchable.includes(q)) {
        results.push({
          type: "payment",
          id: p.id,
          title: p.id,
          subtitle: `${p.method} • ${formatCurrency(p.amountMinor, p.currency)}`,
          url: `/admin/payments.html?id=${p.id}`,
        });
      }
    }

    res.json({ results: results.slice(0, limit) });
  } catch (err) {
    console.error("GET /search error:", err);
    res.status(500).json({ error: "Search failed" });
  }
});

// ============================================================================
// GET /api/admin/health - System health check
// ============================================================================
router.get("/health", async (req, res) => {
  try {
    const checks = {
      database: true, // If we're here, DB works
      diskSpace: checkDiskSpace(),
      backupAge: checkBackupAge(),
      turnstile: checkTurnstileConfig(),
      discordWebhook: checkDiscordWebhook(),
      smtp: checkSMTPConfig(),
    };

    res.json(checks);
  } catch (err) {
    console.error("GET /health error:", err);
    res.status(500).json({ error: "Health check failed" });
  }
});

// ============================================================================
// GET /api/admin/notifications - Get admin notifications
// ============================================================================
router.get("/notifications", async (req, res) => {
  try {
    // TODO: Implement notifications store
    res.json({ notifications: [], unreadCount: 0 });
  } catch (err) {
    console.error("GET /notifications error:", err);
    res.status(500).json({ error: "Failed to load notifications" });
  }
});

// ============================================================================
// POST /api/admin/notifications/:id/read - Mark notification read
// ============================================================================
router.post("/notifications/:id/read", async (req, res) => {
  try {
    // TODO: Implement
    res.json({ ok: true });
  } catch (err) {
    console.error("POST /notifications/:id/read error:", err);
    res.status(500).json({ error: "Failed to mark read" });
  }
});

// ============================================================================
// POST /api/admin/notifications/read-all - Mark all read
// ============================================================================
router.post("/notifications/read-all", async (req, res) => {
  try {
    // TODO: Implement
    res.json({ ok: true });
  } catch (err) {
    console.error("POST /notifications/read-all error:", err);
    res.status(500).json({ error: "Failed to mark all read" });
  }
});

// ============================================================================
// Helper Functions
// ============================================================================

function checkDiskSpace() {
  try {
    const stats = fs.statSync(".");
    // Simplified check - in reality you'd check actual disk space
    return true;
  } catch {
    return false;
  }
}

function checkBackupAge() {
  try {
    const backupDir = path.join(__dirname, "..", "data", "backups");
    if (!fs.existsSync(backupDir)) return false;

    const files = fs.readdirSync(backupDir).filter(f => f.endsWith(".tar.gz"));
    if (files.length === 0) return false;

    const latest = files
      .map(f => fs.statSync(path.join(backupDir, f)).mtime)
      .sort((a, b) => b - a)[0];

    const ageHours = (Date.now() - latest.getTime()) / (1000 * 60 * 60);
    return ageHours < 48; // Backup within 48 hours
  } catch {
    return false;
  }
}

function checkTurnstileConfig() {
  return !!(process.env.TURNSTILE_SECRET_KEY && process.env.TURNSTILE_SITE_KEY);
}

function checkDiscordWebhook() {
  return !!process.env.DISCORD_WEBHOOK_URL;
}

function checkSMTPConfig() {
  return !!(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

function formatCurrency(minor, currency) {
  const symbols = { NPR: "₨", INR: "₹", USD: "$" };
  const symbol = symbols[currency] || currency;
  return `${symbol}${(minor / 100).toLocaleString()}`;
}

module.exports = { createAdminApiRouter: () => router };