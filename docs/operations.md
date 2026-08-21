# Operations

## Environment

Copy `.env.example` to `.env`. Never commit `.env`.

| Variable | Purpose |
| --- | --- |
| `PORT` | HTTP port (default 4093) |
| `TZ` | `Asia/Jakarta` |
| `TELEGRAM_BOT_TOKEN` | BotFather token |
| `TELEGRAM_ALLOWED_IDS` | Comma-separated numeric user ids |
| `TELEGRAM_NOTIFY_CHAT_ID` | Where BUY/SELL/report go |
| `TELEGRAM_WEBHOOK_SECRET` | Telegram `secret_token` |
| `PUBLIC_BASE_URL` | `https://crypto.syahrul.web.id` |
| `CMC_API_KEY` | CoinMarketCap Basic key |
| `CURSOR_API_KEY` | Cursor Agent |
| `CURSOR_AGENT_BIN` | Default `/root/.local/bin/cursor-agent` |
| `AGENT_CWD` | Workspace with `snapshot.json` |
| `AGENT_MODEL` | `auto` |
| `AGENT_TIMEOUT_MS` | Agent kill timeout (default 15 min) |
| `STRONG_CONFIDENCE` | Buy / “strong” bar (75) |
| `PAPER_HOLD_CONFIDENCE` | Weak-UP hold floor (50) |
| `PAPER_RIDE_PCT` | Noise band in percent (3) |
| `PAPER_MAX_POSITIONS` | 8 |
| `PAPER_TP_PCT` / `PAPER_SL_PCT` / `PAPER_TRAIL_PCT` | 8 / 4 / 3 |
| `PAPER_MAX_HOLD_HOURS` | 24 |

## Deploy (this VPS)

```bash
cd /home/crypto-analyzer-bot
npm install
# nginx: deploy/nginx-crypto.conf → sites-enabled + certbot -d crypto.syahrul.web.id
pm2 start ecosystem.config.cjs && pm2 save
npm run set-webhook
```

Webhook URL: `https://crypto.syahrul.web.id/telegram/webhook`

DNS A record must point at the server before Certbot.

## Scripts

```bash
npm start              # node src/index.js
npm run set-webhook    # register Telegram webhook
pm2 logs crypto-analyzer-bot
pm2 restart crypto-analyzer-bot --update-env
```

## Troubleshooting

**Agent exited 1 / Workspace Trust Required**  
`src/agent.js` must pass `--trust`.

**Report failed / no JSON**  
Check `workspace/prompt.txt` and agent stdout in PM2 logs. The parser expects a fenced JSON block.

**No BUY after /analyze**  
Needs a strong UP ≥ 75. Most hours will correctly do nothing.

**Health shows telegramConfigured/cmcConfigured false**  
`.env` missing keys; restart PM2 after edits (`--update-env` is optional because the app loads dotenv from disk).

**CMC 401 / 429**  
Bad key or Basic credit budget. Hourly listings + quotes only for open lots.

## Security

- Allowlist Telegram ids.
- Bind HTTP to localhost; Nginx terminates TLS.
- Webhook `secret_token` required.
- Do not log API keys. Keep `data/*.json` off git.
