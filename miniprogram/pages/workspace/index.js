"use strict";

const { openPage, goHome, consumeTabQuery } = require("../../utils/nav");
const { listHoldings, upsertHolding, removeHolding } = require("../../utils/local-holdings");
const { listQuickStars, toggleQuickStar } = require("../../utils/quick-stars");
const { track } = require("../../utils/analytics");
const { loadSnapshot } = require("../../data/store");
const { shortCompanyName } = require("../../utils/answers");
const { yieldImpliedPlan } = require("../../utils/market-lenses");
const { buildStrategySignal } = require("../../utils/strategy-signals");
const { dayText } = require("../../utils/dates");
const { WORKSPACE_DISCLAIMER } = require("../../utils/disclaimer");
const { donutSvg } = require("../../utils/svg-charts");
const { buildHomeDigest } = require("../../utils/daily-answers");
const { buildDailyCard } = require("../../utils/daily-card");
const {
  calcMonthlyCashflowPlan,
  calcPersonalCashflowPlan,
  calcHkIpoBreakeven,
  calcOverseasPlan,
  buildSmartMoneyRadar,
  findGuruQuote,
} = require("./vip-calculators");
const {
  FAMILY_DEFAULT_ALLOC,
  calcFamilyLedger,
  calcGoldStressTest,
  calcGoldChannelCompare,
  buildFamilyOnePageDigest,
  calcDividendSnowball,
  calcIpoLedgerSummary,
  buildIpoAuditAndSponsors,
  calcDividendTaxDiff,
  buildPretripChecklist,
  buildGuruQuarterlyBoard,
} = require("./vip-ledger");
const {
  drawOnePageDigestPoster,
  drawIpoScorecardPoster,
} = require("./vip-poster");
const communityService = require("../../services/community");
const OFFERS = require("../../config/offers");
const COMMUNITY = require("../../config/community");
let RUNTIME = {};
try { RUNTIME = require("../../config/runtime"); } catch (_) { RUNTIME = {}; }
let getDisplayMode = () => "standard";
try { ({ getDisplayMode } = require("../../utils/display-mode")); } catch (_) {}

const VIP_CACHE_KEY = "wangchao_community_vip_v1";
const LADDER_CACHE_KEY = "wangchao_community_ladder_v1";
const MILESTONE_STORAGE_KEY = "aurum_milestone_checks_v1";
const QMAS_STORAGE_KEY = "aurum_qmas_checks_v1";
const FAMILY_LEDGER_STORAGE_KEY = "wangyue_family_ledger_v1";
const IPO_LEDGER_STORAGE_KEY = "wangyue_ipo_ledger_v1";
const PRETRIP_STORAGE_KEY = "wangyue_pretrip_checks_v1";
const CRS_STORAGE_KEY = "wangyue_crs_checks_v1";
const OVERSEAS_COUNTDOWN_STORAGE_KEY = "wangyue_overseas_countdown_v1";

const FREE_WATCH_LIMIT = 3;
const FREE_RADAR_PREVIEW = 2;
const RADAR_PAGE_SIZE = 12;
const FREE_MONTH_LIMIT = 3;
const FREE_IPO_LEDGER_LIMIT = 3;
const FREE_GURU_DIFF_LIMIT = 4;
const VIP_GURU_DIFF_LIMIT = 24;
const IOS_LOCK_COPY = "该功能面向年度会员开放，点此查看权益说明或使用开通码激活 ›";

const FAMILY_PROFILE_OPTIONS = [
  { id: "defensive", label: "稳健防守" },
  { id: "balanced", label: "均衡成长" },
  { id: "growth", label: "全球进取" },
];

const GOLD_STRESS_PCT_OPTIONS = [
  { id: 0, label: "0% 黄金" },
  { id: 10, label: "10% 黄金" },
  { id: 20, label: "20% 黄金" },
];

const GOLD_CHAN_BUDGET_OPTIONS = [
  { id: 1, label: "1万", free: false },
  { id: 5, label: "5万", free: false },
  { id: 10, label: "10万", free: true },
  { id: 30, label: "30万", free: false },
];

const GOLD_CHAN_HORIZON_OPTIONS = [
  { id: 1, label: "持有 1 年" },
  { id: 3, label: "持有 3 年" },
  { id: 5, label: "持有 5 年" },
];

const CF_HOLDING_AMT_OPTIONS = [1, 5, 10, 20];

const OV_TRACK_OPTIONS = [
  { id: "tt_a", label: "高才A 3+3+2" },
  { id: "tt_bc", label: "高才BC 2+3+3" },
  { id: "qmas", label: "优才 3+3+2" },
];

const OV_APPROVAL_PRESETS = ["2025-06", "2026-01", "2026-06", "2026-12"];

const DIVIDEND_ETF_FALLBACK = [
  { code: "515180", name: "红利ETF", price: 1.39, yieldPct: 4.39 },
  { code: "512890", name: "红利低波ETF", price: 1.259, yieldPct: 4.44 },
  { code: "510880", name: "上证红利ETF", price: 3.492, yieldPct: 4.10 },
];

const STRESS_PRINCIPAL_OPTIONS = [
  { id: 50, label: "50万", free: false },
  { id: 100, label: "100万", free: true },
  { id: 300, label: "300万", free: false },
  { id: 500, label: "500万", free: false },
];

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

const SNOWBALL_PRINCIPAL_OPTIONS = [
  { id: 50, label: "50万", free: false },
  { id: 100, label: "100万", free: true },
  { id: 300, label: "300万", free: false },
];

const SNOWBALL_YIELD_OPTIONS = [
  { id: 4.0, label: "4.0%" },
  { id: 4.5, label: "4.5%" },
  { id: 5.5, label: "5.5%" },
];

const SNOWBALL_ADD_OPTIONS = [
  { id: 0, label: "不追加", free: true },
  { id: 5, label: "+5万/年", free: false },
  { id: 10, label: "+10万/年", free: false },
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
  { id: 0, label: "免息打新(0%)" },
  { id: 3.88, label: "3.88%" },
  { id: 5.5, label: "5.50%" },
];

const IPO_LOTS_OPTIONS = [
  { id: 1, label: "中1手", free: true },
  { id: 2, label: "中2手", free: false },
  { id: 5, label: "中5手", free: false },
];

const IPO_FORM_FEE_OPTIONS = [0, 50, 100, 150];
const IPO_FORM_LOTS_OPTIONS = [1, 2, 3, 5];
const IPO_FORM_CHG_OPTIONS = [-10, 0, 15, 30, 60];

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

const TAXDIFF_HOLDING_OPTIONS = [
  { id: 50, label: "50万", free: false },
  { id: 100, label: "100万", free: true },
  { id: 300, label: "300万", free: false },
  { id: 500, label: "500万", free: false },
];

const TAXDIFF_YIELD_OPTIONS = [
  { id: 5, label: "5%", free: false },
  { id: 6, label: "6%", free: true },
  { id: 7, label: "7%", free: false },
];

const TAXDIFF_TYPE_OPTIONS = [
  { id: "hk_h", label: "港股 H 股" },
  { id: "hk_red", label: "红筹/本地" },
  { id: "us_w8", label: "美股 W-8BEN" },
];

const RADAR_FILTER_OPTIONS = [
  { id: "all", label: "全部标的", free: true },
  { id: "consensus", label: "≥2家共识", free: false },
  { id: "low", label: "低位≤35%", free: false },
  { id: "added", label: "季报加仓", free: false },
];

const GURU_QUADRANT_OPTIONS = [
  { id: "new", label: "新进" },
  { id: "add", label: "加仓" },
  { id: "trim", label: "减持" },
  { id: "exit", label: "清仓" },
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
  BABA: "阿里巴巴",
  PDD: "拼多多",
  MU: "美光科技",
  BAC: "美国银行",
  AXP: "美国运通",
  KO: "可口可乐",
  "0700": "腾讯控股",
  "00700": "腾讯控股",
  "9988": "阿里巴巴-W",
  "09988": "阿里巴巴-W",
  "2318": "中国平安",
  "02318": "中国平安",
  "0981": "中芯国际",
  "00981": "中芯国际",
  "3690": "美团-W",
  "03690": "美团-W",
  "300750": "宁德时代",
  "600519": "贵州茅台",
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
      wx.removeStorageSync(FAMILY_LEDGER_STORAGE_KEY);
      wx.removeStorageSync(IPO_LEDGER_STORAGE_KEY);
      wx.removeStorageSync(PRETRIP_STORAGE_KEY);
      wx.removeStorageSync(CRS_STORAGE_KEY);
      wx.removeStorageSync(OVERSEAS_COUNTDOWN_STORAGE_KEY);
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
  if (t === "overview" || t === "ledger" || t === "family" || t === "goldchan" || t === "goldchannel" || t === "stress" || t === "digest") return "overview";
  if (t === "ipo" || t === "hk" || t === "audit") return "ipo";
  if (t === "overseas" || t === "identity" || t === "tax" || t === "taxdiff" || t === "pretrip" || t === "review" || t === "nodes" || t === "milestones") return "overseas";
  if (t === "watch" || t === "radar" || t === "guru" || t === "diff") return "watch";
  return "today";
}

function normalizeSub(tab, rawSub, rawTabHint = "") {
  const s = String(rawSub || "").trim().toLowerCase();
  const h = String(rawTabHint || "").trim().toLowerCase();
  if (tab === "overview") {
    if (s === "goldchan" || s === "channel" || s === "goldchannel" || s === "compare" || h === "goldchan" || h === "goldchannel") return "goldchan";
    if (s === "stress" || s === "gold" || h === "stress") return "stress";
    if (s === "digest" || s === "brief" || s === "weekly" || h === "digest") return "digest";
    return "ledger";
  }
  if (tab === "today") {
    if (s === "snowball" || s === "compound" || s === "10y") return "snowball";
    return "reverse";
  }
  if (tab === "ipo") {
    if (s === "ledger" || s === "book" || s === "log") return "ledger";
    if (s === "audit" || s === "sponsor" || s === "sponsors" || s === "risk" || h === "audit") return "audit";
    return "calc";
  }
  if (tab === "overseas") {
    if (s === "taxdiff" || s === "tax" || s === "crs" || h === "taxdiff") return "taxdiff";
    if (s === "pretrip" || s === "checklist" || s === "card" || h === "pretrip") return "pretrip";
    return "visa";
  }
  if (tab === "watch") {
    if (s === "diff" || s === "quarterly" || s === "moves" || s === "board" || h === "diff") return "diff";
    if (s === "stars" || s === "mine" || s === "self") return "stars";
    return "radar";
  }
  return "reverse";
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
  let market = String(entry.market || "us");
  const norm = normalizeCode(entry.code || entry.id);
  const usStocks = (snapshot && snapshot.us && snapshot.us.stocks) || [];
  const usFunds = (snapshot && snapshot.us && snapshot.us.fundamentals) || [];
  const usSleeves = (snapshot && snapshot.us && snapshot.us.sleeveQuotes) || [];
  const aQuotes = (snapshot && snapshot.aShare && snapshot.aShare.quotes) || [];
  const aFundamentals = (snapshot && snapshot.aShare && snapshot.aShare.fundamentals) || [];
  const aFunds = (snapshot && snapshot.aShare && snapshot.aShare.funds) || [];
  const hkListings = (snapshot && snapshot.hk && snapshot.hk.listings) || [];
  const hkHistory = (snapshot && snapshot.hk && snapshot.hk.history) || [];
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
  let noBuy = false;
  let noBuyReason = "";
  let isHkIpo = false;

  const applyGuruFallback = () => {
    const guruHit = findGuruQuote(snapshot, entry.code || entry.id || norm);
    if (!guruHit || !guruHit.quote) return false;
    const q = guruHit.quote;
    const keyUpper = String(guruHit.key || "").toUpperCase();
    const qMarket = ["hk", "us", "a"].includes(q.market)
      ? q.market
      : (/\.HK$/i.test(keyUpper) || q.currency === "HKD"
        ? "hk"
        : (/\.(SH|SZ)$/i.test(keyUpper) || q.currency === "CNY" || /^\d{6}$/.test(normalizeCode(keyUpper)) ? "a" : "us"));
    market = qMarket;
    marketBadge = qMarket === "hk" ? "港股" : (qMarket === "a" ? "A股" : "美股");
    title = q.name || US_CN_NAMES[norm] || entry.name || guruHit.key;
    codeLabel = String(q.symbol || q.code || guruHit.key);
    detailId = codeLabel;
    const curr = q.currency === "HKD" || qMarket === "hk" ? "HK$" : (q.currency === "CNY" || qMarket === "a" ? "¥" : "$");
    price = Number(q.price ?? q.currentPrice) || 0;
    changePct = Number(q.changePercent ?? q.changePct) || 0;
    priceText = price > 0 ? `${curr}${price.toFixed(2)}` : "—";
    const b = historyBounds(q.history, price);
    low = Number(q.low52w) > 0 ? Number(q.low52w) : b.low;
    high = Number(q.high52w) > 0 ? Number(q.high52w) : b.high;
    if (!(high > low) && Array.isArray(q.klines) && q.klines.length >= 2) {
      const lows = q.klines.map((bar) => Number(Array.isArray(bar) ? bar[2] : (bar && bar.low))).filter((v) => Number.isFinite(v) && v > 0);
      const highs = q.klines.map((bar) => Number(Array.isArray(bar) ? bar[1] : (bar && bar.high))).filter((v) => Number.isFinite(v) && v > 0);
      if (lows.length && highs.length) {
        low = Math.min(...lows);
        high = Math.max(...highs);
      }
    }
    const prefix = Number(q.high52w) > Number(q.low52w) && Number(q.low52w) > 0 ? "52周" : "近期";
    lowLabel = `${prefix}低 ${curr}${low.toFixed(2)}`;
    highLabel = `${prefix}高 ${curr}${high.toFixed(2)}`;
    return true;
  };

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
  } else if (market === "guru-stock") {
    if (!applyGuruFallback()) {
      marketBadge = "机构重仓";
      title = US_CN_NAMES[norm] || entry.name || norm;
    }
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
      // 补齐 financials 与 sustainableDividendYield，确保 20/20 A 股 yieldImpliedPlan 完整产出低接/兑现位
      const fundMatch = Array.isArray(aFundamentals)
        ? aFundamentals.find((f) => normalizeCode(f && (f.code || f.symbol)) === norm)
        : (aFundamentals[norm] || aFundamentals[quote.code] || null);
      const enrichedQuote = fundMatch
        ? {
            ...quote,
            financials: quote.financials || fundMatch,
            sustainableDividendYield: quote.sustainableDividendYield != null
              ? quote.sustainableDividendYield
              : fundMatch.sustainableDividendYield,
          }
        : quote;
      const plan = yieldImpliedPlan(enrichedQuote);
      const b = historyBounds(quote.history, price);
      low = plan && plan.addPrice > 0 ? plan.addPrice : (Number(quote.low52w) > 0 ? Number(quote.low52w) : b.low);
      high = plan && plan.trimPrice > 0 ? plan.trimPrice : (Number(quote.high52w) > 0 ? Number(quote.high52w) : b.high);
      lowLabel = `${plan ? "低接" : "52周低"} ¥${low.toFixed(2)}`;
      highLabel = `${plan ? "兑现" : "52周高"} ¥${high.toFixed(2)}`;
    } else {
      applyGuruFallback();
    }
  } else if (market === "hk") {
    const cleanHkCode = norm.replace(/^HK-/i, "");
    const hk = hkListings.find((x) => normalizeCode(x.code) === cleanHkCode);
    const hkHist = !hk ? hkHistory.find((x) => normalizeCode(x.code || x.stockCode) === cleanHkCode) : null;
    if (hk) {
      isHkIpo = true;
      marketBadge = "港股打新";
      const rawCode = normalizeCode(hk.code);
      title = shortCompanyName(hk.name, rawCode, 8);
      codeLabel = `${rawCode}.HK`;
      detailId = `hk-${rawCode}`;
      price = parseFloat(String(hk.offerPrice || "0")) || 10;
      priceText = hk.offerPrice ? String(hk.offerPrice) : `HK$${price.toFixed(2)}`;
      low = price * 0.9;
      high = price * 1.25;
      lowLabel = hk.entryFee ? `一手 HK$${Math.round(Number(hk.entryFee))}` : "招股价";
      highLabel = hk.listingDate ? `上市 ${hk.listingDate.slice(5)}` : "观察区";
    } else if (hkHist) {
      marketBadge = "港股次新";
      const rawCode = normalizeCode(hkHist.code || hkHist.stockCode);
      title = shortCompanyName(hkHist.name, rawCode, 8);
      codeLabel = `${rawCode}.HK`;
      detailId = `hk-${rawCode}`;
      price = Number(hkHist.latestPrice || hkHist.currentPrice || hkHist.offerPriceValue) || parseFloat(String(hkHist.offerPrice || "0")) || 0;
      changePct = Number(hkHist.firstDayChange) || 0;
      priceText = price > 0 ? `HK$${price.toFixed(2)}` : (hkHist.offerPrice ? String(hkHist.offerPrice) : "—");
      const b = historyBounds(hkHist.history, price);
      low = b.low;
      high = b.high;
      lowLabel = `低 HK$${low.toFixed(2)}`;
      highLabel = `高 HK$${high.toFixed(2)}`;
    } else if (!applyGuruFallback()) {
      isHkIpo = true;
      marketBadge = "港股打新";
      title = entry.name || cleanHkCode;
      codeLabel = `${cleanHkCode}.HK`;
      detailId = `hk-${cleanHkCode}`;
    }
  } else {
    marketBadge = "美股";
    const stock = usStocks.find((s) => normalizeCode(s.symbol) === norm);
    const sleeve = usSleeves.find((s) => normalizeCode(s.symbol) === norm);
    const hit = stock || sleeve;
    if (hit) {
      title = US_CN_NAMES[norm] || entry.name || hit.name || norm;
      codeLabel = norm;
      detailId = norm;
      price = Number(hit.price) || 0;
      changePct = Number(hit.changePercent) || 0;
      priceText = price > 0 ? `$${price.toFixed(2)}` : "—";
      // 尊重策略信号 noBuy（风险升高 / 资料不足，如 TSLA/SMCI/ARM 绝不给低位观察区与买点目标）
      let sig = null;
      if (stock) {
        const usFund = Array.isArray(usFunds)
          ? usFunds.find((f) => normalizeCode(f && f.symbol) === norm)
          : (usFunds[norm] || null);
        try {
          sig = buildStrategySignal({ market: "us", code: norm, raw: { ...stock, fund: stock.fund || usFund || {} } });
        } catch (_) {}
      }
      if (sig && (sig.label === "风险升高" || sig.label === "资料不足")) {
        noBuy = true;
        noBuyReason = sig.label === "资料不足" ? "资料待补 · 暂不设低接" : "风险偏高 · 暂不设低接";
      }
      const plan = noBuy ? null : hit.pricePlan;
      const b = historyBounds(hit.history, price);
      low = plan && plan.buy > 0 ? Number(plan.buy) : (Number(hit.low52w) > 0 ? Number(hit.low52w) : b.low);
      high = plan && Array.isArray(plan.sell) && plan.sell[0] > 0
        ? Number(plan.sell[0])
        : (Number(hit.high52w) > 0 ? Number(hit.high52w) : b.high);
      lowLabel = `${plan ? "低位" : "52周低"} $${low.toFixed(2)}`;
      highLabel = `${plan ? "高位" : "52周高"} $${high.toFixed(2)}`;
    } else if (!applyGuruFallback()) {
      title = US_CN_NAMES[norm] || entry.name || norm;
      codeLabel = norm;
      detailId = norm;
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
  if (noBuy) {
    zoneText = noBuyReason || "风险偏高 · 暂不设低接";
    zoneTone = "high";
  } else if (posPct <= 30) {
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
    changeText: isHkIpo ? "招股跟踪" : formatSignedPct(changePct),
    changeTone: isHkIpo ? "flat" : (changePct > 0 ? "up" : (changePct < 0 ? "down" : "flat")),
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
  // 真实持仓优先保留，确保 cost/quantity/holdingId 不被同代码自选覆盖丢失
  for (const h of holdings) {
    if (!h || !h.name) continue;
    const mkt = h.market && h.market !== "other" ? h.market : "a";
    const k = `${mkt}:${normalizeCode(h.code || h.name)}`;
    if (seen.has(k)) continue;
    seen.add(k);
    merged.push({
      market: mkt,
      id: h.code || h.id,
      code: h.code || "",
      name: h.name,
      cost: h.cost,
      quantity: h.quantity,
      holdingId: h.id,
      isStar: false,
    });
  }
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
  return merged;
}

function buildDividendHoldingCandidates(snapshot) {
  const funds = (snapshot && snapshot.aShare && snapshot.aShare.funds) || [];
  const quotes = (snapshot && snapshot.aShare && snapshot.aShare.quotes) || [];
  const list = [];
  const seen = new Set();

  for (const fb of DIVIDEND_ETF_FALLBACK) {
    const hit = funds.find((f) => normalizeCode(f && f.code) === fb.code);
    const price = hit && Number(hit.currentPrice) > 0 ? Number(hit.currentPrice) : fb.price;
    const yieldPct = hit && Number(hit.dividendYield) > 0 ? Number(hit.dividendYield) : fb.yieldPct;
    seen.add(fb.code);
    list.push({
      code: fb.code,
      name: (hit && hit.shortName) || fb.name,
      isEtf: true,
      tag: "红利ETF",
      price: Number(price.toFixed(3)),
      yieldPct: Number(yieldPct.toFixed(2)),
      yieldText: `${yieldPct.toFixed(2)}%`,
    });
  }

  for (const q of quotes) {
    if (!q || !q.code) continue;
    const code = normalizeCode(q.code);
    if (!code || seen.has(code)) continue;
    seen.add(code);
    const price = Number(q.currentPrice) > 0 ? Number(q.currentPrice) : 10;
    const yieldPct = Number(q.currentDividendYield) > 0 ? Number(q.currentDividendYield) : 4.0;
    list.push({
      code,
      name: shortCompanyName(q.name, code, 6),
      isEtf: false,
      tag: "收息股",
      price: Number(price.toFixed(2)),
      yieldPct: Number(yieldPct.toFixed(2)),
      yieldText: `${yieldPct.toFixed(2)}%`,
    });
  }
  return list;
}

function buildLocalDividendHoldingsView(snapshot) {
  const raw = listHoldings();
  const candidates = buildDividendHoldingCandidates(snapshot);
  const candByCode = new Map(candidates.map((c) => [c.code, c]));
  const items = [];
  let totalCny = 0;

  for (const h of raw) {
    if (!h || !h.id) continue;
    const market = String(h.market || "a").toLowerCase();
    const cleanCode = normalizeCode(h.code || h.name);
    const cand = candByCode.get(cleanCode);
    if (market !== "a" && market !== "us" && !cand) continue;
    const amountCny = Number(h.cost) > 0 && Number(h.quantity) > 0
      ? Math.round(Number(h.cost) * Number(h.quantity))
      : 0;
    totalCny += amountCny;
    const amountWan = Math.round((amountCny / 10000) * 100) / 100;
    const yieldPct = cand ? cand.yieldPct : 4.0;
    const estAnnualCny = Math.round(amountCny * (yieldPct / 100));
    items.push({
      id: h.id,
      market: cand ? "a" : market,
      code: cleanCode,
      name: h.name || (cand && cand.name) || cleanCode,
      cost: h.cost,
      quantity: h.quantity,
      amountCny,
      amountText: amountCny >= 10000
        ? `¥${Number(amountWan.toFixed(1))}万`
        : (amountCny > 0 ? `¥${amountCny}` : "未设金额"),
      yieldText: `${yieldPct.toFixed(2)}%`,
      estAnnualText: estAnnualCny > 0 ? `年息约 ¥${String(estAnnualCny).replace(/\B(?=(\d{3})+(?!\d))/g, ",")}` : "",
    });
  }
  const totalWan = Math.round((totalCny / 10000) * 100) / 100;
  return {
    items,
    totalCny,
    totalWan,
    totalText: totalCny >= 10000 ? `¥${Number(totalWan.toFixed(1))}万` : (totalCny > 0 ? `¥${totalCny}` : "¥0"),
  };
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

function compactCashflowPlan(plan) {
  if (!plan) return null;
  return {
    ...plan,
    months: (plan.months || []).map((m) => ({
      month: m.month,
      label: m.label,
      shortLabel: m.shortLabel,
      amountCny: m.amountCny,
      amountText: m.amountText,
      heightPct: m.heightPct,
      hasPayout: m.hasPayout,
      topNames: m.topNames,
    })),
  };
}

const IPO_CITY_PREFIX_RE = /^(?:深圳市|深圳|上海市|上海|北京市|北京|广州市|广州|杭州市|杭州|苏州市|苏州|合肥市|合肥|成都市|成都|武汉市|武汉|南京市|南京|无锡市|无锡|宁波市|宁波|重庆市|重庆|珠海市|珠海|佛山市|佛山|东莞市|东莞|中山市|中山|惠州市|惠州|厦门市|厦门|福州市|福州|泉州市|泉州|长沙市|长沙|郑州市|郑州|西安市|西安|青岛市|青岛|济南市|济南|大连市|大连|沈阳市|沈阳|天津市|天津|常州市|常州|南通市|南通|嘉兴市|嘉兴|绍兴市|绍兴|温州市|温州|台州市|台州|昆山市|昆山|芜湖市|芜湖|镇江市|镇江|宜昌市|宜昌|广东省|广东|江苏省|江苏|浙江省|浙江|山东省|山东|安徽省|安徽|福建省|福建|湖北省|湖北|湖南省|湖南)(?=[\u4e00-\u9fa5]{3,})/u;

function cleanIpoShortName(rawName, fallback = "") {
  let s = String(rawName || "")
    .replace(/\s*-\s*(?:B|W|SW|S)$/iu, "")
    .replace(/（[^）]*）/gu, "")
    .replace(/\([^)]*\)/g, "")
    .replace(/(?:股份有限公司|有限责任公司|集团控股有限公司|控股有限公司|集团有限公司|有限公司|集团公司)$/u, "")
    .replace(/\s+/g, " ")
    .replace(/([\u2E80-\u9FFF]) ([\u2E80-\u9FFF])/gu, "$1$2")
    .replace(/([\u2E80-\u9FFF]) ([\u2E80-\u9FFF])/gu, "$1$2")
    .trim()
    .replace(IPO_CITY_PREFIX_RE, "");

  let prev = "";
  while (s !== prev) {
    prev = s;
    s = s.replace(/^([\u4e00-\u9fa5]{3,})(?:机器人|技术|股份|控股|集团)$/u, "$1");
    if ([...s].length > 5) {
      s = s.replace(/^([\u4e00-\u9fa5]{3,})(?:电子科技|信息科技|生物科技|医疗科技|智能科技|新材料|半导体|微电子|科技|智能|电子|生物|医药|能源|材料)$/u, "$1");
    }
  }
  if (!s) return shortCompanyName(rawName, fallback, 5);
  if ([...s].length > 5) return shortCompanyName(s, fallback, 5);
  return s;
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
      shortName: cleanIpoShortName(item.name, cleanCode),
      listingDate: String(item.listingDate || ""),
      verdict: (item.publicAnswer && item.publicAnswer.verdict) || "招股中",
    };
  });
}

function trimIpoPickerList(rawList) {
  return (rawList || []).map((item) => ({
    code: item.code,
    shortName: cleanIpoShortName(item.name || item.shortName, item.code),
    listingDate: item.listingDate || "",
  }));
}

function buildIpoFormPresets(snapshot) {
  const listings = (snapshot && snapshot.hk && snapshot.hk.listings) || [];
  const history = (snapshot && snapshot.hk && snapshot.hk.history) || [];
  const out = [];
  const seen = new Set();
  for (const item of [...listings.slice(0, 3), ...history.slice(0, 5)]) {
    if (!item) continue;
    const code = normalizeCode(item.code || item.stockCode || item.rawCode);
    if (!code || seen.has(code)) continue;
    seen.add(code);
    const rawPx = String(item.offerPrice || item.offerPriceValue || "");
    const pxMatch = rawPx.match(/\d+(?:\.\d+)?/);
    const offerPrice = pxMatch ? Number(pxMatch[0]) : 16.2;
    const fc = Number((item.historicalReview && item.historicalReview.firstDayChange) ?? item.firstDayChange);
    out.push({
      code,
      name: cleanIpoShortName(item.name, code),
      offerPrice: Number.isFinite(offerPrice) && offerPrice > 0 ? offerPrice : 16.2,
      boardLotShares: Math.max(50, Math.round(Number(item.boardLotShares) || 200)),
      changePct: Number.isFinite(fc) ? Math.round(fc * 10) / 10 : 15,
    });
    if (out.length >= 6) break;
  }
  return out;
}

function buildWeeklyReview(overseasView) {
  return {
    count: overseasView && overseasView.checklist ? overseasView.checklist.length : 0,
    rows: (overseasView && overseasView.checklist) || [],
  };
}

function getYueContact() {
  const offer = Array.isArray(OFFERS) ? OFFERS.find((item) => item && item.id === "paid-group") : null;
  return {
    wechat: (offer && offer.copy) || "",
    toast: (offer && offer.toast) || "已复制岳老师微信号",
    qrImage: (COMMUNITY && COMMUNITY.wechatQrImage) || "",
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
    overviewSub: "ledger",
    todaySub: "reverse",
    ipoSub: "calc",
    overseasSub: "visa",
    watchSub: "radar",
    isIos: initIos,
    paymentEnabled: true,
    // 仅由云端紧急开关 paymentEnabled === false 触发，全平台（含 iOS 与安卓）统一走正常微信支付
    consultOnlyMode: false,
    iosLockCopy: IOS_LOCK_COPY,
    joinedGroup: false,
    verificationPending: false,
    statusBadge: "体验模式 · 可免费试算",
    state: { active: false },
    dailyCardText: "",

    // Tab 0: 总账 (overview: ledger #11 | goldchan #14 | stress #15 | digest #23)
    familyProfileOptions: FAMILY_PROFILE_OPTIONS,
    familyProfile: "balanced",
    familyLedger: null,
    familyDonutSrc: "",
    familyLockPrompt: "",

    goldChanBudgetOptions: GOLD_CHAN_BUDGET_OPTIONS,
    goldChanHorizonOptions: GOLD_CHAN_HORIZON_OPTIONS,
    goldChanBudgetWan: 10,
    goldChanYears: 3,
    goldChan: null,
    goldChanLockPrompt: "",

    goldStressPctOptions: GOLD_STRESS_PCT_OPTIONS,
    stressPrincipalOptions: STRESS_PRINCIPAL_OPTIONS,
    stressGoldPct: 10,
    stressPrincipalWan: 100,
    goldStress: null,
    stressLockPrompt: "",

    onePageDigest: null,
    digestLockPrompt: "",

    // Tab 1: 现金流 (today: reverse #9 | snowball #10)
    cfSource: "model",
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
    cfHoldingsOpen: false,
    cfHoldingAmtOptions: CF_HOLDING_AMT_OPTIONS,
    cfHoldingCandidates: [],
    cfHoldingSelectedCode: "",
    cfHoldingAmountWan: "10",
    cfLocalHoldings: [],
    cfLocalTotalText: "",

    snowballPrincipalOptions: SNOWBALL_PRINCIPAL_OPTIONS,
    snowballYieldOptions: SNOWBALL_YIELD_OPTIONS,
    snowballAddOptions: SNOWBALL_ADD_OPTIONS,
    sbPrincipalWan: 100,
    sbYieldPct: 4.5,
    sbAnnualAddWan: 0,
    cfSnowball: null,
    sbLockPrompt: "",

    // Tab 2: 打新 (ipo: calc | ledger #2 | audit #3)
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

    ipoLedger: null,
    ipoLedgerLimitLabel: "免费 0/3 笔",
    ipoLedgerLockPrompt: "",
    ipoAddSheetOpen: false,
    ipoFormPresets: [],
    ipoFormFeeOptions: IPO_FORM_FEE_OPTIONS,
    ipoFormLotsOptions: IPO_FORM_LOTS_OPTIONS,
    ipoFormChgOptions: IPO_FORM_CHG_OPTIONS,
    ipoForm: {
      code: "",
      name: "",
      offerPrice: "16.2",
      boardLotShares: "200",
      lotsWon: 1,
      feeHkd: 100,
      sellChangePct: 15,
    },

    ipoAudit: null,
    ipoAuditRedVisible: [],
    ipoAuditBlackVisible: [],
    ipoAuditHiddenSponsors: 0,
    ipoAuditLockPrompt: "",

    // Tab 3: 身份税 (overseas: visa | taxdiff #18 | pretrip #19)
    ageOptions: AGE_OPTIONS,
    degreeOptions: DEGREE_OPTIONS,
    incomeOptions: INCOME_OPTIONS,
    familyOptions: FAMILY_OPTIONS,
    renewalOptions: RENEWAL_OPTIONS,
    taxCapitalOptions: TAX_CAPITAL_OPTIONS,
    ovTrackOptions: OV_TRACK_OPTIONS,
    ovApprovalPresets: OV_APPROVAL_PRESETS,
    ovAgeBand: "le50",
    ovDegree: "top100_bachelor",
    ovIncomeBand: "100_250",
    ovFamilySize: 3,
    ovRenewalPath: "employed",
    ovInvestWan: 100,
    ovCountdownTrack: "tt_bc",
    ovApprovalYm: "2026-06",
    ovLockPrompt: "",
    overseas: null,
    ovQmasVisible: [],
    ovQmasHiddenCount: 0,
    ovChecklistVisible: [],
    ovChecklistHiddenCount: 0,

    taxDiffHoldingOptions: TAXDIFF_HOLDING_OPTIONS,
    taxDiffYieldOptions: TAXDIFF_YIELD_OPTIONS,
    taxDiffTypeOptions: TAXDIFF_TYPE_OPTIONS,
    tdHoldingWan: 100,
    tdYieldPct: 6,
    tdStockType: "hk_h",
    taxDiff: null,
    tdLockPrompt: "",

    pretrip: null,
    pretripLockPrompt: "",

    // Tab 4: 雷达 (watch: radar | diff #7 | stars)
    radarFilterOptions: RADAR_FILTER_OPTIONS,
    radarFilter: "all",
    smartRadar: null,
    smartRadarVisible: [],
    smartRadarHiddenCount: 0,
    smartRadarHasMore: false,
    smartRadarMoreCount: 0,
    radarLockPrompt: "",
    radarSheet: null,

    guruQuadrantOptions: GURU_QUADRANT_OPTIONS,
    guruQuadrant: "new",
    guruDiff: null,
    guruDiffRows: [],
    guruDiffHiddenCount: 0,
    guruDiffLockPrompt: "",

    incomingCandidate: null,
    watch: null,

    // 离屏高清私行海报 Canvas 严格按需挂载门控
    posterCanvasActive: false,
    posterBusy: false,

    // 岳老师微信二维码按需弹窗（动态读取 config/offers.js 与 config/community.js）
    showYueQr: false,
    yueQrImage: "",
    yueWechat: "",
    yueQrRemark: "",
    yueQrTitle: "",
    yueQrSub: "",
    yueCopied: false,

    disclaimer: WORKSPACE_DISCLAIMER,
  },

  onLoad(options = {}) {
    const queued = consumeTabQuery("/pages/workspace/index") || {};
    const merged = { ...queued, ...options };
    const cachedVip = safeGetStorage(VIP_CACHE_KEY, null);
    const joinedGroup = Boolean(cachedVip && cachedVip.paid);
    const isIos = Boolean(communityService && communityService.isIosPlatform && communityService.isIosPlatform());
    const rawTab = merged.tab || merged.focus || "";
    const tab = normalizeTab(rawTab);
    const hasIncomingWatch = Boolean(tab !== "ipo" && (merged.name || merged.code));
    const activeTab = hasIncomingWatch ? "watch" : tab;
    const activeSub = hasIncomingWatch ? "stars" : normalizeSub(activeTab, merged.sub, rawTab);
    const requestedIpoCode = merged.code && tab === "ipo" ? normalizeCode(merged.code) : "";

    let incomingCandidate = null;
    if (hasIncomingWatch) {
      const mkt = String(merged.market || "us");
      const code = String(merged.code || merged.id || "").trim();
      const name = String(merged.name || code || "").trim();
      if (name) {
        incomingCandidate = { market: mkt, id: code || name, code, name };
      }
    }

    this._checkedMap = safeGetStorage(MILESTONE_STORAGE_KEY, {}) || {};
    this._qmasMap = safeGetStorage(QMAS_STORAGE_KEY, {}) || {};
    const savedFamily = safeGetStorage(FAMILY_LEDGER_STORAGE_KEY, null);
    this._familyAlloc = savedFamily && savedFamily.alloc ? { ...FAMILY_DEFAULT_ALLOC, ...savedFamily.alloc } : { ...FAMILY_DEFAULT_ALLOC };
    const savedProfile = savedFamily && savedFamily.profile ? String(savedFamily.profile) : "balanced";
    const savedIpoRecs = safeGetStorage(IPO_LEDGER_STORAGE_KEY, []);
    this._ipoLedgerRecords = Array.isArray(savedIpoRecs) ? savedIpoRecs : [];
    this._pretripMap = safeGetStorage(PRETRIP_STORAGE_KEY, {}) || {};
    this._crsMap = safeGetStorage(CRS_STORAGE_KEY, { q_cn_183: true, q_tin_ready: true }) || { q_cn_183: true, q_tin_ready: true };
    const savedCountdown = safeGetStorage(OVERSEAS_COUNTDOWN_STORAGE_KEY, null);
    const savedApprovalYm = savedCountdown && typeof savedCountdown.approvalYm === "string" && /^\d{4}-\d{2}/.test(savedCountdown.approvalYm)
      ? savedCountdown.approvalYm.slice(0, 7)
      : "2026-06";
    const savedCountdownTrack = savedCountdown && ["tt_a", "tt_bc", "qmas"].includes(savedCountdown.countdownTrack)
      ? savedCountdown.countdownTrack
      : "tt_bc";
    this._requestedIpoCode = requestedIpoCode;
    this._viewBuilt = {};
    this._copyTexts = {};
    this._radarAllItems = [];
    this._radarFilteredItems = [];
    this._radarPageLimit = RADAR_PAGE_SIZE;
    this._ipoRawList = [];
    this._lastSnapshotKey = "";
    this._marketSynced = {};
    this._posterLock = false;

    const subKeyMap = {
      overview: "overviewSub",
      today: "todaySub",
      ipo: "ipoSub",
      overseas: "overseasSub",
      watch: "watchSub",
    };

    const initMeta = {
      displayMode: getDisplayMode(),
      isIos,
      consultOnlyMode: !this.data.paymentEnabled,
      activeTab,
      [subKeyMap[activeTab]]: activeSub,
      familyProfile: savedProfile,
      ovApprovalYm: savedApprovalYm,
      ovCountdownTrack: savedCountdownTrack,
      joinedGroup,
      statusBadge: joinedGroup ? "✓ 年度会员已解锁" : "体验模式 · 可免费试算",
      state: { active: joinedGroup },
      incomingCandidate,
    };

    track("workspace_open", { tab: activeTab });
    this.hydrateAll(false, null, initMeta);
    this._lastVipSyncAt = Date.now();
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
      metaPatch.statusBadge = cachedPaid ? "✓ 年度会员已解锁" : "体验模式 · 可免费试算";
      metaPatch.state = { active: cachedPaid };
    }
    if (this._didMount) {
      if (vipChanged) {
        this._viewBuilt = {};
        const sub = this.getActiveSub(this.data.activeTab);
        const tabPatch = this.buildViewPatch(this.data.activeTab, sub, this._snapshot || null, { joinedGroup: cachedPaid });
        this._viewBuilt[`${this.data.activeTab}:${sub}`] = true;
        this.setData({ ...metaPatch, ...tabPatch });
      } else if (this.data.activeTab === "watch") {
        const savedSig = collectSavedWatchEntries().map((x) => `${x.market}:${x.code || x.id}`).join(",");
        if (savedSig !== this._lastWatchSig) {
          this._lastWatchSig = savedSig;
          const sub = this.getActiveSub("watch");
          const tabPatch = this.buildViewPatch("watch", sub, this._snapshot || null);
          this._viewBuilt[`watch:${sub}`] = true;
          this.setData({ ...metaPatch, ...tabPatch });
        } else if (Object.keys(metaPatch).length) {
          this.setData(metaPatch);
        }
      } else if (Object.keys(metaPatch).length) {
        this.setData(metaPatch);
      }
      const nowMs = Date.now();
      if (vipChanged || !this._lastVipSyncAt || nowMs - this._lastVipSyncAt > 20000) {
        this._lastVipSyncAt = nowMs;
        this.syncVipStatus();
      }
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

  getActiveSub(tab, meta = null) {
    const t = normalizeTab(tab || this.data.activeTab);
    const src = meta || this.data;
    if (t === "overview") return src.overviewSub || this.data.overviewSub || "ledger";
    if (t === "ipo") return src.ipoSub || this.data.ipoSub || "calc";
    if (t === "overseas") return src.overseasSub || this.data.overseasSub || "visa";
    if (t === "watch") return src.watchSub || this.data.watchSub || "radar";
    return src.todaySub || this.data.todaySub || "reverse";
  },

  hydrateAll(force = false, onDone, initMeta = null) {
    const targetTab = (initMeta && initMeta.activeTab) || this.data.activeTab || "today";
    const targetSub = this.getActiveSub(targetTab, initMeta);
    const loadOpts = { force: Boolean(force) };
    if (!force) {
      if (targetTab === "ipo") {
        loadOpts.market = "hk";
        this._marketSynced.hk = true;
      } else if (targetTab === "watch") {
        loadOpts.market = "guru";
        this._marketSynced.guru = true;
      } else if (targetTab === "overview" && targetSub === "goldchan") {
        loadOpts.market = "gold";
        this._marketSynced.gold = true;
      } else if (targetTab === "overview" && targetSub === "digest") {
        loadOpts.market = "hk";
        this._marketSynced.hk = true;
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
        const activeTab = (pendingMeta && pendingMeta.activeTab) || this.data.activeTab || "today";
        const activeSub = this.getActiveSub(activeTab, pendingMeta);
        const viewKey = `${activeTab}:${activeSub}`;
        if (!pendingMeta && !force && dataKey && dataKey === this._lastSnapshotKey && this._viewBuilt && this._viewBuilt[viewKey]) {
          return;
        }
        this._snapshot = snapshot;
        this._lastSnapshotKey = dataKey;
        this._viewBuilt = {};
        deliveredSync = true;
        const overrides = pendingMeta
          ? {
              joinedGroup: pendingMeta.joinedGroup,
              familyProfile: pendingMeta.familyProfile,
              ovApprovalYm: pendingMeta.ovApprovalYm,
              ovCountdownTrack: pendingMeta.ovCountdownTrack,
            }
          : {};
        const viewPatch = this.buildViewPatch(activeTab, activeSub, snapshot, overrides);
        this._viewBuilt[viewKey] = true;
        if (pendingMeta) {
          this.setData({ ...pendingMeta, ...viewPatch });
          pendingMeta = null;
        } else {
          this.setData(viewPatch);
        }
      },
      () => {
        if (typeof onDone === "function") onDone();
      },
      loadOpts,
    );
    if (pendingMeta && !deliveredSync) {
      const activeTab = pendingMeta.activeTab || "today";
      const activeSub = this.getActiveSub(activeTab, pendingMeta);
      const viewPatch = this.buildViewPatch(activeTab, activeSub, this._snapshot || null, {
        joinedGroup: pendingMeta.joinedGroup,
        familyProfile: pendingMeta.familyProfile,
        ovApprovalYm: pendingMeta.ovApprovalYm,
        ovCountdownTrack: pendingMeta.ovCountdownTrack,
      });
      this._viewBuilt = { [`${activeTab}:${activeSub}`]: true };
      this.setData({ ...pendingMeta, ...viewPatch });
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

  /* ==================== View Builders (Strictly Lazy Per Sub-View) ==================== */

  buildFamilyLedgerPatch(snapshot, overrides = {}) {
    const profile = overrides.familyProfile !== undefined ? overrides.familyProfile : this.data.familyProfile;
    const alloc = overrides.alloc || this._familyAlloc || FAMILY_DEFAULT_ALLOC;
    const res = calcFamilyLedger(alloc, profile, snapshot);
    this._copyTexts.ledger = res.copyText;
    const familyDonutSrc = donutSvg(res.donutSegments, {
      size: 168,
      strokeWidth: 21,
      trackColor: "#EFECE6",
      innerFill: "#FFFFFF",
    });
    const { copyText: _dropCopy, donutSegments: _dropSegs, ...leanLedger } = res;
    if (leanLedger.goldGramsNote) {
      leanLedger.goldGramsNote = leanLedger.goldGramsNote
        .replace(/^黄金仓位折合上海金约\s*/, "折合上海金约 ")
        .replace(/（按\s*(¥[\d,.]+)\/克计）/, "（$1/克）");
    }
    return {
      familyProfile: res.profileId,
      familyLedger: leanLedger,
      familyDonutSrc,
    };
  },

  buildGoldChanPatch(snapshot, overrides = {}) {
    const budgetWan = overrides.goldChanBudgetWan !== undefined ? overrides.goldChanBudgetWan : this.data.goldChanBudgetWan;
    const years = overrides.goldChanYears !== undefined ? overrides.goldChanYears : this.data.goldChanYears;
    const res = calcGoldChannelCompare(budgetWan, years, snapshot);
    this._copyTexts.goldChan = res.copyText;
    const { copyText: _drop, ...lean } = res;
    return {
      goldChanBudgetWan: res.budgetWan,
      goldChanYears: res.horizonYears,
      goldChan: lean,
    };
  },

  buildGoldStressPatch(snapshot, overrides = {}) {
    const goldPct = overrides.stressGoldPct !== undefined ? overrides.stressGoldPct : this.data.stressGoldPct;
    const principalWan = overrides.stressPrincipalWan !== undefined ? overrides.stressPrincipalWan : this.data.stressPrincipalWan;
    const goldStress = calcGoldStressTest(goldPct, principalWan, snapshot);
    return {
      stressGoldPct: goldStress.goldPct,
      stressPrincipalWan: goldStress.principalWan,
      goldStress,
    };
  },

  buildOnePageDigestPatch(snapshot) {
    const res = buildFamilyOnePageDigest(snapshot);
    this._copyTexts.digest = res.copyText;
    const { copyText: _drop, ...leanDigest } = res;
    return { onePageDigest: leanDigest };
  },

  buildCashflowPatch(snapshot, overrides = {}) {
    const joined = overrides.joinedGroup !== undefined ? overrides.joinedGroup : this.data.joinedGroup;
    const cfSource = overrides.cfSource !== undefined ? overrides.cfSource : this.data.cfSource;
    const mode = overrides.cfMode !== undefined ? overrides.cfMode : this.data.cfMode;
    const targetMonthly = overrides.selectedTargetMonthly !== undefined ? overrides.selectedTargetMonthly : this.data.selectedTargetMonthly;
    const principalWan = overrides.selectedPrincipalWan !== undefined ? overrides.selectedPrincipalWan : this.data.selectedPrincipalWan;
    const strategy = overrides.selectedStrategy !== undefined ? overrides.selectedStrategy : this.data.selectedStrategy;
    const holdOverOneYear = overrides.holdOverOneYear !== undefined ? overrides.holdOverOneYear : this.data.holdOverOneYear;
    let selectedMonth = overrides.selectedMonth !== undefined ? overrides.selectedMonth : this.data.selectedMonth;
    if (!joined && selectedMonth > FREE_MONTH_LIMIT) selectedMonth = 1;

    let localHoldingsPatch = {};
    let personalEntries = null;
    let useActualPrincipal = Boolean(overrides.useActualPrincipal);
    if (cfSource === "mine") {
      const localView = buildLocalDividendHoldingsView(snapshot);
      localHoldingsPatch = {
        cfLocalHoldings: localView.items,
        cfLocalTotalText: localView.totalText,
      };
      const hasRecordedAmt = localView.items.some((x) => x.amountCny > 0);
      if (hasRecordedAmt) {
        personalEntries = localView.items;
        if (overrides.useActualPrincipal === undefined && mode === "principal" && overrides.selectedPrincipalWan === undefined) {
          useActualPrincipal = true;
        }
      } else {
        personalEntries = collectSavedWatchEntries();
      }
      if (this.data.cfHoldingsOpen || overrides.cfHoldingsOpen) {
        const candidates = buildDividendHoldingCandidates(snapshot);
        localHoldingsPatch.cfHoldingCandidates = candidates;
        if (!this.data.cfHoldingSelectedCode && candidates.length) {
          localHoldingsPatch.cfHoldingSelectedCode = candidates[0].code;
        }
      }
    }

    const rawPlan = cfSource === "mine"
      ? calcPersonalCashflowPlan(snapshot, personalEntries || [], {
          mode,
          targetMonthly,
          principalWan,
          holdOverOneYear,
          useActualPrincipal,
        })
      : calcMonthlyCashflowPlan(snapshot, {
          mode,
          targetMonthly,
          principalWan,
          strategy,
          holdOverOneYear,
        });

    const cfPlan = compactCashflowPlan(rawPlan);
    const cfDonutSrc = donutSvg(
      cfPlan.sleeves.map((s) => ({ value: Math.max(1, s.weight), color: s.color })),
      { size: 164, strokeWidth: 26, trackColor: "#EFECE6", innerFill: "#FFFFFF" },
    );
    const cfActiveMonthDetail = cfPlan.months.find((m) => m.month === selectedMonth) || cfPlan.months[0];
    let dailyCardText = "";
    if (joined && snapshot) {
      try {
        const digest = buildHomeDigest(snapshot);
        dailyCardText = buildDailyCard(digest, { asOf: dayText(snapshot.updatedAt || "") }) || "";
      } catch (_) {
        dailyCardText = "";
      }
    }
    return {
      cfSource,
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
      ...localHoldingsPatch,
    };
  },

  buildSnowballPatch(snapshot, overrides = {}) {
    const joined = overrides.joinedGroup !== undefined ? overrides.joinedGroup : this.data.joinedGroup;
    const principalWan = overrides.sbPrincipalWan !== undefined ? overrides.sbPrincipalWan : this.data.sbPrincipalWan;
    const yieldPct = overrides.sbYieldPct !== undefined ? overrides.sbYieldPct : this.data.sbYieldPct;
    const annualAddWan = overrides.sbAnnualAddWan !== undefined ? overrides.sbAnnualAddWan : this.data.sbAnnualAddWan;
    const res = calcDividendSnowball(snapshot, { principalWan, yieldPct, annualAddWan });
    this._copyTexts.snowball = res.copyText;
    const { copyText: _drop, ...lean } = res;
    if (!joined) {
      lean.milestones = lean.milestones.filter((m) => m.year <= 10);
    }
    return {
      sbPrincipalWan: res.principalWan,
      sbYieldPct: res.yieldPct,
      sbAnnualAddWan: res.annualAddWan,
      cfSnowball: lean,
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

  buildIpoLedgerPatch(snapshot, overrides = {}) {
    const joined = overrides.joinedGroup !== undefined ? overrides.joinedGroup : this.data.joinedGroup;
    const res = calcIpoLedgerSummary(this._ipoLedgerRecords || [], snapshot, getHkdToCny(snapshot));
    this._copyTexts.ipoLedger = res.copyReportText;
    const { copyReportText: _drop, ...leanLedger } = res;
    const ipoFormPresets = buildIpoFormPresets(snapshot);
    const limitLabel = joined
      ? `已记 ${res.customCount} 笔 · 会员无限`
      : `免费 ${res.customCount}/${FREE_IPO_LEDGER_LIMIT} 笔`;
    return {
      ipoLedger: leanLedger,
      ipoLedgerLimitLabel: limitLabel,
      ipoFormPresets,
    };
  },

  buildIpoAuditPatch(snapshot, overrides = {}) {
    const joined = overrides.joinedGroup !== undefined ? overrides.joinedGroup : this.data.joinedGroup;
    const rawIpoList = buildIpoRawList(snapshot);
    this._ipoRawList = rawIpoList;
    const ipoList = trimIpoPickerList(rawIpoList);
    let selectedIpoCode = overrides.selectedIpoCode !== undefined ? overrides.selectedIpoCode : this.data.selectedIpoCode;
    if (!selectedIpoCode || !rawIpoList.some((x) => x.code === selectedIpoCode)) {
      selectedIpoCode = rawIpoList[0].code;
    }
    const audit = buildIpoAuditAndSponsors(snapshot, selectedIpoCode);
    const maxPerSide = joined ? 4 : 2;
    const ipoAuditRedVisible = (audit.redList || []).slice(0, maxPerSide);
    const ipoAuditBlackVisible = (audit.blackList || []).slice(0, maxPerSide);
    const ipoAuditHiddenSponsors = Math.max(
      0,
      ((audit.redList || []).length - ipoAuditRedVisible.length)
      + ((audit.blackList || []).length - ipoAuditBlackVisible.length),
    );
    return {
      ipoList,
      selectedIpoCode,
      ipoAudit: {
        sampleCount: audit.sampleCount,
        overallWinRatePct: audit.overallWinRatePct,
        auditCard: audit.auditCard,
        note: audit.note,
      },
      ipoAuditRedVisible,
      ipoAuditBlackVisible,
      ipoAuditHiddenSponsors,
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
    const approvalYm = overrides.ovApprovalYm !== undefined ? overrides.ovApprovalYm : this.data.ovApprovalYm;
    const countdownTrack = overrides.ovCountdownTrack !== undefined ? overrides.ovCountdownTrack : this.data.ovCountdownTrack;

    const overseas = calcOverseasPlan({
      ageBand,
      degree,
      incomeBand,
      familySize,
      renewalPath,
      investWan,
      approvalYm,
      countdownTrack,
      hkdToCny: getHkdToCny(snapshot),
      qmasChecks: this._qmasMap || {},
      complianceChecks: this._checkedMap || {},
    });
    buildWeeklyReview(overseas);
    const qmasAll = (overseas.qmas && overseas.qmas.items) || [];
    const checkAll = overseas.checklist || [];
    this._qmasAllItems = qmasAll;
    this._checklistAllItems = checkAll;
    const ovQmasVisible = joined ? qmasAll : qmasAll.slice(0, 4);
    const ovChecklistVisible = joined ? checkAll : checkAll.slice(0, 2);
    // 剔除 overseas 内与 ovQmasVisible / ovChecklistVisible 100% 重复的 2.1 KB 冗余数组
    const { checklist: _dropCheck, qmas: rawQmas, ...overseasRest } = overseas;
    const leanOverseas = {
      ...overseasRest,
      checklistCount: checkAll.length,
      qmas: {
        score: rawQmas ? rawQmas.score : 0,
        total: rawQmas ? rawQmas.total : 12,
      },
    };
    return {
      ovAgeBand: ageBand,
      ovDegree: degree,
      ovIncomeBand: incomeBand,
      ovFamilySize: familySize,
      ovRenewalPath: renewalPath,
      ovInvestWan: investWan,
      ovApprovalYm: overseas.countdown.approvalYm,
      ovCountdownTrack: overseas.countdown.track,
      overseas: leanOverseas,
      ovQmasVisible,
      ovQmasHiddenCount: Math.max(0, qmasAll.length - ovQmasVisible.length),
      ovChecklistVisible,
      ovChecklistHiddenCount: Math.max(0, checkAll.length - ovChecklistVisible.length),
    };
  },

  buildTaxDiffPatch(overrides = {}) {
    const holdingWan = overrides.tdHoldingWan !== undefined ? overrides.tdHoldingWan : this.data.tdHoldingWan;
    const yieldPct = overrides.tdYieldPct !== undefined ? overrides.tdYieldPct : this.data.tdYieldPct;
    const stockType = overrides.tdStockType !== undefined ? overrides.tdStockType : this.data.tdStockType;
    const res = calcDividendTaxDiff({
      holdingWan,
      yieldPct,
      stockType,
      crsChecks: this._crsMap || {},
    });
    this._copyTexts.taxDiff = res.copyText;
    const { copyText: _drop, ...lean } = res;
    return {
      tdHoldingWan: res.holdingWan,
      tdYieldPct: res.yieldPct,
      tdStockType: res.stockType,
      taxDiff: lean,
    };
  },

  buildPretripPatch() {
    const res = buildPretripChecklist(this._pretripMap || {});
    this._copyTexts.pretrip = res.copyText;
    const { copyText: _drop, ...lean } = res;
    return { pretrip: lean };
  },

  buildRadarPatch(snapshot, overrides = {}) {
    const joined = overrides.joinedGroup !== undefined ? overrides.joinedGroup : this.data.joinedGroup;
    const filter = overrides.radarFilter !== undefined ? overrides.radarFilter : this.data.radarFilter;
    if (overrides.radarFilter !== undefined && overrides.radarFilter !== this.data.radarFilter) {
      this._radarPageLimit = RADAR_PAGE_SIZE;
    }
    const saved = collectSavedWatchEntries();
    const watchedSet = new Set(saved.map((s) => `${s.market}:${normalizeCode(s.code || s.id)}`));
    const radarFull = buildSmartMoneyRadar(snapshot, { filter });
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
    };
  },

  buildGuruDiffPatch(snapshot, overrides = {}) {
    const joined = overrides.joinedGroup !== undefined ? overrides.joinedGroup : this.data.joinedGroup;
    const quadrant = overrides.guruQuadrant !== undefined ? overrides.guruQuadrant : this.data.guruQuadrant;
    const board = buildGuruQuarterlyBoard(snapshot, { quadrant });
    this._copyTexts.guruDiff = board.copyText;
    const maxRows = joined ? VIP_GURU_DIFF_LIMIT : FREE_GURU_DIFF_LIMIT;
    const guruDiffRows = (board.rows || []).slice(0, maxRows);
    const guruDiffHiddenCount = joined ? 0 : Math.max(0, (board.rows || []).length - guruDiffRows.length);
    return {
      guruQuadrant: board.quadrant,
      guruDiff: {
        counts: board.counts,
        totalGurus: board.totalGurus,
      },
      guruDiffRows,
      guruDiffHiddenCount,
    };
  },

  buildWatchStarsPatch(snapshot, overrides = {}) {
    const joined = overrides.joinedGroup !== undefined ? overrides.joinedGroup : this.data.joinedGroup;
    const watch = buildWatchSection(snapshot, joined);
    return {
      watch: {
        items: watch.items,
        usingSamples: watch.usingSamples,
        savedCount: watch.savedCount,
        limitLabel: watch.limitLabel,
        quickChips: watch.quickChips,
      },
    };
  },

  buildViewPatch(tab, sub, snapshot, overrides = {}) {
    const t = normalizeTab(tab);
    const s = normalizeSub(t, sub);
    if (t === "overview") {
      if (s === "goldchan") return this.buildGoldChanPatch(snapshot, overrides);
      if (s === "stress") return this.buildGoldStressPatch(snapshot, overrides);
      if (s === "digest") return this.buildOnePageDigestPatch(snapshot);
      return this.buildFamilyLedgerPatch(snapshot, overrides);
    }
    if (t === "today") {
      if (s === "snowball") return this.buildSnowballPatch(snapshot, overrides);
      return this.buildCashflowPatch(snapshot, overrides);
    }
    if (t === "ipo") {
      if (s === "ledger") return this.buildIpoLedgerPatch(snapshot, overrides);
      if (s === "audit") return this.buildIpoAuditPatch(snapshot, overrides);
      return this.buildIpoPatch(snapshot, overrides);
    }
    if (t === "overseas") {
      if (s === "taxdiff") return this.buildTaxDiffPatch(overrides);
      if (s === "pretrip") return this.buildPretripPatch();
      return this.buildOverseasPatch(snapshot, overrides);
    }
    if (t === "watch") {
      if (s === "diff") return this.buildGuruDiffPatch(snapshot, overrides);
      if (s === "stars") return this.buildWatchStarsPatch(snapshot, overrides);
      return this.buildRadarPatch(snapshot, overrides);
    }
    return this.buildCashflowPatch(snapshot, overrides);
  },

  refreshViews(targetTab) {
    const snapshot = this._snapshot || null;
    const tab = normalizeTab(targetTab || this.data.activeTab);
    const sub = this.getActiveSub(tab);
    const patch = this.buildViewPatch(tab, sub, snapshot);
    this._viewBuilt = { ...(this._viewBuilt || {}), [`${tab}:${sub}`]: true };
    this.setData(patch);
  },

  syncVipStatus() {
    if (!hasStatusGateway() || !communityService || typeof communityService.status !== "function") return;
    communityService.status().then((st) => {
      if (!st) return;
      const paymentEnabled = st.paymentEnabled !== false;
      // 仅由云端紧急开关 paymentEnabled === false 触发，彻底解除 iOS 工具舱误锁
      const consultOnlyMode = !paymentEnabled;
      const pending = Boolean(st.verificationPending);
      const isPaid = Boolean(st.order && st.order.paid && !pending);
      const prevVip = safeGetStorage(VIP_CACHE_KEY, null);
      const nextOrderId = isPaid
        ? String((st.order && st.order.orderId) || (prevVip && prevVip.orderId) || "")
        : "";
      safeSetStorage(VIP_CACHE_KEY, { paid: isPaid, orderId: nextOrderId, at: Date.now() });
      const joinedRaw = Number(st.joinedCount);
      if (st.joinedCount !== null && st.joinedCount !== undefined && Number.isInteger(joinedRaw) && joinedRaw >= 0) {
        safeSetStorage(LADDER_CACHE_KEY, { joinedCount: joinedRaw, at: Date.now() });
      }

      const prevJoined = Boolean(this.data.joinedGroup);
      const prevConsult = Boolean(this.data.consultOnlyMode);
      const prevPending = Boolean(this.data.verificationPending);
      const prevPaymentEnabled = Boolean(this.data.paymentEnabled);
      const vipOrModeChanged = (isPaid !== prevJoined) || (consultOnlyMode !== prevConsult);
      const metaChanged = vipOrModeChanged || (pending !== prevPending) || (paymentEnabled !== prevPaymentEnabled);
      if (!metaChanged) return;

      const badge = pending
        ? "权益核验中（只读）"
        : (isPaid ? "✓ 年度会员已解锁" : "体验模式 · 可免费试算");
      const patch = {
        paymentEnabled,
        consultOnlyMode,
        joinedGroup: isPaid,
        verificationPending: pending,
        statusBadge: badge,
        state: { active: isPaid },
      };
      if (isPaid) {
        patch.familyLockPrompt = "";
        patch.goldChanLockPrompt = "";
        patch.stressLockPrompt = "";
        patch.digestLockPrompt = "";
        patch.cfLockPrompt = "";
        patch.sbLockPrompt = "";
        patch.ipoLockPrompt = "";
        patch.ipoLedgerLockPrompt = "";
        patch.ipoAuditLockPrompt = "";
        patch.ovLockPrompt = "";
        patch.tdLockPrompt = "";
        patch.pretripLockPrompt = "";
        patch.radarLockPrompt = "";
        patch.guruDiffLockPrompt = "";
      }
      if (vipOrModeChanged) {
        this._viewBuilt = {};
        const activeTab = this.data.activeTab || "today";
        const activeSub = this.getActiveSub(activeTab);
        const viewPatch = this.buildViewPatch(activeTab, activeSub, this._snapshot || null, { joinedGroup: isPaid });
        this._viewBuilt[`${activeTab}:${activeSub}`] = true;
        this.setData({ ...patch, ...viewPatch });
      } else {
        this.setData(patch);
      }
    }).catch(() => {});
  },

  ensureMarketSynced(syncMarket, tab, sub) {
    if (!syncMarket || (this._marketSynced && this._marketSynced[syncMarket])) return;
    this._marketSynced = { ...(this._marketSynced || {}), [syncMarket]: true };
    loadSnapshot(
      (snapshot) => {
        const dataKey = snapshot
          ? `${snapshot.updatedAt || ""}|${snapshot.revisionAt || ""}|${snapshot.shardVersions ? JSON.stringify(snapshot.shardVersions) : ""}|${snapshot.guruQuotes ? Object.keys(snapshot.guruQuotes).length : 0}`
          : "";
        if (dataKey && dataKey === this._lastSnapshotKey) return;
        this._snapshot = snapshot;
        this._lastSnapshotKey = dataKey;
        this._viewBuilt = {};
        if (this.data.activeTab === tab && this.getActiveSub(tab) === sub) {
          const nextPatch = this.buildViewPatch(tab, sub, snapshot);
          this._viewBuilt[`${tab}:${sub}`] = true;
          this.setData(nextPatch);
        }
      },
      null,
      { force: false, market: syncMarket },
    );
  },

  switchTab(e) {
    const tab = normalizeTab(e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.tab);
    if (tab === this.data.activeTab) return;
    const sub = this.getActiveSub(tab);
    const viewKey = `${tab}:${sub}`;
    if (!this._viewBuilt || !this._viewBuilt[viewKey]) {
      const patch = this.buildViewPatch(tab, sub, this._snapshot || null);
      this._viewBuilt = { ...(this._viewBuilt || {}), [viewKey]: true };
      this.setData({ activeTab: tab, ...patch });
    } else {
      this.setData({ activeTab: tab });
    }
    const syncMarket = tab === "ipo"
      ? "hk"
      : (tab === "watch"
        ? "guru"
        : (tab === "overview" && sub === "goldchan"
          ? "gold"
          : (tab === "overview" && sub === "digest" ? "hk" : "")));
    this.ensureMarketSynced(syncMarket, tab, sub);
  },

  switchSubTab(e) {
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {};
    const tab = normalizeTab(ds.tab || this.data.activeTab);
    const sub = normalizeSub(tab, ds.sub);
    const subFieldMap = {
      overview: "overviewSub",
      today: "todaySub",
      ipo: "ipoSub",
      overseas: "overseasSub",
      watch: "watchSub",
    };
    const field = subFieldMap[tab];
    if (tab === this.data.activeTab && this.data[field] === sub) return;
    const viewKey = `${tab}:${sub}`;
    if (!this._viewBuilt || !this._viewBuilt[viewKey]) {
      const patch = this.buildViewPatch(tab, sub, this._snapshot || null);
      this._viewBuilt = { ...(this._viewBuilt || {}), [viewKey]: true };
      this.setData({ activeTab: tab, [field]: sub, ...patch });
    } else {
      this.setData({ activeTab: tab, [field]: sub });
    }
    const syncMarket = (tab === "overview" && sub === "goldchan")
      ? "gold"
      : ((tab === "overview" && sub === "digest") ? "hk" : (tab === "watch" ? "guru" : (tab === "ipo" ? "hk" : "")));
    this.ensureMarketSynced(syncMarket, tab, sub);
  },

  /* ==================== Tab 0: 总账交互 (#11, #15, #23) ==================== */

  selectFamilyProfile(e) {
    const id = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id) || "balanced");
    if (id === this.data.familyProfile) return;
    const patch = this.buildFamilyLedgerPatch(this._snapshot, { familyProfile: id });
    if (this.data.joinedGroup) {
      safeSetStorage(FAMILY_LEDGER_STORAGE_KEY, { alloc: this._familyAlloc, profile: id });
    }
    this.setData({ ...patch, familyLockPrompt: "" });
  },

  adjustFamilySleeve(e) {
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {};
    const key = String(ds.key || "");
    const delta = Number(ds.delta) || 0;
    if (!key || !delta) return;
    if (!this.data.joinedGroup) {
      this.setData({
        familyLockPrompt: this.lockText("免费可预览默认 100万私行总账，年度会员解锁自定义保存与调仓单 ›"),
      });
      return;
    }
    const cur = { ...FAMILY_DEFAULT_ALLOC, ...(this._familyAlloc || {}) };
    cur[key] = Math.max(0, Math.min(5000, Math.round((Number(cur[key] || 0) + delta) * 10) / 10));
    this._familyAlloc = cur;
    safeSetStorage(FAMILY_LEDGER_STORAGE_KEY, { alloc: cur, profile: this.data.familyProfile });
    track("portfolio_edit", { kind: "family_ledger" });
    const patch = this.buildFamilyLedgerPatch(this._snapshot, { alloc: cur });
    this.setData({ ...patch, familyLockPrompt: "" });
  },

  inputFamilySleeve(e) {
    const key = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.key) || "");
    if (!key) return;
    if (!this.data.joinedGroup) {
      this.setData({
        familyLockPrompt: this.lockText("自定义家庭资产金额与本机留档属年度会员权益 · 解锁年度会员 ›"),
      });
      return;
    }
    const num = Number(e && e.detail && e.detail.value);
    if (!Number.isFinite(num) || num < 0) return;
    const cur = { ...FAMILY_DEFAULT_ALLOC, ...(this._familyAlloc || {}) };
    cur[key] = Math.min(5000, Math.round(num * 10) / 10);
    this._familyAlloc = cur;
    safeSetStorage(FAMILY_LEDGER_STORAGE_KEY, { alloc: cur, profile: this.data.familyProfile });
    const patch = this.buildFamilyLedgerPatch(this._snapshot, { alloc: cur });
    this.setData({ ...patch, familyLockPrompt: "" });
  },

  copyFamilyLedger() {
    if (!this.data.joinedGroup) {
      this.setData({
        familyLockPrompt: this.lockText("一键复制《家庭私行总账再平衡单》属年度会员权益 · 解锁年度会员 ›"),
      });
      return;
    }
    const text = this._copyTexts.ledger;
    if (!text || typeof wx === "undefined" || typeof wx.setClipboardData !== "function") return;
    wx.setClipboardData({
      data: text,
      success: () => {
        track("workspace_export", { kind: "family_ledger" });
        if (typeof wx.showToast === "function") wx.showToast({ title: "家庭总账已复制", icon: "none" });
      },
    });
  },

  selectGoldChanBudget(e) {
    const wan = Number(e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.wan);
    const opt = GOLD_CHAN_BUDGET_OPTIONS.find((x) => x.id === wan);
    if (!opt) return;
    if (!this.data.joinedGroup && !opt.free) {
      this.setData({
        goldChanLockPrompt: this.lockText(`${opt.label}买金 5 渠道省钱对比属年度会员权益 · 解锁年度会员 ›`),
      });
      return;
    }
    if (opt.id === this.data.goldChanBudgetWan) return;
    const patch = this.buildGoldChanPatch(this._snapshot, { goldChanBudgetWan: opt.id });
    this.setData({ ...patch, goldChanLockPrompt: "" });
  },

  selectGoldChanYears(e) {
    const years = Number(e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.years);
    if (![1, 3, 5].includes(years) || years === this.data.goldChanYears) return;
    const patch = this.buildGoldChanPatch(this._snapshot, { goldChanYears: years });
    this.setData({ ...patch, goldChanLockPrompt: "" });
  },

  copyGoldChanCompare() {
    if (!this.data.joinedGroup) {
      this.setData({
        goldChanLockPrompt: this.lockText("一键复制《买金 5 渠道省钱对比单》属年度会员权益 · 解锁年度会员 ›"),
      });
      return;
    }
    const text = this._copyTexts.goldChan;
    if (!text || typeof wx === "undefined" || typeof wx.setClipboardData !== "function") return;
    wx.setClipboardData({
      data: text,
      success: () => {
        track("workspace_export", { kind: "gold_channel_compare" });
        if (typeof wx.showToast === "function") wx.showToast({ title: "黄金比价单已复制", icon: "none" });
      },
    });
  },

  openGoldEtfGuide() {
    track("guide_open", { topic: "a-open", from: "workspace_goldchan" });
    openPage("/pages/guide/index?topic=a-open");
  },

  openYueQr(e) {
    if (!this.data.joinedGroup) {
      track("community_open", { from: "workspace" });
      openPage("/pages/community/index?from=workspace");
      return;
    }
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {};
    const remark = String(ds.remark || "水贝买金");
    const from = String(ds.from || "workspace");
    const title = String(ds.title || "添加岳老师微信");
    const sub = String(ds.sub || "进群交流 · 1v1 答疑 · 深圳线下见面");
    const contact = getYueContact();
    if (contact.qrImage) {
      this.setData({
        showYueQr: true,
        yueQrImage: contact.qrImage,
        yueWechat: contact.wechat,
        yueQrRemark: remark,
        yueQrTitle: title,
        yueQrSub: sub,
        yueCopied: false,
      });
      track("offer_qr_open", { id: "paid-group", from, remark });
      return;
    }
    this.copyYueWechat();
  },

  copyYueWechat() {
    const contact = getYueContact();
    const wechat = contact.wechat || this.data.yueWechat;
    if (!wechat || typeof wx === "undefined" || typeof wx.setClipboardData !== "function") return;
    wx.setClipboardData({
      data: wechat,
      success: () => {
        this.setData({ yueCopied: true });
        track("service_copy", { id: "paid-group", from: "workspace_qr" });
        if (typeof wx.showToast === "function") {
          wx.showToast({ title: this.data.yueQrRemark ? `已复制微信号，备注「${this.data.yueQrRemark}」` : contact.toast, icon: "none" });
        }
      },
    });
  },

  closeYueQr() {
    this.setData({ showYueQr: false });
  },

  selectStressGoldPct(e) {
    const pct = Number(e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.pct);
    if (![0, 10, 20].includes(pct) || pct === this.data.stressGoldPct) return;
    const patch = this.buildGoldStressPatch(this._snapshot, { stressGoldPct: pct });
    this.setData({ ...patch, stressLockPrompt: "" });
  },

  selectStressPrincipal(e) {
    const wan = Number(e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.wan);
    const opt = STRESS_PRINCIPAL_OPTIONS.find((x) => x.id === wan);
    if (!opt) return;
    if (!this.data.joinedGroup && !opt.free) {
      this.setData({
        stressLockPrompt: this.lockText(`${opt.label}家庭资产黄金压测属年度会员权益 · 解锁年度会员 ›`),
      });
      return;
    }
    if (opt.id === this.data.stressPrincipalWan) return;
    const patch = this.buildGoldStressPatch(this._snapshot, { stressPrincipalWan: opt.id });
    this.setData({ ...patch, stressLockPrompt: "" });
  },

  copyOnePageDigest() {
    if (!this.data.joinedGroup) {
      this.setData({
        digestLockPrompt: this.lockText("一键复制《望岳家庭资产一页纸内参》发群属年度会员权益 · 解锁年度会员 ›"),
      });
      return;
    }
    const text = this._copyTexts.digest;
    if (!text || typeof wx === "undefined" || typeof wx.setClipboardData !== "function") return;
    wx.setClipboardData({
      data: text,
      success: () => {
        track("daily_card_copy", { from: "workspace_digest" });
        if (typeof wx.showToast === "function") wx.showToast({ title: "一页内参已复制", icon: "none" });
      },
    });
  },

  /* ==================== Tab 1: 现金流交互 (#9, #10) ==================== */

  switchCfSource(e) {
    const src = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.src) || "model");
    if (src === this.data.cfSource) return;
    const overrides = { cfSource: src };
    if (src === "mine") {
      const localView = buildLocalDividendHoldingsView(this._snapshot);
      if (localView.items.some((x) => x.amountCny > 0)) {
        overrides.cfMode = "principal";
        overrides.useActualPrincipal = true;
      }
      this.ensureMarketSynced("a", "today", "reverse");
    }
    const patch = this.buildCashflowPatch(this._snapshot, overrides);
    this.setData({ ...patch, cfLockPrompt: "" });
  },

  toggleCfHoldingsForm() {
    const nextOpen = !this.data.cfHoldingsOpen;
    if (!nextOpen) {
      this.setData({ cfHoldingsOpen: false });
      return;
    }
    this.ensureMarketSynced("a", "today", "reverse");
    const candidates = buildDividendHoldingCandidates(this._snapshot);
    const selectedCode = this.data.cfHoldingSelectedCode && candidates.some((c) => c.code === this.data.cfHoldingSelectedCode)
      ? this.data.cfHoldingSelectedCode
      : (candidates[0] ? candidates[0].code : "");
    this.setData({
      cfHoldingsOpen: true,
      cfHoldingCandidates: candidates,
      cfHoldingSelectedCode: selectedCode,
    });
  },

  selectCfHoldingStock(e) {
    const code = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.code) || "");
    if (!code) return;
    this.setData({ cfHoldingSelectedCode: code });
  },

  selectCfHoldingAmt(e) {
    const wan = Number(e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.wan);
    if (!(wan > 0)) return;
    this.setData({ cfHoldingAmountWan: String(wan) });
  },

  inputCfHoldingAmt(e) {
    const val = e && e.detail ? String(e.detail.value || "") : "";
    this.setData({ cfHoldingAmountWan: val });
  },

  saveCfLocalHolding() {
    const candidates = (this.data.cfHoldingCandidates && this.data.cfHoldingCandidates.length)
      ? this.data.cfHoldingCandidates
      : buildDividendHoldingCandidates(this._snapshot);
    const code = this.data.cfHoldingSelectedCode || (candidates[0] && candidates[0].code) || "";
    const cand = candidates.find((c) => c.code === code);
    if (!cand) {
      if (typeof wx !== "undefined" && typeof wx.showToast === "function") {
        wx.showToast({ title: "请先选择一只收息标的", icon: "none" });
      }
      return;
    }
    const amountWan = Number(this.data.cfHoldingAmountWan);
    if (!Number.isFinite(amountWan) || amountWan <= 0 || amountWan > 5000) {
      if (typeof wx !== "undefined" && typeof wx.showToast === "function") {
        wx.showToast({ title: "请输入有效的持仓金额（万元）", icon: "none" });
      }
      return;
    }
    const amountCny = Math.round(amountWan * 10000);
    const unitPrice = cand.price > 0 ? cand.price : 10;
    const quantity = Math.max(1, Math.round((amountCny / unitPrice) * 100) / 100);
    upsertHolding({
      name: cand.name,
      code: cand.code,
      market: "a",
      cost: unitPrice,
      quantity,
      note: `收息持仓 ${amountWan}万`,
    });
    track("workspace_save", { kind: "cashflow_holding", code: cand.code });
    this._viewBuilt["watch:stars"] = false;
    this._viewBuilt["watch:radar"] = false;
    const patch = this.buildCashflowPatch(this._snapshot, {
      cfSource: "mine",
      cfMode: "principal",
      useActualPrincipal: true,
    });
    this.setData({
      ...patch,
      cfHoldingsOpen: false,
      cfLockPrompt: "",
    });
    if (typeof wx !== "undefined" && typeof wx.showToast === "function") {
      wx.showToast({ title: `已录入 ${cand.name} ${amountWan}万`, icon: "none" });
    }
  },

  deleteCfLocalHolding(e) {
    const id = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id) || "");
    if (!id) return;
    removeHolding(id);
    this._viewBuilt["watch:stars"] = false;
    this._viewBuilt["watch:radar"] = false;
    const patch = this.buildCashflowPatch(this._snapshot, {
      cfSource: "mine",
      useActualPrincipal: true,
    });
    this.setData({ ...patch, cfLockPrompt: "" });
    if (typeof wx !== "undefined" && typeof wx.showToast === "function") {
      wx.showToast({ title: "已移除该笔持仓", icon: "none" });
    }
  },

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
    if (tier.id === this.data.selectedTargetMonthly) return;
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
    if (tier.id === this.data.selectedPrincipalWan) return;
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
    if (opt.id === this.data.selectedStrategy) return;
    const patch = this.buildCashflowPatch(this._snapshot, { selectedStrategy: opt.id });
    this.setData({ ...patch, cfLockPrompt: "" });
  },

  toggleHoldTax() {
    const next = !this.data.holdOverOneYear;
    const patch = this.buildCashflowPatch(this._snapshot, { holdOverOneYear: next });
    if (patch.cfDonutSrc === this.data.cfDonutSrc) delete patch.cfDonutSrc;
    this.setData(patch);
  },

  selectCashflowMonth(e) {
    const m = Number(e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.month);
    if (!(m >= 1 && m <= 12)) return;
    if (!this.data.joinedGroup && m > FREE_MONTH_LIMIT) {
      this.setData({
        cfLockPrompt: this.lockText("4–12 月逐月到账标的明细属年度会员权益 · 解锁年度会员 ›"),
      });
      return;
    }
    if (m === this.data.selectedMonth) return;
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
      "【望岳投资 · 家庭年度收息方案测算】",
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

  selectSnowballPrincipal(e) {
    const wan = Number(e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.wan);
    const opt = SNOWBALL_PRINCIPAL_OPTIONS.find((x) => x.id === wan);
    if (!opt) return;
    if (!this.data.joinedGroup && !opt.free) {
      this.setData({
        sbLockPrompt: this.lockText(`${opt.label}滚雪球复利与 15 年明细属年度会员权益 · 解锁年度会员 ›`),
      });
      return;
    }
    if (opt.id === this.data.sbPrincipalWan) return;
    const patch = this.buildSnowballPatch(this._snapshot, { sbPrincipalWan: opt.id });
    this.setData({ ...patch, sbLockPrompt: "" });
  },

  selectSnowballYield(e) {
    const y = Number(e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.val);
    if (!(y > 0) || y === this.data.sbYieldPct) return;
    const patch = this.buildSnowballPatch(this._snapshot, { sbYieldPct: y });
    this.setData({ ...patch, sbLockPrompt: "" });
  },

  selectSnowballAdd(e) {
    const add = Number(e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.val);
    const opt = SNOWBALL_ADD_OPTIONS.find((x) => x.id === add);
    if (!opt) return;
    if (!this.data.joinedGroup && !opt.free) {
      this.setData({
        sbLockPrompt: this.lockText(`每年追加 ${opt.label} 复利模拟属年度会员权益 · 解锁年度会员 ›`),
      });
      return;
    }
    if (opt.id === this.data.sbAnnualAddWan) return;
    const patch = this.buildSnowballPatch(this._snapshot, { sbAnnualAddWan: opt.id });
    this.setData({ ...patch, sbLockPrompt: "" });
  },

  copySnowballPlan() {
    if (!this.data.joinedGroup) {
      this.setData({
        sbLockPrompt: this.lockText("一键复制《红利再投 10 年复利测算》属年度会员权益 · 解锁年度会员 ›"),
      });
      return;
    }
    const text = this._copyTexts.snowball;
    if (!text || typeof wx === "undefined" || typeof wx.setClipboardData !== "function") return;
    wx.setClipboardData({
      data: text,
      success: () => {
        track("workspace_export", { kind: "snowball" });
        if (typeof wx.showToast === "function") wx.showToast({ title: "复利测算已复制", icon: "none" });
      },
    });
  },

  /* ==================== Tab 2: 打新交互 (calc, #2 ledger, #3 audit) ==================== */

  selectIpoStock(e) {
    const code = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.code) || "");
    if (!code || code === this.data.selectedIpoCode) return;
    if (this.data.ipoSub === "audit") {
      if (!this.data.joinedGroup && this.data.ipoList.length > 0 && code !== this.data.ipoList[0].code) {
        this.setData({
          ipoAuditLockPrompt: this.lockText("切换全部新股 30 秒体检与完整红黑榜属年度会员权益 · 解锁年度会员 ›"),
        });
        return;
      }
      const patch = this.buildIpoAuditPatch(this._snapshot, { selectedIpoCode: code });
      this.setData({ ...patch, ipoAuditLockPrompt: "" });
      return;
    }
    const patch = this.buildIpoPatch(this._snapshot, { selectedIpoCode: code });
    this.setData({ ...patch, ipoLockPrompt: "" });
  },

  selectIpoLeverage(e) {
    const lev = Number(e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.lev);
    const opt = IPO_LEVERAGE_OPTIONS.find((x) => x.id === lev);
    if (!opt) return;
    if (!this.data.joinedGroup && !opt.free) {
      this.setData({
        ipoLockPrompt: this.lockText(`${opt.label}借钱打新盈亏测算属年度会员权益 · 解锁年度会员 ›`),
      });
      return;
    }
    if (opt.id === this.data.ipoLeverage) return;
    const patch = this.buildIpoPatch(this._snapshot, { ipoLeverage: opt.id });
    this.setData({ ...patch, ipoLockPrompt: "" });
  },

  selectIpoOwnCap(e) {
    if (!this.data.joinedGroup) {
      this.setData({ ipoLockPrompt: this.lockText("融资自有本金自定义属年度会员权益 · 解锁年度会员 ›") });
      return;
    }
    const cap = Number(e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.cap);
    if (!(cap > 0) || cap === this.data.ipoOwnCapitalHkd) return;
    const patch = this.buildIpoPatch(this._snapshot, { ipoOwnCapitalHkd: cap });
    this.setData({ ...patch, ipoLockPrompt: "" });
  },

  selectIpoRate(e) {
    if (!this.data.joinedGroup) {
      this.setData({ ipoLockPrompt: this.lockText("融资利率与计息天数调节属年度会员权益 · 解锁年度会员 ›") });
      return;
    }
    const rate = Number(e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.rate);
    if (!Number.isFinite(rate) || rate === this.data.ipoRatePct) return;
    const patch = this.buildIpoPatch(this._snapshot, { ipoRatePct: rate });
    this.setData({ ...patch, ipoLockPrompt: "" });
  },

  selectIpoLots(e) {
    const lots = Number(e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.lots);
    const opt = IPO_LOTS_OPTIONS.find((x) => x.id === lots);
    if (!opt) return;
    if (!this.data.joinedGroup && !opt.free) {
      this.setData({ ipoLockPrompt: this.lockText("多手中签盈亏一览属年度会员权益 · 解锁年度会员 ›") });
      return;
    }
    if (opt.id === this.data.ipoLotsWon) return;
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

  openIpoAddSheet() {
    const customCount = (this._ipoLedgerRecords || []).length;
    if (!this.data.joinedGroup && customCount >= FREE_IPO_LEDGER_LIMIT) {
      this.setData({
        ipoLedgerLockPrompt: this.lockText(`免费版支持记录 ${FREE_IPO_LEDGER_LIMIT} 笔打新流水，年度会员解锁无限记账 ›`),
      });
      return;
    }
    const presets = this.data.ipoFormPresets || buildIpoFormPresets(this._snapshot);
    const first = presets[0];
    this.setData({
      ipoAddSheetOpen: true,
      ipoFormPresets: presets,
      ipoLedgerLockPrompt: "",
      ipoForm: first
        ? {
            code: first.code,
            name: first.name,
            offerPrice: String(first.offerPrice),
            boardLotShares: String(first.boardLotShares),
            lotsWon: 1,
            feeHkd: 100,
            sellChangePct: first.changePct,
          }
        : {
            code: "",
            name: "",
            offerPrice: "16.2",
            boardLotShares: "200",
            lotsWon: 1,
            feeHkd: 100,
            sellChangePct: 15,
          },
    });
  },

  closeIpoAddSheet() {
    this.setData({ ipoAddSheetOpen: false });
  },

  pickIpoFormPreset(e) {
    const code = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.code) || "");
    const hit = (this.data.ipoFormPresets || []).find((x) => x.code === code);
    if (!hit) return;
    this.setData({
      ipoForm: {
        ...this.data.ipoForm,
        code: hit.code,
        name: hit.name,
        offerPrice: String(hit.offerPrice),
        boardLotShares: String(hit.boardLotShares),
        sellChangePct: hit.changePct,
      },
    });
  },

  onIpoFormInput(e) {
    const field = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.field) || "");
    if (!field) return;
    const val = e && e.detail ? e.detail.value : "";
    this.setData({ [`ipoForm.${field}`]: val });
  },

  pickIpoFormOption(e) {
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {};
    const field = String(ds.field || "");
    const val = Number(ds.val);
    if (!field || !Number.isFinite(val)) return;
    if (this.data.ipoForm && this.data.ipoForm[field] === val) return;
    this.setData({ [`ipoForm.${field}`]: val });
  },

  saveIpoLedgerEntry() {
    const f = this.data.ipoForm || {};
    const name = String(f.name || "").trim();
    if (!name) {
      if (typeof wx !== "undefined" && typeof wx.showToast === "function") {
        wx.showToast({ title: "请先选择或填写新股名称", icon: "none" });
      }
      return;
    }
    const offerPrice = Math.max(0.1, Number(f.offerPrice) || 10);
    const boardLotShares = Math.max(1, Math.round(Number(f.boardLotShares) || 200));
    const lotsWon = Math.max(1, Math.round(Number(f.lotsWon) || 1));
    const feeHkd = Math.max(0, Number(f.feeHkd) || 0);
    const sellChangePct = Number.isFinite(Number(f.sellChangePct)) ? Number(f.sellChangePct) : 0;
    const todayIso = dayText(new Date().toISOString());
    const entry = {
      id: `ipo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      code: normalizeCode(f.code || ""),
      name: name.slice(0, 10),
      offerPrice,
      boardLotShares,
      lotsWon,
      feeHkd,
      sellChangePct,
      date: todayIso,
      isSample: false,
    };
    const nextList = [entry, ...(this._ipoLedgerRecords || [])].slice(0, 60);
    this._ipoLedgerRecords = nextList;
    safeSetStorage(IPO_LEDGER_STORAGE_KEY, nextList);
    track("workspace_save", { kind: "ipo_ledger" });
    const patch = this.buildIpoLedgerPatch(this._snapshot);
    this.setData({ ...patch, ipoAddSheetOpen: false, ipoLedgerLockPrompt: "" });
    if (typeof wx !== "undefined" && typeof wx.showToast === "function") {
      wx.showToast({ title: "已记入本机账本", icon: "none" });
    }
  },

  deleteIpoLedgerEntry(e) {
    const id = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id) || "");
    if (!id) return;
    const nextList = (this._ipoLedgerRecords || []).filter((x) => x.id !== id);
    this._ipoLedgerRecords = nextList;
    safeSetStorage(IPO_LEDGER_STORAGE_KEY, nextList);
    const patch = this.buildIpoLedgerPatch(this._snapshot);
    this.setData({ ...patch, ipoLedgerLockPrompt: "" });
  },

  copyIpoLedgerReport() {
    const text = this._copyTexts.ipoLedger;
    if (!text || typeof wx === "undefined" || typeof wx.setClipboardData !== "function") return;
    wx.setClipboardData({
      data: text,
      success: () => {
        track("workspace_export", { kind: "ipo_ledger" });
        if (typeof wx.showToast === "function") wx.showToast({ title: "年度战绩单已复制", icon: "none" });
      },
    });
  },

  /* ==================== Tab 3: 身份税交互 (visa, #17 countdown, #18 taxdiff, #19 pretrip) ==================== */

  selectOvCountdownTrack(e) {
    const trackKey = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.track) || "tt_bc");
    if (!["tt_a", "tt_bc", "qmas"].includes(trackKey) || trackKey === this.data.ovCountdownTrack) return;
    safeSetStorage(OVERSEAS_COUNTDOWN_STORAGE_KEY, {
      approvalYm: this.data.ovApprovalYm || "2026-06",
      countdownTrack: trackKey,
    });
    const patch = this.buildOverseasPatch(this._snapshot, { ovCountdownTrack: trackKey });
    this.setData(patch);
  },

  onOvApprovalYmChange(e) {
    const raw = (e && e.detail && e.detail.value)
      || (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.ym)
      || "";
    const m = /^(\d{4})-(\d{1,2})/.exec(String(raw).trim());
    if (!m) return;
    const ym = `${m[1]}-${String(Number(m[2])).padStart(2, "0")}`;
    if (ym === this.data.ovApprovalYm) return;
    safeSetStorage(OVERSEAS_COUNTDOWN_STORAGE_KEY, {
      approvalYm: ym,
      countdownTrack: this.data.ovCountdownTrack || "tt_bc",
    });
    const patch = this.buildOverseasPatch(this._snapshot, { ovApprovalYm: ym });
    this.setData(patch);
  },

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
    if (this.data[field] === val) return;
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
    const curItems = this._qmasAllItems || this.data.ovQmasVisible || [];
    const hit = curItems.find((x) => x.id === id);
    const nextChecked = hit ? !hit.checked : true;
    const nextMap = { ...(this._qmasMap || {}), [id]: nextChecked };
    this._qmasMap = nextMap;
    safeSetStorage(QMAS_STORAGE_KEY, nextMap);
    // 增量路径更新（8.8 KB -> ~180 B）
    const nextPatch = this.buildOverseasPatch(this._snapshot);
    const visIdx = (this.data.ovQmasVisible || []).findIndex((x) => x.id === id);
    if (visIdx >= 0 && nextPatch.overseas) {
      this.setData({
        [`ovQmasVisible[${visIdx}].checked`]: nextChecked,
        "overseas.qmas.score": nextPatch.overseas.qmas.score,
        "overseas.match": nextPatch.overseas.match,
        ovLockPrompt: "",
      });
      return;
    }
    this.setData({ ...nextPatch, ovLockPrompt: "" });
  },

  toggleComplianceCheck(e) {
    const id = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id) || "");
    if (!id) return;
    const nextChecked = !(this._checkedMap && this._checkedMap[id]);
    const nextMap = { ...(this._checkedMap || {}), [id]: nextChecked };
    this._checkedMap = nextMap;
    safeSetStorage(MILESTONE_STORAGE_KEY, nextMap);
    // 增量路径更新（8.8 KB -> ~80 B）
    const visIdx = (this.data.ovChecklistVisible || []).findIndex((x) => x.id === id);
    if (visIdx >= 0 && this.data.overseas) {
      const checkedCount = (this._checklistAllItems || this.data.ovChecklistVisible || [])
        .reduce((acc, item) => acc + (nextMap[item.id] ? 1 : 0), 0);
      this.setData({
        [`ovChecklistVisible[${visIdx}].checked`]: nextChecked,
        "overseas.checkedComplianceCount": checkedCount,
      });
      return;
    }
    const patch = this.buildOverseasPatch(this._snapshot);
    this.setData(patch);
  },

  selectTaxDiffHolding(e) {
    const wan = Number(e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.wan);
    const opt = TAXDIFF_HOLDING_OPTIONS.find((x) => x.id === wan);
    if (!opt) return;
    if (!this.data.joinedGroup && !opt.free) {
      this.setData({
        tdLockPrompt: this.lockText(`${opt.label}港美股省税多档测算属年度会员权益 · 解锁年度会员 ›`),
      });
      return;
    }
    if (opt.id === this.data.tdHoldingWan) return;
    const patch = this.buildTaxDiffPatch({ tdHoldingWan: opt.id });
    this.setData({ ...patch, tdLockPrompt: "" });
  },

  selectTaxDiffYield(e) {
    const y = Number(e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.val);
    const opt = TAXDIFF_YIELD_OPTIONS.find((x) => x.id === y);
    if (!opt) return;
    if (!this.data.joinedGroup && !opt.free) {
      this.setData({
        tdLockPrompt: this.lockText(`${opt.label} 息率分档对比属年度会员权益 · 解锁年度会员 ›`),
      });
      return;
    }
    if (opt.id === this.data.tdYieldPct) return;
    const patch = this.buildTaxDiffPatch({ tdYieldPct: opt.id });
    this.setData({ ...patch, tdLockPrompt: "" });
  },

  selectTaxDiffType(e) {
    const id = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id) || "hk_h");
    if (id === this.data.tdStockType) return;
    const patch = this.buildTaxDiffPatch({ tdStockType: id });
    this.setData({ ...patch, tdLockPrompt: "" });
  },

  toggleCrsQuestion(e) {
    const id = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id) || "");
    if (!id) return;
    const nextMap = { ...(this._crsMap || {}) };
    nextMap[id] = !nextMap[id];
    this._crsMap = nextMap;
    safeSetStorage(CRS_STORAGE_KEY, nextMap);
    const patch = this.buildTaxDiffPatch();
    this.setData(patch);
  },

  copyTaxDiffReport() {
    if (!this.data.joinedGroup) {
      this.setData({
        tdLockPrompt: this.lockText("复制《港美股红利省税测算单》属年度会员权益 · 解锁年度会员 ›"),
      });
      return;
    }
    const text = this._copyTexts.taxDiff;
    if (!text || typeof wx === "undefined" || typeof wx.setClipboardData !== "function") return;
    wx.setClipboardData({
      data: text,
      success: () => {
        track("workspace_export", { kind: "tax_diff" });
        if (typeof wx.showToast === "function") wx.showToast({ title: "省税测算单已复制", icon: "none" });
      },
    });
  },

  togglePretripItem(e) {
    const id = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id) || "");
    if (!id) return;
    const nextMap = { ...(this._pretripMap || {}) };
    nextMap[id] = !nextMap[id];
    this._pretripMap = nextMap;
    safeSetStorage(PRETRIP_STORAGE_KEY, nextMap);
    const patch = this.buildPretripPatch();
    this.setData(patch);
  },

  copyPretripList() {
    if (!this.data.joinedGroup) {
      this.setData({
        pretripLockPrompt: this.lockText("一键复制《行前材料清单》发微信备忘属年度会员权益 · 解锁年度会员 ›"),
      });
      return;
    }
    const text = this._copyTexts.pretrip;
    if (!text || typeof wx === "undefined" || typeof wx.setClipboardData !== "function") return;
    wx.setClipboardData({
      data: text,
      success: () => {
        track("workspace_export", { kind: "pretrip" });
        if (typeof wx.showToast === "function") wx.showToast({ title: "行前清单已复制", icon: "none" });
      },
    });
  },

  /* ==================== Tab 4: 雷达交互 (radar, #7 diff, stars) ==================== */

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
    if (opt.id === this.data.radarFilter) return;
    const patch = this.buildRadarPatch(this._snapshot, { radarFilter: opt.id });
    this.setData({ ...patch, radarLockPrompt: "" });
  },

  selectGuruQuadrant(e) {
    const id = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id) || "new");
    if (id === this.data.guruQuadrant) return;
    const patch = this.buildGuruDiffPatch(this._snapshot, { guruQuadrant: id });
    this.setData({ ...patch, guruDiffLockPrompt: "" });
  },

  openGuruDiffRow(e) {
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {};
    if (ds.canOpen && ds.market && ds.id) {
      track("detail_open", { market: String(ds.market), id: String(ds.id) });
      openPage(`/pages/detail/index?market=${encodeURIComponent(ds.market)}&id=${encodeURIComponent(ds.id)}`);
      return;
    }
    if (ds.guruId) {
      track("detail_open", { market: "guru", id: String(ds.guruId) });
      openPage(`/pages/detail/index?market=guru&id=${encodeURIComponent(ds.guruId)}`);
    }
  },

  copyGuruDiffBoard() {
    if (!this.data.joinedGroup) {
      this.setData({
        guruDiffLockPrompt: this.lockText("一键复制《15家大佬季报抄作业单》属年度会员权益 · 解锁年度会员 ›"),
      });
      return;
    }
    const text = this._copyTexts.guruDiff;
    if (!text || typeof wx === "undefined" || typeof wx.setClipboardData !== "function") return;
    wx.setClipboardData({
      data: text,
      success: () => {
        track("workspace_export", { kind: "guru_diff" });
        if (typeof wx.showToast === "function") wx.showToast({ title: "大佬变动单已复制", icon: "none" });
      },
    });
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
    this._viewBuilt["watch:radar"] = false;
    this._viewBuilt["watch:stars"] = false;
    this._viewBuilt["today:reverse"] = false;
    const sub = this.getActiveSub("watch");
    const patch = sub === "stars"
      ? this.buildWatchStarsPatch(this._snapshot)
      : this.buildRadarPatch(this._snapshot);
    this._viewBuilt[`watch:${sub}`] = true;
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
    this._viewBuilt["watch:radar"] = false;
    this._viewBuilt["today:reverse"] = false;
    const patch = this.buildWatchStarsPatch(this._snapshot);
    this.setData({ ...patch, radarLockPrompt: "" });
  },

  loadMoreRadar() {
    if (!this.data.joinedGroup) {
      this.openVipUnlock();
      return;
    }
    const list = this._radarFilteredItems || [];
    const prevLen = (this.data.smartRadarVisible || []).length;
    const nextLimit = Math.min(list.length, (this._radarPageLimit || RADAR_PAGE_SIZE) + RADAR_PAGE_SIZE);
    this._radarPageLimit = nextLimit;
    const remaining = Math.max(0, list.length - nextLimit);
    // 路径增量追加，避免全量重发 18.3 KB 数组
    const patch = {
      smartRadarHasMore: remaining > 0,
      smartRadarMoreCount: remaining,
    };
    for (let i = prevLen; i < nextLimit; i += 1) {
      patch[`smartRadarVisible[${i}]`] = compactRadarItem(list[i]);
    }
    this.setData(patch);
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
    const fl = calcFamilyLedger(this._familyAlloc || FAMILY_DEFAULT_ALLOC, this.data.familyProfile, snap);
    const cf = this.data.cfPlan || this.buildCashflowPatch(snap).cfPlan;
    const ipo = this.data.ipoResult || this.buildIpoPatch(snap).ipoResult;
    const ov = this.data.overseas || this.buildOverseasPatch(snap).overseas;
    const watchData = buildWatchSection(snap, this.data.joinedGroup);
    const watchLines = ((watchData && watchData.items) || []).map(
      (r) => `- [${r.marketBadge}] ${r.name} (${r.code})：${r.priceText} (${r.changeText}) · ${r.zoneText}`,
    );
    const text = [
      "【望岳投资 · 私行会员工具舱全部记录导出】",
      `家庭总账：${fl.totalText}（${fl.profileLabel} · ${fl.healthLabel}）`,
      cf ? `现金流：${cf.summaryText}` : "",
      ipo ? `港股打新：${ipo.name} (${ipo.code}) ${ipo.leverage === 1 ? "现金" : `${ipo.leverage}倍融资`} 保本涨幅 ${ipo.breakevenGainText}（保本卖价 ${ipo.breakevenPriceText}）` : "",
      ov ? `身份税费：${ov.match.title} · 官方7年行政费 ${ov.fees.family7yText}` : "",
      "自选雷达：",
      ...(watchLines.length ? watchLines : ["- 暂无自定义自选"]),
    ].filter(Boolean).join("\n");
    wx.setClipboardData({
      data: text,
      success: () => {
        track("workspace_export", { count: watchLines.length });
        if (typeof wx.showToast === "function") wx.showToast({ title: "全部记录已复制", icon: "none" });
      },
    });
  },

  /* ==================== #2 & #23 高清私行海报长图生成器（4.5s 超时 + onFail 永不死锁） ==================== */

  resolvePosterCanvas(canvasId, attempt, onReady, onFail) {
    const failOut = () => {
      if (typeof onFail === "function") onFail();
    };
    if (!canvasId || typeof wx === "undefined" || !wx || typeof wx.createSelectorQuery !== "function") {
      failOut();
      return;
    }
    try {
      wx.createSelectorQuery()
        .in(this)
        .select(`#${canvasId}`)
        .fields({ node: true, size: true })
        .exec((res) => {
          const hit = res && res[0];
          if (!hit || !hit.node || !(hit.width > 0) || !(hit.height > 0)) {
            if (attempt < 15 && typeof setTimeout === "function") {
              setTimeout(() => this.resolvePosterCanvas(canvasId, attempt + 1, onReady, onFail), 40);
            } else {
              failOut();
            }
            return;
          }
          const canvas = hit.node;
          const winDpr = (wx.getWindowInfo && wx.getWindowInfo().pixelRatio) || 2;
          const dpr = Math.max(2, Math.min(3, Number(winDpr) || 2));
          canvas.width = Math.round(hit.width * dpr);
          canvas.height = Math.round(hit.height * dpr);
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            failOut();
            return;
          }
          ctx.scale(dpr, dpr);
          onReady(canvas, ctx, hit.width, hit.height);
        });
    } catch (_) {
      failOut();
    }
  },

  renderWorkspacePoster(kind, drawFn, payload, loadingTitle) {
    if (this.data.posterBusy || this._posterLock) return;
    this._posterLock = true;
    let finished = false;
    let safetyTimer = null;

    const done = () => {
      if (finished) return;
      finished = true;
      this._posterLock = false;
      if (safetyTimer) {
        clearTimeout(safetyTimer);
        safetyTimer = null;
      }
      if (typeof wx !== "undefined" && typeof wx.hideLoading === "function") {
        wx.hideLoading();
      }
      this.setData({ posterCanvasActive: false, posterBusy: false });
    };

    const onFail = (msg) => {
      done();
      if (typeof wx !== "undefined" && typeof wx.showToast === "function") {
        wx.showToast({ title: msg || "画布暂未就绪，可点击复制文字版", icon: "none" });
      }
    };

    if (typeof wx !== "undefined" && typeof wx.showLoading === "function") {
      wx.showLoading({ title: loadingTitle || "正在生成私行长图..." });
    }
    if (typeof setTimeout === "function") {
      safetyTimer = setTimeout(() => onFail("长图生成超时，可先使用复制文字"), 4500);
    }

    this.setData({ posterCanvasActive: true, posterBusy: true }, () => {
      this.resolvePosterCanvas(
        "ws-poster-canvas",
        0,
        (canvas, ctx, w, h) => {
          if (finished) return;
          try {
            drawFn(canvas, ctx, w, h, payload);
          } catch (_) {
            onFail("长图绘制失败，可先复制文字版");
            return;
          }
          if (typeof wx === "undefined" || typeof wx.canvasToTempFilePath !== "function") {
            done();
            return;
          }
          wx.canvasToTempFilePath({
            canvas,
            destWidth: Math.round(w * 2),
            destHeight: Math.round(h * 2),
            fileType: "png",
            quality: 1,
            success: (res) => {
              done();
              const tempPath = res && res.tempFilePath;
              if (!tempPath) return;
              track("workspace_export", { kind: `poster_${kind}` });
              if (typeof wx.previewImage === "function") {
                wx.previewImage({
                  current: tempPath,
                  urls: [tempPath],
                  fail: () => {
                    try {
                      const saveQr = require("../../utils/save-qr");
                      if (saveQr && typeof saveQr.saveQrToAlbum === "function") {
                        saveQr.saveQrToAlbum(tempPath, { successToast: "长图已保存到相册" });
                        return;
                      }
                    } catch (_) {}
                    if (typeof wx.saveImageToPhotosAlbum === "function") {
                      wx.saveImageToPhotosAlbum({
                        filePath: tempPath,
                        success: () => wx.showToast({ title: "长图已保存到相册", icon: "none" }),
                        fail: () => wx.showToast({ title: "请授权相册或使用复制文字", icon: "none" }),
                      });
                    }
                  },
                });
              }
            },
            fail: () => onFail("长图导出失败，可先复制文字版"),
          });
        },
        () => onFail(),
      );
    });
  },

  generateDigestPoster() {
    const payload = this.data.onePageDigest || buildFamilyOnePageDigest(this._snapshot);
    this.renderWorkspacePoster("digest", drawOnePageDigestPoster, payload, "正在生成内参长图...");
  },

  generateIpoPoster() {
    const payload = this.data.ipoLedger || calcIpoLedgerSummary(this._ipoLedgerRecords || [], this._snapshot, getHkdToCny(this._snapshot));
    this.renderWorkspacePoster("ipo_scorecard", drawIpoScorecardPoster, payload, "正在生成战绩长图...");
  },

  deleteAllRecords() {
    const runClear = () => {
      deleteWorkspace();
      this._checkedMap = {};
      this._qmasMap = {};
      this._familyAlloc = { ...FAMILY_DEFAULT_ALLOC };
      this._ipoLedgerRecords = [];
      this._pretripMap = {};
      this._crsMap = { q_cn_183: true, q_tin_ready: true };
      this._viewBuilt = {};
      const tab = normalizeTab(this.data.activeTab);
      const sub = this.getActiveSub(tab);
      const viewPatch = this.buildViewPatch(tab, sub, this._snapshot || null, {
        ovApprovalYm: "2026-06",
        ovCountdownTrack: "tt_bc",
      });
      this._viewBuilt = { [`${tab}:${sub}`]: true };
      this.setData({
        ...viewPatch,
        familyLockPrompt: "",
        goldChanLockPrompt: "",
        radarLockPrompt: "",
        ovLockPrompt: "",
        ipoLedgerLockPrompt: "",
        ovApprovalYm: "2026-06",
        ovCountdownTrack: "tt_bc",
        cfHoldingsOpen: false,
        cfLocalHoldings: [],
        cfLocalTotalText: "",
        radarSheet: null,
        ipoAddSheetOpen: false,
        showYueQr: false,
      });
      if (typeof wx !== "undefined" && typeof wx.showToast === "function") {
        wx.showToast({ title: "本机记录已清空", icon: "none" });
      }
    };
    if (typeof wx !== "undefined" && typeof wx.showModal === "function") {
      wx.showModal({
        title: "清空本机全部记录",
        content: "确认清空本机保存的家庭总账、打新账本、行前清单、优才自评与自选雷达？",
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
