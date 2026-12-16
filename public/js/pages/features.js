import { getSoftware } from "../api.js";
import { escapeHtml } from "../ui/escape.js";
import { getIconSvg } from "../ui/icons.js";
import { initScrollReveals } from "../ui/scroll-reveal.js";

const GROUPED_FEATURES = [
  { group: "Performance", icon: "storage", title: "NVMe storage", body: "Fast NVMe SSD storage across all published plans for responsive chunk loading." },
  { group: "Control", icon: "panel", title: "Pterodactyl control panel", body: "Full web console, file manager, backups, startup flags, and restarts from one clean panel." },
  { group: "Safety", icon: "backups", title: "Backups & DDoS protection", body: "Dedicated backup slots per plan plus DDoS protection included by our hosting provider." },
  { group: "Reliability", icon: "globe", title: "Live status & real uptime", body: "Public status page showing real recorded uptime history with no fabricated SLA claims." },
  { group: "Support", icon: "support", title: "Discord & ticket support", body: "Direct replies on Discord and support tickets within our published response time." },
  { group: "Setup", icon: "editions", title: "Manual setup by our team", body: "Every server is provisioned by hand after payment verification and checked before handoff." },
];

const WYG_TABS = {
  java: {
    title: "Minecraft: Java Edition",
    desc: "Run Vanilla, Paper, Purpur, Fabric, or Forge on Java Edition with full console and file access.",
    filter: (s) => s.edition === "java",
  },
  bedrock: {
    title: "Minecraft: Bedrock Edition",
    desc: "Dedicated Bedrock Edition server software for mobile, Windows, and console players.",
    filter: (s) => s.edition === "bedrock",
  },
  plugins: {
    title: "Plugin-ready software",
    desc: "Paper and Purpur support Bukkit/Spigot/Paper .jar plugins across all plans.",
    filter: (s) => s.supportsPlugins === true,
  },
  mods: {
    title: "Modded servers",
    desc: "Fabric and Forge support custom mods and modpacks; choose a higher-RAM tier for heavier packs.",
    filter: (s) => s.supportsMods === true,
  },
};

let softwareList = [];

function renderGroupedFeatures() {
  const grid = document.getElementById("groupedFeaturesGrid");
  if (!grid) return;
  grid.innerHTML = GROUPED_FEATURES.map((f) => `
    <article class="card detail-card">
      <div class="feature-card-top">
        <span class="feature-block-icon">${getIconSvg(f.icon)}</span>
        <span class="badge">${escapeHtml(f.group)}</span>
      </div>
      <h3>${escapeHtml(f.title)}</h3>
      <p>${escapeHtml(f.body)}</p>
    </article>
  `).join("");
}

function renderWygTab(key) {
  const panel = document.getElementById("whatYouGetPanel");
  const cfg = WYG_TABS[key] || WYG_TABS.java;
  if (!panel) return;
  const matched = softwareList.filter(cfg.filter);
  panel.innerHTML = `
    <h3>${escapeHtml(cfg.title)}</h3>
    <p>${escapeHtml(cfg.desc)}</p>
    <div class="wyg-sw-list">
      ${matched.map((s) => `
        <div class="wyg-sw-item">
          <strong>${escapeHtml(s.name)}</strong>
          <span class="muted-note">${escapeHtml(s.note || "")}</span>
        </div>
      `).join("")}
    </div>
  `;
}

async function init() {
  initScrollReveals();
  renderGroupedFeatures();
  try {
    softwareList = await getSoftware();
  } catch {
    softwareList = [];
  }
  renderWygTab("java");

  document.querySelectorAll("#whatYouGetTabs [data-wyg]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const key = btn.getAttribute("data-wyg");
      document.querySelectorAll("#whatYouGetTabs [data-wyg]").forEach((b) => {
        const act = b === btn;
        b.classList.toggle("is-active", act);
        b.setAttribute("aria-selected", String(act));
      });
      renderWygTab(key);
    });
  });
}

init();
