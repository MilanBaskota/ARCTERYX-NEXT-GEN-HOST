/**
 * ARCTERYX | NEXT-GEN HOST — Customer Account API Routes
 * Handles /api/account/* endpoints
 */

const express = require("express");
const { requireCustomerSession } = require("./customerSession");
const { readCustomersSync } = require("./customerStore");
const { readServersSync } = require("./serverStore");
const { readPaymentsSync } = require("./paymentStore");
const { readAllRequestsSync } = require("./requests");
const { readAccountsSync } = require("./accounts");
const { writeAccountsAtomic, updateAccountById } = require("./accounts");
const { withAccountsLock } = require("./accounts");
const { hashCustomerPassword } = require("./accounts");
const crypto = require("crypto");

const router = express.Router();

// All routes require customer authentication
router.use(requireCustomerSession());

// ============================================================================
// GET /api/account/me - Get current user profile
// ============================================================================
router.get("/me", async (req, res) => {
  try {
    const account = req.customerAccount;
    const customer = findCustomerForAccount(account);

    res.json({
      id: account.id,
      name: account.name,
      email: account.email,
      createdAt: account.createdAt,
      emailVerified: account.emailVerified || false,
      lastLoginAt: account.lastLoginAt,
      passwordChangedAt: account.passwordChangedAt,
      contactMethod: customer?.contactMethod || "",
      contact: customer?.contact || "",
      country: customer?.country || "",
      preferences: account.preferences || {},
    });
  } catch (err) {
    console.error("GET /me error:", err);
    res.status(500).json({ error: "Failed to load profile" });
  }
});

// ============================================================================
// PUT /api/account/me - Update profile
// ============================================================================
router.put("/me", async (req, res) => {
  try {
    const { name, email, contactMethod, contact, country } = req.body || {};
    const accountId = req.customer.id;

    // Update account
    const updated = await updateAccountById(accountId, async (acc) => {
      if (typeof name === "string" && name.trim()) acc.name = name.trim();
      if (typeof email === "string" && email.trim()) acc.email = email.trim().toLowerCase();
      return acc;
    });

    if (!updated) {
      return res.status(404).json({ error: "Account not found" });
    }

    // Update customer record
    const customers = readCustomersSync();
    const customerIdx = customers.findIndex(c => c.contact === updated.email);
    if (customerIdx !== -1) {
      const customer = { ...customers[customerIdx] };
      if (contactMethod) customer.contactMethod = contactMethod;
      if (contact) customer.contact = contact;
      if (country) customer.country = country;
      customer.updatedAt = new Date().toISOString();
      customers[customerIdx] = customer;
      await writeCustomersAtomic(customers);
    }

    res.json({ ok: true });
  } catch (err) {
    console.error("PUT /me error:", err);
    res.status(500).json({ error: "Failed to update profile" });
  }
});

// ============================================================================
// GET /api/account/servers - Get customer's servers
// ============================================================================
router.get("/servers", async (req, res) => {
  try {
    const customerIds = getCustomerIdsForAccount(req.customerAccount);
    const servers = readServersSync().filter(s => customerIds.has(s.customerId));

    // Add panel URLs
    const panelBase = process.env.PTERODACTYL_URL || "";
    const serversWithPanel = servers.map(s => ({
      ...s,
      panelUrl: s.panelServerId && panelBase ? `${panelBase}/server/${s.panelServerId}` : null,
    }));

    res.json({ servers: serversWithPanel });
  } catch (err) {
    console.error("GET /servers error:", err);
    res.status(500).json({ error: "Failed to load servers" });
  }
});

// ============================================================================
// GET /api/account/requests - Get customer's requests
// ============================================================================
router.get("/requests", async (req, res) => {
  try {
    const account = req.customerAccount;
    const customerIds = getCustomerIdsForAccount(account);
    const email = String(account.email || "").trim().toLowerCase();
    const limit = parseInt(req.query.limit) || 50;
    const status = req.query.status;

    const requests = readAllRequestsSync()
      .filter(r =>
        customerIds.has(r.customerId) ||
        (r.accountEmail && String(r.accountEmail).trim().toLowerCase() === email) ||
        (String(r.contactMethod || "").trim().toLowerCase() === "email" &&
          String(r.contact || "").trim().toLowerCase() === email)
      )
      .filter(r => !status || r.status === status)
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .slice(0, limit);

    res.json({ requests });
  } catch (err) {
    console.error("GET /requests error:", err);
    res.status(500).json({ error: "Failed to load requests" });
  }
});

// ============================================================================
// GET /api/account/stats - Get dashboard stats
// ============================================================================
router.get("/stats", async (req, res) => {
  try {
    const customerIds = getCustomerIdsForAccount(req.customerAccount);
    const servers = readServersSync().filter(s => customerIds.has(s.customerId));
    const payments = readPaymentsSync().filter(p => customerIds.has(p.customerId));

    const activeServers = servers.filter(s => s.status === "active").length;
    const pendingRenewals = servers.filter(s => {
      if (s.status !== "active" || !s.renewsOn) return false;
      const renewDate = new Date(s.renewsOn);
      const now = new Date();
      const diffDays = Math.ceil((renewDate - now) / (1000 * 60 * 60 * 24));
      return diffDays >= 0 && diffDays <= 7;
    }).length;

    const unpaidInvoices = payments.filter(p => p.status === "pending").length;
    const openTickets = 0; // TODO: implement tickets

    res.json({
      activeServers,
      pendingRenewals,
      unpaidInvoices,
      openTickets,
      serverTrend: { value: 0, direction: "neutral" },
      renewalTrend: { value: 0, direction: "neutral" },
      ticketTrend: { value: 0, direction: "neutral" },
      invoiceTrend: { value: 0, direction: "neutral" },
    });
  } catch (err) {
    console.error("GET /stats error:", err);
    res.status(500).json({ error: "Failed to load stats" });
  }
});

// ============================================================================
// GET /api/account/billing/summary - Get billing summary
// ============================================================================
router.get("/billing/summary", async (req, res) => {
  try {
    const customerIds = getCustomerIdsForAccount(req.customerAccount);
    const payments = readPaymentsSync().filter(p => customerIds.has(p.customerId));

    const recentPayments = payments
      .filter(p => p.status === "recorded")
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .slice(0, 5);

    const unpaidInvoices = payments
      .filter(p => p.status === "pending")
      .sort((a, b) => new Date(a.receivedOn) - new Date(b.receivedOn))
      .slice(0, 5);

    res.json({
      recentPayments: recentPayments.map(p => ({
        id: p.id,
        method: p.method,
        amountMinor: p.amountMinor,
        currency: p.currency,
        receivedOn: p.receivedOn,
        invoiceNumber: p.invoiceNumber,
      })),
      unpaidInvoices: unpaidInvoices.map(p => ({
        id: p.id,
        number: p.invoiceNumber || p.id,
        amountMinor: p.amountMinor,
        currency: p.currency,
        dueDate: p.receivedOn,
      })),
    });
  } catch (err) {
    console.error("GET /billing/summary error:", err);
    res.status(500).json({ error: "Failed to load billing summary" });
  }
});

// ============================================================================
// GET /api/account/invoices - Get invoices
// ============================================================================
router.get("/invoices", async (req, res) => {
  try {
    const customerIds = getCustomerIdsForAccount(req.customerAccount);
    const payments = readPaymentsSync().filter(p => customerIds.has(p.customerId));

    // Group payments by invoice
    const invoices = [];
    const seen = new Set();

    for (const p of payments) {
      if (p.invoiceNumber && !seen.has(p.invoiceNumber)) {
        seen.add(p.invoiceNumber);
        const related = payments.filter(x => x.invoiceNumber === p.invoiceNumber);
        const totalMinor = related.reduce((sum, x) => sum + (x.kind === "payment" ? x.amountMinor : -x.amountMinor), 0);
        const paidMinor = related.filter(x => x.kind === "payment" && x.status === "recorded").reduce((sum, x) => sum + x.amountMinor, 0);

        invoices.push({
          id: p.invoiceNumber,
          number: p.invoiceNumber,
          amountMinor: totalMinor,
          paidMinor,
          currency: p.currency,
          status: paidMinor >= totalMinor ? "paid" : paidMinor > 0 ? "partial" : "pending",
          dueDate: p.receivedOn,
          createdAt: p.createdAt,
          items: related.map(x => ({
            description: `${x.method} payment`,
            quantity: 1,
            unitPriceMinor: x.amountMinor,
            totalMinor: x.amountMinor,
          })),
        });
      }
    }

    res.json({ invoices: invoices.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)) });
  } catch (err) {
    console.error("GET /invoices error:", err);
    res.status(500).json({ error: "Failed to load invoices" });
  }
});

// ============================================================================
// GET /api/account/payments - Get payments
// ============================================================================
router.get("/payments", async (req, res) => {
  try {
    const customerIds = getCustomerIdsForAccount(req.customerAccount);
    const payments = readPaymentsSync()
      .filter(p => customerIds.has(p.customerId))
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

    res.json({ payments });
  } catch (err) {
    console.error("GET /payments error:", err);
    res.status(500).json({ error: "Failed to load payments" });
  }
});

// ============================================================================
// POST /api/account/payments/submit - Submit payment confirmation
// ============================================================================
router.post("/payments/submit", async (req, res) => {
  try {
    // This would use multer for file upload
    // For now, return not implemented
    res.status(501).json({ error: "Payment submission not yet implemented" });
  } catch (err) {
    console.error("POST /payments/submit error:", err);
    res.status(500).json({ error: "Failed to submit payment" });
  }
});

// ============================================================================
// GET /api/account/tickets - Get tickets
// ============================================================================
router.get("/tickets", async (req, res) => {
  try {
    // TODO: Implement ticket store
    res.json({ tickets: [] });
  } catch (err) {
    console.error("GET /tickets error:", err);
    res.status(500).json({ error: "Failed to load tickets" });
  }
});

// ============================================================================
// POST /api/account/tickets - Create ticket
// ============================================================================
router.post("/tickets", async (req, res) => {
  try {
    // TODO: Implement ticket creation
    res.status(501).json({ error: "Ticket creation not yet implemented" });
  } catch (err) {
    console.error("POST /tickets error:", err);
    res.status(500).json({ error: "Failed to create ticket" });
  }
});

// ============================================================================
// GET /api/account/tickets/:id - Get ticket detail
// ============================================================================
router.get("/tickets/:id", async (req, res) => {
  try {
    // TODO: Implement ticket detail
    res.status(404).json({ error: "Ticket not found" });
  } catch (err) {
    console.error("GET /tickets/:id error:", err);
    res.status(500).json({ error: "Failed to load ticket" });
  }
});

// ============================================================================
// POST /api/account/tickets/:id/reply - Reply to ticket
// ============================================================================
router.post("/tickets/:id/reply", async (req, res) => {
  try {
    // TODO: Implement ticket reply
    res.status(501).json({ error: "Ticket reply not yet implemented" });
  } catch (err) {
    console.error("POST /tickets/:id/reply error:", err);
    res.status(500).json({ error: "Failed to reply to ticket" });
  }
});

// ============================================================================
// GET /api/account/notifications - Get notifications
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
// POST /api/account/notifications/:id/read - Mark notification read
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
// POST /api/account/notifications/read-all - Mark all read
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
// GET /api/account/preferences - Get preferences
// ============================================================================
router.get("/preferences", async (req, res) => {
  try {
    const account = req.customerAccount;
    const prefs = account.preferences || {
      emailNotifications: true,
      marketingEmails: false,
      maintenanceAlerts: true,
      autoRenew: false,
    };
    res.json(prefs);
  } catch (err) {
    console.error("GET /preferences error:", err);
    res.status(500).json({ error: "Failed to load preferences" });
  }
});

// ============================================================================
// PUT /api/account/preferences - Update preferences
// ============================================================================
router.put("/preferences", async (req, res) => {
  try {
    const accountId = req.customer.id;
    const prefs = req.body;

    await updateAccountById(accountId, async (acc) => {
      acc.preferences = { ...acc.preferences, ...prefs };
      return acc;
    });

    res.json({ ok: true });
  } catch (err) {
    console.error("PUT /preferences error:", err);
    res.status(500).json({ error: "Failed to update preferences" });
  }
});

// ============================================================================
// GET /api/account/sessions - Get active sessions
// ============================================================================
router.get("/sessions", async (req, res) => {
  try {
    // TODO: Implement session tracking
    res.json({ sessions: [] });
  } catch (err) {
    console.error("GET /sessions error:", err);
    res.status(500).json({ error: "Failed to load sessions" });
  }
});

// ============================================================================
// DELETE /api/account/sessions - Revoke all other sessions
// ============================================================================
router.delete("/sessions", async (req, res) => {
  try {
    const accountId = req.customer.id;
    await updateAccountById(accountId, async (acc) => {
      acc.sessionsValidAfter = Date.now();
      return acc;
    });
    res.json({ ok: true });
  } catch (err) {
    console.error("DELETE /sessions error:", err);
    res.status(500).json({ error: "Failed to revoke sessions" });
  }
});

// ============================================================================
// DELETE /api/account/sessions/:id - Revoke specific session
// ============================================================================
router.delete("/sessions/:id", async (req, res) => {
  try {
    // TODO: Implement individual session revocation
    res.json({ ok: true });
  } catch (err) {
    console.error("DELETE /sessions/:id error:", err);
    res.status(500).json({ error: "Failed to revoke session" });
  }
});

// ============================================================================
// PUT /api/account/password - Change password
// ============================================================================
router.put("/password", async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    const accountId = req.customer.id;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({ error: "Current and new password required" });
    }

    if (newPassword.length < 10) {
      return res.status(400).json({ error: "Password must be at least 10 characters" });
    }

    const account = req.customerAccount;
    const bcrypt = require("bcryptjs");
    const valid = await bcrypt.compare(currentPassword, account.passwordHash);

    if (!valid) {
      return res.status(401).json({ error: "Current password is incorrect" });
    }

    const passwordHash = await hashCustomerPassword(newPassword);
    await updateAccountById(accountId, async (acc) => {
      acc.passwordHash = passwordHash;
      acc.passwordChangedAt = Date.now();
      acc.sessionsValidAfter = Date.now(); // Revoke all sessions
      return acc;
    });

    res.json({ ok: true });
  } catch (err) {
    console.error("PUT /password error:", err);
    res.status(500).json({ error: "Failed to change password" });
  }
});

// ============================================================================
// DELETE /api/account/me - Delete account
// ============================================================================
router.delete("/me", async (req, res) => {
  try {
    const accountId = req.customer.id;

    await withAccountsLock(async () => {
      const accounts = readAccountsSync();
      const idx = accounts.findIndex(a => a.id === accountId);
      if (idx !== -1) {
        accounts.splice(idx, 1);
        await writeAccountsAtomic(accounts);
      }
    });

    res.json({ ok: true });
  } catch (err) {
    console.error("DELETE /me error:", err);
    res.status(500).json({ error: "Failed to delete account" });
  }
});

// ============================================================================
// Helper Functions
// ============================================================================

function findCustomerForAccount(account) {
  if (!account) return null;
  const customers = readCustomersSync();
  const email = String(account.email || "").trim().toLowerCase();
  return (
    customers.find(
      c =>
        c &&
        ((account.id && c.accountId === account.id) ||
          (email &&
            String(c.contactMethod || "").trim().toLowerCase() === "email" &&
            String(c.contact || "").trim().toLowerCase() === email))
    ) || null
  );
}

function getCustomerIdsForAccount(account) {
  const ids = new Set();
  if (account?.id) ids.add(account.id);
  const customer = findCustomerForAccount(account);
  if (customer?.id) ids.add(customer.id);
  return ids;
}

async function writeCustomersAtomic(customers) {
  const { writeStaffAtomic } = require("./staff");
  await writeStaffAtomic(customers, require("./customerStore").DEFAULT_CUSTOMERS_FILE);
}

module.exports = { createAccountApiRouter: () => router };