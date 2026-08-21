const TZ = "Asia/Jakarta";

const partNumber = (parts, type) =>
  Number(parts.find((p) => p.type === type)?.value);

export function jakartaParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  return {
    year: partNumber(parts, "year"),
    month: partNumber(parts, "month"),
    day: partNumber(parts, "day"),
    hour: partNumber(parts, "hour"),
    minute: partNumber(parts, "minute"),
    second: partNumber(parts, "second"),
  };
}

export function formatJakarta(date = new Date()) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: TZ,
    dateStyle: "medium",
    timeStyle: "short",
    hourCycle: "h23",
  }).format(date);
}

function jakartaCivilToUtc(year, month, day, hour, minute, addDays) {
  return new Date(Date.UTC(year, month - 1, day + addDays, hour - 7, minute, 0)).toISOString();
}

export function isSameJakartaDay(a, b = new Date()) {
  const pa = jakartaParts(new Date(a));
  const pb = jakartaParts(b);
  return pa.year === pb.year && pa.month === pb.month && pa.day === pb.day;
}

export function nextDailyReportAt(from = new Date()) {
  const p = jakartaParts(from);
  const past = p.hour > 21 || (p.hour === 21 && (p.minute > 0 || p.second > 0));
  return jakartaCivilToUtc(p.year, p.month, p.day, 21, 0, past ? 1 : 0);
}

export function nextHourlyAt(from = new Date()) {
  const p = jakartaParts(from);
  const past = p.minute > 0 || p.second > 0;
  const addHours = past ? 1 : 0;
  const hour = p.hour + addHours;
  return jakartaCivilToUtc(p.year, p.month, p.day, hour % 24, 0, hour >= 24 ? 1 : 0);
}

export { TZ };
