import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const DIRECTIONS = new Set(["up", "down", "sideways"]);

export function extractJson(text) {
  const str = String(text || "");
  const fence = str.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const raw = fence ? fence[1] : str;
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) {
    throw new Error("Agent did not return JSON");
  }
  return JSON.parse(raw.slice(start, end + 1));
}

function normalizeCoin(row) {
  const direction = String(row.direction || "sideways").toLowerCase();
  const confidence = Math.max(0, Math.min(100, Number(row.confidence) || 0));
  return {
    symbol: String(row.symbol || "").toUpperCase(),
    direction: DIRECTIONS.has(direction) ? direction : "sideways",
    confidence,
    summary: String(row.summary || "").slice(0, 280),
    drivers: Array.isArray(row.drivers)
      ? row.drivers.map((d) => String(d).slice(0, 160)).slice(0, 4)
      : [],
  };
}

export function normalizeAnalysis(parsed, { horizon, coins }) {
  const bySymbol = new Map((coins || []).map((c) => [String(c.symbol).toUpperCase(), c]));
  const list = Array.isArray(parsed.coins) ? parsed.coins.map(normalizeCoin) : [];
  const coinsOut = [];
  const seen = new Set();
  for (const row of list) {
    if (!row.symbol || seen.has(row.symbol)) continue;
    seen.add(row.symbol);
    coinsOut.push(row);
  }
  for (const c of coins || []) {
    const sym = String(c.symbol).toUpperCase();
    if (!seen.has(sym)) {
      coinsOut.push({
        symbol: sym,
        direction: "sideways",
        confidence: 0,
        summary: "No call from model",
        drivers: [],
      });
    }
  }

  const threshold = Number(process.env.STRONG_CONFIDENCE || 75);
  const strongFromModel = Array.isArray(parsed.strong)
    ? parsed.strong.map(normalizeCoin).filter((c) => c.direction !== "sideways" && c.confidence >= threshold)
    : [];
  const strongFromCoins = coinsOut.filter(
    (c) => c.direction !== "sideways" && c.confidence >= threshold,
  );
  const strongMap = new Map();
  for (const row of [...strongFromCoins, ...strongFromModel]) {
    strongMap.set(row.symbol, row);
  }

  const market = String(parsed.market_bias || "mixed").toLowerCase();
  return {
    market_bias: ["risk_on", "risk_off", "mixed"].includes(market) ? market : "mixed",
    horizon: parsed.horizon || horizon,
    overview: String(parsed.overview || "").slice(0, 800),
    coins: coinsOut.map((row) => ({
      ...row,
      rank: bySymbol.get(row.symbol)?.rank ?? null,
      percent_change_24h: bySymbol.get(row.symbol)?.percent_change_24h ?? null,
    })),
    strong: [...strongMap.values()].sort((a, b) => b.confidence - a.confidence),
    exits: Array.isArray(parsed.exits)
      ? parsed.exits
          .map((row) => ({
            symbol: String(row.symbol || "").toUpperCase(),
            action: String(row.action || "").toLowerCase() === "sell" ? "sell" : "hold",
            reason: String(row.reason || row.summary || "").slice(0, 280),
            confidence: Math.max(0, Math.min(100, Number(row.confidence) || 0)),
          }))
          .filter((row) => row.symbol)
      : [],
    disclaimer: "Not financial advice.",
  };
}

function buildPrompt({ horizon, mode, coins, holdings = [] }) {
  const count = coins.length;
  const holdLine = holdings.length
    ? `Open paper positions: ${holdings.map((h) => `${h.symbol} (entry ${h.entryPrice}, mark ${h.markPrice ?? "?"}, pnl ${((h.pnlPct || 0) * 100).toFixed(2)}%)`).join("; ")}. For each held coin you MUST return an exits[] row (hold or sell). Hold through small noise (about -1% to -3%, or +3%) if the UP signal is still strong (confidence >= 75). Sell if the signal is now weak/sideways/down, even if profit is under 8%.`
    : "No open paper positions.";
  const modeLine =
    mode === "strong"
      ? `These ${count} coins were prefiltered as unusual movers (large % change or high volume vs market cap) from CMC top 30. Only mark direction up/down when the snapshot clearly supports it. Prefer sideways when mixed or weak.`
      : `Analyze all ${count} coins in snapshot.json (CMC top ${count} by market cap). Give a 24h-style directional bias for horizon "${horizon}".`;

  return `You are a cautious crypto market analyst. Read snapshot.json in this working directory.

${modeLine}
${holdLine}

Rules:
- Use ONLY the numbers in snapshot.json. Do not fetch the web. Do not invent prices.
- This is directional bias from public market metrics, NOT a trading signal.
- Be conservative with confidence. 75+ means the snapshot is unusually one-sided (strong move + volume confirmation). Most coins should be below 75.
- sideways when signals conflict or the move is small.
- Return ONLY one fenced JSON block, no extra prose.

JSON shape:
\`\`\`json
{
  "market_bias": "risk_on|risk_off|mixed",
  "horizon": "${horizon}",
  "overview": "2-3 sentences",
  "coins": [
    {
      "symbol": "BTC",
      "direction": "up|down|sideways",
      "confidence": 0,
      "summary": "one line",
      "drivers": ["metric-based reason"]
    }
  ],
  "strong": [
    {
      "symbol": "SOL",
      "direction": "up",
      "confidence": 82,
      "summary": "why this is a strong call"
    }
  ],
    "exits": [
      {
        "symbol": "SOL",
        "action": "hold|sell",
        "reason": "one line",
        "confidence": 0
      }
    ],
    "disclaimer": "Not financial advice."
  }
  \`\`\`

Include every symbol from the snapshot in "coins". Put high-conviction up/down names in "strong" (confidence >= 75 only).
For every open paper position, include an "exits" row. Use sell if the bullish case has faded (sideways, weaker momentum, or down) even if price is not up 8% yet. Use hold if the up thesis is still strong — do not sell just because PnL is -1%, -2%, or around +3%.`;
}

export async function analyzeCoins({ agent, cwd, coins, horizon, mode = "daily", holdings = [] }) {
  await mkdir(cwd, { recursive: true });
  const snapshot = {
    generated_at: new Date().toISOString(),
    horizon,
    mode,
    source: "coinmarketcap listings/latest",
    open_positions: holdings,
    coins,
  };
  const snapshotPath = path.join(cwd, "snapshot.json");
  const prompt = buildPrompt({ horizon, mode, coins, holdings });
  await writeFile(snapshotPath, JSON.stringify(snapshot, null, 2));
  await writeFile(path.join(cwd, "prompt.txt"), prompt);

  const raw = await agent.run(prompt);
  const parsed = extractJson(raw);
  return {
    raw,
    analysis: normalizeAnalysis(parsed, { horizon, coins }),
  };
}
