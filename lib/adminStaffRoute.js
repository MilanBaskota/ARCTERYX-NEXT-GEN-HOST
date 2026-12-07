const path = require("path");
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
const {
  ALL_PERMISSIONS,
  VALID_PERMISSION_SET,
  normalizePermissionList,
  normalizeStaffRoles,
  computeEffectivePermissions,
  requirePermission,
} = require("./permissions");
const {
  withRolesLock,
  readRolesSync,
  writeRolesAtomic,
} = require("./roles");
const { DEFAULT_AUDIT_FILE, logAudit } = require("./audit");
const { applyAdminRouteSecurity } = require("./adminMiddleware");

const TEMP_PASS_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#$%^&*";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ROLE_ID_RE = /^[a-z0-9][a-z0-9_-]{1,30}$/;

function generateTempPassword(length = 20) {
  let out = "";
  for (let i = 0; i < length; i += 1) {
    out += TEMP_PASS_ALPHABET[crypto.randomInt(0, TEMP_PASS_ALPHABET.length)];
  }
  return out;
}

function sanitizeStaff(rec, rolesList = null) {
  const roles = normalizeStaffRoles(rec);
  const grants = normalizePermissionList(rec?.grants);
  const denies = normalizePermissionList(rec?.denies);
  const effectivePermissions = computeEffectivePermissions({ ...rec, roles, grants, denies }, rolesList);
  const locked = Boolean(rec?.lockedUntil && Date.now() < rec.lockedUntil);
  return {
    id: rec.id,
    email: rec.email,
    role: roles[0] || rec.role,
    roles,
    grants,
    denies,
    effectivePermissions,
    disabled: rec.disabled === true,
    locked,
    mustChangePassword: rec.mustChangePassword === true,
    createdAt: rec.createdAt || null,
    lastLoginAt: rec.lastLoginAt || null,
  };
}

function isOwnerRecord(rec) {
  if (!rec) return false;
  return normalizeStaffRoles(rec).includes("owner");
}

function countActiveOwners(records) {
  return records.filter((s) => s && isOwnerRecord(s) && s.disabled !== true).length;
}

function hasAccessReduction(beforePerms, afterPerms) {
  const afterSet = new Set(afterPerms);
  return beforePerms.some((p) => !afterSet.has(p));
}

function validatePermissionArray(arr) {
  if (!Array.isArray(arr)) return { ok: false, message: "Permissions must be an array." };
  for (const item of arr) {
    if (typeof item !== "string" || !VALID_PERMISSION_SET.has(item.trim())) {
      return { ok: false, message: `Unknown permission: ${String(item)}` };
    }
  }
  return { ok: true, data: normalizePermissionList(arr) };
}

function createAdminStaffRouter({
  isProd = false,
  staffFile = DEFAULT_STAFF_FILE,
  rolesFile,
  auditFile = DEFAULT_AUDIT_FILE,
} = {}) {
  const resolvedRolesFile = rolesFile || path.join(path.dirname(staffFile), "roles.json");
  const router = express.Router();
  router.use(...applyAdminRouteSecurity({ isProd }));

  // --- Roles routes (mounted before /:id) ---
  router.get("/roles", requirePermission("staff.read"), (req, res) => {
    const rolesList = readRolesSync(resolvedRolesFile);
    const staffRecords = readStaffSync(staffFile);
    const counts = new Map();
    for (const s of staffRecords) {
      for (const r of normalizeStaffRoles(s)) {
        counts.set(r, (counts.get(r) || 0) + 1);
      }
    }
    return res.json({
      items: rolesList.map((r) => ({ ...r, inUseCount: counts.get(r.id) || 0 })),
      allPermissions: ALL_PERMISSIONS,
    });
  });

  router.post("/roles", requirePermission("roles.manage"), async (req, res) => {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const rawId = typeof body.id === "string" && body.id.trim()
      ? body.id.trim().toLowerCase()
      : name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
    const description = typeof body.description === "string" ? body.description.trim().slice(0, 200) : "";

    if (!name || name.length > 40) {
      return res.status(400).json({ error: { code: "VALIDATION", message: "Role name must be 1-40 characters." } });
    }
    if (!ROLE_ID_RE.test(rawId) || rawId === "owner") {
      return res.status(400).json({ error: { code: "VALIDATION", message: "Role ID must be 2-31 lowercase alphanumeric/hyphen characters." } });
    }

    const permCheck = validatePermissionArray(body.permissions || []);
    if (!permCheck.ok) {
      return res.status(400).json({ error: { code: "VALIDATION", message: permCheck.message } });
    }

    const outcome = await withRolesLock(async () => {
      const rolesList = readRolesSync(resolvedRolesFile);
      if (rolesList.some((r) => r.id === rawId)) {
        return { ok: false, statusCode: 409, code: "DUPLICATE_ROLE", message: "A role with that ID already exists." };
      }
      const created = {
        id: rawId,
        name,
        description,
        permissions: permCheck.data,
        builtin: false,
      };
      rolesList.push(created);
      await writeRolesAtomic(rolesList, resolvedRolesFile);
      return { ok: true, role: created };
    });

    if (!outcome.ok) {
      return res.status(outcome.statusCode).json({ error: { code: outcome.code, message: outcome.message } });
    }

    await logAudit(
      req.admin?.id || "anonymous",
      "role.create",
      { result: "success", ip: req.ip, userAgent: req.get("user-agent"), roleId: outcome.role.id, before: null, after: outcome.role },
      auditFile
    );

    return res.status(201).json({ ok: true, role: outcome.role });
  });

  router.patch("/roles/:roleId", requirePermission("roles.manage"), async (req, res) => {
    const roleId = String(req.params.roleId || "").trim().toLowerCase();
    if (roleId === "owner") {
      return res.status(400).json({ error: { code: "ROLE_LOCKED", message: "The built-in owner role cannot be edited." } });
    }

    const body = req.body && typeof req.body === "object" ? req.body : {};
    const nextName = typeof body.name === "string" ? body.name.trim() : undefined;
    const nextDesc = typeof body.description === "string" ? body.description.trim().slice(0, 200) : undefined;
    let nextPerms;
    if (body.permissions !== undefined) {
      const permCheck = validatePermissionArray(body.permissions);
      if (!permCheck.ok) {
        return res.status(400).json({ error: { code: "VALIDATION", message: permCheck.message } });
      }
      nextPerms = permCheck.data;
    }
    if (nextName !== undefined && (!nextName || nextName.length > 40)) {
      return res.status(400).json({ error: { code: "VALIDATION", message: "Role name must be 1-40 characters." } });
    }

    const outcome = await withRolesLock(async () => {
      const rolesList = readRolesSync(resolvedRolesFile);
      const idx = rolesList.findIndex((r) => r.id === roleId);
      if (idx === -1) {
        return { ok: false, statusCode: 404, code: "NOT_FOUND", message: "Role not found." };
      }
      const before = { ...rolesList[idx] };
      const updated = {
        ...before,
        ...(nextName !== undefined ? { name: nextName } : {}),
        ...(nextDesc !== undefined ? { description: nextDesc } : {}),
        ...(nextPerms !== undefined ? { permissions: nextPerms } : {}),
      };
      rolesList[idx] = updated;
      await writeRolesAtomic(rolesList, resolvedRolesFile);
      return { ok: true, before, after: updated };
    });

    if (!outcome.ok) {
      return res.status(outcome.statusCode).json({ error: { code: outcome.code, message: outcome.message } });
    }

    // If role permissions were reduced, log out everywhere for all staff holding that role
    if (hasAccessReduction(outcome.before.permissions, outcome.after.permissions)) {
      const nowMs = Date.now();
      await withStaffLock(async () => {
        const staffRecords = readStaffSync(staffFile);
        let changed = false;
        const nextRecords = staffRecords.map((s) => {
          if (normalizeStaffRoles(s).includes(roleId)) {
            changed = true;
            return { ...s, sessionsValidAfter: nowMs };
          }
          return s;
        });
        if (changed) {
          await writeStaffAtomic(nextRecords, staffFile);
        }
      });
    }

    await logAudit(
      req.admin?.id || "anonymous",
      "role.update",
      { result: "success", ip: req.ip, userAgent: req.get("user-agent"), roleId, before: outcome.before, after: outcome.after },
      auditFile
    );

    return res.json({ ok: true, role: outcome.after });
  });

  router.delete("/roles/:roleId", requirePermission("roles.manage"), async (req, res) => {
    const roleId = String(req.params.roleId || "").trim().toLowerCase();

    const outcome = await withRolesLock(async () => {
      const rolesList = readRolesSync(resolvedRolesFile);
      const target = rolesList.find((r) => r.id === roleId);
      if (!target) {
        return { ok: false, statusCode: 404, code: "NOT_FOUND", message: "Role not found." };
      }
      if (target.builtin) {
        return { ok: false, statusCode: 400, code: "BUILTIN_ROLE", message: "Built-in roles cannot be deleted." };
      }
      const staffRecords = readStaffSync(staffFile);
      if (staffRecords.some((s) => normalizeStaffRoles(s).includes(roleId))) {
        return { ok: false, statusCode: 400, code: "ROLE_IN_USE", message: "Cannot delete a role currently assigned to staff." };
      }
      const next = rolesList.filter((r) => r.id !== roleId);
      await writeRolesAtomic(next, resolvedRolesFile);
      return { ok: true, before: target };
    });

    if (!outcome.ok) {
      return res.status(outcome.statusCode).json({ error: { code: outcome.code, message: outcome.message } });
    }

    await logAudit(
      req.admin?.id || "anonymous",
      "role.delete",
      { result: "success", ip: req.ip, userAgent: req.get("user-agent"), roleId, before: outcome.before, after: null },
      auditFile
    );

    return res.json({ ok: true });
  });

  // --- Staff routes ---
  router.get("/", requirePermission("staff.read"), (req, res) => {
    const rolesList = readRolesSync(resolvedRolesFile);
    const records = readStaffSync(staffFile);
    return res.json({
      items: records.map((r) => sanitizeStaff(r, rolesList)),
      roles: rolesList,
      allPermissions: ALL_PERMISSIONS,
    });
  });

  router.post("/", requirePermission("staff.write"), async (req, res) => {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const email = normalizeEmail(body.email);

    let rolesInput = [];
    if (Array.isArray(body.roles)) {
      rolesInput = body.roles.map((r) => String(r || "").trim().toLowerCase()).filter(Boolean);
    } else if (typeof body.role === "string" && body.role.trim()) {
      rolesInput = [body.role.trim().toLowerCase()];
    }
    rolesInput = Array.from(new Set(rolesInput));

    if (!email || email.length > 120 || !EMAIL_RE.test(email)) {
      return res.status(400).json({ error: { code: "VALIDATION", message: "Please provide a valid email address." } });
    }
    if (rolesInput.length === 0) {
      return res.status(400).json({ error: { code: "VALIDATION", message: "Select at least one role." } });
    }
    if (rolesInput.includes("owner")) {
      return res.status(400).json({
        error: { code: "VALIDATION", message: "Owner accounts are created via CLI only." },
      });
    }

    const rolesList = readRolesSync(resolvedRolesFile);
    const validRoleIds = new Set(rolesList.map((r) => r.id));
    for (const r of rolesInput) {
      if (!validRoleIds.has(r)) {
        return res.status(400).json({ error: { code: "VALIDATION", message: `Unknown role: ${r}` } });
      }
    }

    const grantsCheck = validatePermissionArray(body.grants || []);
    if (!grantsCheck.ok) return res.status(400).json({ error: { code: "VALIDATION", message: grantsCheck.message } });
    const deniesCheck = validatePermissionArray(body.denies || []);
    if (!deniesCheck.ok) return res.status(400).json({ error: { code: "VALIDATION", message: deniesCheck.message } });

    const temporaryPassword = generateTempPassword(20);
    const passwordHash = await hashPassword(temporaryPassword);

    const outcome = await withStaffLock(async () => {
      const records = readStaffSync(staffFile);
      if (records.some((s) => s && normalizeEmail(s.email) === email)) {
        return { ok: false, statusCode: 409, code: "DUPLICATE_EMAIL", message: "A staff member with that email already exists." };
      }
      const rec = createStaffRecord({
        email,
        passwordHash,
        roles: rolesInput,
        grants: grantsCheck.data,
        denies: deniesCheck.data,
      });
      rec.mustChangePassword = true;
      records.push(rec);
      await writeStaffAtomic(records, staffFile);
      return { ok: true, rec };
    });

    if (!outcome.ok) {
      return res.status(outcome.statusCode).json({ error: { code: outcome.code, message: outcome.message } });
    }

    const sanitized = sanitizeStaff(outcome.rec, rolesList);
    await logAudit(
      req.admin?.id || "anonymous",
      "staff.create",
      {
        result: "success",
        ip: req.ip,
        userAgent: req.get("user-agent"),
        targetId: outcome.rec.id,
        before: null,
        after: { roles: sanitized.roles, grants: sanitized.grants, denies: sanitized.denies, disabled: sanitized.disabled },
      },
      auditFile
    );

    return res.status(201).json({
      ok: true,
      staff: sanitized,
      temporaryPassword,
    });
  });

  router.patch("/:id", requirePermission("staff.write"), async (req, res) => {
    const id = String(req.params.id || "").trim();
    const body = req.body && typeof req.body === "object" ? req.body : {};

    if (id === req.admin?.id) {
      return res.status(400).json({
        error: { code: "SELF_ACTION_FORBIDDEN", message: "You cannot change your own roles, permissions, or disable yourself." },
      });
    }

    let nextRoles;
    if (Array.isArray(body.roles)) {
      nextRoles = Array.from(new Set(body.roles.map((r) => String(r || "").trim().toLowerCase()).filter(Boolean)));
    } else if (typeof body.role === "string" && body.role.trim()) {
      nextRoles = [body.role.trim().toLowerCase()];
    }

    const nextDisabled = typeof body.disabled === "boolean" ? body.disabled : undefined;
    let nextGrants;
    if (body.grants !== undefined) {
      const check = validatePermissionArray(body.grants);
      if (!check.ok) return res.status(400).json({ error: { code: "VALIDATION", message: check.message } });
      nextGrants = check.data;
    }
    let nextDenies;
    if (body.denies !== undefined) {
      const check = validatePermissionArray(body.denies);
      if (!check.ok) return res.status(400).json({ error: { code: "VALIDATION", message: check.message } });
      nextDenies = check.data;
    }

    const rolesList = readRolesSync(resolvedRolesFile);
    const validRoleIds = new Set(rolesList.map((r) => r.id));

    if (nextRoles !== undefined) {
      if (nextRoles.length === 0) {
        return res.status(400).json({ error: { code: "VALIDATION", message: "Staff member must have at least one role." } });
      }
      for (const r of nextRoles) {
        if (!validRoleIds.has(r)) {
          return res.status(400).json({ error: { code: "VALIDATION", message: `Unknown role: ${r}` } });
        }
      }
    }

    if (nextRoles === undefined && nextDisabled === undefined && nextGrants === undefined && nextDenies === undefined) {
      return res.status(400).json({ error: { code: "VALIDATION", message: "Provide roles, grants, denies, or disabled." } });
    }

    const nowMs = Date.now();
    const outcome = await withStaffLock(async () => {
      const records = readStaffSync(staffFile);
      const idx = records.findIndex((s) => s && s.id === id);
      if (idx === -1) {
        return { ok: false, statusCode: 404, code: "NOT_FOUND", message: "Staff member not found." };
      }
      const cur = records[idx];
      const curRoles = normalizeStaffRoles(cur);
      const activeOwners = countActiveOwners(records);
      const wasActiveOwner = curRoles.includes("owner") && cur.disabled !== true;

      if (nextRoles !== undefined && nextRoles.includes("owner") && !curRoles.includes("owner")) {
        return { ok: false, statusCode: 400, code: "VALIDATION", message: "Owner accounts are created via CLI only." };
      }
      if (
        wasActiveOwner &&
        activeOwners <= 1 &&
        ((nextRoles !== undefined && !nextRoles.includes("owner")) || nextDisabled === true)
      ) {
        return { ok: false, statusCode: 400, code: "LAST_OWNER", message: "Cannot demote or disable the last active owner." };
      }

      const beforePerms = computeEffectivePermissions(cur, rolesList);
      const beforeSnap = {
        roles: curRoles,
        grants: normalizePermissionList(cur.grants),
        denies: normalizePermissionList(cur.denies),
        disabled: cur.disabled === true,
      };

      const updated = { ...cur };
      const changedFields = [];
      if (nextRoles !== undefined) {
        updated.roles = nextRoles;
        updated.role = nextRoles[0];
        if (JSON.stringify(nextRoles) !== JSON.stringify(curRoles)) changedFields.push("roles");
      }
      if (nextGrants !== undefined) {
        updated.grants = nextGrants;
        if (JSON.stringify(nextGrants) !== JSON.stringify(beforeSnap.grants)) changedFields.push("grants");
      }
      if (nextDenies !== undefined) {
        updated.denies = nextDenies;
        if (JSON.stringify(nextDenies) !== JSON.stringify(beforeSnap.denies)) changedFields.push("denies");
      }
      if (nextDisabled !== undefined && nextDisabled !== (cur.disabled === true)) {
        updated.disabled = nextDisabled;
        changedFields.push("disabled");
      }

      const afterPerms = computeEffectivePermissions(updated, rolesList);
      const accessReduced = updated.disabled === true || hasAccessReduction(beforePerms, afterPerms);
      if (accessReduced) {
        updated.sessionsValidAfter = nowMs;
      }

      const afterSnap = {
        roles: normalizeStaffRoles(updated),
        grants: normalizePermissionList(updated.grants),
        denies: normalizePermissionList(updated.denies),
        disabled: updated.disabled === true,
      };

      records[idx] = updated;
      await writeStaffAtomic(records, staffFile);
      return { ok: true, rec: updated, changedFields, beforeSnap, afterSnap, accessReduced };
    });

    if (!outcome.ok) {
      return res.status(outcome.statusCode).json({ error: { code: outcome.code, message: outcome.message } });
    }

    await logAudit(
      req.admin?.id || "anonymous",
      "staff.update",
      {
        result: "success",
        ip: req.ip,
        userAgent: req.get("user-agent"),
        targetId: id,
        changedFields: outcome.changedFields,
        accessReduced: outcome.accessReduced,
        before: outcome.beforeSnap,
        after: outcome.afterSnap,
      },
      auditFile
    );

    return res.json({ ok: true, staff: sanitizeStaff(outcome.rec, rolesList) });
  });

  router.post("/:id/reset-password", requirePermission("staff.write"), async (req, res) => {
    const id = String(req.params.id || "").trim();
    if (id === req.admin?.id) {
      return res.status(400).json({
        error: { code: "SELF_ACTION_FORBIDDEN", message: "Use Account settings to change your own password." },
      });
    }

    const temporaryPassword = generateTempPassword(20);
    const passwordHash = await hashPassword(temporaryPassword);
    const nowMs = Date.now();

    const updated = await updateStaffById(
      id,
      (rec) => ({
        ...rec,
        passwordHash,
        mustChangePassword: true,
        failedLogins: 0,
        lockedUntil: null,
        sessionsValidAfter: nowMs,
      }),
      staffFile
    );

    if (!updated) {
      return res.status(404).json({ error: { code: "NOT_FOUND", message: "Staff member not found." } });
    }

    await logAudit(
      req.admin?.id || "anonymous",
      "staff.reset_password",
      { result: "success", ip: req.ip, userAgent: req.get("user-agent"), targetId: id },
      auditFile
    );

    return res.json({ ok: true, temporaryPassword });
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
