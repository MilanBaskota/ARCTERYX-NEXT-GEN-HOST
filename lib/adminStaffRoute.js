const crypto = require("crypto");
const express = require("express");
const {
  DEFAULT_STAFF_FILE,
  normalizeEmail,
  readStaffSync,
  writeStaffAtomic,
  withStaffLock,
  hashPassword,
  createStaffRecord,
  updateStaffById,
} = require("./staff");
const { requirePermission } = require("./permissions");
const { DEFAULT_AUDIT_FILE, logAudit } = require("./audit");
const { applyAdminRouteSecurity } = require("./adminMiddleware");

const TEMP_PASS_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#$%^&*";
const ASSIGNABLE_ROLES = new Set(["admin", "billing", "support", "viewer"]);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function generateTempPassword(length = 20) {
  let out = "";
  for (let i = 0; i < length; i += 1) {
    out += TEMP_PASS_ALPHABET[crypto.randomInt(0, TEMP_PASS_ALPHABET.length)];
  }
  return out;
}

function sanitizeStaff(rec) {
  return {
    id: rec.id,
    email: rec.email,
    role: rec.role,
    disabled: rec.disabled === true,
    totpEnabled: rec.totpEnabled === true,
    mustChangePassword: rec.mustChangePassword === true,
    createdAt: rec.createdAt || null,
    lastLoginAt: rec.lastLoginAt || null,
  };
}

function countActiveOwners(records) {
  return records.filter((s) => s && s.role === "owner" && s.disabled !== true).length;
}

function createAdminStaffRouter({
  isProd = false,
  staffFile = DEFAULT_STAFF_FILE,
  auditFile = DEFAULT_AUDIT_FILE,
} = {}) {
  const router = express.Router();
  router.use(...applyAdminRouteSecurity({ isProd }));

  router.get("/", requirePermission("staff.read"), (req, res) => {
    const records = readStaffSync(staffFile);
    return res.json({ items: records.map(sanitizeStaff) });
  });

  router.post("/", requirePermission("staff.write"), async (req, res) => {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const email = normalizeEmail(body.email);
    const role = typeof body.role === "string" ? body.role.trim() : "";

    if (!email || email.length > 120 || !EMAIL_RE.test(email)) {
      return res.status(400).json({ error: { code: "VALIDATION", message: "Please provide a valid email address." } });
    }
    if (!ASSIGNABLE_ROLES.has(role)) {
      return res.status(400).json({
        error: { code: "VALIDATION", message: "Role must be admin, billing, support, or viewer. Owners are created via CLI only." },
      });
    }

    const temporaryPassword = generateTempPassword(20);
    const passwordHash = await hashPassword(temporaryPassword);

    const outcome = await withStaffLock(async () => {
      const records = readStaffSync(staffFile);
      if (records.some((s) => s && normalizeEmail(s.email) === email)) {
        return { ok: false, statusCode: 409, code: "DUPLICATE_EMAIL", message: "A staff member with that email already exists." };
      }
      const rec = createStaffRecord({ email, passwordHash, role });
      rec.mustChangePassword = true;
      records.push(rec);
      await writeStaffAtomic(records, staffFile);
      return { ok: true, rec };
    });

    if (!outcome.ok) {
      return res.status(outcome.statusCode).json({ error: { code: outcome.code, message: outcome.message } });
    }

    await logAudit(
      req.admin?.id || "anonymous",
      "staff.create",
      { result: "success", ip: req.ip, userAgent: req.get("user-agent"), targetId: outcome.rec.id, role },
      auditFile
    );

    return res.status(201).json({
      ok: true,
      staff: sanitizeStaff(outcome.rec),
      temporaryPassword,
    });
  });

  router.patch("/:id", requirePermission("staff.write"), async (req, res) => {
    const id = String(req.params.id || "").trim();
    const body = req.body && typeof req.body === "object" ? req.body : {};

    if (id === req.admin?.id) {
      return res.status(400).json({
        error: { code: "SELF_ACTION_FORBIDDEN", message: "You cannot change your own role or disable yourself." },
      });
    }

    const nextRole = typeof body.role === "string" ? body.role.trim() : undefined;
    const nextDisabled = typeof body.disabled === "boolean" ? body.disabled : undefined;

    if (nextRole !== undefined && !ASSIGNABLE_ROLES.has(nextRole)) {
      return res.status(400).json({
        error: { code: "VALIDATION", message: "Role must be admin, billing, support, or viewer." },
      });
    }
    if (nextRole === undefined && nextDisabled === undefined) {
      return res.status(400).json({ error: { code: "VALIDATION", message: "Provide role or disabled." } });
    }

    const nowMs = Date.now();
    const outcome = await withStaffLock(async () => {
      const records = readStaffSync(staffFile);
      const idx = records.findIndex((s) => s && s.id === id);
      if (idx === -1) {
        return { ok: false, statusCode: 404, code: "NOT_FOUND", message: "Staff member not found." };
      }
      const cur = records[idx];
      const activeOwners = countActiveOwners(records);
      const isActiveOwner = cur.role === "owner" && cur.disabled !== true;

      if (isActiveOwner && activeOwners <= 1 && ((nextRole && nextRole !== "owner") || nextDisabled === true)) {
        return { ok: false, statusCode: 400, code: "LAST_OWNER", message: "Cannot demote or disable the last active owner." };
      }

      const updated = { ...cur };
      const changedFields = [];
      if (nextRole !== undefined && nextRole !== cur.role) {
        updated.role = nextRole;
        changedFields.push("role");
      }
      if (nextDisabled !== undefined && nextDisabled !== (cur.disabled === true)) {
        updated.disabled = nextDisabled;
        changedFields.push("disabled");
        if (nextDisabled === true) {
          updated.sessionsValidAfter = nowMs;
        }
      }
      records[idx] = updated;
      await writeStaffAtomic(records, staffFile);
      return { ok: true, rec: updated, changedFields };
    });

    if (!outcome.ok) {
      return res.status(outcome.statusCode).json({ error: { code: outcome.code, message: outcome.message } });
    }

    await logAudit(
      req.admin?.id || "anonymous",
      "staff.update",
      { result: "success", ip: req.ip, userAgent: req.get("user-agent"), targetId: id, changedFields: outcome.changedFields },
      auditFile
    );

    return res.json({ ok: true, staff: sanitizeStaff(outcome.rec) });
  });

  router.post("/:id/reset-2fa", requirePermission("staff.write"), async (req, res) => {
    const id = String(req.params.id || "").trim();
    const nowMs = Date.now();
    const updated = await updateStaffById(
      id,
      (rec) => ({
        ...rec,
        totpEnabled: false,
        totpSecret: null,
        pendingTotpSecret: null,
        recoveryCodeHashes: [],
        sessionsValidAfter: nowMs,
      }),
      staffFile
    );
    if (!updated) {
      return res.status(404).json({ error: { code: "NOT_FOUND", message: "Staff member not found." } });
    }
    await logAudit(
      req.admin?.id || "anonymous",
      "staff.reset_2fa",
      { result: "success", ip: req.ip, userAgent: req.get("user-agent"), targetId: id },
      auditFile
    );
    return res.json({ ok: true, staff: sanitizeStaff(updated) });
  });

  router.post("/:id/logout-all", requirePermission("staff.write"), async (req, res) => {
    const id = String(req.params.id || "").trim();
    const nowMs = Date.now();
    const updated = await updateStaffById(
      id,
      (rec) => ({ ...rec, sessionsValidAfter: nowMs }),
      staffFile
    );
    if (!updated) {
      return res.status(404).json({ error: { code: "NOT_FOUND", message: "Staff member not found." } });
    }
    await logAudit(
      req.admin?.id || "anonymous",
      "staff.logout_all",
      { result: "success", ip: req.ip, userAgent: req.get("user-agent"), targetId: id },
      auditFile
    );
    return res.json({ ok: true });
  });

  return router;
}

module.exports = {
  createAdminStaffRouter,
  sanitizeStaff,
};
