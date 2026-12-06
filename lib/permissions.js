/**
 * Role-to-permission matrix for admin endpoints (deny by default).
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
  "status.write": ["owner", "admin"],
  "settings.write": ["owner"],
  "backups.export": ["owner"],
  "staff.read": ["owner"],
  "staff.write": ["owner"],
  "audit.read": ["owner"],
};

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

function requirePermission(permissionName) {
  return (req, res, next) => {
    const role = req.admin && req.admin.role;
    if (!role || !hasPermission(role, permissionName)) {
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
  hasPermission,
  getPermissionsForRole,
  requirePermission,
};
