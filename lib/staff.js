const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const { normalizePermissionList, normalizeStaffRoles } = require("./permissions");

const DEFAULT_STAFF_FILE = path.join(__dirname, "..", "data", "private", "staff.json");
const BCRYPT_COST = 12;

// Precomputed cost-12 hash used for constant-time comparison when email is unknown
const DUMMY_PASSWORD_HASH = "$2b$12$C6UzMDM.H6dfI/f/IKcEeO6vM8tR4y8kF9qQ2X3r4z1Y7w5e9W1m.";

let staffWriteQueue = Promise.resolve();

function withStaffLock(fn) {
  const next = staffWriteQueue.then(fn, fn);
  staffWriteQueue = next.catch(() => {});
  return next;
}

function normalizeEmail(email) {
  return typeof email === "string" ? email.trim().toLowerCase() : "";
}

function migrateStaffRecord(rec) {
  if (!rec || typeof rec !== "object") return rec;
  const roles = normalizeStaffRoles(rec);
  const primaryRole = roles[0] || (typeof rec.role === "string" && rec.role.trim()) || "viewer";
  return {
    ...rec,
    role: primaryRole,
    roles: roles.length > 0 ? roles : [primaryRole],
    grants: normalizePermissionList(rec.grants),
    denies: normalizePermissionList(rec.denies),
  };
}

function readStaffSync(staffFile = DEFAULT_STAFF_FILE) {
  if (!fs.existsSync(staffFile)) return [];
  const raw = fs.readFileSync(staffFile, "utf8").trim();
  if (!raw) return [];
  const parsed = JSON.parse(raw);
  return Array.isArray(parsed) ? parsed.map(migrateStaffRecord) : [];
}

function stripLegacy2faFields(rec) {
  if (!rec || typeof rec !== "object") return rec;
  const {
    totpSecret: _a,
    pendingTotpSecret: _b,
    totpEnabled: _c,
    lastTotpStep: _d,
    recoveryCodeHashes: _e,
    ...clean
  } = rec;
  return clean;
}

async function writeStaffAtomic(records, staffFile = DEFAULT_STAFF_FILE) {
  const cleanRecords = Array.isArray(records) ? records.map(stripLegacy2faFields) : records;
  const dir = path.dirname(staffFile);
  await fs.promises.mkdir(dir, { recursive: true });
  const tmpFile = `${staffFile}.tmp.${process.pid}.${crypto.randomBytes(4).toString("hex")}`;
  const payload = `${JSON.stringify(cleanRecords, null, 2)}\n`;
  const handle = await fs.promises.open(tmpFile, "w");
  try {
    await handle.write(payload, null, "utf8");
    await handle.sync();
  } finally {
    await handle.close();
  }
  await fs.promises.rename(tmpFile, staffFile);
}

async function readStaff(staffFile = DEFAULT_STAFF_FILE) {
  return readStaffSync(staffFile);
}

async function writeStaff(records, staffFile = DEFAULT_STAFF_FILE) {
  return withStaffLock(async () => {
    await writeStaffAtomic(records, staffFile);
    return records;
  });
}

async function findStaffByEmail(email, staffFile = DEFAULT_STAFF_FILE) {
  const needle = normalizeEmail(email);
  if (!needle) return null;
  const records = readStaffSync(staffFile);
  return records.find((s) => s && normalizeEmail(s.email) === needle) || null;
}

async function findStaffById(id, staffFile = DEFAULT_STAFF_FILE) {
  if (!id || typeof id !== "string") return null;
  const records = readStaffSync(staffFile);
  return records.find((s) => s && s.id === id) || null;
}

async function updateStaffById(id, updaterFn, staffFile = DEFAULT_STAFF_FILE) {
  return withStaffLock(async () => {
    const records = readStaffSync(staffFile);
    const idx = records.findIndex((s) => s && s.id === id);
    if (idx === -1) return null;
    const updated = await updaterFn({ ...records[idx] });
    if (!updated) return null;
    records[idx] = updated;
    await writeStaffAtomic(records, staffFile);
    return updated;
  });
}

async function hashPassword(password) {
  return bcrypt.hash(String(password), BCRYPT_COST);
}

async function verifyPassword(password, hash) {
  if (!hash || typeof hash !== "string") {
    await bcrypt.compare(String(password || ""), DUMMY_PASSWORD_HASH);
    return false;
  }
  return bcrypt.compare(String(password || ""), hash);
}

function createStaffRecord({ email, passwordHash, role = "owner", roles, grants = [], denies = [] }) {
  const nowIso = new Date().toISOString();
  const normalizedRoles = Array.isArray(roles) && roles.length > 0
    ? normalizeStaffRoles({ roles })
    : normalizeStaffRoles({ role });
  const finalRoles = normalizedRoles.length > 0 ? normalizedRoles : ["owner"];
  return {
    id: crypto.randomUUID(),
    email: normalizeEmail(email),
    passwordHash,
    role: finalRoles[0],
    roles: finalRoles,
    grants: normalizePermissionList(grants),
    denies: normalizePermissionList(denies),
    failedLogins: 0,
    lockedUntil: null,
    passwordChangedAt: null,
    sessionsValidAfter: null,
    disabled: false,
    createdAt: nowIso,
  };
}

module.exports = {
  DEFAULT_STAFF_FILE,
  BCRYPT_COST,
  DUMMY_PASSWORD_HASH,
  normalizeEmail,
  migrateStaffRecord,
  readStaff,
  readStaffSync,
  writeStaff,
  findStaffByEmail,
  findStaffById,
  updateStaffById,
  hashPassword,
  verifyPassword,
  createStaffRecord,
  writeStaffAtomic,
  withStaffLock,
};
