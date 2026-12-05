const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const REF_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const DEFAULT_STORAGE_FILE = path.join(__dirname, "..", "data", "private", "requests.jsonl");

const CONTACT_METHODS = new Map([
  ["discord", "Discord"],
  ["email", "Email"],
  ["whatsapp", "WhatsApp"],
]);

const COUNTRIES = new Map([
  ["nepal", "Nepal"],
  ["india", "India"],
  ["other", "Other"],
]);

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SERVER_NAME_RE = /^[a-zA-Z0-9-]{3,32}$/;

// In-process async mutex so concurrent writes never interleave JSON lines
let writeQueue = Promise.resolve();

function withWriteLock(fn) {
  const next = writeQueue.then(fn, fn);
  writeQueue = next.catch(() => {});
  return next;
}

function cleanText(val) {
  return typeof val === "string" ? val.trim() : "";
}

/**
 * Validate and normalize an incoming server request payload.
 * Returns { ok: true, data } or { ok: false, errors }.
 */
function validate(payload, { plans = [], softwareList = [] } = {}) {
  const input = payload && typeof payload === "object" ? payload : {};
  const errors = {};

  const name = cleanText(input.name);
  if (name.length < 2 || name.length > 80) {
    errors.name = "Full name must be between 2 and 80 characters.";
  }

  const rawMethod = cleanText(input.contactMethod).toLowerCase();
  const contactMethod = CONTACT_METHODS.get(rawMethod) || "";
  if (!contactMethod) {
    errors.contactMethod = "Choose Discord, Email, or WhatsApp.";
  }

  const contact = cleanText(input.contact);
  if (contact.length < 3 || contact.length > 120) {
    errors.contact = "Contact details must be between 3 and 120 characters.";
  } else if (contactMethod === "Email" && !EMAIL_RE.test(contact)) {
    errors.contact = "Please enter a valid email address.";
  }

  const rawCountry = cleanText(input.country).toLowerCase();
  const baseCountry = COUNTRIES.get(rawCountry) || "";
  let country = baseCountry;
  if (!baseCountry) {
    errors.country = "Please choose Nepal, India, or Other.";
  } else if (baseCountry === "Other") {
    const countryOther = cleanText(input.countryOther);
    if (countryOther.length < 2 || countryOther.length > 60) {
      errors.countryOther = "Please enter your country (2-60 characters).";
    } else {
      country = countryOther;
    }
  }

  const planId = cleanText(input.planId);
  const plan = Array.isArray(plans)
    ? plans.find((p) => p && p.id === planId && p.enabled !== false)
    : null;
  if (!plan) {
    errors.planId = "Please select a valid plan.";
  }

  const currency = cleanText(input.currency).toUpperCase();
  if (currency !== "NPR" && currency !== "INR") {
    errors.currency = "Currency must be NPR or INR.";
  } else if (plan && (typeof plan.prices?.[currency] !== "number" || !Number.isFinite(plan.prices[currency]))) {
    errors.currency = "Selected currency is unavailable for this plan.";
  }

  const softwareId = cleanText(input.softwareId || input.software);
  const softwareItem = Array.isArray(softwareList)
    ? softwareList.find((s) => s && s.id === softwareId)
    : null;
  if (!softwareItem) {
    errors.softwareId = "Please select a valid server software.";
  }

  const rawVersion = cleanText(input.version);
  const version = rawVersion || "Latest stable";
  if (version.length > 40) {
    errors.version = "Version must be 40 characters or fewer.";
  }

  const serverName = cleanText(input.serverName);
  if (!SERVER_NAME_RE.test(serverName)) {
    errors.serverName = "Server name must be 3-32 characters (letters, numbers, and hyphens only).";
  }

  const notes = typeof input.notes === "string" ? input.notes.trim() : "";
  if (notes.length > 1000) {
    errors.notes = "Notes must be 1000 characters or fewer.";
  }

  if (input.agreeTerms !== true) {
    errors.agreeTerms = "You must agree to the Terms and Privacy Policy.";
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    data: {
      name,
      contactMethod,
      contact,
      country,
      planId: plan.id,
      planName: plan.name,
      currency,
      quotedPrice: plan.prices[currency],
      software: softwareItem.name,
      softwareId: softwareItem.id,
      version,
      serverName,
      notes,
    },
  };
}

function readAllRequestsSync(storageFile = DEFAULT_STORAGE_FILE) {
  if (!fs.existsSync(storageFile)) return [];
  const raw = fs.readFileSync(storageFile, "utf8");
  const records = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      records.push(JSON.parse(trimmed));
    } catch {
      // Skip malformed line if any
    }
  }
  return records;
}

/**
 * Generate a collision-checked reference code like "ARC-7K4M2P".
 */
function makeReference(existingRefs = null, storageFile = DEFAULT_STORAGE_FILE) {
  const taken = existingRefs instanceof Set
    ? existingRefs
    : new Set(readAllRequestsSync(storageFile).map((r) => r && r.reference).filter(Boolean));

  for (let attempt = 0; attempt < 25; attempt += 1) {
    let code = "";
    for (let i = 0; i < 6; i += 1) {
      code += REF_ALPHABET[crypto.randomInt(0, REF_ALPHABET.length)];
    }
    const ref = `ARC-${code}`;
    if (!taken.has(ref)) {
      taken.add(ref);
      return ref;
    }
  }
  throw new Error("Could not generate a unique request reference");
}

function hashIp(ip) {
  const isDev = process.env.NODE_ENV === "development";
  const envSalt = typeof process.env.REQUEST_SALT === "string" ? process.env.REQUEST_SALT.trim() : "";
  if (!isDev && envSalt.length < 32) {
    throw new Error("REQUEST_SALT must be set and at least 32 characters in production.");
  }
  const salt = envSalt || "arcteryx-dev-request-salt";
  return crypto.createHash("sha256").update(`${salt}:${String(ip || "unknown")}`).digest("hex");
}

function findRecentDuplicate(contact, planId, windowMs = 10 * 60 * 1000, storageFile = DEFAULT_STORAGE_FILE) {
  const needleContact = cleanText(contact).toLowerCase();
  const cutoff = Date.now() - windowMs;
  const records = readAllRequestsSync(storageFile);
  for (let i = records.length - 1; i >= 0; i -= 1) {
    const rec = records[i];
    if (!rec) continue;
    const createdMs = Date.parse(rec.createdAt);
    if (!Number.isFinite(createdMs) || createdMs < cutoff) continue;
    if (String(rec.contact || "").trim().toLowerCase() === needleContact && rec.planId === planId) {
      return rec.reference || null;
    }
  }
  return null;
}

/**
 * Append a request record to data/private/requests.jsonl with a write lock and fsync.
 */
async function saveRequest(record, storageFile = DEFAULT_STORAGE_FILE) {
  return withWriteLock(async () => {
    const dir = path.dirname(storageFile);
    await fs.promises.mkdir(dir, { recursive: true });
    const line = `${JSON.stringify(record)}\n`;
    const handle = await fs.promises.open(storageFile, "a");
    try {
      await handle.write(line, null, "utf8");
      await handle.sync();
    } finally {
      await handle.close();
    }
    return record;
  });
}

/**
 * Update the notified flag on an existing saved record by reference under the write lock.
 */
async function markRequestNotified(reference, notified, storageFile = DEFAULT_STORAGE_FILE) {
  return withWriteLock(async () => {
    if (!fs.existsSync(storageFile)) return false;
    const raw = await fs.promises.readFile(storageFile, "utf8");
    const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
    let updated = false;
    for (let i = lines.length - 1; i >= 0; i -= 1) {
      try {
        const obj = JSON.parse(lines[i]);
        if (obj && obj.reference === reference) {
          obj.notified = Boolean(notified);
          lines[i] = JSON.stringify(obj);
          updated = true;
          break;
        }
      } catch {
        // Ignore unparseable lines
      }
    }
    if (!updated) return false;
    const handle = await fs.promises.open(storageFile, "w");
    try {
      await handle.write(`${lines.join("\n")}\n`, null, "utf8");
      await handle.sync();
    } finally {
      await handle.close();
    }
    return true;
  });
}

module.exports = {
  DEFAULT_STORAGE_FILE,
  validate,
  makeReference,
  hashIp,
  findRecentDuplicate,
  readAllRequestsSync,
  saveRequest,
  markRequestNotified,
  withWriteLock,
};
