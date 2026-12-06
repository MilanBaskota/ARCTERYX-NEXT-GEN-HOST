/**
 * Shared Site Layout (Header + Footer + Mobile Menu + Currency Toggle)
 *
 * Injects the shared header and footer into every public page from one place
 * so navigation links and footer structure are edited once.
 * Ported from SMART-Website header/footer/mobile-menu/social-icon patterns.
 */

import { getFeatures, getMe, getSettings, logout } from "./api.js";
import { getCurrency, setCurrency, updateBoundPrices } from "./currency.js";
import { isPlaceholder } from "./ui/placeholder.js";

const EA_BANNER_KEY = "arcteryx_ea_banner_dismissed";

const BRAND_WORDMARK = "ARCTERYX | NEXT-GEN HOST";

const NAV_ITEMS = [
  { label: "Home", href: "/index.html" },
  { label: "Plans", href: "/plans.html" },
  { label: "Features", href: "/features.html" },
  { label: "Locations", href: "/locations.html" },
  { label: "Knowledge Base", href: "/knowledge-base.html" },
  { label: "FAQ", href: "/faq.html" },
  { label: "Status", href: "/status.html" },
  { label: "Contact", href: "/contact.html" },
];

const EXPLORE_LINKS = [
  { label: "Plans & Pricing", href: "/plans.html" },
  { label: "Features", href: "/features.html" },
  { label: "Locations & Ping", href: "/locations.html" },
  { label: "Java vs Bedrock", href: "/java-vs-bedrock.html" },
  { label: "Mods & Plugins", href: "/mods-plugins.html" },
  { label: "Knowledge Base", href: "/knowledge-base.html" },
  { label: "Blog", href: "/blog.html" },
  { label: "FAQ", href: "/faq.html" },
  { label: "About", href: "/about.html" },
];

const LEGAL_LINKS = [
  { label: "Terms of Service", href: "/legal/terms.html" },
  { label: "Privacy Policy", href: "/legal/privacy.html" },
  { label: "Refund Policy", href: "/legal/refund-policy.html" },
  { label: "Acceptable Use", href: "/legal/acceptable-use.html" },
  { label: "Service Statement", href: "/legal/service-statement.html" },
  { label: "Minecraft Notice", href: "/legal/minecraft-notice.html" },
  { label: "Company Info", href: "/legal/company-info.html" },
];

const SOCIAL_ICONS = {
  discord: '<svg viewBox="0 0 24 24" fill="currentColor" width="18" height="18" aria-hidden="true"><path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994.021-.041.001-.09-.041-.106a13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.929 1.793 8.18 1.793 12.061 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.894.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.078.078 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z"/></svg>',
  youtube: '<svg viewBox="0 0 24 24" fill="currentColor" width="18" height="18" aria-hidden="true"><path d="M21.6 7.2a2.7 2.7 0 0 0-1.9-1.9C18 5 12 5 12 5s-6 0-7.7.3a2.7 2.7 0 0 0-1.9 1.9A28 28 0 0 0 2 12a28 28 0 0 0 .4 4.8 2.7 2.7 0 0 0 1.9 1.9C6 19 12 19 12 19s6 0 7.7-.3a2.7 2.7 0 0 0 1.9-1.9A28 28 0 0 0 22 12a28 28 0 0 0-.4-4.8ZM10 15V9l5.2 3-5.2 3Z"/></svg>',
  instagram: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="18" height="18" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="1"/></svg>',
  facebook: '<svg viewBox="0 0 24 24" fill="currentColor" width="18" height="18" aria-hidden="true"><path d="M13.5 22v-8.5h2.85l.43-3.32h-3.28V8.05c0-.96.27-1.62 1.65-1.62h1.76V3.46A23.6 23.6 0 0 0 14.2 3.3c-2.51 0-4.23 1.53-4.23 4.34v2.42H7.1v3.32h2.87V22h3.53Z"/></svg>',
  github: '<svg viewBox="0 0 24 24" fill="currentColor" width="18" height="18" aria-hidden="true"><path d="M12 2A10 10 0 0 0 2 12c0 4.42 2.87 8.17 6.84 9.5.5.08.66-.23.66-.5v-1.69c-2.77.6-3.36-1.34-3.36-1.34-.46-1.16-1.11-1.47-1.11-1.47-.91-.62.07-.6.07-.6 1 .07 1.53 1.03 1.53 1.03.87 1.52 2.34 1.07 2.91.83.1-.65.35-1.09.63-1.34-2.22-.25-4.55-1.11-4.55-4.92 0-1.11.38-2 1.03-2.71-.1-.25-.45-1.29.1-2.64 0 0 .84-.27 2.75 1.02.79-.22 1.65-.33 2.5-.33.85 0 1.71.11 2.5.33 1.91-1.29 2.75-1.02 2.75-1.02.55 1.35.2 2.39.1 2.64.65.71 1.03 1.6 1.03 2.71 0 3.82-2.34 4.66-4.57 4.91.36.31.69.92.69 1.85V21c0 .27.16.59.67.5C19.14 20.16 22 16.42 22 12A10 10 0 0 0 12 2z"/></svg>',
  twitter: '<svg viewBox="0 0 24 24" fill="currentColor" width="18" height="18" aria-hidden="true"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>',
  website: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="18" height="18" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>',
};

function ensureBaseStylesheet() {
  const hasStyle = Array.from(document.querySelectorAll('link[rel="stylesheet"]')).some((link) => {
    const href = link.getAttribute("href") || "";
    return (
      href.endsWith("/css/style.css") ||
      href === "css/style.css" ||
      href.endsWith("/css/base.css") ||
      href === "css/base.css"
    );
  });
  if (!hasStyle) {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = "/css/style.css";
    document.head.appendChild(link);
  }
}

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str == null ? "" : String(str);
  return div.innerHTML;
}

function isRealUrl(value) {
  if (isPlaceholder(value) || typeof value !== "string") return false;
  const trimmed = value.trim();
  return /^https?:\/\//i.test(trimmed) || trimmed.startsWith("/") || /^[a-z0-9._/-]+\.html$/i.test(trimmed);
}

function resolveNavHref(value) {
  const trimmed = String(value || "").trim();
  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith("/")) return trimmed;
  return `/${trimmed}`;
}

function isRealEmail(value) {
  return typeof value === "string" && !isPlaceholder(value) && value.includes("@");
}

function detectPlatformIcon(label, url) {
  const combined = `${label || ""} ${url || ""}`.toLowerCase();
  if (/discord|discord\.gg/.test(combined)) return "discord";
  if (/youtube|youtu\.be/.test(combined)) return "youtube";
  if (/instagram|instagr\.am/.test(combined)) return "instagram";
  if (/facebook|fb\.com|fb\.me/.test(combined)) return "facebook";
  if (/github/.test(combined)) return "github";
  if (/twitter|x\.com/.test(combined)) return "twitter";
  return "website";
}

function buildCurrencyToggleMarkup(activeCurrency) {
  return `
    <div class="currency-toggle" role="group" aria-label="Currency selector">
      <button type="button" class="currency-btn ${activeCurrency === "NPR" ? "is-active" : ""}" data-currency-btn="NPR" aria-pressed="${activeCurrency === "NPR"}">NPR</button>
      <button type="button" class="currency-btn ${activeCurrency === "INR" ? "is-active" : ""}" data-currency-btn="INR" aria-pressed="${activeCurrency === "INR"}">INR</button>
    </div>
  `;
}

function syncCurrencyButtons(activeCurrency) {
  document.querySelectorAll("[data-currency-btn]").forEach((btn) => {
    const isActive = btn.getAttribute("data-currency-btn") === activeCurrency;
    btn.classList.toggle("is-active", isActive);
    btn.setAttribute("aria-pressed", String(isActive));
  });
}

function getCurrentPageFile() {
  const segment = (window.location.pathname.split("/").pop() || "index.html").toLowerCase();
  return segment || "index.html";
}

function renderHeader(targetEl) {
  const activeCurrency = getCurrency();
  const currentPage = getCurrentPageFile();

  const desktopLinks = NAV_ITEMS.map((item) => {
    const itemFile = item.href.split("/").pop().toLowerCase();
    const activeClass = itemFile === currentPage ? " active" : "";
    return `<li><a href="${item.href}" class="nav-links${activeClass}">${escapeHtml(item.label)}</a></li>`;
  }).join("");

  const mobileLinks = NAV_ITEMS.map((item) => {
    const itemFile = item.href.split("/").pop().toLowerCase();
    const activeClass = itemFile === currentPage ? " active" : "";
    return `<a href="${item.href}" class="${activeClass.trim()}">${escapeHtml(item.label)}</a>`;
  }).join("");

  targetEl.className = "primary-header";
  targetEl.innerHTML = `
    <div class="header-inner">
      <a href="/index.html" class="brand-wordmark">${BRAND_WORDMARK}</a>
      <nav class="primary-navigation" aria-label="Primary navigation">
        <ul class="nav-list">${desktopLinks}</ul>
      </nav>
      <div class="header-actions">
        ${buildCurrencyToggleMarkup(activeCurrency)}
        <span class="header-auth-slot" id="headerAuthSlot" hidden></span>
        <button type="button" class="ham-btn" id="hamBtn" aria-label="Toggle menu" aria-expanded="false" aria-controls="mobileMenu">
          <span></span>
          <span></span>
          <span></span>
        </button>
      </div>
    </div>
    <div class="mobile-menu" id="mobileMenu">
      ${mobileLinks}
      <div class="mobile-menu-footer">
        ${buildCurrencyToggleMarkup(activeCurrency)}
        <span class="mobile-auth-slot" id="mobileAuthSlot" hidden></span>
      </div>
    </div>
  `;
}

function renderFooter(targetEl) {
  const year = new Date().getFullYear();

  const exploreMarkup = EXPLORE_LINKS.map(
    (item) => `<li><a href="${item.href}">${escapeHtml(item.label)}</a></li>`
  ).join("");

  const legalMarkup = LEGAL_LINKS.map(
    (item) => `<li><a href="${item.href}">${escapeHtml(item.label)}</a></li>`
  ).join("");

  targetEl.className = "site-footer";
  targetEl.innerHTML = `
    <div class="footer-inner">
      <div class="footer-grid">
        <div class="footer-brand">
          <a href="/index.html" class="footer-brand-title" data-setting="brandName">${BRAND_WORDMARK}</a>
          <p class="footer-tagline" data-setting="tagline">Minecraft server hosting for Nepal, India and beyond.</p>
          <div class="footer-social" id="footerSocialLinks" hidden></div>
        </div>

        <div>
          <h4 class="footer-heading">Explore</h4>
          <ul class="footer-links">${exploreMarkup}</ul>
        </div>

        <div>
          <h4 class="footer-heading">Support</h4>
          <ul class="footer-links">
            <li id="footerDiscordItem" hidden><span id="footerDiscordWrap"></span></li>
            <li id="footerEmailItem" hidden><span id="footerEmailWrap"></span></li>
            <li><a href="/status.html" id="footerStatusLink">Status Page</a></li>
            <li><span data-setting="supportReplyPromise">We reply within 8 hours at any time, and much faster during our business hours.</span></li>
            <li id="footerBusinessHoursItem" hidden><span id="footerBusinessHours"></span></li>
          </ul>
        </div>

        <div>
          <h4 class="footer-heading">Legal</h4>
          <ul class="footer-links">${legalMarkup}</ul>
        </div>
      </div>

      <div class="footer-cta" id="footerCtaBanner">
        <p class="footer-cta-text" data-setting="footerCtaText">Ready to launch your Minecraft server?</p>
        <a href="/plans.html" class="footer-cta-btn" id="footerCtaBtn">
          <span data-setting="footerCtaLabel">View plans</span>
        </a>
      </div>

      <div class="footer-bottom">
        <span>&copy; ${year} <span data-setting="footerCopyright">${BRAND_WORDMARK}. Business registration pending.</span></span>
        <div class="footer-bottom-right">
          <span data-setting="footerNote">Jhapa, Nepal</span>
          <a href="#top" class="footer-back-to-top" id="footerBackToTop" aria-label="Back to top">Back to top &uarr;</a>
        </div>
      </div>
    </div>
  `;
}

function applyRobotsMeta(indexing) {
  if (indexing !== false) return;
  let meta = document.querySelector('meta[name="robots"]');
  if (!meta) {
    meta = document.createElement("meta");
    meta.setAttribute("name", "robots");
    document.head.appendChild(meta);
  }
  meta.setAttribute("content", "noindex, nofollow");
}

function applySettingsToLayout(settings) {
  if (!settings || typeof settings !== "object") return;
  applyRobotsMeta(settings.indexing);

  document.querySelectorAll("[data-setting]").forEach((el) => {
    const key = el.getAttribute("data-setting");
    if (settings[key]) {
      el.textContent = String(settings[key]);
    }
  });

  const discordItem = document.getElementById("footerDiscordItem");
  const discordWrap = document.getElementById("footerDiscordWrap");
  if (discordItem && discordWrap) {
    if (isRealUrl(settings.discordUrl)) {
      discordWrap.innerHTML = `<a href="${escapeHtml(settings.discordUrl)}" target="_blank" rel="noopener noreferrer">Discord Community</a>`;
      discordItem.hidden = false;
    } else {
      discordWrap.textContent = "";
      discordItem.hidden = true;
    }
  }

  const emailItem = document.getElementById("footerEmailItem");
  const emailWrap = document.getElementById("footerEmailWrap");
  if (emailWrap) {
    if (isRealEmail(settings.email)) {
      emailWrap.innerHTML = `<a href="mailto:${escapeHtml(settings.email)}">${escapeHtml(settings.email)}</a>`;
      if (emailItem) emailItem.hidden = false;
    } else {
      emailWrap.textContent = "";
      if (emailItem) emailItem.hidden = true;
    }
  }

  const hoursItem = document.getElementById("footerBusinessHoursItem");
  const hoursEl = document.getElementById("footerBusinessHours");
  if (hoursItem && hoursEl) {
    const bh = String(settings.businessHours || "").trim();
    if (bh && !isPlaceholder(bh)) {
      hoursEl.textContent = `Business hours: ${bh}`;
      hoursItem.hidden = false;
    } else {
      hoursEl.textContent = "";
      hoursItem.hidden = true;
    }
  }

  const statusLink = document.getElementById("footerStatusLink");
  if (statusLink && isRealUrl(settings.statusPageUrl)) {
    statusLink.setAttribute("href", resolveNavHref(settings.statusPageUrl));
  }

  const ctaBanner = document.getElementById("footerCtaBanner");
  const ctaBtn = document.getElementById("footerCtaBtn");
  if (ctaBanner) {
    const hasCta = Boolean(settings.footerCtaText && settings.footerCtaText.trim());
    ctaBanner.style.display = hasCta ? "" : "none";
  }
  if (ctaBtn && isRealUrl(settings.footerCtaLink)) {
    ctaBtn.setAttribute("href", resolveNavHref(settings.footerCtaLink));
  }

  const socialContainer = document.getElementById("footerSocialLinks");
  if (socialContainer) {
    const links = Array.isArray(settings.socialLinks)
      ? settings.socialLinks.filter((item) => item && isRealUrl(item.url))
      : [];

    socialContainer.innerHTML = "";
    if (!links.length) {
      socialContainer.hidden = true;
    } else {
      socialContainer.hidden = false;
      links.slice(0, 10).forEach((item) => {
        const platform = detectPlatformIcon(item.label, item.url);
        const a = document.createElement("a");
        a.className = "footer-social-link";
        a.href = item.url;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        const labelText = item.label || platform;
        a.setAttribute("aria-label", labelText);
        a.title = labelText;
        a.innerHTML = SOCIAL_ICONS[platform] || SOCIAL_ICONS.website;
        socialContainer.appendChild(a);
      });
    }
  }
}

function bindHeaderBehaviours(headerEl) {
  const hamBtn = document.getElementById("hamBtn");
  const mobileMenu = document.getElementById("mobileMenu");

  if (hamBtn && mobileMenu) {
    const setMenuOpen = (open) => {
      hamBtn.classList.toggle("open", open);
      mobileMenu.classList.toggle("open", open);
      hamBtn.setAttribute("aria-expanded", String(open));
      document.body.style.overflow = open ? "hidden" : "";
    };

    hamBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      setMenuOpen(!mobileMenu.classList.contains("open"));
    });

    // Close mobile menu when any link inside it is clicked
    mobileMenu.querySelectorAll("a").forEach((link) => {
      link.addEventListener("click", () => setMenuOpen(false));
    });

    // Close mobile menu on outside click or Escape key
    document.addEventListener("click", (e) => {
      if (!mobileMenu.classList.contains("open")) return;
      if (mobileMenu.contains(e.target) || hamBtn.contains(e.target)) return;
      setMenuOpen(false);
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") setMenuOpen(false);
    });
  }

  // Bind currency toggle buttons (header + mobile menu stay in sync)
  document.querySelectorAll("[data-currency-btn]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const next = btn.getAttribute("data-currency-btn");
      const active = setCurrency(next);
      syncCurrencyButtons(active);
    });
  });

  window.addEventListener("currencychange", (e) => {
    if (e.detail && e.detail.currency) {
      syncCurrencyButtons(e.detail.currency);
    }
  });

  // Sticky header elevation on scroll
  const onScroll = () => {
    headerEl.classList.toggle("scrolled", window.scrollY > 20);
  };
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();
}

function bindFooterBehaviours() {
  const backToTop = document.getElementById("footerBackToTop");
  if (backToTop) {
    backToTop.addEventListener("click", (e) => {
      e.preventDefault();
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  }
}

function renderAuthControls(user, accountsEnabled, settings) {
  const desktopSlot = document.getElementById("headerAuthSlot");
  const mobileSlot = document.getElementById("mobileAuthSlot");

  let markup = "";
  if (accountsEnabled) {
    markup = user
      ? `<a href="/account/dashboard.html" class="nav-links">My account</a><button type="button" class="primary-btn header-logout-btn" data-logout-btn>Log out</button>`
      : `<a href="/account/login.html" class="primary-btn">Log in</a>`;
  } else {
    const panelUrl = String(settings?.panelUrl || "").trim();
    if (settings?.showPanelLogin === true && !isPlaceholder(panelUrl) && /^https:\/\//i.test(panelUrl)) {
      markup = `<a href="${escapeHtml(panelUrl)}" class="primary-btn" target="_blank" rel="noopener noreferrer">Panel login</a>`;
    }
  }

  [desktopSlot, mobileSlot].forEach((slot) => {
    if (!slot) return;
    slot.innerHTML = markup;
    slot.hidden = !markup;
  });

  if (accountsEnabled && user) {
    document.querySelectorAll("[data-logout-btn]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        btn.disabled = true;
        try { await logout(); } catch { /* ignore */ }
        window.location.href = "/index.html";
      });
    });
  }
}

function renderEarlyAccessBanner() {
  if (document.getElementById("earlyAccessBanner")) return;
  try {
    if (window.localStorage.getItem(EA_BANNER_KEY) === "1") return;
  } catch { /* ignore blocked storage */ }

  const bar = document.createElement("div");
  bar.id = "earlyAccessBanner";
  bar.className = "early-access-bar";
  bar.setAttribute("role", "region");
  bar.setAttribute("aria-label", "Early access notice");
  bar.innerHTML = `
    <span>Early access: we set up servers by hand. Expect a reply within 8 hours.</span>
    <button type="button" class="early-access-dismiss" aria-label="Dismiss early access notice">&times;</button>
  `;
  bar.querySelector(".early-access-dismiss").addEventListener("click", () => {
    try {
      window.localStorage.setItem(EA_BANNER_KEY, "1");
    } catch { /* ignore */ }
    bar.remove();
  });
  document.body.prepend(bar);
}

export async function initLayout() {
  ensureBaseStylesheet();

  let headerEl = document.getElementById("siteHeader") || document.querySelector("header.primary-header");
  if (!headerEl) {
    headerEl = document.createElement("header");
    headerEl.id = "siteHeader";
    document.body.prepend(headerEl);
  }

  let footerEl = document.getElementById("siteFooter") || document.querySelector("footer.site-footer");
  if (!footerEl) {
    footerEl = document.createElement("footer");
    footerEl.id = "siteFooter";
    document.body.appendChild(footerEl);
  }

  renderHeader(headerEl);
  renderFooter(footerEl);
  renderEarlyAccessBanner();
  bindHeaderBehaviours(headerEl);
  bindFooterBehaviours();
  updateBoundPrices(document);

  const [settingsRes, featuresRes] = await Promise.allSettled([
    getSettings(),
    getFeatures(),
  ]);

  const settings = settingsRes.status === "fulfilled" ? settingsRes.value : null;
  if (settings) {
    applySettingsToLayout(settings);
  }

  const accountsEnabled = featuresRes.status === "fulfilled" && featuresRes.value?.accounts === true;
  let user = null;
  if (accountsEnabled) {
    const meRes = await Promise.allSettled([getMe()]);
    user = meRes[0].status === "fulfilled" ? meRes[0].value?.user || null : null;
  }
  renderAuthControls(user, accountsEnabled, settings);
}

function onDomReady(fn) {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", fn);
  } else {
    fn();
  }
}

onDomReady(() => {
  initLayout();
});
