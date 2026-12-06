import { adminFetch } from "./adminFetch.js";
import { initAdminShell } from "./shell.js";
import { showToast } from "./toast.js";

const tbody = document.getElementById("staffTableBody");
const createError = document.getElementById("staffCreateError");
const actionError = document.getElementById("staffActionError");
const tempPassBox = document.getElementById("tempPassBox");
const tempPassText = document.getElementById("tempPassText");

let currentUserEmail = "";

async function loadStaff() {
  const data = await adminFetch("/api/admin/staff", { method: "GET" });
  tbody.textContent = "";
  (data.items || []).forEach((s) => {
    const tr = document.createElement("tr");

    const emailTd = document.createElement("td");
    emailTd.textContent = s.email;
    tr.appendChild(emailTd);

    const roleTd = document.createElement("td");
    if (s.email === currentUserEmail || s.role === "owner") {
      roleTd.textContent = s.role;
    } else {
      const sel = document.createElement("select");
      sel.className = "filter-select";
      ["admin", "billing", "support", "viewer"].forEach((r) => {
        const opt = document.createElement("option");
        opt.value = r;
        opt.textContent = r;
        sel.appendChild(opt);
      });
      sel.value = s.role;
      sel.addEventListener("change", () => updateMember(s.id, { role: sel.value }));
      roleTd.appendChild(sel);
    }
    tr.appendChild(roleTd);

    const statusTd = document.createElement("td");
    statusTd.textContent = s.disabled ? "⊘ Disabled" : "✓ Active";
    tr.appendChild(statusTd);

    const twoFaTd = document.createElement("td");
    twoFaTd.textContent = s.totpEnabled ? "✓ Enabled" : "Pending setup";
    tr.appendChild(twoFaTd);

    const actTd = document.createElement("td");
    const row = document.createElement("div");
    row.className = "action-row";

    if (s.email !== currentUserEmail) {
      const toggleBtn = document.createElement("button");
      toggleBtn.type = "button";
      toggleBtn.className = s.disabled ? "btn btn-primary btn-sm" : "btn btn-danger btn-sm";
      toggleBtn.textContent = s.disabled ? "Re-enable" : "Disable";
      toggleBtn.addEventListener("click", () => updateMember(s.id, { disabled: !s.disabled }));
      row.appendChild(toggleBtn);
    }

    const reset2faBtn = document.createElement("button");
    reset2faBtn.type = "button";
    reset2faBtn.className = "btn btn-secondary btn-sm";
    reset2faBtn.textContent = "Reset 2FA";
    reset2faBtn.addEventListener("click", () => postAction(s.id, "reset-2fa", "2FA reset."));
    row.appendChild(reset2faBtn);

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

async function updateMember(id, body) {
  actionError.hidden = true;
  try {
    await adminFetch(`/api/admin/staff/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    });
    showToast("Staff updated.");
    await loadStaff();
  } catch (err) {
    actionError.textContent = err.message || "Action failed.";
    actionError.hidden = false;
    await loadStaff();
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
    await loadStaff();
  } catch (err) {
    actionError.textContent = err.message || "Action failed.";
    actionError.hidden = false;
  }
}

async function init() {
  const user = await initAdminShell("Staff");
  currentUserEmail = user?.email || "";
  document.getElementById("createStaffForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    createError.hidden = true;
    tempPassBox.hidden = true;
    try {
      const res = await adminFetch("/api/admin/staff", {
        method: "POST",
        body: JSON.stringify({
          email: document.getElementById("staffEmailInput").value.trim(),
          role: document.getElementById("staffRoleSelect").value,
        }),
      });
      tempPassText.textContent = `Created ${res.staff.email} (${res.staff.role}). Temporary password (shown once): ${res.temporaryPassword}`;
      tempPassBox.hidden = false;
      e.target.reset();
      await loadStaff();
    } catch (err) {
      createError.textContent = err.message || "Could not create staff member.";
      createError.hidden = false;
    }
  });
  await loadStaff();
}

init().catch((err) => showToast(err.message || "Failed to load staff.", "error"));
