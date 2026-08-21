import { formatJakarta } from "./time.js";

export const escapeHtml = (value) =>
  String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");

const dirLabel = {
  up: "UP",
  down: "DOWN",
  sideways: "SIDEWAYS",
};

const dirMark = {
  up: "🟢",
  down: "🔴",
  sideways: "⚪",
};

const biasLabel = {
  risk_on: "risk-on",
  risk_off: "risk-off",
  mixed: "mixed",
};

const pct = (n) => {
  if (!Number.isFinite(Number(n))) return "";
  const v = Number(n);
  const sign = v > 0 ? "+" : "";
  return ` ${sign}${v.toFixed(2)}%`;
};

function coinLine(row) {
  const mark = dirMark[row.direction] || "⚪";
  const change = pct(row.percent_change_24h);
  const summary = row.summary ? ` — ${escapeHtml(row.summary)}` : "";
  return `${mark} <b>${escapeHtml(row.symbol)}</b> ${row.confidence}%${escapeHtml(change)}${summary}`;
}

export function formatDailyDigest(analysis, { generatedAt = new Date() } = {}) {
  const up = analysis.coins.filter((c) => c.direction === "up");
  const down = analysis.coins.filter((c) => c.direction === "down");
  const side = analysis.coins.filter((c) => c.direction === "sideways");
  const parts = [
    `<b>Daily top ${analysis.coins.length}</b> · ${escapeHtml(formatJakarta(generatedAt))} WIB`,
    `Horizon: ${escapeHtml(analysis.horizon)} · Market: <b>${escapeHtml(biasLabel[analysis.market_bias] || analysis.market_bias)}</b>`,
  ];
  if (analysis.overview) parts.push("", escapeHtml(analysis.overview));

  const section = (title, rows) => {
    parts.push("", `<b>${title}</b>`);
    if (!rows.length) {
      parts.push("—");
      return;
    }
    for (const row of rows.sort((a, b) => b.confidence - a.confidence)) {
      parts.push(coinLine(row));
    }
  };

  section("Bias UP", up);
  section("Bias DOWN", down);

  parts.push("", `<b>Sideways / unclear (${side.length})</b>`);
  parts.push(side.length ? side.map((c) => escapeHtml(c.symbol)).join(", ") : "—");

  parts.push("", "<b>Strong calls</b>");
  if (!analysis.strong.length) {
    parts.push("None (confidence below threshold).");
  } else {
    for (const row of analysis.strong) {
      parts.push(coinLine(row));
    }
  }

  parts.push("", `<i>${escapeHtml(analysis.disclaimer)}</i>`);
  return parts.join("\n");
}

export function formatStrongAlert(rows, { generatedAt = new Date(), horizon } = {}) {
  const parts = [
    `<b>Strong signal</b> · ${escapeHtml(formatJakarta(generatedAt))} WIB`,
    `Horizon: ${escapeHtml(horizon || "24h")}`,
    "",
  ];
  for (const row of rows) {
    parts.push(
      `${dirMark[row.direction] || ""} <b>${escapeHtml(row.symbol)}</b> ${dirLabel[row.direction] || row.direction} · ${row.confidence}%`,
    );
    if (row.summary) parts.push(escapeHtml(row.summary));
    if (row.drivers?.length) {
      for (const d of row.drivers) parts.push(`• ${escapeHtml(d)}`);
    }
    parts.push("");
  }
  parts.push("<i>Not financial advice.</i>");
  return parts.join("\n");
}

const usd = (n) => {
  const v = Number(n);
  if (!Number.isFinite(v)) return "$0.00";
  return `$${v.toFixed(2)}`;
};

const signedUsd = (n) => {
  const v = Number(n) || 0;
  const abs = usd(Math.abs(v));
  if (v > 0) return `+${abs}`;
  if (v < 0) return `-${abs}`;
  return abs;
};

const signedPct = (n) => {
  const v = Number(n);
  if (!Number.isFinite(v)) return "";
  const pctVal = Math.abs(v) <= 2 ? v * 100 : v;
  const sign = pctVal > 0 ? "+" : "";
  return `${sign}${pctVal.toFixed(2)}%`;
};

const reasonLabel = {
  strong_up: "strong UP call",
  strong_down: "strong DOWN call",
  take_profit: "take profit",
  stop_loss: "stop loss",
  trailing_stop: "trailing stop",
  max_hold: "max hold 24h",
  agent_down: "agent DOWN call",
  signal_weak: "agent: signal weakened",
};

export function formatTradeNotify(trade) {
  const side = trade.side === "buy" ? "BUY" : "SELL";
  const mark = trade.side === "buy" ? "🟢" : "🔴";
  const lines = [
    `${mark} <b>Paper ${side}</b> · ${escapeHtml(formatJakarta(new Date(trade.at)))} WIB`,
    `<b>${escapeHtml(trade.symbol)}</b> · ${escapeHtml(usd(trade.notional))} @ ${escapeHtml(usd(trade.price))}`,
    `Qty: ${escapeHtml(Number(trade.qty).toPrecision(6))} · ${escapeHtml(reasonLabel[trade.reason] || trade.reason)}`,
  ];
  if (trade.side === "sell") {
    lines.push(`P&amp;L: ${escapeHtml(signedUsd(trade.pnl))} (${escapeHtml(signedPct(trade.pnlPct))})`);
  }
  if (trade.thesis) lines.push(escapeHtml(trade.thesis));
  lines.push("", "<i>Paper trading · not financial advice.</i>");
  return lines.join("\n");
}

export function formatPortfolio(snap) {
  const pnl = snap.equity - snap.startingCash;
  const pnlPct = snap.startingCash ? pnl / snap.startingCash : 0;
  const lines = [
    "<b>Paper portfolio</b>",
    `Equity: <b>${escapeHtml(usd(snap.equity))}</b> (${escapeHtml(signedUsd(pnl))} / ${escapeHtml(signedPct(pnlPct))})`,
    `Cash: ${escapeHtml(usd(snap.cash))} · Positions: ${snap.positions.length}/${snap.rules.maxPositions}`,
  ];
  if (!snap.positions.length) {
    lines.push("", "No open positions.");
  } else {
    lines.push("");
    for (const p of snap.positions) {
      lines.push(
        `• <b>${escapeHtml(p.symbol)}</b> ${escapeHtml(usd(p.value))} · ${escapeHtml(signedUsd(p.pnl))} (${escapeHtml(signedPct(p.pnlPct))})`,
      );
    }
  }
  lines.push("", "<i>Paper trading · not financial advice.</i>");
  return lines.join("\n");
}

export function formatTradingReport(snap, { generatedAt = new Date(), todayTrades = [], analysis } = {}) {
  const pnl = snap.equity - snap.startingCash;
  const pnlPct = snap.startingCash ? pnl / snap.startingCash : 0;
  const realized = todayTrades.filter((t) => t.side === "sell").reduce((s, t) => s + (t.pnl || 0), 0);
  const buys = todayTrades.filter((t) => t.side === "buy");
  const sells = todayTrades.filter((t) => t.side === "sell");
  const lines = [
    `<b>Daily trading report</b> · ${escapeHtml(formatJakarta(generatedAt))} WIB`,
    `Starting: ${escapeHtml(usd(snap.startingCash))} → Equity: <b>${escapeHtml(usd(snap.equity))}</b>`,
    `Total P&amp;L: ${escapeHtml(signedUsd(pnl))} (${escapeHtml(signedPct(pnlPct))})`,
    `Today realized: ${escapeHtml(signedUsd(realized))} · Trades today: ${buys.length} buy / ${sells.length} sell`,
    `Cash: ${escapeHtml(usd(snap.cash))}`,
  ];
  if (analysis?.market_bias) {
    lines.push(`Market bias: <b>${escapeHtml(biasLabel[analysis.market_bias] || analysis.market_bias)}</b>`);
  }
  if (analysis?.overview) lines.push("", escapeHtml(analysis.overview));

  lines.push("", "<b>Open positions</b>");
  if (!snap.positions.length) lines.push("None.");
  else {
    for (const p of snap.positions) {
      lines.push(
        `• <b>${escapeHtml(p.symbol)}</b> entry ${escapeHtml(usd(p.entryPrice))} → ${escapeHtml(usd(p.markPrice))} · ${escapeHtml(signedPct(p.pnlPct))}`,
      );
    }
  }

  lines.push("", "<b>Today's fills</b>");
  if (!todayTrades.length) lines.push("None.");
  else {
    for (const t of todayTrades.slice(0, 20)) {
      const side = t.side === "buy" ? "BUY" : "SELL";
      const extra = t.side === "sell" ? ` ${signedUsd(t.pnl)}` : "";
      lines.push(
        `• ${escapeHtml(formatJakarta(new Date(t.at)))} ${side} ${escapeHtml(t.symbol)} ${escapeHtml(usd(t.notional))}${escapeHtml(extra)}`,
      );
    }
  }

  lines.push("", "<i>Paper trading with CMC prices · not financial advice.</i>");
  return lines.join("\n");
}

export function formatStatus({ job, state, nextDaily, nextHourly, agent }) {
  const lines = [
    "<b>Crypto analyzer</b>",
    `Job: ${job.busy ? `busy (${escapeHtml(job.name)})` : "idle"}`,
    `Agent: ${agent.busy ? "running" : "idle"}`,
    `Last hourly analysis: ${state.lastHourlyAt ? escapeHtml(formatJakarta(new Date(state.lastHourlyAt))) + " WIB" : "never"}`,
    `Last trading report: ${state.lastReportAt ? escapeHtml(formatJakarta(new Date(state.lastReportAt))) + " WIB" : "never"}`,
    `Next hourly: ${escapeHtml(formatJakarta(new Date(nextHourly)))} WIB`,
    `Next trading report: ${escapeHtml(formatJakarta(new Date(nextDaily)))} WIB`,
    "",
    "<i>Not financial advice.</i>",
  ];
  return lines.join("\n");
}
