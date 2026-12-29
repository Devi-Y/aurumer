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
const communityService = require("../../services/community");
let RUNTIME = {};
try { RUNTIME = require("../../config/runtime"); } catch (_) { RUNTIME = {}; }
let getDisplayMode = () => "standard";
try { ({ getDisplayMode } = require("../../utils/display-mode")); } catch (_) {}

const VIP_CACHE_KEY = "wangchao_community_vip_v1";
const MILESTONE_STORAGE_KEY = "aurum_milestone_checks_v1";
const FREE_WATCH_LIMIT = 3;

const CAPITAL_TIERS = [
  { id: 50, label: "50万", amountWan: 50, free: false },
  { id: 100, label: "100万", amountWan: 100, free: true },
  { id: 300, label: "300万", amountWan: 300, free: false },
  { id: 500, label: "500万", amountWan: 500, free: false },
];

const ALLOCATION_MODELS = [
  {
    id: "steady",
    label: "稳健收息",
    tag: "防守优先",
    free: false,
    weights: { usd: 50, a: 35, gold: 15 },
    usdMix: { sgov: 0.75, schd: 0.25 },
    aMix: { etf: 0.65, cjdl: 0.35 },
  },
  {
    id: "balanced",
    label: "均衡攻守",
    tag: "经典配置",
    free: true,
    weights: { usd: 40, a: 40, gold: 20 },
    usdMix: { sgov: 0.5, schd: 0.5 },
    aMix: { etf: 0.5, cjdl: 0.5 },
  },
  {
    id: "growth",
    label: "全球增长",
    tag: "红利增强",
    free: false,
    weights: { usd: 45, a: 30, gold: 25 },
    usdMix: { sgov: 0.3, schd: 0.7 },
    aMix: { etf: 0.4, cjdl: 0.6 },
  },
];

const STARTER_BENCHMARKS = [
  { market: "us", id: "NVDA", code: "NVDA", name: "英伟达" },
  { market: "a", id: "512890.SH", code: "512890", name: "红利低波ETF" },
  { market: "gold", id: "track", code: "Au99.99", name: "上海金 Au99.99" },
];

const QUICK_PICK_POOL = [
  { market: "us", id: "NVDA", code: "NVDA", name: "英伟达" },
  { market: "a", id: "512890.SH", code: "512890", name: "红利低波ETF" },
  { market: "gold", id: "track", code: "Au99.99", name: "上海金 Au99.99" },
  { market: "us", id: "SGOV", code: "SGOV", name: "美元短债ETF" },
  { market: "us", id: "SCHD", code: "SCHD", name: "美股红利ETF" },
  { market: "a", id: "600900.SH", code: "600900", name: "长江电力" },
  { market: "us", id: "VOO", code: "VOO", name: "标普500ETF" },
  { market: "us", id: "AAPL", code: "AAPL", name: "苹果" },
];

const OVERSEAS_MILESTONES = [
  {
    id: "hk-visa-renew",
    window: "逗留期满前 4 周",
    title: "香港高才通 / 优才续签递交窗口",
    detail: "核对在港聘用合同、薪俸税评税通知书（IR56B）或本地公司实质运营凭证",
    tag: "身份续签",
    url: "/pages/guide/index?topic=info",
  },
  {
    id: "hk-tax-bir60",
    window: "每年 4–5 月",
    title: "香港税务局个人报税表（BIR60）申报",
    detail: "归集薪俸税单、强积金（MPF）扣税凭证及跨境免税额申报材料",
    tag: "税务合规",
    url: "/pages/guide/index?topic=info",
  },
  {
    id: "hk-pr-7y",
    window: "每满 12 个月复核",
    title: "连续通常居住（7年永居）材料留存",
    detail: "留存单次离港不超 180 天记录、在港住址水电单及同名合规账户结单",
    tag: "永居核验",
    url: "/pages/guide/index?topic=info",
  },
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
    }
  } catch (_) {}
}

function formatCnyInt(n) {
  const num = Math.round(Number(n) || 0);
  return String(num).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

function formatSignedPct(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return "0.00%";
  return `${n >= 0 ? "+" : ""}${n.toFixed(2)}%`;
}

function normalizeCode(raw) {
  return String(raw || "")
    .trim()
    .toUpperCase()
    .replace(/\.HK$/i, "")
    .replace(/\.(SH|SZ)$/i, "");
}

function prevWeekdayText(isoDate) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoDate || "").trim());
  if (!m) return "";
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (Number.isNaN(dt.getTime())) return "";
  dt.setUTCDate(dt.getUTCDate() - 1);
  while (dt.getUTCDay() === 0 || dt.getUTCDay() === 6) {
    dt.setUTCDate(dt.getUTCDate() - 1);
  }
  const pad = (v) => String(v).padStart(2, "0");
  return `${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

function extractLiveAnchors(snapshot) {
  const usSleeves = (snapshot && snapshot.us && snapshot.us.sleeveQuotes) || [];
  const aFunds = (snapshot && snapshot.aShare && snapshot.aShare.funds) || [];
  const aQuotes = (snapshot && snapshot.aShare && snapshot.aShare.quotes) || [];
  const goldDom = (snapshot && snapshot.gold && snapshot.gold.quotes && snapshot.gold.quotes.domestic) || {};

  const sgov = usSleeves.find((x) => x && x.symbol === "SGOV") || {};
  const schd = usSleeves.find((x) => x && x.symbol === "SCHD") || {};
  const f512890 = aFunds.find((x) => normalizeCode(x && x.code) === "512890") || {};
  const f515180 = aFunds.find((x) => normalizeCode(x && x.code) === "515180") || {};
  const cjdl = aQuotes.find((x) => normalizeCode(x && x.code) === "600900") || {};

  const sgovYield = Number.isFinite(Number(sgov.dividendYield)) ? Number(sgov.dividendYield) : 3.66;
  const schdYield = Number.isFinite(Number(schd.dividendYield)) ? Number(schd.dividendYield) : 3.04;
  const etfYield = Number.isFinite(Number(f512890.dividendYield))
    ? Number(f512890.dividendYield)
    : (Number.isFinite(Number(f515180.dividendYield)) ? Number(f515180.dividendYield) : 4.38);
  const cjdlYield = Number.isFinite(Number(cjdl.currentDividendYield)) ? Number(cjdl.currentDividendYield) : 3.21;

  const sgovPrice = Number.isFinite(Number(sgov.price)) ? `$${Number(sgov.price).toFixed(2)}` : "$100.37";
  const schdPrice = Number.isFinite(Number(schd.price)) ? `$${Number(schd.price).toFixed(2)}` : "$34.82";
  const etfPrice = Number.isFinite(Number(f512890.currentPrice)) ? `¥${Number(f512890.currentPrice).toFixed(3)}` : "¥1.254";
  const cjdlPrice = Number.isFinite(Number(cjdl.currentPrice)) ? `¥${Number(cjdl.currentPrice).toFixed(2)}` : "¥31.12";
  const goldPrice = Number.isFinite(Number(goldDom.price)) ? `¥${Number(goldDom.price).toFixed(2)}/克` : "¥775.94/克";

  return {
    sgovYield,
    schdYield,
    etfYield,
    cjdlYield,
    sgovPrice,
    schdPrice,
    etfPrice,
    cjdlPrice,
    goldPrice,
  };
}

function buildSandboxView(snapshot, capitalWan, modelId) {
  const tier = CAPITAL_TIERS.find((t) => t.id === Number(capitalWan)) || CAPITAL_TIERS[1];
  const model = ALLOCATION_MODELS.find((m) => m.id === modelId) || ALLOCATION_MODELS[1];
  const anchors = extractLiveAnchors(snapshot);

  const usdYield = anchors.sgovYield * model.usdMix.sgov + anchors.schdYield * model.usdMix.schd;
  const aYield = anchors.etfYield * model.aMix.etf + anchors.cjdlYield * model.aMix.cjdl;
  const goldYield = 0;

  const totalCny = tier.amountWan * 10000;
  const usdAmt = Math.round(totalCny * (model.weights.usd / 100));
  const aAmt = Math.round(totalCny * (model.weights.a / 100));
  const goldAmt = Math.round(totalCny * (model.weights.gold / 100));

  const usdAnnual = Math.round(usdAmt * (usdYield / 100));
  const aAnnual = Math.round(aAmt * (aYield / 100));
  const totalAnnual = usdAnnual + aAnnual;
  const monthlyAvg = Math.round(totalAnnual / 12);
  const blendedYield = ((totalAnnual / totalCny) * 100).toFixed(2);

  const sleeves = [
    {
      id: "usd",
      title: "美元短债 · 红利底仓",
      anchorsText: `SGOV ${anchors.sgovPrice} · SCHD ${anchors.schdPrice}`,
      weight: model.weights.usd,
      capitalText: `${(usdAmt / 10000).toFixed(1).replace(/\.0$/, "")}万`,
      yieldText: `息率 ${usdYield.toFixed(2)}%`,
      cashflowText: `年收息约 ¥${formatCnyInt(usdAnnual)}`,
      color: "#10233E",
      url: "/pages/detail/index?market=us&id=SGOV",
    },
    {
      id: "a",
      title: "A股高息 · 红利低波",
      anchorsText: `512890 ${anchors.etfPrice} · 长江电力 ${anchors.cjdlPrice}`,
      weight: model.weights.a,
      capitalText: `${(aAmt / 10000).toFixed(1).replace(/\.0$/, "")}万`,
      yieldText: `息率 ${aYield.toFixed(2)}%`,
      cashflowText: `年收息约 ¥${formatCnyInt(aAnnual)}`,
      color: "#C5A059",
      url: "/pages/detail/index?market=a&id=600900",
    },
    {
      id: "gold",
      title: "黄金防守 · 抗通胀压舱",
      anchorsText: `上海金 Au99.99 ${anchors.goldPrice}`,
      weight: model.weights.gold,
      capitalText: `${(goldAmt / 10000).toFixed(1).replace(/\.0$/, "")}万`,
      yieldText: "零息抗波动",
      cashflowText: "对冲汇率与尾部回撤",
      color: "#5E8C7A",
      url: "/pages/detail/index?market=gold&id=track",
    },
  ];

  const donutSrc = donutSvg(
    sleeves.map((s) => ({ value: s.weight, color: s.color })),
    { size: 176, strokeWidth: 28, trackColor: "#ECE8DF", innerFill: "#FFFFFF" },
  );

  return {
    capitalId: tier.id,
    capitalLabel: tier.label,
    modelId: model.id,
    modelLabel: model.label,
    modelTag: model.tag,
    donutSrc,
    annualCashflowText: `¥${formatCnyInt(totalAnnual)}`,
    monthlyCashflowText: `¥${formatCnyInt(monthlyAvg)}`,
    blendedYieldText: `${blendedYield}%`,
    sleeves,
  };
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

function resolveRadarQuote(entry, snapshot) {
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
    price = Number(goldDom.price) || 775.94;
    changePct = Number(goldDom.changePercent) || 0;
    priceText = `¥${price.toFixed(2)}/克`;
    low = Number(goldPlan.domesticWatch && goldPlan.domesticWatch.low) || Math.round(price * 0.94);
    high = Number(goldPlan.domesticUpper && goldPlan.domesticUpper.high) || Math.round(price * 1.08);
    lowLabel = `低位区 ¥${Math.round(low)}`;
    highLabel = `高位区 ¥${Math.round(high)}`;
  } else if (market === "a") {
    const fund = aFunds.find((f) => normalizeCode(f.code) === norm);
    const quote = aQuotes.find((q) => normalizeCode(q.code) === norm);
    if (fund) {
      marketBadge = "A股ETF";
      title = fund.shortName || shortCompanyName(fund.name, "红利ETF", 8);
      codeLabel = norm;
      detailId = fund.code || `${norm}.SH`;
      price = Number(fund.currentPrice) || 1.254;
      changePct = Number(fund.changePercent) || 0;
      priceText = `¥${price.toFixed(3)}`;
      const b = historyBounds(fund.history, price);
      low = Number(fund.low52w) > 0 ? Number(fund.low52w) : b.low;
      high = Number(fund.high52w) > 0 ? Number(fund.high52w) : b.high;
      lowLabel = `区间低 ¥${low.toFixed(3)}`;
      highLabel = `区间高 ¥${high.toFixed(3)}`;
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
      lowLabel = `${plan ? "低接参考" : "区间低"} ¥${low.toFixed(2)}`;
      highLabel = `${plan ? "兑现参考" : "区间高"} ¥${high.toFixed(2)}`;
    }
  } else if (market === "hk") {
    marketBadge = "港股打新";
    const hk = hkListings.find((x) => normalizeCode(x.code) === norm.replace(/^HK-/i, ""));
    const rawCode = hk ? normalizeCode(hk.code) : norm.replace(/^HK-/i, "");
    title = hk ? shortCompanyName(hk.name, rawCode, 8) : (entry.name || rawCode);
    codeLabel = `${rawCode}.HK`;
    detailId = `hk-${rawCode}`;
    const offerNum = hk ? parseFloat(String(hk.offerPrice || "0")) : 0;
    price = offerNum || 10;
    priceText = hk && hk.offerPrice ? String(hk.offerPrice) : `HK$${price.toFixed(2)}`;
    changePct = 0;
    low = price * 0.9;
    high = price * 1.25;
    lowLabel = hk && hk.entryFee ? `一手 HK$${Math.round(Number(hk.entryFee))}` : "招股价下沿";
    highLabel = hk && hk.listingDate ? `上市 ${hk.listingDate.slice(5)}` : "首日观察区";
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
      lowLabel = `${plan ? "低位参考" : "52周低"} $${low.toFixed(2)}`;
      highLabel = `${plan ? "高位参考" : "52周高"} $${high.toFixed(2)}`;
    }
  }

  if (!(high > low) || !(price > 0)) {
    const base = price > 0 ? price : 100;
    low = base * 0.9;
    high = base * 1.1;
    if (!lowLabel) lowLabel = `低位 ${low.toFixed(1)}`;
    if (!highLabel) highLabel = `高位 ${high.toFixed(1)}`;
  }

  const rawPct = Math.round(((price - low) / Math.max(high - low, 1e-6)) * 100);
  const posPct = Math.max(0, Math.min(100, rawPct));
  const thumbPct = Math.max(5, Math.min(95, posPct));
  let zoneText = "区间中枢";
  let zoneTone = "mid";
  if (posPct <= 30) {
    zoneText = "近低位观察区";
    zoneTone = "low";
  } else if (posPct >= 75) {
    zoneText = "近高位风险区";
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
    changeText: market === "hk" ? ((entry.verdictText) || "待上市") : formatSignedPct(changePct),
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

function buildRadarView(snapshot, joinedGroup) {
  const saved = collectSavedWatchEntries();
  const usingSamples = saved.length === 0;
  const sourceEntries = usingSamples
    ? STARTER_BENCHMARKS.map((b) => ({ ...b, isSample: true }))
    : saved;

  const items = sourceEntries.map((entry) => resolveRadarQuote(entry, snapshot));
  const savedCodes = new Set(saved.map((s) => `${s.market}:${normalizeCode(s.code || s.id)}`));
  const quickChips = QUICK_PICK_POOL.map((chip) => {
    const k = `${chip.market}:${normalizeCode(chip.code || chip.id)}`;
    return {
      ...chip,
      chipKey: k,
      active: savedCodes.has(k),
    };
  });

  return {
    items,
    usingSamples,
    savedCount: saved.length,
    limitLabel: joinedGroup ? `已自选 ${saved.length} 只 · 年度会员无限席位` : `免费体验可存 ${saved.length}/${FREE_WATCH_LIMIT} 只（会员无限）`,
    quickChips,
  };
}

function buildMilestonesView(snapshot, checkedMap = {}) {
  const hkListings = (snapshot && snapshot.hk && snapshot.hk.listings) || [];
  const activeHk = hkListings
    .filter((item) => item && item.listingDate && (!item.publicAnswer || item.publicAnswer.verdict !== "申购已结束"))
    .slice(0, 6);
  const hkSource = activeHk.length ? activeHk : hkListings.slice(0, 4);
  const hkNodes = hkSource.map((item) => {
    const cleanCode = normalizeCode(item.code);
    const darkDate = item.darkPoolDate ? item.darkPoolDate.slice(5) : prevWeekdayText(item.listingDate);
    const listDate = item.listingDate ? item.listingDate.slice(5) : "待定";
    const fee = Number.isFinite(Number(item.entryFee)) ? `一手 HK$${Math.round(Number(item.entryFee))}` : (item.offerPrice || "");
    const verdict = (item.publicAnswer && item.publicAnswer.verdict) || "招股跟踪";
    return {
      id: `hk-${cleanCode}`,
      code: `${cleanCode}.HK`,
      title: shortCompanyName(item.name, cleanCode, 9),
      dateBadge: `暗盘 ${darkDate || "前一日"} · 上市 ${listDate}`,
      sub: `${item.offerPrice || "招股价待定"}${fee ? " · " + fee : ""}`,
      verdict,
      tone: verdict === "值得打" ? "gold" : "navy",
      url: `/pages/detail/index?market=hk&id=hk-${cleanCode}`,
    };
  });

  const aFunds = (snapshot && snapshot.aShare && snapshot.aShare.funds) || [];
  const aQuotes = (snapshot && snapshot.aShare && snapshot.aShare.quotes) || [];
  const aFundamentals = (snapshot && snapshot.aShare && snapshot.aShare.fundamentals) || [];
  const usSleeves = (snapshot && snapshot.us && snapshot.us.sleeveQuotes) || [];

  const divNodes = [];
  for (const fundRow of aFundamentals) {
    const plans = Array.isArray(fundRow && fundRow.upcomingDividends) ? fundRow.upcomingDividends : [];
    if (!plans.length) continue;
    const clean = normalizeCode(fundRow.code || fundRow.symbol);
    const qMatch = aQuotes.find((q) => normalizeCode(q.code) === clean);
    const plan = plans[0];
    divNodes.push({
      id: `div-${clean}`,
      badge: plan.exDividendDate ? `除息 ${plan.exDividendDate}` : (plan.progress || "待实施分红预案"),
      title: `${qMatch ? shortCompanyName(qMatch.name, clean, 8) : clean}（${clean}）`,
      detail: `${plan.plan || `10派${plan.perTenSharesRmb}元`} · 报告期 ${plan.reportBasis || "最新期"}`,
      url: `/pages/detail/index?market=a&id=${clean}`,
    });
  }

  const sgov = usSleeves.find((x) => x && x.symbol === "SGOV");
  const schd = usSleeves.find((x) => x && x.symbol === "SCHD");
  const f515180 = aFunds.find((x) => normalizeCode(x && x.code) === "515180");
  divNodes.push(
    {
      id: "div-sgov",
      badge: "每月月初除息",
      title: "SGOV 美元短债 ETF（月月派息）",
      detail: `现价 $${sgov && sgov.price ? Number(sgov.price).toFixed(2) : "100.37"} · 年化派息率 ${sgov && sgov.dividendYield ? Number(sgov.dividendYield).toFixed(2) : "3.66"}%`,
      url: "/pages/detail/index?market=us&id=SGOV",
    },
    {
      id: "div-schd",
      badge: "3 / 6 / 9 / 12月派息",
      title: "SCHD 美股红利 ETF（季度现金流）",
      detail: `现价 $${schd && schd.price ? Number(schd.price).toFixed(2) : "34.82"} · 年化股息率 ${schd && schd.dividendYield ? Number(schd.dividendYield).toFixed(2) : "3.04"}%`,
      url: "/pages/detail/index?market=us&id=SCHD",
    },
    {
      id: "div-515180",
      badge: "年度 / 半年度分红",
      title: "红利ETF与高息龙头派息跟踪",
      detail: `515180 现息率 ${f515180 && f515180.dividendYield ? Number(f515180.dividendYield).toFixed(2) : "4.38"}% · 6–7月密集除息季`,
      url: "/pages/detail/index?market=a&id=515180.SH",
    },
  );

  const overseasNodes = OVERSEAS_MILESTONES.map((m) => ({
    ...m,
    checked: Boolean(checkedMap && checkedMap[m.id]),
  }));

  return {
    hkNodes,
    divNodes,
    overseasNodes,
    totalCount: hkNodes.length + divNodes.length + overseasNodes.length,
  };
}

function normalizeTab(rawTab) {
  const t = String(rawTab || "").trim().toLowerCase();
  if (t === "watch" || t === "radar") return "watch";
  if (t === "review" || t === "nodes" || t === "milestones") return "review";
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

function buildWeeklyReview(milestones) {
  return {
    count: milestones ? milestones.totalCount : 0,
    rows: (milestones && milestones.overseasNodes) || [],
  };
}

Page({
  data: {
    displayMode: getDisplayMode(),
    activeTab: "today",
    joinedGroup: false,
    verificationPending: false,
    statusBadge: "会员专属 · 免费体验版",
    state: {
      active: false,
    },
    dailyCardText: "",
    capitalTiers: CAPITAL_TIERS,
    allocationModels: ALLOCATION_MODELS,
    selectedCapital: 100,
    selectedModel: "balanced",
    sandboxLockPrompt: "",
    radarLockPrompt: "",
    incomingCandidate: null,
    sandbox: buildSandboxView(null, 100, "balanced"),
    radar: buildRadarView(null, false),
    milestones: buildMilestonesView(null, {}),
    disclaimer: WORKSPACE_DISCLAIMER,
  },

  onLoad(options = {}) {
    const queued = consumeTabQuery("/pages/workspace/index") || {};
    const merged = { ...queued, ...options };
    const cachedVip = safeGetStorage(VIP_CACHE_KEY, null);
    const joinedGroup = Boolean(cachedVip && cachedVip.paid);
    const tab = normalizeTab(merged.tab || merged.focus);
    let incomingCandidate = null;
    if (merged.name || merged.code) {
      const mkt = String(merged.market || "us");
      const code = String(merged.code || merged.id || "").trim();
      const name = String(merged.name || code || "").trim();
      if (name) {
        incomingCandidate = { market: mkt, id: code || name, code, name };
      }
    }
    this._checkedMap = safeGetStorage(MILESTONE_STORAGE_KEY, {}) || {};
    this.setData({
      displayMode: getDisplayMode(),
      activeTab: incomingCandidate ? "watch" : tab,
      joinedGroup,
      statusBadge: joinedGroup ? "✓ 年度会员 · 全功能已解锁" : "会员专属 · 免费体验版",
      state: { active: joinedGroup },
      incomingCandidate,
    });
    track("workspace_open", { tab: incomingCandidate ? "watch" : tab });
    this.hydrateAll(false);
    this.syncVipStatus();
  },

  onShow() {
    const mode = getDisplayMode();
    if (mode !== this.data.displayMode) this.setData({ displayMode: mode });
    if (this._didMount) {
      this.refreshViews();
      this.syncVipStatus();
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

  hydrateAll(force = false, onDone) {
    loadSnapshot(
      (snapshot) => {
        this._snapshot = snapshot;
        this.refreshViews();
      },
      () => {
        if (typeof onDone === "function") onDone();
      },
      { force },
    );
  },

  refreshSentinel() {
    this.refreshViews();
  },

  markInboxRead() {},

  refreshViews() {
    const snapshot = this._snapshot || null;
    const joinedGroup = Boolean(this.data.joinedGroup);
    const sandbox = buildSandboxView(snapshot, this.data.selectedCapital, this.data.selectedModel);
    const radar = buildRadarView(snapshot, joinedGroup);
    const milestones = buildMilestonesView(snapshot, this._checkedMap);
    buildWeeklyReview(milestones);

    let dailyCardText = "";
    if (snapshot) {
      try {
        const digest = buildHomeDigest(snapshot);
        dailyCardText = buildDailyCard(digest, { asOf: snapshot.updatedAt || "" }) || "";
      } catch (_) {
        dailyCardText = "";
      }
    }

    this.setData({
      sandbox,
      radar,
      milestones,
      dailyCardText,
    });
  },

  syncVipStatus() {
    if (!hasStatusGateway() || !communityService || typeof communityService.status !== "function") return;
    communityService.status().then((st) => {
      if (!st) return;
      const pending = Boolean(st.verificationPending);
      const isPaid = Boolean(st.order && st.order.paid && !pending);
      safeSetStorage(VIP_CACHE_KEY, { paid: isPaid, at: Date.now() });
      const badge = pending
        ? "权益核验中（只读）"
        : (isPaid ? "✓ 年度会员 · 全功能已解锁" : "会员专属 · 免费体验版");
      const patch = {
        joinedGroup: isPaid,
        verificationPending: pending,
        statusBadge: badge,
        state: { active: isPaid },
      };
      if (isPaid) {
        patch.sandboxLockPrompt = "";
        patch.radarLockPrompt = "";
      }
      this.setData(patch);
      this.refreshViews();
    }).catch(() => {});
  },

  switchTab(e) {
    const tab = normalizeTab(e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.tab);
    if (tab === this.data.activeTab) return;
    this.setData({ activeTab: tab });
  },

  selectCapital(e) {
    const cap = Number(e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.cap);
    const tier = CAPITAL_TIERS.find((t) => t.id === cap);
    if (!tier) return;
    if (!this.data.joinedGroup && !tier.free) {
      this.setData({
        sandboxLockPrompt: `${tier.label}本金档位属年度会员专属沙盘 · 立即解锁 ›`,
      });
      return;
    }
    const sandbox = buildSandboxView(this._snapshot, tier.id, this.data.selectedModel);
    this.setData({
      selectedCapital: tier.id,
      sandboxLockPrompt: "",
      sandbox,
    });
  },

  selectModel(e) {
    const modelId = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.model) || "");
    const model = ALLOCATION_MODELS.find((m) => m.id === modelId);
    if (!model) return;
    if (!this.data.joinedGroup && !model.free) {
      this.setData({
        sandboxLockPrompt: `「${model.label}」模型属年度会员专属沙盘 · 立即解锁 ›`,
      });
      return;
    }
    const sandbox = buildSandboxView(this._snapshot, this.data.selectedCapital, model.id);
    this.setData({
      selectedModel: model.id,
      sandboxLockPrompt: "",
      sandbox,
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
        radarLockPrompt: `免费版支持 ${FREE_WATCH_LIMIT} 只自选雷达，年度会员解锁无限自选 · 立即解锁 ›`,
      });
      if (typeof wx !== "undefined" && typeof wx.showToast === "function") {
        wx.showToast({ title: "年度会员可解锁无限自选", icon: "none" });
      }
      return;
    }

    toggleQuickStar({ market, id, code, name });
    track("workspace_save", { kind: "watch" });
    const radar = buildRadarView(this._snapshot, this.data.joinedGroup);
    this.setData({
      radar,
      radarLockPrompt: "",
      incomingCandidate: null,
    });
  },

  addIncomingCandidate() {
    const cand = this.data.incomingCandidate;
    if (!cand) return;
    this.toggleQuickChip({
      currentTarget: {
        dataset: cand,
      },
    });
  },

  removeRadarItem(e) {
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {};
    if (ds.sample) return;
    if (ds.holdingId) {
      removeHolding(ds.holdingId);
    }
    if (ds.market && ds.id) {
      const stars = listQuickStars();
      const targetNorm = normalizeCode(ds.code || ds.id);
      const hit = stars.find((s) => s.market === ds.market && normalizeCode(s.code || s.id) === targetNorm);
      if (hit) {
        toggleQuickStar({ market: hit.market, id: hit.id, code: hit.code, name: hit.name });
      }
    }
    const radar = buildRadarView(this._snapshot, this.data.joinedGroup);
    this.setData({ radar, radarLockPrompt: "" });
  },

  toggleMilestoneCheck(e) {
    const id = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id) || "");
    if (!id) return;
    const nextMap = { ...(this._checkedMap || {}) };
    nextMap[id] = !nextMap[id];
    this._checkedMap = nextMap;
    safeSetStorage(MILESTONE_STORAGE_KEY, nextMap);
    const milestones = buildMilestonesView(this._snapshot, nextMap);
    this.setData({ milestones });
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
    const sb = this.data.sandbox;
    const radarLines = (this.data.radar.items || []).map(
      (r) => `- [${r.marketBadge}] ${r.name} (${r.code})：${r.priceText} (${r.changeText}) · ${r.zoneText} (${r.posPct}%)`,
    );
    const text = [
      "【望岳 · 家庭现金流沙盘与自选盯盘导出】",
      `当前沙盘：${sb.capitalLabel}本金 · ${sb.modelLabel}（预计年被动现金流 ${sb.annualCashflowText}，月均 ${sb.monthlyCashflowText}，静态息率 ${sb.blendedYieldText}）`,
      "自选雷达：",
      ...(radarLines.length ? radarLines : ["- 暂无自定义自选"]),
    ].join("\n");
    wx.setClipboardData({
      data: text,
      success: () => {
        track("workspace_export", { count: radarLines.length });
        if (typeof wx.showToast === "function") wx.showToast({ title: "记录已复制", icon: "none" });
      },
    });
  },

  deleteAllRecords() {
    const runClear = () => {
      deleteWorkspace();
      this._checkedMap = {};
      const radar = buildRadarView(this._snapshot, this.data.joinedGroup);
      const milestones = buildMilestonesView(this._snapshot, {});
      this.setData({ radar, milestones, radarLockPrompt: "" });
      if (typeof wx !== "undefined" && typeof wx.showToast === "function") {
        wx.showToast({ title: "本机记录已清空", icon: "none" });
      }
    };
    if (typeof wx !== "undefined" && typeof wx.showModal === "function") {
      wx.showModal({
        title: "清空本机自选与标记",
        content: "确认清空本机保存的自选雷达与节点核对标记？",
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
