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

async function fetchTencentFundQfqHistory(code = "sh515180") {
  try {
    const resp = await fetch(`https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=${code},day,,,90,qfq`, { signal: AbortSignal.timeout(10_000) });
    const payload = await resp.json();
    const bars = payload?.data?.[code]?.qfqday || payload?.data?.[code]?.day || [];
    return bars
      .map((b) => ({ date: String(b[0] || ""), close: Number(Number(b[2]).toFixed(3)) }))
      .filter((b) => /^\d{4}-\d{2}-\d{2}$/.test(b.date) && Number.isFinite(b.close) && b.close > 0);
  } catch {
    return [];
  }
}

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

export async function repairAndEnrichSnapshotFile(filePath) {
  const snap = JSON.parse(await readFile(filePath, "utf8"));
  const aCodes = (snap.aShare?.quotes || []).map((q) => q.code);
  const valMap = await fetchTencentAShareValuation(aCodes);

  for (const q of snap.aShare?.quotes || []) {
    const v = valMap.get(q.code);
    if (v) Object.assign(q, v);
    if (q.dataStatus === "live" && q.fallbackReason) delete q.fallbackReason;
  }
  for (const fund of snap.aShare?.funds || []) {
    if (fund.dataStatus === "live" && fund.fallbackReason) delete fund.fallbackReason;
    if (String(fund.code || "").startsWith("515180")) {
      const qfqRows = await fetchTencentFundQfqHistory("sh515180");
      if (qfqRows.length >= 20) {
        if (Number.isFinite(Number(fund.currentPrice)) && fund.currentPrice > 0) {
          qfqRows[qfqRows.length - 1].close = Number(Number(fund.currentPrice).toFixed(3));
        }
        fund.history = qfqRows;
      }
      if (Array.isArray(fund.distributions) && fund.distributions.length && Number(fund.currentPrice) > 0) {
        const cutoffYear = String(Number(new Date().toISOString().slice(0, 4)) - 1);
        const recentSum = fund.distributions
          .filter((d) => String(d.exDate || d.date || "") >= `${cutoffYear}-01-01`)
          .reduce((s, d) => s + (Number(d.perUnit || d.amount || 0) || 0), 0);
        if (recentSum > 0) {
          fund.dividendYield = Number(((recentSum / Number(fund.currentPrice)) * 100).toFixed(2));
        }
      }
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
      if (r?.date && Number.isFinite(Number(r.close))) sgeByDate.set(r.date, { date: r.date, close: Number(r.close) });
    }
    for (const r of snap.gold?.history?.domestic || []) {
      if (r?.date && Number.isFinite(Number(r.close))) sgeByDate.set(r.date, { date: r.date, close: Number(r.close) });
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
  }
  snap.revisionAt = new Date().toISOString();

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
  }

  await writeFile(filePath, `${JSON.stringify(snap, null, 2)}\n`);
  return {
    aPeCount: (snap.aShare?.quotes || []).filter((q) => q.pe > 0 || q.pb > 0).length,
    a4yrCount: (snap.aShare?.fundamentals || []).filter((f) => (f.revenueHistory || []).length >= 3).length,
    aPayoutCount: (snap.aShare?.fundamentals || []).filter((f) => f.payoutRatio > 0).length,
    investorsCount: (snap.investors || []).length,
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
