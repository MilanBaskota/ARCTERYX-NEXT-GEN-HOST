const path = require("path");
const { runBackup } = require("../lib/backup");

const ROOT_DIR = path.join(__dirname, "..");
const includeStaff = process.argv.includes("--include-staff");

const res = runBackup({
  dataDir: path.join(ROOT_DIR, "data"),
  privateDir: path.join(ROOT_DIR, "data", "private"),
  backupsDir: path.join(ROOT_DIR, "backups"),
  includeStaff,
});

console.log(`Backup created: ${res.targetDir}`);
console.log(`Files backed up: ${res.manifest.files.length} (staff included: ${res.manifest.includeStaff})`);
console.log("");
console.log("Copy off-server with scp or rsync:");
console.log(`  scp -r user@your-vps:${res.targetDir} ./local-backups/`);
console.log(`  rsync -avz user@your-vps:${res.targetDir}/ ./local-backups/${res.folderName}/`);
