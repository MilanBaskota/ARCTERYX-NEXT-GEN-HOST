/**
 * Launch readiness checker.
 * Exits with code 1 and prints a grouped report if any launch blocker is found.
 * Never prints secret values.
 */

require("dotenv").config();

const fs = require("fs");
const path = require("path");

const ROOT_DIR = path.join(__dirname, "..");
const PUBLIC_DIR = path.join(ROOT_DIR, "public");
const DATA_DIR = path.join(ROOT_DIR, "data");

function walkFiles(dir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full));
    } else if (entry.isFile()) {
      results.push(full);
    }
  }
  return results;
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function relPath(filePath) {
  return path.relative(ROOT_DIR, filePath).replace(/\\/g, "/");
}

function run() {
  const groups = {
    "TODO markers in public/ or data/": [],
    "Placeholder prices in plans/addons": [],
    "Incomplete settings.json": [],
    "Environment & secret variables": [],
    "Demo mode references in public/": [],
  };

  // 1. "[TODO" in public/ or data/ (skip public/js/ui/placeholder.js which defines the marker)
  for (const dir of [PUBLIC_DIR, DATA_DIR]) {
    for (const file of walkFiles(dir)) {
      const rel = relPath(file);
      if (rel === "public/js/ui/placeholder.js") continue;
      const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
      lines.forEach((line, idx) => {
        if (line.includes("[TODO")) {
          groups["TODO markers in public/ or data/"].push(`${rel}:${idx + 1}`);
        }
      });
    }
  }

  // 2. Placeholder prices in data/plans.json and data/addons.json
  for (const name of ["plans.json", "addons.json"]) {
    const file = path.join(DATA_DIR, name);
    if (fs.existsSync(file)) {
      const items = readJson(file);
      if (Array.isArray(items)) {
        items.forEach((item) => {
          if (item && item.placeholder === true) {
            groups["Placeholder prices in plans/addons"].push(`${name}: ${item.id || item.name || "unknown"} (placeholder: true)`);
          }
        });
      }
    }
  }

  // 3-5. settings.json checks
  const warnings = [];
  const settingsPath = path.join(DATA_DIR, "settings.json");
  if (fs.existsSync(settingsPath)) {
    const settings = readJson(settingsPath);
    const email = typeof settings.email === "string" ? settings.email.trim() : "";
    const discordUrl = typeof settings.discordUrl === "string" ? settings.discordUrl.trim() : "";
    const panelUrl = typeof settings.panelUrl === "string" ? settings.panelUrl.trim() : "";
    const businessHours = typeof settings.businessHours === "string" ? settings.businessHours.trim() : "";

    if (email.toLowerCase().includes("example.com")) {
      groups["Incomplete settings.json"].push("settings.email uses example.com");
    } else if (!email && !discordUrl) {
      groups["Incomplete settings.json"].push("settings.email is empty and settings.discordUrl is empty");
    }
    if (!discordUrl) {
      groups["Incomplete settings.json"].push("settings.discordUrl is empty");
    }
    if (panelUrl && panelUrl.replace(/\/+$/, "").toLowerCase().endsWith("/admin")) {
      groups["Incomplete settings.json"].push('settings.panelUrl must not end with "/admin"');
    }
    if (settings.indexing === false) {
      warnings.push("Search indexing is OFF; set settings.indexing to true at launch on the final domain.");
    }
    const customerPanelUrl = typeof settings.customerPanelUrl === "string" ? settings.customerPanelUrl.trim() : "";
    if (!customerPanelUrl || !customerPanelUrl.startsWith("https://")) {
      warnings.push("settings.customerPanelUrl is missing or does not start with https:// (Header Login button will be hidden).");
    }
    const siteUrl = typeof settings.siteUrl === "string" ? settings.siteUrl.trim() : "";
    if (!siteUrl || siteUrl.includes("[TODO")) {
      groups["Incomplete settings.json"].push("settings.siteUrl is missing or contains [TODO");
    }
  } else {
    groups["Incomplete settings.json"].push("data/settings.json is missing");
  }

  // 6-8. Environment checks (never print values)
  if (process.env.NODE_ENV !== "production") {
    groups["Environment & secret variables"].push('NODE_ENV is not "production"');
  }
  if (process.env.MOCK_API === "true") {
    groups["Environment & secret variables"].push('MOCK_API is "true"');
  }
  for (const key of ["SITE_ORIGIN", "REQUEST_SALT", "DISCORD_WEBHOOK_URL"]) {
    const val = typeof process.env[key] === "string" ? process.env[key].trim() : "";
    if (!val) {
      groups["Environment & secret variables"].push(`${key} is missing`);
    }
  }

  // 9. "Demo mode" in public/
  for (const file of walkFiles(PUBLIC_DIR)) {
    const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
    lines.forEach((line, idx) => {
      if (line.includes("Demo mode")) {
        groups["Demo mode references in public/"].push(`${relPath(file)}:${idx + 1}`);
      }
    });
  }

  let totalIssues = 0;
  console.log("=== ARCTERYX Launch Readiness Report ===");
  for (const [title, items] of Object.entries(groups)) {
    if (items.length > 0) {
      totalIssues += items.length;
      console.log(`\n[FAIL] ${title} (${items.length}):`);
      items.forEach((item) => console.log(`  - ${item}`));
    } else {
      console.log(`\n[OK] ${title}`);
    }
  }

  if (warnings.length > 0) {
    console.log(`\n[WARN] Warnings (${warnings.length}):`);
    warnings.forEach((w) => console.log(`  - ${w}`));
  }

  if (totalIssues > 0) {
    console.log(`\nLaunch check FAILED with ${totalIssues} issue(s).`);
    process.exit(1);
  }
  console.log("\nLaunch check PASSED.");
}

run();
