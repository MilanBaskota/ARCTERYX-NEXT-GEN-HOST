const { DEFAULT_STAFF_FILE, readStaffSync } = require("../lib/staff");

function main() {
  const records = readStaffSync(DEFAULT_STAFF_FILE);
  if (!records.length) {
    console.log("No staff accounts found.");
    return;
  }

  const now = Date.now();
  const rows = records.map((s) => ({
    email: s.email,
    role: s.role,
    disabled: s.disabled === true,
    totpEnabled: s.totpEnabled === true,
    failedLogins: Number(s.failedLogins || 0),
    locked: Boolean(s.lockedUntil && now < s.lockedUntil),
  }));

  console.table(rows);
}

main();
