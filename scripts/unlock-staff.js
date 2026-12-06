const {
  DEFAULT_STAFF_FILE,
  normalizeEmail,
  findStaffByEmail,
  updateStaffById,
} = require("../lib/staff");
const { DEFAULT_AUDIT_FILE, logAudit } = require("../lib/audit");

async function main() {
  const rawEmail = process.argv[2];
  const email = normalizeEmail(rawEmail);
  if (!email) {
    console.error("Usage: npm run admin:unlock -- <email>");
    process.exit(1);
  }

  const staff = await findStaffByEmail(email, DEFAULT_STAFF_FILE);
  if (!staff) {
    console.error("No staff account found for that email.");
    process.exit(1);
  }

  const updated = await updateStaffById(
    staff.id,
    (rec) => ({
      ...rec,
      failedLogins: 0,
      lockedUntil: null,
    }),
    DEFAULT_STAFF_FILE
  );

  await logAudit("cli", "staff.unlock", { result: "success", targetId: updated.id }, DEFAULT_AUDIT_FILE);
  console.log(`Unlocked account: ${updated.email} (failedLogins=0, lockedUntil=null).`);
}

main().catch((err) => {
  console.error("Failed to unlock staff account:", err.message);
  process.exit(1);
});
