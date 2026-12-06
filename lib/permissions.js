/**
 * Role-to-permission table for admin endpoints.
 * TODO (6E): expand roles (admin, billing, support, viewer) in Part 6E.
 */

const PERMISSIONS = {
  "requests.read": ["owner"],
  "requests.write": ["owner"],
  "templates.read": ["owner"],
  "templates.write": ["owner"],
  "messages.read": ["owner"],
  "messages.write": ["owner"],
  "dashboard.read": ["owner"],
  "payments.read": ["owner"],
  "payments.write": ["owner"],
  "payments.void": ["owner"],
  "payments.export": ["owner"],
  "requests.mark_paid": ["owner"],
  "customers.read": ["owner"],
  "customers.write": ["owner"],
  "servers.read": ["owner"],
  "servers.write": ["owner"],
  "servers.create": ["owner"],
  "renewals.read": ["owner"],
  "capacity.read": ["owner"],
  "capacity.write": ["owner"],
  "content.read": ["owner"],
  "content.write": ["owner"],
  "status.write": ["owner"],
  "settings.write": ["owner"],
  "backups.export": ["owner"],
};

function hasPermission(role, permissionName) {
  const allowedRoles = PERMISSIONS[permissionName];
  if (!Array.isArray(allowedRoles)) return false;
  return allowedRoles.includes(role);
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
  PERMISSIONS,
  hasPermission,
  requirePermission,
};
