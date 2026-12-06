const KATHMANDU_TZ = "Asia/Kathmandu";

const ymdFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: KATHMANDU_TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function todayKathmandu(nowMs = Date.now()) {
  return ymdFormatter.format(new Date(nowMs));
}

function currentMonthKathmandu(nowMs = Date.now()) {
  return todayKathmandu(nowMs).slice(0, 7);
}

function isValidYmd(str) {
  if (typeof str !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(str)) return false;
  const [y, m, d] = str.split("-").map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function addDaysYmd(ymd, days) {
  if (!isValidYmd(ymd)) throw new Error(`Invalid YYYY-MM-DD date: ${ymd}`);
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const yy = String(dt.getUTCFullYear()).padStart(4, "0");
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

function daysInMonth(year, month1to12) {
  return new Date(Date.UTC(year, month1to12, 0)).getUTCDate();
}

function addMonthsClamped(ymd, months = 1) {
  if (!isValidYmd(ymd)) throw new Error(`Invalid YYYY-MM-DD date: ${ymd}`);
  const [y, m, d] = ymd.split("-").map(Number);
  const totalMonths = y * 12 + (m - 1) + months;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = (totalMonths % 12) + 1;
  const maxDay = daysInMonth(targetYear, targetMonth);
  const clampedDay = Math.min(d, maxDay);
  return `${String(targetYear).padStart(4, "0")}-${String(targetMonth).padStart(2, "0")}-${String(clampedDay).padStart(2, "0")}`;
}

module.exports = {
  KATHMANDU_TZ,
  todayKathmandu,
  currentMonthKathmandu,
  isValidYmd,
  addDaysYmd,
  addMonthsClamped,
};
