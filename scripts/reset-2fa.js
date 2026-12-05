const readline = require("readline");
const {
  DEFAULT_STAFF_FILE,
  normalizeEmail,
  findStaffByEmail,
  updateStaffById,
} = require("../lib/staff");

function askLine(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      resolve(String(answer || "").trim());
    });
  });
}

async function main() {
  const rawEmail = await askLine("Staff email to reset 2FA: ");
  const email = normalizeEmail(rawEmail);
  if (!email) {
    console.error("Email is required.");
    process.exit(1);
  }

  const confirm = await askLine("Type RESET to confirm disabling 2FA: ");
  if (confirm !== "RESET") {
    console.error("Aborted. Confirmation word RESET did not match.");
    process.exit(1);
  }

  const staff = await findStaffByEmail(email, DEFAULT_STAFF_FILE);
  if (!staff) {
    console.error("No staff account found for that email.");
    process.exit(1);
  }

  await updateStaffById(
    staff.id,
    (rec) => ({
      ...rec,
      totpSecret: null,
      pendingTotpSecret: null,
      totpEnabled: false,
      lastTotpStep: null,
      recoveryCodeHashes: [],
      sessionsValidAfter: Date.now(),
    }),
    DEFAULT_STAFF_FILE
  );

  console.log(`2FA disabled for ${email}. They will be prompted to enrol on next login.`);
}

main().catch((err) => {
  console.error("Failed to reset 2FA:", err.message);
  process.exit(1);
});
