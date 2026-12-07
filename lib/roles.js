const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { ALL_PERMISSIONS, getPermissionsForRole, normalizePermissionList } = require("./permissions");

const DEFAULT_ROLES_FILE = path.join(__dirname, "..", "data", "private", "roles.json");

const BUILTIN_ROLE_DESCRIPTIONS = {
  owner: "Full system access (locked).",
  admin: "Operations, catalog, content, popups, and servers.",
  billing: "Payments, renewals, and payment verification.",
  support: "Requests, messages, and customer support.",
  viewer: "Read-only access to operations.",
};

function getDefaultBuiltinRoles() {
  return [
    {
      id: "owner",
      name: "Owner",
      description: BUILTIN_ROLE_DESCRIPTIONS.owner,
      permissions: [...ALL_PERMISSIONS],
      builtin: true,
    },
    {
      id: "admin",
      name: "Admin",
      description: BUILTIN_ROLE_DESCRIPTIONS.admin,
      permissions: getPermissionsForRole("admin"),
      builtin: true,
    },
    {
      id: "billing",
      name: "Billing",
      description: BUILTIN_ROLE_DESCRIPTIONS.billing,
      permissions: getPermissionsForRole("billing"),
      builtin: true,
    },
    {
      id: "support",
      name: "Support",
      description: BUILTIN_ROLE_DESCRIPTIONS.support,
      permissions: getPermissionsForRole("support"),
      builtin: true,
    },
    {
      id: "viewer",
      name: "Viewer",
      description: BUILTIN_ROLE_DESCRIPTIONS.viewer,
      permissions: getPermissionsForRole("viewer"),
      builtin: true,
    },
  ];
}

let rolesWriteQueue = Promise.resolve();

function withRolesLock(fn) {
  const next = rolesWriteQueue.then(fn, fn);
  rolesWriteQueue = next.catch(() => {});
  return next;
}

function readRolesSync(rolesFile = DEFAULT_ROLES_FILE) {
  const builtins = getDefaultBuiltinRoles();
  const builtinMap = new Map(builtins.map((r) => [r.id, r]));

  if (!fs.existsSync(rolesFile)) {
    return builtins;
  }

  let parsed = [];
  try {
    const raw = fs.readFileSync(rolesFile, "utf8").trim();
    if (raw) {
      const json = JSON.parse(raw);
      if (Array.isArray(json)) parsed = json;
    }
  } catch {
    return builtins;
  }

  const byId = new Map();
  for (const item of parsed) {
    if (!item || typeof item !== "object" || typeof item.id !== "string") continue;
    const id = item.id.trim().toLowerCase();
    if (!id) continue;
    const isBuiltin = builtinMap.has(id);
    if (id === "owner") {
      byId.set("owner", builtinMap.get("owner"));
      continue;
    }
    byId.set(id, {
      id,
      name: typeof item.name === "string" && item.name.trim() ? item.name.trim() : (builtinMap.get(id)?.name || id),
      description: typeof item.description === "string" ? item.description.trim() : "",
      permissions: normalizePermissionList(item.permissions),
      builtin: isBuiltin,
    });
  }

  // Ensure all built-in roles always exist
  for (const b of builtins) {
    if (!byId.has(b.id)) {
      byId.set(b.id, b);
    }
  }

  return Array.from(byId.values());
}

async function writeRolesAtomic(roles, rolesFile = DEFAULT_ROLES_FILE) {
  const dir = path.dirname(rolesFile);
  await fs.promises.mkdir(dir, { recursive: true });
  const tmpFile = `${rolesFile}.tmp.${process.pid}.${crypto.randomBytes(4).toString("hex")}`;
  const payload = `${JSON.stringify(roles, null, 2)}\n`;
  const handle = await fs.promises.open(tmpFile, "w");
  try {
    await handle.write(payload, null, "utf8");
    await handle.sync();
  } finally {
    await handle.close();
  }
  await fs.promises.rename(tmpFile, rolesFile);
}

module.exports = {
  DEFAULT_ROLES_FILE,
  getDefaultBuiltinRoles,
  withRolesLock,
  readRolesSync,
  writeRolesAtomic,
};
