// Load environment variables from .env (if the file exists locally)
require("dotenv").config();

const fs = require("fs");
const path = require("path");
const express = require("express");
const helmet = require("helmet");
const cookieParser = require("cookie-parser");
const { createMockApi } = require("./lib/mockApi");
const { createRequestsRouter } = require("./lib/requestsRoute");
const { createContactRouter } = require("./lib/contactRoute");
const { createAdminAuthRouter } = require("./lib/adminAuthRoute");
const { createAdminCatalogRouter } = require("./lib/adminCatalogRoute");
const { createAdminRequestsRouter } = require("./lib/adminRequestsRoute");
const { createAdminMessagesRouter } = require("./lib/adminMessagesRoute");
const { createAdminDashboardRouter } = require("./lib/adminDashboardRoute");
const { createAdminPaymentsRouter } = require("./lib/adminPaymentsRoute");
const { createAdminCustomersRouter } = require("./lib/adminCustomersRoute");
const { createAdminServersRouter } = require("./lib/adminServersRoute");
const { createAdminCapacityRouter } = require("./lib/adminCapacityRoute");
const { createAdminContentRouter } = require("./lib/adminContentRoute");
const { createAdminBackupRouter } = require("./lib/adminBackupRoute");
const { createAdminStaffRouter } = require("./lib/adminStaffRoute");
const { createAdminAuditRouter } = require("./lib/adminAuditRoute");
const { PUBLIC_SETTINGS_KEYS } = require("./lib/publicSettings");
const { verifyAdminSession, requireAdminSession } = require("./lib/adminSession");

const IS_PROD = process.env.NODE_ENV !== "development";

// Production safety guard: never allow the in-memory mock API in production
if (IS_PROD && process.env.MOCK_API === "true") {
  console.error("FATAL: MOCK_API=true is not allowed in production. Exiting.");
  process.exit(1);
}

// Production startup validation
if (IS_PROD) {
  const siteOrigin = typeof process.env.SITE_ORIGIN === "string" ? process.env.SITE_ORIGIN.trim() : "";
  if (!siteOrigin || !siteOrigin.startsWith("https://")) {
    console.error("FATAL: SITE_ORIGIN is missing or does not start with https:// in production. Exiting.");
    process.exit(1);
  }
  const requestSalt = typeof process.env.REQUEST_SALT === "string" ? process.env.REQUEST_SALT.trim() : "";
  if (!requestSalt || requestSalt.length < 32) {
    console.error("FATAL: REQUEST_SALT is missing or shorter than 32 characters in production. Exiting.");
    process.exit(1);
  }
  const adminJwtSecret = typeof process.env.ADMIN_JWT_SECRET === "string" ? process.env.ADMIN_JWT_SECRET.trim() : "";
  if (!adminJwtSecret || adminJwtSecret.length < 32) {
    console.error("FATAL: ADMIN_JWT_SECRET is missing or shorter than 32 characters in production. Exiting.");
    process.exit(1);
  }
  if (!process.env.TRUST_PROXY || !process.env.TRUST_PROXY.trim()) {
    console.warn("WARNING: TRUST_PROXY is empty. Rate limiting will use the direct socket IP.");
  }
  if (!process.env.DISCORD_WEBHOOK_URL || !process.env.DISCORD_WEBHOOK_URL.trim()) {
    console.warn("WARNING: DISCORD_WEBHOOK_URL is empty. New server requests will not send Discord notifications.");
  }
}

const IS_MOCK = !IS_PROD && process.env.MOCK_API === "true";

// Create the Express app and pick the port from .env or default to 3000
const app = express();
const PORT = Number(process.env.PORT) || 3000;

// Folders where our files live on disk
const ROOT_DIR = __dirname;
const PUBLIC_DIR = path.join(ROOT_DIR, "public");
const ADMIN_DIR = path.join(ROOT_DIR, "admin");
const ACCOUNT_DIR = path.join(ROOT_DIR, "account");
const DATA_DIR = path.join(ROOT_DIR, "data");

// Only allow reading these specific JSON seed files through /api/public/*
const ALLOWED_PUBLIC_DATA = new Set([
  "features",
  "settings",
  "plans",
  "addons",
  "faq",
  "announcements",
  "articles",
  "posts",
  "status",
  "popups",
  "software",
  "locations",
]);

app.use(
  helmet({
    hsts: false,
    contentSecurityPolicy: {
      useDefaults: false,
      reportOnly: false,
      directives: {
        defaultSrc: ["'none'"],
        scriptSrc: ["'self'", "https://challenges.cloudflare.com"],
        styleSrc: ["'self'"],
        imgSrc: ["'self'", "data:"],
        connectSrc: ["'self'"],
        frameSrc: ["https://challenges.cloudflare.com"],
        frameAncestors: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        objectSrc: ["'none'"],
      },
    },
  })
);
const rawTrustProxy = (process.env.TRUST_PROXY || "").trim().toLowerCase();
if (rawTrustProxy === "true") {
  app.set("trust proxy", true);
} else if (rawTrustProxy && /^\d+$/.test(rawTrustProxy)) {
  app.set("trust proxy", Number(rawTrustProxy));
} else {
  app.set("trust proxy", false);
}

app.use((req, res, next) => {
  if (req.secure) {
    res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  next();
});

// Mount /api/requests and /api/contact before global express.json() so their 20kb limits apply
const requestsRouter = createRequestsRouter({ readSeedJson, isProd: IS_PROD });
app.use("/api/requests", (req, res, next) => {
  try {
    const features = readSeedJson("features");
    if (!features || features.requests !== true) {
      return res.status(404).json({ error: "API route not found" });
    }
  } catch {
    return res.status(404).json({ error: "API route not found" });
  }
  return requestsRouter(req, res, next);
});

const contactRouter = createContactRouter({ isProd: IS_PROD });
app.use("/api/contact", (req, res, next) => {
  try {
    const features = readSeedJson("features");
    if (!features || features.contact !== true) {
      return res.status(404).json({ error: "API route not found" });
    }
  } catch {
    return res.status(404).json({ error: "API route not found" });
  }
  return contactRouter(req, res, next);
});

app.use(express.json());
app.use(cookieParser());

// Admin API headers + auth routes (protected endpoints require valid full session)
app.use("/api/admin", (req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Robots-Tag", "noindex");
  next();
});
app.use("/api/admin/auth", createAdminAuthRouter({ isProd: IS_PROD }));
app.use("/api/admin/catalog", requireAdminSession(), createAdminCatalogRouter({ isProd: IS_PROD }));
app.use("/api/admin/requests", requireAdminSession(), createAdminRequestsRouter({ isProd: IS_PROD }));
app.use("/api/admin/messages", requireAdminSession(), createAdminMessagesRouter({ isProd: IS_PROD }));
app.use("/api/admin/dashboard", requireAdminSession(), createAdminDashboardRouter({ isProd: IS_PROD }));
app.use("/api/admin/payments", requireAdminSession(), createAdminPaymentsRouter({ isProd: IS_PROD }));
app.use("/api/admin/customers", requireAdminSession(), createAdminCustomersRouter({ isProd: IS_PROD }));
app.use("/api/admin/servers", requireAdminSession(), createAdminServersRouter({ isProd: IS_PROD }));
app.use("/api/admin/capacity", requireAdminSession(), createAdminCapacityRouter({ isProd: IS_PROD }));
app.use("/api/admin/content", requireAdminSession(), createAdminContentRouter({ isProd: IS_PROD }));
app.use("/api/admin/backup", requireAdminSession(), createAdminBackupRouter({ isProd: IS_PROD }));
app.use("/api/admin/staff", requireAdminSession(), createAdminStaffRouter({ isProd: IS_PROD }));
app.use("/api/admin/audit", requireAdminSession(), createAdminAuditRouter({ isProd: IS_PROD }));
app.use("/api/admin", requireAdminSession(), (req, res) => {
  res.status(404).json({ error: "API route not found" });
});

function readSeedJson(name) {
  if (!ALLOWED_PUBLIC_DATA.has(name)) return null;
  const filePath = path.join(DATA_DIR, `${name}.json`);
  if (!fs.existsSync(filePath)) return null;
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function isAccountsEnabled() {
  if (!IS_PROD) return true;
  try {
    const features = readSeedJson("features");
    return Boolean(features && features.accounts === true);
  } catch {
    return false;
  }
}

// Public feature flags and settings
app.get("/api/public/features", (req, res, next) => {
  try {
    const data = readSeedJson("features");
    if (data === null) return res.status(404).json({ error: "Features seed not found" });
    return res.json(data);
  } catch (err) {
    return next(err);
  }
});

// Public settings keys imported from lib/publicSettings.js

function pickPublicSettings(settings) {
  if (!settings || typeof settings !== "object") return {};
  const out = {};
  for (const key of PUBLIC_SETTINGS_KEYS) {
    if (Object.prototype.hasOwnProperty.call(settings, key)) {
      out[key] = settings[key];
    }
  }
  return out;
}

app.get("/api/public/settings", (req, res, next) => {
  try {
    const data = readSeedJson("settings");
    if (data === null) return res.status(404).json({ error: "Settings seed not found" });
    return res.json(pickPublicSettings(data));
  } catch (err) {
    return next(err);
  }
});

// Demo status endpoint: ONLY mounted when MOCK_API=true and not in production
if (IS_MOCK) {
  app.get("/api/public/mock-status", (req, res) => {
    res.json({ demoMode: true });
  });
}

app.get("/api/public/:collection", (req, res, next) => {
  try {
    const data = readSeedJson(req.params.collection);
    if (data === null) return res.status(404).json({ error: "Public collection not found" });
    return res.json(data);
  } catch (err) {
    return next(err);
  }
});

// In production, block account/order/server/mock API paths with JSON 404
if (IS_PROD) {
  app.use(["/api/auth", "/api/orders", "/api/servers", "/api/mock"], (req, res) => {
    res.status(404).json({ error: "API route not found" });
  });
} else if (IS_MOCK) {
  app.use("/api", createMockApi({ readSeedJson }));
}

// Catch-all 404 for any unknown /api/* path — always return JSON
app.use("/api", (req, res) => {
  res.status(404).json({ error: "API route not found" });
});

// Serve static files ONLY from public/, admin/ (guarded), and (when enabled) account/
// Legacy /login and /login.html redirect directly to /admin/login.html
app.get(["/login", "/login.html"], (req, res) => {
  return res.redirect(302, "/admin/login.html");
});

const PUBLIC_ADMIN_PATHS = new Set(["/login.html"]);
app.use("/admin", async (req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Robots-Tag", "noindex");

  const relPath = req.path || "/";
  const isPublicAsset = /\.(css|js)$/i.test(relPath);
  if (PUBLIC_ADMIN_PATHS.has(relPath) || isPublicAsset) {
    return next();
  }

  const session = await verifyAdminSession(req);
  if (!session) {
    return res.redirect(302, "/admin/login.html");
  }
  return next();
}, express.static(ADMIN_DIR));
app.use("/account", (req, res, next) => {
  if (!isAccountsEnabled()) {
    return res.status(404).sendFile(path.join(PUBLIC_DIR, "404.html"));
  }
  return express.static(ACCOUNT_DIR)(req, res, next);
});
app.use(express.static(PUBLIC_DIR));

// Friendly 404 page for any unknown non-API route (including blocked /.env, /.git, /data, etc.)
app.use((req, res) => {
  res.status(404).sendFile(path.join(PUBLIC_DIR, "404.html"));
});

app.use((err, req, res, next) => {
  console.error("Server error:", err.message);
  if (req.path.startsWith("/api")) {
    return res.status(500).json({ error: "Internal server error" });
  }
  return res.status(500).send("Internal server error");
});

function warnPlaceholderPricesInProduction() {
  if (!IS_PROD) return;
  const flagged = [];
  for (const collection of ["plans", "addons"]) {
    const items = readSeedJson(collection);
    if (Array.isArray(items)) {
      items.forEach((item) => {
        if (item && item.placeholder === true) {
          flagged.push(`${collection}:${item.id || item.name}`);
        }
      });
    }
  }
  if (flagged.length > 0) {
    console.warn(`WARNING: Placeholder prices active in production: ${flagged.join(", ")}`);
  }
}

warnPlaceholderPricesInProduction();

app.locals.pickPublicSettings = pickPublicSettings;

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`ARCTERYX dev server listening on http://localhost:${PORT}`);
  });
}

module.exports = app;
