const path = require("path");
const readline = require("readline");
const { verifyBackupManifest, restoreBackup } = require("../lib/backup");

const ROOT_DIR = path.join(__dirname, "..");
const folderArg = process.argv[2];

if (!folderArg) {
  console.error("Usage: npm run restore -- <backup-folder>");
  process.exit(1);
}

const backupDir = path.resolve(folderArg);
const verify = verifyBackupManifest(backupDir);
if (!verify.ok) {
  console.error(`Backup verification failed: ${verify.message}`);
  process.exit(1);
}

console.log(`Verified ${verify.manifest.files.length} file(s) in ${backupDir}.`);
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
rl.question("Type RESTORE to overwrite data/ and data/private/ with this backup: ", (answer) => {
  rl.close();
  if (answer.trim() !== "RESTORE") {
    console.log("Restore cancelled.");
    process.exit(1);
  }
  const res = restoreBackup(backupDir, {
    dataDir: path.join(ROOT_DIR, "data"),
    privateDir: path.join(ROOT_DIR, "data", "private"),
  });
  if (!res.ok) {
    console.error(`Restore failed: ${res.message}`);
    process.exit(1);
  }
  console.log(`Restored ${res.restoredCount} file(s) atomically.`);
});
