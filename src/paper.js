import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const PAPER_PATH = path.resolve(process.env.PAPER_PATH || "/home/crypto-analyzer-bot/data/paper.json");

export const STABLES = new Set([
  "USDT",
  "USDC",
  "DAI",
  "FDUSD",
  "TUSD",
  "USDD",
  "USDE",
  "PYUSD",
  "BUSD",
  "FRAX",
  "USDS",
  "USD1",
  "USDP",
]);

const cfg = () => ({
  startingCash: Number(process.env.PAPER_STARTING_CASH || 1000),
  maxPositions: Number(process.env.PAPER_MAX_POSITIONS || 8),
  takeProfitPct: Number(process.env.PAPER_TP_PCT || 8) / 100,
  stopLossPct: Number(process.env.PAPER_SL_PCT || 4) / 100,
  trailPct: Number(process.env.PAPER_TRAIL_PCT || 3) / 100,
  trailArmPct: Number(process.env.PAPER_TRAIL_ARM_PCT || 3) / 100,
  maxHoldMs: Number(process.env.PAPER_MAX_HOLD_HOURS || 24) * 60 * 60 * 1000,
  minNotional: Number(process.env.PAPER_MIN_NOTIONAL || 25),
  strong: Number(process.env.STRONG_CONFIDENCE || 75),
  holdConfidence: Number(process.env.PAPER_HOLD_CONFIDENCE || 50),
  ridePct: Number(process.env.PAPER_RIDE_PCT || 3) / 100,
});

const empty = () => {
  const startingCash = cfg().startingCash;
  return {
    startingCash,
    cash: startingCash,
    positions: [],
    trades: [],
  };
};

let cache = null;
let chain = Promise.resolve();

function withLock(fn) {
  const run = chain.then(fn, fn);
  chain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

async function load() {
  if (cache) return cache;
  try {
    const raw = await readFile(PAPER_PATH, "utf8");
    cache = { ...empty(), ...JSON.parse(raw) };
    cache.positions = Array.isArray(cache.positions) ? cache.positions : [];
    cache.trades = Array.isArray(cache.trades) ? cache.trades : [];
  } catch {
    cache = empty();
  }
  return cache;
}

async function save(next) {
  cache = next;
  await mkdir(path.dirname(PAPER_PATH), { recursive: true });
  await writeFile(PAPER_PATH, JSON.stringify(next, null, 2));
  return cache;
}

export async function getPaper() {
  return withLock(() => load());
}

export function isStable(symbol) {
  return STABLES.has(String(symbol || "").toUpperCase());
}

export function markPrices(book, priceMap) {
  return book.positions.map((p) => {
    const price = priceMap.get(p.symbol);
    if (!Number.isFinite(price) || price <= 0) {
      return { ...p, markPrice: p.entryPrice, pnl: 0, pnlPct: 0, value: p.notional };
    }
    const highPrice = Math.max(p.highPrice || p.entryPrice, price);
    const value = p.qty * price;
    const pnl = value - p.notional;
    const pnlPct = p.notional > 0 ? pnl / p.notional : 0;
    return { ...p, markPrice: price, highPrice, value, pnl, pnlPct };
  });
}

export function equityOf(book, marked = book.positions) {
  const posValue = marked.reduce((sum, p) => sum + (p.value ?? p.qty * (p.markPrice || p.entryPrice)), 0);
  return book.cash + posValue;
}

function signalStillStrong(pos, rules) {
  return pos.lastDirection === "up" && Number(pos.lastConfidence) >= rules.strong;
}

function exitReason(pos, now, rules) {
  const price = pos.markPrice;
  const entry = pos.entryPrice;
  if (!Number.isFinite(price) || price <= 0) return null;
  const pnlPct = (price - entry) / entry;
  const strong = signalStillStrong(pos, rules);

  if (pnlPct >= rules.takeProfitPct) return "take_profit";
  if (now - new Date(pos.openedAt).getTime() >= rules.maxHoldMs) return "max_hold";

  // Still a strong UP: ride -1/-2/-3% noise and ignore SL / trailing.
  if (strong) return null;

  if (pnlPct <= -rules.stopLossPct) return "stop_loss";
  const armed = (pos.highPrice || entry) >= entry * (1 + rules.trailArmPct);
  if (armed && price <= (pos.highPrice || entry) * (1 - rules.trailPct)) return "trailing_stop";
  return null;
}

function pushTrade(book, trade) {
  book.trades = [trade, ...book.trades].slice(0, 300);
}

export async function paperBuy({ symbol, price, confidence, thesis, reason = "strong_up" }) {
  return withLock(async () => {
    const rules = cfg();
    const book = await load();
    const sym = String(symbol).toUpperCase();
    if (isStable(sym)) return { ok: false, skipped: "stablecoin" };
    if (!Number.isFinite(price) || price <= 0) return { ok: false, skipped: "bad price" };
    if (book.positions.some((p) => p.symbol === sym)) return { ok: false, skipped: "already holding" };
    if (book.positions.length >= rules.maxPositions) return { ok: false, skipped: "max positions" };

    const slots = rules.maxPositions - book.positions.length;
    const notional = Math.min(book.cash, book.cash / slots);
    if (notional < rules.minNotional) return { ok: false, skipped: "notional too small" };

    const qty = notional / price;
    const pos = {
      id: randomUUID(),
      symbol: sym,
      qty,
      entryPrice: price,
      notional,
      highPrice: price,
      openedAt: new Date().toISOString(),
      confidence: confidence ?? null,
      lastDirection: "up",
      lastConfidence: confidence ?? null,
      lastSignalAt: new Date().toISOString(),
      thesis: thesis || "",
    };
    book.cash -= notional;
    book.positions.push(pos);
    const trade = {
      id: randomUUID(),
      side: "buy",
      symbol: sym,
      qty,
      price,
      notional,
      pnl: 0,
      pnlPct: 0,
      reason,
      confidence: confidence ?? null,
      thesis: thesis || "",
      at: pos.openedAt,
    };
    pushTrade(book, trade);
    await save(book);
    return { ok: true, trade, position: pos, cash: book.cash };
  });
}

export async function paperSell({ symbol, price, reason }) {
  return withLock(async () => {
    const book = await load();
    const sym = String(symbol).toUpperCase();
    const idx = book.positions.findIndex((p) => p.symbol === sym);
    if (idx < 0) return { ok: false, skipped: "not holding" };
    if (!Number.isFinite(price) || price <= 0) return { ok: false, skipped: "bad price" };

    const pos = book.positions[idx];
    const proceeds = pos.qty * price;
    const pnl = proceeds - pos.notional;
    const pnlPct = pos.notional > 0 ? pnl / pos.notional : 0;
    book.cash += proceeds;
    book.positions.splice(idx, 1);
    const trade = {
      id: randomUUID(),
      side: "sell",
      symbol: sym,
      qty: pos.qty,
      price,
      notional: proceeds,
      pnl,
      pnlPct,
      reason,
      confidence: pos.confidence ?? null,
      thesis: pos.thesis || "",
      at: new Date().toISOString(),
      holdMs: Date.now() - new Date(pos.openedAt).getTime(),
    };
    pushTrade(book, trade);
    await save(book);
    return { ok: true, trade, cash: book.cash };
  });
}

export async function updatePositionSignals(rows) {
  return withLock(async () => {
    const book = await load();
    const by = new Map((rows || []).map((r) => [String(r.symbol).toUpperCase(), r]));
    book.positions = book.positions.map((p) => {
      const row = by.get(p.symbol);
      if (!row) return p;
      return {
        ...p,
        lastDirection: row.direction || p.lastDirection,
        lastConfidence: Number.isFinite(Number(row.confidence)) ? Number(row.confidence) : p.lastConfidence,
        lastSignalAt: new Date().toISOString(),
      };
    });
    await save(book);
    return book;
  });
}

export async function applyPriceTick(priceMap, now = new Date()) {
  return withLock(async () => {
    const rules = cfg();
    const book = await load();
    if (!book.positions.length) return { exits: [], book };
    const marked = markPrices(book, priceMap);
    const exits = [];
    for (const pos of marked) {
      const reason = exitReason(pos, now.getTime(), rules);
      if (reason) exits.push({ symbol: pos.symbol, price: pos.markPrice, reason });
    }
    book.positions = book.positions.map((p) => {
      const markedPos = marked.find((m) => m.id === p.id);
      return markedPos ? { ...p, highPrice: markedPos.highPrice } : p;
    });
    await save(book);
    return { exits, book, marked };
  });
}

export async function snapshotWithMarks(priceMap) {
  return withLock(async () => {
    const book = await load();
    const marked = markPrices(book, priceMap);
    return {
      ...book,
      positions: marked,
      equity: equityOf(book, marked),
      rules: cfg(),
    };
  });
}

export { cfg as paperConfig };
