"use strict";

const { openPage, goHome, consumeTabQuery } = require("../../utils/nav");
const { listHoldings, removeHolding } = require("../../utils/local-holdings");
const { listQuickStars, toggleQuickStar } = require("../../utils/quick-stars");
const { track } = require("../../utils/analytics");
const { loadSnapshot } = require("../../data/store");
const { shortCompanyName } = require("../../utils/answers");
const { yieldImpliedPlan } = require("../../utils/market-lenses");
const { WORKSPACE_DISCLAIMER } = require("../../utils/disclaimer");
const { donutSvg } = require("../../utils/svg-charts");
const { buildHomeDigest } = require("../../utils/daily-answers");
const { buildDailyCard } = require("../../utils/daily-card");
const {
  calcMonthlyCashflowPlan,
  calcHkIpoBreakeven,
  calcOverseasPlan,
  buildSmartMoneyRadar,
  findGuruQuote,
} = require("./vip-calculators");
const communityService = require("../../services/community");
let RUNTIME = {};
try { RUNTIME = require("../../config/runtime"); } catch (_) { RUNTIME = {}; }
let getDisplayMode = () => "standard";
try { ({ getDisplayMode } = require("../../utils/display-mode")); } catch (_) {}

const VIP_CACHE_KEY = "wangchao_community_vip_v1";
const MILESTONE_STORAGE_KEY = "aurum_milestone_checks_v1";
const QMAS_STORAGE_KEY = "aurum_qmas_checks_v1";
const FREE_WATCH_LIMIT = 3;
const FREE_RADAR_PREVIEW = 2;
const RADAR_PAGE_SIZE = 12;
const FREE_MONTH_LIMIT = 3;
const IOS_LOCK_COPY = "该功能面向年度会员开放，点此查看权益说明或使用开通码激活 ›";

const TARGET_MONTHLY_TIERS = [
  { id: 2000, label: "¥2,000", free: false },
  { id: 3000, label: "¥3,000", free: true },
  { id: 5000, label: "¥5,000", free: false },
  { id: 10000, label: "¥10,000", free: false },
  { id: 20000, label: "¥20,000", free: false },
];

const PRINCIPAL_TIERS = [
  { id: 50, label: "50万", free: false },
  { id: 100, label: "100万", free: true },
  { id: 300, label: "300万", free: false },
  { id: 500, label: "500万", free: false },
];

const STRATEGY_OPTIONS = [
  { id: "steady", label: "稳健低波", free: false },
  { id: "balanced", label: "均衡攻守", free: true },
  { id: "smooth", label: "月月收息", free: false },
];

const IPO_LEVERAGE_OPTIONS = [
  { id: 1, label: "现金1手", free: true },
  { id: 5, label: "5倍融资", free: false },
  { id: 10, label: "10倍融资", free: false },
  { id: 20, label: "20倍融资", free: false },
];

const IPO_OWN_CAP_OPTIONS = [
  { id: 10000, label: "HK$1万" },
  { id: 20000, label: "HK$2万" },
  { id: 50000, label: "HK$5万" },
  { id: 100000, label: "HK$10万" },
];

const IPO_RATE_OPTIONS = [
  { id: 0, label: "0% FINI" },
  { id: 3.88, label: "3.88%" },
  { id: 5.5, label: "5.50%" },
];

const IPO_LOTS_OPTIONS = [
  { id: 1, label: "中1手", free: true },
  { id: 2, label: "中2手", free: false },
  { id: 5, label: "中5手", free: false },
];

const AGE_OPTIONS = [
  { id: "le50", label: "≤50岁" },
  { id: "gt50", label: ">50岁" },
];

const DEGREE_OPTIONS = [
  { id: "top100_master", label: "百强硕博" },
  { id: "top100_bachelor", label: "百强本科" },
  { id: "other_bachelor", label: "其他本科" },
  { id: "below", label: "非本科" },
];

const INCOME_OPTIONS = [
  { id: "lt50", label: "<50万" },
  { id: "50_100", label: "50–100万" },
  { id: "100_250", label: "100–250万" },
  { id: "ge250", label: "≥250万" },
];

const FAMILY_OPTIONS = [
  { id: 1, label: "1人" },
  { id: 2, label: "2人" },
  { id: 3, label: "3人" },
  { id: 4, label: "4人" },
];

const RENEWAL_OPTIONS = [
  { id: "employed", label: "在港受雇" },
  { id: "self_employed", label: "赴港自雇" },
  { id: "explore", label: "先评估" },
];

const TAX_CAPITAL_OPTIONS = [
  { id: 50, label: "50万", free: false },
  { id: 100, label: "100万", free: true },
  { id: 300, label: "300万", free: false },
];

const RADAR_FILTER_OPTIONS = [
  { id: "all", label: "全部交叉", free: true },
  { id: "consensus", label: "≥2家共识", free: false },
  { id: "low", label: "低位≤35%", free: false },
  { id: "added", label: "季报增持", free: false },
];

const STARTER_BENCHMARKS = [
  { market: "us", id: "NVDA", code: "NVDA", name: "英伟达" },
  { market: "a", id: "512890.SH", code: "512890", name: "红利低波ETF" },
  { market: "gold", id: "track", code: "Au99.99", name: "上海金 Au99.99" },
];

const QUICK_PICK_POOL = [
  { market: "us", id: "GOOGL", code: "GOOGL", name: "谷歌" },
  { market: "us", id: "NVDA", code: "NVDA", name: "英伟达" },
  { market: "a", id: "512890.SH", code: "512890", name: "红利低波ETF" },
  { market: "gold", id: "track", code: "Au99.99", name: "上海金 Au99.99" },
  { market: "us", id: "SGOV", code: "SGOV", name: "美元短债ETF" },
  { market: "us", id: "SCHD", code: "SCHD", name: "美股红利ETF" },
  { market: "a", id: "600900.SH", code: "600900", name: "长江电力" },
  { market: "us", id: "AAPL", code: "AAPL", name: "苹果" },
];

const US_CN_NAMES = {
  NVDA: "英伟达",
  AAPL: "苹果",
  MSFT: "微软",
  GOOGL: "谷歌",
  AMZN: "亚马逊",
  META: "Meta",
  TSLA: "特斯拉",
  "BRK.B": "伯克希尔",
  JPM: "摩根大通",
  AVGO: "博通",
  TSM: "台积电",
  VOO: "标普500ETF",
  QQQ: "纳指100ETF",
  SCHD: "美股红利ETF",
  SGOV: "美元短债ETF",
  JEPQ: "纳指备兑ETF",
  O: "Realty Income",
  UBER: "优步",
  COIN: "Coinbase",
  NFLX: "奈飞",
};

function safeGetStorage(key, fallback) {
  try {
    if (typeof wx !== "undefined" && wx && typeof wx.getStorageSync === "function") {
      const val = wx.getStorageSync(key);
      if (val !== "" && val !== null && val !== undefined) {
        return typeof val === "string" ? JSON.parse(val) : val;
      }
    }
  } catch (_) {}
  return fallback;
}

function safeSetStorage(key, val) {
  try {
    if (typeof wx !== "undefined" && wx && typeof wx.setStorageSync === "function") {
      wx.setStorageSync(key, val);
    }
  } catch (_) {}
}

function deleteWorkspace() {
  try {
    if (typeof wx !== "undefined" && wx && typeof wx.removeStorageSync === "function") {
      wx.removeStorageSync("aurum_quick_stars_v1");
      wx.removeStorageSync("aurum_local_holdings_v1");
      wx.removeStorageSync(MILESTONE_STORAGE_KEY);
      wx.removeStorageSync(QMAS_STORAGE_KEY);
    }
  } catch (_) {}
}

function normalizeCode(raw) {
  return String(raw || "")
    .trim()
    .toUpperCase()
    .replace(/\.HK$/i, "")
    .replace(/\.(SH|SZ)$/i, "");
}

function formatSignedPct(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return "0.00%";
  return `${n >= 0 ? "+" : ""}${n.toFixed(2)}%`;
}

function normalizeTab(rawTab) {
  const t = String(rawTab || "").trim().toLowerCase();
  if (t === "ipo" || t === "hk") return "ipo";
  if (t === "overseas" || t === "identity" || t === "tax" || t === "review" || t === "nodes" || t === "milestones") return "overseas";
  if (t === "watch" || t === "radar" || t === "guru") return "watch";
  return "today";
}

function hasStatusGateway() {
  const hasHttp = Boolean(
    RUNTIME
      && typeof RUNTIME.paymentApiUrl === "string"
      && /^https:\/\/[a-z0-9.-]+/i.test(RUNTIME.paymentApiUrl.trim())
      && typeof wx !== "undefined"
      && wx
      && typeof wx.request === "function",
  );
  const hasCloud = Boolean(typeof wx !== "undefined" && wx && wx.cloud && typeof wx.cloud.callFunction === "function");
  return hasHttp || hasCloud;
}

function historyBounds(historyArr, fallbackPrice) {
  const nums = (Array.isArray(historyArr) ? historyArr : [])
    .map((pt) => Number(pt && typeof pt === "object" ? pt.close : pt))
    .filter((v) => Number.isFinite(v) && v > 0);
  if (nums.length >= 2) {
    return { low: Math.min(...nums), high: Math.max(...nums) };
  }
  const p = Number(fallbackPrice) || 100;
  return { low: p * 0.88, high: p * 1.12 };
}

function resolveWatchQuote(entry, snapshot) {
  const market = String(entry.market || "us");
  const norm = normalizeCode(entry.code || entry.id);
  const usStocks = (snapshot && snapshot.us && snapshot.us.stocks) || [];
  const usSleeves = (snapshot && snapshot.us && snapshot.us.sleeveQuotes) || [];
  const aQuotes = (snapshot && snapshot.aShare && snapshot.aShare.quotes) || [];
  const aFunds = (snapshot && snapshot.aShare && snapshot.aShare.funds) || [];
  const hkListings = (snapshot && snapshot.hk && snapshot.hk.listings) || [];
  const goldDom = (snapshot && snapshot.gold && snapshot.gold.quotes && snapshot.gold.quotes.domestic) || {};
  const goldPlan = (snapshot && snapshot.gold && snapshot.gold.answer && snapshot.gold.answer.pricePlan) || {};

  let title = entry.name || norm;
  let codeLabel = entry.code || norm;
  let marketBadge = "美股";
  let price = 0;
  let priceText = "—";
  let changePct = 0;
  let low = 0;
  let high = 0;
  let lowLabel = "";
  let highLabel = "";
  let detailId = entry.id || norm;

  if (market === "gold" || norm === "AU99.99" || norm === "TRACK") {
    marketBadge = "黄金";
    title = "上海金 Au99.99";
    codeLabel = "Au99.99";
    detailId = "track";
    price = Number(goldDom.price) || 778.90;
    changePct = Number(goldDom.changePercent) || 0;
    priceText = `¥${price.toFixed(2)}/克`;
    low = Number(goldPlan.domesticWatch && goldPlan.domesticWatch.low) || Math.round(price * 0.94);
    high = Number(goldPlan.domesticUpper && goldPlan.domesticUpper.high) || Math.round(price * 1.08);
    lowLabel = `低位 ¥${Math.round(low)}`;
    highLabel = `高位 ¥${Math.round(high)}`;
  } else if (market === "a") {
    const fund = aFunds.find((f) => normalizeCode(f.code) === norm);
    const quote = aQuotes.find((q) => normalizeCode(q.code) === norm);
    if (fund) {
      marketBadge = "A股ETF";
      title = fund.shortName || shortCompanyName(fund.name, "红利ETF", 8);
      codeLabel = norm;
      detailId = fund.code || `${norm}.SH`;
      price = Number(fund.currentPrice) || 1.259;
      changePct = Number(fund.changePercent) || 0;
      priceText = `¥${price.toFixed(3)}`;
      const b = historyBounds(fund.history, price);
      low = Number(fund.low52w) > 0 ? Number(fund.low52w) : b.low;
      high = Number(fund.high52w) > 0 ? Number(fund.high52w) : b.high;
      lowLabel = `低 ¥${low.toFixed(3)}`;
      highLabel = `高 ¥${high.toFixed(3)}`;
    } else if (quote) {
      marketBadge = "A股收息";
      title = shortCompanyName(quote.name, norm, 8);
      codeLabel = norm;
      detailId = normalizeCode(quote.code);
      price = Number(quote.currentPrice) || 0;
      changePct = Number(quote.changePercent) || 0;
      priceText = price > 0 ? `¥${price.toFixed(2)}` : "—";
      const plan = yieldImpliedPlan(quote);
      const b = historyBounds(quote.history, price);
      low = plan && plan.addPrice > 0 ? plan.addPrice : (Number(quote.low52w) > 0 ? Number(quote.low52w) : b.low);
      high = plan && plan.trimPrice > 0 ? plan.trimPrice : (Number(quote.high52w) > 0 ? Number(quote.high52w) : b.high);
      lowLabel = `${plan ? "低接" : "52周低"} ¥${low.toFixed(2)}`;
      highLabel = `${plan ? "兑现" : "52周高"} ¥${high.toFixed(2)}`;
    }
  } else if (market === "hk") {
    marketBadge = "港股打新";
    const hk = hkListings.find((x) => normalizeCode(x.code) === norm.replace(/^HK-/i, ""));
    const rawCode = hk ? normalizeCode(hk.code) : norm.replace(/^HK-/i, "");
    title = hk ? shortCompanyName(hk.name, rawCode, 8) : (entry.name || rawCode);
    codeLabel = `${rawCode}.HK`;
    detailId = `hk-${rawCode}`;
    price = hk ? parseFloat(String(hk.offerPrice || "0")) || 10 : 10;
    priceText = hk && hk.offerPrice ? String(hk.offerPrice) : `HK$${price.toFixed(2)}`;
    low = price * 0.9;
    high = price * 1.25;
    lowLabel = hk && hk.entryFee ? `一手 HK$${Math.round(Number(hk.entryFee))}` : "招股价";
    highLabel = hk && hk.listingDate ? `上市 ${hk.listingDate.slice(5)}` : "观察区";
  } else {
    marketBadge = "美股";
    const stock = usStocks.find((s) => normalizeCode(s.symbol) === norm);
    const sleeve = usSleeves.find((s) => normalizeCode(s.symbol) === norm);
    const hit = stock || sleeve;
    title = US_CN_NAMES[norm] || entry.name || (hit && hit.name) || norm;
    codeLabel = norm;
    detailId = norm;
    if (hit) {
      price = Number(hit.price) || 0;
      changePct = Number(hit.changePercent) || 0;
      priceText = price > 0 ? `$${price.toFixed(2)}` : "—";
      const plan = hit.pricePlan;
      const b = historyBounds(hit.history, price);
      low = plan && plan.buy > 0 ? Number(plan.buy) : (Number(hit.low52w) > 0 ? Number(hit.low52w) : b.low);
      high = plan && Array.isArray(plan.sell) && plan.sell[0] > 0
        ? Number(plan.sell[0])
        : (Number(hit.high52w) > 0 ? Number(hit.high52w) : b.high);
      lowLabel = `${plan ? "低位" : "52周低"} $${low.toFixed(2)}`;
      highLabel = `${plan ? "高位" : "52周高"} $${high.toFixed(2)}`;
    }
  }

  if (!(high > low) || !(price > 0)) {
    const base = price > 0 ? price : 100;
    low = base * 0.9;
    high = base * 1.1;
    if (!lowLabel) lowLabel = `低 ${low.toFixed(1)}`;
    if (!highLabel) highLabel = `高 ${high.toFixed(1)}`;
  }

  const rawPct = Math.round(((price - low) / Math.max(high - low, 1e-6)) * 100);
  const posPct = Math.max(0, Math.min(100, rawPct));
  const thumbPct = Math.max(5, Math.min(95, posPct));
  let zoneText = "区间中枢";
  let zoneTone = "mid";
  if (posPct <= 30) {
    zoneText = "低位观察区";
    zoneTone = "low";
  } else if (posPct >= 75) {
    zoneText = "高位风险区";
    zoneTone = "high";
  }

  return {
    key: `${market === "gold" ? "gold" : market}:${detailId}`,
    market: market === "gold" ? "gold" : market,
    id: detailId,
    code: codeLabel,
    name: title,
    marketBadge,
    isSample: Boolean(entry.isSample),
    holdingId: entry.holdingId || "",
    priceText,
    changeText: market === "hk" ? "招股跟踪" : formatSignedPct(changePct),
    changeTone: market === "hk" ? "flat" : (changePct > 0 ? "up" : (changePct < 0 ? "down" : "flat")),
    lowLabel,
    highLabel,
    posPct,
    thumbPct,
    zoneText,
    zoneTone,
  };
}

function collectSavedWatchEntries() {
  const stars = listQuickStars();
  const holdings = listHoldings();
  const seen = new Set();
  const merged = [];
  for (const s of stars) {
    const k = `${s.market}:${normalizeCode(s.code || s.id)}`;
    if (seen.has(k)) continue;
    seen.add(k);
    merged.push({
      market: s.market,
      id: s.id,
      code: s.code || s.id,
      name: s.name,
      isStar: true,
    });
  }
  for (const h of holdings) {
    if (!h || !h.name) continue;
    const mkt = h.market && h.market !== "other" ? h.market : "us";
    const k = `${mkt}:${normalizeCode(h.code || h.name)}`;
    if (seen.has(k)) continue;
    seen.add(k);
    merged.push({
      market: mkt,
      id: h.code || h.id,
      code: h.code || "",
      name: h.name,
      holdingId: h.id,
      isStar: false,
    });
  }
  return merged;
}

function buildWatchSection(snapshot, joinedGroup) {
  const saved = collectSavedWatchEntries();
  const usingSamples = saved.length === 0;
  const sourceEntries = usingSamples
    ? STARTER_BENCHMARKS.map((b) => ({ ...b, isSample: true }))
    : saved;

  const items = sourceEntries.map((entry) => resolveWatchQuote(entry, snapshot));
  const savedKeySet = new Set(saved.map((s) => `${s.market}:${normalizeCode(s.code || s.id)}`));
  const quickChips = QUICK_PICK_POOL.map((chip) => {
    const k = `${chip.market}:${normalizeCode(chip.code || chip.id)}`;
    return {
      ...chip,
      chipKey: k,
      active: savedKeySet.has(k),
    };
  });

  return {
    items,
    usingSamples,
    savedCount: saved.length,
    savedKeySet,
    limitLabel: joinedGroup ? `已选 ${saved.length} 只 · 会员无限` : `免费 ${saved.length}/${FREE_WATCH_LIMIT} 只`,
    quickChips,
  };
}

function compactRadarItem(item) {
  return {
    key: item.key,
    code: item.code,
    name: item.name,
    market: item.market,
    marketBadge: item.marketBadge,
    detailId: item.detailId,
    canOpenDetail: Boolean(item.canOpenDetail),
    canWatch: Boolean(item.canWatch),
    priceText: item.priceText,
    changeText: item.changeText,
    changeTone: item.changeTone,
    pct52w: item.pct52w,
    thumbPct: item.thumbPct,
    drawdownText: item.drawdownText,
    lowLabel: item.lowLabel,
    highLabel: item.highLabel,
    zoneBadge: item.zoneBadge,
    zoneTone: item.zoneTone,
    longConsensusCount: item.longConsensusCount,
    hasPutOption: Boolean(item.hasPutOption),
    hasCallOption: Boolean(item.hasCallOption),
    optionWarning: item.optionWarning,
    optionDetail: item.optionDetail,
    guruSummary: item.guruSummary,
    watched: Boolean(item.watched),
  };
}

function buildIpoRawList(snapshot) {
  const listings = (snapshot && snapshot.hk && snapshot.hk.listings) || [];
  if (!listings.length) {
    return [{
      code: "03671",
      shortName: "优艾智合",
      name: "优艾智合机器人",
      offerPrice: "16.20 港元",
      boardLotShares: 200,
      entryFee: 3272.68,
      listingDate: "",
      verdict: "参考样本",
    }];
  }
  return listings.slice(0, 6).map((item) => {
    const cleanCode = normalizeCode(item.code || item.stockCode);
    return {
      ...item,
      code: cleanCode,
      shortName: shortCompanyName(item.name, cleanCode, 6),
      listingDate: String(item.listingDate || ""),
      verdict: (item.publicAnswer && item.publicAnswer.verdict) || "招股中",
    };
  });
}

function trimIpoPickerList(rawList) {
  return (rawList || []).map((item) => ({
    code: item.code,
    shortName: item.shortName,
    listingDate: item.listingDate || "",
  }));
}

function buildWeeklyReview(overseasView) {
  return {
    count: overseasView && overseasView.checklist ? overseasView.checklist.length : 0,
    rows: (overseasView && overseasView.checklist) || [],
  };
}

function getHkdToCny(snapshot) {
  const usdCny = Number(snapshot && snapshot.gold && snapshot.gold.quotes && snapshot.gold.quotes.usdCny && snapshot.gold.quotes.usdCny.price);
  if (Number.isFinite(usdCny) && usdCny > 5 && usdCny < 9) {
    return Number((usdCny / 7.78).toFixed(4));
  }
  return 0.92;
}

const initIos = Boolean(communityService && communityService.isIosPlatform && communityService.isIosPlatform());

Page({
  data: {
    displayMode: getDisplayMode(),
    activeTab: "today",
    isIos: initIos,
    paymentEnabled: true,
    consultOnlyMode: initIos,
    joinedGroup: false,
    verificationPending: false,
    statusBadge: "会员工具舱 · 可免费试算",
    state: { active: false },
    dailyCardText: "",

    // Tab 1: 现金流
    cfMode: "target",
    targetMonthlyTiers: TARGET_MONTHLY_TIERS,
    principalTiers: PRINCIPAL_TIERS,
    strategyOptions: STRATEGY_OPTIONS,
    selectedTargetMonthly: 3000,
    selectedPrincipalWan: 100,
    selectedStrategy: "balanced",
    holdOverOneYear: true,
    selectedMonth: 1,
    cfLockPrompt: "",
    cfPlan: null,
    cfDonutSrc: "",
    cfActiveMonthDetail: null,

    // Tab 2: 打新算账
    ipoList: [],
    selectedIpoCode: "",
    ipoLeverageOptions: IPO_LEVERAGE_OPTIONS,
    ipoOwnCapOptions: IPO_OWN_CAP_OPTIONS,
    ipoRateOptions: IPO_RATE_OPTIONS,
    ipoLotsOptions: IPO_LOTS_OPTIONS,
    ipoLeverage: 1,
    ipoOwnCapitalHkd: 10000,
    ipoRatePct: 3.88,
    ipoFinancingDays: 3,
    ipoLotsWon: 1,
    ipoWaiveOnePct: false,
    ipoLockPrompt: "",
    ipoResult: null,

    // Tab 3: 身份税费
    ageOptions: AGE_OPTIONS,
    degreeOptions: DEGREE_OPTIONS,
    incomeOptions: INCOME_OPTIONS,
    familyOptions: FAMILY_OPTIONS,
    renewalOptions: RENEWAL_OPTIONS,
    taxCapitalOptions: TAX_CAPITAL_OPTIONS,
    ovAgeBand: "le50",
    ovDegree: "top100_bachelor",
    ovIncomeBand: "100_250",
    ovFamilySize: 3,
    ovRenewalPath: "employed",
    ovInvestWan: 100,
    ovLockPrompt: "",
    overseas: null,
    ovQmasVisible: [],
    ovQmasHiddenCount: 0,
    ovChecklistVisible: [],
    ovChecklistHiddenCount: 0,

    // Tab 4: 大佬雷达 + 自选
    radarFilterOptions: RADAR_FILTER_OPTIONS,
    radarFilter: "all",
    smartRadar: null,
    smartRadarVisible: [],
    smartRadarHiddenCount: 0,
    smartRadarHasMore: false,
    smartRadarMoreCount: 0,
    radarLockPrompt: "",
    radarSheet: null,
    incomingCandidate: null,
    watch: { items: [], usingSamples: true, savedCount: 0, limitLabel: "免费 0/3 只", quickChips: [] },

    disclaimer: WORKSPACE_DISCLAIMER,
  },

  onLoad(options = {}) {
    const queued = consumeTabQuery("/pages/workspace/index") || {};
    const merged = { ...queued, ...options };
    const cachedVip = safeGetStorage(VIP_CACHE_KEY, null);
    const joinedGroup = Boolean(cachedVip && cachedVip.paid);
    const isIos = Boolean(communityService && communityService.isIosPlatform && communityService.isIosPlatform());
    const tab = normalizeTab(merged.tab || merged.focus);
    const activeTab = (tab !== "ipo" && (merged.name || merged.code)) ? "watch" : tab;
    const requestedIpoCode = merged.code && tab === "ipo" ? normalizeCode(merged.code) : "";

    let incomingCandidate = null;
    if (tab !== "ipo" && (merged.name || merged.code)) {
      const mkt = String(merged.market || "us");
      const code = String(merged.code || merged.id || "").trim();
      const name = String(merged.name || code || "").trim();
      if (name) {
        incomingCandidate = { market: mkt, id: code || name, code, name };
      }
    }

    this._checkedMap = safeGetStorage(MILESTONE_STORAGE_KEY, {}) || {};
    this._qmasMap = safeGetStorage(QMAS_STORAGE_KEY, {}) || {};
    this._requestedIpoCode = requestedIpoCode;
    this._tabBuilt = {};
    this._radarAllItems = [];
    this._radarFilteredItems = [];
    this._radarPageLimit = RADAR_PAGE_SIZE;
    this._ipoRawList = [];
    this._lastSnapshotKey = "";
    this._marketSynced = {};

    const initMeta = {
      displayMode: getDisplayMode(),
      isIos,
      consultOnlyMode: Boolean(isIos || !this.data.paymentEnabled),
      activeTab,
      joinedGroup,
      statusBadge: joinedGroup ? "✓ 年度会员 · 4大工具已解锁" : "会员工具舱 · 可免费试算",
      state: { active: joinedGroup },
      incomingCandidate,
    };

    track("workspace_open", { tab: activeTab });
    this.hydrateAll(false, null, initMeta);
    this.syncVipStatus();
  },

  onShow() {
    const mode = getDisplayMode();
    const cachedVip = safeGetStorage(VIP_CACHE_KEY, null);
    const cachedPaid = cachedVip && typeof cachedVip === "object" ? Boolean(cachedVip.paid) : this.data.joinedGroup;
    const metaPatch = {};
    if (mode !== this.data.displayMode) metaPatch.displayMode = mode;
    let vipChanged = false;
    if (cachedVip && cachedPaid !== this.data.joinedGroup) {
      vipChanged = true;
      metaPatch.joinedGroup = cachedPaid;
      metaPatch.statusBadge = cachedPaid ? "✓ 年度会员 · 4大工具已解锁" : "会员工具舱 · 可免费试算";
      metaPatch.state = { active: cachedPaid };
    }
    if (this._didMount) {
      if (vipChanged) {
        this._tabBuilt = {};
        const tabPatch = this.buildTabPatch(this.data.activeTab, this._snapshot || null, { joinedGroup: cachedPaid });
        this._tabBuilt[this.data.activeTab] = true;
        this.setData({ ...metaPatch, ...tabPatch });
      } else if (this.data.activeTab === "watch") {
        const tabPatch = this.buildTabPatch("watch", this._snapshot || null);
        this._tabBuilt.watch = true;
        this.setData({ ...metaPatch, ...tabPatch });
      } else if (Object.keys(metaPatch).length) {
        this.setData(metaPatch);
      }
      this.syncVipStatus();
    } else if (Object.keys(metaPatch).length) {
      this.setData(metaPatch);
    }
    this._didMount = true;
  },

  onPullDownRefresh() {
    this.hydrateAll(true, () => {
      if (typeof wx !== "undefined" && typeof wx.stopPullDownRefresh === "function") {
        wx.stopPullDownRefresh();
      }
    });
    this.syncVipStatus();
  },

  hydrateAll(force = false, onDone, initMeta = null) {
    const targetTab = (initMeta && initMeta.activeTab) || this.data.activeTab || "today";
    const loadOpts = { force: Boolean(force) };
    if (!force) {
      if (targetTab === "ipo") {
        loadOpts.market = "hk";
        this._marketSynced.hk = true;
      } else if (targetTab === "watch") {
        loadOpts.market = "guru";
        this._marketSynced.guru = true;
      } else {
        loadOpts.bootOnly = true;
      }
    }
    let pendingMeta = initMeta;
    let deliveredSync = false;
    loadSnapshot(
      (snapshot) => {
        const dataKey = snapshot
          ? `${snapshot.updatedAt || ""}|${snapshot.revisionAt || ""}|${snapshot.shardVersions ? JSON.stringify(snapshot.shardVersions) : ""}|${snapshot.guruQuotes ? Object.keys(snapshot.guruQuotes).length : 0}`
          : "";
        if (!pendingMeta && !force && dataKey && dataKey === this._lastSnapshotKey && this._tabBuilt && this._tabBuilt[this.data.activeTab]) {
          return;
        }
        this._snapshot = snapshot;
        this._lastSnapshotKey = dataKey;
        this._tabBuilt = {};
        deliveredSync = true;
        const activeTab = (pendingMeta && pendingMeta.activeTab) || this.data.activeTab || "today";
        const overrides = pendingMeta ? { joinedGroup: pendingMeta.joinedGroup } : {};
        const tabPatch = this.buildTabPatch(activeTab, snapshot, overrides);
        this._tabBuilt[activeTab] = true;
        if (pendingMeta) {
          this.setData({ ...pendingMeta, ...tabPatch });
          pendingMeta = null;
        } else {
          this.setData(tabPatch);
        }
      },
      () => {
        if (typeof onDone === "function") onDone();
      },
      loadOpts,
    );
    if (pendingMeta && !deliveredSync) {
      const activeTab = pendingMeta.activeTab || "today";
      const tabPatch = this.buildTabPatch(activeTab, this._snapshot || null, { joinedGroup: pendingMeta.joinedGroup });
      this._tabBuilt = { [activeTab]: true };
      this.setData({ ...pendingMeta, ...tabPatch });
      pendingMeta = null;
    }
  },

  refreshSentinel() {
    this.refreshViews();
  },

  markInboxRead() {},

  lockText(androidCopy) {
    if (this.data.consultOnlyMode) return IOS_LOCK_COPY;
    return androidCopy;
  },

  buildCashflowPatch(snapshot, overrides = {}) {
    const joined = overrides.joinedGroup !== undefined ? overrides.joinedGroup : this.data.joinedGroup;
    const mode = overrides.cfMode !== undefined ? overrides.cfMode : this.data.cfMode;
    const targetMonthly = overrides.selectedTargetMonthly !== undefined ? overrides.selectedTargetMonthly : this.data.selectedTargetMonthly;
    const principalWan = overrides.selectedPrincipalWan !== undefined ? overrides.selectedPrincipalWan : this.data.selectedPrincipalWan;
    const strategy = overrides.selectedStrategy !== undefined ? overrides.selectedStrategy : this.data.selectedStrategy;
    const holdOverOneYear = overrides.holdOverOneYear !== undefined ? overrides.holdOverOneYear : this.data.holdOverOneYear;
    let selectedMonth = overrides.selectedMonth !== undefined ? overrides.selectedMonth : this.data.selectedMonth;
    if (!joined && selectedMonth > FREE_MONTH_LIMIT) selectedMonth = 1;

    const cfPlan = calcMonthlyCashflowPlan(snapshot, {
      mode,
      targetMonthly,
      principalWan,
      strategy,
      holdOverOneYear,
    });
    const cfDonutSrc = donutSvg(
      cfPlan.sleeves.map((s) => ({ value: s.weight, color: s.color })),
      { size: 168, strokeWidth: 26, trackColor: "#EFECE6", innerFill: "#FFFFFF" },
    );
    const cfActiveMonthDetail = cfPlan.months.find((m) => m.month === selectedMonth) || cfPlan.months[0];
    let dailyCardText = "";
    if (joined && snapshot) {
      try {
        const digest = buildHomeDigest(snapshot);
        dailyCardText = buildDailyCard(digest, { asOf: snapshot.updatedAt || "" }) || "";
      } catch (_) {
        dailyCardText = "";
      }
    }
    return {
      cfMode: mode,
      selectedTargetMonthly: targetMonthly,
      selectedPrincipalWan: principalWan,
      selectedStrategy: strategy,
      holdOverOneYear,
      selectedMonth,
      cfPlan,
      cfDonutSrc,
      cfActiveMonthDetail,
      dailyCardText,
    };
  },

  buildIpoPatch(snapshot, overrides = {}) {
    const rawIpoList = buildIpoRawList(snapshot);
    this._ipoRawList = rawIpoList;
    const ipoList = trimIpoPickerList(rawIpoList);
    let selectedIpoCode = overrides.selectedIpoCode !== undefined ? overrides.selectedIpoCode : this.data.selectedIpoCode;
    if (this._requestedIpoCode && rawIpoList.some((x) => x.code === this._requestedIpoCode)) {
      selectedIpoCode = this._requestedIpoCode;
      this._requestedIpoCode = "";
    }
    if (!selectedIpoCode || !rawIpoList.some((x) => x.code === selectedIpoCode)) {
      selectedIpoCode = rawIpoList[0].code;
    }
    const currentIpo = rawIpoList.find((x) => x.code === selectedIpoCode) || rawIpoList[0];
    const leverage = overrides.ipoLeverage !== undefined ? overrides.ipoLeverage : this.data.ipoLeverage;
    const ownCapitalHkd = overrides.ipoOwnCapitalHkd !== undefined ? overrides.ipoOwnCapitalHkd : this.data.ipoOwnCapitalHkd;
    const ratePct = overrides.ipoRatePct !== undefined ? overrides.ipoRatePct : this.data.ipoRatePct;
    const financingDays = overrides.ipoFinancingDays !== undefined ? overrides.ipoFinancingDays : this.data.ipoFinancingDays;
    const lotsWon = overrides.ipoLotsWon !== undefined ? overrides.ipoLotsWon : this.data.ipoLotsWon;
    const waiveOnePct = overrides.ipoWaiveOnePct !== undefined ? overrides.ipoWaiveOnePct : this.data.ipoWaiveOnePct;

    const ipoResult = calcHkIpoBreakeven(currentIpo, {
      leverage,
      ownCapitalHkd,
      ratePct,
      financingDays,
      lotsWon,
      waiveOnePctFee: waiveOnePct,
      hkdToCny: getHkdToCny(snapshot),
      historyStats: (snapshot && snapshot.hk && snapshot.hk.history) || null,
    });
    return {
      ipoList,
      selectedIpoCode,
      ipoLeverage: leverage,
      ipoOwnCapitalHkd: ownCapitalHkd,
      ipoRatePct: ratePct,
      ipoFinancingDays: financingDays,
      ipoLotsWon: lotsWon,
      ipoWaiveOnePct: waiveOnePct,
      ipoResult,
    };
  },

  buildOverseasPatch(snapshot, overrides = {}) {
    const joined = overrides.joinedGroup !== undefined ? overrides.joinedGroup : this.data.joinedGroup;
    const ageBand = overrides.ovAgeBand !== undefined ? overrides.ovAgeBand : this.data.ovAgeBand;
    const degree = overrides.ovDegree !== undefined ? overrides.ovDegree : this.data.ovDegree;
    const incomeBand = overrides.ovIncomeBand !== undefined ? overrides.ovIncomeBand : this.data.ovIncomeBand;
    const familySize = overrides.ovFamilySize !== undefined ? overrides.ovFamilySize : this.data.ovFamilySize;
    const renewalPath = overrides.ovRenewalPath !== undefined ? overrides.ovRenewalPath : this.data.ovRenewalPath;
    const investWan = overrides.ovInvestWan !== undefined ? overrides.ovInvestWan : this.data.ovInvestWan;

    const overseas = calcOverseasPlan({
      ageBand,
      degree,
      incomeBand,
      familySize,
      renewalPath,
      investWan,
      hkdToCny: getHkdToCny(snapshot),
      qmasChecks: this._qmasMap || {},
      complianceChecks: this._checkedMap || {},
    });
    buildWeeklyReview(overseas);
    const qmasAll = overseas.qmas.items || [];
    const checkAll = overseas.checklist || [];
    const ovQmasVisible = joined ? qmasAll : qmasAll.slice(0, 4);
    const ovChecklistVisible = joined ? checkAll : checkAll.slice(0, 2);
    return {
      ovAgeBand: ageBand,
      ovDegree: degree,
      ovIncomeBand: incomeBand,
      ovFamilySize: familySize,
      ovRenewalPath: renewalPath,
      ovInvestWan: investWan,
      overseas,
      ovQmasVisible,
      ovQmasHiddenCount: Math.max(0, qmasAll.length - ovQmasVisible.length),
      ovChecklistVisible,
      ovChecklistHiddenCount: Math.max(0, checkAll.length - ovChecklistVisible.length),
    };
  },

  buildWatchAndRadarPatch(snapshot, overrides = {}) {
    const joined = overrides.joinedGroup !== undefined ? overrides.joinedGroup : this.data.joinedGroup;
    const filter = overrides.radarFilter !== undefined ? overrides.radarFilter : this.data.radarFilter;
    if (overrides.radarFilter !== undefined && overrides.radarFilter !== this.data.radarFilter) {
      this._radarPageLimit = RADAR_PAGE_SIZE;
    }
    const watch = buildWatchSection(snapshot, joined);
    const radarFull = buildSmartMoneyRadar(snapshot, { filter });
    const watchedSet = watch.savedKeySet;
    const enrich = (item) => {
      const k = `${item.market}:${normalizeCode(item.code)}`;
      return { ...item, watched: watchedSet.has(k) };
    };
    this._radarAllItems = (radarFull.allItems || []).map(enrich);
    const filteredFull = (radarFull.items || []).map(enrich);
    this._radarFilteredItems = filteredFull;

    const limit = joined ? Math.max(RADAR_PAGE_SIZE, this._radarPageLimit || RADAR_PAGE_SIZE) : FREE_RADAR_PREVIEW;
    const smartRadarVisible = filteredFull.slice(0, limit).map(compactRadarItem);
    const remaining = Math.max(0, filteredFull.length - smartRadarVisible.length);
    return {
      radarFilter: filter,
      smartRadar: {
        filter: radarFull.filter,
        counts: radarFull.counts,
        totalGurus: radarFull.totalGurus,
        summaryText: radarFull.summaryText,
      },
      smartRadarVisible,
      smartRadarHiddenCount: joined ? 0 : remaining,
      smartRadarHasMore: Boolean(joined && remaining > 0),
      smartRadarMoreCount: joined ? remaining : 0,
      watch: {
        items: watch.items,
        usingSamples: watch.usingSamples,
        savedCount: watch.savedCount,
        limitLabel: watch.limitLabel,
        quickChips: watch.quickChips,
      },
    };
  },

  buildTabPatch(tab, snapshot, overrides = {}) {
    const t = normalizeTab(tab);
    if (t === "ipo") return this.buildIpoPatch(snapshot, overrides);
    if (t === "overseas") return this.buildOverseasPatch(snapshot, overrides);
    if (t === "watch") return this.buildWatchAndRadarPatch(snapshot, overrides);
    return this.buildCashflowPatch(snapshot, overrides);
  },

  refreshViews(targetTab) {
    const snapshot = this._snapshot || null;
    const tab = normalizeTab(targetTab || this.data.activeTab);
    const patch = this.buildTabPatch(tab, snapshot);
    this._tabBuilt = { ...(this._tabBuilt || {}), [tab]: true };
    this.setData(patch);
  },

  syncVipStatus() {
    if (!hasStatusGateway() || !communityService || typeof communityService.status !== "function") return;
    communityService.status().then((st) => {
      if (!st) return;
      const paymentEnabled = st.paymentEnabled !== false;
      const consultOnlyMode = Boolean(this.data.isIos || !paymentEnabled);
      const pending = Boolean(st.verificationPending);
      const isPaid = Boolean(st.order && st.order.paid && !pending);
      safeSetStorage(VIP_CACHE_KEY, { paid: isPaid, at: Date.now() });

      const prevJoined = Boolean(this.data.joinedGroup);
      const prevConsult = Boolean(this.data.consultOnlyMode);
      const prevPending = Boolean(this.data.verificationPending);
      const prevPaymentEnabled = Boolean(this.data.paymentEnabled);
      const vipOrModeChanged = (isPaid !== prevJoined) || (consultOnlyMode !== prevConsult);
      const metaChanged = vipOrModeChanged || (pending !== prevPending) || (paymentEnabled !== prevPaymentEnabled);
      if (!metaChanged) return;

      const badge = pending
        ? "权益核验中（只读）"
        : (isPaid ? "✓ 年度会员 · 4大工具已解锁" : "会员工具舱 · 可免费试算");
      const patch = {
        paymentEnabled,
        consultOnlyMode,
        joinedGroup: isPaid,
        verificationPending: pending,
        statusBadge: badge,
        state: { active: isPaid },
      };
      if (isPaid) {
        patch.cfLockPrompt = "";
        patch.ipoLockPrompt = "";
        patch.ovLockPrompt = "";
        patch.radarLockPrompt = "";
      }
      if (vipOrModeChanged) {
        this._tabBuilt = {};
        const activeTab = this.data.activeTab || "today";
        const tabPatch = this.buildTabPatch(activeTab, this._snapshot || null, { joinedGroup: isPaid });
        this._tabBuilt[activeTab] = true;
        this.setData({ ...patch, ...tabPatch });
      } else {
        this.setData(patch);
      }
    }).catch(() => {});
  },

  switchTab(e) {
    const tab = normalizeTab(e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.tab);
    if (tab === this.data.activeTab) return;
    if (!this._tabBuilt || !this._tabBuilt[tab]) {
      const patch = this.buildTabPatch(tab, this._snapshot || null);
      this._tabBuilt = { ...(this._tabBuilt || {}), [tab]: true };
      this.setData({ activeTab: tab, ...patch });
    } else {
      this.setData({ activeTab: tab });
    }
    const syncMarket = tab === "ipo" ? "hk" : (tab === "watch" ? "guru" : "");
    if (syncMarket && (!this._marketSynced || !this._marketSynced[syncMarket])) {
      this._marketSynced = { ...(this._marketSynced || {}), [syncMarket]: true };
      loadSnapshot(
        (snapshot) => {
          const dataKey = snapshot
            ? `${snapshot.updatedAt || ""}|${snapshot.revisionAt || ""}|${snapshot.shardVersions ? JSON.stringify(snapshot.shardVersions) : ""}|${snapshot.guruQuotes ? Object.keys(snapshot.guruQuotes).length : 0}`
            : "";
          if (dataKey && dataKey === this._lastSnapshotKey) return;
          this._snapshot = snapshot;
          this._lastSnapshotKey = dataKey;
          this._tabBuilt = {};
          if (this.data.activeTab === tab) {
            const nextPatch = this.buildTabPatch(tab, snapshot);
            this._tabBuilt[tab] = true;
            this.setData(nextPatch);
          }
        },
        null,
        { force: false, market: syncMarket },
      );
    }
  },

  /* ---- Tab 1: 现金流交互 ---- */
  switchCfMode(e) {
    const mode = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.mode) || "target");
    if (mode === this.data.cfMode) return;
    const patch = this.buildCashflowPatch(this._snapshot, { cfMode: mode });
    this.setData({ ...patch, cfLockPrompt: "" });
  },

  selectTargetMonthly(e) {
    const amt = Number(e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.amt);
    const tier = TARGET_MONTHLY_TIERS.find((t) => t.id === amt);
    if (!tier) return;
    if (!this.data.joinedGroup && !tier.free) {
      this.setData({
        cfLockPrompt: this.lockText(`月领 ${tier.label} 档位与自定义目标属年度会员权益 · 解锁年度会员 ›`),
      });
      return;
    }
    const patch = this.buildCashflowPatch(this._snapshot, { selectedTargetMonthly: tier.id });
    this.setData({ ...patch, cfLockPrompt: "" });
  },

  selectPrincipal(e) {
    const wan = Number(e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.wan);
    const tier = PRINCIPAL_TIERS.find((t) => t.id === wan);
    if (!tier) return;
    if (!this.data.joinedGroup && !tier.free) {
      this.setData({
        cfLockPrompt: this.lockText(`${tier.label}本金档位属年度会员权益 · 解锁年度会员 ›`),
      });
      return;
    }
    const patch = this.buildCashflowPatch(this._snapshot, { selectedPrincipalWan: tier.id });
    this.setData({ ...patch, cfLockPrompt: "" });
  },

  selectStrategy(e) {
    const id = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id) || "");
    const opt = STRATEGY_OPTIONS.find((s) => s.id === id);
    if (!opt) return;
    if (!this.data.joinedGroup && !opt.free) {
      this.setData({
        cfLockPrompt: this.lockText(`「${opt.label}」错峰配置模型属年度会员权益 · 解锁年度会员 ›`),
      });
      return;
    }
    const patch = this.buildCashflowPatch(this._snapshot, { selectedStrategy: opt.id });
    this.setData({ ...patch, cfLockPrompt: "" });
  },

  toggleHoldTax() {
    const next = !this.data.holdOverOneYear;
    const patch = this.buildCashflowPatch(this._snapshot, { holdOverOneYear: next });
    this.setData(patch);
  },

  selectCashflowMonth(e) {
    const m = Number(e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.month);
    if (!(m >= 1 && m <= 12)) return;
    if (!this.data.joinedGroup && m > FREE_MONTH_LIMIT) {
      this.setData({
        cfLockPrompt: this.lockText(`4–12 月逐月到账标的明细属年度会员权益 · 解锁年度会员 ›`),
      });
      return;
    }
    const cfActiveMonthDetail = (this.data.cfPlan && this.data.cfPlan.months || []).find((x) => x.month === m) || null;
    this.setData({ selectedMonth: m, cfActiveMonthDetail, cfLockPrompt: "" });
  },

  copyCashflowPlan() {
    if (!this.data.joinedGroup) {
      this.setData({
        cfLockPrompt: this.lockText("一键复制《家庭年度收息方案》属年度会员权益 · 解锁年度会员 ›"),
      });
      return;
    }
    const p = this.data.cfPlan;
    if (!p || typeof wx === "undefined" || typeof wx.setClipboardData !== "function") return;
    const lines = [
      "【望岳 · 家庭年度收息方案测算】",
      p.summaryText,
      `策略：${p.strategyLabel} · 税负口径：${p.holdOverOneYear ? "A股满1年 0%税" : "短持≤1月 20%税"}`,
      ...p.sleeves.map((s) => `- ${s.title} (${s.weight}% / ${s.capitalText})：${s.cashflowText}`),
      "1–12月收息分布：" + p.months.map((m) => `${m.month}月${m.amountText}`).join(" · "),
      "注：基于公开报价静态测算，不构成投资建议。",
    ].join("\n");
    wx.setClipboardData({
      data: lines,
      success: () => {
        track("workspace_export", { kind: "cashflow" });
        if (typeof wx.showToast === "function") wx.showToast({ title: "收息方案已复制", icon: "none" });
      },
    });
  },

  /* ---- Tab 2: 打新算账交互 ---- */
  selectIpoStock(e) {
    const code = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.code) || "");
    if (!code) return;
    const patch = this.buildIpoPatch(this._snapshot, { selectedIpoCode: code });
    this.setData({ ...patch, ipoLockPrompt: "" });
  },

  selectIpoLeverage(e) {
    const lev = Number(e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.lev);
    const opt = IPO_LEVERAGE_OPTIONS.find((x) => x.id === lev);
    if (!opt) return;
    if (!this.data.joinedGroup && !opt.free) {
      this.setData({
        ipoLockPrompt: this.lockText(`${opt.label}杠杆盈亏矩阵属年度会员权益 · 解锁年度会员 ›`),
      });
      return;
    }
    const patch = this.buildIpoPatch(this._snapshot, { ipoLeverage: opt.id });
    this.setData({ ...patch, ipoLockPrompt: "" });
  },

  selectIpoOwnCap(e) {
    if (!this.data.joinedGroup) {
      this.setData({ ipoLockPrompt: this.lockText("融资自有本金自定义属年度会员权益 · 解锁年度会员 ›") });
      return;
    }
    const cap = Number(e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.cap);
    if (!(cap > 0)) return;
    const patch = this.buildIpoPatch(this._snapshot, { ipoOwnCapitalHkd: cap });
    this.setData({ ...patch, ipoLockPrompt: "" });
  },

  selectIpoRate(e) {
    if (!this.data.joinedGroup) {
      this.setData({ ipoLockPrompt: this.lockText("融资利率与计息天数调节属年度会员权益 · 解锁年度会员 ›") });
      return;
    }
    const rate = Number(e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.rate);
    if (!Number.isFinite(rate)) return;
    const patch = this.buildIpoPatch(this._snapshot, { ipoRatePct: rate });
    this.setData({ ...patch, ipoLockPrompt: "" });
  },

  selectIpoLots(e) {
    const lots = Number(e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.lots);
    const opt = IPO_LOTS_OPTIONS.find((x) => x.id === lots);
    if (!opt) return;
    if (!this.data.joinedGroup && !opt.free) {
      this.setData({ ipoLockPrompt: this.lockText("多手中签盈亏矩阵属年度会员权益 · 解锁年度会员 ›") });
      return;
    }
    const patch = this.buildIpoPatch(this._snapshot, { ipoLotsWon: opt.id });
    this.setData({ ...patch, ipoLockPrompt: "" });
  },

  toggleIpoWaive() {
    const next = !this.data.ipoWaiveOnePct;
    const patch = this.buildIpoPatch(this._snapshot, { ipoWaiveOnePct: next });
    this.setData(patch);
  },

  openSelectedIpoDetail() {
    const code = this.data.selectedIpoCode;
    if (!code) return;
    track("detail_open", { market: "hk", id: `hk-${code}` });
    openPage(`/pages/detail/index?market=hk&id=hk-${encodeURIComponent(code)}`);
  },

  /* ---- Tab 3: 身份税费交互 ---- */
  selectOvField(e) {
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {};
    const field = String(ds.field || "");
    const rawVal = ds.val;
    if (!field) return;
    const val = field === "ovFamilySize" || field === "ovInvestWan" ? Number(rawVal) : String(rawVal || "");
    if (field === "ovInvestWan" && !this.data.joinedGroup && val !== 100) {
      this.setData({
        ovLockPrompt: this.lockText("多档家庭资金跨境税费测算属年度会员权益 · 解锁年度会员 ›"),
      });
      return;
    }
    const patch = this.buildOverseasPatch(this._snapshot, { [field]: val });
    this.setData({ ...patch, ovLockPrompt: "" });
  },

  toggleQmasItem(e) {
    const id = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id) || "");
    if (!id) return;
    if (!this.data.joinedGroup) {
      this.setData({
        ovLockPrompt: this.lockText("香港优才 12 项新政完整自评属年度会员权益 · 解锁年度会员 ›"),
      });
      return;
    }
    const curItems = (this.data.overseas && this.data.overseas.qmas && this.data.overseas.qmas.items) || [];
    const hit = curItems.find((x) => x.id === id);
    const nextMap = { ...(this._qmasMap || {}) };
    nextMap[id] = hit ? !hit.checked : true;
    this._qmasMap = nextMap;
    safeSetStorage(QMAS_STORAGE_KEY, nextMap);
    const patch = this.buildOverseasPatch(this._snapshot);
    this.setData({ ...patch, ovLockPrompt: "" });
  },

  toggleComplianceCheck(e) {
    const id = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id) || "");
    if (!id) return;
    const nextMap = { ...(this._checkedMap || {}) };
    nextMap[id] = !nextMap[id];
    this._checkedMap = nextMap;
    safeSetStorage(MILESTONE_STORAGE_KEY, nextMap);
    const patch = this.buildOverseasPatch(this._snapshot);
    this.setData(patch);
  },

  /* ---- Tab 4: 大佬雷达 & 自选交互 ---- */
  selectRadarFilter(e) {
    const id = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id) || "all");
    const opt = RADAR_FILTER_OPTIONS.find((x) => x.id === id);
    if (!opt) return;
    if (!this.data.joinedGroup && !opt.free) {
      this.setData({
        radarLockPrompt: this.lockText(`「${opt.label}」高级交叉筛选属年度会员权益 · 解锁年度会员 ›`),
      });
      return;
    }
    const patch = this.buildWatchAndRadarPatch(this._snapshot, { radarFilter: opt.id });
    this.setData({ ...patch, radarLockPrompt: "" });
  },

  toggleQuickChip(e) {
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {};
    const market = String(ds.market || "");
    const id = String(ds.id || "");
    const code = String(ds.code || id);
    const name = String(ds.name || code);
    if (!market || !id) return;

    const currentSaved = collectSavedWatchEntries();
    const normKey = `${market}:${normalizeCode(code || id)}`;
    const exists = currentSaved.some((x) => `${x.market}:${normalizeCode(x.code || x.id)}` === normKey);

    if (!exists && !this.data.joinedGroup && currentSaved.length >= FREE_WATCH_LIMIT) {
      this.setData({
        radarLockPrompt: this.lockText(`免费版支持 ${FREE_WATCH_LIMIT} 只自选雷达，年度会员解锁无限自选 ›`),
      });
      if (typeof wx !== "undefined" && typeof wx.showToast === "function") {
        wx.showToast({ title: this.data.consultOnlyMode ? "免费自选已达上限" : "年度会员解锁无限自选", icon: "none" });
      }
      return;
    }

    toggleQuickStar({ market, id, code, name });
    track("workspace_save", { kind: "watch" });
    const patch = this.buildWatchAndRadarPatch(this._snapshot);
    this.setData({
      ...patch,
      radarLockPrompt: "",
      incomingCandidate: null,
    });
  },

  addIncomingCandidate() {
    const cand = this.data.incomingCandidate;
    if (!cand) return;
    this.toggleQuickChip({ currentTarget: { dataset: cand } });
  },

  removeRadarItem(e) {
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {};
    if (ds.sample) return;
    if (ds.holdingId) removeHolding(ds.holdingId);
    if (ds.market && ds.id) {
      const stars = listQuickStars();
      const targetNorm = normalizeCode(ds.code || ds.id);
      const hit = stars.find((s) => s.market === ds.market && normalizeCode(s.code || s.id) === targetNorm);
      if (hit) {
        toggleQuickStar({ market: hit.market, id: hit.id, code: hit.code, name: hit.name });
      }
    }
    const patch = this.buildWatchAndRadarPatch(this._snapshot);
    this.setData({ ...patch, radarLockPrompt: "" });
  },

  loadMoreRadar() {
    if (!this.data.joinedGroup) {
      this.openVipUnlock();
      return;
    }
    const list = this._radarFilteredItems || [];
    const nextLimit = Math.min(list.length, (this._radarPageLimit || RADAR_PAGE_SIZE) + RADAR_PAGE_SIZE);
    this._radarPageLimit = nextLimit;
    const smartRadarVisible = list.slice(0, nextLimit).map(compactRadarItem);
    const remaining = Math.max(0, list.length - smartRadarVisible.length);
    this.setData({
      smartRadarVisible,
      smartRadarHasMore: remaining > 0,
      smartRadarMoreCount: remaining,
    });
  },

  openSmartRadarDetail(e) {
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {};
    const allItems = this._radarAllItems || [];
    const full = allItems.find((x) => (ds.key && x.key === ds.key) || (ds.code && x.code === ds.code)) || null;
    const lookupCode = (full && full.code) || ds.code || ds.id || "";
    const guruMatch = findGuruQuote(this._snapshot, lookupCode);
    const canOpen = Boolean((full && full.canOpenDetail) || ds.canOpen || guruMatch);

    if (canOpen) {
      let market = (full && full.market) || String(ds.market || "us");
      let id = (full && full.detailId) || String(ds.id || "");
      if (!(full && full.canOpenDetail) && guruMatch && guruMatch.quote) {
        const q = guruMatch.quote;
        market = q.market || market;
        id = String(q.symbol || q.code || guruMatch.key || id);
      }
      if (market && id) {
        track("detail_open", { market: String(market), id: String(id) });
        openPage(`/pages/detail/index?market=${encodeURIComponent(market)}&id=${encodeURIComponent(id)}`);
        return;
      }
    }

    if (full) {
      this.setData({
        radarSheet: {
          name: full.name,
          code: full.code,
          marketBadge: full.marketBadge,
          zoneBadge: full.zoneBadge || `${full.longConsensusCount}家机构共识`,
          zoneTone: full.zoneTone || "gold",
          priceText: full.priceText,
          changeText: full.changeText,
          longConsensusCount: full.longConsensusCount,
          totalLongWeightText: full.totalLongWeight > 0 ? `公开披露合计仓位约 ${full.totalLongWeight}%` : "",
          longHolders: (full.longHolders || []).map((g) => ({
            id: g.id,
            shortName: g.shortName,
            weightText: g.weight > 0 ? `${g.weight}%` : "已披露",
            changeLabel: g.changeLabel || (g.added ? "本季增持" : "续持"),
          })),
          optionWarning: full.optionWarning || "",
          optionDetail: full.optionDetail || "",
        },
      });
      return;
    }

    openPage("/pages/section/index?market=guru");
  },

  closeRadarSheet() {
    this.setData({ radarSheet: null });
  },

  openRadarSheetGuru(e) {
    const id = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id) || "");
    this.setData({ radarSheet: null });
    if (!id) return;
    track("detail_open", { market: "guru", id });
    openPage(`/pages/detail/index?market=guru&id=${encodeURIComponent(id)}`);
  },

  openGuruSectionFromSheet() {
    this.setData({ radarSheet: null });
    openPage("/pages/section/index?market=guru");
  },

  openTargetUrl(e) {
    const url = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.url) || "");
    if (!url) return;
    openPage(url);
  },

  openRadarDetail(e) {
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {};
    if (!ds.market || !ds.id) return;
    track("detail_open", { market: String(ds.market), id: String(ds.id) });
    openPage(`/pages/detail/index?market=${encodeURIComponent(ds.market)}&id=${encodeURIComponent(ds.id)}`);
  },

  openVipUnlock() {
    track("community_open", { from: "workspace_unlock" });
    openPage("/pages/community/index?from=workspace");
  },

  copyDailyCard() {
    if (!this.data.state.active || !this.data.dailyCardText) return;
    if (typeof wx === "undefined" || typeof wx.setClipboardData !== "function") return;
    wx.setClipboardData({
      data: this.data.dailyCardText,
      success: () => {
        track("daily_card_copy", { from: "workspace" });
        if (typeof wx.showToast === "function") wx.showToast({ title: "今日简报已复制", icon: "none" });
      },
    });
  },

  exportRecords() {
    if (typeof wx === "undefined" || typeof wx.setClipboardData !== "function") return;
    const snap = this._snapshot || null;
    const cf = this.data.cfPlan || this.buildCashflowPatch(snap).cfPlan;
    const ipo = this.data.ipoResult || this.buildIpoPatch(snap).ipoResult;
    const ov = this.data.overseas || this.buildOverseasPatch(snap).overseas;
    const watchData = (this._tabBuilt && this._tabBuilt.watch)
      ? this.data.watch
      : buildWatchSection(snap, this.data.joinedGroup);
    const watchLines = ((watchData && watchData.items) || []).map(
      (r) => `- [${r.marketBadge}] ${r.name} (${r.code})：${r.priceText} (${r.changeText}) · ${r.zoneText}`,
    );
    const text = [
      "【望岳 · 会员工具舱测算与自选导出】",
      cf ? `现金流：${cf.summaryText}` : "",
      ipo ? `港股打新：${ipo.name} (${ipo.code}) ${ipo.leverage}倍 打和 ${ipo.breakevenGainText}（${ipo.breakevenPriceText}）` : "",
      ov ? `身份税费：${ov.match.title} · 官方7年行政费 ${ov.fees.family7yText}` : "",
      "自选雷达：",
      ...(watchLines.length ? watchLines : ["- 暂无自定义自选"]),
    ].filter(Boolean).join("\n");
    wx.setClipboardData({
      data: text,
      success: () => {
        track("workspace_export", { count: watchLines.length });
        if (typeof wx.showToast === "function") wx.showToast({ title: "记录已复制", icon: "none" });
      },
    });
  },

  deleteAllRecords() {
    const runClear = () => {
      deleteWorkspace();
      this._checkedMap = {};
      this._qmasMap = {};
      this._tabBuilt = {};
      this.refreshViews();
      this.setData({ radarLockPrompt: "", ovLockPrompt: "", radarSheet: null });
      if (typeof wx !== "undefined" && typeof wx.showToast === "function") {
        wx.showToast({ title: "本机记录已清空", icon: "none" });
      }
    };
    if (typeof wx !== "undefined" && typeof wx.showModal === "function") {
      wx.showModal({
        title: "清空本机自选与标记",
        content: "确认清空本机保存的自选雷达、优才自评与核验清单进度？",
        confirmText: "确认清空",
        confirmColor: "#b42318",
        success: (res) => {
          if (res && res.confirm) runClear();
        },
      });
      return;
    }
    runClear();
  },

  noop() {},

  goBack() {
    if (typeof wx !== "undefined" && typeof wx.navigateBack === "function") {
      wx.navigateBack({ fail: () => goHome() });
      return;
    }
    goHome();
  },

  goHome() {
    goHome();
  },
});
