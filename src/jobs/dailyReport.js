import { fetchTopCoins } from "../cmc.js";
import { analyzeCoins } from "../analyze.js";
import { formatDailyDigest } from "../format.js";
import { markReport, recordAlerts } from "../state.js";

export async function runDailyReport({ agent, cwd, horizon, topN, notify, onProgress }) {
  onProgress?.("Fetching CMC top coins…");
  const coins = await fetchTopCoins(topN);
  onProgress?.(`Analyzing ${coins.length} coins with cursor-agent (${process.env.AGENT_MODEL || "auto"})…`);
  const { analysis } = await analyzeCoins({
    agent,
    cwd,
    coins,
    horizon,
    mode: "daily",
  });
  const text = formatDailyDigest(analysis);
  await notify(text);
  await markReport({
    market_bias: analysis.market_bias,
    strong: analysis.strong.map((s) => ({
      symbol: s.symbol,
      direction: s.direction,
      confidence: s.confidence,
    })),
    coinCount: analysis.coins.length,
  });
  const threshold = Number(process.env.STRONG_CONFIDENCE || 75);
  await recordAlerts(
    analysis.strong.filter((s) => s.confidence >= threshold && s.direction !== "sideways"),
  );
  return analysis;
}
