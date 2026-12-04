const crypto = require("crypto");
const express = require("express");
const bcrypt = require("bcryptjs");
const rateLimit = require("express-rate-limit");

const SESSION_COOKIE = "arcteryx_sid";
const MIN_PASSWORD_LEN = 10;
const VERIFY_TTL_MS = 24 * 60 * 60 * 1000;
const RESET_TTL_MS = 60 * 60 * 1000;

function apiError(res, status, code, message, extra = {}) {
  return res.status(status).json({ error: { code, message, ...extra } });
}

function createAuthLimiter() {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) => apiError(res, 429, "RATE_LIMITED", "Too many attempts. Please try again later."),
  });
}

function createMockApi({ readSeedJson }) {
  const router = express.Router();
  const usersByEmail = new Map();
  const usersById = new Map();
  const sessions = new Map();
  const verifyTokens = new Map();
  const resetTokens = new Map();
  const orders = new Map();
  const servers = new Map();
  const idempotencyStore = new Map();
  const lastResetUrlByEmail = new Map();

  const authLimiter = createAuthLimiter();

  function getSessionUser(req) {
    const sid = req.cookies && req.cookies[SESSION_COOKIE];
    if (!sid) return null;
    const session = sessions.get(sid);
    if (!session) return null;
    if (Date.now() > session.expiresAt) {
      sessions.delete(sid);
      return null;
    }
    return usersById.get(session.userId) || null;
  }

  function requireAuth(req, res, next) {
    const user = getSessionUser(req);
    if (!user) return apiError(res, 401, "UNAUTHENTICATED", "Please log in to continue.");
    req.user = user;
    return next();
  }

  function issueVerifyToken(user) {
    const token = crypto.randomBytes(24).toString("hex");
    verifyTokens.set(token, { userId: user.id, expiresAt: Date.now() + VERIFY_TTL_MS });
    return `/account/verify-email.html?token=${token}`;
  }

  function issueResetToken(user) {
    const token = crypto.randomBytes(24).toString("hex");
    resetTokens.set(token, { userId: user.id, expiresAt: Date.now() + RESET_TTL_MS });
    const url = `/account/reset.html?token=${token}`;
    lastResetUrlByEmail.set(user.email, url);
    return url;
  }

  // POST /api/auth/register
  router.post("/auth/register", authLimiter, async (req, res) => {
    const name = String(req.body?.name || "").trim();
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");

    if (!name || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return apiError(res, 400, "VALIDATION", "Please enter a valid name and email address.");
    }
    if (password.length < MIN_PASSWORD_LEN) {
      return apiError(res, 400, "VALIDATION", `Password must be at least ${MIN_PASSWORD_LEN} characters.`);
    }
    if (usersByEmail.has(email)) {
      return apiError(res, 409, "EMAIL_TAKEN", "An account with this email already exists.");
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const user = {
      id: `USR-${crypto.randomBytes(4).toString("hex").toUpperCase()}`,
      name,
      email,
      passwordHash,
      verified: false,
      createdAt: new Date().toISOString(),
    };
    usersByEmail.set(email, user);
    usersById.set(user.id, user);

    const demoVerificationUrl = issueVerifyToken(user);
    return res.status(201).json({
      ok: true,
      message: "Account created. Check your email to verify your address.",
      demoVerificationUrl,
    });
  });

  // POST /api/auth/verify-email
  router.post("/auth/verify-email", (req, res) => {
    const token = String(req.body?.token || "").trim();
    if (!token) return apiError(res, 400, "TOKEN_INVALID", "Verification token is missing or invalid.");

    const record = verifyTokens.get(token);
    if (!record || Date.now() > record.expiresAt) {
      verifyTokens.delete(token);
      return apiError(res, 400, "TOKEN_INVALID", "This verification link is invalid or has expired.");
    }

    verifyTokens.delete(token);
    const user = usersById.get(record.userId);
    if (!user) return apiError(res, 400, "TOKEN_INVALID", "This verification link is invalid or has expired.");

    user.verified = true;
    return res.json({ ok: true, message: "Email verified. You can now log in." });
  });

  // POST /api/auth/resend-verification
  router.post("/auth/resend-verification", authLimiter, (req, res) => {
    const email = String(req.body?.email || "").trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return apiError(res, 400, "VALIDATION", "Please enter a valid email address.");
    }
    const user = usersByEmail.get(email);
    let demoVerificationUrl;
    if (user && !user.verified) {
      demoVerificationUrl = issueVerifyToken(user);
    }
    return res.json({
      ok: true,
      message: "If an unverified account exists for that email, a new verification link has been sent.",
      ...(demoVerificationUrl ? { demoVerificationUrl } : {}),
    });
  });

  // POST /api/auth/login
  router.post("/auth/login", authLimiter, async (req, res) => {
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");

    if (!email || !password) {
      return apiError(res, 400, "VALIDATION", "Please enter your email and password.");
    }

    const user = usersByEmail.get(email);
    const match = user ? await bcrypt.compare(password, user.passwordHash) : false;
    if (!user || !match) {
      return apiError(res, 401, "INVALID_CREDENTIALS", "Invalid email or password.");
    }
    if (!user.verified) {
      return apiError(res, 403, "EMAIL_NOT_VERIFIED", "Please verify your email address before logging in.");
    }

    const sid = crypto.randomBytes(32).toString("hex");
    sessions.set(sid, { userId: user.id, expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000 });
    res.cookie(SESSION_COOKIE, sid, {
      httpOnly: true,
      sameSite: "strict",
      path: "/",
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

    return res.json({ ok: true, user: { id: user.id, name: user.name, email: user.email } });
  });

  // POST /api/auth/logout
  router.post("/auth/logout", (req, res) => {
    const sid = req.cookies && req.cookies[SESSION_COOKIE];
    if (sid) sessions.delete(sid);
    res.clearCookie(SESSION_COOKIE, { httpOnly: true, sameSite: "strict", path: "/" });
    return res.json({ ok: true });
  });

  // GET /api/auth/me
  router.get("/auth/me", (req, res) => {
    const user = getSessionUser(req);
    if (!user) return apiError(res, 401, "UNAUTHENTICATED", "Not logged in.");
    return res.json({ user: { id: user.id, name: user.name, email: user.email } });
  });

  // POST /api/auth/forgot (never reveals whether the email exists)
  router.post("/auth/forgot", authLimiter, (req, res) => {
    const email = String(req.body?.email || "").trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return apiError(res, 400, "VALIDATION", "Please enter a valid email address.");
    }
    const user = usersByEmail.get(email);
    if (user) {
      const url = issueResetToken(user);
      console.log(`[MOCK_API] Password reset link for ${email}: ${url}`);
    }
    return res.json({
      ok: true,
      message: "If an account with that email exists, a password reset link has been sent.",
    });
  });

  // POST /api/auth/reset
  router.post("/auth/reset", async (req, res) => {
    const token = String(req.body?.token || "").trim();
    const password = String(req.body?.password || "");
    if (!token) return apiError(res, 400, "TOKEN_INVALID", "Reset token is missing or invalid.");
    if (password.length < MIN_PASSWORD_LEN) {
      return apiError(res, 400, "VALIDATION", `Password must be at least ${MIN_PASSWORD_LEN} characters.`);
    }

    const record = resetTokens.get(token);
    if (!record || Date.now() > record.expiresAt) {
      resetTokens.delete(token);
      return apiError(res, 400, "TOKEN_INVALID", "This reset link is invalid or has expired.");
    }

    resetTokens.delete(token);
    const user = usersById.get(record.userId);
    if (!user) return apiError(res, 400, "TOKEN_INVALID", "This reset link is invalid or has expired.");

    user.passwordHash = await bcrypt.hash(password, 10);
    return res.json({ ok: true, message: "Password updated. You can now log in." });
  });

  // POST /api/auth/change-password
  router.post("/auth/change-password", requireAuth, async (req, res) => {
    const currentPassword = String(req.body?.currentPassword || "");
    const newPassword = String(req.body?.newPassword || "");

    if (!currentPassword || newPassword.length < MIN_PASSWORD_LEN) {
      return apiError(res, 400, "VALIDATION", `New password must be at least ${MIN_PASSWORD_LEN} characters.`);
    }
    const valid = await bcrypt.compare(currentPassword, req.user.passwordHash);
    if (!valid) {
      return apiError(res, 401, "INVALID_CREDENTIALS", "Current password is incorrect.");
    }
    req.user.passwordHash = await bcrypt.hash(newPassword, 10);
    return res.json({ ok: true, message: "Password updated." });
  });

  // GET /api/catalog
  router.get("/catalog", (req, res) => {
    return res.json({
      plans: readSeedJson("plans") || [],
      addons: readSeedJson("addons") || [],
      software: readSeedJson("software") || [],
      locations: readSeedJson("locations") || [],
    });
  });

  // POST /api/orders
  router.post("/orders", requireAuth, (req, res) => {
    const idemKey = String(req.get("Idempotency-Key") || "").trim();
    if (!idemKey) {
      return apiError(res, 400, "VALIDATION", "Missing Idempotency-Key header.");
    }
    const cacheKey = `${req.user.id}:${idemKey}`;
    if (idempotencyStore.has(cacheKey)) {
      return res.status(200).json(idempotencyStore.get(cacheKey));
    }

    const { planId, billingPeriod, addons = [], softwareId, version, serverName, locationId, currency } = req.body || {};
    const cleanPlanId = String(planId || "").trim();
    if (cleanPlanId.toLowerCase().includes("full")) {
      return apiError(res, 409, "OUT_OF_CAPACITY", "This plan is sold out right now.");
    }

    const plans = readSeedJson("plans") || [];
    const plan = plans.find((p) => p.id === cleanPlanId && p.enabled !== false);
    if (!plan) {
      return apiError(res, 400, "PLAN_UNAVAILABLE", "Selected plan is not available.");
    }

    const cleanPeriod = String(billingPeriod || "").trim();
    const periods = Array.isArray(plan.billingPeriods) ? plan.billingPeriods : ["monthly"];
    if (!periods.includes(cleanPeriod)) {
      return apiError(res, 400, "VALIDATION", "Invalid billing period.", { step: 1 });
    }

    const cleanName = String(serverName || "").trim();
    if (!/^[a-zA-Z0-9-]{3,32}$/.test(cleanName)) {
      return apiError(res, 400, "VALIDATION", "Server name must be 3 to 32 letters, numbers, or hyphens.", { step: 4 });
    }

    const softwareList = readSeedJson("software") || [];
    const sw = softwareList.find((s) => s.id === softwareId);
    if (!sw) {
      return apiError(res, 400, "VALIDATION", "Please select a valid server software.", { step: 3 });
    }
    if ((sw.supportsPlugins && !plan.supports?.plugins) || (sw.supportsMods && !plan.supports?.mods)) {
      return apiError(res, 400, "VALIDATION", "Selected software is not allowed on this plan.", { step: 3 });
    }

    const locations = readSeedJson("locations") || [];
    if (!locations.find((l) => l.id === locationId)) {
      return apiError(res, 400, "VALIDATION", "Please select a valid location.", { step: 5 });
    }

    const curr = currency === "INR" ? "INR" : currency === "NPR" ? "NPR" : null;
    if (!curr) return apiError(res, 400, "VALIDATION", "Currency must be NPR or INR.", { step: 6 });

    const addonCatalog = readSeedJson("addons") || [];
    let total = Number(plan.prices?.[curr] || 0);
    const chosenAddons = Array.isArray(addons) ? addons : [];
    chosenAddons.forEach((entry) => {
      const found = addonCatalog.find((a) => a.id === entry.id && a.enabled !== false);
      const qty = Number(entry.quantity || 0);
      if (found && qty > 0 && Number.isFinite(Number(found.prices?.[curr]))) {
        total += Number(found.prices[curr]) * qty;
      }
    });

    const orderId = `ORD-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
    const serverId = `SRV-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
    const order = {
      id: orderId,
      userId: req.user.id,
      serverId,
      planId: plan.id,
      planName: plan.name,
      billingPeriod: cleanPeriod,
      addons: chosenAddons,
      softwareId: sw.id,
      version: String(version || sw.versions?.[0] || ""),
      serverName: cleanName,
      locationId,
      currency: curr,
      estimatedTotal: total,
      status: "PENDING_PAYMENT",
      createdAt: new Date().toISOString(),
    };
    const server = {
      id: serverId,
      userId: req.user.id,
      orderId,
      serverName: cleanName,
      state: "PENDING_PAYMENT",
      address: `${cleanName.toLowerCase()}.in.example:25565`,
      updatedAt: new Date().toISOString(),
    };

    orders.set(orderId, order);
    servers.set(serverId, server);
    const responseBody = { order };
    idempotencyStore.set(cacheKey, responseBody);
    return res.status(201).json(responseBody);
  });

  // GET /api/orders/:id
  router.get("/orders/:id", requireAuth, (req, res) => {
    const order = orders.get(req.params.id);
    if (!order || order.userId !== req.user.id) {
      return apiError(res, 404, "VALIDATION", "Order not found.");
    }
    return res.json({ order });
  });

  // GET /api/servers/:id/status
  router.get("/servers/:id/status", requireAuth, (req, res) => {
    const server = servers.get(req.params.id);
    if (!server || server.userId !== req.user.id) {
      return apiError(res, 404, "VALIDATION", "Server not found.");
    }
    const settings = readSeedJson("settings") || {};
    return res.json({
      id: server.id,
      orderId: server.orderId,
      serverName: server.serverName,
      state: server.state,
      address: server.state === "ACTIVE" ? server.address : "",
      panelUrl: settings.panelUrl || "[TODO]",
      updatedAt: server.updatedAt,
    });
  });

  // Demo-only endpoint: mark a server/order as paid -> PROVISIONING (8s) -> ACTIVE
  router.post("/mock/servers/:id/mark-paid", requireAuth, (req, res) => {
    const server = servers.get(req.params.id);
    if (!server || server.userId !== req.user.id) {
      return apiError(res, 404, "VALIDATION", "Server not found.");
    }
    server.state = "PROVISIONING";
    server.updatedAt = new Date().toISOString();
    const order = orders.get(server.orderId);
    if (order) order.status = "PAID";

    setTimeout(() => {
      server.state = "ACTIVE";
      server.updatedAt = new Date().toISOString();
    }, 8000);

    return res.json({ ok: true, state: server.state });
  });

  // Demo-only helper for automated/manual forgot-password verification without leaking in /auth/forgot
  router.get("/mock/demo-reset-link", (req, res) => {
    const email = String(req.query.email || "").trim().toLowerCase();
    return res.json({ resetUrl: lastResetUrlByEmail.get(email) || null });
  });

  return router;
}

module.exports = { createMockApi };
