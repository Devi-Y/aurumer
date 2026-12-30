"use strict";

/**
 * 望岳 v0.8.4 会员交互工具纯数学与规则引擎（零 wx 依赖、可单元测试）。
 * 1. calcMonthlyCashflowPlan  — 目标月领现金流反推器 + 1-12月真实收息分布 + 红利税对比
 * 2. calcHkIpoBreakeven       — 港股打新 FINI 融资打和点 + 6档净盈亏矩阵 + 历史超购分档提示
 * 3. calcOverseasPlan         — 香港高才/优才 2025-2026 官方规则适配 + 7年成本 + 跨境税费 + 两址两单清单
 * 4. buildSmartMoneyRadar     — 15家顶级机构持仓 × 实时行情/52周水位交叉雷达（显式剔除并警示 Put/Call 期权）
 */

const { SMART_MONEY_PROFILES } = require("../../utils/smart-money");

const DEFAULT_HKD_TO_CNY = 0.92;
const HK_HOT_OVERSUBSCRIPTION = 1000;

function formatInt(n) {
  const num = Math.round(Number(n) || 0);
  const sign = num < 0 ? "-" : "";
  return `${sign}${String(Math.abs(num)).replace(/\B(?=(\d{3})+(?!\d))/g, ",")}`;
}

function formatSignedInt(n, prefix = "") {
  const num = Math.round(Number(n) || 0);
  if (num === 0) return `${prefix}0`;
  return `${num > 0 ? "+" : "-"}${prefix}${String(Math.abs(num)).replace(/\B(?=(\d{3})+(?!\d))/g, ",")}`;
}

function normalizeCode(raw) {
  return String(raw || "")
    .trim()
    .toUpperCase()
    .replace(/\.HK$/i, "")
    .replace(/\.(SH|SZ|US)$/i, "");
}

function parseOfferPriceNum(raw) {
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) return raw;
  const text = String(raw || "");
  const nums = (text.match(/\d+(?:\.\d+)?/g) || []).map(Number).filter((v) => Number.isFinite(v) && v > 0);
  if (!nums.length) return 0;
  return Math.max(...nums);
}

function medianOf(nums) {
  const valid = (Array.isArray(nums) ? nums : []).map(Number).filter(Number.isFinite).sort((a, b) => a - b);
  if (!valid.length) return null;
  const mid = Math.floor(valid.length / 2);
  return valid.length % 2 === 1 ? valid[mid] : (valid[mid - 1] + valid[mid]) / 2;
}

/* ============================================================================
 * 工具 1：目标月领现金流反推器 + 1-12 月收息分布
 * ============================================================================ */

const CASHFLOW_STRATEGIES = {
  steady: {
    id: "steady",
    label: "稳健低波",
    tag: "防守优先",
    free: false,
    weights: { usd: 50, a: 35, gold: 15 },
    usMix: [
      { symbol: "SGOV", share: 0.70 },
      { symbol: "SCHD", share: 0.20 },
      { symbol: "O", share: 0.10 },
    ],
    aMix: [
      { code: "512890", isEtf: true, share: 0.40 },
      { code: "600900", isEtf: false, share: 0.25 },
      { code: "600036", isEtf: false, share: 0.20 },
      { code: "601398", isEtf: false, share: 0.15 },
    ],
  },
  balanced: {
    id: "balanced",
    label: "均衡攻守",
    tag: "经典配置",
    free: true,
    weights: { usd: 40, a: 40, gold: 20 },
    usMix: [
      { symbol: "SGOV", share: 0.45 },
      { symbol: "SCHD", share: 0.35 },
      { symbol: "O", share: 0.20 },
    ],
    aMix: [
      { code: "515180", isEtf: true, share: 0.35 },
      { code: "600900", isEtf: false, share: 0.20 },
      { code: "600036", isEtf: false, share: 0.15 },
      { code: "600941", isEtf: false, share: 0.15 },
      { code: "000333", isEtf: false, share: 0.15 },
    ],
  },
  smooth: {
    id: "smooth",
    label: "月月收息增强",
    tag: "错峰填平",
    free: false,
    weights: { usd: 45, a: 45, gold: 10 },
    usMix: [
      { symbol: "SGOV", share: 0.30 },
      { symbol: "SCHD", share: 0.15 },
      { symbol: "O", share: 0.30 },
      { symbol: "JEPQ", share: 0.25 },
    ],
    aMix: [
      { code: "600036", isEtf: false, share: 0.16 }, // 1/7月
      { code: "600900", isEtf: false, share: 0.16 }, // 2/7月
      { code: "601288", isEtf: false, share: 0.14 }, // 5/10月
      { code: "600941", isEtf: false, share: 0.16 }, // 6/9月
      { code: "000651", isEtf: false, share: 0.12 }, // 1/8月
      { code: "000333", isEtf: false, share: 0.14 }, // 6/11月
      { code: "600377", isEtf: false, share: 0.12 }, // 7/12月
    ],
  },
};

const US_SLEEVE_META = {
  SGOV: { name: "SGOV 美元短债", fallbackYield: 3.66, fallbackPrice: 100.37, months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], w8Tax: 0 },
  SCHD: { name: "SCHD 美股红利", fallbackYield: 3.03, fallbackPrice: 34.93, months: [3, 6, 9, 12], w8Tax: 0.10 },
  O: { name: "O 月息房产信托", fallbackYield: 5.41, fallbackPrice: 60.10, months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], w8Tax: 0.10 },
  JEPQ: { name: "JEPQ 纳指月息", fallbackYield: 12.66, fallbackPrice: 55.58, months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], w8Tax: 0.10 },
};

const A_STOCK_FALLBACK = {
  "515180": { name: "红利ETF", fallbackYield: 4.39, fallbackPrice: 1.39, months: [1, 7] },
  "512890": { name: "红利低波ETF", fallbackYield: 4.44, fallbackPrice: 1.259, months: [1, 7] },
  "510880": { name: "上证红利ETF", fallbackYield: 4.10, fallbackPrice: 3.492, months: [1, 7] },
  "600900": { name: "长江电力", fallbackYield: 3.22, fallbackPrice: 31.02, months: [2, 7] },
  "600036": { name: "招商银行", fallbackYield: 4.85, fallbackPrice: 41.20, months: [1, 7] },
  "600941": { name: "中国移动", fallbackYield: 4.48, fallbackPrice: 104.94, months: [6, 9] },
  "601398": { name: "工商银行", fallbackYield: 3.47, fallbackPrice: 8.93, months: [5, 10] },
  "601288": { name: "农业银行", fallbackYield: 3.85, fallbackPrice: 6.10, months: [5, 10] },
  "000333": { name: "美的集团", fallbackYield: 4.10, fallbackPrice: 74.50, months: [6, 11] },
  "000651": { name: "格力电器", fallbackYield: 5.80, fallbackPrice: 44.00, months: [1, 8] },
  "600377": { name: "宁沪高速", fallbackYield: 3.90, fallbackPrice: 14.50, months: [7, 12] },
};

function extractRealAShareMonths(snapshot, cleanCode) {
  const fundamentals = (snapshot && snapshot.aShare && snapshot.aShare.fundamentals) || [];
  const fundRow = fundamentals.find((f) => normalizeCode(f && (f.code || f.symbol)) === cleanCode);
  if (!fundRow || !Array.isArray(fundRow.dividendHistory) || !fundRow.dividendHistory.length) {
    return (A_STOCK_FALLBACK[cleanCode] && A_STOCK_FALLBACK[cleanCode].months) || [7];
  }
  const hist = fundRow.dividendHistory;
  // 取最近完整年度（若最新一年仅披露1笔年初中期派息，则合并前一年除息月份，避免漏掉年中派息）
  const tail = hist.slice(-2);
  const latest = tail[tail.length - 1];
  const latestDists = Array.isArray(latest && latest.distributions) ? latest.distributions : [];
  const chosenDists = latestDists.length >= 2
    ? latestDists
    : tail.flatMap((y) => (Array.isArray(y && y.distributions) ? y.distributions : []));
  const monthsSet = new Set();
  for (const dist of chosenDists) {
    const m = /^\d{4}-(\d{2})/.exec(String((dist && dist.exDividendDate) || ""));
    if (m) {
      const monthNum = Number(m[1]);
      if (monthNum >= 1 && monthNum <= 12) monthsSet.add(monthNum);
    }
  }
  const months = [...monthsSet].sort((a, b) => a - b);
  if (months.length) return months;
  return (A_STOCK_FALLBACK[cleanCode] && A_STOCK_FALLBACK[cleanCode].months) || [7];
}

function resolveUsSleeve(snapshot, symbol) {
  const quotes = (snapshot && snapshot.us && snapshot.us.sleeveQuotes) || [];
  const hit = quotes.find((q) => normalizeCode(q && q.symbol) === symbol);
  const meta = US_SLEEVE_META[symbol] || { name: symbol, fallbackYield: 3.5, fallbackPrice: 100, months: [3, 6, 9, 12], w8Tax: 0.10 };
  const rawYield = hit && Number.isFinite(Number(hit.dividendYield)) && Number(hit.dividendYield) > 0
    ? Number(hit.dividendYield)
    : meta.fallbackYield;
  const rawPrice = hit && Number.isFinite(Number(hit.price)) && Number(hit.price) > 0
    ? Number(hit.price)
    : meta.fallbackPrice;
  return {
    symbol,
    name: meta.name,
    yieldPct: rawYield,
    price: rawPrice,
    months: meta.months,
    w8Tax: meta.w8Tax,
  };
}

function resolveAShareLeg(snapshot, code, isEtf) {
  const clean = normalizeCode(code);
  const fb = A_STOCK_FALLBACK[clean] || { name: clean, fallbackYield: 4.0, fallbackPrice: 20, months: [7] };
  if (isEtf) {
    const funds = (snapshot && snapshot.aShare && snapshot.aShare.funds) || [];
    const hit = funds.find((f) => normalizeCode(f && f.code) === clean);
    const f515180 = funds.find((f) => normalizeCode(f && f.code) === "515180");
    const yieldPct = hit && Number.isFinite(Number(hit.dividendYield)) && Number(hit.dividendYield) > 0
      ? Number(hit.dividendYield)
      : (f515180 && Number.isFinite(Number(f515180.dividendYield)) && Number(f515180.dividendYield) > 0
        ? Number(f515180.dividendYield)
        : fb.fallbackYield);
    const price = hit && Number.isFinite(Number(hit.currentPrice)) && Number(hit.currentPrice) > 0
      ? Number(hit.currentPrice)
      : fb.fallbackPrice;
    return {
      code: clean,
      name: (hit && hit.shortName) || fb.name,
      isEtf: true,
      yieldPct,
      price,
      months: fb.months,
    };
  }
  const quotes = (snapshot && snapshot.aShare && snapshot.aShare.quotes) || [];
  const hit = quotes.find((q) => normalizeCode(q && q.code) === clean);
  const yieldPct = hit && Number.isFinite(Number(hit.currentDividendYield)) && Number(hit.currentDividendYield) > 0
    ? Number(hit.currentDividendYield)
    : fb.fallbackYield;
  const price = hit && Number.isFinite(Number(hit.currentPrice)) && Number(hit.currentPrice) > 0
    ? Number(hit.currentPrice)
    : fb.fallbackPrice;
  return {
    code: clean,
    name: (hit && hit.name) || fb.name,
    isEtf: false,
    yieldPct,
    price,
    months: extractRealAShareMonths(snapshot, clean),
  };
}

function calcMonthlyCashflowPlan(snapshot, options = {}) {
  const mode = options.mode === "principal" ? "principal" : "target";
  const strategyKey = CASHFLOW_STRATEGIES[options.strategy] ? options.strategy : "balanced";
  const strat = CASHFLOW_STRATEGIES[strategyKey];
  const holdOverOneYear = options.holdOverOneYear !== false;
  const aStockTaxRate = holdOverOneYear ? 0 : 0.20;

  const usdWeight = strat.weights.usd / 100;
  const aWeight = strat.weights.a / 100;
  const goldWeight = strat.weights.gold / 100;

  const usLegs = strat.usMix.map((leg) => {
    const info = resolveUsSleeve(snapshot, leg.symbol);
    return { ...info, portfolioWeight: usdWeight * leg.share, sleeveShare: leg.share };
  });
  const aLegs = strat.aMix.map((leg) => {
    const info = resolveAShareLeg(snapshot, leg.code, leg.isEtf);
    return { ...info, portfolioWeight: aWeight * leg.share, sleeveShare: leg.share };
  });

  // 计算策略组合税前/税后静态综合息率
  let grossYieldPct = 0;
  let netYieldLongPct = 0;
  let netYieldShortPct = 0;
  let usGrossYield = 0;
  let usNetYield = 0;
  let aGrossYield = 0;
  let aNetYieldLong = 0;
  let aNetYieldShort = 0;

  for (const leg of usLegs) {
    const gross = leg.yieldPct;
    const net = gross * (1 - leg.w8Tax);
    grossYieldPct += leg.portfolioWeight * gross;
    netYieldLongPct += leg.portfolioWeight * net;
    netYieldShortPct += leg.portfolioWeight * net;
    usGrossYield += leg.sleeveShare * gross;
    usNetYield += leg.sleeveShare * net;
  }
  for (const leg of aLegs) {
    const gross = leg.yieldPct;
    const netLong = gross; // 持满1年 0% 红利税，ETF 0%
    const netShort = leg.isEtf ? gross : gross * 0.80; // 短持<=1月个股20%红利税
    grossYieldPct += leg.portfolioWeight * gross;
    netYieldLongPct += leg.portfolioWeight * netLong;
    netYieldShortPct += leg.portfolioWeight * netShort;
    aGrossYield += leg.sleeveShare * gross;
    aNetYieldLong += leg.sleeveShare * netLong;
    aNetYieldShort += leg.sleeveShare * netShort;
  }

  const activeNetYieldPct = holdOverOneYear ? netYieldLongPct : netYieldShortPct;
  const safeNetYield = Math.max(0.5, activeNetYieldPct);

  let principalCny;
  let principalWan;
  let targetMonthly = Math.max(500, Math.min(200000, Number(options.targetMonthly) || 3000));

  if (mode === "target") {
    principalCny = Math.round((targetMonthly * 12) / (safeNetYield / 100));
    principalWan = Math.round((principalCny / 10000) * 10) / 10;
  } else {
    principalWan = Math.max(5, Math.min(10000, Number(options.principalWan) || 100));
    principalCny = Math.round(principalWan * 10000);
  }

  // 构建 1-12 月真实收息分布
  const monthBuckets = Array.from({ length: 12 }, (_, idx) => ({
    month: idx + 1,
    label: `${idx + 1}月`,
    shortLabel: `${idx + 1}`,
    amountCny: 0,
    items: [],
  }));

  let usAnnualNet = 0;
  let aAnnualNet = 0;
  let aStockAnnualTaxIfShort = 0;

  for (const leg of usLegs) {
    const legCapital = principalCny * leg.portfolioWeight;
    const annualNet = legCapital * (leg.yieldPct / 100) * (1 - leg.w8Tax);
    usAnnualNet += annualNet;
    const perPayout = annualNet / Math.max(1, leg.months.length);
    for (const m of leg.months) {
      const bucket = monthBuckets[m - 1];
      bucket.amountCny += perPayout;
      bucket.items.push({
        code: leg.symbol,
        name: leg.name,
        market: "us",
        amountCny: Math.round(perPayout),
        amountText: `¥${formatInt(perPayout)}`,
      });
    }
  }

  for (const leg of aLegs) {
    const legCapital = principalCny * leg.portfolioWeight;
    const annualGross = legCapital * (leg.yieldPct / 100);
    const taxRate = leg.isEtf ? 0 : aStockTaxRate;
    const annualNet = annualGross * (1 - taxRate);
    aAnnualNet += annualNet;
    if (!leg.isEtf) {
      aStockAnnualTaxIfShort += annualGross * 0.20;
    }
    const perPayout = annualNet / Math.max(1, leg.months.length);
    for (const m of leg.months) {
      const bucket = monthBuckets[m - 1];
      bucket.amountCny += perPayout;
      bucket.items.push({
        code: leg.code,
        name: leg.name,
        market: "a",
        amountCny: Math.round(perPayout),
        amountText: `¥${formatInt(perPayout)}`,
      });
    }
  }

  const maxMonthAmt = Math.max(1, ...monthBuckets.map((b) => b.amountCny));
  const months = monthBuckets.map((b) => {
    const rounded = Math.round(b.amountCny);
    const sortedItems = b.items
      .filter((it) => it.amountCny > 0)
      .sort((x, y) => y.amountCny - x.amountCny);
    const heightPct = rounded > 0 ? Math.max(12, Math.round((b.amountCny / maxMonthAmt) * 100)) : 4;
    const topNames = sortedItems.slice(0, 3).map((it) => it.name).join(" + ");
    return {
      month: b.month,
      label: b.label,
      shortLabel: b.shortLabel,
      amountCny: rounded,
      amountText: `¥${formatInt(rounded)}`,
      heightPct,
      hasPayout: rounded > 0,
      items: sortedItems,
      topNames: topNames || "本月无固定派息",
    };
  });

  const annualNetCny = Math.round(usAnnualNet + aAnnualNet);
  const monthlyAvgNetCny = Math.round(annualNetCny / 12);
  const annualGrossCny = Math.round(principalCny * (grossYieldPct / 100));
  const annualTaxCny = Math.max(0, annualGrossCny - annualNetCny);
  const taxSavingAnnualCny = Math.round(aStockAnnualTaxIfShort);
  const activeMonthCount = months.filter((m) => m.hasPayout).length;
  const peakMonth = months.reduce((best, cur) => (cur.amountCny > best.amountCny ? cur : best), months[0]);

  const goldDom = (snapshot && snapshot.gold && snapshot.gold.quotes && snapshot.gold.quotes.domestic) || {};
  const goldPriceNum = Number.isFinite(Number(goldDom.price)) && Number(goldDom.price) > 0 ? Number(goldDom.price) : 778.90;
  const sgovLeg = usLegs.find((l) => l.symbol === "SGOV") || usLegs[0];
  const secondUsLeg = usLegs.find((l) => l.symbol !== "SGOV") || usLegs[0];
  const firstALeg = aLegs[0];
  const secondALeg = aLegs[1] || aLegs[0];

  const usdAmt = Math.round(principalCny * usdWeight);
  const aAmt = Math.round(principalCny * aWeight);
  const goldAmt = Math.round(principalCny * goldWeight);

  const fmtWan = (cny) => `${(cny / 10000).toFixed(1).replace(/\.0$/, "")}万`;
  const aActiveYield = holdOverOneYear ? aNetYieldLong : aNetYieldShort;

  const sleeves = [
    {
      id: "usd",
      title: "美元短债 · 月/季息",
      anchorsText: `${sgovLeg.symbol} $${sgovLeg.price.toFixed(2)} · ${secondUsLeg.symbol} $${secondUsLeg.price.toFixed(2)}`,
      weight: strat.weights.usd,
      capitalCny: usdAmt,
      capitalText: fmtWan(usdAmt),
      yieldText: `税后 ${usNetYield.toFixed(2)}%`,
      cashflowCny: Math.round(usAnnualNet),
      cashflowText: `年税后 ¥${formatInt(usAnnualNet)}`,
      color: "#102B48",
      url: "/pages/detail/index?market=us&id=SGOV",
    },
    {
      id: "a",
      title: "A股高息 · 错峰收息",
      anchorsText: `${firstALeg.name} · ${secondALeg.name} 等${aLegs.length}只`,
      weight: strat.weights.a,
      capitalCny: aAmt,
      capitalText: fmtWan(aAmt),
      yieldText: `税后 ${aActiveYield.toFixed(2)}%`,
      cashflowCny: Math.round(aAnnualNet),
      cashflowText: `年税后 ¥${formatInt(aAnnualNet)}`,
      color: "#C5A059",
      url: "/pages/detail/index?market=a&id=600900",
    },
    {
      id: "gold",
      title: "黄金防守压舱",
      anchorsText: `上海金 Au99.99 ¥${goldPriceNum.toFixed(2)}/克`,
      weight: strat.weights.gold,
      capitalCny: goldAmt,
      capitalText: fmtWan(goldAmt),
      yieldText: "零息抗波动",
      cashflowCny: 0,
      cashflowText: "对冲汇率与回撤",
      color: "#5E8C7A",
      url: "/pages/detail/index?market=gold&id=track",
    },
  ];

  const principalLabel = `${principalWan.toFixed(1).replace(/\.0$/, "")}万`;
  const summaryText = mode === "target"
    ? `实现税后月均 ¥${formatInt(targetMonthly)}，参考所需本金约 ¥${principalLabel}（静态税后息率 ${safeNetYield.toFixed(2)}%）`
    : `投入本金 ¥${principalLabel}，静态税后年领约 ¥${formatInt(annualNetCny)}（月均 ¥${formatInt(monthlyAvgNetCny)}）`;

  return {
    mode,
    strategy: strategyKey,
    strategyLabel: strat.label,
    strategyTag: strat.tag,
    holdOverOneYear,
    targetMonthly,
    principalCny,
    principalWan,
    principalLabel,
    grossYieldPct: Number(grossYieldPct.toFixed(2)),
    netYieldPct: Number(safeNetYield.toFixed(2)),
    blendedYieldText: `${safeNetYield.toFixed(2)}%`,
    annualGrossCny,
    annualNetCny,
    annualNetText: `¥${formatInt(annualNetCny)}`,
    monthlyAvgNetCny,
    monthlyAvgNetText: `¥${formatInt(monthlyAvgNetCny)}`,
    annualTaxCny,
    taxSavingAnnualCny,
    taxSavingText: `¥${formatInt(taxSavingAnnualCny)}`,
    taxNote: holdOverOneYear
      ? `A股个股持满1年享 0% 红利税，比短持(≤1月 20%税)每年少交约 ¥${formatInt(taxSavingAnnualCny)}`
      : `当前按短持≤1月(A股个股20%红利税)测算，若持满1年可少交约 ¥${formatInt(taxSavingAnnualCny)}/年`,
    activeMonthCount,
    peakMonthLabel: `${peakMonth.label}（${peakMonth.amountText}）`,
    months,
    sleeves,
    summaryText,
  };
}

/* ============================================================================
 * 工具 2：港股打新融资打和点 & 杠杆盈亏模拟器（港交所 FINI 精确规则）
 * ============================================================================ */

// 基于 106 只真实历史港股新股样本的分档中位数兜底（当单测未传 historyStats 时保持同口径真实统计）
const HK_HISTORY_TIER_FALLBACK = {
  all: { sampleCount: 106, oneLotRatePct: 5.0, firstMedianPct: 10.91 },
  hot: { sampleCount: 46, oneLotRatePct: 3.0, firstMedianPct: 57.55 },
  mid: { sampleCount: 31, oneLotRatePct: 6.0, firstMedianPct: 4.17 },
  cool: { sampleCount: 19, oneLotRatePct: 30.0, firstMedianPct: -0.97 },
};

function extractHkHistorySummary(historyStats) {
  if (!historyStats) return null;
  if (Array.isArray(historyStats)) {
    const overOf = (x) => (x && x.publicOversubscription !== null && x.publicOversubscription !== undefined ? Number(x.publicOversubscription) : NaN);
    const hot = historyStats.filter((x) => overOf(x) >= HK_HOT_OVERSUBSCRIPTION);
    const mid = historyStats.filter((x) => overOf(x) >= 100 && overOf(x) < HK_HOT_OVERSUBSCRIPTION);
    const coolLow = historyStats.filter((x) => Number.isFinite(overOf(x)) && overOf(x) < 100);
    const cool = historyStats.filter((x) => Number.isFinite(overOf(x)) && overOf(x) < HK_HOT_OVERSUBSCRIPTION);
    const firstOf = (arr) => arr
      .map((x) => {
        const raw = x && ((x.historicalReview && x.historicalReview.firstDayChange) ?? x.firstDayChange);
        return raw === null || raw === undefined ? NaN : Number(raw);
      })
      .filter(Number.isFinite);
    const greyOf = (arr) => arr
      .map((x) => {
        const raw = x && ((x.historicalReview && x.historicalReview.greyMarketChange) ?? x.greyMarketChange);
        return raw === null || raw === undefined ? NaN : Number(raw);
      })
      .filter(Number.isFinite);
    const rateOf = (arr) => arr
      .map((x) => (x && x.oneLotRate !== null && x.oneLotRate !== undefined ? Number(x.oneLotRate) : NaN))
      .filter((v) => Number.isFinite(v) && v > 0 && v <= 100);
    const allFirst = firstOf(historyStats);
    const allRates = rateOf(historyStats);
    const hotFirst = firstOf(hot);
    const hotRates = rateOf(hot);
    const midFirst = firstOf(mid);
    const midRates = rateOf(mid);
    const coolLowFirst = firstOf(coolLow);
    const coolLowRates = rateOf(coolLow);
    const coolFirst = firstOf(cool);
    const coolGrey = greyOf(cool);
    return {
      sampleCount: historyStats.length,
      allFirstMedian: medianOf(allFirst),
      allOneLotRateMedian: medianOf(allRates),
      hotCount: hotFirst.length,
      hotFirstMedian: medianOf(hotFirst),
      hotOneLotRateMedian: medianOf(hotRates),
      hotPositive: hotFirst.filter((v) => v > 0).length,
      midCount: midFirst.length,
      midFirstMedian: medianOf(midFirst),
      midOneLotRateMedian: medianOf(midRates),
      coolLowCount: coolLowFirst.length,
      coolLowFirstMedian: medianOf(coolLowFirst),
      coolLowOneLotRateMedian: medianOf(coolLowRates),
      coolCount: coolFirst.length,
      coolFirstMedian: medianOf(coolFirst),
      coolGreyMedian: medianOf(coolGrey),
      coolPositive: coolFirst.filter((v) => v > 0).length,
    };
  }
  if (typeof historyStats === "object") {
    const hot = historyStats.hot || {};
    const cool = historyStats.cool || {};
    return {
      sampleCount: Number(historyStats.sampleCount || 0),
      allFirstMedian: Number.isFinite(Number(historyStats.allFirstMedian)) ? Number(historyStats.allFirstMedian) : null,
      allOneLotRateMedian: Number.isFinite(Number(historyStats.allOneLotRateMedian)) ? Number(historyStats.allOneLotRateMedian) : null,
      hotCount: Number((hot.firstDay && hot.firstDay.n) || hot.n || 0),
      hotFirstMedian: hot.firstDay && Number.isFinite(hot.firstDay.p50) ? Number(hot.firstDay.p50) : null,
      hotOneLotRateMedian: Number.isFinite(Number(hot.oneLotRateP50)) ? Number(hot.oneLotRateP50) : null,
      hotPositive: Number((hot.firstDay && hot.firstDay.positive) || 0),
      midCount: 0,
      midFirstMedian: null,
      midOneLotRateMedian: null,
      coolLowCount: 0,
      coolLowFirstMedian: null,
      coolLowOneLotRateMedian: null,
      coolCount: Number((cool.firstDay && cool.firstDay.n) || cool.n || 0),
      coolFirstMedian: cool.firstDay && Number.isFinite(cool.firstDay.p50) ? Number(cool.firstDay.p50) : null,
      coolGreyMedian: cool.grey && Number.isFinite(cool.grey.p50) ? Number(cool.grey.p50) : null,
      coolPositive: Number((cool.firstDay && cool.firstDay.positive) || 0),
    };
  }
  return null;
}

function buildCashVs10xComparison({
  ipo,
  oneLotValueHkd,
  buyFeeRate,
  sellFeeRate,
  marginRatePct,
  marginDays,
  ownCapitalInput,
  brokerApplyFeeInput,
  hkdToCny,
  hist,
}) {
  const overNum = ipo && ipo.publicOversubscription !== null && ipo.publicOversubscription !== undefined
    ? Number(ipo.publicOversubscription)
    : NaN;
  let tierKey = "all";
  let tierLabel = "全样本";
  let sampleCount = HK_HISTORY_TIER_FALLBACK.all.sampleCount;
  let oneLotRatePct = HK_HISTORY_TIER_FALLBACK.all.oneLotRatePct;
  let medianFirstDayPct = HK_HISTORY_TIER_FALLBACK.all.firstMedianPct;

  if (Number.isFinite(overNum) && overNum >= HK_HOT_OVERSUBSCRIPTION) {
    tierKey = "hot";
    tierLabel = "千倍热门档";
    sampleCount = (hist && hist.hotCount > 0) ? hist.hotCount : HK_HISTORY_TIER_FALLBACK.hot.sampleCount;
    oneLotRatePct = (hist && Number.isFinite(hist.hotOneLotRateMedian)) ? hist.hotOneLotRateMedian : HK_HISTORY_TIER_FALLBACK.hot.oneLotRatePct;
    medianFirstDayPct = (hist && Number.isFinite(hist.hotFirstMedian)) ? hist.hotFirstMedian : HK_HISTORY_TIER_FALLBACK.hot.firstMedianPct;
  } else if (Number.isFinite(overNum) && overNum >= 100) {
    tierKey = "mid";
    tierLabel = "百倍温热档";
    sampleCount = (hist && hist.midCount > 0) ? hist.midCount : HK_HISTORY_TIER_FALLBACK.mid.sampleCount;
    oneLotRatePct = (hist && Number.isFinite(hist.midOneLotRateMedian)) ? hist.midOneLotRateMedian : HK_HISTORY_TIER_FALLBACK.mid.oneLotRatePct;
    medianFirstDayPct = (hist && Number.isFinite(hist.midFirstMedian)) ? hist.midFirstMedian : HK_HISTORY_TIER_FALLBACK.mid.firstMedianPct;
  } else if (Number.isFinite(overNum) && overNum > 0 && overNum < 100) {
    tierKey = "cool";
    tierLabel = "百倍以下冷门档";
    sampleCount = (hist && hist.coolLowCount > 0) ? hist.coolLowCount : HK_HISTORY_TIER_FALLBACK.cool.sampleCount;
    oneLotRatePct = (hist && Number.isFinite(hist.coolLowOneLotRateMedian)) ? hist.coolLowOneLotRateMedian : HK_HISTORY_TIER_FALLBACK.cool.oneLotRatePct;
    medianFirstDayPct = (hist && Number.isFinite(hist.coolLowFirstMedian)) ? hist.coolLowFirstMedian : HK_HISTORY_TIER_FALLBACK.cool.firstMedianPct;
  } else if (hist && hist.sampleCount > 0) {
    sampleCount = hist.sampleCount;
    if (Number.isFinite(hist.allOneLotRateMedian)) oneLotRatePct = hist.allOneLotRateMedian;
    if (Number.isFinite(hist.allFirstMedian)) medianFirstDayPct = hist.allFirstMedian;
  }

  const safeOneLot = Math.max(100, Number(oneLotValueHkd) || 3240);
  const pCash = Math.max(0.005, Math.min(1, oneLotRatePct / 100));
  const gainRatio = medianFirstDayPct / 100;

  // 左卡：现金 1 手（0 融资成本，按中签概率计算期望收益）
  const cashOwnHkd = Math.round(safeOneLot);
  const cashBuyFee = safeOneLot * buyFeeRate;
  const cashSellFee = safeOneLot * Math.max(0.1, 1 + gainRatio) * sellFeeRate;
  const cashFeeIfWin = Math.round(cashBuyFee + cashSellFee);
  const cashBreakevenRatio = ((1 + buyFeeRate) / (1 - sellFeeRate)) - 1;
  const cashBreakevenPct = Number((cashBreakevenRatio * 100).toFixed(2));
  const netIfWin1Lot = safeOneLot * gainRatio - cashBuyFee - cashSellFee;
  const cashExpectedNetHkd = Math.round(pCash * netIfWin1Lot);
  const cashExpectedNetCny = Math.round(cashExpectedNetHkd * hkdToCny);
  const cashEfficiencyPct = Number(((cashExpectedNetHkd / Math.max(1, cashOwnHkd)) * 100).toFixed(2));

  // 右卡：10 倍融资（按甲组红鞋递减边际中签模型估算期望中签手数）
  const own10xHkd = Math.round(Math.max(safeOneLot, Number(ownCapitalInput) || 10000));
  const subscribed10xHkd = own10xHkd * 10;
  const borrowed10xHkd = Math.max(0, subscribed10xHkd - own10xHkd);
  const subscribedLots = Math.max(1, subscribed10xHkd / safeOneLot);
  const expectedLots10x = Math.min(
    subscribedLots,
    Math.max(pCash, pCash * Math.pow(subscribedLots, 0.58)),
  );
  const interest10xHkd = borrowed10xHkd * (marginRatePct / 100) * (marginDays / 365);
  const broker10xHkd = brokerApplyFeeInput !== undefined && brokerApplyFeeInput !== null
    ? Math.max(0, Number(brokerApplyFeeInput) || 0)
    : (marginRatePct === 0 ? 0 : 100);
  const marginCost10xHkd = Math.round(interest10xHkd + broker10xHkd);
  const fixedCost10x1Lot = cashBuyFee + interest10xHkd + broker10xHkd;
  const marginBreakevenRatio = ((1 + fixedCost10x1Lot / safeOneLot) / (1 - sellFeeRate)) - 1;
  const marginBreakevenPct = Number((marginBreakevenRatio * 100).toFixed(2));
  const marginExpectedNetHkd = Math.round(expectedLots10x * netIfWin1Lot - (interest10xHkd + broker10xHkd));
  const marginExpectedNetCny = Math.round(marginExpectedNetHkd * hkdToCny);
  const marginEfficiencyPct = Number(((marginExpectedNetHkd / Math.max(1, own10xHkd)) * 100).toFixed(2));

  const breakevenDiffPct = Math.max(0, Number((marginBreakevenPct - cashBreakevenPct).toFixed(2)));
  const fmtGain = `${medianFirstDayPct >= 0 ? "+" : ""}${medianFirstDayPct.toFixed(1)}%`;

  let verdict = "";
  if (marginExpectedNetHkd > cashExpectedNetHkd && marginExpectedNetHkd > 0) {
    verdict = `按${tierLabel}历史中位数（首日 ${fmtGain} / 一手中签 ${oneLotRatePct.toFixed(1)}%），10倍融资可把期望收益放大至 ${formatSignedInt(marginExpectedNetHkd, "HK$")}，但单手中签保本线也抬高 ${breakevenDiffPct.toFixed(2)}%。`;
  } else if (marginExpectedNetHkd <= 0 && cashExpectedNetHkd >= 0) {
    verdict = `按${tierLabel}历史中位数（首日 ${fmtGain}），10倍融资的借钱费用 HK$${formatInt(marginCost10xHkd)} 拉高保本线 ${breakevenDiffPct.toFixed(2)}%，现金 1 手零借钱成本更稳妥。`;
  } else {
    verdict = `按${tierLabel}历史中位数（首日 ${fmtGain}），10倍融资保本线提高 ${breakevenDiffPct.toFixed(2)}%，破发风险下建议少借钱或先观望。`;
  }

  return {
    tierKey,
    tierLabel,
    sampleCount,
    oneLotRatePct: Number(oneLotRatePct.toFixed(1)),
    oneLotRateText: `${oneLotRatePct.toFixed(1)}%`,
    medianFirstDayPct: Number(medianFirstDayPct.toFixed(2)),
    medianFirstDayText: fmtGain,
    breakevenDiffPct,
    breakevenDiffText: `+${breakevenDiffPct.toFixed(2)}%`,
    cash: {
      title: "现金 1 手",
      tag: "零借钱 · 低保本线",
      ownCapitalHkd: cashOwnHkd,
      ownCapitalText: `HK$${formatInt(cashOwnHkd)}`,
      feeHkd: cashFeeIfWin,
      feeText: `HK$${formatInt(cashFeeIfWin)}`,
      breakevenPct: cashBreakevenPct,
      breakevenText: `+${cashBreakevenPct.toFixed(2)}%`,
      winProbPct: Number((pCash * 100).toFixed(1)),
      winProbText: `${(pCash * 100).toFixed(1)}%`,
      expectedNetHkd: cashExpectedNetHkd,
      expectedNetCny: cashExpectedNetCny,
      expectedNetHkdText: formatSignedInt(cashExpectedNetHkd, "HK$"),
      expectedNetCnyText: formatSignedInt(cashExpectedNetCny, "¥"),
      capitalEfficiencyPct: cashEfficiencyPct,
      capitalEfficiencyText: `${cashEfficiencyPct >= 0 ? "+" : ""}${cashEfficiencyPct.toFixed(2)}%`,
      tone: cashExpectedNetHkd > 0 ? "up" : (cashExpectedNetHkd < 0 ? "down" : "flat"),
    },
    margin10x: {
      title: "10 倍融资",
      tag: `利率 ${marginRatePct.toFixed(2)}% · ${marginDays}天`,
      ownCapitalHkd: own10xHkd,
      ownCapitalText: `HK$${formatInt(own10xHkd)}`,
      subscribedHkd: subscribed10xHkd,
      borrowedHkd: borrowed10xHkd,
      marginCostHkd: marginCost10xHkd,
      marginCostText: `HK$${formatInt(marginCost10xHkd)}`,
      interestHkd: Math.round(interest10xHkd),
      brokerFeeHkd: Math.round(broker10xHkd),
      breakevenPct: marginBreakevenPct,
      breakevenText: `+${marginBreakevenPct.toFixed(2)}%`,
      expectedLots: Number(expectedLots10x.toFixed(2)),
      expectedLotsText: expectedLots10x < 1 ? `约 ${Math.round(expectedLots10x * 100)}% 中1手` : `约 ${expectedLots10x.toFixed(1)} 手`,
      expectedNetHkd: marginExpectedNetHkd,
      expectedNetCny: marginExpectedNetCny,
      expectedNetHkdText: formatSignedInt(marginExpectedNetHkd, "HK$"),
      expectedNetCnyText: formatSignedInt(marginExpectedNetCny, "¥"),
      capitalEfficiencyPct: marginEfficiencyPct,
      capitalEfficiencyText: `${marginEfficiencyPct >= 0 ? "+" : ""}${marginEfficiencyPct.toFixed(2)}%`,
      tone: marginExpectedNetHkd > 0 ? "up" : (marginExpectedNetHkd < 0 ? "down" : "flat"),
    },
    verdict,
    footnote: `基于 ${sampleCount} 只历史港股新股真实中签率与首日涨幅中位数静态测算，不代表单只新股未来表现。`,
  };
}

function calcHkIpoBreakeven(ipo = {}, options = {}) {
  const offerPrice = parseOfferPriceNum(ipo.offerPrice || ipo.offerPriceValue) || 16.20;
  const boardLotShares = Math.max(1, Math.round(Number(ipo.boardLotShares) || 200));
  const oneLotValueHkd = offerPrice * boardLotShares;
  const leverage = Math.max(1, Math.min(50, Number(options.leverage) || 1));
  const lotsWon = Math.max(1, Math.min(100, Math.round(Number(options.lotsWon) || 1)));
  const ratePct = leverage === 1 ? 0 : Math.max(0, Math.min(20, options.ratePct === undefined ? 3.88 : Number(options.ratePct)));
  const financingDays = leverage === 1 ? 0 : Math.max(0, Math.min(14, options.financingDays === undefined ? 3 : Number(options.financingDays)));
  const waiveOnePctFee = Boolean(options.waiveOnePctFee);
  const hkdToCny = Number.isFinite(Number(options.hkdToCny)) && Number(options.hkdToCny) > 0
    ? Number(options.hkdToCny)
    : DEFAULT_HKD_TO_CNY;

  const totalAllottedHkd = oneLotValueHkd * lotsWon;

  // 港交所新股认购法定规费：1.00% 经纪佣金(可免) + 0.0027% 证监会 + 0.00565% 联交所 + 0.00015% 会财局 = 1.0085% / 0.0085%
  const buyFeeRate = waiveOnePctFee ? 0.000085 : 0.010085;
  const sellFeeRate = 0.0015; // 卖出摩擦估算：印花税 0.10% + 交易征费与佣金约 0.05%

  // 融资利息按 FINI 实际借入金额 × 年化利率 × 计息天数 / 365
  const defaultOwnCapital = leverage === 1
    ? totalAllottedHkd
    : Math.max(totalAllottedHkd, 10000);
  const ownCapitalHkd = leverage === 1
    ? totalAllottedHkd
    : Math.max(oneLotValueHkd, Number(options.ownCapitalHkd) || defaultOwnCapital);
  const subscribedHkd = leverage === 1 ? totalAllottedHkd : ownCapitalHkd * leverage;
  const borrowedHkd = leverage === 1 ? 0 : Math.max(0, subscribedHkd - ownCapitalHkd);

  const buyStatutoryFeeHkd = totalAllottedHkd * buyFeeRate;
  const interestHkd = borrowedHkd * (ratePct / 100) * (financingDays / 365);
  const brokerApplyFeeHkd = options.brokerApplyFeeHkd !== undefined && options.brokerApplyFeeHkd !== null
    ? Math.max(0, Number(options.brokerApplyFeeHkd) || 0)
    : (leverage === 1 ? 0 : (ratePct === 0 ? 0 : 100));

  const fixedCostHkd = buyStatutoryFeeHkd + interestHkd + brokerApplyFeeHkd;

  // 精确打和方程：V * (1 + g) * (1 - sellFeeRate) - V - fixedCost = 0
  // => 1 + g = (1 + fixedCost / V) / (1 - sellFeeRate)
  const breakevenGainRatio = ((1 + fixedCostHkd / Math.max(1, totalAllottedHkd)) / (1 - sellFeeRate)) - 1;
  const breakevenGainPct = Number((breakevenGainRatio * 100).toFixed(2));
  const breakevenPrice = Number((offerPrice * (1 + breakevenGainRatio)).toFixed(2));
  const sellFeeAtBreakevenHkd = totalAllottedHkd * (1 + breakevenGainRatio) * sellFeeRate;
  const totalFrictionHkd = Number((fixedCostHkd + sellFeeAtBreakevenHkd).toFixed(2));
  const totalFrictionCny = Number((totalFrictionHkd * hkdToCny).toFixed(2));

  const scenarioDefs = [
    { key: "m10", label: "-10%", pct: -10, isBreakeven: false },
    { key: "m5", label: "-5%", pct: -5, isBreakeven: false },
    { key: "be", label: "保本线", pct: breakevenGainPct, isBreakeven: true },
    { key: "p10", label: "+10%", pct: 10, isBreakeven: false },
    { key: "p25", label: "+25%", pct: 25, isBreakeven: false },
    { key: "p50", label: "+50%", pct: 50, isBreakeven: false },
  ];

  const scenarios = scenarioDefs.map((sc) => {
    const ratio = sc.isBreakeven ? breakevenGainRatio : sc.pct / 100;
    const price = Number((offerPrice * (1 + ratio)).toFixed(2));
    const proceeds = totalAllottedHkd * (1 + ratio);
    const sellFee = proceeds * sellFeeRate;
    const netHkd = sc.isBreakeven ? 0 : Math.round(proceeds - sellFee - totalAllottedHkd - fixedCostHkd);
    const netCny = sc.isBreakeven ? 0 : Math.round(netHkd * hkdToCny);
    const tone = sc.isBreakeven ? "be" : (netHkd > 0 ? "up" : (netHkd < 0 ? "down" : "flat"));
    return {
      key: sc.key,
      label: sc.isBreakeven ? `保本 +${breakevenGainPct.toFixed(2)}%` : sc.label,
      shortLabel: sc.label,
      pct: sc.pct,
      price,
      priceText: `HK$${price.toFixed(2)}`,
      netHkd,
      netCny,
      netHkdText: sc.isBreakeven ? "HK$0" : formatSignedInt(netHkd, "HK$"),
      netCnyText: sc.isBreakeven ? "¥0" : formatSignedInt(netCny, "¥"),
      tone,
      isBreakeven: sc.isBreakeven,
    };
  });

  const hist = extractHkHistorySummary(options.historyStats);
  let riskTone = "info";
  let riskNote = "按港交所现行新股认购规则静态测算，不含暗盘与首日涨跌预测。";
  if (hist && hist.sampleCount > 0) {
    const fmtMed = (v) => (v === null ? "—" : `${v >= 0 ? "+" : ""}${v.toFixed(1)}%`);
    const coolMed = hist.coolFirstMedian;
    const hotMed = hist.hotFirstMedian;
    const coolThreshold = Number.isFinite(coolMed) ? Math.max(2.5, coolMed) : 3.0;
    if (breakevenGainPct > coolThreshold && leverage > 1) {
      riskTone = "warn";
      riskNote = `历史样本对照（${hist.sampleCount}只）：认购不足千倍中位首日 ${fmtMed(coolMed)}（${hist.coolPositive}/${hist.coolCount}收正），当前借钱打新需涨超 +${breakevenGainPct.toFixed(2)}% 即可保本，请审慎评估借钱利息成本。`;
    } else {
      riskTone = "info";
      riskNote = `历史样本对照（${hist.sampleCount}只）：热门超购≥1000倍中位首日 ${fmtMed(hotMed)}（${hist.hotPositive}/${hist.hotCount}收正），不足千倍中位 ${fmtMed(coolMed)}（${hist.coolPositive}/${hist.coolCount}收正）。`;
    }
  }

  const marginRateForCompare = options.ratePct === undefined ? 3.88 : Math.max(0, Math.min(20, Number(options.ratePct)));
  const marginDaysForCompare = options.financingDays === undefined ? 3 : Math.max(1, Math.min(14, Number(options.financingDays) || 3));
  const cashVs10x = buildCashVs10xComparison({
    ipo,
    oneLotValueHkd,
    buyFeeRate,
    sellFeeRate,
    marginRatePct: marginRateForCompare,
    marginDays: marginDaysForCompare,
    ownCapitalInput: options.ownCapitalHkd,
    brokerApplyFeeInput: options.brokerApplyFeeHkd,
    hkdToCny,
    hist,
  });

  return {
    code: normalizeCode(ipo.code || ipo.stockCode || "CUSTOM"),
    name: ipo.name || "自定义新股",
    offerPrice,
    offerPriceText: `HK$${offerPrice.toFixed(2)}`,
    boardLotShares,
    oneLotValueHkd: Math.round(oneLotValueHkd),
    oneLotValueText: `HK$${formatInt(oneLotValueHkd)}`,
    totalAllottedHkd: Math.round(totalAllottedHkd),
    leverage,
    lotsWon,
    ratePct,
    financingDays,
    waiveOnePctFee,
    ownCapitalHkd: Math.round(ownCapitalHkd),
    borrowedHkd: Math.round(borrowedHkd),
    buyFeeRatePct: Number((buyFeeRate * 100).toFixed(4)),
    buyStatutoryFeeHkd: Number(buyStatutoryFeeHkd.toFixed(2)),
    interestHkd: Number(interestHkd.toFixed(2)),
    brokerApplyFeeHkd: Number(brokerApplyFeeHkd.toFixed(2)),
    sellFeeAtBreakevenHkd: Number(sellFeeAtBreakevenHkd.toFixed(2)),
    breakevenGainPct,
    breakevenGainText: `+${breakevenGainPct.toFixed(2)}%`,
    breakevenPrice,
    breakevenPriceText: `HK$${breakevenPrice.toFixed(2)}`,
    totalFrictionHkd,
    totalFrictionCny,
    totalFrictionText: `HK$${formatInt(totalFrictionHkd)}（约 ¥${formatInt(totalFrictionCny)}）`,
    breakdownText: `规费 HK$${Math.round(buyStatutoryFeeHkd)} · 利息 HK$${Math.round(interestHkd)} · 申购费 HK$${Math.round(brokerApplyFeeHkd)} · 卖出费 HK$${Math.round(sellFeeAtBreakevenHkd)}`,
    scenarios,
    cashVs10x,
    riskTone,
    riskNote,
  };
}

/* ============================================================================
 * 工具 3：香港高才/优才身份适配 & 7年成本 / 跨境税费测算器（2025-2026官方规则）
 * ============================================================================ */

const QMAS_12_CRITERIA = [
  { id: "q_age", group: "年龄", label: "年龄 50 岁或以下" },
  { id: "q_degree", group: "学历", label: "合资格大学硕士或博士学位" },
  { id: "q_stem", group: "学历", label: "学位属理工科(STEM：科技/工程/数学)" },
  { id: "q_lang_bi", group: "语文", label: "具备两种语言良好读写口语" },
  { id: "q_lang_en", group: "语文", label: "具备良好英文书写及口语能力" },
  { id: "q_exp_5y", group: "工作", label: "≥5年学位程度全职工作经验" },
  { id: "q_exp_mnc", group: "工作", label: "≥3年跨国公司或知名企业经验" },
  { id: "q_exp_spec", group: "工作", label: "≥3年创科/金融/国际贸易经验" },
  { id: "q_exp_intl", group: "工作", label: "≥2年国际/境外工作经验" },
  { id: "q_income", group: "收入", label: "申请前1年年薪 ≥ HK$100万" },
  { id: "q_biz_profit", group: "业务", label: "控股年盈利 ≥ HK$500万业务实体" },
  { id: "q_biz_listed", group: "业务", label: "持有上市公司 10% 以上股权" },
];

const RENEWAL_COMPLIANCE_ITEMS = [
  { id: "addr_home", tag: "两址", title: "在港惯常住所凭证", detail: "香港租约/房产证及近3个月水电煤/网络账单" },
  { id: "addr_office", tag: "两址", title: "实体办公或雇主地址", detail: "雇主香港实体办公地址或自雇独立商业租约" },
  { id: "doc_tax", tag: "两单", title: "香港税单与薪资凭证", detail: "薪俸税评税通知书 / 雇主报税表(IR56B) / 审计报告" },
  { id: "doc_bank", tag: "两单", title: "同名银行与强积金结单", detail: "强积金(MPF)供款记录、发薪流水、同名港卡月结单" },
  { id: "doc_stay", tag: "居住", title: "通常居住与出入境记录", detail: "定期赴港往来记录及在港生活联系凭证" },
  { id: "doc_renew", tag: "窗口", title: "期满前4周至3月递交续签", detail: "提前核对逗留期限，避免断签重计7年" },
];

const OVERSEAS_COUNTDOWN_TRACKS = {
  tt_a: {
    id: "tt_a",
    label: "高才 A 类",
    shortLabel: "高才A 3+3+2",
    pattern: "3+3+2",
    offsets: [0, 3, 6, 7],
    titles: ["获批激活", "首次续签", "二次续签", "满7年永居"],
  },
  tt_bc: {
    id: "tt_bc",
    label: "高才 B/C 类",
    shortLabel: "高才BC 2+3+3",
    pattern: "2+3+3",
    offsets: [0, 2, 5, 7],
    titles: ["获批激活", "首次续签", "二次续签", "满7年永居"],
  },
  qmas: {
    id: "qmas",
    label: "优才计划",
    shortLabel: "优才 3+3+2",
    pattern: "3+3+2",
    offsets: [0, 3, 6, 7],
    titles: ["获批激活", "首次续签", "二次续签", "满7年永居"],
  },
};

function pad2(n) {
  return String(Math.max(0, Math.floor(Number(n) || 0))).padStart(2, "0");
}

function fmtUtcDate(ms) {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

function fmtUtcYm(ms) {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}`;
}

function calcOverseasCountdown(approvalYmInput, trackInput, nowInput = null) {
  const trackKey = OVERSEAS_COUNTDOWN_TRACKS[trackInput] ? trackInput : "tt_bc";
  const track = OVERSEAS_COUNTDOWN_TRACKS[trackKey];
  const ymMatch = /^(\d{4})-(\d{1,2})/.exec(String(approvalYmInput || "").trim());
  let startYear = 2026;
  let startMonth = 6;
  if (ymMatch) {
    const yy = Number(ymMatch[1]);
    const mm = Number(ymMatch[2]);
    if (yy >= 2015 && yy <= 2035 && mm >= 1 && mm <= 12) {
      startYear = yy;
      startMonth = mm;
    }
  }
  const approvalYm = `${startYear}-${pad2(startMonth)}`;

  const nowObj = nowInput ? new Date(nowInput) : new Date();
  const safeNow = Number.isFinite(nowObj.getTime()) ? nowObj : new Date();
  const todayMs = Date.UTC(safeNow.getFullYear(), safeNow.getMonth(), safeNow.getDate());
  const DAY_MS = 86400000;
  const WINDOW_ADVANCE_DAYS = 28; // 到期前 4 周递交续签窗口

  const startMs = Date.UTC(startYear, startMonth - 1, 1);
  const prMs = Date.UTC(startYear + 7, startMonth - 1, 1);
  const total7yDays = Math.max(1, Math.round((prMs - startMs) / DAY_MS));
  const rawElapsedDays = Math.floor((todayMs - startMs) / DAY_MS);
  const elapsedDays = Math.max(0, Math.min(total7yDays, rawElapsedDays));
  const progressPct = Math.max(0, Math.min(100, Math.round((elapsedDays / total7yDays) * 100)));

  // 找下一个未到期的续签或永居节点
  const milestoneDates = track.offsets.map((off) => Date.UTC(startYear + off, startMonth - 1, 1));
  let nextIdx = -1;
  for (let i = 1; i < milestoneDates.length; i += 1) {
    if (milestoneDates[i] >= todayMs) {
      nextIdx = i;
      break;
    }
  }

  const nodes = track.offsets.map((off, idx) => {
    const ms = milestoneDates[idx];
    const windowMs = idx === 0 ? ms : (ms - WINDOW_ADVANCE_DAYS * DAY_MS);
    let status = "upcoming";
    let statusLabel = idx === 0 ? "待激活" : `第${off}年`;
    if (todayMs >= ms) {
      status = "done";
      statusLabel = idx === 0 ? "已起算" : "已过节点";
    } else if (idx === nextIdx) {
      status = "next";
      statusLabel = todayMs >= windowMs ? "可递交" : "下一节点";
    }
    return {
      step: idx + 1,
      yearOffset: off,
      title: track.titles[idx],
      dateText: fmtUtcYm(ms),
      fullDateText: fmtUtcDate(ms),
      windowDateText: fmtUtcDate(windowMs),
      status,
      statusLabel,
    };
  });

  const targetNode = nextIdx >= 1 ? nodes[nextIdx] : nodes[nodes.length - 1];
  const targetMs = nextIdx >= 1 ? milestoneDates[nextIdx] : prMs;
  const targetWindowMs = targetMs - WINDOW_ADVANCE_DAYS * DAY_MS;
  const rawDaysToWindow = Math.ceil((targetWindowMs - todayMs) / DAY_MS);
  const rawDaysToExpiry = Math.ceil((targetMs - todayMs) / DAY_MS);
  const rawDaysToPr = Math.ceil((prMs - todayMs) / DAY_MS);

  const daysToNextWindow = Math.max(0, rawDaysToWindow);
  const daysToPr = Math.max(0, rawDaysToPr);
  const windowOpen = rawDaysToWindow <= 0 && rawDaysToExpiry > 0;
  const prReached = rawDaysToPr <= 0;

  let windowStatusText = `窗口 ${fmtUtcDate(targetWindowMs)} 开启`;
  if (prReached) {
    windowStatusText = "已满 7 年，可核验通常居住后申永居";
  } else if (windowOpen) {
    windowStatusText = `已进入${targetNode.title}前 4 周递交窗（距到期 ${Math.max(0, rawDaysToExpiry)} 天）`;
  } else if (rawElapsedDays < 0) {
    windowStatusText = `预计 ${approvalYm} 激活 · 窗口 ${fmtUtcDate(targetWindowMs)}`;
  }

  return {
    approvalYm,
    track: track.id,
    trackLabel: track.label,
    patternLabel: track.pattern,
    nextNodeTitle: targetNode.title,
    nextNodeDateText: targetNode.dateText,
    nextWindowDateText: fmtUtcDate(targetWindowMs),
    daysToNextWindow,
    daysToNextWindowText: prReached ? "已满7年" : (windowOpen ? "窗口已开" : `${formatInt(daysToNextWindow)} 天`),
    windowOpen,
    windowStatusText,
    prDateText: fmtUtcYm(prMs),
    prFullDateText: fmtUtcDate(prMs),
    daysToPr,
    daysToPrText: prReached ? "已达7年" : `${formatInt(daysToPr)} 天`,
    prReached,
    elapsedDays,
    progressPct,
    progressLabel: prReached
      ? "7 年周期已满（100%）"
      : (rawElapsedDays < 0 ? `距激活还有 ${formatInt(Math.abs(rawElapsedDays))} 天（0%）` : `已满 ${formatInt(elapsedDays)} 天 · 进度 ${progressPct}%`),
    nodes,
    tip: "香港入境处一般于逗留期限届满前 4 周开放续签递交，请提前备齐两址两单，避免断签重计 7 年。",
  };
}

function calcOverseasPlan(options = {}) {
  const ageBand = options.ageBand === "gt50" ? "gt50" : "le50";
  const degree = ["top100_master", "top100_bachelor", "other_bachelor", "below"].includes(options.degree)
    ? options.degree
    : "top100_bachelor";
  const incomeBand = ["ge250", "100_250", "50_100", "lt50"].includes(options.incomeBand)
    ? options.incomeBand
    : "100_250";
  const familySize = Math.max(1, Math.min(6, Math.round(Number(options.familySize) || 3)));
  const renewalPath = ["employed", "self_employed", "explore"].includes(options.renewalPath)
    ? options.renewalPath
    : "employed";
  const investWan = Math.max(10, Math.min(5000, Number(options.investWan) || 100));
  const hkdToCny = Number.isFinite(Number(options.hkdToCny)) && Number(options.hkdToCny) > 0
    ? Number(options.hkdToCny)
    : DEFAULT_HKD_TO_CNY;

  const userChecks = (options.qmasChecks && typeof options.qmasChecks === "object") ? options.qmasChecks : {};
  const autoDefaults = {
    q_age: ageBand === "le50",
    q_degree: degree === "top100_master",
    q_income: incomeBand === "ge250" || incomeBand === "100_250",
  };
  const qmasItems = QMAS_12_CRITERIA.map((item) => {
    const hasExplicit = Object.prototype.hasOwnProperty.call(userChecks, item.id);
    const checked = hasExplicit ? Boolean(userChecks[item.id]) : Boolean(autoDefaults[item.id]);
    return { ...item, checked };
  });
  const qmasScore = qmasItems.filter((x) => x.checked).length;
  const qmasEligible = qmasScore >= 6;

  // 官方高才/优才路径匹配
  const ttpsA = incomeBand === "ge250";
  const ttpsBC = degree === "top100_bachelor" || degree === "top100_master";
  let matchCode = "none";
  let matchTitle = "暂不建议盲申，避免白交中介费";
  let matchBadge = "暂未达标";
  let matchTone = "muted";
  let matchSummary = `暂未满足高才通硬门槛，优才自评 ${qmasScore}/12 项（需达 6 项）；建议先逐项核实 12 项细则或评估进修/工作路径。`;
  let firstVisaYears = 2;

  if (ttpsA) {
    matchCode = "ttps_a";
    matchTitle = "优先推荐：香港高才通 A 类";
    matchBadge = "高才 A 类";
    matchTone = "gold";
    firstVisaYears = 3;
    matchSummary = "申请前1年税前年薪达 HK$250万，不限学历与配额，首签 3 年；须备齐完税证明与对应收入流水。";
  } else if (ttpsBC) {
    matchCode = "ttps_bc";
    matchTitle = "优先推荐：香港高才通 B / C 类";
    matchBadge = "高才 B/C 类";
    matchTone = "navy";
    firstVisaYears = 2;
    matchSummary = `合资格百强本科背景：近5年满3年工作经验可申 B 类（无配额）；毕业5年内经验不足3年可申 C 类（年配额1万）；首签 2 年${qmasEligible ? "，同时优才已达 6/12 项也可备选" : ""}。`;
  } else if (qmasEligible) {
    matchCode = "qmas";
    matchTitle = "建议评估：香港优才计划（QMAS）";
    matchBadge = `优才 ${qmasScore}/12 达标`;
    matchTone = "navy";
    firstVisaYears = 3;
    matchSummary = `已满足 2024.11 新政 ${qmasScore}/12 项评核准则（基本门槛 6/12），首签 3 年；官方线上即可自助递交。`;
  }

  // 2025-2026 香港入境处两级制官方收费（HK$600 申请费 + HK$1,300 签发费/人）
  const officialApplyPerPersonHkd = 600;
  const officialVisaPerPersonHkd = 1300;
  const officialFirstPerPersonHkd = officialApplyPerPersonHkd + officialVisaPerPersonHkd; // HK$1,900
  const official7yPerPersonHkd = officialFirstPerPersonHkd + officialVisaPerPersonHkd * 2; // HK$4,500（1首签+2续签基础签证费）
  const officialFirstFamilyHkd = officialFirstPerPersonHkd * familySize;
  const official7yFamilyHkd = official7yPerPersonHkd * familySize;
  const officialFirstFamilyCny = Math.round(officialFirstFamilyHkd * hkdToCny);
  const official7yFamilyCny = Math.round(official7yFamilyHkd * hkdToCny);

  const agencyLowCny = 15000;
  const agencyHighCny = 68000;
  const agencyMidCny = 38000;
  const diyVsAgencyDiffLow = Math.max(0, agencyLowCny - officialFirstFamilyCny);
  const diyVsAgencyDiffHigh = Math.max(0, agencyHighCny - officialFirstFamilyCny);

  // 7 年续签周期成本拆解（在港受雇 vs 赴港自雇）
  const renewalModels = {
    employed: {
      id: "employed",
      label: "在港受雇续签",
      riskLevel: "合规成本低",
      rows: [
        { label: `官方7年行政签证费（${familySize}人）`, value: `约 HK$${formatInt(official7yFamilyHkd)}（¥${formatInt(official7yFamilyCny)}）` },
        { label: "公司注册/年审审计费", value: "HK$0（无需开公司）" },
        { label: "核心续签核验点", value: "真实受雇合约 + 市场水平薪资 + 强积金(MPF) + 薪俸税单" },
      ],
      totalRangeText: `7年直接行政费约 ¥${(official7yFamilyCny / 10000).toFixed(2)}万（不含在港日常食宿通勤）`,
      caution: "核心在于雇主真实运营与本人按时缴纳强积金及薪俸税，保留完整出入境及住址记录。",
    },
    self_employed: {
      id: "self_employed",
      label: "赴港创业 / 自雇续签",
      riskLevel: "须真实运营",
      rows: [
        { label: `官方7年行政签证费（${familySize}人）`, value: `约 HK$${formatInt(official7yFamilyHkd)}（¥${formatInt(official7yFamilyCny)}）` },
        { label: "公司注册+秘书年审+做账审计", value: "约 HK$1.5万–3万/年（7年约 HK$10.5万–21万）" },
        { label: "真实办公/业务/强积金与薪俸", value: "约 HK$6万–18万/年（视实际业务流水而定）" },
      ],
      totalRangeText: "7年综合维持成本约 ¥45万–¥130万+（显著高于申请费，须提前算清）",
      caution: "入境处严查空壳挂靠：自雇须具备真实香港办公地址、真实合同流水、经审计财报及合理雇员/强积金记录。",
    },
    explore: {
      id: "explore",
      label: "先测算暂缓决定",
      riskLevel: "理性对照",
      rows: [
        { label: `官方DIY首签费（${familySize}人）`, value: `HK$${formatInt(officialFirstFamilyHkd)}（约 ¥${formatInt(officialFirstFamilyCny)}）` },
        { label: `官方7年基础签证费（${familySize}人）`, value: `HK$${formatInt(official7yFamilyHkd)}（约 ¥${formatInt(official7yFamilyCny)}）` },
        { label: "市面常见中介报价区间", value: "¥1.5万–¥6.8万（不含后续自雇运营支出）" },
      ],
      totalRangeText: `官方DIY与市面中介首签差价约 ¥${(diyVsAgencyDiffLow / 10000).toFixed(1)}万–¥${(diyVsAgencyDiffHigh / 10000).toFixed(1)}万`,
      caution: "申请前务必先明确2–3年后的真实续签路径（受雇或真实业务），再决定是否递交。",
    },
  };

  // 跨境投资股息与资本利得税费对比（按 investWan × 4% 静态股息举例）
  const sampleDividendCny = Math.round(investWan * 10000 * 0.04);
  const taxComparison = [
    {
      id: "us_w8",
      market: "美股免多扣税(W-8BEN)",
      capGains: "利得 0%",
      dividendRule: "填表股息预扣 10%（未填 30%）",
      estTaxCny: Math.round(sampleDividendCny * 0.10),
      estTaxText: `约 ¥${formatInt(sampleDividendCny * 0.10)}/年`,
      tip: "SGOV 等美国短债 ETF 通常符合免税条件，股息豁免预扣税",
    },
    {
      id: "hk_direct",
      market: "港股（直投 vs 港股通）",
      capGains: "利得 0%",
      dividendRule: "直投 H 股 10%｜港股通 20%",
      estTaxCny: Math.round(sampleDividendCny * 0.10),
      estTaxText: `直投 ¥${formatInt(sampleDividendCny * 0.10)} vs 港股通 ¥${formatInt(sampleDividendCny * 0.20)}`,
      tip: "香港本地蓝筹/红筹直投常为 0%，港股通 H 股息差达 10%",
    },
    {
      id: "a_share",
      market: "A 股（满1年 vs 短持）",
      capGains: "利得 0%",
      dividendRule: "满1年 0%｜≤1月 20%｜ETF 0%",
      estTaxCny: 0,
      estTaxText: `满1年 ¥0 vs 短持 ¥${formatInt(sampleDividendCny * 0.20)}`,
      tip: "公募红利 ETF 分红免个人所得税；个股持满1年免征",
    },
    {
      id: "residency_183",
      market: "税务居民 183 天线",
      capGains: "合规申报",
      dividendRule: "内地居满183天属内地税务居民",
      estTaxCny: null,
      estTaxText: "境外所得依法申报",
      tip: "跨境税务认定以两地税法与持牌税务师口径为准",
    },
  ];

  const complianceChecks = (options.complianceChecks && typeof options.complianceChecks === "object")
    ? options.complianceChecks
    : {};
  const checklist = RENEWAL_COMPLIANCE_ITEMS.map((item) => ({
    ...item,
    checked: Boolean(complianceChecks[item.id]),
  }));
  const checkedComplianceCount = checklist.filter((x) => x.checked).length;

  const defaultTrack = matchCode === "ttps_a" ? "tt_a" : (matchCode === "qmas" ? "qmas" : "tt_bc");
  const countdown = calcOverseasCountdown(
    options.approvalYm || "2026-06",
    options.countdownTrack || defaultTrack,
    options.nowDate || null,
  );

  return {
    inputs: {
      ageBand,
      degree,
      incomeBand,
      familySize,
      renewalPath,
      investWan,
      approvalYm: countdown.approvalYm,
      countdownTrack: countdown.track,
    },
    match: {
      code: matchCode,
      title: matchTitle,
      badge: matchBadge,
      tone: matchTone,
      summary: matchSummary,
      firstVisaYears,
    },
    countdown,
    qmas: {
      score: qmasScore,
      threshold: 6,
      total: 12,
      eligible: qmasEligible,
      items: qmasItems,
    },
    fees: {
      perPersonApplyHkd: officialApplyPerPersonHkd,
      perPersonVisaHkd: officialVisaPerPersonHkd,
      perPersonFirstHkd: officialFirstPerPersonHkd,
      perPerson7yHkd: official7yPerPersonHkd,
      familyFirstHkd: officialFirstFamilyHkd,
      familyFirstCny: officialFirstFamilyCny,
      family7yHkd: official7yFamilyHkd,
      family7yCny: official7yFamilyCny,
      familyFirstText: `HK$${formatInt(officialFirstFamilyHkd)}（约 ¥${formatInt(officialFirstFamilyCny)}）`,
      family7yText: `HK$${formatInt(official7yFamilyHkd)}（约 ¥${(official7yFamilyCny / 10000).toFixed(2)}万）`,
      agencyRangeText: "¥1.5万–¥6.8万",
      agencyLowCny,
      agencyHighCny,
      diyBarPct: Math.max(8, Math.min(45, Math.round((official7yFamilyCny / agencyHighCny) * 100))),
      agencyBarPct: 100,
      savingHint: `相比市面常见中介报价（约 ¥${(agencyMidCny / 10000).toFixed(1)}万），官方 DIY 首签行政费仅 ¥${formatInt(officialFirstFamilyCny)}`,
    },
    renewal: renewalModels[renewalPath],
    tax: {
      investWan,
      sampleDividendCny,
      sampleDividendText: `¥${formatInt(sampleDividendCny)}`,
      rows: taxComparison,
    },
    checklist,
    checkedComplianceCount,
  };
}

/* ============================================================================
 * 工具 4：聪明钱 × 低估区交叉雷达（显式标注 Put/Call 期权并剔除出做多共识）
 * ============================================================================ */

const GURU_SHORT_NAME = {
  buffett: "巴菲特",
  ackman: "阿克曼",
  burry: "伯里",
  wood: "木头姐",
  lilu: "李录",
  druckenmiller: "德鲁肯米勒",
  dalio: "达利欧",
  munger: "芒格",
  leopold: "利奥波德",
  "jpm-china-growth": "摩根中国",
  "fidelity-china-special": "富达中国",
  "value-partners-classic": "惠理价值",
  "chinaamc-largecap": "华夏大盘",
  "fullgoal-tianhui": "富国天惠",
  "xq-herun": "兴全合润",
};

const RADAR_CANONICAL = [
  [/^(GOOG|GOOGL|ALPHABET(\s+INC)?)$/i, "GOOGL", "谷歌", "us"],
  [/^(NVDA|NVIDIA(\s+CORP(ORATION)?)?)$/i, "NVDA", "英伟达", "us"],
  [/^(AAPL|APPLE(\s+INC)?)$/i, "AAPL", "苹果", "us"],
  [/^(MSFT|MICROSOFT(\s+CORP(ORATION)?)?)$/i, "MSFT", "微软", "us"],
  [/^(AMZN|AMAZON(\s+COM)?(\s+INC)?)$/i, "AMZN", "亚马逊", "us"],
  [/^(META|META\s+PLATFORMS(\s+INC)?)$/i, "META", "Meta", "us"],
  [/^(TSLA|TESLA(\s+INC)?)$/i, "TSLA", "特斯拉", "us"],
  [/^(UBER|UBER\s+TECHNOLOGIES(\s+INC)?)$/i, "UBER", "优步", "us"],
  [/^(NFLX|NETFLIX(\s+INC)?)$/i, "NFLX", "奈飞", "us"],
  [/^(COIN|COINBASE(\s+GLOBAL)?(\s+INC)?)$/i, "COIN", "Coinbase", "us"],
  [/^(PLTR|PALANTIR(\s+TECHNOLOGIES)?(\s+INC)?)$/i, "PLTR", "Palantir", "us"],
  [/^(AVGO|BROADCOM(\s+INC)?)$/i, "AVGO", "博通", "us"],
  [/^(AMD|ADVANCED\s+MICRO\s+DEVICES(\s+INC)?)$/i, "AMD", "AMD", "us"],
  [/^(MA|MASTERCARD(\s+INC)?)$/i, "MA", "万事达", "us"],
  [/^(V|VISA(\s+INC)?)$/i, "V", "Visa", "us"],
  [/^(BRK\.?B|BERKSHIRE\s+HATHAWAY.*)$/i, "BRK.B", "伯克希尔", "us"],
  [/^(TSM|TSMC|TAIWAN\s+SEMICONDUCTOR(\s+MANUFACTURING(\s+CO\s+LTD)?)?|台积电)$/i, "TSM", "台积电", "us"],
  [/^(0?700|TENCENT(\s+HOLDINGS?(\s+LTD)?)?|腾讯控股)$/i, "0700.HK", "腾讯控股", "hk"],
  [/^(9988|BABA|ALIBABA(\s+GROUP(\s+HOLDING\s+LTD)?)?|阿里巴巴(-W)?)$/i, "BABA", "阿里巴巴", "hk"],
  [/^(PDD|PINDUODUO(\s+INC)?|PDD\s+HOLDINGS(\s+INC)?|拼多多)$/i, "PDD", "拼多多", "us"],
  [/^(9999|NTES|NETEASE(\s+INC)?|网易(-S)?)$/i, "9999.HK", "网易", "hk"],
  [/^(2318|PING\s+AN\s+INSURANCE.*|中国平安)$/i, "2318.HK", "中国平安", "hk"],
  [/^(2899|ZIJIN\s+MINING.*|紫金矿业)$/i, "2899.HK", "紫金矿业", "hk"],
  [/^(600036|3968|CHINA\s+MERCHANTS\s+BANK.*|招商银行)$/i, "600036", "招商银行", "a"],
  [/^(600941|0941|CHINA\s+MOBILE.*|中国移动)$/i, "600941", "中国移动", "a"],
  [/^(300750|CATL|CONTEMPORARY\s+AMPEREX.*|宁德时代)$/i, "300750", "宁德时代", "a"],
  [/^(300308|ZHONGJI\s+INNOLIGHT|中际旭创)$/i, "300308", "中际旭创", "a"],
  [/^(600519|KWEICHOW\s+MOUTAI.*|贵州茅台)$/i, "600519", "贵州茅台", "a"],
  [/^(688041|HYGON|海光信息)$/i, "688041", "海光信息", "a"],
  [/^(BAC|BANK\s+OF\s+AMER(ICA)?(\s+CORP)?)$/i, "BAC", "美国银行", "us"],
  [/^(MU|MICRON(\s+TECHNOLOGY(\s+INC)?)?|美光(科技)?)$/i, "MU", "美光科技", "us"],
  [/^(AXP|AMERICAN\s+EXPRESS(\s+CO)?|美国运通)$/i, "AXP", "美国运通", "us"],
  [/^(KO|COCA[-\s]?COLA(\s+CO)?|可口可乐)$/i, "KO", "可口可乐", "us"],
  [/^(0?981|SMIC|SEMICONDUCTOR\s+MANUFACTURING\s+INT.*|中芯国际)$/i, "0981.HK", "中芯国际", "hk"],
  [/^(3690|MEITUAN(-W)?|美团(-W)?)$/i, "3690.HK", "美团", "hk"],
];

const GURU_QUOTE_ALIASES = {
  BABA: ["BABA", "9988.HK", "9988"],
  "9988.HK": ["9988.HK", "BABA", "9988"],
  "0700.HK": ["0700.HK", "00700.HK", "0700", "700"],
  "2318.HK": ["2318.HK", "02318.HK", "2318"],
  "0981.HK": ["0981.HK", "00981.HK", "0981", "981"],
  "3690.HK": ["3690.HK", "03690.HK", "3690"],
  "300750": ["300750.SZ", "300750"],
  "600519": ["600519.SH", "600519"],
};

function stripHkLeadingZeros(norm) {
  return /^\d{1,5}$/.test(norm) ? norm.replace(/^0+/, "") || "0" : "";
}

function findGuruQuote(snapshot, rawCode) {
  const map = snapshot && snapshot.guruQuotes;
  if (!map || typeof map !== "object") return null;
  const upper = String(rawCode || "").trim().toUpperCase();
  if (!upper) return null;
  const norm = normalizeCode(upper);
  const candidates = new Set([
    upper,
    norm,
    `${norm}.HK`,
    `${norm}.SH`,
    `${norm}.SZ`,
    ...(GURU_QUOTE_ALIASES[upper] || []),
    ...(GURU_QUOTE_ALIASES[norm] || []),
  ]);
  for (const cand of candidates) {
    if (map[cand] && typeof map[cand] === "object") {
      return { key: cand, quote: map[cand] };
    }
  }
  const hkDigits = stripHkLeadingZeros(norm);
  for (const [k, val] of Object.entries(map)) {
    if (!val || typeof val !== "object") continue;
    const kUpper = String(k).trim().toUpperCase();
    const kNorm = normalizeCode(kUpper);
    if (kUpper === upper || kNorm === norm) return { key: k, quote: val };
    if (hkDigits && stripHkLeadingZeros(kNorm) === hkDigits) return { key: k, quote: val };
    const sym = String(val.symbol || val.code || "").trim().toUpperCase();
    if (sym) {
      const sNorm = normalizeCode(sym);
      if (sym === upper || sNorm === norm) return { key: k, quote: val };
      if (hkDigits && stripHkLeadingZeros(sNorm) === hkDigits) return { key: k, quote: val };
    }
  }
  return null;
}

function boundsFromGuruQuote(q) {
  let low = Number(q && q.low52w) || 0;
  let high = Number(q && q.high52w) || 0;
  if (high > low && low > 0) return { low, high };
  const klines = Array.isArray(q && q.klines) ? q.klines : [];
  if (klines.length >= 5) {
    const lows = [];
    const highs = [];
    for (const bar of klines) {
      if (Array.isArray(bar) && bar.length >= 4) {
        const h = Number(bar[1]);
        const l = Number(bar[2]);
        if (Number.isFinite(l) && l > 0) lows.push(l);
        if (Number.isFinite(h) && h > 0) highs.push(h);
      } else if (bar && typeof bar === "object") {
        const l = Number(bar.low ?? bar.l ?? bar.close ?? bar.c);
        const h = Number(bar.high ?? bar.h ?? bar.close ?? bar.c);
        if (Number.isFinite(l) && l > 0) lows.push(l);
        if (Number.isFinite(h) && h > 0) highs.push(h);
      }
    }
    if (lows.length && highs.length) {
      low = Math.min(...lows);
      high = Math.max(...highs);
      if (high > low && low > 0) return { low, high };
    }
  }
  const history = Array.isArray(q && q.history) ? q.history : [];
  const closes = history.map((v) => Number(v && typeof v === "object" ? v.close : v)).filter((v) => Number.isFinite(v) && v > 0);
  if (closes.length >= 5) {
    low = Math.min(...closes);
    high = Math.max(...closes);
    if (high > low && low > 0) return { low, high };
  }
  return { low: 0, high: 0 };
}

function canonicalizeRadarHolding(ticker, issuer) {
  const raw = String(ticker || "").trim();
  const cleanTicker = raw.replace(/\.(SH|SZ|US)$/i, "").replace(/[.,]+$/g, "").trim();
  const cleanIssuer = String(issuer || "").trim().replace(/[.,]+$/g, "").replace(/\s+/g, " ");
  if (!cleanTicker || cleanTicker === "现金") return null;
  for (const [pattern, code, zhName, market] of RADAR_CANONICAL) {
    if (pattern.test(cleanTicker) || (cleanIssuer && pattern.test(cleanIssuer))) {
      return { code, name: zhName, market };
    }
  }
  const upper = cleanTicker.toUpperCase();
  if (/^[A-Z]{1,5}(\.[A-Z])?$/.test(upper)) {
    return { code: upper, name: cleanIssuer || upper, market: "us" };
  }
  return { code: cleanTicker, name: cleanTicker, market: "a" };
}

function isAddedChange(holding) {
  const ct = String((holding && holding.changeType) || "").toLowerCase();
  const lbl = String((holding && holding.changeLabel) || "");
  if (ct === "up" || ct === "new") return true;
  return /增持|新进/.test(lbl);
}

function buildSmartMoneyRadar(snapshot, options = {}) {
  const filter = ["all", "consensus", "low", "added"].includes(options.filter) ? options.filter : "all";
  const investors = Array.isArray(snapshot && snapshot.investors) ? snapshot.investors : [];
  const usStocks = (snapshot && snapshot.us && snapshot.us.stocks) || [];
  const aQuotes = (snapshot && snapshot.aShare && snapshot.aShare.quotes) || [];
  const hkAll = [
    ...((snapshot && snapshot.hk && snapshot.hk.listings) || []),
    ...((snapshot && snapshot.hk && snapshot.hk.history) || []),
  ];

  const usByCode = new Map(usStocks.map((s) => [String(s.symbol || "").toUpperCase(), s]));
  const aByCode = new Map(aQuotes.map((q) => [normalizeCode(q.code), q]));
  const hkByCode = new Map(hkAll.map((h) => [normalizeCode(h.code || h.stockCode), h]));
  const profileNameMap = new Map(SMART_MONEY_PROFILES.map((p) => [p.id, p.name]));

  const buckets = new Map();

  for (const inv of investors) {
    if (!inv || !Array.isArray(inv.holdings)) continue;
    const invId = String(inv.id || "");
    const shortName = GURU_SHORT_NAME[invId] || profileNameMap.get(invId) || inv.name || invId;

    for (const h of inv.holdings) {
      if (!h) continue;
      const entity = canonicalizeRadarHolding(h.ticker, h.issuer);
      if (!entity) continue;

      if (!buckets.has(entity.code)) {
        buckets.set(entity.code, {
          code: entity.code,
          name: entity.name,
          market: entity.market,
          longByInv: new Map(),
          optionHolders: [],
        });
      }
      const bucket = buckets.get(entity.code);
      const putCallRaw = String(h.putCall || "").trim();
      const weightNum = Number.isFinite(Number(h.weight)) ? Number(h.weight) : 0;
      const added = isAddedChange(h);
      const changeLabel = String(h.changeLabel || "").trim();

      if (putCallRaw) {
        const optType = /put/i.test(putCallRaw) ? "Put" : (/call/i.test(putCallRaw) ? "Call" : putCallRaw);
        bucket.optionHolders.push({
          id: invId,
          shortName,
          putCall: optType,
          weight: Number(weightNum.toFixed(1)),
          changeLabel,
        });
      } else {
        const prev = bucket.longByInv.get(invId);
        if (prev) {
          prev.weight = Number((prev.weight + weightNum).toFixed(1));
          if (added) {
            prev.added = true;
            if (changeLabel) prev.changeLabel = changeLabel;
          }
        } else {
          bucket.longByInv.set(invId, {
            id: invId,
            shortName,
            weight: Number(weightNum.toFixed(1)),
            added,
            changeLabel,
          });
        }
      }
    }
  }

  const assembled = [];
  for (const bucket of buckets.values()) {
    const usMatch = usByCode.get(bucket.code.toUpperCase());
    const aMatch = aByCode.get(normalizeCode(bucket.code));
    const hkMatch = hkByCode.get(normalizeCode(bucket.code));
    const guruMatch = (!usMatch && !aMatch && !hkMatch) ? findGuruQuote(snapshot, bucket.code) : null;

    const longHolders = [...bucket.longByInv.values()].sort((a, b) => b.weight - a.weight);
    const longConsensusCount = longHolders.length;
    const hasPutOption = bucket.optionHolders.some((o) => o.putCall === "Put");
    const hasCallOption = bucket.optionHolders.some((o) => o.putCall === "Call");
    const hasLiveQuote = Boolean(usMatch || aMatch || hkMatch || guruMatch);

    // 只保留有实时行情交集，或 >=2 家顶级机构正股共识的标的
    if (!hasLiveQuote && longConsensusCount < 2) continue;

    let market = bucket.market;
    let marketBadge = "美股";
    let detailId = bucket.code;
    let price = 0;
    let priceText = "机构共识";
    let changePct = 0;
    let changeText = "季报披露";
    let changeTone = "flat";
    let low52w = 0;
    let high52w = 0;
    let pct52w = null;
    let drawdownPct = null;
    let lowLabel = "";
    let highLabel = "";

    if (usMatch) {
      market = "us";
      marketBadge = "美股";
      detailId = usMatch.symbol;
      price = Number(usMatch.price) || 0;
      changePct = Number(usMatch.changePercent) || 0;
      priceText = price > 0 ? `$${price.toFixed(2)}` : "—";
      changeText = `${changePct >= 0 ? "+" : ""}${changePct.toFixed(2)}%`;
      changeTone = changePct > 0 ? "up" : (changePct < 0 ? "down" : "flat");
      low52w = Number(usMatch.low52w) || 0;
      high52w = Number(usMatch.high52w) || 0;
      if (price > 0 && high52w > low52w) {
        pct52w = Math.max(0, Math.min(100, Math.round(((price - low52w) / (high52w - low52w)) * 100)));
        drawdownPct = Number((((price - high52w) / high52w) * 100).toFixed(1));
        lowLabel = `52周低 $${low52w.toFixed(0)}`;
        highLabel = `52周高 $${high52w.toFixed(0)}`;
      }
    } else if (aMatch) {
      market = "a";
      marketBadge = "A股";
      detailId = normalizeCode(aMatch.code);
      price = Number(aMatch.currentPrice) || 0;
      changePct = Number(aMatch.changePercent) || 0;
      priceText = price > 0 ? `¥${price.toFixed(2)}` : "—";
      changeText = `${changePct >= 0 ? "+" : ""}${changePct.toFixed(2)}%`;
      changeTone = changePct > 0 ? "up" : (changePct < 0 ? "down" : "flat");
      low52w = Number(aMatch.low52w) || 0;
      high52w = Number(aMatch.high52w) || 0;
      if (price > 0 && high52w > low52w) {
        pct52w = Math.max(0, Math.min(100, Math.round(((price - low52w) / (high52w - low52w)) * 100)));
        drawdownPct = Number((((price - high52w) / high52w) * 100).toFixed(1));
        lowLabel = `52周低 ¥${low52w.toFixed(2)}`;
        highLabel = `52周高 ¥${high52w.toFixed(2)}`;
      }
    } else if (hkMatch) {
      market = "hk";
      marketBadge = "港股";
      detailId = `hk-${normalizeCode(hkMatch.code || hkMatch.stockCode)}`;
      price = parseOfferPriceNum(hkMatch.offerPrice || hkMatch.offerPriceValue);
      priceText = price > 0 ? `HK$${price.toFixed(2)}` : "港股样本";
    } else if (guruMatch) {
      const q = guruMatch.quote;
      const keyUpper = String(guruMatch.key || "").toUpperCase();
      const qMarket = ["hk", "us", "a"].includes(q.market)
        ? q.market
        : (/\.HK$/i.test(keyUpper) || q.currency === "HKD"
          ? "hk"
          : (/\.(SH|SZ)$/i.test(keyUpper) || q.currency === "CNY" || /^\d{6}$/.test(normalizeCode(keyUpper)) ? "a" : "us"));
      market = qMarket;
      marketBadge = qMarket === "hk" ? "港股" : (qMarket === "a" ? "A股" : "美股");
      detailId = String(q.symbol || q.code || guruMatch.key);
      const curr = q.currency === "HKD" || qMarket === "hk" ? "HK$" : (q.currency === "CNY" || qMarket === "a" ? "¥" : "$");
      price = Number(q.price ?? q.currentPrice) || 0;
      changePct = Number(q.changePercent ?? q.changePct) || 0;
      priceText = price > 0 ? `${curr}${price.toFixed(2)}` : "机构共识";
      if (price > 0) {
        changeText = `${changePct >= 0 ? "+" : ""}${changePct.toFixed(2)}%`;
        changeTone = changePct > 0 ? "up" : (changePct < 0 ? "down" : "flat");
      }
      const bounds = boundsFromGuruQuote(q);
      low52w = bounds.low;
      high52w = bounds.high;
      if (price > 0 && high52w > low52w) {
        pct52w = Math.max(0, Math.min(100, Math.round(((price - low52w) / (high52w - low52w)) * 100)));
        drawdownPct = Number((((price - high52w) / high52w) * 100).toFixed(1));
        const hasExplicit52w = Number(q.high52w) > Number(q.low52w) && Number(q.low52w) > 0;
        const prefix = hasExplicit52w ? "52周" : "近期";
        lowLabel = `${prefix}低 ${curr}${low52w.toFixed(qMarket === "us" ? 0 : 2)}`;
        highLabel = `${prefix}高 ${curr}${high52w.toFixed(qMarket === "us" ? 0 : 2)}`;
      }
    } else {
      marketBadge = market === "hk" ? "港股共识" : (market === "a" ? "A股共识" : "机构共识");
      detailId = `overlap-${bucket.code.replace(/\.HK$/i, "")}`;
    }

    const isLowZone = pct52w !== null && pct52w <= 35;
    const hasAdded = longHolders.some((x) => x.added);
    const totalLongWeight = Number(longHolders.reduce((s, x) => s + x.weight, 0).toFixed(1));

    const guruSummary = longHolders.length
      ? longHolders.slice(0, 3).map((g) => {
        const wText = g.weight > 0 ? ` ${g.weight}%` : "";
        const addTag = g.added ? "(增)" : "";
        return `${g.shortName}${wText}${addTag}`;
      }).join(" · ")
      : "仅期权持仓（无正股共识）";

    const putHolders = bucket.optionHolders.filter((o) => o.putCall === "Put");
    const callHolders = bucket.optionHolders.filter((o) => o.putCall === "Call");
    const optionWarning = hasPutOption
      ? "看跌期权（对冲或看空，勿当正股抄作业）"
      : (hasCallOption ? "看涨期权（非正股持仓，注意波动风险）" : "");
    const optionDetail = putHolders.length
      ? `${putHolders.map((o) => `${o.shortName}持有看跌期权 ${o.weight}%`).join("、")}，已从做多共识中剔除`
      : (callHolders.length ? `${callHolders.map((o) => `${o.shortName}持有看涨期权 ${o.weight}%`).join("、")}，未计入正股共识` : "");

    let zoneBadge = "";
    let zoneTone = "mid";
    if (pct52w !== null) {
      if (pct52w <= 35) {
        zoneBadge = `52周 ${pct52w}% · 低位区`;
        zoneTone = "low";
      } else if (pct52w >= 75) {
        zoneBadge = `52周 ${pct52w}% · 高位区`;
        zoneTone = "high";
      } else {
        zoneBadge = `52周 ${pct52w}% · 中枢区`;
        zoneTone = "mid";
      }
    } else if (longConsensusCount >= 2) {
      zoneBadge = `${longConsensusCount}家机构共识`;
      zoneTone = "gold";
    }

    assembled.push({
      key: `${market}:${bucket.code}`,
      code: bucket.code,
      name: bucket.name,
      market,
      marketBadge,
      detailId,
      canOpenDetail: Boolean(usMatch || aMatch || hkMatch || guruMatch),
      canWatch: Boolean(usMatch || aMatch),
      price,
      priceText,
      changePct,
      changeText,
      changeTone,
      pct52w,
      thumbPct: pct52w === null ? 50 : Math.max(5, Math.min(95, pct52w)),
      drawdownPct,
      drawdownText: drawdownPct !== null ? `距高点 ${drawdownPct}%` : "",
      lowLabel,
      highLabel,
      isLowZone,
      zoneBadge,
      zoneTone,
      longHolders,
      longConsensusCount,
      optionHolders: bucket.optionHolders,
      hasPutOption,
      hasCallOption,
      optionWarning,
      optionDetail,
      hasAdded,
      totalLongWeight,
      guruSummary,
    });
  }

  // 排序：双大佬共识且低位区 > 单大佬低位区 > 多大佬共识 > 季报增持 > 权重总和
  const priorityScore = (it) => {
    let s = 0;
    if (it.isLowZone && it.longConsensusCount >= 2) s += 1000;
    else if (it.isLowZone && it.longConsensusCount >= 1) s += 600;
    else if (it.longConsensusCount >= 2 && it.pct52w !== null) s += 450;
    else if (it.longConsensusCount >= 2) s += 350;
    else if (it.longConsensusCount >= 1 && it.pct52w !== null) s += 200;
    if (it.hasPutOption && it.longConsensusCount >= 1) s += 80; // 凸显避坑价值（如 NVDA）
    if (it.hasAdded) s += 40;
    s += Math.min(35, it.totalLongWeight * 0.5);
    return s;
  };

  const allItems = assembled.sort((a, b) => (
    priorityScore(b) - priorityScore(a)
    || b.longConsensusCount - a.longConsensusCount
    || b.totalLongWeight - a.totalLongWeight
  ));

  const counts = {
    all: allItems.length,
    consensus: allItems.filter((it) => it.longConsensusCount >= 2).length,
    low: allItems.filter((it) => it.isLowZone && it.longConsensusCount >= 1).length,
    added: allItems.filter((it) => it.hasAdded && it.longConsensusCount >= 1).length,
  };

  let items = allItems;
  if (filter === "consensus") {
    items = allItems.filter((it) => it.longConsensusCount >= 2);
  } else if (filter === "low") {
    items = allItems.filter((it) => it.isLowZone && it.longConsensusCount >= 1);
  } else if (filter === "added") {
    items = allItems.filter((it) => it.hasAdded && it.longConsensusCount >= 1);
  }

  return {
    filter,
    items,
    allItems,
    counts,
    totalGurus: investors.length || SMART_MONEY_PROFILES.length,
    summaryText: `已交叉 ${investors.length || 15} 家机构持仓：${counts.consensus} 只多机构共识 · ${counts.low} 只处于52周低位区`,
  };
}

/* ============================================================================
 * 工具 1 增强 (#9)：按我的自选/持仓生成专属收息月历（零空状态回退）
 * ============================================================================ */

const PERSONAL_STARTER_HOLDINGS = [
  { market: "a", code: "512890", name: "红利低波ETF", isEtf: true },
  { market: "a", code: "600900", name: "长江电力", isEtf: false },
  { market: "us", code: "SGOV", name: "SGOV 美元短债", isEtf: true },
];

function calcPersonalCashflowPlan(snapshot, savedEntries = [], options = {}) {
  const holdOverOneYear = options.holdOverOneYear !== false;
  const aStockTaxRate = holdOverOneYear ? 0 : 0.20;
  const mode = options.mode === "principal" ? "principal" : "target";
  const aFunds = (snapshot && snapshot.aShare && snapshot.aShare.funds) || [];
  const aFundCodes = new Set(aFunds.map((f) => normalizeCode(f && f.code)));
  const aQuoteCodes = new Set(((snapshot && snapshot.aShare && snapshot.aShare.quotes) || []).map((q) => normalizeCode(q && q.code)));

  const matchedLegs = [];
  const seen = new Set();

  for (const entry of Array.isArray(savedEntries) ? savedEntries : []) {
    if (!entry) continue;
    const market = String(entry.market || "").toLowerCase();
    const clean = normalizeCode(entry.code || entry.id);
    if (!clean || seen.has(`${market}:${clean}`)) continue;

    if (market === "a" && (aFundCodes.has(clean) || aQuoteCodes.has(clean) || A_STOCK_FALLBACK[clean])) {
      seen.add(`a:${clean}`);
      const isEtf = aFundCodes.has(clean) || /^51\d{4}$/.test(clean);
      const info = resolveAShareLeg(snapshot, clean, isEtf);
      const directAmt = Number(entry.amountCny) > 0 ? Number(entry.amountCny) : 0;
      const weightVal = directAmt > 0
        ? directAmt
        : (Number(entry.cost) > 0 && Number(entry.quantity) > 0 ? Number(entry.cost) * Number(entry.quantity) : 0);
      matchedLegs.push({ market: "a", ...info, rawWeight: weightVal, w8Tax: 0 });
    } else if (market === "us" && US_SLEEVE_META[clean]) {
      seen.add(`us:${clean}`);
      const info = resolveUsSleeve(snapshot, clean);
      const directAmt = Number(entry.amountCny) > 0 ? Number(entry.amountCny) : 0;
      const weightVal = directAmt > 0
        ? directAmt
        : (Number(entry.cost) > 0 && Number(entry.quantity) > 0 ? Number(entry.cost) * Number(entry.quantity) * 7.2 : 0);
      matchedLegs.push({ market: "us", code: info.symbol, isEtf: true, ...info, rawWeight: weightVal });
    }
  }

  const usingStarterFallback = matchedLegs.length === 0;
  if (usingStarterFallback) {
    for (const s of PERSONAL_STARTER_HOLDINGS) {
      if (s.market === "a") {
        const info = resolveAShareLeg(snapshot, s.code, s.isEtf);
        matchedLegs.push({ market: "a", ...info, rawWeight: 0, w8Tax: 0 });
      } else {
        const info = resolveUsSleeve(snapshot, s.code);
        matchedLegs.push({ market: "us", code: info.symbol, isEtf: true, ...info, rawWeight: 0 });
      }
    }
  }

  const totalRawWeight = matchedLegs.reduce((sum, l) => sum + (l.rawWeight > 0 ? l.rawWeight : 0), 0);
  const weightedLegs = matchedLegs.map((leg) => ({
    ...leg,
    share: totalRawWeight > 0 && leg.rawWeight > 0
      ? leg.rawWeight / totalRawWeight
      : 1 / matchedLegs.length,
  }));

  let grossYieldPct = 0;
  let netYieldLongPct = 0;
  let netYieldShortPct = 0;
  for (const leg of weightedLegs) {
    const gross = leg.yieldPct;
    const netLong = leg.market === "us" ? gross * (1 - leg.w8Tax) : gross;
    const netShort = leg.market === "us" ? gross * (1 - leg.w8Tax) : (leg.isEtf ? gross : gross * 0.80);
    grossYieldPct += leg.share * gross;
    netYieldLongPct += leg.share * netLong;
    netYieldShortPct += leg.share * netShort;
  }

  const activeNetYieldPct = Math.max(0.5, holdOverOneYear ? netYieldLongPct : netYieldShortPct);
  const targetMonthly = Math.max(500, Math.min(200000, Number(options.targetMonthly) || 3000));
  let principalCny;
  let principalWan;
  if (mode === "target") {
    principalCny = Math.round((targetMonthly * 12) / (activeNetYieldPct / 100));
    principalWan = Math.round((principalCny / 10000) * 10) / 10;
  } else if (options.useActualPrincipal && totalRawWeight >= 1000) {
    principalCny = Math.round(totalRawWeight);
    principalWan = Math.round((principalCny / 10000) * 100) / 100;
  } else {
    principalWan = Math.max(0.5, Math.min(10000, Number(options.principalWan) || 100));
    principalCny = Math.round(principalWan * 10000);
  }

  const monthBuckets = Array.from({ length: 12 }, (_, idx) => ({
    month: idx + 1,
    label: `${idx + 1}月`,
    shortLabel: `${idx + 1}`,
    amountCny: 0,
    items: [],
  }));

  let annualNetTotal = 0;
  let aStockAnnualTaxIfShort = 0;
  const sleevePalette = ["#102B48", "#C5A059", "#2B5B84", "#5E8C7A", "#8D7B68"];
  const sleeves = weightedLegs.slice(0, 5).map((leg, idx) => {
    const legCap = principalCny * leg.share;
    const annualGross = legCap * (leg.yieldPct / 100);
    const taxRate = leg.market === "us" ? leg.w8Tax : (leg.isEtf ? 0 : aStockTaxRate);
    const annualNet = annualGross * (1 - taxRate);
    annualNetTotal += annualNet;
    if (leg.market === "a" && !leg.isEtf) aStockAnnualTaxIfShort += annualGross * 0.20;
    const perPayout = annualNet / Math.max(1, leg.months.length);
    for (const m of leg.months) {
      const bucket = monthBuckets[m - 1];
      bucket.amountCny += perPayout;
      bucket.items.push({
        code: leg.code,
        name: leg.name,
        market: leg.market,
        amountCny: Math.round(perPayout),
        amountText: `¥${formatInt(perPayout)}`,
      });
    }
    const wtPct = Math.round(leg.share * 100);
    return {
      id: `${leg.market}_${leg.code}`,
      title: leg.name,
      anchorsText: `${leg.code} · 静态息率 ${leg.yieldPct.toFixed(2)}%`,
      weight: wtPct,
      capitalCny: Math.round(legCap),
      capitalText: `${(legCap / 10000).toFixed(1).replace(/\.0$/, "")}万`,
      yieldText: `税后 ${(leg.yieldPct * (1 - taxRate)).toFixed(2)}%`,
      cashflowCny: Math.round(annualNet),
      cashflowText: `年税后 ¥${formatInt(annualNet)}`,
      color: sleevePalette[idx % sleevePalette.length],
      url: `/pages/detail/index?market=${leg.market}&id=${encodeURIComponent(leg.isEtf && leg.market === "a" ? `${leg.code}.SH` : leg.code)}`,
    };
  });

  // Include remaining legs if > 5 into monthly buckets
  for (const leg of weightedLegs.slice(5)) {
    const legCap = principalCny * leg.share;
    const annualGross = legCap * (leg.yieldPct / 100);
    const taxRate = leg.market === "us" ? leg.w8Tax : (leg.isEtf ? 0 : aStockTaxRate);
    const annualNet = annualGross * (1 - taxRate);
    annualNetTotal += annualNet;
    if (leg.market === "a" && !leg.isEtf) aStockAnnualTaxIfShort += annualGross * 0.20;
    const perPayout = annualNet / Math.max(1, leg.months.length);
    for (const m of leg.months) {
      const bucket = monthBuckets[m - 1];
      bucket.amountCny += perPayout;
      bucket.items.push({
        code: leg.code,
        name: leg.name,
        market: leg.market,
        amountCny: Math.round(perPayout),
        amountText: `¥${formatInt(perPayout)}`,
      });
    }
  }

  const maxMonthAmt = Math.max(1, ...monthBuckets.map((b) => b.amountCny));
  const months = monthBuckets.map((b) => {
    const rounded = Math.round(b.amountCny);
    const sortedItems = b.items.filter((it) => it.amountCny > 0).sort((x, y) => y.amountCny - x.amountCny);
    const heightPct = rounded > 0 ? Math.max(12, Math.round((b.amountCny / maxMonthAmt) * 100)) : 4;
    return {
      month: b.month,
      label: b.label,
      shortLabel: b.shortLabel,
      amountCny: rounded,
      amountText: `¥${formatInt(rounded)}`,
      heightPct,
      hasPayout: rounded > 0,
      topNames: sortedItems.slice(0, 3).map((it) => it.name).join(" + ") || "本月无固定派息",
    };
  });

  const annualNetCny = Math.round(annualNetTotal);
  const monthlyAvgNetCny = Math.round(annualNetCny / 12);
  const activeMonthCount = months.filter((m) => m.hasPayout).length;
  const peakMonth = months.reduce((best, cur) => (cur.amountCny > best.amountCny ? cur : best), months[0]);
  const principalLabel = `${principalWan.toFixed(1).replace(/\.0$/, "")}万`;

  return {
    mode,
    sourceMode: "mine",
    usingStarterFallback,
    matchedCount: matchedLegs.length,
    strategy: "mine",
    strategyLabel: usingStarterFallback ? "示例自选组合" : `我的自选(${matchedLegs.length}只)`,
    strategyTag: "自选收息",
    holdOverOneYear,
    targetMonthly,
    principalCny,
    principalWan,
    principalLabel,
    grossYieldPct: Number(grossYieldPct.toFixed(2)),
    netYieldPct: Number(activeNetYieldPct.toFixed(2)),
    blendedYieldText: `${activeNetYieldPct.toFixed(2)}%`,
    annualNetCny,
    annualNetText: `¥${formatInt(annualNetCny)}`,
    monthlyAvgNetCny,
    monthlyAvgNetText: `¥${formatInt(monthlyAvgNetCny)}`,
    taxSavingAnnualCny: Math.round(aStockAnnualTaxIfShort),
    taxNote: Math.round(aStockAnnualTaxIfShort) <= 0
      ? "自选收息口径：ETF 分红免个人红利税，A股个股持满1年 0% 税"
      : (holdOverOneYear
        ? `自选收息口径：A股满1年 0%税，ETF 免个人红利税（比短持省约 ¥${formatInt(aStockAnnualTaxIfShort)}/年）`
        : `当前按短持≤1月测算，若满1年可少交约 ¥${formatInt(aStockAnnualTaxIfShort)}/年`),
    activeMonthCount,
    peakMonthLabel: `${peakMonth.label}（${peakMonth.amountText}）`,
    months,
    sleeves,
    summaryText: `按${usingStarterFallback ? "示例自选" : `我的 ${matchedLegs.length} 只自选收息标的`}测算：本金 ¥${principalLabel}，静态税后年领 ¥${formatInt(annualNetCny)}（月均 ¥${formatInt(monthlyAvgNetCny)}）`,
  };
}

module.exports = {
  CASHFLOW_STRATEGIES,
  QMAS_12_CRITERIA,
  RENEWAL_COMPLIANCE_ITEMS,
  OVERSEAS_COUNTDOWN_TRACKS,
  calcMonthlyCashflowPlan,
  calcPersonalCashflowPlan,
  calcHkIpoBreakeven,
  calcOverseasPlan,
  calcOverseasCountdown,
  buildSmartMoneyRadar,
  findGuruQuote,
};
