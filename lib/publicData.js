const { pickPublicSettings } = require("./publicSettings");

const DEFAULT_POPUP_TIMEZONE = "Asia/Kathmandu";

function getZonedDateParts(nowMs = Date.now(), timeZone = DEFAULT_POPUP_TIMEZONE) {
  const date = new Date(nowMs);
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    weekday: "short",
  });
  const parts = {};
  for (const p of fmt.formatToParts(date)) {
    parts[p.type] = p.value;
  }
  const dateStr = `${parts.year}-${parts.month}-${parts.day}`;
  const timeStr = `${parts.hour === "24" ? "00" : parts.hour}:${parts.minute}`;
  const weekdayMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const weekday = weekdayMap[parts.weekday] ?? date.getDay();
  return { dateStr, timeStr, weekday };
}

function isPopupActiveNow(popup, nowMs = Date.now(), timeZone = DEFAULT_POPUP_TIMEZONE) {
  if (!popup || typeof popup !== "object" || popup.enabled !== true) return false;

  const { dateStr, timeStr, weekday } = getZonedDateParts(nowMs, timeZone);

  if (typeof popup.startDate === "string" && popup.startDate.trim()) {
    if (dateStr < popup.startDate.trim()) return false;
  }
  if (typeof popup.endDate === "string" && popup.endDate.trim()) {
    if (dateStr > popup.endDate.trim()) return false;
  }

  if (Array.isArray(popup.weekdays) && popup.weekdays.length > 0) {
    const allowedDays = new Set(popup.weekdays.map((d) => Number(d)));
    if (!allowedDays.has(weekday)) return false;
  }

  const startTime = typeof popup.startTime === "string" ? popup.startTime.trim() : "";
  const endTime = typeof popup.endTime === "string" ? popup.endTime.trim() : "";
  if (startTime && endTime) {
    if (startTime <= endTime) {
      if (timeStr < startTime || timeStr > endTime) return false;
    } else {
      // Overnight window (e.g. 22:00 to 06:00)
      if (timeStr < startTime && timeStr > endTime) return false;
    }
  } else if (startTime && timeStr < startTime) {
    return false;
  } else if (endTime && timeStr > endTime) {
    return false;
  }

  return true;
}

function serializeFeatures(raw) {
  const f = raw && typeof raw === "object" ? raw : {};
  return {
    trial: Boolean(f.trial),
    reviews: Boolean(f.reviews),
    accounts: Boolean(f.accounts),
    requests: Boolean(f.requests),
    contact: Boolean(f.contact),
  };
}

function serializePlans(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((p) => p && typeof p === "object" && p.enabled !== false)
    .map((p) => ({
      id: p.id,
      name: p.name,
      enabled: true,
      featured: Boolean(p.featured),
      billingPeriods: Array.isArray(p.billingPeriods) ? p.billingPeriods : ["monthly"],
      supports: p.supports && typeof p.supports === "object"
        ? { plugins: Boolean(p.supports.plugins), mods: Boolean(p.supports.mods) }
        : { plugins: Boolean(p.supportsPlugins), mods: Boolean(p.supportsMods) },
      ramGb: p.ramGb,
      vCores: p.vCores,
      vCoreType: p.vCoreType,
      vCoreLabel: p.vCoreLabel,
      storageGb: p.storageGb,
      storageType: p.storageType,
      backups: p.backups,
      supportsPlugins: Boolean(p.supportsPlugins),
      supportsMods: Boolean(p.supportsMods),
      supportsJava: p.supportsJava !== false,
      supportsBedrock: p.supportsBedrock !== false,
      highlights: Array.isArray(p.highlights) ? p.highlights : [],
      prices: p.prices && typeof p.prices === "object"
        ? { NPR: p.prices.NPR ?? null, INR: p.prices.INR ?? null }
        : { NPR: null, INR: null },
      billingCycle: p.billingCycle || "monthly",
    }));
}

function serializeAddons(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((a) => a && typeof a === "object" && a.enabled !== false)
    .map((a) => ({
      id: a.id,
      category: a.category,
      name: a.name,
      unit: a.unit,
      enabled: true,
      prices: a.prices && typeof a.prices === "object"
        ? { NPR: a.prices.NPR ?? null, INR: a.prices.INR ?? null }
        : { NPR: null, INR: null },
    }));
}

function serializeFaq(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item) => item && typeof item === "object" && item.published !== false)
    .map((item) => ({
      id: item.id,
      category: item.category,
      question: item.question,
      answer: item.answer,
    }));
}

function serializeAnnouncements(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item) => item && typeof item === "object" && item.published !== false)
    .map((item) => ({
      id: item.id,
      title: item.title,
      body: item.body,
      ...(item.severity ? { severity: item.severity } : {}),
      publishedAt: item.publishedAt,
    }));
}

function serializeArticles(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item) => item && typeof item === "object" && item.published !== false)
    .map((item) => ({
      id: item.id,
      slug: item.slug,
      title: item.title,
      category: item.category,
      summary: item.summary,
      updated: item.updated,
      blocks: Array.isArray(item.blocks) ? item.blocks : [],
    }));
}

function serializePosts(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item) => item && typeof item === "object" && item.published !== false)
    .map((item) => ({
      id: item.id,
      slug: item.slug,
      title: item.title,
      date: item.date,
      summary: item.summary,
      blocks: Array.isArray(item.blocks) ? item.blocks : [],
    }));
}

function serializeStatus(raw) {
  const s = raw && typeof raw === "object" ? raw : {};
  return {
    updated: s.updated || "",
    components: Array.isArray(s.components) ? s.components : [],
    incidents: Array.isArray(s.incidents) ? s.incidents : [],
    maintenance: Array.isArray(s.maintenance) ? s.maintenance : [],
  };
}

function serializeSoftware(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item) => item && typeof item === "object")
    .map((item) => ({
      id: item.id,
      name: item.name,
      edition: item.edition,
      supportsPlugins: Boolean(item.supportsPlugins),
      supportsMods: Boolean(item.supportsMods),
      versions: Array.isArray(item.versions) ? item.versions : [],
      ...(item.note ? { note: item.note } : {}),
    }));
}

function serializeLocations(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item) => item && typeof item === "object")
    .map((item) => ({
      id: item.id,
      cityCountry: item.cityCountry,
      note: item.note,
    }));
}

function serializeActivePopups(raw, nowMs = Date.now(), timeZone = DEFAULT_POPUP_TIMEZONE) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((p) => isPopupActiveNow(p, nowMs, timeZone))
    .sort((a, b) => (Number(a.priority ?? a.order ?? 999) - Number(b.priority ?? b.order ?? 999)))
    .map((p) => ({
      id: p.id,
      ...(p.tag ? { tag: p.tag } : {}),
      title: p.title || "",
      message: p.message || "",
      ...(p.image ? { image: p.image } : {}),
      ...(p.ctaLabel ? { ctaLabel: p.ctaLabel } : {}),
      ...(p.ctaLink ? { ctaLink: p.ctaLink } : {}),
      frequency: p.frequency || "oncePerDay",
    }));
}

const PUBLIC_COLLECTION_SERIALIZERS = {
  features: serializeFeatures,
  settings: pickPublicSettings,
  plans: serializePlans,
  addons: serializeAddons,
  faq: serializeFaq,
  announcements: serializeAnnouncements,
  articles: serializeArticles,
  posts: serializePosts,
  status: serializeStatus,
  software: serializeSoftware,
  locations: serializeLocations,
};

module.exports = {
  DEFAULT_POPUP_TIMEZONE,
  isPopupActiveNow,
  serializeActivePopups,
  PUBLIC_COLLECTION_SERIALIZERS,
};
