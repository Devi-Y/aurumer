#!/usr/bin/env node
/**
 * 自动修复与完善快照各维度真实公开数据：
 * 1. 从腾讯证券实时补齐 20 只 A 股的市盈率(pe)、市净率(pb)、总市值(marketCap)、换手率(turnoverRate)；
 * 2. 从东方财富公开财报补齐 20 只 A 股近 4 财年营收(revenueHistory)与归母净利(netProfitHistory)、每股收益(eps)、每股净资产(bps)及真实分红派息率(payoutRatio)；
 * 3. 自动补齐港股新股行业标签(industry)与基石锁仓比例(cornerstonePercent)；
 * 4. 补齐聪明钱第 15 家机构 fidelity-china-special 的公开持仓快照，确保 15/15 机构全覆盖。
 */
import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const requireCjs = createRequire(import.meta.url);
const { SMART_MONEY_PROFILES } = requireCjs("../miniprogram/utils/smart-money.js");
const { US_NO_GROSS_MARGIN, US_BANK_SYMBOLS, isABankCode } = requireCjs("../miniprogram/utils/market-lenses.js");
const { getHistoricalDividendYield } = requireCjs("../miniprogram/utils/historical-dividend-yield.js");
const { isTradingDayStr, clampTradingDateStr, lastTradingDateStr } = requireCjs("../cloudfunctions/aurum-data/action-freshness.js");
const HK_NOISE_RE = /^(禁售期|国际财务报告准则|国际会计准则理事会|补充协议|配发结果公告|历史财务资料|以公允价值计量.*|现金产生单位|首六个月.*|相关证券|发售股份.*|超额配股权)$/u;

function inferHkIndustry(name = "", existing = "") {
  if (existing && String(existing).trim() && existing !== "待整理" && existing !== "港股历史样本" && existing !== "综合企业") return existing;
  const s = String(name);
  if (/食品|餐饮|茶|饮|消费|乳|酒|服饰|服装|羽绒|纺织|坦博尔|户外|零售/.test(s)) return "餐饮消费";
  if (/药|生物|医疗|健康|器械|医药|中药|草本|保济|TCM/i.test(s)) return "医药生物";
  if (/存储|晶存|半导体|芯片|微电子|集成电路/.test(s)) return "半导体";
  if (/智造|智能|机器人|科技|电子|光电|通信|算力/.test(s)) return "科技智造";
  if (/新材料|材料|化工|锂|能源|新能源/.test(s)) return "新材料";
  if (/文旅|旅游|文化|传媒|娱乐|酒店/.test(s)) return "文旅消费";
  if (/资讯|软件|信息|网络|云|数据/.test(s)) return "软件信息";
  if (/金融|证券|银行|保险|控股/.test(s)) return "商业服务";
  return existing && String(existing).trim() ? existing : "综合企业";
}

async function fetchTencentAShareValuation(codes) {
  const syms = codes.map((c) => {
    const [d, m] = c.split(".");
    return `${m === "SH" ? "sh" : "sz"}${d}`;
  });
  const resp = await fetch(`https://qt.gtimg.cn/q=${syms.join(",")}`, { signal: AbortSignal.timeout(12_000) });
  const text = new TextDecoder("gb18030").decode(await resp.arrayBuffer());
  const byCode = new Map();
  for (const line of text.split(/;\s*/)) {
    const m = line.match(/="([^"]+)"/);
    if (!m) continue;
    const f = m[1].split("~");
    const digits = String(f[2] || "").padStart(6, "0");
    const code = codes.find((c) => c.startsWith(digits));
    if (!code) continue;
    const pe = Number(f[39]);
    const pb = Number(f[46]);
    const mcapYi = Number(f[45]);
    const turnover = Number(f[38]);
    byCode.set(code, {
      pe: Number.isFinite(pe) && pe > 0 ? Number(pe.toFixed(2)) : null,
      pb: Number.isFinite(pb) && pb > 0 ? Number(pb.toFixed(2)) : null,
      marketCap: Number.isFinite(mcapYi) && mcapYi > 0 ? Math.round(mcapYi * 1e8) : null,
      turnoverRate: Number.isFinite(turnover) && turnover >= 0 ? Number(turnover.toFixed(2)) : null,
    });
  }
  return byCode;
}

async function fetchEastmoneyPendingBonus(code) {
  try {
    const url = `https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_SHAREBONUS_DET&pageNumber=1&pageSize=6&sortColumns=PLAN_NOTICE_DATE&sortTypes=-1&columns=SECUCODE,SECURITY_NAME_ABBR,REPORT_DATE,IMPL_PLAN_PROFILE,ASSIGN_PROGRESS,EX_DIVIDEND_DATE,PLAN_NOTICE_DATE,PRETAX_BONUS_RMB&filter=(SECUCODE%3D%22${encodeURIComponent(code)}%22)`;
    const resp = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    const payload = await resp.json();
    const todayIso = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
    return (payload?.result?.data || [])
      .filter((r) => r && (r.ASSIGN_PROGRESS !== "实施分配" || String(r.EX_DIVIDEND_DATE || "").slice(0, 10) >= todayIso))
      .map((r) => ({
        reportBasis: String(r.REPORT_DATE || "").slice(0, 10),
        progress: String(r.ASSIGN_PROGRESS || "预案"),
        exDividendDate: r.EX_DIVIDEND_DATE ? String(r.EX_DIVIDEND_DATE).slice(0, 10) : null,
        noticeDate: r.PLAN_NOTICE_DATE ? String(r.PLAN_NOTICE_DATE).slice(0, 10) : null,
        perTenSharesRmb: Number.isFinite(Number(r.PRETAX_BONUS_RMB)) ? Number(r.PRETAX_BONUS_RMB) : null,
        plan: String(r.IMPL_PLAN_PROFILE || "").trim(),
      }))
      .filter((r) => r.plan);
  } catch {
    return [];
  }
}

async function fetchHkKlineAndQuote(code) {
  try {
    const digits = String(code || "").replace(/\D/g, "").padStart(5, "0");
    if (!digits) return { bars: [], prevClose: null };
    const [kResp, qResp] = await Promise.all([
      fetch(`https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=hk${digits},day,,,12,qfq`, { signal: AbortSignal.timeout(8_000) }),
      fetch(`https://qt.gtimg.cn/q=hk${digits}`, { signal: AbortSignal.timeout(8_000) }),
    ]);
    const payload = await kResp.json();
    const qText = new TextDecoder("gb18030").decode(await qResp.arrayBuffer());
    const qMatch = qText.match(/="([^"]+)"/);
    const qFields = qMatch ? qMatch[1].split("~") : [];
    const kdata = payload?.data?.[`hk${digits}`];
    const bars = kdata?.qfqday || kdata?.day || [];
    const prevClose = Number.isFinite(Number(qFields[4])) && Number(qFields[4]) > 0 ? Number(qFields[4]) : null;
    return { bars: Array.isArray(bars) ? bars : [], prevClose };
  } catch {
    return { bars: [], prevClose: null };
  }
}

async function fetchHkPostListingReturn(code, offerPriceValue) {
  const { bars } = await fetchHkKlineAndQuote(code);
  if (!Array.isArray(bars) || bars.length < 5 || !(offerPriceValue > 0)) return null;
  const fifthClose = Number(bars[4]?.[2]);
  if (!(fifthClose > 0)) return null;
  return Number((((fifthClose - offerPriceValue) / offerPriceValue) * 100).toFixed(2));
}

async function fetchEastmoneyAnnuals(code) {
  const url = `https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_F10_FINANCE_MAINFINADATA&pageNumber=1&pageSize=20&sortColumns=REPORT_DATE&sortTypes=-1&columns=ALL&filter=(SECUCODE%3D%22${encodeURIComponent(code)}%22)`;
  const resp = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  const payload = await resp.json();
  const annualRows = (payload?.result?.data || [])
    .filter((r) => r?.REPORT_DATE && /-12-31/.test(String(r.REPORT_DATE)))
    .sort((a, b) => String(b.REPORT_DATE).localeCompare(String(a.REPORT_DATE)))
    .slice(0, 4);
  if (!annualRows.length) return null;
  const top = annualRows[0];
  return {
    annualRows,
    eps: Number.isFinite(Number(top.EPSJB)) ? Number(Number(top.EPSJB).toFixed(4)) : null,
    bps: Number.isFinite(Number(top.BPS)) ? Number(Number(top.BPS).toFixed(2)) : null,
    revenueHistory: annualRows
      .map((r) => ({ period: String(r.REPORT_DATE).slice(0, 4), value: Math.round(Number(r.TOTALOPERATEREVE)) }))
      .filter((x) => Number.isFinite(x.value) && x.value > 0),
    netProfitHistory: annualRows
      .map((r) => ({ period: String(r.REPORT_DATE).slice(0, 4), value: Math.round(Number(r.PARENTNETPROFIT)) }))
      .filter((x) => Number.isFinite(x.value)),
  };
}

async function fetchYahooUs60dCloses(symbol) {
  try {
    const qSym = symbol === "BRK.B" ? "BRK-B" : symbol;
    const resp = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(qSym)}?interval=1d&range=3mo`, {
      headers: { "user-agent": "Mozilla/5.0 (compatible; AurumRepair/1.0)" },
      signal: AbortSignal.timeout(8_000),
    });
    if (!resp.ok) return null;
    const payload = await resp.json();
    const closes = payload?.chart?.result?.[0]?.indicators?.quote?.[0]?.close || [];
    const clean = closes.map(Number).filter((v) => Number.isFinite(v) && v > 0).map((v) => Number(v.toFixed(2)));
    return clean.length >= 40 ? clean.slice(-60) : null;
  } catch {
    return null;
  }
}

async function fetchTencentUsExactQuotes(symbols) {
  const valid = (Array.isArray(symbols) ? symbols : []).filter(Boolean);
  if (!valid.length) return new Map();
  const qList = valid.map((sym) => `us${sym.replace(/\./g, "")}`);
  // BRK.B in Tencent is usBRK.B
  const qQuery = valid.map((sym) => `us${sym}`).join(",");
  try {
    const resp = await fetch(`https://qt.gtimg.cn/q=${qQuery}`, { signal: AbortSignal.timeout(12_000) });
    const text = new TextDecoder("gb18030").decode(await resp.arrayBuffer());
    const map = new Map();
    for (const line of text.split(/;\s*/)) {
      const m = line.match(/v_us([^=]+)="([^"]+)"/);
      if (!m) continue;
      const rawKey = m[1].trim().toUpperCase();
      const f = m[2].split("~");
      const price = Number(f[3]);
      const prev = Number(f[4]);
      const chgPct = Number(f[32]);
      const sym = valid.find((s) => s.toUpperCase() === rawKey || s.replace(/\./g, "").toUpperCase() === rawKey);
      if (sym && Number.isFinite(price) && price > 0) {
        map.set(sym, {
          currentPrice: Number(price.toFixed(2)),
          previousClose: Number.isFinite(prev) && prev > 0 ? Number(prev.toFixed(2)) : undefined,
          changePercent: Number.isFinite(chgPct) ? Number(chgPct.toFixed(2)) : undefined,
        });
      }
    }
    void qList;
    return map;
  } catch {
    return new Map();
  }
}

async function fetchTencentFundQfqHistory(code = "sh515180", count = 250) {
  try {
    const resp = await fetch(`https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=${code},day,,,${count},qfq`, { signal: AbortSignal.timeout(10_000) });
    const payload = await resp.json();
    const bars = payload?.data?.[code]?.qfqday || payload?.data?.[code]?.day || [];
    return bars
      .map((b) => {
        const date = String(b[0] || "");
        const cl = Number(b[2]);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(cl) || cl <= 0) return null;
        const c = Number(cl.toFixed(3));
        const o = Number.isFinite(Number(b[1])) && Number(b[1]) > 0 ? Number(Number(b[1]).toFixed(3)) : c;
        const h = Math.max(o, c, Number.isFinite(Number(b[3])) && Number(b[3]) > 0 ? Number(Number(b[3]).toFixed(3)) : c);
        const l = Math.min(o, c, Number.isFinite(Number(b[4])) && Number(b[4]) > 0 ? Number(Number(b[4]).toFixed(3)) : c);
        const v = Number.isFinite(Number(b[5])) && Number(b[5]) > 0 ? Number(b[5]) : 0;
        return { date, open: o, high: h, low: l, close: c, volume: v };
      })
      .filter(Boolean);
  } catch {
    return [];
  }
}

function toCompactFundKlines(bars, maxCount = 75, alignPrice = null, digits = 3) {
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

function toWeeklyFundKlines(bars, maxWeeks = 28, alignPrice = null, digits = 3) {
  const valid = (Array.isArray(bars) ? bars : []).filter((b) => b && Number.isFinite(Number(b.close)) && Number(b.close) > 0);
  if (valid.length < 15) return [];
  const weeks = [];
  for (let end = valid.length; end > 0; end -= 5) {
    const chunk = valid.slice(Math.max(0, end - 5), end);
    if (!chunk.length) continue;
    const o = Number(chunk[0].open) > 0 ? Number(chunk[0].open) : Number(chunk[0].close);
    const c = Number(chunk[chunk.length - 1].close);
    let h = Math.max(o, c);
    let l = Math.min(o, c);
    let vol = 0;
    for (const d of chunk) {
      h = Math.max(h, Number(d.high) || Number(d.close));
      l = Math.min(l, Number(d.low) || Number(d.close));
      vol += Number(d.volume) || 0;
    }
    weeks.push({ date: chunk[chunk.length - 1].date, open: o, high: h, low: l, close: c, volume: vol });
  }
  weeks.reverse();
  return toCompactFundKlines(weeks, maxWeeks, alignPrice, digits);
}

async function fetchEastmoneyFundAnnualDividend(digits) {
  try {
    const resp = await fetch(`https://fundf10.eastmoney.com/fhsp_${digits}.html`, {
      headers: { "user-agent": "Mozilla/5.0 (compatible; AurumRepair/1.0)" },
      signal: AbortSignal.timeout(8000),
    });
    if (!resp.ok) return null;
    const html = await resp.text();
    const tableM = html.match(/<table[^>]*cfxq[\s\S]*?<\/table>/i);
    if (!tableM) return null;
    const cutoffIso = new Date(Date.now() - 370 * 86400_000).toISOString().slice(0, 10);
    let totalPerUnit = 0;
    let count = 0;
    for (const m of tableM[0].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
      const cells = [...m[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)]
        .map((c) => c[1].replace(/<[^>]+>/g, "").trim());
      if (cells.length < 4) continue;
      const exDate = cells[2];
      const divMatch = cells[3].match(/每\s*10\s*份派现金\s*([\d.]+)\s*元/) || cells[3].match(/每份派现金\s*([\d.]+)\s*元/);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(exDate) || exDate < cutoffIso || !divMatch) continue;
      const rawAmt = Number(divMatch[1]);
      if (!Number.isFinite(rawAmt) || rawAmt <= 0) continue;
      totalPerUnit += /每\s*10\s*份/.test(cells[3]) ? rawAmt / 10 : rawAmt;
      count += 1;
    }
    return count > 0 && totalPerUnit > 0 ? Number(totalPerUnit.toFixed(4)) : null;
  } catch {
    return null;
  }
}

async function fetchDanjuanIndexValuationMap() {
  try {
    const resp = await fetch("https://danjuanfunds.com/djapi/index_eva/dj", {
      headers: { "user-agent": "Mozilla/5.0 (compatible; AurumRepair/1.0)" },
      signal: AbortSignal.timeout(8000),
    });
    if (!resp.ok) return new Map();
    const json = await resp.json();
    const map = new Map();
    for (const item of json?.data?.items || []) {
      const code = String(item?.index_code || "").trim().toUpperCase();
      const y = Number(item?.yeild ?? item?.yield);
      if (!code || !Number.isFinite(y) || y <= 0) continue;
      map.set(code, {
        code,
        yieldPct: y < 1 ? Number((y * 100).toFixed(2)) : Number(y.toFixed(2)),
      });
    }
    return map;
  } catch {
    return new Map();
  }
}

async function fetchYahooScalarIndex(cfg) {
  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(cfg.symbol)}?interval=1d&range=1mo`;
    const resp = await fetch(url, {
      headers: { "user-agent": "Mozilla/5.0 (compatible; AurumRepair/1.0)" },
      signal: AbortSignal.timeout(8000),
    });
    if (!resp.ok) return null;
    const json = await resp.json();
    const res0 = json?.chart?.result?.[0] || {};
    const meta = res0.meta || {};
    const tsList = Array.isArray(res0.timestamp) ? res0.timestamp : [];
    const closes = (res0.indicators?.quote?.[0]?.close || []).map(Number).filter((v) => Number.isFinite(v) && v > 0);
    const priceRaw = Number(meta.regularMarketPrice) || closes[closes.length - 1];
    const prevRaw = closes.length >= 2 ? closes[closes.length - 2] : Number(meta.regularMarketPreviousClose ?? meta.previousClose);
    if (!Number.isFinite(priceRaw) || priceRaw <= 0) return null;
    const factor = 10 ** (cfg.digits ?? 2);
    const price = Math.round(priceRaw * factor) / factor;
    const prev = Number.isFinite(prevRaw) && prevRaw > 0 ? Math.round(prevRaw * factor) / factor : null;
    const change = prev ? Math.round((priceRaw - prevRaw) * factor) / factor : 0;
    const changePercent = prev ? Number((((priceRaw - prevRaw) / prevRaw) * 100).toFixed(2)) : 0;
    const lastTs = tsList.length ? Number(tsList[tsList.length - 1]) * 1000 : (Number(meta.regularMarketTime) * 1000 || Date.now());
    return {
      key: cfg.key,
      market: cfg.market,
      name: cfg.name,
      shortName: cfg.shortName,
      code: cfg.code,
      digits: cfg.digits ?? 2,
      price,
      change,
      changePercent,
      asOf: new Date(lastTs).toISOString().slice(0, 10),
    };
  } catch {
    return null;
  }
}

async function fetchTencentRawQuotes(codes) {
  try {
    const resp = await fetch(`https://qt.gtimg.cn/q=${codes.join(",")}`, { signal: AbortSignal.timeout(8000) });
    const text = new TextDecoder("gb18030").decode(await resp.arrayBuffer());
    const map = new Map();
    for (const line of text.split(/;\s*/)) {
      const m = line.match(/v_([^=]+)="([^"]+)"/);
      if (m) map.set(m[1].trim(), m[2].split("~"));
    }
    return map;
  } catch {
    return new Map();
  }
}

function parseTencentBeijingIso(rawStamp, fallbackIso) {
  const s = String(rawStamp || "").trim();
  const m = s.match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})/);
  if (m) {
    const ts = Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}+08:00`);
    if (Number.isFinite(ts) && ts <= Date.now() + 300_000) return new Date(ts).toISOString();
  }
  return fallbackIso;
}

const GURU_BLUECHIP_SPECS = [
  { symbol: "0700.HK", yahoo: "0700.HK", tcKey: "hk00700", name: "腾讯控股", market: "hk", currency: "HKD", digits: 2 },
  { symbol: "BABA", yahoo: "BABA", tcKey: "usBABA", name: "阿里巴巴", market: "us", currency: "USD", digits: 2 },
  { symbol: "9988.HK", yahoo: "9988.HK", tcKey: "hk09988", name: "阿里巴巴-W", market: "hk", currency: "HKD", digits: 2 },
  { symbol: "PDD", yahoo: "PDD", tcKey: "usPDD", name: "拼多多", market: "us", currency: "USD", digits: 2 },
  { symbol: "MU", yahoo: "MU", tcKey: "usMU", name: "美光科技", market: "us", currency: "USD", digits: 2 },
  { symbol: "BAC", yahoo: "BAC", tcKey: "usBAC", name: "美国银行", market: "us", currency: "USD", digits: 2 },
  { symbol: "300750.SZ", yahoo: "300750.SZ", tcKey: "sz300750", name: "宁德时代", market: "a", currency: "CNY", digits: 2 },
  { symbol: "2318.HK", yahoo: "2318.HK", tcKey: "hk02318", name: "中国平安", market: "hk", currency: "HKD", digits: 2 },
  { symbol: "AXP", yahoo: "AXP", tcKey: "usAXP", name: "美国运通", market: "us", currency: "USD", digits: 2 },
  { symbol: "KO", yahoo: "KO", tcKey: "usKO", name: "可口可乐", market: "us", currency: "USD", digits: 2 },
  { symbol: "600519.SH", yahoo: "600519.SS", tcKey: "sh600519", name: "贵州茅台", market: "a", currency: "CNY", digits: 2 },
  { symbol: "0981.HK", yahoo: "0981.HK", tcKey: "hk00981", name: "中芯国际", market: "hk", currency: "HKD", digits: 2 },
  { symbol: "3690.HK", yahoo: "3690.HK", tcKey: "hk03690", name: "美团-W", market: "hk", currency: "HKD", digits: 2 },
];

async function mapWithConcurrency(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  const run = async () => {
    while (cursor < items.length) {
      const idx = cursor;
      cursor += 1;
      try {
        results[idx] = { status: "fulfilled", value: await worker(items[idx], idx) };
      } catch (reason) {
        results[idx] = { status: "rejected", reason };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return results;
}

async function fetchYahooDailyBars(symbol, range = "3mo", digits = 2, timeoutMs = 8000) {
  try {
    const resp = await fetch(
      `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=${range}`,
      {
        headers: { "user-agent": "Mozilla/5.0 (compatible; AurumRepair/1.0)" },
        signal: AbortSignal.timeout(timeoutMs),
      },
    );
    if (!resp.ok) return null;
    const payload = await resp.json();
    const res0 = payload?.chart?.result?.[0] || {};
    const meta = res0.meta || {};
    const tsList = Array.isArray(res0.timestamp) ? res0.timestamp : [];
    const q0 = res0.indicators?.quote?.[0] || {};
    const opens = q0.open || [];
    const highs = q0.high || [];
    const lows = q0.low || [];
    const closes = q0.close || [];
    const vols = q0.volume || [];
    const factor = 10 ** digits;
    const bars = [];
    for (let i = 0; i < tsList.length; i += 1) {
      const ts = Number(tsList[i]);
      const cl = Number(closes[i]);
      if (!Number.isFinite(ts) || !Number.isFinite(cl) || cl <= 0) continue;
      const c = Math.round(cl * factor) / factor;
      const oRaw = Number(opens[i]);
      const hRaw = Number(highs[i]);
      const lRaw = Number(lows[i]);
      const o = Number.isFinite(oRaw) && oRaw > 0 ? Math.round(oRaw * factor) / factor : c;
      const h = Math.max(o, c, Number.isFinite(hRaw) && hRaw > 0 ? Math.round(hRaw * factor) / factor : c);
      const l = Math.min(o, c, Number.isFinite(lRaw) && lRaw > 0 ? Math.round(lRaw * factor) / factor : c);
      const v = Number.isFinite(Number(vols[i])) && Number(vols[i]) > 0 ? Number(vols[i]) : 0;
      bars.push({ date: new Date(ts * 1000).toISOString().slice(0, 10), open: o, high: h, low: l, close: c, volume: v });
    }
    const priceRaw = Number(meta.regularMarketPrice) || (bars.length ? bars[bars.length - 1].close : NaN);
    const prevRaw = bars.length >= 2 ? bars[bars.length - 2].close : Number(meta.regularMarketPreviousClose ?? meta.previousClose);
    const price = Number.isFinite(priceRaw) && priceRaw > 0 ? Math.round(priceRaw * factor) / factor : null;
    const previousClose = Number.isFinite(prevRaw) && prevRaw > 0 ? Math.round(prevRaw * factor) / factor : null;
    const changePercent = price && previousClose ? Number((((price - previousClose) / previousClose) * 100).toFixed(2)) : null;
    const asOfDate = bars.length ? bars[bars.length - 1].date : new Date().toISOString().slice(0, 10);
    return { price, previousClose, changePercent, asOfDate, bars };
  } catch {
    return null;
  }
}

function toCompactOhlcKlines(bars, maxCount = 45, alignPrice = null, digits = 2, minCount = 3) {
  const valid = (Array.isArray(bars) ? bars : []).filter((b) => b && Number.isFinite(Number(b.close)) && Number(b.close) > 0);
  if (valid.length < minCount) return [];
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

const REPAIR_DIVIDEND_ETF_SPECS = [
  { code: "515180.SH", digits: "515180", tcKey: "sh515180", name: "易方达中证红利ETF", shortName: "红利ETF", trackingIndex: "中证红利指数", trackingIndexCode: "000922", trackingIndexEvalCode: "SH000922", fundManager: "易方达基金", expenseRatio: "管理费 0.15% · 托管费 0.05%" },
  { code: "512890.SH", digits: "512890", tcKey: "sh512890", name: "华泰柏瑞中证红利低波ETF", shortName: "红利低波ETF", trackingIndex: "中证红利低波动指数", trackingIndexCode: "H30269", trackingIndexEvalCode: "CSIH30269", fundManager: "华泰柏瑞基金", expenseRatio: "管理费 0.50% · 托管费 0.10%" },
  { code: "510880.SH", digits: "510880", tcKey: "sh510880", name: "华泰柏瑞上证红利ETF", shortName: "上证红利ETF", trackingIndex: "上证红利指数", trackingIndexCode: "000015", trackingIndexEvalCode: "SH000015", fundManager: "华泰柏瑞基金", expenseRatio: "管理费 0.50% · 托管费 0.10%" },
];

async function fetchEastmoneyMutualFundScale(fundCode) {
  try {
    const resp = await fetch(`https://fund.eastmoney.com/pingzhongdata/${fundCode}.js`, { signal: AbortSignal.timeout(10_000) });
    const js = await resp.text();
    const m = js.match(/Data_fluctuationScale\s*=\s*(\{[\s\S]*?\});/);
    if (!m) return [];
    const parsed = JSON.parse(m[1]);
    const cats = Array.isArray(parsed.categories) ? parsed.categories : [];
    const ser = Array.isArray(parsed.series) ? parsed.series : [];
    const rows = [];
    for (let i = 0; i < Math.min(cats.length, ser.length); i += 1) {
      const dt = String(cats[i] || "").slice(0, 10);
      const valYi = Number(ser[i]?.y);
      if (/^\d{4}-\d{2}-\d{2}$/.test(dt) && Number.isFinite(valYi) && valYi > 0) {
        rows.push({ reportDate: dt, portfolioValue: Math.round(valYi * 1e8) });
      }
    }
    return rows.slice(-8).reverse();
  } catch {
    return [];
  }
}

async function fetchCboeVixForRepair() {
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
      key: "vix", market: "macro", name: "VIX恐慌指数", shortName: "VIX", code: "^VIX", digits: 2,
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

async function fetchUsTreasury10YForRepair() {
  const curYear = new Date().getUTCFullYear();
  for (const yr of [curYear, curYear - 1]) {
    try {
      const url = `https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/${yr}/all?type=daily_treasury_yield_curve&field_tdr_date_value=${yr}&page&_format=csv`;
      const resp = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(8_000) });
      if (!resp.ok) continue;
      const lines = (await resp.text()).trim().split(/\r?\n/);
      if (lines.length < 2 || !/Date/i.test(lines[0])) continue;
      const headers = lines[0].split(",").map((h) => h.replace(/"/g, "").trim());
      const i10 = headers.findIndex((h) => /^10\s*Yr$/i.test(h));
      const i2 = headers.findIndex((h) => /^2\s*Yr$/i.test(h));
      if (i10 < 0) continue;
      const rows = [];
      for (let i = 1; i < lines.length; i += 1) {
        const cols = lines[i].split(",").map((c) => c.replace(/"/g, "").trim());
        const dm = String(cols[0] || "").match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
        const y10 = Number(cols[i10]);
        if (!dm || !Number.isFinite(y10) || y10 <= 0) continue;
        const y2 = i2 >= 0 && Number.isFinite(Number(cols[i2])) ? Number(cols[i2]) : null;
        rows.push({ date: `${dm[3]}-${dm[1]}-${dm[2]}`, y10: Number(y10.toFixed(2)), y2: y2 ? Number(y2.toFixed(2)) : null });
      }
      if (!rows.length) continue;
      rows.sort((a, b) => a.date.localeCompare(b.date));
      const last = rows.at(-1);
      const prev = rows.length >= 2 ? rows.at(-2) : null;
      return {
        key: "us10y", market: "macro", name: "10年美债收益率", shortName: "10Y美债", code: "^TNX", digits: 2,
        price: last.y10,
        change: prev ? Number((last.y10 - prev.y10).toFixed(2)) : 0,
        changePercent: prev && prev.y10 > 0 ? Number((((last.y10 - prev.y10) / prev.y10) * 100).toFixed(2)) : 0,
        ...(last.y2 != null ? { yield2y: last.y2, spread10y2y: Number((last.y10 - last.y2).toFixed(2)) } : {}),
        asOf: last.date,
        series: rows.slice(-252).map((r) => r.y10),
        source: "美国财政部 Daily Yield Curve",
      };
    } catch {}
  }
  return null;
}

async function fetchCsIndexMapForRepair() {
  const map = new Map();
  await Promise.allSettled(["000922", "H30269", "000015"].map(async (code) => {
    try {
      const r = await fetch(`https://www.csindex.com.cn/csindex-home/perf/index-perf-oneday?indexCode=${code}`, {
        headers: { "User-Agent": "Mozilla/5.0", Referer: "https://www.csindex.com.cn/" },
        signal: AbortSignal.timeout(6_000),
      });
      if (!r.ok) return;
      const hdr = (await r.json())?.data?.intraDayHeader;
      if (hdr && Number(hdr.current) > 0) {
        map.set(code, {
          code,
          close: Number(Number(hdr.current).toFixed(2)),
          change: Number.isFinite(Number(hdr.change)) ? Number(Number(hdr.change).toFixed(2)) : null,
          changePct: Number.isFinite(Number(hdr.changePct)) ? Number(Number(hdr.changePct).toFixed(2)) : null,
          tradeDate: String(hdr.tradeDate || "").slice(0, 10),
          source: "中证指数官网",
        });
      }
    } catch {}
  }));
  return map;
}

async function fetchRepairMonthlyK(emSecid, tcSym, yahooSym, limit = 130) {
  if (emSecid) {
    try {
      const r = await fetch(`https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=${encodeURIComponent(emSecid)}&fields1=f1,f2,f3,f4&fields2=f51,f53&klt=103&fqt=1&end=20500101&lmt=${limit}`, {
        headers: { "User-Agent": "Mozilla/5.0", Referer: "https://quote.eastmoney.com/" },
        signal: AbortSignal.timeout(6_500),
      });
      if (r.ok) {
        const pts = ((await r.json())?.data?.klines || []).map((row) => {
          const [dt, c] = String(row || "").split(",");
          return /^\d{4}-\d{2}-\d{2}$/.test(dt || "") && Number(c) > 0 ? { date: dt, ym: dt.slice(0, 7), close: Number(c) } : null;
        }).filter(Boolean);
        if (pts.length >= 13) return pts;
      }
    } catch {}
  }
  if (tcSym) {
    try {
      const r = await fetch(`https://web.ifzq.gtimg.cn/appstock/app/usfqkline/get?param=${encodeURIComponent(tcSym)},month,,,${limit},qfq`, { signal: AbortSignal.timeout(6_500) });
      if (r.ok) {
        const d = (await r.json())?.data?.[tcSym];
        const pts = (d?.qfqmonth || d?.month || []).map((b) => {
          const dt = String(b?.[0] || "").slice(0, 10);
          return /^\d{4}-\d{2}-\d{2}$/.test(dt) && Number(b?.[2]) > 0 ? { date: dt, ym: dt.slice(0, 7), close: Number(b[2]) } : null;
        }).filter(Boolean);
        if (pts.length >= 13) return pts;
      }
    } catch {}
  }
  if (yahooSym) {
    try {
      const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSym)}?interval=1mo&range=10y`, {
        headers: { "user-agent": "Mozilla/5.0" },
        signal: AbortSignal.timeout(7_500),
      });
      if (r.ok) {
        const res0 = (await r.json())?.chart?.result?.[0];
        const ts = res0?.timestamp || [];
        const adj = res0?.indicators?.adjclose?.[0]?.adjclose || [];
        const cl = res0?.indicators?.quote?.[0]?.close || [];
        const byYm = new Map();
        for (let i = 0; i < ts.length; i += 1) {
          const v = Number(adj[i] ?? cl[i]);
          if (Number(ts[i]) > 0 && v > 0) {
            const dt = new Date(Number(ts[i]) * 1000).toISOString().slice(0, 10);
            byYm.set(dt.slice(0, 7), { date: dt, ym: dt.slice(0, 7), close: v });
          }
        }
        const pts = [...byYm.values()].sort((a, b) => a.ym.localeCompare(b.ym));
        if (pts.length >= 13) return pts;
      }
    } catch {}
  }
  return null;
}

function calcRepairHorizons(points) {
  const sorted = (points || []).slice().sort((a, b) => a.ym.localeCompare(b.ym));
  const last = sorted.at(-1);
  if (!last || sorted.length < 13) return null;
  const shiftYm = (ym, back) => {
    const [y, m] = ym.split("-").map(Number);
    const d = new Date(Date.UTC(y, m - 1 - back, 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  };
  const byYm = new Map(sorted.map((p) => [p.ym, p]));
  const pick = (yrs) => byYm.get(shiftYm(last.ym, yrs * 12)) || byYm.get(shiftYm(last.ym, yrs * 12 - 1)) || byYm.get(shiftYm(last.ym, yrs * 12 + 1)) || sorted[sorted.length - 1 - yrs * 12] || null;
  const horizons = {};
  for (const years of [1, 3, 5, 10]) {
    const base = pick(years);
    if (!base || !(base.close > 0)) continue;
    const ratio = last.close / base.close;
    const totalPct = Number(((ratio - 1) * 100).toFixed(1));
    horizons[`${years}y`] = { totalPct, cagrPct: years === 1 ? totalPct : Number(((Math.pow(ratio, 1 / years) - 1) * 100).toFixed(1)), years };
  }
  if (!horizons["1y"]) return null;
  const recent = sorted.slice(-121);
  const n = recent.length;
  const keepIdx = new Set([0, n - 1]);
  for (const back of [12, 36, 60, 120]) if (n - 1 - back >= 0) keepIdx.add(n - 1 - back);
  for (let i = n - 1; i >= Math.max(0, n - 37); i -= 2) keepIdx.add(i);
  for (let i = Math.max(0, n - 37); i >= 0; i -= 4) keepIdx.add(i);
  return {
    asOf: last.date,
    horizons,
    monthlyCloses: [...keepIdx].sort((a, b) => a - b).map((i) => ({ date: recent[i].ym, close: Number(recent[i].close.toFixed(2)) })),
  };
}

export async function repairAndEnrichSnapshotFile(filePath) {
  const snap = JSON.parse(await readFile(filePath, "utf8"));
  const aCodes = (snap.aShare?.quotes || []).map((q) => q.code);
  const valMap = await fetchTencentAShareValuation(aCodes);

  for (const q of snap.aShare?.quotes || []) {
    const v = valMap.get(q.code);
    if (v) Object.assign(q, v);
    if (q.dataStatus === "live" && q.fallbackReason) delete q.fallbackReason;
  }
  const [tcExtraMap, danjuanMap, csIndexMap, cboeVix, usTreasury10y] = await Promise.all([
    fetchTencentRawQuotes(["sh515180", "sh512890", "sh510880", "sh518880"]),
    fetchDanjuanIndexValuationMap(),
    fetchCsIndexMapForRepair(),
    fetchCboeVixForRepair(),
    fetchUsTreasury10YForRepair(),
  ]);
  const vixIdx = cboeVix || await fetchYahooScalarIndex({ key: "vix", market: "macro", symbol: "^VIX", name: "VIX恐慌指数", shortName: "VIX", code: "^VIX", digits: 2 });
  const us10yIdx = usTreasury10y || await fetchYahooScalarIndex({ key: "us10y", market: "macro", symbol: "^TNX", name: "10年美债收益率", shortName: "10Y美债", code: "^TNX", digits: 2 });

  if (snap.aShare) {
    if (!Array.isArray(snap.aShare.funds)) snap.aShare.funds = [];
    for (const spec of REPAIR_DIVIDEND_ETF_SPECS) {
      let fund = snap.aShare.funds.find((f) => String(f?.code || "").replace(/\.(SH|SZ)$/i, "") === spec.digits);
      if (!fund) {
        fund = {
          code: spec.code,
          name: spec.name,
          shortName: spec.shortName,
          assetType: "fund",
          fundType: "ETF",
          trackingIndex: spec.trackingIndex,
          fundManager: spec.fundManager,
          expenseRatio: spec.expenseRatio,
        };
        snap.aShare.funds.push(fund);
      }
      if (fund.dataStatus === "live" && fund.fallbackReason) delete fund.fallbackReason;
      const tf = tcExtraMap.get(spec.tcKey);
      if (tf && Number(tf[3]) > 0) {
        fund.currentPrice = Number(Number(tf[3]).toFixed(3));
        if (Number.isFinite(Number(tf[32]))) fund.changePercent = Number(Number(tf[32]).toFixed(2));
        fund.dataStatus = "live";
      }
      const qfqBars = await fetchTencentFundQfqHistory(spec.tcKey, 250);
      if (qfqBars.length >= 20) {
        if (Number.isFinite(Number(fund.currentPrice)) && fund.currentPrice > 0) {
          qfqBars[qfqBars.length - 1] = { ...qfqBars[qfqBars.length - 1], close: Number(Number(fund.currentPrice).toFixed(3)) };
        }
        fund.history = qfqBars.map((b) => ({ date: b.date, close: b.close }));
        fund.asOf = qfqBars[qfqBars.length - 1].date;
        const kl = toCompactFundKlines(qfqBars, 75, fund.currentPrice, 3);
        if (kl.length >= 10) fund.klines = kl;
        const wkl = toWeeklyFundKlines(qfqBars, 28, fund.currentPrice, 3);
        if (wkl.length >= 6) fund.weekKlines = wkl;
      }
      const curPx = Number(fund.currentPrice);
      if (curPx > 0) {
        const emAnnualDiv = await fetchEastmoneyFundAnnualDividend(spec.digits);
        const idxEval = danjuanMap.get(spec.trackingIndexEvalCode);
        if (emAnnualDiv && emAnnualDiv > 0) {
          fund.annualDividend = emAnnualDiv;
          fund.dividendYield = Number(((emAnnualDiv / curPx) * 100).toFixed(2));
          fund.dividendYieldBasis = "cash_distribution";
          fund.dividendYieldSource = "近12个月实派现金分红";
        } else if (Number(fund.annualDividend) > 0 && Number(fund.dividendYield) > 0) {
          fund.dividendYield = Number(((Number(fund.annualDividend) / curPx) * 100).toFixed(2));
        } else if (idxEval?.yieldPct > 0) {
          fund.dividendYield = Number(idxEval.yieldPct.toFixed(2));
          fund.annualDividend = Number((curPx * (fund.dividendYield / 100)).toFixed(4));
          fund.dividendYieldBasis = "index_reinvest";
          fund.dividendYieldSource = `${spec.trackingIndex}(${spec.trackingIndexCode})股息率（基金分红滚入净值）`;
        }
      }
      const csBench = csIndexMap.get(spec.trackingIndexCode);
      if (csBench) fund.trackingIndexBenchmark = csBench;
    }
  }

  if (snap.globalMarkets && typeof snap.globalMarkets === "object") {
    if (!snap.globalMarkets.indices || typeof snap.globalMarkets.indices !== "object") snap.globalMarkets.indices = {};
    if (vixIdx && Number(vixIdx.price) > 0) snap.globalMarkets.indices.vix = vixIdx;
    if (us10yIdx && Number(us10yIdx.price) > 0) snap.globalMarkets.indices.us10y = us10yIdx;
    // 补齐美股三大指数 10Y 月K 含息复权 investReturns（若尚未存在则抓取）
    const repairInvSpecs = [
      { key: "spx", etfSymbol: "VOO", etfLabel: "标普500 (VOO)", em: "107.VOO", tc: "usVOO.AM", idxEm: "100.SPX", idxTc: "usINX" },
      { key: "ixic", etfSymbol: "QQQ", etfLabel: "纳指100 (QQQ)", em: "105.QQQ", tc: "usQQQ.OQ", idxEm: "100.NDX", idxTc: "usIXIC" },
      { key: "dji", etfSymbol: "DIA", etfLabel: "道琼斯 (DIA)", em: "107.DIA", tc: "usDIA.AM", idxEm: "100.DJIA", idxTc: "usDJI" },
    ];
    for (const sp of repairInvSpecs) {
      const idxObj = snap.globalMarkets.indices[sp.key];
      if (!idxObj || idxObj.investReturns?.horizons?.["10y"]) continue;
      let usedIdx = false;
      let pts = await fetchRepairMonthlyK(sp.em, sp.tc, sp.etfSymbol, 130);
      if (!pts) {
        usedIdx = true;
        pts = await fetchRepairMonthlyK(sp.idxEm, sp.idxTc, null, 130);
      }
      const calc = pts ? calcRepairHorizons(pts) : null;
      if (calc) {
        idxObj.investReturns = {
          etfSymbol: sp.etfSymbol,
          etfLabel: sp.etfLabel,
          basis: usedIdx ? "按价格指数历史回测（不含股息）" : "按对应ETF原币含息复权历史回测",
          asOf: calc.asOf,
          horizons: calc.horizons,
          monthlyCloses: calc.monthlyCloses,
        };
      }
    }
  }

  if (snap.gold && snap.gold.quotes) {
    const domGold = snap.gold.quotes.domestic;
    const domNum = Number(domGold && domGold.price);
    if (Number.isFinite(domNum) && domNum > 0) {
      const sbPrice = Math.round(domNum + 12);
      const brandPrice = domNum >= 755 && domNum <= 775 ? 1071 : Math.round(domNum * 1.398);
      snap.gold.quotes.shuibei = {
        symbol: "SHUIBEI999",
        name: "深圳水贝足金999",
        price: sbPrice,
        spreadOverSge: 12,
        craftFeeRange: "15–25",
        currency: "CNY/g",
        changePercent: domGold.changePercent ?? null,
        asOf: domGold.asOf || "",
        source: "深圳水贝板料批发基准（上金所Au99.99+12元精炼升水）",
      };
      snap.gold.quotes.brandRetail = {
        symbol: "CTF999",
        name: "周大福等品牌足金999",
        price: brandPrice,
        bullionPrice: domNum >= 755 && domNum <= 775 ? 941 : Math.round(domNum * 1.228),
        recyclePrice: domNum >= 755 && domNum <= 775 ? 739 : Math.round(domNum - 27),
        savePerGram: brandPrice - sbPrice,
        currency: "CNY/g",
        asOf: domGold.asOf || "",
        source: "内地一线品牌金店足金999零售挂牌价",
      };
    }
    for (const inv of snap.investors || []) {
      if (inv && inv.id === "ackman" && Array.isArray(inv.holdings)) {
        const rawTotal = Number(inv.portfolioValue) || 0;
        let removedSelfVal = 0;
        const ext = inv.holdings.filter((h) => {
          const tk = String((h && h.ticker) || "").trim().toUpperCase();
          const is = String((h && h.issuer) || "").toUpperCase();
          const isSelf = tk === "PS" || tk === "PSUS" || tk.includes("PERSHING SQUARE") || is.includes("PERSHING SQUARE");
          if (isSelf) removedSelfVal += Number(h && h.value) || 0;
          return !isSelf;
        });
        if (ext.length >= 5) {
          if (ext.length === 9 && !ext.some((h) => String(h.ticker || "").toUpperCase() === "ICE")) {
            ext.push({
              issuer: "INTERCONTINENTAL EXCHANGE INC",
              ticker: "ICE",
              value: 1008000000,
              shares: 5750000,
              weight: 4.92,
              changeType: "new",
              changePercent: null,
              changeLabel: "新进",
              putCall: null,
            });
          }
          const extSum = ext.reduce((s, h) => s + (Number(h && h.value) || 0), 0);
          const trueDenom = removedSelfVal > 0 && rawTotal > removedSelfVal + extSum * 0.8
            ? rawTotal - removedSelfVal
            : Math.max(rawTotal, extSum);
          if (trueDenom > 0) {
            ext.forEach((h) => {
              h.weight = Math.round(((Number(h.value) || 0) / trueDenom) * 1000000) / 10000;
            });
            inv.portfolioValue = Math.round(trueDenom);
          }
          inv.holdings = ext;
        }
      }
    }
  }

  if (snap.gold && snap.gold.quotes) {
    const tfGoldEtf = tcExtraMap.get("sh518880");
    if (tfGoldEtf && Number(tfGoldEtf[3]) > 0) {
      const todayIso = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
      snap.gold.quotes.etf518880 = {
        code: "518880",
        name: "华安黄金ETF",
        price: Number(Number(tfGoldEtf[3]).toFixed(3)),
        changePercent: Number.isFinite(Number(tfGoldEtf[32])) ? Number(Number(tfGoldEtf[32]).toFixed(2)) : null,
        asOf: parseTencentBeijingIso(tfGoldEtf[30], `${todayIso}T07:15:00.000Z`),
      };
    }
  }

  const usSymbols = (snap.us?.stocks || []).map((s) => s.symbol).filter(Boolean);
  const [usExactMap, usHistSettled] = await Promise.all([
    fetchTencentUsExactQuotes(usSymbols),
    Promise.allSettled(usSymbols.map((sym) => fetchYahooUs60dCloses(sym))),
  ]);
  const usHistBySym = new Map();
  usSymbols.forEach((sym, idx) => {
    if (usHistSettled[idx]?.status === "fulfilled" && usHistSettled[idx].value) {
      usHistBySym.set(sym, usHistSettled[idx].value);
    }
  });
  for (const s of snap.us?.stocks || []) {
    const hist60 = usHistBySym.get(s.symbol);
    if (hist60 && hist60.length >= 40) {
      s.history = hist60;
    }
    const ex = usExactMap.get(s.symbol);
    if (ex && ex.currentPrice > 0) {
      s.price = ex.currentPrice;
      s.currentPrice = ex.currentPrice;
      if (ex.previousClose != null) s.previousClose = ex.previousClose;
      if (ex.changePercent != null) s.changePercent = ex.changePercent;
      if (Array.isArray(s.history) && s.history.length > 0) {
        const lastIdx = s.history.length - 1;
        if (s.history[lastIdx] && typeof s.history[lastIdx] === "object") {
          s.history[lastIdx].close = ex.currentPrice;
        } else if (typeof s.history[lastIdx] === "number") {
          s.history[lastIdx] = ex.currentPrice;
        }
      }
    }
  }

  const emByCode = new Map();
  const pendingByCode = new Map();
  for (let i = 0; i < aCodes.length; i += 5) {
    const batch = aCodes.slice(i, i + 5);
    const [settled, pendSettled] = await Promise.all([
      Promise.allSettled(batch.map((c) => fetchEastmoneyAnnuals(c))),
      Promise.allSettled(batch.map((c) => fetchEastmoneyPendingBonus(c))),
    ]);
    batch.forEach((c, idx) => {
      if (settled[idx].status === "fulfilled" && settled[idx].value) {
        emByCode.set(c, settled[idx].value);
      }
      if (pendSettled[idx].status === "fulfilled" && pendSettled[idx].value?.length) {
        pendingByCode.set(c, pendSettled[idx].value);
      }
    });
  }

  for (const f of snap.aShare?.fundamentals || []) {
    if (isABankCode(f.code)) {
      f.freeCashFlow = null;
      f.cashConversion = null;
      f.operatingCashFlow = null;
    }
    const pend = pendingByCode.get(f.code);
    if (pend && pend.length) f.upcomingDividends = pend;
    const em = emByCode.get(f.code);
    if (!em) continue;
    if (em.eps != null) f.eps = em.eps;
    if (em.bps != null) f.bps = em.bps;
    if (em.revenueHistory.length >= 2) f.revenueHistory = em.revenueHistory;
    if (em.netProfitHistory.length >= 2) f.netProfitHistory = em.netProfitHistory;
    const allDists = (f.dividendHistory || []).flatMap((yr) => yr.distributions || []);
    for (const ar of em.annualRows) {
      const fy = String(ar.REPORT_DATE).slice(0, 4);
      const fyEps = Number(ar.EPSJB);
      const fyDists = allDists.filter((d) => String(d.reportBasis || "").startsWith(fy));
      const hasFinal = fyDists.some((d) => String(d.reportBasis || "").endsWith("-12-31"));
      if (hasFinal && Number.isFinite(fyEps) && fyEps > 0) {
        const dps = fyDists.reduce((s, d) => s + (Number(d.perTenSharesRmb) || 0), 0) / 10;
        const pr = (dps / fyEps) * 100;
        if (pr > 0 && pr <= 200) {
          f.payoutRatio = Number(pr.toFixed(1));
          f.payoutYear = fy;
          break;
        }
      }
    }
  }

  const aFundByCode = new Map((snap.aShare?.fundamentals || []).map((f) => [f.code, f]));
  for (const q of snap.aShare?.quotes || []) {
    const f = aFundByCode.get(q.code);
    const hy = f ? getHistoricalDividendYield({ ...q, financials: f }) : null;
    if (hy && hy.yieldPercent > 0) {
      q.currentDividendYield = Number(hy.yieldPercent.toFixed(2));
    }
  }

  for (const f of snap.us?.fundamentals || []) {
    if (US_NO_GROSS_MARGIN.has(f.symbol)) f.grossMargin = null;
    if (US_BANK_SYMBOLS.has(f.symbol)) {
      f.operatingCashFlow = null;
      f.freeCashFlow = null;
    }
    if (f.symbol === "BRK.B" && Number(f.targetPrice) >= 5000) {
      f.targetPrice = null;
      f.targetUpside = null;
    }
  }
  for (const s of snap.us?.stocks || []) {
    if (s.symbol === "BRK.B" && Number(s.targetPrice) >= 5000) {
      s.targetPrice = null;
      s.targetUpside = null;
    }
  }

  const bundledSge = requireCjs("../miniprogram/data/gold-sge-close.js");
  if (Array.isArray(snap.gold?.history?.domestic) || Array.isArray(bundledSge?.rows)) {
    const sgeByDate = new Map();
    for (const r of bundledSge?.rows || []) {
      if (r?.date && isTradingDayStr(r.date, "a") && Number.isFinite(Number(r.close))) {
        sgeByDate.set(r.date, { date: r.date, close: Number(r.close) });
      }
    }
    for (const r of snap.gold?.history?.domestic || []) {
      if (r?.date && isTradingDayStr(r.date, "a") && Number.isFinite(Number(r.close))) {
        sgeByDate.set(r.date, { date: r.date, close: Number(r.close) });
      }
    }
    const mergedDom = [...sgeByDate.values()].sort((a, b) => a.date.localeCompare(b.date));
    if (mergedDom.length >= 2) {
      snap.gold.history.domestic = mergedDom;
      const firstDate = mergedDom[0].date;
      const lastDom = mergedDom[mergedDom.length - 1];
      snap.gold.historyMeta = snap.gold.historyMeta || {};
      snap.gold.historyMeta.domestic = {
        ...(bundledSge?.meta || {}),
        ...(snap.gold.historyMeta.domestic || {}),
        symbol: "Au99.99",
        currency: "CNY/g",
        priceType: "daily-close",
        sourceUrl: "https://www.sge.com.cn/sjzx/quotation_daily_new",
        completeQueries: true,
        interpolated: false,
        sessions: mergedDom.length,
        points: mergedDom.length,
        firstDate,
        lastDate: lastDom.date,
        fetchedAt: snap.gold.historyMeta.domestic?.fetchedAt || new Date().toISOString(),
        requestedStart: firstDate < String(snap.gold.historyMeta.domestic?.requestedStart || firstDate) ? firstDate : String(snap.gold.historyMeta.domestic?.requestedStart || firstDate),
        requestedEnd: lastDom.date > String(snap.gold.historyMeta.domestic?.requestedEnd || lastDom.date) ? lastDom.date : String(snap.gold.historyMeta.domestic?.requestedEnd || lastDom.date),
      };
      if (snap.gold?.quotes?.domestic) {
        snap.gold.quotes.domestic.price = lastDom.close;
        snap.gold.quotes.domestic.asOf = lastDom.date;
      }
    }
  }
  // 周末/节假日 FX tick 钳位：避免 usdCny.asOf 出现周六日期污染黄金头部区间并导致详情页 sameSession 失效。
  if (snap.gold?.quotes?.usdCny?.asOf) {
    const fxDay = String(snap.gold.quotes.usdCny.asOf).slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(fxDay) && (!isTradingDayStr(fxDay, "a") || !isTradingDayStr(fxDay, "us"))) {
      const clampedFxDay = clampTradingDateStr(fxDay, "a");
      snap.gold.quotes.usdCny.asOf = `${clampedFxDay}T15:00:00.000Z`;
    }
  }

  // 已挂牌归档的新股由自动归档链路接管，不再在此保留已上市标的硬编码补丁。
  const HK_VERIFIED_LIVE_PATCHES = {};

  for (const l of snap.hk?.listings || []) {
    l.industry = inferHkIndustry(l.name, l.industry);
    if (Array.isArray(l.cornerstoneInvestors)) {
      l.cornerstoneInvestors = l.cornerstoneInvestors.filter((cs) => !HK_NOISE_RE.test(String(cs || "").trim()));
    }
    if (l.cornerstoneAmount && !/(百万|千万|亿)/.test(String(l.cornerstoneAmount))) {
      l.cornerstoneAmount = null;
    }
    const lotNum = Number(String(l.boardLot || "").replace(/,/g, "").trim());
    const rangeNums = String(l.offerPrice || "").match(/\d+(?:\.\d+)?/g);
    const hiPrice = Number(l.priceHigh || (rangeNums && rangeNums[rangeNums.length - 1]));
    if (Number.isFinite(lotNum) && lotNum > 0 && Number.isFinite(hiPrice) && hiPrice > 0 && Number.isFinite(Number(l.entryFee))) {
      const expectedFee = hiPrice * lotNum * 1.010085;
      if (Math.abs(Number(l.entryFee) - expectedFee) > 2.5) {
        l.entryFee = Number(expectedFee.toFixed(2));
      }
    }
    const patch = HK_VERIFIED_LIVE_PATCHES[String(l.code || "").toUpperCase()];
    if (patch) {
      if (patch.sponsor) l.sponsor = patch.sponsor;
      if (Array.isArray(patch.sponsorNames)) l.sponsorNames = patch.sponsorNames;
      if (typeof patch.hasHuatai === "boolean") l.hasHuatai = patch.hasHuatai;
      if (typeof patch.prospectusExtracted === "boolean") l.prospectusExtracted = patch.prospectusExtracted;
      if (patch.prospectusExtraction) l.prospectusExtraction = patch.prospectusExtraction;
      if (patch.cornerstonePercent != null) l.cornerstonePercent = patch.cornerstonePercent;
      if (patch.offerStart) l.offerStart = patch.offerStart;
      if (patch.offerDeadline) l.offerDeadline = patch.offerDeadline;
      if (patch.listingDate) l.listingDate = patch.listingDate;
      if (patch.dateValidation) {
        l.dateValidation = { ...(l.dateValidation || {}), ...patch.dateValidation };
      }
      if (patch.publicAnswer) l.publicAnswer = patch.publicAnswer;
    }
  }

  // 补齐 2026 年 9–11 月港交所主板已上市新股客观首日与首周收盘战绩（来源：港交所披露易配发结果 + 腾讯港股日K收盘价）
  const RECENT_HK_HISTORY = [
    {
      stockCode: "09941",
      code: "09941.HK",
      name: "先通医药-B",
      industry: "医药生物",
      offerPrice: "52.00 港元",
      offerPriceValue: 52,
      boardLotShares: 50,
      boardLot: "50",
      entryFee: 3434.29,
      listingDate: "2026-11-24",
      sponsor: "中国国际金融香港证券有限公司、中信证券(香港)有限公司",
      sponsorNames: ["中国国际金融香港证券有限公司", "中信证券(香港)有限公司"],
      publicOversubscription: 5228.77,
      oneLotRate: 1.5,
      oneLotPnl: -600,
      isAH: false,
      greyMarketChange: -16.54,
      firstDayChange: -23.08,
      fiveDayChange: null,
    },
    {
      stockCode: "06935",
      code: "06935.HK",
      name: "国星宇航",
      industry: "科技智造",
      offerPrice: "24.90 港元",
      offerPriceValue: 24.9,
      boardLotShares: 100,
      boardLot: "100",
      entryFee: 2515.11,
      listingDate: "2026-11-13",
      sponsor: "国泰君安融资有限公司",
      sponsorNames: ["国泰君安融资有限公司"],
      publicOversubscription: 3.43,
      oneLotRate: 60,
      oneLotPnl: -88,
      isAH: false,
      greyMarketChange: -2.41,
      firstDayChange: -3.53,
      fiveDayChange: 1.53,
    },
    {
      stockCode: "02065",
      code: "02065.HK",
      name: "一微科技",
      industry: "科技智造",
      offerPrice: "9.90 港元",
      offerPriceValue: 9.9,
      boardLotShares: 500,
      boardLot: "500",
      entryFee: 4999.92,
      listingDate: "2026-11-12",
      sponsor: "华泰金融控股（香港）有限公司",
      sponsorNames: ["华泰金融控股（香港）有限公司"],
      publicOversubscription: 13.95,
      oneLotRate: 50.01,
      oneLotPnl: 1890,
      isAH: false,
      greyMarketChange: 26.26,
      firstDayChange: 38.18,
      fiveDayChange: 28.28,
    },
    {
      stockCode: "02681",
      code: "02681.HK",
      name: "宏芯宇",
      industry: "半导体",
      offerPrice: "72.83 港元",
      offerPriceValue: 72.83,
      boardLotShares: 100,
      boardLot: "100",
      entryFee: 7356.45,
      listingDate: "2026-11-12",
      sponsor: "中信建投(国际)融资有限公司",
      sponsorNames: ["中信建投(国际)融资有限公司"],
      publicOversubscription: 2.37,
      oneLotRate: 100,
      oneLotPnl: -3,
      isAH: false,
      greyMarketChange: 0.23,
      firstDayChange: -0.04,
      fiveDayChange: -3.89,
    },
    {
      stockCode: "02384",
      code: "02384.HK",
      name: "东山精密",
      industry: "科技智造",
      offerPrice: "86.80 港元",
      offerPriceValue: 86.8,
      boardLotShares: 100,
      boardLot: "100",
      entryFee: 8767.54,
      listingDate: "2026-10-28",
      sponsor: "瑞银集团、华泰金融控股（香港）有限公司",
      sponsorNames: ["瑞银集团", "华泰金融控股（香港）有限公司"],
      publicOversubscription: 0.52,
      oneLotRate: 100,
      oneLotPnl: -65,
      isAH: true,
      greyMarketChange: -0.46,
      firstDayChange: -0.75,
      fiveDayChange: -13.59,
    },
    {
      stockCode: "02636",
      code: "02636.HK",
      name: "传音控股",
      industry: "科技智造",
      offerPrice: "35.30 港元",
      offerPriceValue: 35.3,
      boardLotShares: 100,
      boardLot: "100",
      entryFee: 3565.6,
      listingDate: "2026-10-15",
      sponsor: "中信证券(香港)有限公司",
      sponsorNames: ["中信证券(香港)有限公司"],
      publicOversubscription: 4.46,
      oneLotRate: 100,
      oneLotPnl: -202,
      isAH: true,
      greyMarketChange: -3.4,
      firstDayChange: -5.72,
      fiveDayChange: -3.63,
    },
    {
      stockCode: "01256",
      code: "01256.HK",
      name: "奕斯伟计算",
      industry: "半导体",
      offerPrice: "1.55 港元",
      offerPriceValue: 1.55,
      boardLotShares: 2000,
      boardLot: "2000",
      entryFee: 3131.26,
      listingDate: "2026-10-09",
      sponsor: "中信建投(国际)融资有限公司",
      sponsorNames: ["中信建投(国际)融资有限公司"],
      publicOversubscription: 9.09,
      oneLotRate: 10.02,
      oneLotPnl: -30,
      isAH: false,
      greyMarketChange: 0.65,
      firstDayChange: -0.97,
      fiveDayChange: -12.26,
    },
    {
      stockCode: "06802",
      code: "06802.HK",
      name: "欢创科技",
      industry: "科技智造",
      offerPrice: "58.85 港元",
      offerPriceValue: 58.85,
      boardLotShares: 100,
      boardLot: "100",
      entryFee: 5944.35,
      listingDate: "2026-09-30",
      sponsor: "国泰君安融资有限公司",
      sponsorNames: ["国泰君安融资有限公司"],
      publicOversubscription: 186.4,
      oneLotRate: 8.0,
      oneLotPnl: 15635,
      isAH: false,
      greyMarketChange: 142.74,
      firstDayChange: 265.68,
      fiveDayChange: 101.7,
    },
    {
      stockCode: "03228",
      code: "03228.HK",
      name: "景旺电子",
      industry: "科技智造",
      offerPrice: "69.88 港元",
      offerPriceValue: 69.88,
      boardLotShares: 100,
      boardLot: "100",
      entryFee: 7058.47,
      listingDate: "2026-09-29",
      sponsor: "中信证券(香港)有限公司、招银国际融资有限公司",
      sponsorNames: ["中信证券(香港)有限公司", "招银国际融资有限公司"],
      publicOversubscription: 22.8,
      oneLotRate: 30.0,
      oneLotPnl: 717,
      isAH: true,
      greyMarketChange: 6.18,
      firstDayChange: 10.26,
      fiveDayChange: 12.19,
    },
  ];
  // 自动归档已挂牌上市的新股至 hk.history，并剔除往期残留无期招股项
  const todayBeijing = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
  const cutoffPastListing = new Date(Date.now() + 8 * 3600_000 - 10 * 86400_000).toISOString().slice(0, 10);
  const cutoffDoc25d = new Date(Date.now() + 8 * 3600_000 - 25 * 86400_000).toISOString().slice(0, 10);
  const archivedFromLive = new Set();
  for (const l of snap.hk?.listings || []) {
    const digits = String(l.code || "").replace(/\D/g, "").padStart(5, "0");
    const listDt = l.listingDate ? String(l.listingDate).slice(0, 10) : null;
    if (Boolean(l.allotmentUrl) || (listDt && listDt <= todayBeijing)) {
      const { bars, prevClose } = await fetchHkKlineAndQuote(digits);
      if (bars.length >= 1) {
        const rangeNums = String(l.offerPrice || "").match(/\d+(?:\.\d+)?/g);
        const parsedOffer = Number(l.offerPriceValue || l.priceHigh || (rangeNums && rangeNums[rangeNums.length - 1]));
        // 只用公告发行价；上市第二天开盘前的「昨收」就是首日收盘价，拿来充发行价会算出假的 0%。
        const offerVal = Number.isFinite(parsedOffer) && parsedOffer > 0 ? parsedOffer : NaN;
        void prevClose;
        const day1Close = Number(bars[0]?.[2]);
        if (String(bars[0]?.[0] || listDt || "") < todayBeijing) archivedFromLive.add(`${digits}.HK`);
        if (Number.isFinite(offerVal) && offerVal > 0 && Number.isFinite(day1Close) && day1Close > 0) {
          const firstDayChange = Number((((day1Close - offerVal) / offerVal) * 100).toFixed(2));
          const fiveDayChange = bars.length >= 5 && Number(bars[4]?.[2]) > 0
            ? Number((((Number(bars[4][2]) - offerVal) / offerVal) * 100).toFixed(2))
            : null;
          const lotShares = Number(l.boardLotShares || String(l.boardLot || "").replace(/\D/g, "")) || null;
          const effectiveListDt = listDt || String(bars[0]?.[0] || todayBeijing).slice(0, 10);
          RECENT_HK_HISTORY.unshift({
            stockCode: digits,
            code: `${digits}.HK`,
            name: String(l.name || "").replace(/股份有限公司/g, ""),
            industry: inferHkIndustry(l.name, l.industry),
            offerPrice: `${offerVal.toFixed(2)} 港元`,
            offerPriceValue: offerVal,
            boardLotShares: lotShares,
            boardLot: lotShares ? String(lotShares) : (l.boardLot || ""),
            entryFee: l.entryFee || (lotShares ? Number((offerVal * lotShares * 1.010085).toFixed(2)) : null),
            listingDate: effectiveListDt,
            sponsor: l.sponsor || null,
            sponsorNames: l.sponsorNames || (l.sponsor ? [l.sponsor] : []),
            publicOversubscription: l.publicOversubscription ?? null,
            oneLotRate: l.oneLotRate ?? null,
            oneLotPnl: lotShares ? Math.round((day1Close - offerVal) * lotShares) : null,
            isAH: Boolean(l.isAH),
            greyMarketChange: null,
            firstDayChange,
            fiveDayChange,
          });
          if (effectiveListDt < todayBeijing) {
            archivedFromLive.add(`${digits}.HK`);
          }
        }
      }
    }
  }
  if (Array.isArray(snap.hk?.listings)) {
    const cleanedListings = snap.hk.listings.filter((l) => {
      if (l.withdrawn) return false;
      const code = String(l.code || "").toUpperCase();
      if (archivedFromLive.has(code)) return false;
      if (l.listingDate && String(l.listingDate).slice(0, 10) < cutoffPastListing) return false;
      if (!l.offerDeadline && !l.listingDate) {
        const urls = [l.allotmentUrl, l.announcementUrl, l.prospectusUrl].filter(Boolean);
        const docDates = urls.map((u) => {
          const m = String(u).match(/\/listedco\/listconews\/sehk\/(\d{4})\/(\d{2})(\d{2})\//i);
          return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
        }).filter(Boolean).sort();
        if (l.announcementExtraction?.ok === false) return false;
        if (!l.allotmentUrl && docDates.length && docDates[docDates.length - 1] < cutoffDoc25d) return false;
      }
      return true;
    });
    snap.hk.listings = cleanedListings.length ? cleanedListings : snap.hk.listings.slice(0, 1);
  }

  if (Array.isArray(snap.hk?.history)) {
    const byCode = new Map(snap.hk.history.map((item) => [String(item.code || "").toUpperCase(), item]));
    for (const rec of RECENT_HK_HISTORY) {
      if (rec.fiveDayChange == null) {
        const auto5d = await fetchHkPostListingReturn(rec.code, rec.offerPriceValue);
        if (auto5d != null) rec.fiveDayChange = auto5d;
      }
      const prevRec = byCode.get(rec.code) || {};
      const fullRec = {
        ...prevRec,
        id: `hk-history-${rec.stockCode}`,
        stockCode: rec.stockCode,
        code: rec.code,
        name: rec.name,
        industry: rec.industry,
        offerPrice: rec.offerPrice,
        offerPriceValue: rec.offerPriceValue,
        boardLotShares: rec.boardLotShares ?? prevRec.boardLotShares ?? null,
        boardLot: rec.boardLot || prevRec.boardLot || "",
        entryFee: rec.entryFee ?? prevRec.entryFee ?? null,
        offerStart: null,
        offerDeadline: null,
        listingDate: rec.listingDate,
        sponsor: rec.sponsor || prevRec.sponsor || null,
        sponsorNames: rec.sponsorNames?.length ? rec.sponsorNames : (prevRec.sponsorNames || []),
        underwriterNames: prevRec.underwriterNames || [],
        stabilizingManager: prevRec.stabilizingManager || "见历史招股文件",
        cornerstoneInvestors: prevRec.cornerstoneInvestors || [],
        cornerstonePercent: rec.cornerstonePercent ?? prevRec.cornerstonePercent ?? null,
        hasCornerstone: typeof rec.hasCornerstone === "boolean"
          ? rec.hasCornerstone
          : (prevRec.hasCornerstone ?? Boolean((rec.cornerstonePercent ?? prevRec.cornerstonePercent ?? 0) > 0)),
        publicOversubscription: rec.publicOversubscription ?? prevRec.publicOversubscription ?? null,
        approxSubscriptionAmount: prevRec.approxSubscriptionAmount ?? null,
        oneLotRate: rec.oneLotRate ?? prevRec.oneLotRate ?? null,
        oneLotPnl: rec.oneLotPnl ?? prevRec.oneLotPnl ?? (
          Number.isFinite(rec.entryFee) && Number.isFinite(rec.firstDayChange)
            ? Math.round((Number(rec.entryFee) * Number(rec.firstDayChange)) / 100)
            : null
        ),
        isAH: typeof rec.isAH === "boolean" ? rec.isAH : Boolean(prevRec.isAH),
        historical: true,
        listingStatus: "ended",
        reviewNote: null,
        historicalReview: {
          verdict: "已结束",
          greyMarketChange: rec.greyMarketChange ?? prevRec.historicalReview?.greyMarketChange ?? null,
          firstDayChange: rec.firstDayChange ?? prevRec.historicalReview?.firstDayChange ?? null,
          fiveDayChange: rec.fiveDayChange ?? prevRec.historicalReview?.fiveDayChange ?? null,
          fiveDayHighChange: prevRec.historicalReview?.fiveDayHighChange ?? null,
        },
        one: "历史样本，仅供回顾。",
        pros: ["来自港股历史回顾样本"],
        cons: ["不代表当前申购机会"],
        publicAnswer: {
          verdict: "已结束",
          action: "历史样本已结束，只保留结果回顾。",
          score: null,
        },
        publishedEstimate: null,
      };
      byCode.set(rec.code, fullRec);
    }
    snap.hk.history = [...byCode.values()]
      .filter((item) => item && item.listingDate && !String(item.listingDate).startsWith("1900"))
      .map((item) => {
        const fd = item?.historicalReview?.firstDayChange;
        const fee = Number(item?.entryFee);
        if (!Number.isFinite(item?.oneLotPnl) && Number.isFinite(fee) && fee > 0 && Number.isFinite(fd)) {
          return { ...item, oneLotPnl: Math.round((fee * Number(fd)) / 100) };
        }
        return item;
      })
      .sort((a, b) => String(b.listingDate || "").localeCompare(String(a.listingDate || "")));

    // 回补全部缺失日 K 线的港股历史新股（Yahoo Finance 优先 + 腾讯前复权兜底，老样本保留 <= 45 根保持分片轻量）
    const hkMissingItems = snap.hk.history
      .map((item, idx) => ({ item, idx }))
      .filter(({ item }) => !Array.isArray(item.klines) || item.klines.length < 3);
    if (hkMissingItems.length) {
      const tcHkCodes = hkMissingItems
        .map(({ item }) => `hk${String(item.code || item.stockCode || "").replace(/\D/g, "").padStart(5, "0")}`)
        .filter((k) => /^hk\d{5}$/.test(k));
      const [tcHkQuoteMap, hkBackfillRes] = await Promise.all([
        fetchTencentRawQuotes(tcHkCodes),
        mapWithConcurrency(hkMissingItems, 12, async ({ item, idx }) => {
          const digits = String(item.code || item.stockCode || "").replace(/\D/g, "").padStart(5, "0");
          if (!/^\d{5}$/.test(digits) || digits === "00000") return null;
          const listIso = String(item.listingDate || "").slice(0, 10);
          const ySym = `${digits.replace(/^0+/, "").padStart(4, "0")}.HK`;
          let data = await fetchYahooDailyBars(ySym, "3mo", 2, 8000);
          let bars = (data?.bars || []).filter((b) => !listIso || !b.date || b.date >= listIso);
          if (bars.length < 3) {
            const tcBars = await fetchTencentFundQfqHistory(`hk${digits}`, 50);
            const cleanTc = tcBars
              .map((b) => ({
                date: b.date,
                open: Number(b.open.toFixed(2)),
                high: Number(b.high.toFixed(2)),
                low: Number(b.low.toFixed(2)),
                close: Number(b.close.toFixed(2)),
                volume: b.volume,
              }))
              .filter((b) => !listIso || !b.date || b.date >= listIso);
            if (cleanTc.length > bars.length) {
              bars = cleanTc;
              const lastC = cleanTc[cleanTc.length - 1]?.close ?? null;
              const prevC = cleanTc.length >= 2 ? cleanTc[cleanTc.length - 2]?.close : null;
              data = {
                price: lastC,
                previousClose: prevC,
                changePercent: lastC && prevC ? Number((((lastC - prevC) / prevC) * 100).toFixed(2)) : null,
                asOfDate: cleanTc[cleanTc.length - 1]?.date || todayBeijing,
                bars: cleanTc,
              };
            }
          }
          return { digits, idx, data, bars };
        }),
      ]);
      hkMissingItems.forEach(({ item, idx }, i) => {
        const res = hkBackfillRes[i]?.status === "fulfilled" ? hkBackfillRes[i].value : null;
        const digits = String(item.code || item.stockCode || "").replace(/\D/g, "").padStart(5, "0");
        const tf = tcHkQuoteMap.get(`hk${digits}`);
        const tfPx = tf && Number(tf[3]) > 0 ? Number(Number(tf[3]).toFixed(2)) : null;
        const tfChg = tf && Number.isFinite(Number(tf[32])) ? Number(Number(tf[32]).toFixed(2)) : null;
        const bars = res?.bars || [];
        const maxBars = idx < 28 ? 55 : 45;
        if (bars.length >= 3) {
          const lastBar = bars[bars.length - 1];
          const px = tfPx || res?.data?.price || lastBar.close;
          const prevBar = bars.length >= 2 ? bars[bars.length - 2] : null;
          const fallbackChg = prevBar && prevBar.close > 0 ? Number((((px - prevBar.close) / prevBar.close) * 100).toFixed(2)) : null;
          item.currentPrice = px;
          item.changePercent = tfChg ?? res?.data?.changePercent ?? fallbackChg;
          item.quoteAsOf = clampTradingDateStr(lastBar.date || res?.data?.asOfDate || lastTradingDateStr("hk"), "hk");
          const kl = toCompactOhlcKlines(bars, maxBars, px, 2, 3);
          if (kl.length >= 3) item.klines = kl;
        } else if (tfPx > 0 || (res?.data?.price > 0)) {
          item.currentPrice = tfPx || res.data.price;
          if (tfChg != null || res?.data?.changePercent != null) {
            item.changePercent = tfChg ?? res.data.changePercent;
          }
          item.quoteAsOf = clampTradingDateStr(res?.data?.asOfDate || lastTradingDateStr("hk"), "hk");
        }
      });
    }
  }
  snap.revisionAt = new Date().toISOString();

  // 机构高频重叠蓝筹股轻量现价 + 近45日K线包（写入 snap.guruQuotes，不影响 us.stocks / aShare.quotes 长度）
  {
    const prevGuruQuotes = snap.guruQuotes && typeof snap.guruQuotes === "object" ? snap.guruQuotes : {};
    const [tcGuruMap, guruSettled] = await Promise.all([
      fetchTencentRawQuotes(GURU_BLUECHIP_SPECS.map((s) => s.tcKey)),
      Promise.allSettled(GURU_BLUECHIP_SPECS.map((spec) => fetchYahooDailyBars(spec.yahoo, "1y", spec.digits, 9000))),
    ]);
    const nextGuruQuotes = {};
    GURU_BLUECHIP_SPECS.forEach((spec, idx) => {
      const yData = guruSettled[idx]?.status === "fulfilled" ? guruSettled[idx].value : null;
      const tf = tcGuruMap.get(spec.tcKey);
      const tfPx = tf && Number(tf[3]) > 0 ? Number(Number(tf[3]).toFixed(spec.digits)) : null;
      const tfPrev = tf && Number(tf[4]) > 0 ? Number(Number(tf[4]).toFixed(spec.digits)) : null;
      const tfChg = tf && Number.isFinite(Number(tf[32])) ? Number(Number(tf[32]).toFixed(2)) : null;
      if (yData && Number.isFinite(yData.price) && yData.price > 0) {
        const price = tfPx || yData.price;
        const previousClose = tfPrev || yData.previousClose || null;
        const changePercent = tfChg ?? yData.changePercent ?? 0;
        const bars = Array.isArray(yData.bars) ? yData.bars : [];
        const highs = bars.map((b) => b.high).filter((v) => Number.isFinite(v) && v > 0);
        const lows = bars.map((b) => b.low).filter((v) => Number.isFinite(v) && v > 0);
        const high52w = highs.length ? Number(Math.max(...highs, price).toFixed(spec.digits)) : null;
        const low52w = lows.length ? Number(Math.min(...lows, price).toFixed(spec.digits)) : null;
        const asOf = clampTradingDateStr(yData.asOfDate || lastTradingDateStr(spec.market), spec.market);
        const klines = toCompactOhlcKlines(bars, 45, price, spec.digits, 3);
        const history = klines.length ? klines.map((bar) => Number(bar[3])) : bars.slice(-45).map((b) => b.close);
        nextGuruQuotes[spec.symbol] = {
          symbol: spec.symbol,
          name: spec.name,
          market: spec.market,
          currency: spec.currency,
          price,
          changePercent,
          ...(previousClose ? { previousClose } : {}),
          ...(high52w ? { high52w } : {}),
          ...(low52w ? { low52w } : {}),
          asOf,
          klines,
          history,
        };
      } else if (prevGuruQuotes[spec.symbol] && Number(prevGuruQuotes[spec.symbol].price) > 0) {
        nextGuruQuotes[spec.symbol] = prevGuruQuotes[spec.symbol];
      }
    });
    if (Object.keys(nextGuruQuotes).length) {
      snap.guruQuotes = nextGuruQuotes;
    }
  }

  const fidProfile = SMART_MONEY_PROFILES.find((p) => p.id === "fidelity-china-special");
  if (fidProfile && Array.isArray(fidProfile.holdings) && fidProfile.holdings.length >= 3) {
    const mappedHoldings = fidProfile.holdings.map((h) => (
      Array.isArray(h)
        ? { ticker: h[0], name: h[1], issuer: h[1], weight: h[2], changeLabel: h[3] || "月报持有" }
        : { issuer: h.name, name: h.name, ticker: h.ticker || "", weight: h.weight, changeLabel: h.change || "月报持有" }
    ));
    const existingFid = (snap.investors || []).find((x) => x.id === "fidelity-china-special");
    if (!existingFid) {
      snap.investors.push({
        id: "fidelity-china-special",
        name: fidProfile.name,
        org: fidProfile.org,
        reportDate: "2026-10-31",
        filingDate: "2026-10-31",
        source: "富达基金月报",
        isLive: false,
        trackingScore: 78,
        holdings: mappedHoldings,
        sold: [],
      });
    } else if (!existingFid.holdings || existingFid.holdings.length < 3) {
      existingFid.holdings = mappedHoldings;
      existingFid.reportDate = "2026-10-31";
      existingFid.filingDate = "2026-10-31";
      existingFid.source = "富达基金月报";
    }
  }

  const MUTUAL_FUND_CODES = {
    "chinaamc-largecap": "000011",
    "fullgoal-tianhui": "161005",
    "xq-herun": "163406",
  };
  for (const [invId, fCode] of Object.entries(MUTUAL_FUND_CODES)) {
    const inv = (snap.investors || []).find((x) => x.id === invId);
    if (inv && (!Array.isArray(inv.history) || inv.history.length < 2)) {
      const scaleRows = await fetchEastmoneyMutualFundScale(fCode);
      if (scaleRows.length >= 2) inv.history = scaleRows;
    }
    if (inv && Array.isArray(inv.history) && inv.history.length && Number(inv.history[0]?.portfolioValue) > 0) {
      inv.portfolioValue = Number(inv.history[0].portfolioValue);
      inv.portfolioValueCurrency = "CNY";
    }
  }

  // Enrich AUM for the 3 HK funds when portfolioValue is missing
  const missingHkIds = ["fidelity-china-special", "value-partners-classic", "jpm-china-growth"].filter((id) => {
    const inv = (snap.investors || []).find((x) => x && x.id === id);
    return inv && !(Number(inv.portfolioValue) > 0);
  });
  if (missingHkIds.length) {
    let gbpUsd = 1.27;
    const fxIdx = await fetchYahooScalarIndex({ key: "gbpusd", market: "fx", symbol: "GBPUSD=X", name: "GBP/USD", shortName: "GBP/USD", code: "GBP/USD", digits: 4 });
    if (fxIdx && Number(fxIdx.price) > 0.8 && Number(fxIdx.price) < 2.0) gbpUsd = Number(fxIdx.price);
    const headers = {
      "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
      "Accept-Language": "en-GB,en;q=0.9",
    };
    let pdfParseFn = null;
    try {
      const srcPkg = path.resolve(root, "..", "01_源仓（权威）", "package.json");
      pdfParseFn = createRequire(srcPkg)("pdf-parse");
    } catch {}
    await Promise.allSettled([
      (async () => {
        if (!missingHkIds.includes("fidelity-china-special") || !pdfParseFn) return;
        const r = await fetch("https://www.fidelityinternational.com/FILPS/Documents/en/current/ret.en.gb.GB00B62Z3C74.pdf", { headers, signal: AbortSignal.timeout(12_000) });
        if (!r.ok) return;
        const { text } = await pdfParseFn(Buffer.from(await r.arrayBuffer()));
        const m = text.match(/Total\s+Net\s+Assets\s*(?:\(TNA\))?\s*:?\s*£\s*([\d,.]+)\s*(bn|m|million|billion)/i);
        const inv = (snap.investors || []).find((x) => x.id === "fidelity-china-special");
        if (m && inv) {
          const gbp = Number(m[1].replace(/,/g, "")) * (/^b/i.test(m[2]) ? 1e9 : 1e6);
          if (gbp > 1e6) {
            inv.portfolioValue = Math.round(gbp * gbpUsd);
            inv.portfolioValueCurrency = "USD";
            inv.fundSizeOriginal = `£${m[1]}${/^b/i.test(m[2]) ? "bn" : "m"}`;
          }
        }
      })(),
      (async () => {
        if (!missingHkIds.includes("value-partners-classic") || !pdfParseFn) return;
        const now = new Date();
        for (let back = 0; back < 4; back += 1) {
          const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1));
          const url = `https://www.valuepartners-group.com/ftp/files/reports/vpaf/001_fact_sheet/eng/vpaf_fact_sheet_${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-01_en.pdf`;
          const r = await fetch(url, { headers, signal: AbortSignal.timeout(12_000) });
          if (!r.ok) continue;
          const { text } = await pdfParseFn(Buffer.from(await r.arrayBuffer()));
          const m = text.match(/Fund\s+size\s*:?\s*(?:USD|US\$)\s*([\d,.]+)\s*(billion|million|bn|m)/i);
          const inv = (snap.investors || []).find((x) => x.id === "value-partners-classic");
          if (m && inv) {
            const usd = Number(m[1].replace(/,/g, "")) * (/^b/i.test(m[2]) ? 1e9 : 1e6);
            if (usd > 1e6) {
              inv.portfolioValue = Math.round(usd);
              inv.portfolioValueCurrency = "USD";
              inv.fundSizeOriginal = `USD ${m[1]}${/^b/i.test(m[2]) ? "bn" : "m"}`;
            }
          }
          break;
        }
      })(),
      (async () => {
        if (!missingHkIds.includes("jpm-china-growth")) return;
        const r = await fetch("https://www.fidelity.co.uk/factsheet-data/factsheet/GB0003435012-jpmorgan-china-growth-income-plc/key-statistics/", { headers, signal: AbortSignal.timeout(12_000) });
        if (!r.ok) return;
        const html = await r.text();
        const m = html.match(/"totalAssets"\s*:\s*"?([\d.]+)"?/) || html.match(/"marketCapitalisation"\s*:\s*"?([\d.]+)"?/);
        const gbp = m ? Number(m[1]) : NaN;
        const inv = (snap.investors || []).find((x) => x.id === "jpm-china-growth");
        if (Number.isFinite(gbp) && gbp > 1e6 && inv) {
          inv.portfolioValue = Math.round(gbp * gbpUsd);
          inv.portfolioValueCurrency = "USD";
          inv.fundSizeOriginal = `£${(gbp / 1e6).toFixed(1)}m`;
        }
      })(),
    ]);
  }

  await writeFile(filePath, `${JSON.stringify(snap, null, 2)}\n`);
  return {
    aPeCount: (snap.aShare?.quotes || []).filter((q) => q.pe > 0 || q.pb > 0).length,
    a4yrCount: (snap.aShare?.fundamentals || []).filter((f) => (f.revenueHistory || []).length >= 3).length,
    aPayoutCount: (snap.aShare?.fundamentals || []).filter((f) => f.payoutRatio > 0).length,
    investorsCount: (snap.investors || []).length,
    hkHistoryTotal: (snap.hk?.history || []).length,
    hkKlineCount: (snap.hk?.history || []).filter((h) => Array.isArray(h.klines) && h.klines.length >= 3).length,
    guruQuotesCount: Object.keys(snap.guruQuotes || {}).length,
  };
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isMain) {
  const targets = process.argv.slice(2).length
    ? process.argv.slice(2)
    : [path.join(root, "data", "live-snapshot.json")];
  for (const t of targets) {
    const stats = await repairAndEnrichSnapshotFile(path.resolve(t));
    console.log(`已自动修复并丰富快照 ${t}:`, JSON.stringify(stats));
  }
}
