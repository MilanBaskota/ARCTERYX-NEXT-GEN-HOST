const fs = require("fs");
const path = require("path");
const { writeStaffAtomic } = require("./staff");
const { withFileLock } = require("./stateStore");

const DEFAULT_CUSTOMERS_FILE = path.join(__dirname, "..", "data", "private", "customers.json");
const CUSTOMER_STATUSES = new Set(["active", "archived"]);

function readCustomersSync(customersFile = DEFAULT_CUSTOMERS_FILE) {
  if (!fs.existsSync(customersFile)) return [];
  const raw = fs.readFileSync(customersFile, "utf8").trim();
  if (!raw) return [];
  const parsed = JSON.parse(raw);
  return Array.isArray(parsed) ? parsed : [];
}

function nextCustomerId(records) {
  let maxNum = 0;
  for (const r of records) {
    const m = /^CUS-(\d+)$/.exec(String(r?.id || ""));
    if (m) {
      const n = Number(m[1]);
      if (n > maxNum) maxNum = n;
    }
  }
  return `CUS-${String(maxNum + 1).padStart(6, "0")}`;
}

function normKey(contactMethod, contact) {
  return `${String(contactMethod || "").trim().toLowerCase()}::${String(contact || "").trim().toLowerCase()}`;
}

async function ensureCustomerForRequest(
  reqRec,
  { nowMs = Date.now(), customersFile = DEFAULT_CUSTOMERS_FILE } = {}
) {
  return withFileLock(customersFile, async () => {
    const records = readCustomersSync(customersFile);
    const key = normKey(reqRec.contactMethod, reqRec.contact);
    const nowIso = new Date(nowMs).toISOString();

    const existingIdx = records.findIndex((c) => c && normKey(c.contactMethod, c.contact) === key);
    if (existingIdx !== -1) {
      const existing = { ...records[existingIdx] };
      const refs = Array.isArray(existing.requestReferences) ? [...existing.requestReferences] : [];
      if (reqRec.reference && !refs.includes(reqRec.reference)) {
        refs.push(reqRec.reference);
        existing.requestReferences = refs;
        existing.updatedAt = nowIso;
        existing.version = (Number.isInteger(existing.version) ? existing.version : 1) + 1;
        records[existingIdx] = existing;
        await writeStaffAtomic(records, customersFile);
      }
      return { ok: true, created: false, customer: existing };
    }

    const displayName = String(reqRec.name || "Customer").trim().slice(0, 80);
    const safeName = displayName.length >= 2 ? displayName : "Customer";

    const customer = {
      id: nextCustomerId(records),
      displayName: safeName,
      contactMethod: String(reqRec.contactMethod || "").trim(),
      contact: String(reqRec.contact || "").trim(),
      country: String(reqRec.country || "").trim(),
      notes: "",
      requestReferences: reqRec.reference ? [reqRec.reference] : [],
      status: "active",
      version: 1,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    records.push(customer);
    await writeStaffAtomic(records, customersFile);
    return { ok: true, created: true, customer };
  });
}

async function createCustomerManual(
  input,
  { nowMs = Date.now(), customersFile = DEFAULT_CUSTOMERS_FILE } = {}
) {
  const body = input && typeof input === "object" ? input : {};
  const displayName = typeof body.displayName === "string" ? body.displayName.trim() : "";
  const contactMethod = typeof body.contactMethod === "string" ? body.contactMethod.trim() : "";
  const contact = typeof body.contact === "string" ? body.contact.trim() : "";
  const country = typeof body.country === "string" ? body.country.trim() : "";
  const notes = typeof body.notes === "string" ? body.notes.trim() : "";

  const fields = {};
  if (displayName.length < 2 || displayName.length > 80) fields.displayName = "Display name must be 2-80 characters.";
  if (!contactMethod || contactMethod.length > 40) fields.contactMethod = "Contact method is required.";
  if (!contact || contact.length > 120) fields.contact = "Contact is required.";
  if (notes.length > 1000) fields.notes = "Notes must be 1000 characters or fewer.";
  if (Object.keys(fields).length > 0) {
    return { ok: false, statusCode: 400, code: "VALIDATION", message: "Invalid customer fields.", fields };
  }

  return withFileLock(customersFile, async () => {
    const records = readCustomersSync(customersFile);
    const key = normKey(contactMethod, contact);
    const dup = records.find((c) => c && normKey(c.contactMethod, c.contact) === key);
    if (dup) {
      return {
        ok: false,
        statusCode: 409,
        code: "DUPLICATE_CUSTOMER",
        message: `Customer already exists (${dup.id}).`,
        existingId: dup.id,
      };
    }

    const nowIso = new Date(nowMs).toISOString();
    const customer = {
      id: nextCustomerId(records),
      displayName,
      contactMethod,
      contact,
      country,
      notes,
      requestReferences: [],
      status: "active",
      version: 1,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    records.push(customer);
    await writeStaffAtomic(records, customersFile);
    return { ok: true, customer };
  });
}

async function updateCustomer(
  id,
  { displayName, notes, status, expectedVersion, nowMs = Date.now(), customersFile = DEFAULT_CUSTOMERS_FILE } = {}
) {
  return withFileLock(customersFile, async () => {
    const records = readCustomersSync(customersFile);
    const idx = records.findIndex((c) => c && c.id === id);
    if (idx === -1) {
      return { ok: false, statusCode: 404, code: "NOT_FOUND", message: "Customer not found." };
    }
    const cur = records[idx];
    if (cur.version !== expectedVersion) {
      return { ok: false, statusCode: 409, code: "CONFLICT", message: "This customer changed. Reload." };
    }

    const changedFields = [];
    const next = { ...cur };

    if (displayName !== undefined) {
      const cleanName = typeof displayName === "string" ? displayName.trim() : "";
      if (cleanName.length < 2 || cleanName.length > 80) {
        return { ok: false, statusCode: 400, code: "VALIDATION", message: "Display name must be 2-80 characters." };
      }
      if (cleanName !== cur.displayName) {
        next.displayName = cleanName;
        changedFields.push("displayName");
      }
    }

    if (notes !== undefined) {
      const cleanNotes = typeof notes === "string" ? notes.trim() : "";
      if (cleanNotes.length > 1000) {
        return { ok: false, statusCode: 400, code: "VALIDATION", message: "Notes must be 1000 characters or fewer." };
      }
      if (cleanNotes !== cur.notes) {
        next.notes = cleanNotes;
        changedFields.push("notes");
      }
    }

    if (status !== undefined) {
      const cleanStatus = typeof status === "string" ? status.trim() : "";
      if (!CUSTOMER_STATUSES.has(cleanStatus)) {
        return { ok: false, statusCode: 400, code: "VALIDATION", message: "Status must be active or archived." };
      }
      if (cleanStatus !== cur.status) {
        next.status = cleanStatus;
        changedFields.push("status");
      }
    }

    next.version = cur.version + 1;
    next.updatedAt = new Date(nowMs).toISOString();
    records[idx] = next;
    await writeStaffAtomic(records, customersFile);
    return { ok: true, customer: next, changedFields };
  });
}

module.exports = {
  DEFAULT_CUSTOMERS_FILE,
  readCustomersSync,
  ensureCustomerForRequest,
  createCustomerManual,
  updateCustomer,
};
