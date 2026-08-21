# Architecture

```mermaid
flowchart TD
  CronHourly["Cron 0 * * * * Asia/Jakarta"] --> Listings["CMC listings/latest top 30"]
  CronTick["Cron every 5 min"] --> Quotes["CMC quotes/latest held symbols"]
  CronReport["Cron 21:00 Asia/Jakarta"] --> Ledger
  TG["Telegram webhook"] --> Bot["Express + Grammy :4093"]
  Listings --> Snap["workspace/snapshot.json"]
  Snap --> Agent["cursor-agent --model auto --mode ask"]
  Agent --> JSON["Parsed bias JSON"]
  JSON --> Paper["Paper ledger data/paper.json"]
  Quotes --> Paper
  Paper --> Notify["Telegram BUY / SELL / report"]
  Bot --> TG
```

## Processes

| Piece | Role |
| --- | --- |
| `src/index.js` | HTTP server, Telegram webhook, starts cron |
| `src/scheduler.js` | Hourly analyze, 5-min tick, 21:00 report |
| `src/cmc.js` | CMC Basic client + 60s listings cache |
| `src/analyze.js` | Snapshot + agent prompt + JSON parse |
| `src/agent.js` | Spawns `cursor-agent` |
| `src/paper.js` | Dummy wallet, fills, exit rules |
| `src/jobs/hourlyAnalyze.js` | Top 30 pass + trade |
| `src/jobs/priceTick.js` | Mechanical exits |
| `src/jobs/tradingReport.js` | Daily P&L message |
| `public/` | Status page |
| Nginx | TLS for `crypto.syahrul.web.id` → `127.0.0.1:4093` |

## Runtime layout (this VPS)

- App: `/home/crypto-analyzer-bot`
- Bind: `127.0.0.1:4093`
- Public URL: `https://crypto.syahrul.web.id`
- Webhook: `POST /telegram/webhook`
- Health: `GET /health`
- PM2 name: `crypto-analyzer-bot`

## Data (gitignored)

| File | Purpose |
| --- | --- |
| `.env` | Secrets |
| `data/paper.json` | Cash, positions, trade log |
| `data/state.json` | Last hourly / report timestamps |
| `workspace/snapshot.json` | Last CMC blob sent to the agent |

## Locks

- **Agent lock** (`src/lock.js`): only one Cursor Agent run at a time. Hourly job uses this. Price ticks do **not**.
- **Paper lock** (`src/paper.js`): serializes ledger reads/writes so a tick and an hourly fill cannot corrupt `paper.json`.
