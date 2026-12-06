const express = require("express");
const {
  DEFAULT_CUSTOMERS_FILE,
  readCustomersSync,
  createCustomerManual,
  updateCustomer,
} = require("./customerStore");
const { DEFAULT_REQUESTS_FILE, DEFAULT_STATE_FILE, readRequestsSafe, readStateMapSync, getRequestState } = require("./requestState");
const { DEFAULT_SERVERS_FILE, readServersSync } = require("./serverStore");
const { DEFAULT_PAYMENTS_FILE, readPaymentsSync } = require("./paymentStore");
const { requirePermission } = require("./permissions");
const { DEFAULT_AUDIT_FILE, logAudit } = require("./audit");
const { applyAdminRouteSecurity } = require("./adminMiddleware");

function createAdminCustomersRouter({
  isProd = false,
  customersFile = DEFAULT_CUSTOMERS_FILE,
  requestsFile = DEFAULT_REQUESTS_FILE,
  reqStateFile = DEFAULT_STATE_FILE,
  serversFile = DEFAULT_SERVERS_FILE,
  paymentsFile = DEFAULT_PAYMENTS_FILE,
  auditFile = DEFAULT_AUDIT_FILE,
  nowFn = () => Date.now(),
} = {}) {
  const router = express.Router();
  router.use(...applyAdminRouteSecurity({ isProd }));

  router.get("/", requirePermission("customers.read"), (req, res) => {
    const records = readCustomersSync(customersFile);
    const status = typeof req.query.status === "string" ? req.query.status.trim() : "";
    const q = typeof req.query.q === "string" ? req.query.q.trim().toLowerCase() : "";

    let filtered = [...records].reverse();
    if (status && status !== "all") {
      filtered = filtered.filter((c) => c.status === status);
    }
    if (q) {
      filtered = filtered.filter(
        (c) =>
          String(c.id || "").toLowerCase().includes(q) ||
          String(c.displayName || "").toLowerCase().includes(q) ||
          String(c.contact || "").toLowerCase().includes(q)
      );
    }

    const rawLimit = Number(req.query.limit);
    const limit = Number.isInteger(rawLimit) && rawLimit >= 1 ? Math.min(100, rawLimit) : 25;
    const rawPage = Number(req.query.page);
    const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1;
    const total = filtered.length;
    const start = (page - 1) * limit;
    const items = filtered.slice(start, start + limit);

    return res.json({ items, total, page, limit });
  });

  router.get("/:id", requirePermission("customers.read"), async (req, res) => {
    const id = String(req.params.id || "").trim();
    const customers = readCustomersSync(customersFile);
    const customer = customers.find((c) => c && c.id === id);
    if (!customer) {
      return res.status(404).json({ error: { code: "NOT_FOUND", message: "Customer not found." } });
    }

    const refSet = new Set(Array.isArray(customer.requestReferences) ? customer.requestReferences : []);
    const { records: allReqs } = readRequestsSafe(requestsFile);
    const stateMap = readStateMapSync(reqStateFile);
    const requests = allReqs
      .filter((r) => refSet.has(r.reference))
      .map((r) => ({
        reference: r.reference,
        createdAt: r.createdAt,
        planName: r.planName || r.planId,
        currency: r.currency,
        quotedPrice: r.quotedPrice,
        status: getRequestState(stateMap, r.reference).status,
      }));

    const servers = readServersSync(serversFile).filter((s) => s && s.customerId === id);
    const payments = readPaymentsSync(paymentsFile).filter(
      (p) => p && p.status === "recorded" && refSet.has(p.requestReference)
    );
    const paymentTotals = { NPR: 0, INR: 0 };
    for (const p of payments) {
      if (paymentTotals[p.currency] !== undefined) {
        paymentTotals[p.currency] += p.kind === "refund" ? -p.amountMinor : p.amountMinor;
      }
    }

    await logAudit(
      req.admin?.id || "anonymous",
      "customer.view",
      { result: "success", ip: req.ip, userAgent: req.get("user-agent"), id },
      auditFile
    );

    return res.json({ customer, requests, servers, paymentTotals });
  });

  router.post("/", requirePermission("customers.write"), async (req, res) => {
    const outcome = await createCustomerManual(req.body, { nowMs: nowFn(), customersFile });
    if (!outcome.ok) {
      return res.status(outcome.statusCode).json({
        error: { code: outcome.code, message: outcome.message, fields: outcome.fields, existingId: outcome.existingId },
      });
    }
    await logAudit(
      req.admin?.id || "anonymous",
      "customer.create",
      { result: "success", ip: req.ip, userAgent: req.get("user-agent"), id: outcome.customer.id },
      auditFile
    );
    return res.status(201).json({ ok: true, customer: outcome.customer });
  });

  router.patch("/:id", requirePermission("customers.write"), async (req, res) => {
    const id = String(req.params.id || "").trim();
    const body = req.body && typeof req.body === "object" ? req.body : {};
    if (!Number.isInteger(body.expectedVersion) || body.expectedVersion < 0) {
      return res.status(400).json({ error: { code: "VALIDATION", message: "expectedVersion must be a non-negative integer." } });
    }
    const outcome = await updateCustomer(id, {
      displayName: body.displayName,
      notes: body.notes,
      status: body.status,
      expectedVersion: body.expectedVersion,
      nowMs: nowFn(),
      customersFile,
    });
    if (!outcome.ok) {
      return res.status(outcome.statusCode).json({ error: { code: outcome.code, message: outcome.message } });
    }
    await logAudit(
      req.admin?.id || "anonymous",
      "customer.update",
      {
        result: "success",
        ip: req.ip,
        userAgent: req.get("user-agent"),
        id,
        changedFields: outcome.changedFields,
      },
      auditFile
    );
    return res.json({ ok: true, customer: outcome.customer });
  });

  return router;
}

module.exports = {
  createAdminCustomersRouter,
};
