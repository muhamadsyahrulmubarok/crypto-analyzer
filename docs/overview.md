# Overview

Crypto Analyzer is a **private** tool: CoinMarketCap market snapshots in, Cursor Agent narrative bias out, optional **paper trades** on high-conviction calls.

It is not a broker, not a signal service for other people, and not a price oracle.

## Goals

1. Watch CMC top 30 by market cap.
2. Produce a 24h-style directional bias (up / down / sideways) with confidence.
3. Trade a dummy **$1000** book when conviction is high.
4. Notify the owner on Telegram for **BUY**, **SELL**, and a daily **21:00 WIB** trading report.
5. Expose a public status page (no secrets, no live order ticket).

## What CMC Basic provides

Each listing row includes last price, market cap, 24h volume, and **percent change over 1h / 24h / 7d / 30d**.

That is the full feature set used for analysis. There is no OHLCV candle history and no exchange order book.

The **prediction horizon is 24h**. The extra percent-change windows are context for the agent, not separate forecasts per timeframe.

## What Cursor Agent does

`cursor-agent` runs in **ask** mode (`--model auto --trust`) against a workspace that only contains the latest `snapshot.json`.

It must return JSON (bias per coin, optional `strong` list, `exits` for open lots). The Node process parses that JSON and decides buys/sells. The model does not place real orders.

## Notifications (by design)

Hourly analysis is **silent** unless it trades.

You get Telegram messages for:

- Paper **BUY**
- Paper **SELL** (agent weak/down, or mechanical TP/SL/trail/max hold)
- Daily **trading report** at 21:00 Asia/Jakarta
- Manual commands (`/portfolio`, `/report`, `/analyze`, `/status`)

## Limits

- LLM bias ≠ a trading edge. Confidence is a self-score on the snapshot, not a backtest.
- CMC Basic rate limits apply (hourly listings + 5-minute quotes for **held** symbols only).
- One agent run at a time (hourly job can take several minutes).
- Long-only. No shorts. Stablecoins are never bought.
- Restart-safe ledger: `data/paper.json` (not committed).
