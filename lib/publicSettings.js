const PUBLIC_SETTINGS_KEYS = [
  "brandName",
  "tagline",
  "companyLegalName",
  "registrationStatus",
  "legalReviewed",
  "legalLastUpdated",
  "turnstileSiteKey",
  "siteUrl",
  "indexing",
  "location",
  "nodeLocation",
  "supportPromise",
  "supportReplyPromise",
  "businessHours",
  "supportHours",
  "email",
  "supportEmail",
  "discordUrl",
  "panelUrl",
  "showPanelLogin",
  "statusPageUrl",
  "socialLinks",
  "footerCtaText",
  "footerCtaLabel",
  "footerCtaLink",
  "footerCopyright",
  "footerNote",
  "paymentMethods",
  "setupTime",
  "seasonalEffect",
];

const PUBLIC_SETTINGS_SET = new Set(PUBLIC_SETTINGS_KEYS);
const BOOLEAN_KEYS = new Set(["legalReviewed", "indexing", "showPanelLogin"]);
const HTTPS_URL_KEYS = new Set(["siteUrl", "discordUrl", "panelUrl"]);
const EMAIL_KEYS = new Set(["email", "supportEmail"]);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isValidHttpsUrl(val) {
  if (typeof val !== "string" || !val.startsWith("https://")) return false;
  try {
    const u = new URL(val);
    return u.protocol === "https:";
  } catch {
    return false;
  }
}

function validateSettingsPatch(body, currentSettings = {}) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, message: "Settings payload must be a JSON object.", fields: { body: "Expected object." } };
  }

  const fields = {};
  const { confirmIndexing, ...incoming } = body;

  for (const key of Object.keys(incoming)) {
    if (!PUBLIC_SETTINGS_SET.has(key)) {
      fields[key] = "Unknown or disallowed settings key.";
    }
  }
  if (Object.keys(fields).length > 0) {
    return { ok: false, message: "Unknown or disallowed settings keys.", fields };
  }

  const next = { ...currentSettings };
  const changedFields = [];

  for (const [key, val] of Object.entries(incoming)) {
    if (BOOLEAN_KEYS.has(key)) {
      if (typeof val !== "boolean") {
        fields[key] = `${key} must be true or false.`;
        continue;
      }
      if (key === "indexing" && val !== Boolean(currentSettings.indexing)) {
        const expectedWord = val ? "ENABLE" : "DISABLE";
        if (String(confirmIndexing || "").trim() !== expectedWord) {
          fields.indexing = `Changing indexing requires typed confirmation: ${expectedWord}`;
          continue;
        }
      }
      if (next[key] !== val) changedFields.push(key);
      next[key] = val;
      continue;
    }

    if (key === "socialLinks") {
      if (!Array.isArray(val) || val.length > 10) {
        fields.socialLinks = "socialLinks must be an array of at most 10 items.";
        continue;
      }
      const cleanLinks = [];
      val.forEach((item, idx) => {
        if (!item || typeof item !== "object" || Array.isArray(item)) {
          fields[`socialLinks[${idx}]`] = "Link must be an object.";
          return;
        }
        const label = typeof item.label === "string" ? item.label.trim() : "";
        const url = typeof item.url === "string" ? item.url.trim() : "";
        if (label.length < 1 || label.length > 40) {
          fields[`socialLinks[${idx}].label`] = "Label must be 1-40 characters.";
        }
        if (!isValidHttpsUrl(url)) {
          fields[`socialLinks[${idx}].url`] = "URL must start with https://.";
        }
        cleanLinks.push({ label, url });
      });
      next.socialLinks = cleanLinks;
      changedFields.push("socialLinks");
      continue;
    }

    if (typeof val !== "string") {
      fields[key] = `${key} must be a string.`;
      continue;
    }
    const trimmed = val.trim();
    if (trimmed.length > 300) {
      fields[key] = `${key} must be 300 characters or fewer.`;
      continue;
    }

    if (HTTPS_URL_KEYS.has(key) && trimmed !== "" && !isValidHttpsUrl(trimmed)) {
      fields[key] = `${key} must be a valid https:// URL.`;
      continue;
    }

    if (EMAIL_KEYS.has(key) && trimmed !== "" && (trimmed.length > 120 || !EMAIL_RE.test(trimmed))) {
      fields[key] = `${key} must be a valid email address.`;
      continue;
    }

    if (next[key] !== trimmed) changedFields.push(key);
    next[key] = trimmed;
  }

  if (Object.keys(fields).length > 0) {
    return { ok: false, message: "Please fix the highlighted settings fields.", fields };
  }

  // Strip any non-public keys so secrets never live in settings.json
  const sanitized = {};
  for (const k of PUBLIC_SETTINGS_KEYS) {
    if (Object.prototype.hasOwnProperty.call(next, k)) {
      sanitized[k] = next[k];
    }
  }

  return { ok: true, data: sanitized, changedFields };
}

module.exports = {
  PUBLIC_SETTINGS_KEYS,
  PUBLIC_SETTINGS_SET,
  isValidHttpsUrl,
  validateSettingsPatch,
};
