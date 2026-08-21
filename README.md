# Crypto Analyzer

Private Telegram bot plus a small status page. It pulls the CoinMarketCap **top 30**, asks local **Cursor Agent** (`--model auto`) for a directional bias, and runs a **$1000 paper wallet** on those calls.

Live status: [https://crypto.syahrul.web.id](https://crypto.syahrul.web.id)

**Not financial advice.** Paper fills use CMC spot prices, not an exchange. No real orders.

## What it does

| Cadence | Action | Telegram |
| --- | --- | --- |
| Every hour | Analyze top 30. Buy strong **UP** (≥ 75). Sell a holding if the signal is now weak/down. | BUY / SELL only |
| Every 5 minutes | Mark open lots. Auto-exit on TP / SL / trail / 24h hold — unless the last call is still a strong UP. | SELL only |
| 21:00 Asia/Jakarta | Paper trading report (equity, positions, today’s fills) | Always |

While a lot is still a **strong UP**, the bot **does not sell** just because PnL is around −1% / −2% / −3% (or a small green). **+8% take profit** and **24h max hold** still apply.

## Docs

- [Overview](docs/overview.md) — product scope and limits
- [Architecture](docs/architecture.md) — process, files, data flow
- [Trading rules](docs/trading.md) — paper wallet, entries, exits
- [Operations](docs/operations.md) — env, deploy, commands, troubleshooting

## Quick start

```bash
cp .env.example .env   # fill Telegram, CMC, Cursor keys
npm install
npm start              # or: pm2 start ecosystem.config.cjs
npm run set-webhook    # after HTTPS is up
```

Requires Node.js 20+, a CoinMarketCap **Basic** API key, a Telegram bot token, and `cursor-agent` with `CURSOR_API_KEY`.

Telegram: `/portfolio` `/report` `/analyze` `/status` `/cancel`
