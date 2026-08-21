import cron from "node-cron";
import { runExclusive, jobStatus } from "./lock.js";
import { runHourlyAnalyze } from "./jobs/hourlyAnalyze.js";
import { runPriceTick } from "./jobs/priceTick.js";
import { runTradingReport } from "./jobs/tradingReport.js";

export function startScheduler({ agent, cwd, horizon, topN, notify }) {
  const hourly = cron.schedule(
    "0 * * * *",
    () => {
      if (jobStatus().busy) {
        console.log("hourly-analyze skipped: busy");
        return;
      }
      void runExclusive("hourly-analyze", () =>
        runHourlyAnalyze({ agent, cwd, horizon, topN, notify }),
      ).catch((err) => console.error("hourly-analyze failed:", err));
    },
    { timezone: "Asia/Jakarta" },
  );

  const report = cron.schedule(
    "0 21 * * *",
    () => {
      void runTradingReport({ notify }).catch((err) => console.error("trading-report failed:", err));
    },
    { timezone: "Asia/Jakarta" },
  );

  const tick = cron.schedule(
    "*/5 * * * *",
    () => {
      void runPriceTick({ notify }).catch((err) => console.error("price-tick failed:", err));
    },
    { timezone: "Asia/Jakarta" },
  );

  return {
    stop() {
      hourly.stop();
      report.stop();
      tick.stop();
    },
  };
}
