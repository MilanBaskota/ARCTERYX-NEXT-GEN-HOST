import { adminFetch } from "./adminFetch.js";
import { escapeHtml } from "./escape.js";
import { initAdminShell } from "./shell.js";
import { showToast } from "./toast.js";

const PERMISSION_SECTIONS = [
  { label: "Requests", perms: [{ id: "requests.read", label: "Read" }, { id: "requests.write", label: "Write" }, { id: "requests.mark_paid", label: "Mark paid" }, { id: "templates.read", label: "Templates read" }, { id: "templates.write", label: "Templates write" }] },
  { label: "Messages", perms: [{ id: "messages.read", label: "Read" }, { id: "messages.write", label: "Write" }] },
  { label: "Plans", perms: [{ id: "catalog.read", label: "Read" }, { id: "catalog.write", label: "Write" }, { id: "capacity.read", label: "Capacity read" }, { id: "capacity.write", label: "Capacity write" }] },
  { label: "Payments", perms: [{ id: "payments.read", label: "Read" }, { id: "payments.write", label: "Write" }, { id: "payments.void", label: "Void" }, { id: "payments.export", label: "Export" }] },
  { label: "Customers", perms: [{ id: "customers.read", label: "Read" }, { id: "customers.write", label: "Write" }] },
  { label: "Servers", perms: [{ id: "servers.read", label: "Read" }, { id: "servers.write", label: "Write" }, { id: "servers.create", label: "Create" }, { id: "renewals.read", label: "Renewals read" }] },
  { label: "Content", perms: [{ id: "content.read", label: "Read" }, { id: "content.write", label: "Write" }, { id: "status.write", label: "Status write" }] },
  { label: "Popups", perms: [{ id: "popups.read", label: "Read" }, { id: "popups.write", label: "Write" }] },
  { label: "FAQ", perms: [{ id: "faq.write", label: "Write" }] },
  { label: "Settings", perms: [{ id: "settings.write", label: "Write" }] },
  { label: "Backups", perms: [{ id: "backups.export", label: "Export" }] },
  { label: "Staff", perms: [{ id: "staff.read", label: "Read" }, { id: "staff.write", label: "Write" }, { id: "roles.manage", label: "Manage roles" }] },
  { label: "Audit", perms: [{ id: "audit.read", label: "Read" }] },
  { label: "Dashboard", perms: [{ id: "dashboard.read", label: "Read" }] },
];

const tbody = document.getElementById("staffTableBody");
const createError = document.getElementById("staffCreateError");
const actionError = document.getElementById("staffActionError");
const tempPassBox = document.getElementById("tempPassBox");
const tempPassText = document.getElementById("tempPassText");
const createStaffRolesRow = document.getElementById("createStaffRolesRow");

const tabStaffBtn = document.getElementById("tabStaffBtn");
const tabRolesBtn = document.getElementById("tabRolesBtn");
const staffTabPanel = document.getElementById("staffTabPanel");
const rolesTabPanel = document.getElementById("rolesTabPanel");
const rolesTableBody = document.getElementById("rolesTableBody");
const rolesError = document.getElementById("rolesError");
const createRoleBtn = document.getElementById("createRoleBtn");

// Edit Access modal elements
const editAccessBackdrop = document.getElementById("editAccessBackdrop");
const editAccessTitle = document.getElementById("editAccessTitle");
const editAccessError = document.getElementById("editAccessError");
const editAccessRolesRow = document.getElementById("editAccessRolesRow");
const editAccessMatrix = document.getElementById("editAccessMatrix");
const effectiveCount = document.getElementById("effectiveCount");
const effectivePreviewChips = document.getElementById("effectivePreviewChips");
const editAccessSaveBtn = document.getElementById("editAccessSaveBtn");

// Role modal elements
const roleModalBackdrop = document.getElementById("roleModalBackdrop");
const roleModalTitle = document.getElementById("roleModalTitle");
const roleModalError = document.getElementById("roleModalError");
const roleNameInput = document.getElementById("roleNameInput");
const roleDescInput = document.getElementById("roleDescInput");
const roleModalMatrix = document.getElementById("roleModalMatrix");
const roleModalSaveBtn = document.getElementById("roleModalSaveBtn");

let currentUserEmail = "";
let canManageRoles = false;
let rolesCache = [];
let staffCache = [];

// Modal state
let editingStaff = null;
let draftRoles = new Set();
let draftGrants = new Set();
let draftDenies = new Set();

let roleModalMode = "create"; // "create" | "edit"
let editingRoleId = null;
let roleModalPerms = new Set();

function formatLastLogin(iso) {
  if (!iso) return "Never";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Never";
  return d.toLocaleString("en-GB", { dateStyle: "short", timeStyle: "short" });
}

function renderCreateRoleSelector() {
  if (!createStaffRolesRow) return;
  const assignable = rolesCache.filter((r) => r.id !== "owner");
  createStaffRolesRow.innerHTML = assignable
    .map(
      (r) => `
      <label class="role-chip role-chip--selectable">
        <input type="checkbox" name="createRole" value="${escapeHtml(r.id)}" ${r.id === "support" ? "checked" : ""}>
        <span>${escapeHtml(r.name)}</span>
      </label>
    `
    )
    .join("");
}

function renderStaffTable() {
  tbody.textContent = "";
  staffCache.forEach((s) => {
    const tr = document.createElement("tr");

    const emailTd = document.createElement("td");
    emailTd.textContent = s.email;
    tr.appendChild(emailTd);

    const roleTd = document.createElement("td");
    const chipRow = document.createElement("div");
    chipRow.className = "role-chip-row";
    (s.roles || [s.role]).forEach((rId) => {
      const roleObj = rolesCache.find((r) => r.id === rId);
      const chip = document.createElement("span");
      chip.className = rId === "owner" ? "role-chip role-chip--owner" : "role-chip";
      chip.textContent = roleObj ? roleObj.name : rId;
      chipRow.appendChild(chip);
    });
    roleTd.appendChild(chipRow);
    tr.appendChild(roleTd);

    const statusTd = document.createElement("td");
    statusTd.textContent = s.disabled ? "Disabled" : s.locked ? "Locked" : "Active";
    tr.appendChild(statusTd);

    const loginTd = document.createElement("td");
    loginTd.textContent = formatLastLogin(s.lastLoginAt);
    tr.appendChild(loginTd);

    const actTd = document.createElement("td");
    const row = document.createElement("div");
    row.className = "action-row";

    if (s.email !== currentUserEmail) {
      const editBtn = document.createElement("button");
      editBtn.type = "button";
      editBtn.className = "btn btn-secondary btn-sm";
      editBtn.textContent = "Edit access";
      editBtn.addEventListener("click", () => openEditAccessModal(s));
      row.appendChild(editBtn);

      const resetBtn = document.createElement("button");
      resetBtn.type = "button";
      resetBtn.className = "btn btn-secondary btn-sm";
      resetBtn.textContent = "Reset password";
      resetBtn.addEventListener("click", () => resetStaffPassword(s.id, s.email));
      row.appendChild(resetBtn);

      const toggleBtn = document.createElement("button");
      toggleBtn.type = "button";
      toggleBtn.className = s.disabled ? "btn btn-primary btn-sm" : "btn btn-danger btn-sm";
      toggleBtn.textContent = s.disabled ? "Re-enable" : "Disable";
      toggleBtn.addEventListener("click", () => updateMember(s.id, { disabled: !s.disabled }));
      row.appendChild(toggleBtn);
    }

    const logoutAllBtn = document.createElement("button");
    logoutAllBtn.type = "button";
    logoutAllBtn.className = "btn btn-secondary btn-sm";
    logoutAllBtn.textContent = "Log out all";
    logoutAllBtn.addEventListener("click", () => postAction(s.id, "logout-all", "Sessions revoked."));
    row.appendChild(logoutAllBtn);

    actTd.appendChild(row);
    tr.appendChild(actTd);
    tbody.appendChild(tr);
  });
}

function renderRolesTable() {
  if (!rolesTableBody) return;
  rolesTableBody.textContent = "";
  rolesCache.forEach((r) => {
    const tr = document.createElement("tr");

    const nameTd = document.createElement("td");
    nameTd.innerHTML = `<strong>${escapeHtml(r.name)}</strong><div class="muted-text mono">${escapeHtml(r.id)}</div>`;
    tr.appendChild(nameTd);

    const typeTd = document.createElement("td");
    typeTd.textContent = r.builtin ? "Built-in" : "Custom";
    tr.appendChild(typeTd);

    const memTd = document.createElement("td");
    memTd.textContent = String(r.inUseCount ?? 0);
    tr.appendChild(memTd);

    const permTd = document.createElement("td");
    permTd.textContent = `${Array.isArray(r.permissions) ? r.permissions.length : 0} permissions`;
    tr.appendChild(permTd);

    const actTd = document.createElement("td");
    const row = document.createElement("div");
    row.className = "action-row";

    if (canManageRoles) {
      const cloneBtn = document.createElement("button");
      cloneBtn.type = "button";
      cloneBtn.className = "btn btn-secondary btn-sm";
      cloneBtn.textContent = "Clone";
      cloneBtn.addEventListener("click", () => openRoleModal("create", {
        name: `${r.name} Copy`,
        description: r.description,
        permissions: r.permissions,
      }));
      row.appendChild(cloneBtn);

      if (r.id !== "owner") {
        const editBtn = document.createElement("button");
        editBtn.type = "button";
        editBtn.className = "btn btn-secondary btn-sm";
        editBtn.textContent = "Edit";
        editBtn.addEventListener("click", () => openRoleModal("edit", r));
        row.appendChild(editBtn);
      }

      if (!r.builtin && (r.inUseCount || 0) === 0) {
        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "btn btn-danger btn-sm";
        delBtn.textContent = "Delete";
        delBtn.addEventListener("click", () => deleteCustomRole(r.id));
        row.appendChild(delBtn);
      }
    }

    actTd.appendChild(row);
    tr.appendChild(actTd);
    rolesTableBody.appendChild(tr);
  });
}

async function loadAll() {
  const [staffData, rolesData] = await Promise.all([
    adminFetch("/api/admin/staff", { method: "GET" }),
    adminFetch("/api/admin/staff/roles", { method: "GET" }),
  ]);
  staffCache = staffData.items || [];
  rolesCache = rolesData.items || [];
  renderCreateRoleSelector();
  renderStaffTable();
  renderRolesTable();
}

function computePreviewPermissions() {
  if (draftRoles.has("owner")) {
    return PERMISSION_SECTIONS.flatMap((s) => s.perms.map((p) => p.id));
  }
  const set = new Set();
  for (const rId of draftRoles) {
    const r = rolesCache.find((x) => x.id === rId);
    if (r && Array.isArray(r.permissions)) {
      r.permissions.forEach((p) => set.add(p));
    }
  }
  draftGrants.forEach((p) => set.add(p));
  draftDenies.forEach((p) => set.delete(p));
  return Array.from(set);
}

function renderEditAccessPreview() {
  const effective = computePreviewPermissions();
  effectiveCount.textContent = String(effective.length);
  effectivePreviewChips.innerHTML = effective.length
    ? effective.map((p) => `<span class="role-chip mono">${escapeHtml(p)}</span>`).join("")
    : '<span class="muted-text">No permissions</span>';
}

function renderEditAccessMatrix() {
  const isOwnerTarget = draftRoles.has("owner");
  editAccessMatrix.innerHTML = PERMISSION_SECTIONS.map((sec) => {
    const rows = sec.perms
      .map((p) => {
        const state = draftGrants.has(p.id) ? "grant" : draftDenies.has(p.id) ? "deny" : "default";
        return `
          <div class="perm-row">
            <span>${escapeHtml(p.label)} <span class="muted-text mono">(${escapeHtml(p.id)})</span></span>
            <div class="perm-state-group" data-perm="${escapeHtml(p.id)}">
              <button type="button" class="perm-state-btn is-default${state === "default" ? " is-active" : ""}" data-state="default" ${isOwnerTarget ? "disabled" : ""}>Default</button>
              <button type="button" class="perm-state-btn is-grant${state === "grant" ? " is-active" : ""}" data-state="grant" ${isOwnerTarget ? "disabled" : ""}>Grant</button>
              <button type="button" class="perm-state-btn is-deny${state === "deny" ? " is-active" : ""}" data-state="deny" ${isOwnerTarget ? "disabled" : ""}>Deny</button>
            </div>
          </div>
        `;
      })
      .join("");
    return `<div class="perm-section"><h3>${escapeHtml(sec.label)}</h3>${rows}</div>`;
  }).join("");

  editAccessMatrix.querySelectorAll(".perm-state-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const group = btn.closest(".perm-state-group");
      const perm = group.getAttribute("data-perm");
      const nextState = btn.getAttribute("data-state");
      draftGrants.delete(perm);
      draftDenies.delete(perm);
      if (nextState === "grant") draftGrants.add(perm);
      if (nextState === "deny") draftDenies.add(perm);
      renderEditAccessMatrix();
      renderEditAccessPreview();
    });
  });
}

function openEditAccessModal(staff) {
  editingStaff = staff;
  draftRoles = new Set(staff.roles || [staff.role]);
  draftGrants = new Set(staff.grants || []);
  draftDenies = new Set(staff.denies || []);
  editAccessError.hidden = true;
  editAccessTitle.textContent = `Edit access — ${staff.email}`;

  const isOwner = draftRoles.has("owner");
  const selectableRoles = rolesCache.filter((r) => r.id !== "owner" || isOwner);
  editAccessRolesRow.innerHTML = selectableRoles
    .map((r) => {
      const checked = draftRoles.has(r.id) ? "checked" : "";
      const disabled = r.id === "owner" ? "disabled" : "";
      return `
        <label class="role-chip role-chip--selectable">
          <input type="checkbox" value="${escapeHtml(r.id)}" ${checked} ${disabled}>
          <span>${escapeHtml(r.name)}</span>
        </label>
      `;
    })
    .join("");

  editAccessRolesRow.querySelectorAll("input[type='checkbox']").forEach((cb) => {
    cb.addEventListener("change", () => {
      if (cb.checked) draftRoles.add(cb.value);
      else draftRoles.delete(cb.value);
      renderEditAccessPreview();
    });
  });

  renderEditAccessMatrix();
  renderEditAccessPreview();
  editAccessBackdrop.hidden = false;
}

function closeEditAccessModal() {
  editAccessBackdrop.hidden = true;
  editingStaff = null;
}

function renderRoleModalMatrix() {
  roleModalMatrix.innerHTML = PERMISSION_SECTIONS.map((sec) => {
    const rows = sec.perms
      .map((p) => `
        <label class="perm-row">
          <span>${escapeHtml(p.label)} <span class="muted-text mono">(${escapeHtml(p.id)})</span></span>
          <input type="checkbox" value="${escapeHtml(p.id)}" ${roleModalPerms.has(p.id) ? "checked" : ""}>
        </label>
      `)
      .join("");
    return `<div class="perm-section"><h3>${escapeHtml(sec.label)}</h3>${rows}</div>`;
  }).join("");

  roleModalMatrix.querySelectorAll("input[type='checkbox']").forEach((cb) => {
    cb.addEventListener("change", () => {
      if (cb.checked) roleModalPerms.add(cb.value);
      else roleModalPerms.delete(cb.value);
    });
  });
}

function openRoleModal(mode, roleObj = {}) {
  roleModalMode = mode;
  editingRoleId = mode === "edit" ? roleObj.id : null;
  roleModalError.hidden = true;
  roleModalTitle.textContent = mode === "edit" ? `Edit role — ${roleObj.name}` : "Create custom role";
  roleNameInput.value = roleObj.name || "";
  roleDescInput.value = roleObj.description || "";
  roleModalPerms = new Set(Array.isArray(roleObj.permissions) ? roleObj.permissions : []);
  renderRoleModalMatrix();
  roleModalBackdrop.hidden = false;
}

function closeRoleModal() {
  roleModalBackdrop.hidden = true;
  editingRoleId = null;
}

async function updateMember(id, body) {
  actionError.hidden = true;
  try {
    await adminFetch(`/api/admin/staff/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    });
    showToast("Staff updated.");
    await loadAll();
  } catch (err) {
    actionError.textContent = err.message || "Action failed.";
    actionError.hidden = false;
    await loadAll();
  }
}

async function resetStaffPassword(id, email) {
  actionError.hidden = true;
  tempPassBox.hidden = true;
  try {
    const res = await adminFetch(`/api/admin/staff/${encodeURIComponent(id)}/reset-password`, {
      method: "POST",
      body: "{}",
    });
    tempPassText.textContent = `New temporary password for ${email} (copy now — shown once): ${res.temporaryPassword}`;
    tempPassBox.hidden = false;
    showToast("Temporary password generated and sessions revoked.");
    await loadAll();
  } catch (err) {
    actionError.textContent = err.message || "Failed to reset password.";
    actionError.hidden = false;
  }
}

async function postAction(id, action, toastMsg) {
  actionError.hidden = true;
  try {
    await adminFetch(`/api/admin/staff/${encodeURIComponent(id)}/${action}`, {
      method: "POST",
      body: "{}",
    });
    showToast(toastMsg);
    await loadAll();
  } catch (err) {
    actionError.textContent = err.message || "Action failed.";
    actionError.hidden = false;
  }
}

async function deleteCustomRole(roleId) {
  rolesError.hidden = true;
  try {
    await adminFetch(`/api/admin/staff/roles/${encodeURIComponent(roleId)}`, {
      method: "DELETE",
      body: "{}",
    });
    showToast("Role deleted.");
    await loadAll();
  } catch (err) {
    rolesError.textContent = err.message || "Failed to delete role.";
    rolesError.hidden = false;
  }
}

function switchTab(tab) {
  const isStaff = tab === "staff";
  tabStaffBtn.classList.toggle("is-active", isStaff);
  tabRolesBtn.classList.toggle("is-active", !isStaff);
  tabStaffBtn.setAttribute("aria-selected", String(isStaff));
  tabRolesBtn.setAttribute("aria-selected", String(!isStaff));
  staffTabPanel.hidden = !isStaff;
  rolesTabPanel.hidden = isStaff;
}

tabStaffBtn?.addEventListener("click", () => switchTab("staff"));
tabRolesBtn?.addEventListener("click", () => switchTab("roles"));

document.getElementById("createStaffForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  createError.hidden = true;
  tempPassBox.hidden = true;

  const email = document.getElementById("staffEmailInput").value.trim();
  const selectedRoles = Array.from(document.querySelectorAll("input[name='createRole']:checked")).map((cb) => cb.value);

  try {
    const res = await adminFetch("/api/admin/staff", {
      method: "POST",
      body: JSON.stringify({ email, roles: selectedRoles }),
    });
    tempPassText.textContent = `Temporary password for ${res.staff.email} (copy now — shown once): ${res.temporaryPassword}`;
    tempPassBox.hidden = false;
    e.target.reset();
    renderCreateRoleSelector();
    showToast("Staff account created.");
    await loadAll();
  } catch (err) {
    createError.textContent = err.message || "Failed to create staff member.";
    createError.hidden = false;
  }
});

document.getElementById("editAccessCloseBtn")?.addEventListener("click", closeEditAccessModal);
document.getElementById("editAccessCancelBtn")?.addEventListener("click", closeEditAccessModal);
editAccessSaveBtn?.addEventListener("click", async () => {
  if (!editingStaff) return;
  editAccessError.hidden = true;
  try {
    await adminFetch(`/api/admin/staff/${encodeURIComponent(editingStaff.id)}`, {
      method: "PATCH",
      body: JSON.stringify({
        roles: Array.from(draftRoles),
        grants: Array.from(draftGrants),
        denies: Array.from(draftDenies),
      }),
    });
    closeEditAccessModal();
    showToast("Access updated.");
    await loadAll();
  } catch (err) {
    editAccessError.textContent = err.message || "Failed to update access.";
    editAccessError.hidden = false;
  }
});

createRoleBtn?.addEventListener("click", () => openRoleModal("create"));
document.getElementById("roleModalCloseBtn")?.addEventListener("click", closeRoleModal);
document.getElementById("roleModalCancelBtn")?.addEventListener("click", closeRoleModal);
roleModalSaveBtn?.addEventListener("click", async () => {
  roleModalError.hidden = true;
  const payload = {
    name: roleNameInput.value.trim(),
    description: roleDescInput.value.trim(),
    permissions: Array.from(roleModalPerms),
  };
  try {
    if (roleModalMode === "edit" && editingRoleId) {
      await adminFetch(`/api/admin/staff/roles/${encodeURIComponent(editingRoleId)}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
      showToast("Role updated.");
    } else {
      await adminFetch("/api/admin/staff/roles", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      showToast("Role created.");
    }
    closeRoleModal();
    await loadAll();
  } catch (err) {
    roleModalError.textContent = err.message || "Failed to save role.";
    roleModalError.hidden = false;
  }
});

async function init() {
  const user = await initAdminShell("Staff & roles");
  if (user?.forbidden) return;
  currentUserEmail = user.email || "";
  canManageRoles = Array.isArray(user.permissions) && user.permissions.includes("roles.manage");
  if (createRoleBtn) createRoleBtn.hidden = !canManageRoles;
  await loadAll();
}

init().catch((err) => showToast(err.message || "Failed to load staff.", "error"));
