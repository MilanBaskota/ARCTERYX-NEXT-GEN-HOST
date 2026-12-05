/**
 * Build public/sitemap.xml from a static list of public pages.
 * Excludes /account/*, /admin/*, /api/*, and error pages.
 * Run with: npm run sitemap
 */

const fs = require("fs");
const path = require("path");

const ROOT_DIR = path.resolve(__dirname, "..");
const SETTINGS_PATH = path.join(ROOT_DIR, "data", "settings.json");
const SITEMAP_PATH = path.join(ROOT_DIR, "public", "sitemap.xml");
const ROBOTS_PATH = path.join(ROOT_DIR, "public", "robots.txt");

const PUBLIC_PAGES = [
  "/index.html",
  "/plans.html",
  "/request.html",
  "/features.html",
  "/locations.html",
  "/java-vs-bedrock.html",
  "/mods-plugins.html",
  "/knowledge-base.html",
  "/blog.html",
  "/about.html",
  "/contact.html",
  "/status.html",
  "/legal/terms.html",
  "/legal/privacy.html",
  "/legal/refund-policy.html",
  "/legal/acceptable-use.html",
  "/legal/service-statement.html",
  "/legal/minecraft-notice.html",
  "/legal/company-info.html",
];

function escapeXml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function buildSitemap() {
  const settings = JSON.parse(fs.readFileSync(SETTINGS_PATH, "utf8"));
  const baseUrl = String(settings.siteUrl || "[TODO]")
    .trim()
    .replace(/\/+$/, "");

  if (settings.indexing === false) {
    const emptyXml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n</urlset>\n`;
    const noIndexRobots = "User-agent: *\nDisallow: /\n";
    fs.writeFileSync(SITEMAP_PATH, emptyXml, "utf8");
    fs.writeFileSync(ROBOTS_PATH, noIndexRobots, "utf8");
    console.log("indexing is OFF");
    return;
  }

  const urlsXml = PUBLIC_PAGES.map(
    (route) => `  <url>\n    <loc>${escapeXml(baseUrl + route)}</loc>\n  </url>`
  ).join("\n");

  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urlsXml}\n</urlset>\n`;
  const robots = [
    "User-agent: *",
    "Allow: /",
    "Disallow: /account/",
    "Disallow: /admin/",
    "Disallow: /api/",
    "",
    `Sitemap: ${baseUrl}/sitemap.xml`,
    "",
  ].join("\n");

  fs.writeFileSync(SITEMAP_PATH, xml, "utf8");
  fs.writeFileSync(ROBOTS_PATH, robots, "utf8");
  console.log(`Generated ${SITEMAP_PATH} with ${PUBLIC_PAGES.length} public URLs (base: ${baseUrl})`);
}

buildSitemap();
