/**
 * 拉取底仓与对比框架用到的美股 ETF 公开行情（含近60日收盘走势与过去12个月真实已实施派息股息率）。
 */
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const SLEEVE_ETFS = [
  { symbol: "VOO", name: "Vanguard 标普500 ETF", expenseRatio: 0.03 },
  { symbol: "QQQ", name: "Invesco 纳斯达克100 ETF", expenseRatio: 0.20 },
  { symbol: "SCHD", name: "Schwab 美股红利 ETF", expenseRatio: 0.06 },
  { symbol: "JEPQ", name: "JPMorgan 纳指备兑 ETF", expenseRatio: 0.35 },
  { symbol: "O", name: "Realty Income", expenseRatio: null },
  { symbol: "SGOV", name: "iShares 短债 ETF", expenseRatio: 0.09 },
];

function toCompactKlines(bars, maxCount = 75, alignPrice = null, digits = 2) {
  const valid = (Array.isArray(bars) ? bars : []).filter((b) => b && Number.isFinite(Number(b.close)) && Number(b.close) > 0);
  if (valid.length < 5) return [];
  const slice = valid.slice(-maxCount);
  const factor = 10 ** digits;
  const maxVol = Math.max(0, ...slice.map((b) => Number(b.volume) || 0));
  const out = slice.map((b) => {
    const c = Math.round(Number(b.close) * factor) / factor;
    const o = Number.isFinite(Number(b.open)) && Number(b.open) > 0 ? Math.round(Number(b.open) * factor) / factor : c;
    const h = Math.max(o, c, Number.isFinite(Number(b.high)) && Number(b.high) > 0 ? Math.round(Number(b.high) * factor) / factor : c);
    const l = Math.min(o, c, Number.isFinite(Number(b.low)) && Number(b.low) > 0 ? Math.round(Number(b.low) * factor) / factor : c);
    const vPct = maxVol > 0 && Number(b.volume) > 0 ? Math.max(2, Math.min(100, Math.round((Number(b.volume) / maxVol) * 100))) : 0;
    return [o, h, l, c, vPct];
  });
  const px = Number(alignPrice);
  if (Number.isFinite(px) && px > 0 && out.length) {
    const last = out[out.length - 1];
    if (Math.abs(px - last[3]) / Math.max(last[3], 1e-6) < 0.04) {
      const aligned = Math.round(px * factor) / factor;
      last[3] = aligned;
      last[1] = Math.max(last[1], last[0], aligned);
      last[2] = Math.min(last[2], last[0], aligned);
    }
  }
  return out;
}

function toWeeklyCompactKlines(bars, maxWeeks = 28, alignPrice = null, digits = 2) {
  const valid = (Array.isArray(bars) ? bars : []).filter((b) => b && Number.isFinite(Number(b.close)) && Number(b.close) > 0);
  if (valid.length < 15) return [];
  const weeks = [];
  for (let end = valid.length; end > 0; end -= 5) {
    const start = Math.max(0, end - 5);
    const chunk = valid.slice(start, end);
    if (!chunk.length) continue;
    const o = Number(chunk[0].open) > 0 ? Number(chunk[0].open) : Number(chunk[0].close);
    const c = Number(chunk[chunk.length - 1].close);
    let h = Math.max(o, c);
    let l = Math.min(o, c);
    let vol = 0;
    for (const d of chunk) {
      const dh = Number(d.high) > 0 ? Number(d.high) : Number(d.close);
      const dl = Number(d.low) > 0 ? Number(d.low) : Number(d.close);
      if (dh > h) h = dh;
      if (dl < l) l = dl;
      vol += Number.isFinite(Number(d.volume)) && Number(d.volume) > 0 ? Number(d.volume) : 0;
    }
    weeks.push({ date: chunk[chunk.length - 1].date, open: o, high: h, low: l, close: c, volume: vol });
  }
  weeks.reverse();
  return toCompactKlines(weeks, maxWeeks, alignPrice, digits);
}

async function fetchYahooQuote(symbol) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=1y&events=div`;
  const response = await fetch(url, {
    headers: { "user-agent": "Mozilla/5.0 (compatible; AurumSleeve/1.0)" },
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new Error(`${symbol} HTTP ${response.status}`);
  const payload = await response.json();
  const res0 = payload?.chart?.result?.[0] || {};
  const meta = res0.meta || {};
  const timestamps = Array.isArray(res0.timestamp) ? res0.timestamp : [];
  const q0 = res0.indicators?.quote?.[0] || {};
  const rawOpens = q0.open || [];
  const rawHighs = q0.high || [];
  const rawLows = q0.low || [];
  const rawCloses = q0.close || [];
  const rawVols = q0.volume || [];
  const bars = [];
  for (let i = 0; i < timestamps.length; i += 1) {
    const ts = Number(timestamps[i]);
    const cl = Number(rawCloses[i]);
    if (!Number.isFinite(ts) || !Number.isFinite(cl) || cl <= 0) continue;
    const date = new Date(ts * 1000).toISOString().slice(0, 10);
    const c = Math.round(cl * 100) / 100;
    const o = Number.isFinite(Number(rawOpens[i])) && Number(rawOpens[i]) > 0 ? Math.round(Number(rawOpens[i]) * 100) / 100 : c;
    const h = Math.max(o, c, Number.isFinite(Number(rawHighs[i])) && Number(rawHighs[i]) > 0 ? Math.round(Number(rawHighs[i]) * 100) / 100 : c);
    const l = Math.min(o, c, Number.isFinite(Number(rawLows[i])) && Number(rawLows[i]) > 0 ? Math.round(Number(rawLows[i]) * 100) / 100 : c);
    const volume = Number.isFinite(Number(rawVols[i])) && Number(rawVols[i]) > 0 ? Number(rawVols[i]) : 0;
    bars.push({ date, open: o, high: h, low: l, close: c, volume });
  }
  const allCloses = bars.map((b) => b.close).filter((v) => Number.isFinite(v) && v > 0);
  const history = bars.slice(-252).map((b) => ({ date: b.date, close: b.close }));
  const price = Number(meta.regularMarketPrice);
  const klines = toCompactKlines(bars, 75, price, 2);
  const weekKlines = toWeeklyCompactKlines(bars, 28, price, 2);
  const hi52 = allCloses.length ? Math.max(...allCloses) : null;
  const lo52 = allCloses.length ? Math.min(...allCloses) : null;
  const first1y = allCloses.length >= 20 ? allCloses[0] : null;
  const return1y = first1y && price > 0 ? Number((((price - first1y) / first1y) * 100).toFixed(1)) : null;
  const drawdown52w = hi52 && price > 0 ? Number((((price - hi52) / hi52) * 100).toFixed(1)) : null;
  const prevBar = bars.length >= 2 ? bars[bars.length - 2].close : null;
  const previous = Number.isFinite(prevBar) && prevBar > 0
    ? prevBar
    : Number(meta.regularMarketPreviousClose ?? meta.previousClose);
  if (!Number.isFinite(price) || price <= 0) throw new Error(`${symbol} 缺少可核验价格`);
  const asOfMs = Number.isFinite(Number(meta.regularMarketTime))
    ? Number(meta.regularMarketTime) * 1000
    : Date.now();
  const asOf = new Date(asOfMs).toISOString();

  const divEvents = res0.events?.dividends ? Object.values(res0.events.dividends) : [];
  const cutoffSec = asOfMs / 1000 - 366 * 86400;
  const annualDiv = divEvents
    .filter((d) => d && Number(d.date) >= cutoffSec && Number(d.amount) > 0)
    .reduce((sum, d) => sum + Number(d.amount), 0);
  const dividendYield = annualDiv > 0 ? Number(((annualDiv / price) * 100).toFixed(2)) : null;

  return {
    symbol,
    price: Math.round(price * 100) / 100,
    previousClose: Number.isFinite(previous) ? Math.round(previous * 100) / 100 : null,
    changePercent: Number.isFinite(previous) && previous > 0 ? Number(((price / previous - 1) * 100).toFixed(2)) : null,
    dividendYield,
    annualDividend: annualDiv > 0 ? Number(annualDiv.toFixed(4)) : null,
    return1y,
    high52w: hi52,
    low52w: lo52,
    drawdown52w,
    history,
    ...(klines.length >= 8 ? { klines } : {}),
    ...(weekKlines.length >= 6 ? { weekKlines } : {}),
    currency: meta.currency || "USD",
    asOf,
    source: "Yahoo Finance",
  };
}

export async function fetchSleeveQuotes() {
  const quotes = [];
  const errors = [];
  for (const item of SLEEVE_ETFS) {
    try {
      const quote = await fetchYahooQuote(item.symbol);
      quotes.push({ ...quote, name: item.name, expenseRatio: item.expenseRatio ?? null });
    } catch (error) {
      errors.push(`${item.symbol}: ${error.message}`);
    }
  }
  return {
    updatedAt: quotes[0]?.asOf || new Date().toISOString(),
    source: "Yahoo Finance",
    quotes,
    errors,
  };
}

export async function writeSleeveQuotes(payload, outputPath = path.join(root, "data", "sleeve-quotes.json")) {
  await writeFile(outputPath, `${JSON.stringify(payload, null, 2)}\n`);
  try {
    const snapPath = path.join(root, "data", "live-snapshot.json");
    const snap = JSON.parse(await readFile(snapPath, "utf8"));
    if (snap && snap.us && Array.isArray(payload.quotes) && payload.quotes.length) {
      snap.us.sleeveQuotes = payload.quotes.map((q) => ({
        symbol: q.symbol,
        name: q.name,
        price: q.price,
        changePercent: q.changePercent,
        dividendYield: q.dividendYield,
        expenseRatio: q.expenseRatio ?? null,
        return1y: q.return1y ?? null,
        high52w: q.high52w ?? null,
        low52w: q.low52w ?? null,
        drawdown52w: q.drawdown52w ?? null,
        asOf: q.asOf,
        history: Array.isArray(q.history)
          ? q.history.map((h) => Number(h?.close ?? h)).filter((v) => Number.isFinite(v) && v > 0)
          : [],
        ...(Array.isArray(q.klines) && q.klines.length ? { klines: q.klines } : {}),
        ...(Array.isArray(q.weekKlines) && q.weekKlines.length ? { weekKlines: q.weekKlines } : {}),
      }));
      snap.revisionAt = new Date().toISOString();
      await writeFile(snapPath, `${JSON.stringify(snap, null, 2)}\n`);
    }
  } catch (err) {
    // 若 live-snapshot.json 暂不存在则跳过回写
  }
  return outputPath;
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isMain) {
  const payload = await fetchSleeveQuotes();
  await writeSleeveQuotes(payload);
  console.log(
    `底仓 ETF 行情 ${payload.quotes.length}/${SLEEVE_ETFS.length}：`
    + payload.quotes.map((item) => `${item.symbol} $${item.price.toFixed(2)}${item.dividendYield ? ` (息${item.dividendYield}%)` : ""} [${item.history.length}日]`).join(" · ")
    + (payload.errors.length ? `；失败 ${payload.errors.join("；")}` : ""),
  );
}
