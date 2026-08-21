import { fetchQuotes } from "../cmc.js";
import { formatTradeNotify } from "../format.js";
import { applyPriceTick, getPaper, paperSell } from "../paper.js";

export async function runPriceTick({ notify }) {
  const paper = await getPaper();
  if (!paper.positions.length) return { exits: 0 };

  const prices = await fetchQuotes(paper.positions.map((p) => p.symbol));
  const { exits } = await applyPriceTick(prices);
  let sold = 0;
  for (const exit of exits) {
    const result = await paperSell({
      symbol: exit.symbol,
      price: exit.price,
      reason: exit.reason,
    });
    if (result.ok) {
      sold += 1;
      await notify(formatTradeNotify(result.trade));
    }
  }
  return { exits: sold };
}
