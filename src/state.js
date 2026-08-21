import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const STATE_PATH = path.resolve(process.env.STATE_PATH || "/home/crypto-analyzer-bot/data/state.json");
const ALERT_TTL_MS = 24 * 60 * 60 * 1000;

const empty = () => ({
  lastReportAt: null,
  lastHourlyAt: null,
  lastHourlySummary: null,
  lastReportSummary: null,
  alerts: {},
});

let cache = null;

async function load() {
  if (cache) return cache;
  try {
    const raw = await readFile(STATE_PATH, "utf8");
    cache = { ...empty(), ...JSON.parse(raw) };
    cache.alerts = cache.alerts && typeof cache.alerts === "object" ? cache.alerts : {};
  } catch {
    cache = empty();
  }
  return cache;
}

async function save(next) {
  cache = next;
  await mkdir(path.dirname(STATE_PATH), { recursive: true });
  await writeFile(STATE_PATH, JSON.stringify(next, null, 2));
  return cache;
}

export async function getState() {
  return load();
}

export async function markReport(summary) {
  const state = await load();
  return save({
    ...state,
    lastReportAt: new Date().toISOString(),
    lastReportSummary: summary,
  });
}

export async function markHourly(summary) {
  const state = await load();
  return save({
    ...state,
    lastHourlyAt: new Date().toISOString(),
    lastHourlySummary: summary,
  });
}

export async function markTradingReport() {
  const state = await load();
  return save({
    ...state,
    lastReportAt: new Date().toISOString(),
  });
}

export function alertKey(symbol, direction) {
  return `${String(symbol).toUpperCase()}:${String(direction).toLowerCase()}`;
}

export async function wasRecentlyAlerted(symbol, direction, now = Date.now()) {
  const state = await load();
  const ts = state.alerts[alertKey(symbol, direction)];
  if (!ts) return false;
  return now - new Date(ts).getTime() < ALERT_TTL_MS;
}

export async function recordAlerts(items, now = new Date()) {
  if (!items?.length) return load();
  const state = await load();
  const iso = now.toISOString();
  const alerts = { ...state.alerts };
  for (const item of items) {
    if (!item?.symbol || !item?.direction) continue;
    alerts[alertKey(item.symbol, item.direction)] = iso;
  }
  const cutoff = now.getTime() - ALERT_TTL_MS * 2;
  for (const [key, ts] of Object.entries(alerts)) {
    if (new Date(ts).getTime() < cutoff) delete alerts[key];
  }
  return save({ ...state, alerts });
}
