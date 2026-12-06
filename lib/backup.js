const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

function sha256Buffer(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function writeAtomicBuffer(buf, targetFile) {
  fs.mkdirSync(path.dirname(targetFile), { recursive: true });
  const tmpFile = path.join(
    path.dirname(targetFile),
    `.${path.basename(targetFile)}.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`
  );
  const fd = fs.openSync(tmpFile, "w", 0o600);
  try {
    fs.writeSync(fd, buf);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmpFile, targetFile);
}

function formatBackupFolderName(nowMs = Date.now()) {
  const d = new Date(nowMs);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}-${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}`;
}

function collectSourceFiles({ dataDir, privateDir, includeStaff = false }) {
  const collected = [];

  if (fs.existsSync(dataDir)) {
    for (const name of fs.readdirSync(dataDir)) {
      if (!name.endsWith(".json")) continue;
      const full = path.join(dataDir, name);
      if (fs.statSync(full).isFile()) {
        collected.push({ relativePath: path.posix.join("data", name), fullPath: full });
      }
    }
  }

  if (fs.existsSync(privateDir)) {
    for (const name of fs.readdirSync(privateDir)) {
      if (name === "staff.json" && !includeStaff) continue;
      const full = path.join(privateDir, name);
      if (fs.statSync(full).isFile()) {
        collected.push({ relativePath: path.posix.join("data/private", name), fullPath: full });
      }
    }
  }

  return collected;
}

function runBackup({
  dataDir,
  privateDir,
  backupsDir,
  includeStaff = false,
  nowMs = Date.now(),
}) {
  const folderName = formatBackupFolderName(nowMs);
  const targetDir = path.join(backupsDir, folderName);
  fs.mkdirSync(targetDir, { recursive: true });

  const sources = collectSourceFiles({ dataDir, privateDir, includeStaff });
  const files = [];

  for (const src of sources) {
    const buf = fs.readFileSync(src.fullPath);
    const dest = path.join(targetDir, src.relativePath);
    writeAtomicBuffer(buf, dest);
    files.push({
      relativePath: src.relativePath,
      size: buf.length,
      sha256: sha256Buffer(buf),
    });
  }

  const manifest = {
    createdAt: new Date(nowMs).toISOString(),
    includeStaff: Boolean(includeStaff),
    files,
  };
  writeAtomicBuffer(Buffer.from(JSON.stringify(manifest, null, 2) + "\n", "utf8"), path.join(targetDir, "manifest.json"));

  return { folderName, targetDir, manifest };
}

function verifyBackupManifest(backupDir) {
  const manifestPath = path.join(backupDir, "manifest.json");
  if (!fs.existsSync(manifestPath)) {
    return { ok: false, message: "manifest.json not found in backup folder." };
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  if (!manifest || !Array.isArray(manifest.files)) {
    return { ok: false, message: "Invalid manifest.json format." };
  }

  for (const entry of manifest.files) {
    if (!entry || typeof entry.relativePath !== "string" || entry.relativePath.includes("..")) {
      return { ok: false, message: "Invalid relativePath in manifest." };
    }
    const filePath = path.join(backupDir, entry.relativePath);
    if (!fs.existsSync(filePath)) {
      return { ok: false, message: `Missing backup file: ${entry.relativePath}` };
    }
    const buf = fs.readFileSync(filePath);
    if (buf.length !== entry.size) {
      return { ok: false, message: `Size mismatch for ${entry.relativePath}` };
    }
    if (sha256Buffer(buf) !== entry.sha256) {
      return { ok: false, message: `SHA-256 mismatch for ${entry.relativePath}` };
    }
  }

  return { ok: true, manifest };
}

function restoreBackup(backupDir, { dataDir, privateDir }) {
  const check = verifyBackupManifest(backupDir);
  if (!check.ok) {
    return check;
  }

  for (const entry of check.manifest.files) {
    const srcPath = path.join(backupDir, entry.relativePath);
    const buf = fs.readFileSync(srcPath);
    let destPath;
    if (entry.relativePath.startsWith("data/private/")) {
      destPath = path.join(privateDir, entry.relativePath.slice("data/private/".length));
    } else if (entry.relativePath.startsWith("data/")) {
      destPath = path.join(dataDir, entry.relativePath.slice("data/".length));
    } else {
      continue;
    }
    writeAtomicBuffer(buf, destPath);
  }

  return { ok: true, restoredCount: check.manifest.files.length };
}

function buildExportPayload({ dataDir, privateDir, nowMs = Date.now() }) {
  const sources = collectSourceFiles({ dataDir, privateDir, includeStaff: false });
  const publicData = {};
  const privateData = {};

  for (const src of sources) {
    const raw = fs.readFileSync(src.fullPath, "utf8");
    if (src.relativePath.startsWith("data/private/")) {
      privateData[src.relativePath.slice("data/private/".length)] = raw;
    } else if (src.relativePath.startsWith("data/")) {
      publicData[src.relativePath.slice("data/".length)] = raw;
    }
  }

  return {
    exportedAt: new Date(nowMs).toISOString(),
    staffExcluded: true,
    publicData,
    privateData,
  };
}

module.exports = {
  runBackup,
  verifyBackupManifest,
  restoreBackup,
  buildExportPayload,
};
