import { formatTradingReport } from "../format.js";
import { getPaper, snapshotWithMarks } from "../paper.js";
import { fetchQuotes } from "../cmc.js";
import { getState, markReport } from "../state.js";
import { isSameJakartaDay } from "../time.js";

export async function runTradingReport({ notify, analysis }) {
  const paper = await getPaper();
  const prices = await fetchQuotes(paper.positions.map((p) => p.symbol));
  const snap = await snapshotWithMarks(prices);
  const todayTrades = snap.trades.filter((t) => isSameJakartaDay(t.at));
  const state = await getState();
  const text = formatTradingReport(snap, {
    todayTrades,
    analysis: analysis || state.lastHourlySummary,
  });
  await notify(text);
  await markReport({
    equity: snap.equity,
    cash: snap.cash,
    positions: snap.positions.length,
    todayTrades: todayTrades.length,
  });
  return snap;
}
