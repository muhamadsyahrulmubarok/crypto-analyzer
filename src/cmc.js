const CMC_BASE = "https://pro-api.coinmarketcap.com";
const CACHE_MS = 60_000;

let cache = { at: 0, coins: null };

const num = (v, digits = 4) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  return Number(n.toPrecision(digits > 6 ? 8 : 6));
};

export function slimCoin(raw) {
  const q = raw?.quote?.USD || {};
  return {
    rank: raw.cmc_rank ?? null,
    id: raw.id,
    name: raw.name,
    symbol: raw.symbol,
    slug: raw.slug,
    price: num(q.price, 8),
    market_cap: num(q.market_cap, 8),
    market_cap_dominance: num(q.market_cap_dominance, 4),
    volume_24h: num(q.volume_24h, 8),
    volume_change_24h: num(q.volume_change_24h, 4),
    percent_change_1h: num(q.percent_change_1h, 4),
    percent_change_24h: num(q.percent_change_24h, 4),
    percent_change_7d: num(q.percent_change_7d, 4),
    percent_change_30d: num(q.percent_change_30d, 4),
    last_updated: q.last_updated || raw.last_updated || null,
  };
}

function cmcKey() {
  const key = process.env.CMC_API_KEY?.trim();
  if (!key) throw new Error("CMC_API_KEY is not set");
  return key;
}

async function cmcGet(pathname, params) {
  const url = new URL(pathname, CMC_BASE);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
  const res = await fetch(url, {
    headers: {
      "X-CMC_PRO_API_KEY": cmcKey(),
      Accept: "application/json",
    },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = body?.status?.error_message || res.statusText;
    throw new Error(`CMC ${res.status}: ${msg}`);
  }
  return body;
}

export async function fetchTopCoins(limit = Number(process.env.TOP_N || 30)) {
  const now = Date.now();
  if (cache.coins && now - cache.at < CACHE_MS && cache.coins.length >= limit) {
    return cache.coins.slice(0, limit);
  }

  const body = await cmcGet("/v1/cryptocurrency/listings/latest", {
    start: "1",
    limit: String(limit),
    convert: "USD",
    sort: "market_cap",
  });
  const list = Array.isArray(body.data) ? body.data.map(slimCoin) : [];
  cache = { at: now, coins: list };
  return list;
}

/** Latest USD prices for symbols. @returns {Map<string, number>} */
export async function fetchQuotes(symbols) {
  const uniq = [...new Set((symbols || []).map((s) => String(s).toUpperCase()).filter(Boolean))];
  const map = new Map();
  if (!uniq.length) return map;

  const body = await cmcGet("/v1/cryptocurrency/quotes/latest", {
    symbol: uniq.join(","),
    convert: "USD",
  });
  const data = body.data || {};
  const rows = Object.values(data).flatMap((v) => (Array.isArray(v) ? v : [v]));
  for (const raw of rows) {
    const price = Number(raw?.quote?.USD?.price);
    const symbol = String(raw?.symbol || "").toUpperCase();
    if (symbol && Number.isFinite(price) && price > 0) map.set(symbol, price);
  }
  return map;
}

export function prefilterStrong(coins) {
  const withRatio = coins.map((c) => ({
    ...c,
    volMcap: c.market_cap > 0 ? c.volume_24h / c.market_cap : 0,
  }));
  const sorted = [...withRatio].sort((a, b) => b.volMcap - a.volMcap);
  const qIndex = Math.max(0, Math.floor(sorted.length * 0.25) - 1);
  const quartile = sorted[qIndex]?.volMcap ?? Infinity;

  return withRatio.filter((c) => {
    if (Math.abs(c.percent_change_1h ?? 0) >= 2) return true;
    if (Math.abs(c.percent_change_24h ?? 0) >= 5) return true;
    if (quartile > 0 && c.volMcap >= quartile) return true;
    return false;
  });
}
