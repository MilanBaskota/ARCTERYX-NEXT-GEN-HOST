/**
 * Home Page Script (index.html)
 * Loads plans, feature cards, announcements, FAQ teaser, feature flags,
 * and support settings via api.js, and runs the hero terminal animation.
 */

import { getAnnouncements, getFaq, getFeatures, getPlans, getSettings } from "../api.js";
import { getCurrency, setCurrency } from "../currency.js";
import { escapeHtml } from "../ui/escape.js";
import { isPlaceholder } from "../ui/placeholder.js";
import { getIconSvg } from "../ui/icons.js";
import { createPlanCard } from "../ui/planCard.js";
import { initScrollReveals } from "../ui/scroll-reveal.js";

const FEATURE_ITEMS = [
  { icon: "panel", title: "Pterodactyl panel", body: "Manage console logs, files, startup flags, and restarts from one web control panel." },
  { icon: "editions", title: "Java and Bedrock", body: "Choose Java or Bedrock software during setup to match how your players connect." },
  { icon: "plugins", title: "Plugin and mod support per plan", body: "Run Paper or Purpur plugins, or Fabric and Forge mods, based on your chosen software." },
  { icon: "storage", title: "NVMe storage", body: "Every plan includes fast NVMe disk allocation from 10 GB to 50 GB." },
  { icon: "backups", title: "Backups per plan", body: "Each plan comes with dedicated backup slots (2 to 7 slots) to protect your world." },
  { icon: "support", title: "Support within 8h", body: "We reply within 8 hours at any time, and much faster during our business hours." },
];

let cachedPlans = [];

// Run the illustrative hero terminal animation unless reduced motion is requested
function initHeroTerminal() {
  const cmdEl = document.getElementById("heroTypedCommand");
  const fillEl = document.getElementById("heroProgressFill");
  const statusEl = document.getElementById("heroStatusLabel");
  if (!cmdEl || !fillEl || !statusEl) return;

  const commands = [
    'create-server --plan="Wood"',
    'create-server --plan="Stone"',
    'create-server --plan="Iron"',
    'create-server --plan="Diamond"',
  ];

  const reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduced) {
    cmdEl.textContent = commands[2];
    fillEl.style.width = "100%";
    statusEl.textContent = "Ready";
    return;
  }

  let cmdIndex = 0;
  function runCycle() {
    const target = commands[cmdIndex];
    let charIndex = 0;
    cmdEl.textContent = "";
    fillEl.style.width = "18%";
    statusEl.textContent = "Queued";

    const timer = window.setInterval(() => {
      charIndex += 1;
      cmdEl.textContent = target.slice(0, charIndex);
      if (charIndex >= target.length) {
        window.clearInterval(timer);
        fillEl.style.width = "100%";
        statusEl.textContent = "Ready";
        cmdIndex = (cmdIndex + 1) % commands.length;
        window.setTimeout(runCycle, 2200);
      }
    }, 55);
  }
  runCycle();
}

// Render up to 4 plan cards using the shared planCard helper
function renderPlansPreview() {
  const grid = document.getElementById("homePlansGrid");
  const empty = document.getElementById("homePlansEmpty");
  if (!grid || !empty) return;

  grid.innerHTML = "";
  const list = cachedPlans.slice(0, 4);
  empty.hidden = list.length > 0;
  list.forEach((plan) => grid.appendChild(createPlanCard(plan, { includeCurrency: false })));
}

// Render the 6 real feature cards from PROJECT_SPEC
function renderFeatureHighlights() {
  const grid = document.getElementById("homeFeaturesGrid");
  if (!grid) return;
  grid.innerHTML = FEATURE_ITEMS.map((item) => `
    <article class="card feature-card">
      <span class="feature-icon">${getIconSvg(item.icon)}</span>
      <h3>${escapeHtml(item.title)}</h3>
      <p>${escapeHtml(item.body)}</p>
    </article>
  `).join("");
}

// Render up to 3 announcements and hide the whole section when empty
function renderAnnouncements(items) {
  const section = document.getElementById("homeAnnouncementsSection");
  const listEl = document.getElementById("homeAnnouncementsList");
  const emptyEl = document.getElementById("homeAnnouncementsEmpty");
  if (!section || !listEl || !emptyEl) return;

  const latest = Array.isArray(items) ? items.slice(0, 3) : [];
  section.hidden = latest.length === 0;
  emptyEl.hidden = latest.length > 0;
  listEl.innerHTML = latest.map((item) => `
    <article class="card">
      <p class="muted-note mono">${escapeHtml(item.publishedAt || "")}</p>
      <h3>${escapeHtml(item.title)}</h3>
      <p>${escapeHtml(item.body)}</p>
    </article>
  `).join("");
}

// Render the first 4 FAQ entries as accessible <details> accordions
function renderFaqTeaser(items) {
  const listEl = document.getElementById("homeFaqList");
  const emptyEl = document.getElementById("homeFaqEmpty");
  if (!listEl || !emptyEl) return;

  const teaser = Array.isArray(items) ? items.slice(0, 4) : [];
  emptyEl.hidden = teaser.length > 0;
  listEl.innerHTML = teaser.map((item) => `
    <details class="faq-item">
      <summary>${escapeHtml(item.question)}</summary>
      <div class="faq-answer">${escapeHtml(item.answer)}</div>
    </details>
  `).join("");
}

// Fill the bottom support strip from settings.json
function applySupportStrip(settings) {
  if (!settings || typeof settings !== "object") return;
  const promiseEl = document.getElementById("homeSupportPromise");
  const discordEl = document.getElementById("homeSupportDiscord");
  const emailEl = document.getElementById("homeSupportEmail");

  const replyPromise = settings.supportReplyPromise || settings.supportPromise;
  if (promiseEl && replyPromise) promiseEl.textContent = replyPromise;
  if (discordEl) {
    const url = String(settings.discordUrl || "").trim();
    if (/^https?:\/\//i.test(url)) {
      discordEl.innerHTML = `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">Join our Discord</a>`;
      discordEl.hidden = false;
    } else {
      discordEl.textContent = "";
      discordEl.hidden = true;
    }
  }
  if (emailEl) {
    const mail = String(settings.email || "").trim();
    if (mail.includes("@") && !isPlaceholder(mail)) {
      emailEl.innerHTML = `<a href="mailto:${escapeHtml(mail)}">${escapeHtml(mail)}</a>`;
      emailEl.hidden = false;
    } else {
      emailEl.textContent = "";
      emailEl.hidden = true;
    }
  }
}

// Fetch all home page data in parallel and bind currency change listener
async function initHomePage() {
  initScrollReveals();
  initHeroTerminal();
  renderFeatureHighlights();

  const syncHomeCurrencyBtns = () => {
    const active = getCurrency();
    document.querySelectorAll("#plansPreviewSection [data-currency-btn]").forEach((btn) => {
      const isAct = btn.getAttribute("data-currency-btn") === active;
      btn.classList.toggle("is-active", isAct);
      btn.setAttribute("aria-pressed", String(isAct));
    });
  };
  document.querySelectorAll("#plansPreviewSection [data-currency-btn]").forEach((btn) => {
    btn.addEventListener("click", () => {
      setCurrency(btn.getAttribute("data-currency-btn"));
      syncHomeCurrencyBtns();
    });
  });
  window.addEventListener("currencychange", () => {
    syncHomeCurrencyBtns();
    renderPlansPreview();
  });
  syncHomeCurrencyBtns();

  const [plansRes, annRes, faqRes, featuresRes, settingsRes] = await Promise.allSettled([
    getPlans(), getAnnouncements(), getFaq(), getFeatures(), getSettings(),
  ]);

  cachedPlans = plansRes.status === "fulfilled" ? plansRes.value : [];
  renderPlansPreview();
  renderAnnouncements(annRes.status === "fulfilled" ? annRes.value : []);
  renderFaqTeaser(faqRes.status === "fulfilled" ? faqRes.value : []);

  const reviewsSection = document.getElementById("homeReviewsSection");
  if (reviewsSection && featuresRes.status === "fulfilled") {
    reviewsSection.hidden = !featuresRes.value.reviews;
  }
  if (settingsRes.status === "fulfilled") applySupportStrip(settingsRes.value);

  window.addEventListener("currencychange", renderPlansPreview);
}

initHomePage();
