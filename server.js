// Load environment variables from .env (if the file exists locally)
require("dotenv").config();

const fs = require("fs");
const path = require("path");
const express = require("express");
const helmet = require("helmet");
const cookieParser = require("cookie-parser");
const { createRequestsRouter } = require("./lib/requestsRoute");
const { createContactRouter } = require("./lib/contactRoute");
const { createAuthRouter } = require("./lib/authRoute");
const { verifyCustomerSession, requireCustomerSession } = require("./lib/customerSession");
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
const { createAdminPopupsRouter } = require("./lib/adminPopupsRoute");
const { createAdminBackupRouter } = require("./lib/adminBackupRoute");
const { createAdminStaffRouter } = require("./lib/adminStaffRoute");
const { createAdminAuditRouter } = require("./lib/adminAuditRoute");
const { createAccountApiRouter } = require("./lib/accountApiRoute");
const { createAdminApiRouter } = require("./lib/adminApiRoute");
const { PUBLIC_SETTINGS_KEYS } = require("./lib/publicSettings");
const { verifyAdminSession, requireAdminSession } = require("./lib/adminSession");
const {
  getClientIp,
  createJsonRateLimiter,
  rejectUnexpectedMethods,
  requireJsonContentType,
  jsonBodyErrorHandler,
} = require("./lib/security");
const { isAllowedOrigin } = require("./lib/requestsRoute");
const { withFileLock } = require("./lib/stateStore");
const { writeStaffAtomic } = require("./lib/staff");
const { aggregateUptime, startUptimeSelfCheck } = require("./lib/uptime");
const {
  PUBLIC_COLLECTION_SERIALIZERS,
  serializeActivePopups,
} = require("./lib/publicData");

const IS_PROD = process.env.NODE_ENV !== "development";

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
  const customerJwtSecret = typeof process.env.JWT_SECRET === "string" ? process.env.JWT_SECRET.trim() : "";
  if (!customerJwtSecret || customerJwtSecret.length < 32) {
    console.error("FATAL: JWT_SECRET is missing or shorter than 32 characters in production. Exiting.");
    process.exit(1);
  }
  if (!process.env.TRUST_PROXY || !process.env.TRUST_PROXY.trim()) {
    console.warn("WARNING: TRUST_PROXY is empty. Rate limiting will use the direct socket IP.");
  }
  if (!process.env.DISCORD_WEBHOOK_URL || !process.env.DISCORD_WEBHOOK_URL.trim()) {
    console.warn("WARNING: DISCORD_WEBHOOK_URL is empty. New server requests will not send Discord notifications.");
  }
}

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

function isPublicStaticAssetPath(reqPath) {
  if (!reqPath || reqPath === "/" || reqPath.endsWith(".html")) return false;
  if (
    reqPath.startsWith("/css/") ||
    reqPath.startsWith("/js/") ||
    reqPath.startsWith("/img/") ||
    reqPath.startsWith("/uploads/") ||
    reqPath.startsWith("/fonts/") ||
    reqPath === "/favicon.ico" ||
    reqPath === "/sitemap.xml" ||
    reqPath === "/robots.txt"
  ) {
    return true;
  }
  return /\.(css|js|png|jpe?g|webp|gif|svg|ico|woff2?|ttf|eot|map|xml|txt)$/i.test(reqPath);
}

function isStaticAssetPath(reqPath) {
  if (isPublicStaticAssetPath(reqPath)) return true;
  if ((reqPath.startsWith("/admin/") || reqPath.startsWith("/account/")) && /\.(css|js)$/i.test(reqPath)) {
    return true;
  }
  return false;
}

function getRateLimitSetting(key, fallback) {
  try {
    const settings = readDataJson("settings");
    const val = Number(settings && settings.rateLimits && settings.rateLimits[key]);
    if (Number.isFinite(val) && val >= 1) return Math.floor(val);
  } catch {
    // Fallback to safe default
  }
  return fallback;
}

// Serve static assets BEFORE rate limiters so CSS/JS/img/uploads/fonts/favicon/sitemap/robots never consume API quota
const adminStaticAssets = express.static(ADMIN_DIR, { index: false });
app.use("/admin", (req, res, next) => {
  if (!/\.(css|js)$/i.test(req.path || "")) return next();
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Robots-Tag", "noindex");
  return adminStaticAssets(req, res, next);
});

const accountStaticAssets = express.static(ACCOUNT_DIR, { index: false });
app.use("/account", (req, res, next) => {
  if (!isAccountsEnabled() || !/\.(css|js)$/i.test(req.path || "")) return next();
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Robots-Tag", "noindex");
  return accountStaticAssets(req, res, next);
});

app.use(
  (req, res, next) => {
    if ((req.method !== "GET" && req.method !== "HEAD") || !isPublicStaticAssetPath(req.path)) {
      return next();
    }
    return express.static(PUBLIC_DIR, {
      index: false,
      setHeaders(res, filePath) {
        if (/\.(css|js|png|jpe?g|webp|svg|woff2?|ico)$/i.test(filePath)) {
          res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
        } else if (/\.(xml|txt)$/i.test(filePath)) {
          res.setHeader("Cache-Control", "public, max-age=300");
        }
      },
    })(req, res, next);
  }
);

const globalIpLimiter = createJsonRateLimiter({
  windowMs: 60 * 1000,
  max: () => getRateLimitSetting("globalPerMinute", 300),
  message: "Too many requests from this IP. Please try again later.",
  skip: (req) => !IS_PROD || isStaticAssetPath(req.path) || req.path.startsWith("/api/admin"),
});
app.use(globalIpLimiter);

const otherPostLimiter = createJsonRateLimiter({
  windowMs: 60 * 1000,
  max: () => getRateLimitSetting("postPerMinute", 30),
  message: "Too many write requests from this IP. Please try again later.",
  skip: (req) =>
    req.method === "GET" ||
    req.method === "HEAD" ||
    req.method === "OPTIONS" ||
    req.path.startsWith("/api/admin") ||
    req.path === "/api/auth/login" ||
    req.path === "/api/auth/register" ||
    req.path === "/api/auth/reset-with-code" ||
    req.path === "/api/contact" ||
    req.path === "/api/requests" ||
    req.path === "/api/public/articles/helpful",
});
app.use(otherPostLimiter);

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

app.use(express.json({ limit: "20kb" }));
app.use(cookieParser());

// Admin API headers + tiered staff limiter (auth/login keeps its own strict 10/15m limiter)
const adminApiLimiter = createJsonRateLimiter({
  windowMs: 60 * 1000,
  max: (req) =>
    req._adminStaffId
      ? getRateLimitSetting("adminApiPerMinute", 600)
      : getRateLimitSetting("publicApiPerMinute", 120),
  keyGenerator: (req) => (req._adminStaffId ? `staff:${req._adminStaffId}` : getClientIp(req)),
  message: "Too many admin API requests. Please wait a moment.",
  skip: (req) => req.path.startsWith("/auth/login"),
});

app.use("/api/admin", async (req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Robots-Tag", "noindex");
  if (!req.path.startsWith("/auth/login")) {
    try {
      const session = await verifyAdminSession(req);
      if (session && session.staffId) {
        req._adminStaffId = session.staffId;
      }
    } catch {
      // Unauthenticated / invalid cookie falls back to IP key
    }
  }
  return adminApiLimiter(req, res, next);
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
app.use("/api/admin/popups", requireAdminSession(), createAdminPopupsRouter({ isProd: IS_PROD }));
app.use("/api/admin/backup", requireAdminSession(), createAdminBackupRouter({ isProd: IS_PROD }));
app.use("/api/admin/staff", requireAdminSession(), createAdminStaffRouter({ isProd: IS_PROD }));
app.use("/api/admin/audit", requireAdminSession(), createAdminAuditRouter({ isProd: IS_PROD }));
app.use("/api/admin", requireAdminSession(), createAdminApiRouter());
app.use("/api/admin", requireAdminSession(), (req, res) => {
  res.status(404).json({ error: "API route not found" });
});

function readDataJson(name) {
  const filePath = path.join(DATA_DIR, `${name}.json`);
  if (!fs.existsSync(filePath)) return null;
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function readSeedJson(name) {
  if (!ALLOWED_PUBLIC_DATA.has(name)) return null;
  return readDataJson(name);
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

const publicApiLimiter = createJsonRateLimiter({
  windowMs: 60 * 1000,
  max: () => getRateLimitSetting("publicApiPerMinute", 120),
  message: "Too many public API requests. Please try again later.",
  skip: (req) => !IS_PROD || req.method !== "GET" || req.path === "/ping",
});

app.use("/api/public", publicApiLimiter);

const pingIpLimiter = createJsonRateLimiter({
  windowMs: 60 * 1000,
  max: 60,
  message: "Too many ping requests. Please wait a moment.",
});

const helpfulIpLimiter = createJsonRateLimiter({
  windowMs: 60 * 60 * 1000,
  max: 30,
  message: "Too many feedback submissions. Please try again later.",
});

app.get("/api/public/ping", pingIpLimiter, (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  return res.status(204).end();
});

app.get("/api/public/uptime", (req, res) => {
  return res.json(aggregateUptime());
});

app.post("/api/public/articles/helpful", helpfulIpLimiter, requireJsonContentType, async (req, res, next) => {
  const origin = req.get("origin");
  if (!isAllowedOrigin(origin, IS_PROD)) {
    return res.status(403).json({ error: { code: "FORBIDDEN_ORIGIN", message: "Request origin is not allowed." } });
  }
  const slug = typeof req.body?.slug === "string" ? req.body.slug.trim() : "";
  const helpful = req.body?.helpful === true;
  if (!/^[a-z0-9-]{2,80}$/.test(slug)) {
    return res.status(400).json({ error: { code: "VALIDATION", message: "Invalid article slug." } });
  }
  const countsFile = path.join(DATA_DIR, "private", "article-helpful.json");
  try {
    const counts = await withFileLock(countsFile, async () => {
      let current = {};
      if (fs.existsSync(countsFile)) {
        try {
          current = JSON.parse(fs.readFileSync(countsFile, "utf8")) || {};
        } catch {
          current = {};
        }
      }
      const entry = current[slug] && typeof current[slug] === "object" ? current[slug] : { yes: 0, no: 0 };
      if (helpful) entry.yes = (entry.yes || 0) + 1;
      else entry.no = (entry.no || 0) + 1;
      current[slug] = entry;
      await writeStaffAtomic(current, countsFile);
      return entry;
    });
    return res.json({ ok: true, counts });
  } catch (err) {
    return next(err);
  }
});

// Public API: GET-only, short CDN cache so Cloudflare absorbs repeat traffic
app.use("/api/public", rejectUnexpectedMethods(["GET"]), (req, res, next) => {
  if (req.path !== "/mock-status") {
    res.setHeader("Cache-Control", "public, max-age=60, s-maxage=300");
  }
  next();
});

// Public feature flags and settings
app.get("/api/public/features", (req, res, next) => {
  try {
    const data = readSeedJson("features");
    if (data === null) return res.status(404).json({ error: "Features seed not found" });
    return res.json(PUBLIC_COLLECTION_SERIALIZERS.features(data));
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

app.get("/api/public/site-popups", (req, res, next) => {
  try {
    const raw = readDataJson("popups");
    const announcements = readDataJson("announcements") || [];
    const plans = readDataJson("plans") || [];
    return res.json(serializeActivePopups(raw || [], Date.now(), "Asia/Kathmandu", { announcements, plans }));
  } catch (err) {
    return next(err);
  }
});

app.get("/api/public/:collection", (req, res, next) => {
  try {
    const collection = req.params.collection;
    const serializer = PUBLIC_COLLECTION_SERIALIZERS[collection];
    if (!serializer) return res.status(404).json({ error: "Public collection not found" });
    const data = readSeedJson(collection);
    if (data === null) return res.status(404).json({ error: "Public collection not found" });
    return res.json(serializer(data));
  } catch (err) {
    return next(err);
  }
});

const authRouter = createAuthRouter({ isProd: IS_PROD });
app.use("/api/auth", (req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  if (!isAccountsEnabled()) {
    return res.status(404).json({ error: "API route not found" });
  }
  return authRouter(req, res, next);
});

// Account API routes (customer-facing)
const accountApiRouter = createAccountApiRouter();
app.use("/api/account", (req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  if (!isAccountsEnabled()) {
    return res.status(404).json({ error: "API route not found" });
  }
  return next();
}, requireCustomerSession(), accountApiRouter);

// Block legacy mock order/server/mock paths with JSON 404
app.use(["/api/orders", "/api/servers", "/api/mock"], (req, res) => {
  res.status(404).json({ error: "API route not found" });
});

// Catch-all 404 for any unknown /api/* path — always return JSON
app.use("/api", (req, res) => {
  res.status(404).json({ error: "API route not found" });
});

// Serve static files ONLY from public/, admin/ (guarded), and (when enabled) account/
// Legacy login routes redirect to unified /login.html
app.get(["/login", "/admin/login.html", "/account/login.html"], (req, res) => {
  return res.redirect(302, "/login.html");
});

app.use("/admin", async (req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Robots-Tag", "noindex");

  const relPath = req.path || "/";
  const isPublicAsset = /\.(css|js)$/i.test(relPath);
  if (isPublicAsset) {
    return next();
  }

  const session = await verifyAdminSession(req);
  if (!session) {
    return res.redirect(302, "/login.html");
  }
  return next();
}, express.static(ADMIN_DIR));

app.use("/account", async (req, res, next) => {
  if (!isAccountsEnabled()) {
    return res.status(404).sendFile(path.join(PUBLIC_DIR, "404.html"));
  }
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Robots-Tag", "noindex");

  const relPath = req.path || "/";
  if (/\.(css|js)$/i.test(relPath)) {
    return next();
  }

  const session = await verifyCustomerSession(req);
  if (!session) {
    return res.redirect(302, "/login.html");
  }
  return next();
}, express.static(ACCOUNT_DIR));
app.use(
  express.static(PUBLIC_DIR, {
    setHeaders(res, filePath) {
      if (/\.(png|jpe?g|webp|svg|woff2?)$/i.test(filePath)) {
        res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
      } else if (/\.(css|js)$/i.test(filePath)) {
        res.setHeader("Cache-Control", "public, max-age=0, must-revalidate");
      }
    },
  })
);

// Friendly 404 page for any unknown non-API route (including blocked /.env, /.git, /data, etc.)
app.use((req, res) => {
  res.status(404).sendFile(path.join(PUBLIC_DIR, "404.html"));
});

app.use(jsonBodyErrorHandler);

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
  startUptimeSelfCheck();
  const srv = app.listen(PORT, () => {
    console.log(`ARCTERYX dev server listening on http://localhost:${PORT}`);
  });
  srv.requestTimeout = 15000;
  srv.headersTimeout = 16000;
  srv.keepAliveTimeout = 5000;
  srv.maxHeadersCount = 64;
}

module.exports = app;
