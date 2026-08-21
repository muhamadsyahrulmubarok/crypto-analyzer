import { fetchTopCoins, prefilterStrong } from "../cmc.js";
import { analyzeCoins } from "../analyze.js";
import { formatStrongAlert } from "../format.js";
import { markStrongScan, recordAlerts, wasRecentlyAlerted } from "../state.js";

export async function runStrongScan({ agent, cwd, horizon, topN, notify, onProgress }) {
  onProgress?.("Scanning CMC top coins for unusual moves…");
  const coins = await fetchTopCoins(topN);
  const candidates = prefilterStrong(coins);
  await markStrongScan();

  if (!candidates.length) {
    return { notified: 0, candidates: 0, skipped: "no prefilter hits" };
  }

  onProgress?.(`Prefilter hit ${candidates.length} coins — running agent…`);
  const { analysis } = await analyzeCoins({
    agent,
    cwd,
    coins: candidates,
    horizon,
    mode: "strong",
  });

  const threshold = Number(process.env.STRONG_CONFIDENCE || 75);
  const fresh = [];
  for (const row of analysis.strong) {
    if (row.confidence < threshold || row.direction === "sideways") continue;
    if (await wasRecentlyAlerted(row.symbol, row.direction)) continue;
    fresh.push(row);
  }

  if (!fresh.length) {
    return { notified: 0, candidates: candidates.length, skipped: "no new strong calls" };
  }

  await notify(formatStrongAlert(fresh, { horizon }));
  await recordAlerts(fresh);
  return { notified: fresh.length, candidates: candidates.length, skipped: null };
}
