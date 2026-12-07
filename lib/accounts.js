const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const bcrypt = require("bcryptjs");

const DEFAULT_ACCOUNTS_FILE = path.join(__dirname, "..", "data", "private", "accounts.json");
const BCRYPT_COST = 12;
const RESET_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

let accountsWriteQueue = Promise.resolve();

function withAccountsLock(fn) {
  const next = accountsWriteQueue.then(fn, fn);
  accountsWriteQueue = next.catch(() => {});
  return next;
}

function normalizeEmail(email) {
  return typeof email === "string" ? email.trim().toLowerCase() : "";
}

function readAccountsSync(accountsFile = DEFAULT_ACCOUNTS_FILE) {
  if (!fs.existsSync(accountsFile)) return [];
  const raw = fs.readFileSync(accountsFile, "utf8").trim();
  if (!raw) return [];
  const parsed = JSON.parse(raw);
  return Array.isArray(parsed) ? parsed : [];
}

async function writeAccountsAtomic(records, accountsFile = DEFAULT_ACCOUNTS_FILE) {
  const dir = path.dirname(accountsFile);
  await fs.promises.mkdir(dir, { recursive: true });
  const tmpFile = `${accountsFile}.tmp.${process.pid}.${crypto.randomBytes(4).toString("hex")}`;
  const payload = `${JSON.stringify(records, null, 2)}\n`;
  const handle = await fs.promises.open(tmpFile, "w");
  try {
    await handle.write(payload, null, "utf8");
    await handle.sync();
  } finally {
    await handle.close();
  }
  await fs.promises.rename(tmpFile, accountsFile);
}

async function findAccountByEmail(email, accountsFile = DEFAULT_ACCOUNTS_FILE) {
  const needle = normalizeEmail(email);
  if (!needle) return null;
  const records = readAccountsSync(accountsFile);
  return records.find((a) => a && normalizeEmail(a.email) === needle) || null;
}

async function findAccountById(id, accountsFile = DEFAULT_ACCOUNTS_FILE) {
  if (!id || typeof id !== "string") return null;
  const records = readAccountsSync(accountsFile);
  return records.find((a) => a && a.id === id) || null;
}

async function updateAccountById(id, updaterFn, accountsFile = DEFAULT_ACCOUNTS_FILE) {
  return withAccountsLock(async () => {
    const records = readAccountsSync(accountsFile);
    const idx = records.findIndex((a) => a && a.id === id);
    if (idx === -1) return null;
    const updated = await updaterFn({ ...records[idx] });
    if (!updated) return null;
    records[idx] = updated;
    await writeAccountsAtomic(records, accountsFile);
    return updated;
  });
}

async function hashCustomerPassword(password) {
  return bcrypt.hash(String(password), BCRYPT_COST);
}

function createAccountRecord({ name, email, passwordHash }) {
  return {
    id: crypto.randomUUID(),
    name: String(name || "").trim(),
    email: normalizeEmail(email),
    passwordHash,
    failedLogins: 0,
    lockedUntil: null,
    passwordChangedAt: null,
    sessionsValidAfter: null,
    resetCodeHash: null,
    resetCodeExpiresAt: null,
    disabled: false,
    createdAt: new Date().toISOString(),
  };
}

function generateResetCode(length = 8) {
  let out = "";
  for (let i = 0; i < length; i += 1) {
    out += RESET_CODE_ALPHABET[crypto.randomInt(0, RESET_CODE_ALPHABET.length)];
  }
  return out;
}

function hashResetCode(code) {
  const normalized = typeof code === "string" ? code.trim().toUpperCase() : "";
  return crypto.createHash("sha256").update(normalized).digest("hex");
}

function verifyResetCodeHash(code, storedHash) {
  if (!storedHash || typeof storedHash !== "string") return false;
  const candidate = hashResetCode(code);
  const a = Buffer.from(candidate, "hex");
  const b = Buffer.from(storedHash, "hex");
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}

module.exports = {
  DEFAULT_ACCOUNTS_FILE,
  BCRYPT_COST,
  normalizeEmail,
  readAccountsSync,
  writeAccountsAtomic,
  withAccountsLock,
  findAccountByEmail,
  findAccountById,
  updateAccountById,
  hashCustomerPassword,
  createAccountRecord,
  generateResetCode,
  hashResetCode,
  verifyResetCodeHash,
};
