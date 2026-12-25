// Run once from the ARCTERYX folder: node apply-theme.js  (safe to run again)
const fs = require("fs");
const path = require("path");
if (!fs.existsSync("public/index.html")) { console.error("Run this inside the ARCTERYX folder."); process.exit(1); }
let count = 0;
function walk(dir) {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, e.name);
    if (e.isDirectory()) { walk(file); continue; }
    if (!file.endsWith(".html")) continue;
    const before = fs.readFileSync(file, "utf8");
    let s = before.replace(/href="(data:,|\/favicon\.svg)"/, 'href="/img/brand/favicon.png"');
    if (!s.includes("/css/theme.css")) s = s.replace("</head>", '  <link rel="stylesheet" href="/css/theme.css">\n</head>');
    // Colours on the shapes themselves, so the logo is never black
    s = s.replace(/class="rk-frame"(?! fill)/g, 'class="rk-frame" fill="none" stroke="url(#rkG)" stroke-width="32"')
      .replace(/class="rk-bar"(?! fill)/g, 'class="rk-bar" fill="#ffb52e"')
      .replace(/class="rk-led"(?! fill)/g, 'class="rk-led" fill="#ee35e0"');
    if (s !== before) { fs.writeFileSync(file, s); count += 1; }
  }
}
["public", "account", "admin"].forEach(walk);
console.log(`Theme applied to ${count} pages.`);
