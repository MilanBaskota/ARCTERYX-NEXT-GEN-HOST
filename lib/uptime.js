const fs = require("fs");
const path = require("path");
const { withFileLock } = require("./stateStore");

const DEFAULT_UPTIME_FILE = path.join(__dirname, "..", "data", "private", "uptime.jsonl");
const RETENTION_DAYS = 90;
const MIN_DAYS_FOR_PERCENT = 7;

function toKathmanduYmd(ms) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kathmandu",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(ms));
}

async function recordUptimeCheck(uptimeFile = DEFAULT_UPTIME_FILE, { ok = true, nowMs = Date.now() } = {}) {
  await withFileLock(uptimeFile, async () => {
    await fs.promises.mkdir(path.dirname(uptimeFile), { recursive: true });
    const entry = JSON.stringify({ ts: nowMs, ok: Boolean(ok) });
    await fs.promises.appendFile(uptimeFile, `${entry}\n`, "utf8");
  });
}

async function compactUptimeFile(uptimeFile = DEFAULT_UPTIME_FILE, nowMs = Date.now()) {
  const cutoff = nowMs - RETENTION_DAYS * 24 * 60 * 60 * 1000;
  await withFileLock(uptimeFile, async () => {
    if (!fs.existsSync(uptimeFile)) return;
    const raw = fs.readFileSync(uptimeFile, "utf8");
    const kept = [];
    for (const line of raw.split(/\r?\n/)) {
      const t = line.trim();
      if (!t) continue;
      try {
        const obj = JSON.parse(t);
        if (obj && Number.isFinite(obj.ts) && obj.ts >= cutoff) {
          kept.push(JSON.stringify({ ts: obj.ts, ok: Boolean(obj.ok) }));
        }
      } catch {
        // Skip malformed lines
      }
    }
    const tmp = `${uptimeFile}.tmp.${process.pid}`;
    await fs.promises.writeFile(tmp, kept.join("\n") + (kept.length ? "\n" : ""), "utf8");
    await fs.promises.rename(tmp, uptimeFile);
  });
}

function aggregateUptime(uptimeFile = DEFAULT_UPTIME_FILE, nowMs = Date.now()) {
  if (!fs.existsSync(uptimeFile)) {
    return { collecting: true, daysRecorded: 0, overallPct: null, days: [] };
  }
  const cutoff = nowMs - RETENTION_DAYS * 24 * 60 * 60 * 1000;
  const byDay = new Map();
  const raw = fs.readFileSync(uptimeFile, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const t = line.trim();
    if (!t) continue;
    try {
      const obj = JSON.parse(t);
      if (!obj || !Number.isFinite(obj.ts) || obj.ts < cutoff) continue;
      const date = toKathmanduYmd(obj.ts);
      const bucket = byDay.get(date) || { date, total: 0, ok: 0 };
      bucket.total += 1;
      if (obj.ok === true) bucket.ok += 1;
      byDay.set(date, bucket);
    } catch {
      // Skip malformed line
    }
  }

  const days = Array.from(byDay.values())
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((d) => ({
      date: d.date,
      pct: d.total > 0 ? Number(((d.ok / d.total) * 100).toFixed(2)) : 0,
    }));

  const daysRecorded = days.length;
  if (daysRecorded < MIN_DAYS_FOR_PERCENT) {
    return { collecting: true, daysRecorded, overallPct: null, days };
  }

  let totalChecks = 0;
  let okChecks = 0;
  for (const b of byDay.values()) {
    totalChecks += b.total;
    okChecks += b.ok;
  }
  const overallPct = totalChecks > 0 ? Number(((okChecks / totalChecks) * 100).toFixed(2)) : null;

  return { collecting: false, daysRecorded, overallPct, days };
}

function startUptimeSelfCheck(uptimeFile = DEFAULT_UPTIME_FILE) {
  recordUptimeCheck(uptimeFile, { ok: true }).catch(() => {});
  let ticks = 0;
  const timer = setInterval(() => {
    ticks += 1;
    recordUptimeCheck(uptimeFile, { ok: true }).catch(() => {});
    if (ticks % 1440 === 0) {
      compactUptimeFile(uptimeFile).catch(() => {});
    }
  }, 60 * 1000);
  if (typeof timer.unref === "function") timer.unref();
  return timer;
}

module.exports = {
  DEFAULT_UPTIME_FILE,
  MIN_DAYS_FOR_PERCENT,
  recordUptimeCheck,
  compactUptimeFile,
  aggregateUptime,
  startUptimeSelfCheck,
};
