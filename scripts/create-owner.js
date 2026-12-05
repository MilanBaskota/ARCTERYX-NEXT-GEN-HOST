const readline = require("readline");
const {
  DEFAULT_STAFF_FILE,
  normalizeEmail,
  readStaff,
  writeStaff,
  hashPassword,
  createStaffRecord,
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

function askHidden(question) {
  return new Promise((resolve) => {
    if (!process.stdin.isTTY) {
      askLine(question).then(resolve);
      return;
    }
    process.stdout.write(question);
    const stdin = process.stdin;
    const wasRaw = Boolean(stdin.isRaw);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");

    let value = "";
    const onData = (ch) => {
      if (ch === "\r" || ch === "\n" || ch === "\u0004") {
        stdin.setRawMode(wasRaw);
        stdin.pause();
        stdin.removeListener("data", onData);
        process.stdout.write("\n");
        resolve(value);
      } else if (ch === "\u0003") {
        stdin.setRawMode(wasRaw);
        process.stdout.write("\n");
        process.exit(1);
      } else if (ch === "\u007f" || ch === "\b") {
        if (value.length > 0) value = value.slice(0, -1);
      } else {
        value += ch;
      }
    };
    stdin.on("data", onData);
  });
}

async function main() {
  const force = process.argv.includes("--force");
  const records = await readStaff(DEFAULT_STAFF_FILE);
  const existingOwnerIdx = records.findIndex((r) => r && r.role === "owner");

  if (existingOwnerIdx !== -1 && !force) {
    console.error("An owner account already exists. Pass --force to replace it.");
    process.exit(1);
  }

  const rawEmail = await askLine("Owner email: ");
  const email = normalizeEmail(rawEmail);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    console.error("Please enter a valid email address.");
    process.exit(1);
  }

  const pass1 = await askHidden("Owner password (min 12 chars): ");
  const pass2 = await askHidden("Confirm password: ");
  if (pass1 !== pass2) {
    console.error("Passwords do not match.");
    process.exit(1);
  }
  if (pass1.length < 12) {
    console.error("Password must be at least 12 characters.");
    process.exit(1);
  }
  if (pass1.trim().toLowerCase() === email) {
    console.error("Password must be different from the email address.");
    process.exit(1);
  }

  const passwordHash = await hashPassword(pass1);
  const nextRecord = createStaffRecord({ email, passwordHash, role: "owner" });

  if (existingOwnerIdx !== -1 && force) {
    records[existingOwnerIdx] = nextRecord;
  } else {
    records.push(nextRecord);
  }

  await writeStaff(records, DEFAULT_STAFF_FILE);
  console.log(`Owner account saved for ${email}.`);
}

main().catch((err) => {
  console.error("Failed to create owner:", err.message);
  process.exit(1);
});
