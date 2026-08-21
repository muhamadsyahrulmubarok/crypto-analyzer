# Trading rules

Paper account only. Starting cash **$1000** (see `PAPER_STARTING_CASH`). Max **8** open coins (`PAPER_MAX_POSITIONS`). Long-only.

Fill price = CoinMarketCap USD spot at decision time.

## Buy

Runs on the **hourly** top-30 agent pass (and `/analyze`).

Conditions:

- Direction **UP** and confidence **≥ 75** (`STRONG_CONFIDENCE`)
- Not a stablecoin (USDT, USDC, …)
- Not already holding that symbol
- Fewer than 8 positions
- Notional at least `PAPER_MIN_NOTIONAL` (default $25)

Size: remaining cash split equally across remaining slots (first buy ≈ $1000 / 8).

Telegram: **BUY**.

## Sell — agent (hourly)

For every open lot the agent returns an `exits[]` row (`hold` or `sell`). The app also applies fallbacks from the per-coin bias.

**Do not sell** when:

- The coin is still **UP** with confidence **≥ 75**, even if PnL is about −1% / −2% / −3% or a small green (`PAPER_RIDE_PCT`, default 3%)
- Or PnL is inside that noise band and the call is still UP with confidence ≥ 50 (`PAPER_HOLD_CONFIDENCE`)

**Do sell** when the hourly signal has faded:

| Situation | Telegram reason |
| --- | --- |
| Strong DOWN (≥ 75) | strong DOWN call |
| DOWN below 75 | agent DOWN call |
| Sideways / weak UP | agent: signal weakened |

Telegram: **SELL**.

## Sell — mechanical (every 5 minutes)

Uses CMC quotes for **held symbols only**.

| Rule | Default | Skipped if last hourly call is still strong UP (≥ 75)? |
| --- | --- | --- |
| Take profit | +8% | No — still sells |
| Stop loss | −4% | Yes |
| Trailing stop | 3% off high, arms after +3% | Yes |
| Max hold | 24 hours | No — still sells |

Last signal is stored on the position (`lastDirection`, `lastConfidence`) after each hourly pass.

## Daily report

**21:00 Asia/Jakarta**: equity vs $1000, cash, open marks, today’s BUY/SELL. Not a full 30-coin essay.

## Commands

| Command | Effect |
| --- | --- |
| `/portfolio` | Mark-to-market wallet |
| `/report` | Send the trading report now |
| `/analyze` | Run the hourly pass now |
| `/status` | Next cron times + busy flag |
| `/cancel` | SIGTERM the running agent |
