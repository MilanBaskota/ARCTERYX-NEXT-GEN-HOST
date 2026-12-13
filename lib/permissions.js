/**
 * Role-to-permission matrix and effective-permission engine (deny by default).
 */

const ROLES = ["owner", "admin", "billing", "support", "viewer"];

const PERMISSIONS = {
  "requests.read": ["owner", "admin", "billing", "support", "viewer"],
  "requests.write": ["owner", "admin", "support"],
  "requests.mark_paid": ["owner", "billing"],
  "templates.read": ["owner", "admin", "support"],
  "templates.write": ["owner", "admin"],
  "messages.read": ["owner", "admin", "support", "viewer"],
  "messages.write": ["owner", "admin", "support"],
  "dashboard.read": ["owner", "admin", "billing", "support", "viewer"],
  "payments.read": ["owner", "billing"],
  "payments.write": ["owner", "billing"],
  "payments.void": ["owner"],
  "payments.export": ["owner", "billing"],
  "customers.read": ["owner", "admin", "billing", "support", "viewer"],
  "customers.write": ["owner", "admin"],
  "servers.read": ["owner", "admin", "billing", "support", "viewer"],
  "servers.write": ["owner", "admin"],
  "servers.create": ["owner", "admin"],
  "renewals.read": ["owner", "admin", "billing"],
  "capacity.read": ["owner", "admin", "viewer"],
  "capacity.write": ["owner"],
  "catalog.read": ["owner", "admin", "viewer"],
  "catalog.write": ["owner", "admin"],
  "content.read": ["owner", "admin"],
  "content.write": ["owner", "admin"],
  "faq.write": ["owner", "admin", "support"],
  "popups.read": ["owner", "admin"],
  "popups.write": ["owner", "admin"],
  "status.write": ["owner", "admin"],
  "settings.write": ["owner"],
  "backups.export": ["owner"],
  "staff.read": ["owner"],
  "staff.write": ["owner"],
  "roles.manage": ["owner"],
  "audit.read": ["owner"],
};

const ALL_PERMISSIONS = Object.keys(PERMISSIONS);
const VALID_PERMISSION_SET = new Set(ALL_PERMISSIONS);

function hasPermission(role, permissionName) {
  const allowedRoles = PERMISSIONS[permissionName];
  if (!Array.isArray(allowedRoles)) return false;
  return allowedRoles.includes(role);
}

function getPermissionsForRole(role) {
  const list = [];
  for (const [perm, roles] of Object.entries(PERMISSIONS)) {
    if (Array.isArray(roles) && roles.includes(role)) {
      list.push(perm);
    }
  }
  return list;
}

function normalizePermissionList(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const item of list) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (VALID_PERMISSION_SET.has(trimmed) && !seen.has(trimmed)) {
      seen.add(trimmed);
      out.push(trimmed);
    }
  }
  return out;
}

function normalizeStaffRoles(staff) {
  if (!staff || typeof staff !== "object") return [];
  const raw = Array.isArray(staff.roles) && staff.roles.length > 0
    ? staff.roles
    : typeof staff.role === "string" && staff.role.trim()
      ? [staff.role.trim()]
      : [];
  const seen = new Set();
  const out = [];
  for (const r of raw) {
    if (typeof r !== "string") continue;
    const id = r.trim().toLowerCase();
    if (id && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

function computeEffectivePermissions(staff, rolesList = null) {
  const roles = normalizeStaffRoles(staff);
  if (roles.includes("owner")) {
    return [...ALL_PERMISSIONS];
  }

  const roleMap = new Map();
  if (Array.isArray(rolesList)) {
    for (const r of rolesList) {
      if (r && typeof r.id === "string") {
        roleMap.set(r.id, Array.isArray(r.permissions) ? r.permissions : []);
      }
    }
  }

  const effective = new Set();
  for (const roleId of roles) {
    const perms = roleMap.has(roleId) ? roleMap.get(roleId) : getPermissionsForRole(roleId);
    for (const p of perms) {
      if (VALID_PERMISSION_SET.has(p)) effective.add(p);
    }
  }

  for (const g of normalizePermissionList(staff?.grants)) {
    effective.add(g);
  }
  for (const d of normalizePermissionList(staff?.denies)) {
    effective.delete(d);
  }

  return ALL_PERMISSIONS.filter((p) => effective.has(p));
}

function requirePermission(permissionName) {
  return (req, res, next) => {
    const admin = req.admin;
    let allowed = false;
    if (admin && Array.isArray(admin.permissions)) {
      allowed = admin.permissions.includes(permissionName);
    } else if (admin && admin.role) {
      allowed = hasPermission(admin.role, permissionName);
    }
    if (!allowed) {
      return res.status(403).json({
        error: { code: "FORBIDDEN", message: "Insufficient permissions." },
      });
    }
    return next();
  };
}

module.exports = {
  ROLES,
  PERMISSIONS,
  ALL_PERMISSIONS,
  VALID_PERMISSION_SET,
  hasPermission,
  getPermissionsForRole,
  normalizePermissionList,
  normalizeStaffRoles,
  computeEffectivePermissions,
  requirePermission,
};
