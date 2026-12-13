const fs = require("fs");
const path = require("path");
const express = require("express");
const { writeStaffAtomic } = require("./staff");
const { DEFAULT_AUDIT_FILE, logAudit } = require("./audit");
const { requirePermission } = require("./permissions");
const { isAllowedOrigin } = require("./requestsRoute");

const DEFAULT_DATA_DIR = path.join(__dirname, "..", "data");

const PLAN_ALLOWED_FIELDS = new Set([
  "name",
  "icon",
  "enabled",
  "featured",
  "prices",
  "regularPrices",
  "offer",
  "pricesFinal",
  "nprOverride",
  "ramGb",
  "cpuPercent",
  "vCores",
  "storageGb",
  "location",
  "ports",
  "backups",
  "mysqlDatabases",
  "highlights",
  "notes",
]);

function roundToNearest5(value) {
  return Math.round(value / 5) * 5;
}

function readInrToNprRate(dataDir) {
  try {
    const settingsFile = path.join(dataDir, "settings.json");
    if (!fs.existsSync(settingsFile)) return 1.6;
    const s = JSON.parse(fs.readFileSync(settingsFile, "utf8"));
    const r = Number(s && s.inrToNprRate);
    return Number.isFinite(r) && r > 0 ? r : 1.6;
  } catch {
    return 1.6;
  }
}

const ADDON_ALLOWED_FIELDS = new Set(["name", "enabled", "prices", "pricesFinal"]);

let catalogWriteQueue = Promise.resolve();

function withCatalogLock(fn) {
  const next = catalogWriteQueue.then(fn, fn);
  catalogWriteQueue = next.catch(() => {});
  return next;
}

function readJsonArraySync(filePath) {
  if (!fs.existsSync(filePath)) return [];
  const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
  return Array.isArray(parsed) ? parsed : [];
}

function validateInt(value, min, max, label) {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    return `${label} must be a whole number between ${min} and ${max}.`;
  }
  return null;
}

function validatePrices(prices, enabled, fields) {
  if (!prices || typeof prices !== "object" || Array.isArray(prices)) {
    fields.prices = "Prices must be an object with NPR and INR.";
    return null;
  }
  const priceKeys = Object.keys(prices);
  for (const k of priceKeys) {
    if (k !== "NPR" && k !== "INR") {
      fields.prices = "Only NPR and INR prices are supported.";
      return null;
    }
  }

  const out = {};
  for (const cur of ["NPR", "INR"]) {
    const val = prices[cur];
    if (val === null || val === undefined) {
      out[cur] = null;
    } else if (typeof val === "number" && Number.isInteger(val) && val >= 0 && val <= 1000000) {
      out[cur] = val;
    } else {
      fields[`prices.${cur}`] = `${cur} price must be a whole number between 0 and 1,000,000.`;
    }
  }

  if (enabled && (out.NPR === null || out.INR === null || out.NPR < 1 || out.INR < 1)) {
    fields.prices = "Enabled items must have both NPR and INR prices set (at least 1).";
  }

  return out;
}

function validatePlanPatch(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, message: "Invalid request body.", fields: { body: "Expected a JSON object." } };
  }

  const fields = {};
  for (const key of Object.keys(body)) {
    if (!PLAN_ALLOWED_FIELDS.has(key)) {
      fields[key] = "Field is not editable.";
    }
  }
  if (Object.keys(fields).length > 0) {
    return { ok: false, message: "Unknown or disallowed fields.", fields };
  }

  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (name.length < 1 || name.length > 40) {
    fields.name = "Name must be between 1 and 40 characters.";
  }

  if (typeof body.enabled !== "boolean") {
    fields.enabled = "Enabled must be true or false.";
  }
  if (typeof body.featured !== "boolean") {
    fields.featured = "Popular (featured) must be true or false.";
  }
  if (body.pricesFinal !== undefined && typeof body.pricesFinal !== "boolean") {
    fields.pricesFinal = "pricesFinal must be true or false.";
  }

  const cleanPrices = validatePrices(body.prices, body.enabled === true, fields);
  if (body.pricesFinal === true && cleanPrices && (cleanPrices.NPR === null || cleanPrices.INR === null)) {
    fields.pricesFinal = "Both NPR and INR prices must be set to mark prices as final.";
  }

  let cleanRegularPrices = { NPR: null, INR: null };
  if (body.regularPrices !== undefined && body.regularPrices !== null) {
    if (typeof body.regularPrices !== "object" || Array.isArray(body.regularPrices)) {
      fields.regularPrices = "regularPrices must be an object with NPR and INR.";
    } else {
      for (const cur of ["NPR", "INR"]) {
        const val = body.regularPrices[cur];
        if (val === null || val === undefined) {
          cleanRegularPrices[cur] = null;
        } else if (typeof val === "number" && Number.isInteger(val) && val >= 0 && val <= 1000000) {
          cleanRegularPrices[cur] = val;
        } else {
          fields[`regularPrices.${cur}`] = `${cur} regular price must be a whole number between 0 and 1,000,000.`;
        }
      }
    }
  }

  let cleanOffer = { enabled: false, label: "", endsAt: null };
  if (body.offer !== undefined && body.offer !== null) {
    if (typeof body.offer !== "object" || Array.isArray(body.offer)) {
      fields.offer = "offer must be an object.";
    } else {
      const enabled = Boolean(body.offer.enabled);
      const label = typeof body.offer.label === "string" ? body.offer.label.trim().slice(0, 40) : "";
      const endsAt = typeof body.offer.endsAt === "string" && body.offer.endsAt.trim() ? body.offer.endsAt.trim() : null;
      if (endsAt && Number.isNaN(Date.parse(endsAt))) {
        fields["offer.endsAt"] = "Offer end date must be a valid date.";
      }
      if (enabled) {
        let hasHigherRegular = false;
        for (const cur of ["NPR", "INR"]) {
          const reg = cleanRegularPrices[cur];
          const sell = cleanPrices?.[cur];
          if (reg !== null) {
            if (sell !== null && reg <= sell) {
              fields[`regularPrices.${cur}`] = `${cur} regular price must be greater than selling price when offer is enabled.`;
            } else if (sell !== null && reg > sell) {
              hasHigherRegular = true;
            }
          }
        }
        if (!hasHigherRegular) {
          fields.offer = "Set at least one regular price higher than the selling price to enable an offer.";
        }
      }
      cleanOffer = { enabled, label, endsAt };
    }
  }

  const isEnabled = body.enabled === true;
  const icon = typeof body.icon === "string" ? body.icon.trim().slice(0, 16) : "";
  const location = typeof body.location === "string" ? body.location.trim().slice(0, 60) : "";

  const checkOptionalOrRequiredInt = (val, min, max, label, key) => {
    if (!isEnabled && (val === null || val === undefined || val === "")) return;
    const err = validateInt(val, min, max, label);
    if (err) fields[key] = err;
  };

  checkOptionalOrRequiredInt(body.ramGb, 1, 256, "RAM (GB)", "ramGb");
  if (body.cpuPercent !== undefined) {
    checkOptionalOrRequiredInt(body.cpuPercent, 50, 3200, "CPU (%)", "cpuPercent");
  }
  if (body.vCores !== undefined) {
    checkOptionalOrRequiredInt(body.vCores, 1, 64, "vCores", "vCores");
  }
  checkOptionalOrRequiredInt(body.storageGb, 1, 2000, "Storage (GB)", "storageGb");
  checkOptionalOrRequiredInt(body.backups, 0, 50, "Backups", "backups");
  if (body.ports !== undefined) {
    checkOptionalOrRequiredInt(body.ports, 1, 100, "Ports", "ports");
  }
  if (body.mysqlDatabases !== undefined) {
    checkOptionalOrRequiredInt(body.mysqlDatabases, 0, 50, "MySQL databases", "mysqlDatabases");
  }

  let highlights = [];
  if (body.highlights !== undefined) {
    if (!Array.isArray(body.highlights)) {
      fields.highlights = "Highlights must be a list of short lines.";
    } else if (body.highlights.length > 8) {
      fields.highlights = "Highlights may contain at most 8 items.";
    } else {
      highlights = body.highlights.map((item) => (typeof item === "string" ? item.trim() : ""));
      if (highlights.some((h) => h.length < 1 || h.length > 80)) {
        fields.highlights = "Each highlight must be between 1 and 80 characters.";
      }
    }
  }

  const notes = typeof body.notes === "string" ? body.notes.trim() : "";
  if (notes.length > 300) {
    fields.notes = "Notes must be 300 characters or fewer.";
  }

  if (Object.keys(fields).length > 0) {
    return { ok: false, message: "Please fix the highlighted fields.", fields };
  }

  return {
    ok: true,
    data: {
      name,
      ...(body.icon !== undefined ? { icon } : {}),
      enabled: body.enabled,
      featured: body.featured,
      prices: cleanPrices,
      regularPrices: cleanRegularPrices,
      offer: cleanOffer,
      pricesFinal: body.pricesFinal === true,
      ...(body.nprOverride !== undefined ? { nprOverride: Boolean(body.nprOverride), nprCalculated: !Boolean(body.nprOverride) } : {}),
      ramGb: body.ramGb ?? null,
      ...(body.cpuPercent !== undefined ? { cpuPercent: body.cpuPercent ?? null } : {}),
      ...(body.vCores !== undefined ? { vCores: body.vCores ?? null } : {}),
      storageGb: body.storageGb ?? null,
      ...(body.location !== undefined ? { location } : {}),
      ...(body.ports !== undefined ? { ports: body.ports ?? null } : {}),
      backups: body.backups ?? null,
      ...(body.mysqlDatabases !== undefined ? { mysqlDatabases: body.mysqlDatabases ?? null } : {}),
      ...(body.highlights !== undefined ? { highlights } : {}),
      notes,
    },
  };
}

function validateAddonPatch(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, message: "Invalid request body.", fields: { body: "Expected a JSON object." } };
  }

  const fields = {};
  for (const key of Object.keys(body)) {
    if (!ADDON_ALLOWED_FIELDS.has(key)) {
      fields[key] = "Field is not editable.";
    }
  }
  if (Object.keys(fields).length > 0) {
    return { ok: false, message: "Unknown or disallowed fields.", fields };
  }

  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (name.length < 1 || name.length > 40) {
    fields.name = "Name must be between 1 and 40 characters.";
  }

  if (typeof body.enabled !== "boolean") {
    fields.enabled = "Enabled must be true or false.";
  }
  if (body.pricesFinal !== undefined && typeof body.pricesFinal !== "boolean") {
    fields.pricesFinal = "pricesFinal must be true or false.";
  }

  const cleanPrices = validatePrices(body.prices, body.enabled === true, fields);
  if (body.pricesFinal === true && cleanPrices && (cleanPrices.NPR === null || cleanPrices.INR === null)) {
    fields.pricesFinal = "Both NPR and INR prices must be set to mark prices as final.";
  }

  let cleanRegularPrices = { NPR: null, INR: null };
  if (body.regularPrices !== undefined && body.regularPrices !== null) {
    if (typeof body.regularPrices !== "object" || Array.isArray(body.regularPrices)) {
      fields.regularPrices = "regularPrices must be an object with NPR and INR.";
    } else {
      for (const cur of ["NPR", "INR"]) {
        const val = body.regularPrices[cur];
        if (val === null || val === undefined) {
          cleanRegularPrices[cur] = null;
        } else if (typeof val === "number" && Number.isInteger(val) && val >= 0 && val <= 1000000) {
          cleanRegularPrices[cur] = val;
        } else {
          fields[`regularPrices.${cur}`] = `${cur} regular price must be a whole number between 0 and 1,000,000.`;
        }
      }
    }
  }

  let cleanOffer = { enabled: false, label: "", endsAt: null };
  if (body.offer !== undefined && body.offer !== null) {
    if (typeof body.offer !== "object" || Array.isArray(body.offer)) {
      fields.offer = "offer must be an object.";
    } else {
      const enabled = Boolean(body.offer.enabled);
      const label = typeof body.offer.label === "string" ? body.offer.label.trim().slice(0, 40) : "";
      const endsAt = typeof body.offer.endsAt === "string" && body.offer.endsAt.trim() ? body.offer.endsAt.trim() : null;
      if (endsAt && Number.isNaN(Date.parse(endsAt))) {
        fields["offer.endsAt"] = "Offer end date must be a valid date.";
      }
      if (enabled) {
        let hasHigherRegular = false;
        for (const cur of ["NPR", "INR"]) {
          const reg = cleanRegularPrices[cur];
          const sell = cleanPrices?.[cur];
          if (reg !== null) {
            if (sell !== null && reg <= sell) {
              fields[`regularPrices.${cur}`] = `${cur} regular price must be greater than selling price when offer is enabled.`;
            } else if (sell !== null && reg > sell) {
              hasHigherRegular = true;
            }
          }
        }
        if (!hasHigherRegular) {
          fields.offer = "Set at least one regular price higher than the selling price to enable an offer.";
        }
      }
      cleanOffer = { enabled, label, endsAt };
    }
  }

  if (Object.keys(fields).length > 0) {
    return { ok: false, message: "Please fix the highlighted fields.", fields };
  }

  return {
    ok: true,
    data: {
      name,
      enabled: body.enabled,
      prices: cleanPrices,
      regularPrices: cleanRegularPrices,
      offer: cleanOffer,
      pricesFinal: body.pricesFinal === true,
    },
  };
}

function computePlaceholderState(prev, nextPrices, pricesFinal) {
  const bothPricesSet = nextPrices.NPR !== null && nextPrices.INR !== null;
  const priceRemoved = nextPrices.NPR === null || nextPrices.INR === null;
  const priceChanged =
    (prev.prices?.NPR ?? null) !== nextPrices.NPR ||
    (prev.prices?.INR ?? null) !== nextPrices.INR;

  if (priceRemoved) {
    return { placeholder: true, confirmed: false };
  }
  if (pricesFinal === true && bothPricesSet) {
    return { placeholder: false, confirmed: true };
  }
  if (priceChanged) {
    return { placeholder: true, confirmed: false };
  }
  return {
    placeholder: Boolean(prev.placeholder),
    confirmed: Boolean(prev.confirmed),
  };
}

function diffChangedFields(before, after, keys) {
  const changed = [];
  for (const k of keys) {
    if (JSON.stringify(before[k]) !== JSON.stringify(after[k])) {
      changed.push(k);
    }
  }
  return changed;
}

function createAdminCatalogRouter({
  isProd = false,
  dataDir = DEFAULT_DATA_DIR,
  auditFile = DEFAULT_AUDIT_FILE,
} = {}) {
  const router = express.Router();
  const plansFile = path.join(dataDir, "plans.json");
  const addonsFile = path.join(dataDir, "addons.json");

  router.use(express.json({ limit: "20kb" }));

  router.use((req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    if (req.method === "PUT" || req.method === "POST" || req.method === "DELETE") {
      const origin = req.get("origin");
      if (!isAllowedOrigin(origin, isProd)) {
        return res.status(403).json({
          error: { code: "FORBIDDEN_ORIGIN", message: "Request origin is not allowed." },
        });
      }
      if (!req.is("application/json")) {
        return res.status(415).json({
          error: { code: "UNSUPPORTED_MEDIA_TYPE", message: "Content-Type must be application/json." },
        });
      }
    }
    return next();
  });

  router.get("/rate", requirePermission("catalog.read"), (req, res) => {
    return res.json({ inrToNprRate: readInrToNprRate(dataDir) });
  });

  router.put("/rate", requirePermission("catalog.write"), async (req, res) => {
    const rate = Number(req.body && req.body.inrToNprRate);
    if (!Number.isFinite(rate) || rate < 0.1 || rate > 10) {
      return res.status(400).json({
        error: { code: "VALIDATION", message: "Conversion rate must be between 0.1 and 10." },
      });
    }
    const cleanRate = Number(rate.toFixed(4));
    const settingsFile = path.join(dataDir, "settings.json");

    await withCatalogLock(async () => {
      let settings = {};
      if (fs.existsSync(settingsFile)) {
        settings = JSON.parse(fs.readFileSync(settingsFile, "utf8")) || {};
      }
      settings.inrToNprRate = cleanRate;
      await writeStaffAtomic(settings, settingsFile);

      const plans = readJsonArraySync(plansFile);
      const updatedPlans = plans.map((p) => {
        if (!p || p.nprOverride === true || typeof p.prices?.INR !== "number") return p;
        return {
          ...p,
          prices: { ...p.prices, NPR: roundToNearest5(p.prices.INR * cleanRate) },
          nprCalculated: true,
        };
      });
      await writeStaffAtomic(updatedPlans, plansFile);
    });

    await logAudit(req.admin?.id || "anonymous", "catalog.rate.update", { inrToNprRate: cleanRate }, auditFile);
    return res.json({ ok: true, inrToNprRate: cleanRate });
  });

  router.get("/plans", requirePermission("catalog.read"), (req, res) => {
    return res.json(readJsonArraySync(plansFile));
  });

  router.get("/addons", requirePermission("catalog.read"), (req, res) => {
    return res.json(readJsonArraySync(addonsFile));
  });

  router.put("/plans/:id", requirePermission("catalog.write"), async (req, res) => {
    const id = String(req.params.id || "").trim();
    const validation = validatePlanPatch(req.body);
    if (!validation.ok) {
      return res.status(400).json({
        error: { code: "VALIDATION", message: validation.message, fields: validation.fields },
      });
    }

    const { pricesFinal, ...storedPatch } = validation.data;

    let savedItem = null;
    let changedFields = [];
    let notFound = false;

    await withCatalogLock(async () => {
      const plans = readJsonArraySync(plansFile);
      const idx = plans.findIndex((p) => p && p.id === id);
      if (idx === -1) {
        notFound = true;
        return;
      }

      const prev = plans[idx];
      const stateFlags = computePlaceholderState(prev, storedPatch.prices, pricesFinal);
      const nextItem = {
        ...prev,
        ...storedPatch,
        ...stateFlags,
      };

      const nextPlans = plans.map((p, i) => {
        if (i === idx) return nextItem;
        if (storedPatch.featured && p && p.featured) {
          return { ...p, featured: false };
        }
        return p;
      });

      await writeStaffAtomic(nextPlans, plansFile);
      savedItem = nextItem;
      const compareKeys = [...PLAN_ALLOWED_FIELDS].filter((k) => k !== "pricesFinal");
      changedFields = diffChangedFields(prev, nextItem, [...compareKeys, "placeholder", "confirmed"]);
    });

    if (notFound) {
      return res.status(404).json({ error: { code: "NOT_FOUND", message: "Plan not found." } });
    }

    await logAudit(
      req.admin?.id || "anonymous",
      "catalog.update",
      {
        result: "success",
        ip: req.ip,
        userAgent: req.get("user-agent"),
        collection: "plans",
        itemId: id,
        changedFields,
        pricesFinal,
      },
      auditFile
    );

    return res.json({ ok: true, item: savedItem });
  });

  router.put("/addons/:id", requirePermission("catalog.write"), async (req, res) => {
    const id = String(req.params.id || "").trim();
    const validation = validateAddonPatch(req.body);
    if (!validation.ok) {
      return res.status(400).json({
        error: { code: "VALIDATION", message: validation.message, fields: validation.fields },
      });
    }

    const { pricesFinal, ...storedPatch } = validation.data;

    let savedItem = null;
    let changedFields = [];
    let notFound = false;

    await withCatalogLock(async () => {
      const addons = readJsonArraySync(addonsFile);
      const idx = addons.findIndex((a) => a && a.id === id);
      if (idx === -1) {
        notFound = true;
        return;
      }

      const prev = addons[idx];
      const stateFlags = computePlaceholderState(prev, storedPatch.prices, pricesFinal);
      const nextItem = {
        ...prev,
        ...storedPatch,
        ...stateFlags,
      };
      addons[idx] = nextItem;

      await writeStaffAtomic(addons, addonsFile);
      savedItem = nextItem;
      const compareKeys = [...ADDON_ALLOWED_FIELDS].filter((k) => k !== "pricesFinal");
      changedFields = diffChangedFields(prev, nextItem, [...compareKeys, "placeholder", "confirmed"]);
    });

    if (notFound) {
      return res.status(404).json({ error: { code: "NOT_FOUND", message: "Add-on not found." } });
    }

    await logAudit(
      req.admin?.id || "anonymous",
      "catalog.update",
      {
        result: "success",
        ip: req.ip,
        userAgent: req.get("user-agent"),
        collection: "addons",
        itemId: id,
        changedFields,
        pricesFinal,
      },
      auditFile
    );

    return res.json({ ok: true, item: savedItem });
  });

  return router;
}

module.exports = {
  createAdminCatalogRouter,
  validatePlanPatch,
  validateAddonPatch,
};
