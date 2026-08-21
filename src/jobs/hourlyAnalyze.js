import { fetchQuotes, fetchTopCoins } from "../cmc.js";
import { analyzeCoins } from "../analyze.js";
import { formatTradeNotify } from "../format.js";
import {
  getPaper,
  isStable,
  paperBuy,
  paperConfig,
  paperSell,
  snapshotWithMarks,
  updatePositionSignals,
} from "../paper.js";
import { markHourly } from "../state.js";

async function priceMapFor(coins, extraSymbols = []) {
  const map = new Map();
  for (const c of coins) {
    if (c.symbol && Number.isFinite(c.price) && c.price > 0) map.set(String(c.symbol).toUpperCase(), c.price);
  }
  const missing = extraSymbols.filter((s) => !map.has(String(s).toUpperCase()));
  if (missing.length) {
    const extra = await fetchQuotes(missing);
    for (const [k, v] of extra) map.set(k, v);
  }
  return map;
}

function sellReasonForHeld(symbol, analysis, holdMin, strongMin, { pnlPct, ridePct } = {}) {
  const exit = (analysis.exits || []).find((e) => e.symbol === symbol);
  const row = (analysis.coins || []).find((c) => c.symbol === symbol);
  const stillStrongUp = row?.direction === "up" && row.confidence >= strongMin;
  const inNoise =
    Number.isFinite(pnlPct) && Number.isFinite(ridePct) && pnlPct >= -ridePct && pnlPct <= ridePct;

  // Do not sell small red/green if the UP call is still strong.
  if (stillStrongUp) return null;
  if (inNoise && row?.direction === "up" && row.confidence >= holdMin) return null;

  if (exit?.action === "sell") {
    if (row?.direction === "down" && row.confidence >= strongMin) {
      return { reason: "strong_down", thesis: exit.reason || row.summary };
    }
    if (row?.direction === "down") {
      return { reason: "agent_down", thesis: exit.reason || row.summary };
    }
    return { reason: "signal_weak", thesis: exit.reason || row?.summary || "Bullish thesis faded" };
  }
  if (exit?.action === "hold") {
    if (row?.direction === "up" && row.confidence >= holdMin) return null;
    return {
      reason: row?.direction === "down" ? "agent_down" : "signal_weak",
      thesis: row?.summary || exit.reason || "Up thesis no longer convincing",
    };
  }

  if (!row) return { reason: "signal_weak", thesis: "No hourly call for this holding" };
  if (row.direction === "down") {
    return {
      reason: row.confidence >= strongMin ? "strong_down" : "agent_down",
      thesis: row.summary,
    };
  }
  if (row.direction === "sideways" || row.confidence < holdMin) {
    return { reason: "signal_weak", thesis: row.summary || "Signal no longer strong enough to hold" };
  }
  return null;
}

export async function executeAnalysisTrades({ analysis, coins, notify }) {
  const rules = paperConfig();
  const threshold = rules.strong;
  const holdMin = rules.holdConfidence;
  const book = await getPaper();
  await updatePositionSignals(analysis.coins || []);
  const prices = await priceMapFor(
    coins,
    book.positions.map((p) => p.symbol),
  );

  const buys = [];
  let sellCount = 0;

  for (const pos of book.positions) {
    const mark = prices.get(pos.symbol);
    const pnlPct =
      Number.isFinite(mark) && pos.entryPrice ? (mark - pos.entryPrice) / pos.entryPrice : null;
    const decision = sellReasonForHeld(pos.symbol, analysis, holdMin, threshold, {
      pnlPct,
      ridePct: rules.ridePct,
    });
    if (!decision) continue;
    const price = prices.get(pos.symbol);
    const result = await paperSell({
      symbol: pos.symbol,
      price,
      reason: decision.reason,
    });
    if (result.ok) {
      if (decision.thesis) result.trade.thesis = decision.thesis;
      sellCount += 1;
      await notify(formatTradeNotify(result.trade));
    }
  }

  const buyCandidates = (analysis.strong || [])
    .filter((row) => row.direction === "up" && row.confidence >= threshold && !isStable(row.symbol))
    .sort((a, b) => b.confidence - a.confidence);

  for (const row of buyCandidates) {
    const price = prices.get(row.symbol) || coins.find((c) => c.symbol === row.symbol)?.price;
    const result = await paperBuy({
      symbol: row.symbol,
      price,
      confidence: row.confidence,
      thesis: row.summary,
      reason: "strong_up",
    });
    if (result.ok) {
      await notify(formatTradeNotify(result.trade));
      buys.push(result.trade);
    }
  }

  return { buys: buys.length, sells: sellCount };
}

export async function runHourlyAnalyze({ agent, cwd, horizon, topN, notify, onProgress }) {
  onProgress?.("Fetching CMC top 30…");
  const coins = await fetchTopCoins(topN);
  const paper = await getPaper();
  const prices = await priceMapFor(
    coins,
    paper.positions.map((p) => p.symbol),
  );
  const holdings = paper.positions.map((p) => {
    const mark = prices.get(p.symbol);
    const pnlPct = Number.isFinite(mark) && p.entryPrice ? (mark - p.entryPrice) / p.entryPrice : 0;
    return {
      symbol: p.symbol,
      entryPrice: p.entryPrice,
      markPrice: mark ?? null,
      qty: p.qty,
      openedAt: p.openedAt,
      pnlPct,
    };
  });

  onProgress?.(`Analyzing ${coins.length} coins (${process.env.AGENT_MODEL || "auto"})…`);
  const { analysis } = await analyzeCoins({
    agent,
    cwd,
    coins,
    horizon,
    mode: "hourly",
    holdings,
  });

  const { buys, sells } = await executeAnalysisTrades({ analysis, coins, notify });
  await markHourly({
    market_bias: analysis.market_bias,
    strong: analysis.strong.map((s) => ({
      symbol: s.symbol,
      direction: s.direction,
      confidence: s.confidence,
    })),
    buys,
    sells,
    overview: analysis.overview,
  });
  return { analysis, buys, sells };
}

export async function loadMarkedSnapshot() {
  const paper = await getPaper();
  const prices = await fetchQuotes(paper.positions.map((p) => p.symbol));
  return snapshotWithMarks(prices);
}
