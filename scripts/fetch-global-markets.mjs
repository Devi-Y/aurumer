#!/usr/bin/env node
/**
 * 抓取全球五大市场核心指数（A股、港股、美股、黄金、外汇）近1年真实日线与最新涨跌，
 * 以及港美A龙头真实除权派息记录与港股新股申购/上市日历，供「首页」「全球市场」「分红与打新日历」使用。
 */
import { readFile, writeFile, mkdir, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { upcomingFomc } from "./fomc-calendar.mjs";

const requireCjs = createRequire(import.meta.url);
const { clampTradingDateStr } = requireCjs("../cloudfunctions/aurum-data/action-freshness.js");

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const snapshotPath = path.join(root, "data", "live-snapshot.json");
const outJsonPath = path.join(root, "data", "global-markets.json");
const outMiniPath = path.join(root, "miniprogram", "data", "global-markets.js");

const YAHOO_INDICES = [
  { key: "sse", market: "a", symbol: "000001.SS", tencent: "sh000001", name: "上证指数", shortName: "A股", code: "000001.SH", digits: 2 },
  { key: "szse", market: "a", symbol: "399001.SZ", tencent: "sz399001", name: "深证成指", shortName: "深证成指", code: "399001.SZ", digits: 2 },
  { key: "chinext", market: "a", symbol: "399006.SZ", tencent: "sz399006", name: "创业板指", shortName: "创业板指", code: "399006.SZ", digits: 2 },
  { key: "hsi", market: "hk", symbol: "^HSI", tencent: "hkHSI", name: "恒生指数", shortName: "港股", code: "HSI.HK", digits: 2 },
  { key: "hstech", market: "hk", symbol: "^HSTECH", tencent: "hkHSTECH", name: "恒生科技", shortName: "恒生科技", code: "HSTECH", digits: 2 },
  { key: "hscei", market: "hk", symbol: "^HSCE", tencent: "hkHSCEI", name: "国企指数", shortName: "国企指数", code: "HSCEI", digits: 2 },
  { key: "spx", market: "us", symbol: "^GSPC", tencent: "usINX", name: "标普500", shortName: "美股", code: "SPX.US", digits: 2 },
  { key: "ixic", market: "us", symbol: "^IXIC", tencent: "usIXIC", name: "纳斯达克", shortName: "纳斯达克", code: "IXIC.US", digits: 2 },
  { key: "dji", market: "us", symbol: "^DJI", tencent: "usDJI", name: "道琼斯", shortName: "道琼斯", code: "DJI.US", digits: 2 },
  { key: "usdcnh", market: "fx", symbol: "CNY=X", tencent: "", name: "美元/人民币", shortName: "美元兑人民币", code: "USD/CNY", digits: 4 },
  { key: "hkdcny", market: "fx", symbol: "HKDCNY=X", tencent: "", name: "港币/人民币", shortName: "港币兑人民币", code: "HKD/CNY", digits: 4 },
  { key: "eurusd", market: "fx", symbol: "EURUSD=X", tencent: "", name: "欧元/美元", shortName: "欧元兑美元", code: "EUR/USD", digits: 4 },
  { key: "vix", market: "macro", symbol: "^VIX", tencent: "", name: "VIX恐慌指数", shortName: "VIX", code: "^VIX", digits: 2 },
  { key: "us10y", market: "macro", symbol: "^TNX", tencent: "", name: "10年美债收益率", shortName: "10Y美债", code: "^TNX", digits: 2 },
];

const US_INVEST_RETURN_SPECS = [
  { key: "spx", etfSymbol: "VOO", etfLabel: "标普500 (VOO)", emSecid: "107.VOO", tcSym: "usVOO.AM", indexEmSecid: "100.SPX", indexTcSym: "usINX" },
  { key: "ixic", etfSymbol: "QQQ", etfLabel: "纳指100 (QQQ)", emSecid: "105.QQQ", tcSym: "usQQQ.OQ", indexEmSecid: "100.NDX", indexTcSym: "usIXIC" },
  { key: "dji", etfSymbol: "DIA", etfLabel: "道琼斯 (DIA)", emSecid: "107.DIA", tcSym: "usDIA.AM", indexEmSecid: "100.DJIA", indexTcSym: "usDJI" },
];

const GLOBAL_DIV_TICKERS = [
  { symbol: "0700.HK", name: "腾讯控股", displayCode: "00700.HK", currency: "港元" },
  { symbol: "9988.HK", name: "阿里巴巴-W", displayCode: "09988.HK", currency: "港元" },
  { symbol: "0941.HK", name: "中国移动(港)", displayCode: "00941.HK", currency: "港元" },
  { symbol: "0005.HK", name: "汇丰控股", displayCode: "00005.HK", currency: "港元" },
  { symbol: "0883.HK", name: "中国海洋石油(港)", displayCode: "00883.HK", currency: "港元" },
  { symbol: "AAPL", name: "苹果", displayCode: "AAPL.US", currency: "美元" },
  { symbol: "MSFT", name: "微软", displayCode: "MSFT.US", currency: "美元" },
  { symbol: "NVDA", name: "英伟达", displayCode: "NVDA.US", currency: "美元" },
  { symbol: "VOO", name: "标普500 ETF", displayCode: "VOO.US", currency: "美元" },
  { symbol: "SCHD", name: "美股红利 ETF", displayCode: "SCHD.US", currency: "美元" },
  { symbol: "JEPQ", name: "纳指高息 ETF", displayCode: "JEPQ.US", currency: "美元" },
];

const WEEKDAYS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
function weekdayZh(dateIso) {
  const d = new Date(`${dateIso}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? "" : WEEKDAYS[d.getUTCDay()];
}

async function fetchTencentQuotes(codes) {
  const valid = codes.filter(Boolean);
  if (!valid.length) return new Map();
  try {
    const resp = await fetch(`https://qt.gtimg.cn/q=${valid.join(",")}`, { signal: AbortSignal.timeout(10_000) });
    const text = new TextDecoder("gb18030").decode(await resp.arrayBuffer());
    const map = new Map();
    for (const line of text.split(/;\s*/)) {
      const m = line.match(/v_([^=]+)="([^"]+)"/);
      if (!m) continue;
      const key = m[1].trim();
      const f = m[2].split("~");
      const price = Number(f[3]);
      const prev = Number(f[4]);
      const chg = Number(f[31]);
      const chgPct = Number(f[32]);
      // 仅 A 股(万元)与港股指数(万港元) f[37] 可折算为亿元；美股指数 f[37] 为股数×点位虚数，必须置 null。
      const isUsKey = /^us/i.test(key);
      const amountWan = Number(f[37]);
      if (Number.isFinite(price) && price > 0) {
        map.set(key, {
          price,
          change: Number.isFinite(chg) ? chg : (Number.isFinite(prev) ? price - prev : 0),
          changePercent: Number.isFinite(chgPct) ? chgPct : (Number.isFinite(prev) && prev > 0 ? ((price - prev) / prev) * 100 : 0),
          amountYi: !isUsKey && Number.isFinite(amountWan) && amountWan > 0 ? Number((amountWan / 10000).toFixed(1)) : null,
        });
      }
    }
    return map;
  } catch {
    return new Map();
  }
}

function exchangeIsoDate(tsSec, timeZone) {
  const dt = new Date(tsSec * 1000);
  if (timeZone) {
    try {
      const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).formatToParts(dt);
      const y = parts.find((p) => p.type === "year")?.value;
      const m = parts.find((p) => p.type === "month")?.value;
      const d = parts.find((p) => p.type === "day")?.value;
      if (y && m && d) return `${y}-${m}-${d}`;
    } catch {}
  }
  return dt.toISOString().slice(0, 10);
}

async function fetchTencentIndexDailyK(tcCode, limit = 260, digits = 2) {
  if (!tcCode) return null;
  try {
    const resp = await fetch(
      `https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=${encodeURIComponent(tcCode)},day,,,${limit},`,
      { signal: AbortSignal.timeout(8_000) },
    );
    if (!resp.ok) return null;
    const json = await resp.json();
    const raw = json?.data?.[tcCode]?.day || json?.data?.[tcCode]?.qfqday || [];
    const factor = 10 ** digits;
    const bars = (Array.isArray(raw) ? raw : [])
      .map((b) => {
        const date = String(b?.[0] || "").slice(0, 10);
        const cl = Number(b?.[2]);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(cl) || cl <= 0) return null;
        const c = Math.round(cl * factor) / factor;
        const oRaw = Number(b?.[1]);
        const hRaw = Number(b?.[3]);
        const lRaw = Number(b?.[4]);
        const o = Number.isFinite(oRaw) && oRaw > 0 ? Math.round(oRaw * factor) / factor : c;
        const h = Math.max(o, c, Number.isFinite(hRaw) && hRaw > 0 ? Math.round(hRaw * factor) / factor : c);
        const l = Math.min(o, c, Number.isFinite(lRaw) && lRaw > 0 ? Math.round(lRaw * factor) / factor : c);
        const v = Number.isFinite(Number(b?.[5])) && Number(b[5]) > 0 ? Number(b[5]) : 0;
        return { date, open: o, high: h, low: l, close: c, volume: v };
      })
      .filter(Boolean);
    return bars.length >= 20 ? bars : null;
  } catch {
    return null;
  }
}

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

async function fetchYahooSeries(symbol, digits = 2, withDividends = false) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=1y${withDividends ? "&events=div" : ""}`;
  const resp = await fetch(url, {
    headers: { "user-agent": "Mozilla/5.0 (compatible; AurumGlobal/1.0)" },
    signal: AbortSignal.timeout(12_000),
  });
  if (!resp.ok) throw new Error(`${symbol} HTTP ${resp.status}`);
  const payload = await resp.json();
  const res0 = payload?.chart?.result?.[0] || {};
  const meta = res0.meta || {};
  const tsList = Array.isArray(res0.timestamp) ? res0.timestamp : [];
  const q0 = res0.indicators?.quote?.[0] || {};
  const opens = q0.open || [];
  const highs = q0.high || [];
  const lows = q0.low || [];
  const closes = q0.close || [];
  const volumes = q0.volume || [];
  const tzName = meta.exchangeTimezoneName || "";
  const bars = [];
  for (let i = 0; i < tsList.length; i += 1) {
    const ts = Number(tsList[i]);
    const cl = Number(closes[i]);
    if (!Number.isFinite(ts) || !Number.isFinite(cl) || cl <= 0) continue;
    const date = exchangeIsoDate(ts, tzName);
    const factor = 10 ** digits;
    const c = Math.round(cl * factor) / factor;
    const o = Number.isFinite(Number(opens[i])) && Number(opens[i]) > 0 ? Math.round(Number(opens[i]) * factor) / factor : c;
    const h = Math.max(o, c, Number.isFinite(Number(highs[i])) && Number(highs[i]) > 0 ? Math.round(Number(highs[i]) * factor) / factor : c);
    const l = Math.min(o, c, Number.isFinite(Number(lows[i])) && Number(lows[i]) > 0 ? Math.round(Number(lows[i]) * factor) / factor : c);
    bars.push({
      date,
      open: o,
      high: h,
      low: l,
      close: c,
      volume: Number.isFinite(Number(volumes[i])) ? Number(volumes[i]) : 0,
    });
  }
  const factor = 10 ** digits;
  const priceRaw = Number(meta.regularMarketPrice) || (bars.length ? bars[bars.length - 1].close : NaN);
  const prevRaw = bars.length >= 2 ? bars[bars.length - 2].close : Number(meta.regularMarketPreviousClose ?? meta.previousClose);
  const price = Math.round(priceRaw * factor) / factor;
  const change = Number.isFinite(prevRaw) ? Math.round((priceRaw - prevRaw) * factor) / factor : 0;
  const changePercent = Number.isFinite(prevRaw) && prevRaw > 0 ? Number((((priceRaw - prevRaw) / prevRaw) * 100).toFixed(2)) : 0;
  const divEvents = res0.events?.dividends ? Object.values(res0.events.dividends) : [];
  const dividends = divEvents
    .filter((d) => d && Number(d.date) > 0 && Number(d.amount) > 0)
    .map((d) => ({
      date: new Date(Number(d.date) * 1000).toISOString().slice(0, 10),
      amount: Number(Number(d.amount).toFixed(4)),
    }))
    .sort((a, b) => a.date.localeCompare(b.date));

  return {
    price,
    change,
    changePercent,
    asOf: bars.length ? bars[bars.length - 1].date : new Date().toISOString().slice(0, 10),
    bars: bars.slice(-252),
    dividends,
  };
}

function buildMarketInsight(byKey) {
  const sse = byKey.get("sse");
  const hsi = byKey.get("hsi");
  const spx = byKey.get("spx");
  const upCount = [sse, hsi, spx].filter((x) => x && x.changePercent > 0).length;
  const leader = [sse, hsi, spx]
    .filter(Boolean)
    .sort((a, b) => (b.changePercent || 0) - (a.changePercent || 0))[0];
  if (upCount === 3) {
    return {
      title: "今日市场解读",
      summary: `全球三大市场同步回暖，${leader ? `${leader.shortName}领涨（+${leader.changePercent.toFixed(2)}%）` : "核心资产表现稳健"}`,
    };
  }
  if (upCount >= 1 && leader) {
    return {
      title: "今日市场解读",
      summary: `全球股市震荡分化，${leader.name}${leader.changePercent >= 0 ? `偏强（+${leader.changePercent.toFixed(2)}%）` : "盘整蓄势"}，高息与龙头抗跌`,
    };
  }
  return {
    title: "今日市场解读",
    summary: "全球主要指数高位回调休整，宜重估值安全边际与分红现金流",
  };
}

async function fetchEastMoneyMonthlyK(secid, limit = 130) {
  try {
    const url = `https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=${encodeURIComponent(secid)}&fields1=f1,f2,f3,f4&fields2=f51,f53&klt=103&fqt=1&end=20500101&lmt=${limit}`;
    const resp = await fetch(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
        Referer: "https://quote.eastmoney.com/",
      },
      signal: AbortSignal.timeout(7_000),
    });
    if (!resp.ok) return null;
    const json = await resp.json();
    const pts = (json?.data?.klines || [])
      .map((row) => {
        const [dt, cStr] = String(row || "").split(",");
        const close = Number(cStr);
        return /^\d{4}-\d{2}-\d{2}$/.test(dt || "") && Number.isFinite(close) && close > 0
          ? { date: dt, ym: dt.slice(0, 7), close }
          : null;
      })
      .filter(Boolean);
    return pts.length >= 13 ? pts : null;
  } catch {
    return null;
  }
}

async function fetchTencentUsK(tcSym, freq = "month", limit = 130) {
  try {
    const url = `https://web.ifzq.gtimg.cn/appstock/app/usfqkline/get?param=${encodeURIComponent(tcSym)},${freq},,,${limit},qfq`;
    const resp = await fetch(url, { signal: AbortSignal.timeout(7_000) });
    if (!resp.ok) return null;
    const json = await resp.json();
    const d = json?.data?.[tcSym];
    const bars = d?.[`qfq${freq}`] || d?.[freq] || [];
    const pts = bars
      .map((b) => {
        const dt = String(b?.[0] || "").slice(0, 10);
        const open = Number(b?.[1]);
        const close = Number(b?.[2]);
        const high = Number(b?.[3]);
        const low = Number(b?.[4]);
        const volume = Number(b?.[5]);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dt) || !Number.isFinite(close) || close <= 0) return null;
        return {
          date: dt,
          ym: dt.slice(0, 7),
          open: Number.isFinite(open) && open > 0 ? open : close,
          high: Math.max(Number.isFinite(high) && high > 0 ? high : close, close),
          low: Math.min(Number.isFinite(low) && low > 0 ? low : close, close),
          close,
          volume: Number.isFinite(volume) && volume > 0 ? volume : 0,
        };
      })
      .filter(Boolean);
    return pts.length >= (freq === "month" ? 13 : 20) ? pts : null;
  } catch {
    return null;
  }
}

async function fetchYahooMonthlyAdj(symbol) {
  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1mo&range=10y`;
    const resp = await fetch(url, {
      headers: { "user-agent": "Mozilla/5.0 (compatible; AurumGlobal/1.0)" },
      signal: AbortSignal.timeout(8_000),
    });
    if (!resp.ok) return null;
    const json = await resp.json();
    const res0 = json?.chart?.result?.[0];
    const tsList = Array.isArray(res0?.timestamp) ? res0.timestamp : [];
    const adj = res0?.indicators?.adjclose?.[0]?.adjclose || [];
    const closes = res0?.indicators?.quote?.[0]?.close || [];
    const byYm = new Map();
    for (let i = 0; i < tsList.length; i += 1) {
      const ts = Number(tsList[i]);
      const val = Number(adj[i] ?? closes[i]);
      if (!Number.isFinite(ts) || !Number.isFinite(val) || val <= 0) continue;
      const dt = new Date(ts * 1000).toISOString().slice(0, 10);
      byYm.set(dt.slice(0, 7), { date: dt, ym: dt.slice(0, 7), close: val });
    }
    const pts = [...byYm.values()].sort((a, b) => a.ym.localeCompare(b.ym));
    return pts.length >= 13 ? pts : null;
  } catch {
    return null;
  }
}

function buildInvestReturnsObject(spec, points, usedIndexFallback = false) {
  const sorted = points.slice().sort((a, b) => a.ym.localeCompare(b.ym));
  const last = sorted.at(-1);
  if (!last || sorted.length < 13) return null;
  const shiftYm = (ym, back) => {
    const [y, m] = ym.split("-").map(Number);
    const d = new Date(Date.UTC(y, m - 1 - back, 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  };
  const byYm = new Map(sorted.map((p) => [p.ym, p]));
  const pickPoint = (years) =>
    byYm.get(shiftYm(last.ym, years * 12))
    || byYm.get(shiftYm(last.ym, years * 12 - 1))
    || byYm.get(shiftYm(last.ym, years * 12 + 1))
    || sorted[sorted.length - 1 - years * 12]
    || null;
  const horizons = {};
  for (const years of [1, 3, 5, 10]) {
    const base = pickPoint(years);
    if (!base || !(base.close > 0)) continue;
    const ratio = last.close / base.close;
    const totalPct = Number(((ratio - 1) * 100).toFixed(1));
    const cagrPct = years === 1 ? totalPct : Number(((Math.pow(ratio, 1 / years) - 1) * 100).toFixed(1));
    horizons[`${years}y`] = { totalPct, cagrPct, years };
  }
  if (!horizons["1y"]) return null;
  const recent = sorted.slice(-121);
  const n = recent.length;
  const keepIdx = new Set([0, n - 1]);
  for (const back of [12, 36, 60, 120]) if (n - 1 - back >= 0) keepIdx.add(n - 1 - back);
  for (let i = n - 1; i >= Math.max(0, n - 37); i -= 2) keepIdx.add(i);
  for (let i = Math.max(0, n - 37); i >= 0; i -= 4) keepIdx.add(i);
  const monthlyCloses = [...keepIdx]
    .sort((a, b) => a - b)
    .map((i) => ({ date: recent[i].ym, close: Number(recent[i].close.toFixed(2)) }));
  return {
    etfSymbol: spec.etfSymbol,
    etfLabel: spec.etfLabel,
    basis: usedIndexFallback ? "按价格指数历史回测（不含股息）" : "按对应ETF原币含息复权历史回测",
    asOf: last.date,
    horizons,
    monthlyCloses,
  };
}

async function fetchCboeVix() {
  try {
    const resp = await fetch("https://cdn.cboe.com/api/global/us_indices/daily_prices/VIX_History.csv", { signal: AbortSignal.timeout(8_000) });
    if (!resp.ok) return null;
    const lines = (await resp.text()).trim().split(/\r?\n/).slice(1);
    const rows = [];
    for (const line of lines) {
      const [dt, , , , c] = line.split(",");
      const dm = String(dt || "").trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
      const close = Number(c);
      if (dm && Number.isFinite(close) && close > 0) rows.push({ date: `${dm[3]}-${dm[1]}-${dm[2]}`, close: Number(close.toFixed(2)) });
    }
    if (!rows.length) return null;
    const last = rows.at(-1);
    const prev = rows.length >= 2 ? rows.at(-2) : null;
    return {
      price: last.close,
      change: prev ? Number((last.close - prev.close).toFixed(2)) : 0,
      changePercent: prev && prev.close > 0 ? Number((((last.close - prev.close) / prev.close) * 100).toFixed(2)) : 0,
      asOf: last.date,
      series: rows.slice(-252).map((r) => r.close),
      source: "CBOE 官方 VIX 历史",
    };
  } catch {
    return null;
  }
}

async function fetchUsTreasury10Y() {
  const curYear = new Date().getUTCFullYear();
  const fetchYear = async (yr) => {
    try {
      const url = `https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/${yr}/all?type=daily_treasury_yield_curve&field_tdr_date_value=${yr}&page&_format=csv`;
      const resp = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(8_000) });
      if (!resp.ok) return null;
      const lines = (await resp.text()).trim().split(/\r?\n/);
      if (lines.length < 2 || !/Date/i.test(lines[0])) return null;
      const headers = lines[0].split(",").map((h) => h.replace(/"/g, "").trim());
      const i10 = headers.findIndex((h) => /^10\s*Yr$/i.test(h));
      const i2 = headers.findIndex((h) => /^2\s*Yr$/i.test(h));
      if (i10 < 0) return null;
      const rows = [];
      for (let i = 1; i < lines.length; i += 1) {
        const cols = lines[i].split(",").map((c) => c.replace(/"/g, "").trim());
        const dm = String(cols[0] || "").match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
        const y10 = Number(cols[i10]);
        if (!dm || !Number.isFinite(y10) || y10 <= 0) continue;
        const y2 = i2 >= 0 && Number.isFinite(Number(cols[i2])) ? Number(cols[i2]) : null;
        rows.push({ date: `${dm[3]}-${dm[1]}-${dm[2]}`, y10: Number(y10.toFixed(2)), y2: y2 ? Number(y2.toFixed(2)) : null });
      }
      if (!rows.length) return null;
      rows.sort((a, b) => a.date.localeCompare(b.date));
      const last = rows.at(-1);
      const prev = rows.length >= 2 ? rows.at(-2) : null;
      return {
        price: last.y10,
        change: prev ? Number((last.y10 - prev.y10).toFixed(2)) : 0,
        changePercent: prev && prev.y10 > 0 ? Number((((last.y10 - prev.y10) / prev.y10) * 100).toFixed(2)) : 0,
        yield2y: last.y2,
        spread10y2y: last.y2 != null ? Number((last.y10 - last.y2).toFixed(2)) : null,
        asOf: last.date,
        series: rows.slice(-252).map((r) => r.y10),
        source: "美国财政部 Daily Yield Curve",
      };
    } catch {
      return null;
    }
  };
  const [curRes, prevRes] = await Promise.all([fetchYear(curYear), fetchYear(curYear - 1)]);
  return curRes || prevRes || null;
}

async function fetchCnbcMacroBatch() {
  try {
    const url = `https://quote.cnbc.com/quote-html-webservice/restQuote/symbolType/symbol?symbols=${encodeURIComponent("US10Y|.VIX|.SPX|.IXIC|.DJI|CN10Y-GB")}&requestMethod=itv&noform=1&partnerId=2&fund=1&exthrs=1&output=json&events=1`;
    const resp = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(7_000) });
    if (!resp.ok) return new Map();
    const json = await resp.json();
    const list = json?.FormattedQuoteResult?.FormattedQuote || [];
    const map = new Map();
    for (const q of Array.isArray(list) ? list : [list]) {
      const price = Number.parseFloat(String(q?.last || "").replace(/[,%]/g, ""));
      if (!q?.symbol || !Number.isFinite(price) || price <= 0) continue;
      const chg = Number.parseFloat(String(q.change || "").replace(/[,%]/g, ""));
      const pct = Number.parseFloat(String(q.change_pct || "").replace(/[,%]/g, ""));
      const dm = String(q.last_time || "").match(/(\d{4}-\d{2}-\d{2})/);
      map.set(q.symbol, {
        price,
        change: Number.isFinite(chg) ? chg : 0,
        changePercent: Number.isFinite(pct) ? Number(pct.toFixed(2)) : 0,
        asOf: dm ? dm[1] : new Date().toISOString().slice(0, 10),
      });
    }
    return map;
  } catch {
    return new Map();
  }
}

export async function buildGlobalMarkets() {
  const snap = JSON.parse(await readFile(snapshotPath, "utf8"));
  const prevIdx = snap.globalMarkets?.indices || {};
  const [tencentMap, cboeVix, usTreasury10y, cnbcMap] = await Promise.all([
    fetchTencentQuotes(YAHOO_INDICES.map((x) => x.tencent).filter(Boolean)),
    fetchCboeVix(),
    fetchUsTreasury10Y(),
    fetchCnbcMacroBatch(),
  ]);
  const byKey = new Map();
  const CNBC_KEY_MAP = { vix: ".VIX", us10y: "US10Y", spx: ".SPX", ixic: ".IXIC", dji: ".DJI" };

  const clampFxAsOf = (cfg, rawAsOf) => {
    const day = String(rawAsOf || "").slice(0, 10);
    if (cfg.market === "fx") {
      const mkt = cfg.key === "eurusd" ? "us" : "a";
      return clampTradingDateStr(day, mkt);
    }
    return day;
  };

  for (const cfg of YAHOO_INDICES) {
    if (cfg.key === "vix" && cboeVix) {
      byKey.set("vix", { ...cfg, ...cboeVix, recentBars: [] });
      continue;
    }
    if (cfg.key === "us10y" && usTreasury10y) {
      byKey.set("us10y", { ...cfg, ...usTreasury10y, recentBars: [] });
      continue;
    }
    try {
      const y = await fetchYahooSeries(cfg.symbol, cfg.digits, false);
      const tc = cfg.tencent ? tencentMap.get(cfg.tencent) : null;
      const factor = 10 ** cfg.digits;
      const price = tc && Number.isFinite(tc.price) ? Math.round(tc.price * factor) / factor : y.price;
      const change = tc && Number.isFinite(tc.change) ? Math.round(tc.change * factor) / factor : y.change;
      const changePercent = tc && Number.isFinite(tc.changePercent) ? Number(tc.changePercent.toFixed(2)) : y.changePercent;
      let bars = Array.isArray(y.bars) ? y.bars : [];
      const yLastClose = bars.length ? bars[bars.length - 1].close : NaN;
      const scaleMismatch = Number.isFinite(price) && price > 0 && Number.isFinite(yLastClose) && yLastClose > 0
        && Math.abs(price / yLastClose - 1) > 0.25;
      if ((bars.length < 20 || scaleMismatch) && cfg.tencent) {
        const tcBars = cfg.market === "us"
          ? await fetchTencentUsK(cfg.tencent, "day", 260)
          : await fetchTencentIndexDailyK(cfg.tencent, 260, cfg.digits);
        if (tcBars && tcBars.length >= 20) {
          bars = tcBars.slice(-252);
        } else if (scaleMismatch) {
          bars = [];
        }
      }
      const series = bars.map((b) => b.close);
      if (series.length && Number.isFinite(price) && price > 0 && Math.abs(price / series[series.length - 1] - 1) <= 0.25) {
        series[series.length - 1] = price;
      }
      const return1y = series.length >= 20 && series[0] > 0 && Number.isFinite(price) && price > 0
        ? Number((((price - series[0]) / series[0]) * 100).toFixed(2))
        : null;
      const idxKlines = cfg.market !== "fx" && cfg.market !== "macro" ? toCompactKlines(bars, 75, price, cfg.digits) : [];
      const idxWeekKlines = cfg.market !== "fx" && cfg.market !== "macro" ? toWeeklyCompactKlines(bars, 28, price, cfg.digits) : [];
      const effectiveAsOf = clampFxAsOf(cfg, bars.length ? bars[bars.length - 1].date : y.asOf);
      byKey.set(cfg.key, {
        key: cfg.key,
        market: cfg.market,
        name: cfg.name,
        shortName: cfg.shortName,
        code: cfg.code,
        digits: cfg.digits,
        price,
        change,
        changePercent,
        ...(return1y != null ? { return1y } : {}),
        amountYi: cfg.market === "us" ? null : (tc?.amountYi ?? null),
        asOf: effectiveAsOf,
        series,
        ...(idxKlines.length >= 10 ? { klines: idxKlines } : {}),
        ...(idxWeekKlines.length >= 6 ? { weekKlines: idxWeekKlines } : {}),
        recentBars: bars.slice(-10).map((b, idx, arr) => {
          const prev = idx > 0 ? arr[idx - 1].close : b.close;
          const pct = prev > 0 ? Number((((b.close - prev) / prev) * 100).toFixed(2)) : 0;
          return { date: b.date.slice(5), pct };
        }),
      });
    } catch (err) {
      const tc = cfg.tencent ? tencentMap.get(cfg.tencent) : null;
      const cnbcQ = CNBC_KEY_MAP[cfg.key] ? cnbcMap.get(CNBC_KEY_MAP[cfg.key]) : null;
      const factor = 10 ** cfg.digits;
      const tcFallbackBars = cfg.tencent
        ? (cfg.market === "us"
          ? await fetchTencentUsK(cfg.tencent, "day", 260)
          : await fetchTencentIndexDailyK(cfg.tencent, 260, cfg.digits))
        : null;
      if (tcFallbackBars && tcFallbackBars.length >= 20) {
        const sliced = tcFallbackBars.slice(-252);
        const last = sliced.at(-1);
        const prev = sliced.at(-2);
        const price = tc?.price ?? cnbcQ?.price ?? last.close;
        const series = sliced.map((b) => b.close);
        if (Math.abs(price / series[series.length - 1] - 1) <= 0.25) {
          series[series.length - 1] = price;
        }
        const return1y = series[0] > 0 ? Number((((price - series[0]) / series[0]) * 100).toFixed(2)) : null;
        const idxKlines = cfg.market !== "fx" && cfg.market !== "macro" ? toCompactKlines(sliced, 75, price, cfg.digits) : [];
        const idxWeekKlines = cfg.market !== "fx" && cfg.market !== "macro" ? toWeeklyCompactKlines(sliced, 28, price, cfg.digits) : [];
        byKey.set(cfg.key, {
          key: cfg.key,
          market: cfg.market,
          name: cfg.name,
          shortName: cfg.shortName,
          code: cfg.code,
          digits: cfg.digits,
          price: Math.round(price * factor) / factor,
          change: tc?.change ?? cnbcQ?.change ?? (prev ? Math.round((price - prev.close) * factor) / factor : 0),
          changePercent: tc?.changePercent ?? cnbcQ?.changePercent ?? (prev?.close > 0 ? Number((((price - prev.close) / prev.close) * 100).toFixed(2)) : 0),
          ...(return1y != null ? { return1y } : {}),
          amountYi: cfg.market === "us" ? null : (tc?.amountYi ?? null),
          asOf: clampFxAsOf(cfg, last.date),
          series,
          ...(idxKlines.length >= 10 ? { klines: idxKlines } : {}),
          ...(idxWeekKlines.length >= 6 ? { weekKlines: idxWeekKlines } : {}),
          recentBars: sliced.slice(-10).map((b, idx, arr) => {
            const p = idx > 0 ? arr[idx - 1].close : b.close;
            return { date: b.date.slice(5), pct: p > 0 ? Number((((b.close - p) / p) * 100).toFixed(2)) : 0 };
          }),
        });
      } else if (cnbcQ || tc || prevIdx[cfg.key]) {
        const base = prevIdx[cfg.key] || { ...cfg, series: [], recentBars: [] };
        const px = tc?.price ?? cnbcQ?.price ?? base.price;
        byKey.set(cfg.key, {
          ...base,
          ...(px ? { price: Math.round(px * factor) / factor } : {}),
          ...(tc?.change != null || cnbcQ?.change != null ? { change: Math.round((tc?.change ?? cnbcQ.change) * factor) / factor } : {}),
          ...(tc?.changePercent != null || cnbcQ?.changePercent != null ? { changePercent: Number((tc?.changePercent ?? cnbcQ.changePercent).toFixed(2)) } : {}),
          ...(cfg.market === "us" ? { amountYi: null } : {}),
          ...(cnbcQ?.asOf || base.asOf ? { asOf: clampFxAsOf(cfg, cnbcQ?.asOf || base.asOf) } : {}),
        });
      } else {
        console.warn(`[global-markets] ${cfg.key} 抓取失败: ${err.message}`);
      }
    }
  }

  // 美股三大指数 10 年月K含息复权 investReturns（并行 3 只，东财优先 -> 腾讯美股 -> Yahoo -> 指数回退）
  await Promise.all(US_INVEST_RETURN_SPECS.map(async (spec) => {
    const idxObj = byKey.get(spec.key);
    if (!idxObj) return;
    let usedIndexFallback = false;
    let pts = await fetchEastMoneyMonthlyK(spec.emSecid, 130);
    if (!pts) pts = await fetchTencentUsK(spec.tcSym, "month", 130);
    if (!pts) pts = await fetchYahooMonthlyAdj(spec.etfSymbol);
    if (!pts) {
      usedIndexFallback = true;
      pts = (await fetchEastMoneyMonthlyK(spec.indexEmSecid, 130)) || (await fetchTencentUsK(spec.indexTcSym, "month", 130));
    }
    const invRet = pts ? buildInvestReturnsObject(spec, pts, usedIndexFallback) : (prevIdx[spec.key]?.investReturns || null);
    if (invRet) idxObj.investReturns = invRet;
  }));

  // 黄金双指数直接取自已核验 live-snapshot 黄金模块
  const domGoldRows = snap.gold?.history?.domestic || [];
  const intlGoldRows = snap.gold?.history?.international || [];
  const domQuote = snap.gold?.quotes?.domestic || {};
  const intlQuote = snap.gold?.quotes?.international || {};
  if (domGoldRows.length >= 2) {
    const last = domGoldRows[domGoldRows.length - 1];
    const prev = domGoldRows[domGoldRows.length - 2];
    const price = Number(domQuote.price || last.close);
    const change = Number((price - prev.close).toFixed(2));
    const rawPct = Number((((price - prev.close) / prev.close) * 100).toFixed(2));
    const changePercent = rawPct !== 0 ? rawPct : (Number.isFinite(Number(domQuote.changePercent)) ? Number(Number(domQuote.changePercent).toFixed(2)) : 0);
    const domSeries = domGoldRows.slice(-240).map((r) => Number(r.close));
    const domReturn1y = domSeries.length >= 20 && domSeries[0] > 0
      ? Number((((price - domSeries[0]) / domSeries[0]) * 100).toFixed(2))
      : null;
    byKey.set("sge_gold", {
      key: "sge_gold",
      market: "gold",
      name: "上海金 Au99.99",
      shortName: "上海金",
      code: "Au99.99",
      digits: 2,
      price,
      change,
      changePercent,
      ...(domReturn1y != null ? { return1y: domReturn1y } : {}),
      asOf: String(domQuote.asOf || last.date).slice(0, 10),
      series: domSeries,
      recentBars: domGoldRows.slice(-10).map((b, idx, arr) => {
        const p = idx > 0 ? arr[idx - 1].close : b.close;
        return { date: b.date.slice(5), pct: Number((((b.close - p) / p) * 100).toFixed(2)) };
      }),
    });
  }
  if (intlGoldRows.length >= 2) {
    const last = intlGoldRows[intlGoldRows.length - 1];
    const prev = intlGoldRows[intlGoldRows.length - 2];
    const price = Number(intlQuote.price || last.close);
    const change = Number((price - prev.close).toFixed(2));
    const changePercent = Number((((price - prev.close) / prev.close) * 100).toFixed(2));
    const intlSeries = intlGoldRows.slice(-240).map((r) => Number(r.close));
    const intlReturn1y = intlSeries.length >= 20 && intlSeries[0] > 0
      ? Number((((price - intlSeries[0]) / intlSeries[0]) * 100).toFixed(2))
      : null;
    byKey.set("comex_gold", {
      key: "comex_gold",
      market: "gold",
      name: "国际金 COMEX",
      shortName: "国际金",
      code: "GC.CMX",
      digits: 1,
      price,
      change,
      changePercent,
      ...(intlReturn1y != null ? { return1y: intlReturn1y } : {}),
      asOf: String(intlQuote.asOf || last.date).slice(0, 10),
      series: intlSeries,
      recentBars: [],
    });
  }

  // 构建分红日历（A股真实已披露分红除权日 + 港美龙头真实派息日）
  const dividendEvents = [];
  const aQuoteNameMap = new Map((snap.aShare?.quotes || []).map((q) => [q.code, q.name]));
  for (const f of snap.aShare?.fundamentals || []) {
    const stockName = aQuoteNameMap.get(f.code) || f.name || f.code;
    for (const yr of f.dividendHistory || []) {
      for (const dist of yr.distributions || []) {
        const exDate = String(dist.exDividendDate || dist.noticeDate || "").slice(0, 10);
        const perTen = Number(dist.perTenSharesRmb);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(exDate) || exDate < "2025-05-01" || !(perTen > 0)) continue;
        const perShare = Number((perTen / 10).toFixed(4));
        dividendEvents.push({
          id: `div-a-${f.code}-${exDate}`,
          date: exDate,
          month: exDate.slice(0, 7),
          day: exDate.slice(8, 10),
          weekday: weekdayZh(exDate),
          market: "a",
          targetId: f.code.replace(/\.(SH|SZ)$/i, ""),
          name: stockName,
          code: f.code,
          detail: `分红派息：每股 ${perShare} 元${dist.exDividendDate ? "" : "（预案公告）"}`,
          status: dist.exDividendDate ? "除权派息" : "董事会预案",
        });
      }
    }
  }

  for (const tk of GLOBAL_DIV_TICKERS) {
    try {
      const y = await fetchYahooSeries(tk.symbol, 2, true);
      for (const dv of y.dividends) {
        if (dv.date < "2025-05-01") continue;
        const isHk = tk.symbol.endsWith(".HK");
        const cleanUsId = tk.symbol;
        dividendEvents.push({
          id: `div-g-${tk.symbol}-${dv.date}`,
          date: dv.date,
          month: dv.date.slice(0, 7),
          day: dv.date.slice(8, 10),
          weekday: weekdayZh(dv.date),
          market: isHk ? "" : (["AAPL", "MSFT", "NVDA"].includes(cleanUsId) ? "us" : ""),
          targetId: ["AAPL", "MSFT", "NVDA"].includes(cleanUsId) ? cleanUsId : "",
          name: tk.name,
          code: tk.displayCode,
          detail: `分红派息：每股 ${dv.amount} ${tk.currency}`,
          status: "现金派息",
        });
      }
    } catch {
      // 忽略单只网络超时
    }
  }
  dividendEvents.sort((a, b) => a.date.localeCompare(b.date));

  // 构建港股打新日历（来自港交所招股与近期上市记录）
  const ipoEvents = [];
  for (const l of snap.hk?.listings || []) {
    const cleanName = String(l.name || "").replace(/-B|-W|-SW/g, "").trim();
    const code = String(l.code || "").toUpperCase();
    const rawId = code.replace(/\.HK$/i, "");
    const priceNote = l.offerPrice ? `发行价 ${String(l.offerPrice).replace(/\s+/g, "")}` : "招股日程跟进";
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(l.offerStart || ""))) {
      const dt = String(l.offerStart).slice(0, 10);
      ipoEvents.push({
        id: `ipo-start-${code}-${dt}`,
        date: dt,
        month: dt.slice(0, 7),
        day: dt.slice(8, 10),
        weekday: weekdayZh(dt),
        market: "hk",
        targetId: rawId,
        name: cleanName,
        code,
        detail: `开启申购 · ${priceNote}`,
        status: "申购开启",
      });
    }
    const endDt = String(l.offerDeadline || l.offerEnd || "").slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(endDt)) {
      ipoEvents.push({
        id: `ipo-end-${code}-${endDt}`,
        date: endDt,
        month: endDt.slice(0, 7),
        day: endDt.slice(8, 10),
        weekday: weekdayZh(endDt),
        market: "hk",
        targetId: rawId,
        name: cleanName,
        code,
        detail: `申购截止 · 一手本金 HK$${Math.round(Number(l.entryFee) || 0).toLocaleString("en-US")}`,
        status: "截止认购",
      });
    }
    const listDt = String(l.listingDate || "").slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(listDt)) {
      ipoEvents.push({
        id: `ipo-list-${code}-${listDt}`,
        date: listDt,
        month: listDt.slice(0, 7),
        day: listDt.slice(8, 10),
        weekday: weekdayZh(listDt),
        market: "hk",
        targetId: rawId,
        name: cleanName,
        code,
        detail: `港交所挂牌上市 · ${priceNote}`,
        status: "挂牌上市",
      });
    }
  }
  for (const h of (snap.hk?.history || []).slice(0, 20)) {
    const dt = String(h.listingDate || "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dt)) continue;
    const code = String(h.code || "").toUpperCase();
    const fd = Number(h.historicalReview?.firstDayChange);
    ipoEvents.push({
      id: `ipo-hist-${code}-${dt}`,
      date: dt,
      month: dt.slice(0, 7),
      day: dt.slice(8, 10),
      weekday: weekdayZh(dt),
      market: "hk",
      targetId: String(h.id || code.replace(/\.HK$/i, "")),
      name: String(h.name || "").replace(/-B|-W/g, ""),
      code,
      detail: `已挂牌上市 · 首日表现 ${Number.isFinite(fd) ? `${fd > 0 ? "+" : ""}${fd.toFixed(1)}%` : "已收盘"}`,
      status: "已上市",
    });
  }
  ipoEvents.sort((a, b) => a.date.localeCompare(b.date));

  const sse = byKey.get("sse");
  const szse = byKey.get("szse");
  const totalTurnoverYi = (Number(sse?.amountYi) || 0) + (Number(szse?.amountYi) || 0);

  // 同时采集 A股已公告但尚未实施的未来分红预案（董事会预案 / 股东大会决议通过）
  const upcomingDividends = [];
  for (const f of snap.aShare?.fundamentals || []) {
    const stockName = aQuoteNameMap.get(f.code) || f.name || f.code;
    for (const up of f.upcomingDividends || []) {
      const dt = String(up.exDividendDate || up.noticeDate || "").slice(0, 10);
      upcomingDividends.push({
        id: `up-a-${f.code}-${up.reportBasis || dt}`,
        date: dt || "待公告",
        month: /^\d{4}-\d{2}/.test(dt) ? dt.slice(0, 7) : new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 7),
        day: /^\d{4}-\d{2}-\d{2}$/.test(dt) ? dt.slice(8, 10) : "待定",
        weekday: /^\d{4}-\d{2}-\d{2}$/.test(dt) ? weekdayZh(dt) : up.progress,
        market: "a",
        targetId: f.code.replace(/\.(SH|SZ)$/i, ""),
        name: stockName,
        code: f.code,
        detail: `${up.progress}：${up.plan}`,
        status: up.progress,
        isUpcoming: true,
      });
    }
  }

  // 美联储官方公布的 FOMC 利率决议日程（唯一口径见 scripts/fomc-calendar.mjs）
  const todayCn = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
  const FOMC_DATES = upcomingFomc(todayCn, 3);

  const payload = {
    updatedAt: new Date().toISOString(),
    insight: buildMarketInsight(byKey),
    aShareTurnoverYi: totalTurnoverYi > 0 ? Number(totalTurnoverYi.toFixed(0)) : null,
    indices: Object.fromEntries(byKey.entries()),
    upcomingMacro: FOMC_DATES,
    calendar: {
      upcomingDividends,
      dividends: dividendEvents,
      ipos: ipoEvents,
    },
  };

  // 同步写入 live-snapshot.json，确保云函数 aurum-data 每日自动回源时一并下发最新指数与未来日历
  snap.globalMarkets = {
    updatedAt: payload.updatedAt,
    insight: payload.insight,
    aShareTurnoverYi: payload.aShareTurnoverYi,
    upcomingMacro: payload.upcomingMacro,
    indices: Object.fromEntries(
      Object.entries(payload.indices).map(([k, v]) => [
        k,
        {
          ...v,
          series: (v.series || []).slice(["spx", "ixic", "dji"].includes(k) ? -252 : -120),
        },
      ]),
    ),
    calendar: {
      upcomingDividends: payload.calendar.upcomingDividends,
      dividends: payload.calendar.dividends.slice(-60),
      ipos: payload.calendar.ipos.slice(-30),
    },
  };
  snap.revisionAt = new Date().toISOString();
  await writeFile(snapshotPath, `${JSON.stringify(snap, null, 2)}\n`, "utf8");

  await writeFile(outJsonPath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  // 小程序只读 live-snapshot.js 里的 globalMarkets，不再另存一份 60KB+ 的重复文件。
  await rm(outMiniPath, { force: true });
  return payload;
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isMain) {
  const res = await buildGlobalMarkets();
  const keys = Object.keys(res.indices);
  console.log(
    `全球市场与日历已同步：指数 ${keys.length} 个（${keys.map((k) => `${res.indices[k].shortName} ${res.indices[k].price}`).join(" · ")}），`
    + `分红事件 ${res.calendar.dividends.length} 条，打新事件 ${res.calendar.ipos.length} 条`,
  );
}
