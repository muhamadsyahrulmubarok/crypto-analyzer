import "dotenv/config";
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Bot, webhookCallback } from "grammy";
import { createAgentRunner, splitTelegramChunks } from "./agent.js";
import { formatPortfolio, formatStatus } from "./format.js";
import { loadMarkedSnapshot, runHourlyAnalyze } from "./jobs/hourlyAnalyze.js";
import { runTradingReport } from "./jobs/tradingReport.js";
import { jobStatus, runExclusive } from "./lock.js";
import { getPaper } from "./paper.js";
import { startScheduler } from "./scheduler.js";
import { getState } from "./state.js";
import { nextDailyReportAt, nextHourlyAt } from "./time.js";

process.env.TZ = process.env.TZ?.trim() || "Asia/Jakarta";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const PUBLIC_DIR = path.join(ROOT, "public");

const PORT = Number(process.env.PORT || 4093);
const TOKEN = process.env.TELEGRAM_BOT_TOKEN?.trim();
const WEBHOOK_SECRET = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
const AGENT_CWD = process.env.AGENT_CWD || path.join(ROOT, "workspace");
const AGENT_BIN = process.env.CURSOR_AGENT_BIN || "/root/.local/bin/cursor-agent";
const TIMEOUT_MS = Number(process.env.AGENT_TIMEOUT_MS || 900000);
const API_KEY = process.env.CURSOR_API_KEY?.trim() || "";
const MODEL = process.env.AGENT_MODEL?.trim() || "auto";
const HORIZON = process.env.ANALYSIS_HORIZON?.trim() || "24h";
const TOP_N = Number(process.env.TOP_N || 30);
const CMC_OK = Boolean(process.env.CMC_API_KEY?.trim());

const allowedIds = new Set(
  String(process.env.TELEGRAM_ALLOWED_IDS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => Number(s))
    .filter((n) => Number.isFinite(n)),
);

const notifyIds = String(process.env.TELEGRAM_NOTIFY_CHAT_ID || "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean)
  .map((s) => Number(s))
  .filter((n) => Number.isFinite(n));

const chatIds = notifyIds.length ? notifyIds : [...allowedIds];

/** @type {import("grammy").Bot | null} */
let bot = null;

const agent = createAgentRunner({
  bin: AGENT_BIN,
  cwd: AGENT_CWD,
  apiKey: API_KEY,
  timeoutMs: TIMEOUT_MS,
  model: MODEL,
});

const isAllowed = (ctx) => typeof ctx.from?.id === "number" && allowedIds.has(ctx.from.id);

const deny = async (ctx) => {
  try {
    await ctx.reply("Unauthorized. This bot is private.");
  } catch (err) {
    console.warn("deny failed:", err instanceof Error ? err.message : err);
  }
};

const safeReply = async (ctx, text, extra = {}) => {
  try {
    return await ctx.reply(text, extra);
  } catch (err) {
    console.warn("reply failed:", err instanceof Error ? err.message : err);
    return null;
  }
};

export async function notify(text) {
  if (!TOKEN || !bot) {
    console.log("notify skipped (no telegram):\n", text.slice(0, 200));
    return;
  }
  for (const id of chatIds) {
    for (const chunk of splitTelegramChunks(text)) {
      await bot.api.sendMessage(id, chunk, { parse_mode: "HTML" });
    }
  }
}

const jobOpts = () => ({
  agent,
  cwd: AGENT_CWD,
  horizon: HORIZON,
  topN: TOP_N,
  notify,
});

async function healthPayload() {
  const state = await getState();
  const job = jobStatus();
  let paper = null;
  try {
    const book = await getPaper();
    paper = {
      cash: book.cash,
      startingCash: book.startingCash,
      equity: book.cash + book.positions.reduce((s, p) => s + p.notional, 0),
      positions: book.positions.map((p) => ({
        symbol: p.symbol,
        notional: p.notional,
      })),
    };
  } catch (err) {
    paper = { error: err instanceof Error ? err.message : String(err) };
  }
  return {
    ok: true,
    domain: "crypto.syahrul.web.id",
    timezone: "Asia/Jakarta",
    horizon: HORIZON,
    topN: TOP_N,
    model: MODEL,
    busy: job.busy,
    job: job.name,
    telegramConfigured: Boolean(TOKEN),
    cmcConfigured: CMC_OK,
    lastReportAt: state.lastReportAt,
    lastHourlyAt: state.lastHourlyAt,
    lastHourlySummary: state.lastHourlySummary,
    nextDailyReportAt: nextDailyReportAt(),
    nextHourlyAt: nextHourlyAt(),
    agent: agent.status(),
    paper,
  };
}

if (TOKEN) {
  if (!WEBHOOK_SECRET) {
    console.error("TELEGRAM_WEBHOOK_SECRET is required when TELEGRAM_BOT_TOKEN is set");
    process.exit(1);
  }
  if (allowedIds.size === 0) {
    console.error("TELEGRAM_ALLOWED_IDS is required");
    process.exit(1);
  }

  bot = new Bot(TOKEN);

  bot.command("start", async (ctx) => {
    if (!isAllowed(ctx)) return deny(ctx);
    await safeReply(
      ctx,
      [
        "<b>Crypto analyzer + paper trader</b>",
        "Hourly CMC top 30 analysis. Buys only on strong UP (confidence ≥ 75).",
        "Telegram only on BUY / SELL, plus a trading report at 21:00 WIB.",
        "",
        "/portfolio — dummy $1000 wallet",
        "/report — trading report now",
        "/analyze — run hourly analysis now",
        "/status — next jobs",
        "/cancel — stop the current agent",
        "",
        "<i>Paper trading · not financial advice.</i>",
      ].join("\n"),
      { parse_mode: "HTML" },
    );
  });

  bot.command("status", async (ctx) => {
    if (!isAllowed(ctx)) return deny(ctx);
    const state = await getState();
    await safeReply(
      ctx,
      formatStatus({
        job: jobStatus(),
        state,
        nextDaily: nextDailyReportAt(),
        nextHourly: nextHourlyAt(),
        agent: agent.status(),
      }),
      { parse_mode: "HTML" },
    );
  });

  bot.command("portfolio", async (ctx) => {
    if (!isAllowed(ctx)) return deny(ctx);
    try {
      const snap = await loadMarkedSnapshot();
      await safeReply(ctx, formatPortfolio(snap), { parse_mode: "HTML" });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      await safeReply(ctx, `Portfolio failed:\n${message.slice(0, 3500)}`);
    }
  });

  bot.command("cancel", async (ctx) => {
    if (!isAllowed(ctx)) return deny(ctx);
    const killed = agent.kill();
    await safeReply(ctx, killed ? "Sent stop to the agent." : "Nothing running.");
  });

  bot.command("report", async (ctx) => {
    if (!isAllowed(ctx)) return deny(ctx);
    if (!CMC_OK) {
      await safeReply(ctx, "CMC_API_KEY is not configured yet.");
      return;
    }
    await safeReply(ctx, "Building trading report…");
    void runTradingReport({ notify })
      .then(async () => undefined)
      .catch(async (err) => {
        const message = err instanceof Error ? err.message : String(err);
        await safeReply(ctx, `Report failed:\n${message.slice(0, 3500)}`);
      });
  });

  bot.command("analyze", async (ctx) => {
    if (!isAllowed(ctx)) return deny(ctx);
    if (!CMC_OK) {
      await safeReply(ctx, "CMC_API_KEY is not configured yet.");
      return;
    }
    if (jobStatus().busy) {
      await safeReply(ctx, `Busy with ${jobStatus().name}. Try /status.`);
      return;
    }
    await safeReply(ctx, "Running hourly top-30 analysis. BUY/SELL will notify if it trades…");
    void runExclusive("hourly-analyze", () =>
      runHourlyAnalyze({
        ...jobOpts(),
        async onProgress(msg) {
          await safeReply(ctx, msg);
        },
      }),
    )
      .then(async (result) => {
        if (!result) return;
        if (!result.buys && !result.sells) {
          await safeReply(ctx, "No paper trades this run (no new strong UP/DOWN on the book).");
        }
      })
      .catch(async (err) => {
        const message = err instanceof Error ? err.message : String(err);
        await safeReply(ctx, `Analyze failed:\n${message.slice(0, 3500)}`);
      });
  });

  bot.on("message:text", async (ctx) => {
    if (!isAllowed(ctx)) return deny(ctx);
    if (ctx.message.text?.startsWith("/")) return;
    await safeReply(ctx, "Use /portfolio, /report, /analyze, or /status.");
  });

  bot.catch((err) => {
    console.error("Bot error:", err.error ?? err);
  });
} else {
  console.warn("TELEGRAM_BOT_TOKEN missing — site is up, Telegram disabled");
}

const app = express();

app.use(express.static(PUBLIC_DIR));

app.get("/health", async (_req, res) => {
  try {
    res.json(await healthPayload());
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : String(err) });
  }
});

if (bot && WEBHOOK_SECRET) {
  app.use(
    "/telegram/webhook",
    express.json(),
    webhookCallback(bot, "express", {
      secretToken: WEBHOOK_SECRET,
      timeoutMilliseconds: 15_000,
    }),
  );
}

app.listen(PORT, "127.0.0.1", () => {
  console.log(`crypto-analyzer listening on 127.0.0.1:${PORT}`);
  if (bot) {
    void bot.api
      .setMyCommands([
        { command: "start", description: "Help" },
        { command: "portfolio", description: "Paper $1000 wallet" },
        { command: "report", description: "Trading report now" },
        { command: "analyze", description: "Run hourly top-30 now" },
        { command: "status", description: "Next jobs" },
        { command: "cancel", description: "Stop current agent" },
      ])
      .catch((err) => console.warn("setMyCommands failed:", err instanceof Error ? err.message : err));
  }
  if (CMC_OK) {
    startScheduler(jobOpts());
    console.log("scheduler: hourly analyze, 5-min ticks, trading report 21:00 Asia/Jakarta");
  } else {
    console.warn("CMC_API_KEY missing — scheduler disabled");
  }
});
