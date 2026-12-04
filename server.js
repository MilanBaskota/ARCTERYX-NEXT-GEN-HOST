// Load environment variables from .env (if the file exists locally)
require("dotenv").config();

const fs = require("fs");
const path = require("path");
const express = require("express");
const helmet = require("helmet");
const cookieParser = require("cookie-parser");
const { createMockApi } = require("./lib/mockApi");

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
// (prevents anyone from requesting arbitrary files on disk)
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

// Add basic security headers (CSP disabled for simple local static scripts)
app.use(helmet({ contentSecurityPolicy: false }));

// Parse JSON request bodies and cookies
app.use(express.json());
app.use(cookieParser());

// Helper: safely read and parse a JSON file from the /data folder
function readSeedJson(name) {
  if (!ALLOWED_PUBLIC_DATA.has(name)) {
    return null;
  }
  const filePath = path.join(DATA_DIR, `${name}.json`);
  if (!fs.existsSync(filePath)) {
    return null;
  }
  const raw = fs.readFileSync(filePath, "utf8");
  return JSON.parse(raw);
}

// Route: GET /api/public/features — returns feature flags (e.g., trial, reviews)
app.get("/api/public/features", (req, res, next) => {
  try {
    const data = readSeedJson("features");
    if (data === null) return res.status(404).json({ error: "Features seed not found" });
    return res.json(data);
  } catch (err) {
    return next(err);
  }
});

// Route: GET /api/public/settings — returns public site settings (brand, footer, hours)
app.get("/api/public/settings", (req, res, next) => {
  try {
    const data = readSeedJson("settings");
    if (data === null) return res.status(404).json({ error: "Settings seed not found" });
    return res.json(data);
  } catch (err) {
    return next(err);
  }
});

// Route: GET /api/public/mock-status — tells frontend whether demo mode (MOCK_API=true) is active
app.get("/api/public/mock-status", (req, res) => {
  res.json({ demoMode: process.env.MOCK_API === "true" });
});

// Route: GET /api/public/:collection — serves the other allowlisted seed JSON files
app.get("/api/public/:collection", (req, res, next) => {
  try {
    const data = readSeedJson(req.params.collection);
    if (data === null) {
      return res.status(404).json({ error: "Public collection not found" });
    }
    return res.json(data);
  } catch (err) {
    return next(err);
  }
});

// Mount the in-memory mock API ONLY when MOCK_API=true
if (process.env.MOCK_API === "true") {
  app.use("/api", createMockApi({ readSeedJson }));
}

// Catch-all 404 for any unknown /api/* path — always return JSON, never HTML
app.use("/api", (req, res) => {
  res.status(404).json({ error: "API route not found" });
});

// Serve static files for the public site, admin dashboard, and customer account area
app.use("/admin", express.static(ADMIN_DIR));
app.use("/account", express.static(ACCOUNT_DIR));
app.use(express.static(PUBLIC_DIR));

// Serve the friendly 404 page for any unknown non-API route
app.use((req, res) => {
  res.status(404).sendFile(path.join(PUBLIC_DIR, "404.html"));
});

// Final error handler so broken JSON or read errors return clean JSON on /api
app.use((err, req, res, next) => {
  console.error("Server error:", err.message);
  if (req.path.startsWith("/api")) {
    return res.status(500).json({ error: "Internal server error" });
  }
  return res.status(500).send("Internal server error");
});

// Start listening for HTTP requests when run directly
if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`ARCTERYX dev server listening on http://localhost:${PORT}`);
  });
}

module.exports = app;
