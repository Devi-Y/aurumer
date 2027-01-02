const { loadSnapshot, snapshotVersionKey, getBundledSnapshot } = require("../../data/store");
const { registerSectionPrewarm } = require("../../utils/section-prewarm");
const { freshnessBanner } = require("../../utils/freshness-ui");
const { allItems, allAShareStockItems, findItem, findGuruQuote, groupDefinitions, shortCompanyName, shortOrgList, money, aShareDividendStability, tickerZhLabel, tickerShortZh, usPoolItems, usQualityEligibility } = require("../../utils/answers");
const { getDividendStability } = require("../../utils/dividend-stability");
const PRODUCT = require("../../config/product");
const {
  countTiles, usOrderState, usOrderLine, compareUsOrder, US_TRIGGERS,
  aOrderState, aOrderLine, compareAOrder, A_TRIGGERS, goldLevelNotes,
} = require("../../utils/order-plan");
// 结论行要按「低估 / 风险」这两个透镜选人，和今日答案用同一个判断。
const { parseOfferPrice, yieldImpliedPlan, goldZoneForPrice, goldPlanView, MAGNIFICENT_SEVEN, cleanUsGrossMargin, US_BANK_SYMBOLS, isABankCode } = require("../../utils/market-lenses");
// 港股打新「中签后」每只股票自己的观察分位——已经是详情页在用的同一份
// 真实数据计算，这里原样复用，不重新写一遍价格逻辑。
const { buildHkExitPlan, buildHkExitBands, HK_HOT_OVERSUBSCRIPTION } = require("../../utils/hk-exit-plan");
const { buildHkDecisionProfile, buildHkBacktestPlaybook } = require("../../utils/hk-decision");
// 美股「七姐妹」每行的判断句复用详情页同一套 usSignal——不是另起一套话术。
const { buildStrategySignal } = require("../../utils/strategy-signals");
const strategyEvidence = require("../../data/strategy-evidence");
function getBundled() {
  try {
    return typeof getBundledSnapshot === "function" ? getBundledSnapshot() : null;
  } catch (_) {
    return null;
  }
}
function getBundledGlobalMarkets() {
  const b = getBundled();
  return (b && b.globalMarkets) || null;
}

function defineLazyGetters(target, getters) {
  const cache = Object.create(null);
  const descriptors = {};
  for (const [key, compute] of Object.entries(getters)) {
    descriptors[key] = {
      enumerable: true,
      configurable: true,
      get() {
        if (!(key in cache)) cache[key] = compute();
        return cache[key];
      },
    };
  }
  Object.defineProperties(target, descriptors);
  return target;
}

function hydrateHkHistorySparks(rows) {
  if (!Array.isArray(rows)) return rows;
  for (const row of rows) {
    if (row && !row.sparkSrc && Array.isArray(row._sparkCloses) && row._sparkCloses.length >= 3) {
      row.sparkSrc = cleanSparkSvg(row._sparkCloses, { width: 104, height: 32 });
    }
  }
  return rows;
}

function slimHkHistoryRow(row, includeSpark = false) {
  if (!row || typeof row !== "object") return row;
  if (includeSpark && !row.sparkSrc && Array.isArray(row._sparkCloses) && row._sparkCloses.length >= 3) {
    row.sparkSrc = cleanSparkSvg(row._sparkCloses, { width: 104, height: 32 });
  }
  return {
    id: row.id,
    name: row.name,
    code: row.code,
    date: row.date,
    crowdText: row.crowdText,
    heatPct: row.heatPct || 0,
    sparkSrc: includeSpark ? (row.sparkSrc || "") : "",
    greyText: row.greyText,
    greyTone: row.greyTone,
    firstDayText: row.firstDayText,
    firstDayTone: row.firstDayTone,
    pnlText: row.pnlText,
    pnlTone: row.pnlTone,
    pnlPct: row.pnlPct || 0,
  };
}

function slimHkHistoryRows(rows, maxSparkCount = 4) {
  if (!Array.isArray(rows)) return [];
  return rows.map((row, idx) => slimHkHistoryRow(row, idx < maxSparkCount));
}

function slimUsSevenRows(rows) {
  return (Array.isArray(rows) ? rows : []).map((r) => ({
    id: r.id,
    name: r.name,
    code: r.code,
    shortVerdict: r.shortVerdict,
    verdictBadge: r.verdictBadge,
    verdictTone: r.verdictTone,
    rowSubPrefix: r.rowSubPrefix,
    hasSpark: Boolean(r.hasSpark),
    sparkSrc: r.sparkSrc || "",
    priceText: r.priceText,
    changeText: r.changeText,
    changeTone: r.changeTone,
    asOfText: r.asOfText,
    event: r.event || "",
    eventDate: r.eventDate || "",
  }));
}

function slimGuruLeaderboardRows(rows) {
  return (Array.isArray(rows) ? rows : []).map((r) => ({
    id: r.id,
    rank: r.rank,
    isTop3: Boolean(r.isTop3),
    isUnrated: Boolean(r.isUnrated),
    isMutedRow: Boolean(r.isMutedRow),
    marketBadge: r.marketBadge,
    marketGroup: r.marketGroup,
    displayName: r.displayName,
    metaLine: r.metaLine,
    primaryYieldText: r.primaryYieldText,
    primaryYieldTone: r.primaryYieldTone,
    subYieldText: r.subYieldText,
    subYieldTone: r.subYieldTone,
  }));
}

function slimGuruPillRows(rows) {
  return (Array.isArray(rows) ? rows : []).map((r) => ({
    id: r.id,
    name: r.name,
    pillName: r.pillName,
    marketBadge: r.marketBadge,
    marketGroup: r.marketGroup,
    discontinuedTag: r.discontinuedTag,
    hasPerf: Boolean(r.hasPerf),
    perfText: r.perfText,
  }));
}
const { goHome, openPage } = require("../../utils/nav");
const { getDisplayMode } = require("../../utils/display-mode");
const { setDetailSeed } = require("../../utils/nav-seed");
const { setDataIfChanged } = require("../../utils/set-data");
const { track } = require("../../utils/analytics");
const { eventBrief, eventFactFor } = require("../../utils/us-event-facts");
const { plainLabel, plainOverview } = require("../../utils/plain-reading");
const { getHistoricalDividendYield } = require("../../utils/historical-dividend-yield");
const { RESEARCH_DISCLAIMER } = require("../../utils/disclaimer");
const { scoreForItem } = require("../../utils/strategy-score");
const { MASTER_PLAYBOOKS } = require("../../utils/master-playbooks");
const { buildHkHistoryStats, hkFirstDaySeries } = require("../../utils/hk-history-stats");
const { buildDailyAnswers } = require("../../utils/daily-answers");
const { listHoldings } = require("../../utils/local-holdings");
const { marketSources } = require("../../utils/sources");
// 「机构持仓」的共识加减仓聚合，和今日答案卡片（未来持仓趋势）同一份计算，
// 不重新写一遍 13F 方向统计。
const { buildGuruTrend } = require("../../utils/guru-trend");
const { holdingLabel, instrumentSuffix } = require("../../utils/guru-changes");
const { SMART_MONEY_PROFILES } = require("../../utils/smart-money");
const SMART_PROFILE_BY_ID = new Map(SMART_MONEY_PROFILES.map((p) => [String(p.id || ""), p]));
// 页头那句「数据截至 …」和新闻资讯页共用同一个写法。
const { asOfText } = require("../../utils/dates");
const { marketReferenceAsOf, referenceDateText } = require("../../utils/historical-reference");
const { historicalGoldSeries, domesticGoldClose } = require("../../utils/gold-series");
const { goldParity } = require("../../utils/gold-parity");
const svgCharts = require("../../utils/svg-charts");
const {
  PALETTE,
  donutSvg,
  gaugeSvg,
  groupedBarsSvg,
  monthDensitySvg,
  cleanSparkSvg,
  hkHeroSkylineSvg,
  marketAreaSvg,
  aggregateWeeklyKlines,
  computeKlineMeta,
  klineSvg,
  buildKlineInteractive,
  pickKlinePoint,
  divergingColumnsSvg,
} = svgCharts;

function stepTradingIsoBack(baseIso, tradingDaysBack) {
  const m = String(baseIso || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return "";
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  let left = Math.max(0, Math.round(Number(tradingDaysBack) || 0));
  while (left > 0) {
    dt.setUTCDate(dt.getUTCDate() - 1);
    const wd = dt.getUTCDay();
    if (wd !== 0 && wd !== 6) left -= 1;
  }
  return dt.toISOString().slice(0, 10);
}

function stepMonthsIsoBack(baseIso, monthsBack) {
  const m = String(baseIso || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return "";
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 1));
  dt.setUTCMonth(dt.getUTCMonth() - Math.max(0, Math.round(Number(monthsBack) || 0)));
  return dt.toISOString().slice(0, 10);
}

function formatTrendDateLabel(iso, isMonthly = false) {
  const s = String(iso || "").trim();
  const full = s.match(/^(\d{4})-(\d{2})(?:-(\d{2}))?/);
  if (!full) return s;
  return isMonthly ? `${full[1]}-${full[2]}` : (full[3] ? `${full[2]}-${full[3]}` : `${full[1]}-${full[2]}`);
}

function buildSectionTrendChart(rawPoints, opts = {}) {
  const width = Number(opts.width) > 0 ? Number(opts.width) : 640;
  const height = Number(opts.height) > 0 ? Number(opts.height) : 220;
  const prefix = opts.prefix || "";
  const digits = Number.isFinite(Number(opts.digits)) ? Number(opts.digits) : 2;
  const endDateIso = String(opts.endDate || "").trim();
  const isMonthly = Boolean(opts.isMonthly);
  const periodLabel = String(opts.periodLabel || "").trim();
  const fmtVal = (v) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return "—";
    if (!prefix && digits === 0) return Math.round(n).toLocaleString("en-US");
    if (!prefix && digits > 0) return n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
    return `${prefix}${n.toFixed(digits)}`;
  };
  const arr = Array.isArray(rawPoints) ? rawPoints : [];
  const totalLen = arr.length;
  const normPoints = [];
  for (let i = 0; i < totalLen; i += 1) {
    const entry = arr[i];
    const close = Number(entry && typeof entry === "object" ? (entry.close ?? entry.value) : entry);
    if (!Number.isFinite(close) || close <= 0) continue;
    let dateStr = entry && typeof entry === "object" ? String(entry.date || entry.time || "").trim() : "";
    if (!dateStr && endDateIso) {
      const stepsBack = totalLen - 1 - i;
      dateStr = isMonthly ? stepMonthsIsoBack(endDateIso, stepsBack) : stepTradingIsoBack(endDateIso, stepsBack);
    }
    normPoints.push({ date: dateStr, close });
  }
  if (normPoints.length < 2) return null;

  let pack = null;
  if (typeof svgCharts.buildTrendInteractive === "function") {
    try {
      pack = svgCharts.buildTrendInteractive(normPoints, {
        width,
        height,
        prefix,
        digits,
        endDate: endDateIso,
        dark: Boolean(opts.dark),
      });
    } catch (_) {
      pack = null;
    }
  }

  const values = normPoints.map((p) => p.close);
  const firstVal = pack && Number.isFinite(Number(pack.firstVal)) ? Number(pack.firstVal) : values[0];
  const lastVal = pack && Number.isFinite(Number(pack.lastVal)) ? Number(pack.lastVal) : values[values.length - 1];
  const changePct = pack && Number.isFinite(Number(pack.changePct))
    ? Number(pack.changePct)
    : (firstVal > 0 ? ((lastVal - firstVal) / firstVal) * 100 : 0);
  const direction = (pack && pack.direction) || (changePct > 0.05 ? "up" : (changePct < -0.05 ? "down" : "flat"));
  const changeTone = direction === "up" ? "up" : (direction === "down" ? "down" : "flat");
  const changePctText = (pack && pack.changePctText) || `${changePct >= 0 ? "+" : ""}${changePct.toFixed(1)}%`;

  let highVal = pack && Number.isFinite(Number(pack.highVal)) ? Number(pack.highVal) : -Infinity;
  let lowVal = pack && Number.isFinite(Number(pack.lowVal)) ? Number(pack.lowVal) : Infinity;
  let highDate = (pack && pack.highDate) || "";
  let lowDate = (pack && pack.lowDate) || "";
  if (!Number.isFinite(highVal) || !Number.isFinite(lowVal)) {
    for (const p of normPoints) {
      if (p.close > highVal) { highVal = p.close; highDate = p.date; }
      if (p.close < lowVal) { lowVal = p.close; lowDate = p.date; }
    }
  }

  let src = (pack && pack.src) || "";
  if (!src) {
    if (typeof svgCharts.trendAreaSvg === "function") {
      try {
        src = svgCharts.trendAreaSvg(values, {
          width,
          height,
          tone: changePct >= 0 ? "up" : "down",
          dark: Boolean(opts.dark),
        });
      } catch (_) {
        src = "";
      }
    }
    if (!src) {
      src = marketAreaSvg(values, {
        width,
        height,
        tone: changePct >= 0 ? "up" : "down",
      });
    }
  }
  if (!src) return null;

  const packPoints = Array.isArray(pack && pack.points) && pack.points.length
    ? pack.points
    : normPoints.map((p, i) => ({
      date: p.date,
      close: p.close,
      pctFromStart: firstVal > 0 ? ((p.close - firstVal) / firstVal) * 100 : 0,
      xPct: Number((((16 + ((width - 32) * i) / Math.max(1, normPoints.length - 1)) / width) * 100).toFixed(1)),
    }));

  const touchPoints = packPoints.map((pt, i) => {
    const closeNum = Number(pt.close);
    const pctNum = Number.isFinite(Number(pt.pctFromStart))
      ? Number(pt.pctFromStart)
      : (firstVal > 0 ? ((closeNum - firstVal) / firstVal) * 100 : 0);
    const rawDate = String(pt.date || (normPoints[i] && normPoints[i].date) || "").trim();
    const dateText = rawDate ? formatTrendDateLabel(rawDate, isMonthly) : (isMonthly ? `第${i + 1}期` : `第${i + 1}日`);
    const xPct = Number.isFinite(Number(pt.xPct))
      ? Number(pt.xPct)
      : Number(((i / Math.max(1, packPoints.length - 1)) * 100).toFixed(1));
    return {
      isTrend: true,
      idx: i,
      index: i,
      xPct,
      dateText,
      closeText: fmtVal(closeNum),
      pctText: `较起点 ${pctNum >= 0 ? "+" : ""}${pctNum.toFixed(1)}%`,
      tone: pctNum > 0.05 ? "up" : (pctNum < -0.05 ? "down" : "flat"),
    };
  });

  const startIso = (pack && pack.startDate) || (normPoints[0] && normPoints[0].date) || "";
  const endIso = (pack && pack.endDate) || (normPoints[normPoints.length - 1] && normPoints[normPoints.length - 1].date) || "";
  const startDateLabel = formatTrendDateLabel(startIso, isMonthly);
  const endDateLabel = formatTrendDateLabel(endIso, isMonthly);
  const dateRangeText = startDateLabel && endDateLabel ? `${startDateLabel} 至 ${endDateLabel}` : "";
  const rangePos = highVal > lowVal ? Math.max(0, Math.min(100, Math.round(((lastVal - lowVal) / (highVal - lowVal)) * 100))) : 50;

  return {
    chartView: {
      src,
      count: normPoints.length,
      periodLabel,
      changePct,
      changePctText,
      changeText: periodLabel ? `${periodLabel} ${changePctText}` : changePctText,
      changeTone,
      direction,
      highVal,
      lowVal,
      highDate,
      lowDate,
      highLabel: `最高 ${fmtVal(highVal)}`,
      lowLabel: `最低 ${fmtVal(lowVal)}`,
      latestLabel: `最新 ${fmtVal(lastVal)}`,
      startDateLabel,
      endDateLabel,
      dateText: dateRangeText,
      dateRangeText,
      rangePos,
    },
    touchPoints,
  };
}

function pickTrendOrKlinePoint(points, touchX, rectLeft = 16, rectWidth = 310) {
  if (!Array.isArray(points) || !points.length || !Number.isFinite(Number(touchX))) return null;
  if (points[0] && points[0].isTrend) {
    const w = Number(rectWidth) > 40 ? Number(rectWidth) : 310;
    const left = Number.isFinite(Number(rectLeft)) ? Number(rectLeft) : 16;
    const touchPct = Math.max(0, Math.min(100, ((Number(touchX) - left) / w) * 100));
    let best = points[0];
    let bestDist = Math.abs(Number(best.xPct || 0) - touchPct);
    for (let i = 1; i < points.length; i += 1) {
      const dist = Math.abs(Number(points[i].xPct || 0) - touchPct);
      if (dist < bestDist) {
        best = points[i];
        bestDist = dist;
      }
    }
    return best ? { active: true, ...best } : null;
  }
  return pickKlinePoint(points, touchX, rectLeft, rectWidth);
}

const SHORT_TAG_MAP = {
  NVDA: "AI芯片",
  MSFT: "云计算",
  AAPL: "手机生态",
  GOOGL: "搜索AI",
  GOOG: "搜索AI",
  AMZN: "电商云",
  META: "社交广告",
  TSLA: "智能电车",
  AMD: "服务器芯片",
  AVGO: "通信芯片",
  TSM: "晶圆代工",
  ORCL: "企业云",
  PLTR: "AI软件",
  MSTR: "数字资产",
  CRWD: "网络安全",
  ARM: "芯片架构",
  NFLX: "流媒体",
  COST: "仓储超市",
  LLY: "创新药",
  ASML: "光刻机",
  V: "支付清算",
  MA: "支付清算",
  JPM: "综合银行",
  WMT: "连锁零售",
  UNH: "医疗保险",
  "600900": "水电龙头",
  "600036": "零售银行",
  "600941": "通信龙头",
  "601088": "煤电一体",
  "000333": "白电龙头",
  "000651": "空调家电",
  "601398": "国有大行",
  "601939": "国有大行",
  "601288": "国有大行",
  "601988": "国有大行",
  "601328": "国有大行",
  "600000": "股份银行",
  "600938": "海上油气",
  "600377": "高速公路",
  "600585": "水泥龙头",
  "600011": "火电绿电",
  "601166": "股份银行",
  "600019": "钢铁龙头",
  "601006": "重载铁路",
  "601225": "优质煤炭",
  "600028": "石油化工",
  "601857": "油气龙头",
  "515180": "红利ETF",
};

function shortTagFor(market, id, code, industry) {
  const cleanId = String(id || "").replace(/\.(SH|SZ|HK)$/i, "").toUpperCase();
  const cleanCode = String(code || "").replace(/\.(SH|SZ|HK)$/i, "").toUpperCase();
  if (SHORT_TAG_MAP[cleanId]) return SHORT_TAG_MAP[cleanId];
  if (SHORT_TAG_MAP[cleanCode]) return SHORT_TAG_MAP[cleanCode];
  if (industry) {
    const first = String(industry).split(/[\/、·,，]/)[0].trim();
    return first.length > 5 ? first.slice(0, 5) : first;
  }
  return market === "us" ? "美股" : (market === "a" ? "红利" : "新股");
}

function formatACode(code, id) {
  const raw = String(code || id || "").trim();
  if (!raw) return "";
  if (/\.(SH|SZ)$/i.test(raw)) return raw.toUpperCase();
  return /^6|^5/.test(raw) ? `${raw}.SH` : `${raw}.SZ`;
}
const { toneOf, sampleSeries, sparklineSvg, zeroAxisBars } = require("../../utils/sparkline");

const META = {
  hk: {
    title: "港股打新",
    // 副标题跟着今日答案那五问走：上新、值得打、避雷、暗盘、首日。
    one: "上新 / 值得打 / 避雷 / 上市前夜暗盘 / 首日",
    tone: "hk",
    icon: "/assets/home/hk.svg",
    kicker: "新股申购",
  },
  us: {
    title: "美股指数",
    // 长期观察与行业观察并入七姐妹、底仓两张卡后，副标题只留还在首屏的四件事。
    one: "标普纳指 / 宽基ETF / 七大巨头",
    tone: "us",
    icon: "/assets/home/us.svg",
    kicker: "宽基与龙头",
  },
  a: {
    title: "A股收息",
    // 「周期短持」那张卡撤了以后副标题还写着周期。跟着今日答案那四张走：
    // 两个维度的前五，外加参考买卖两侧。
    one: "分红稳定性 / 历史股息率",
    tone: "a",
    icon: "/assets/home/a.svg",
    kicker: "分红清单",
  },
  gold: {
    title: "黄金投资",
    // 这行是栏目页的副标题，要跟今日答案那四问对上：什么价、能不能买、要不要卖、拐点。
    one: "历史价格 / 区间涨跌 / 均线变化",
    tone: "gold",
    icon: "/assets/home/gold.svg",
    kicker: "价格观察",
  },
  guru: {
    title: "名人持仓",
    one: "持仓 · 历史披露变化",
    tone: "guru",
    icon: "/assets/home/guru.svg",
    kicker: "学习与对照",
  },
};

// 分组网格里的图标按结论基调走：值得打/暂缓观察/暂不建议三种已有配色的
// 分组配对应图标，其余分组（以及历史样本对照等跳转入口）用统一的中性图标。
const TILE_TONE_ICONS = {
  worth: "/assets/section/tone-worth.svg",
  caution: "/assets/section/tone-caution.svg",
  avoid: "/assets/section/tone-avoid.svg",
};
const TILE_DEFAULT_ICON = "/assets/section/tile-default.svg";
function tileIcon(id) {
  return TILE_TONE_ICONS[id] || TILE_DEFAULT_ICON;
}

function hasNumber(value) {
  return value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value));
}

// 港股打新页按原型忠实复刻：只有「近期申购」「中签后」两个视图，不做长桥
// 那种整月日历网格或状态筛选列表——样本量撑不起，原型也没有这两块。
// 截止日只有 YYYY-MM-DD，没有时间，不编一个「10:00」出来。
function hkDeadlineOffset(value) {
  const match = String(value || "").match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (!match) return null;
  const targetUtc = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const cnNow = new Date(Date.now() + 8 * 3600_000);
  const todayCnUtc = Date.UTC(cnNow.getUTCFullYear(), cnNow.getUTCMonth(), cnNow.getUTCDate());
  return Math.round((targetUtc - todayCnUtc) / 86400000);
}

const HK_CORNERSTONE_NOISE_RE = /禁售期|财务报告准则|会计准则|补充协议|配发结果|历史财务|公允价值|招股章程|全球发售|香港发售|国际发售|发售股份|联交所|证券及期货|概无|不适用|董事|监事|亏损|增值税|所得税|外商投资企业|中国结算|中央结算|税法|拨备|减值|应收|折旧|摊销/u;

function cleanCornerstoneNames(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const raw of list) {
    const s = String(raw || "").trim();
    if (!s || s.length < 2 || s.length > 22) continue;
    if (HK_CORNERSTONE_NOISE_RE.test(s)) continue;
    if (seen.has(s)) continue;
    seen.add(s);
    out.push(s);
  }
  return out;
}

function normalizeHkSponsorShort(rawName) {
  const s = String(rawName || "").trim();
  if (!s || /见历史|招股文件|待定|暂无/u.test(s)) return "";
  if (/中国国际金融|中金/u.test(s)) return "中金公司";
  if (/中信建投/u.test(s)) return "中信建投";
  if (/中信里昂|中信证券|中信/u.test(s)) return "中信证券";
  if (/华泰/u.test(s)) return "华泰国际";
  if (/中银/u.test(s)) return "中银国际";
  if (/高盛/u.test(s)) return "高盛亚洲";
  if (/摩根士丹利/u.test(s)) return "摩根士丹利";
  if (/摩根大通/u.test(s)) return "摩根大通";
  if (/国泰君安/u.test(s)) return "国泰君安";
  if (/海通/u.test(s)) return "海通国际";
  if (/招银/u.test(s)) return "招银国际";
  if (/招商/u.test(s)) return "招商证券";
  if (/广发/u.test(s)) return "广发香港";
  if (/建银/u.test(s)) return "建银国际";
  if (/农银/u.test(s)) return "农银国际";
  if (/工银/u.test(s)) return "工银国际";
  if (/瑞银|UBS/iu.test(s)) return "瑞银集团";
  if (/美林|BofA/iu.test(s)) return "美银证券";
  return s
    .replace(/（香港）|\(香港\)|（国际）|\(国际\)|（亚洲）|\(亚洲\)|有限责任公司|股份有限公司|有限公司|金融控股|企业融资|融资|证券|国际|资本/gu, "")
    .trim()
    .slice(0, 6);
}

// 「2,665.8百万港元」→「HK$26.7亿」；认不出单位就不显示，不猜。
// 有占比写「基石占比 35.2%」，只有金额写「基石金额 HK$1.2亿」——同一列不能一行是百分比、
// 一行是钱数还共用一个「基石」，读者分不清哪个是哪个。
function hkCornerstoneStat(raw) {
  const percent = finiteOrNull(raw.cornerstonePercent);
  if (percent != null && percent > 0) return { label: "大机构锁仓", value: `${percent.toFixed(1)}%`, pct: Math.max(0, Math.min(100, Math.round(percent))) };
  const match = String(raw.cornerstoneAmount || "").replace(/,/g, "").match(/([\d.]+)\s*(百万|亿)/);
  const value = match ? Number(match[1]) * (match[2] === "亿" ? 1e8 : 1e6) : NaN;
  if (Number.isFinite(value) && value > 0) {
    return {
      label: "大机构锁仓",
      value: value >= 1e8 ? `HK$${(value / 1e8).toFixed(1)}亿` : `HK$${Math.round(value / 1e4)}万`,
    };
  }
  if (raw.prospectusExtracted === false) {
    return { label: "大机构锁仓", value: "待核招股书", pct: 0 };
  }
  return { label: "大机构锁仓", value: "无大机构锁仓", pct: 0 };
}

function hkTone(group) {
  if (group === "worth") return "worth";
  if (group === "caution") return "caution";
  if (group === "settled") return "settled";
  return "avoid";
}

function sortHkHistoryRows(rows, sortId = "latest") {
  const list = Array.isArray(rows) ? rows.slice() : [];
  if (sortId === "firstDay") {
    return list.sort((a, b) => (b.firstDayNum ?? -1e9) - (a.firstDayNum ?? -1e9));
  }
  if (sortId === "pnl") {
    return list.sort((a, b) => (b.pnlNum ?? -1e9) - (a.pnlNum ?? -1e9));
  }
  if (sortId === "drop") {
    return list.sort((a, b) => (a.firstDayNum ?? 1e9) - (b.firstDayNum ?? 1e9));
  }
  return list.sort((a, b) => String(b.listingDateIso || "").localeCompare(String(a.listingDateIso || "")));
}

// 「近期申购」取还在接受申购的三档（值得打/暂缓观察/暂不建议）；「中签后」
// 取已出配发结果、还没被上游归档进历史的一档（group:"settled"）。两个视图
// 曾经共用同一份「live」过滤池，导致一只股票配发结果一出就同时从两边消失——
// 现在按各自的真实生命周期阶段分开取数，一只股票任一时刻只属于其中一边。
function buildHkModule(snapshot) {
  const items = allItems(snapshot, "hk");
  const applyItems = items.filter((item) => (item.lenses || []).some((lens) => lens === "live" || lens === "date-pending"));
  const exitItems = items.filter((item) => item.group === "settled" || item.pendingListing || (item.lenses || []).includes("pending-listing"));
  const endedItems = items.filter((item) => item.group === "ended");
  const normHkCode = (v) => String(v || "").trim().replace(/^hk-(?:history-)?/i, "").replace(/\.HK$/i, "").replace(/^0+/, "").toUpperCase();
  const todayCn = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
  const settledByCode = new Map();
  for (const it of endedItems) {
    const rawH = it.raw || {};
    const revH = rawH.historicalReview || {};
    const fdH = finiteOrNull(revH.firstDayChange ?? rawH.firstDayChange);
    if (fdH == null) continue;
    const ck = normHkCode(rawH.stockCode || it.code || it.id);
    if (ck) settledByCode.set(ck, { item: it, raw: rawH, firstDay: fdH });
  }

  const applyList = applyItems.map((item) => {
    const raw = item.raw || {};
    const offer = parseOfferPrice(raw.offerPrice || raw.priceHigh || raw.priceLow);
    const entryFee = finiteOrNull(raw.entryFee);
    const deadline = raw.offerDeadline || raw.offerEnd;
    const deadlineOffset = hkDeadlineOffset(deadline);
    const hkHourNow = new Date(Date.now() + 8 * 3600_000).getUTCHours();
    const closed = deadlineOffset != null && (deadlineOffset < 0 || (deadlineOffset === 0 && hkHourNow >= 12));
    const rawFirstSponsor = Array.isArray(raw.sponsorNames) && raw.sponsorNames.length
      ? String(raw.sponsorNames[0] || "")
      : (raw.sponsor ? String(raw.sponsor).split(/[、,，/]/)[0] : "");
    const sponsorClean = normalizeHkSponsorShort(rawFirstSponsor);
    const sponsorShort2 = sponsorClean
      ? sponsorClean.replace(/(?:公司|证券|国际|香港|集团|亚洲|融资)$/u, "")
      : "";
    const indTag = raw.industry ? String(raw.industry).split(/[\/、·,，]/)[0].trim().slice(0, 6) : "";
    const lotRaw = String(raw.boardLot || raw.boardLotShares || "").replace(/,/g, "").trim();
    const lotTag = /^\d+$/.test(lotRaw) ? `一手${lotRaw}股` : "";
    const stabMgr = String(raw.stabilizingManager || "").trim();
    const hasGreenShoe = Boolean(stabMgr && !/^(无|暂无|不适用|待披露|待核|见历史|—|-)/i.test(stabMgr));
    const tagPills = [indTag, sponsorClean ? `保荐 ${sponsorClean}` : "", hasGreenShoe ? "绿鞋护盘" : "", lotTag].filter(Boolean).slice(0, 4);
    const compactPills = [sponsorShort2 ? `${sponsorShort2}保荐` : "", indTag].filter(Boolean).slice(0, 2);
    const listingOffset = hkDeadlineOffset(raw.listingDate);
    const codeNorm = normHkCode(raw.rawCode || item.code || item.id);
    const settledMatch = codeNorm ? settledByCode.get(codeNorm) : null;
    const isAlreadyListed = Boolean(settledMatch);
    const pendingList = Boolean(!isAlreadyListed && closed && listingOffset != null && listingOffset >= 0);
    const stageStep = item.group === "settled"
      ? 2
      : (pendingList ? (listingOffset === 0 ? 3 : 2) : (closed ? 1 : (deadlineOffset == null ? -1 : 0)));
    const stageSteps = ["招股", "截止", "配发", "上市"].map((label, idx) => ({
      label,
      state: stageStep < 0 ? "todo" : (idx < stageStep ? "done" : (idx === stageStep ? "now" : "todo")),
    }));
    const rawCode = String(item.code || item.id || "").replace(/\.HK$/i, "");
    const freshHk = snapshot.actionsFresh !== false;
    const hkDecision = freshHk ? buildHkDecisionProfile(item, snapshot, { fresh: freshHk }) : null;
    let verdictBadge = "日期待核";
    let verdictTone = "caution";
    if (pendingList) {
      verdictBadge = listingOffset === 0 ? "今日上市" : (listingOffset === 1 ? "明日上市" : "待挂牌上市");
      verdictTone = listingOffset <= 1 ? "worth" : "caution";
    } else if (closed) {
      verdictBadge = "已截止";
      verdictTone = "settled";
    } else if (deadlineOffset == null || raw.dateValidation?.status === "unverified") {
      verdictBadge = "日期待核";
      verdictTone = "caution";
    } else if (!freshHk) {
      verdictBadge = "数据待更新";
      verdictTone = "settled";
    } else if (hkDecision && hkDecision.applyVerdict) {
      verdictBadge = hkDecision.applyVerdict;
      verdictTone = hkDecision.applyTone || "caution";
    } else if (item.group === "worth") {
      verdictBadge = "值得申购";
      verdictTone = "worth";
    } else if (item.group === "caution") {
      verdictBadge = "谨慎参与";
      verdictTone = "caution";
    } else {
      verdictBadge = "不建议申购";
      verdictTone = "avoid";
    }
    const csNames = cleanCornerstoneNames(raw.cornerstoneInvestors);
    const cornerstoneLine = csNames.length
      ? `大机构锁仓：${csNames.slice(0, 2).join("、")}${csNames.length > 2 ? ` 等${csNames.length}家` : ""}`
      : "";
    const scheduleParts = [];
    if (raw.offerStart && deadline && deadlineOffset != null) {
      scheduleParts.push(`招股 ${String(raw.offerStart).slice(5, 10)} 至 ${String(deadline).slice(5, 10)}`);
    }
    if (raw.listingDate && deadlineOffset != null) {
      if (listingOffset != null && listingOffset < 0) {
        scheduleParts.push(`原定上市 ${String(raw.listingDate).slice(5, 10)}（待核结果）`);
      } else {
        scheduleParts.push(`预计上市 ${String(raw.listingDate).slice(5, 10)}`);
      }
    }
    const listDayLabel = raw.listingDate
      ? `${String(raw.listingDate).slice(5, 10).replace(/^0/, "").replace("-", "月").replace(/月0/, "月")}日`
      : "";
    const countdownPill = !closed && deadlineOffset != null
      ? (deadlineOffset === 0 ? "今日截止" : `剩${deadlineOffset}天`)
      : (pendingList && listingOffset > 1 ? listDayLabel : "");
    let countdownClean = "日期待核";
    if (!closed && deadline && deadlineOffset != null) {
      countdownClean = deadlineOffset === 0 ? "今日截止" : `${String(deadline).slice(5, 10)} 截止`;
    } else if (pendingList) {
      countdownClean = listingOffset === 0
        ? "今日上市"
        : (listingOffset === 1 ? "明日上市" : (raw.listingDate ? `${String(raw.listingDate).slice(5, 10)} 上市` : "待挂牌"));
    } else if (closed && deadline) {
      countdownClean = `${String(deadline).slice(5, 10)} 已截止`;
    }
    let applyWindowText = deadlineOffset == null ? "待披露日程" : `${String(deadline).slice(5, 10)}截止`;
    if (raw.offerStart && deadline && deadlineOffset != null) {
      const sMm = String(raw.offerStart).slice(5, 7);
      const sDd = String(Number(String(raw.offerStart).slice(8, 10)));
      const eMm = String(deadline).slice(5, 7);
      const eDd = String(Number(String(deadline).slice(8, 10)));
      applyWindowText = sMm === eMm
        ? `${Number(sMm)}月${sDd}–${eDd}日`
        : `${Number(sMm)}.${sDd}–${Number(eMm)}.${eDd}`;
    }
    const lotFormatted = /^\d+$/.test(lotRaw) ? `${Number(lotRaw).toLocaleString("en-US")} 股` : "待披露";
    const priceRangeMatch = String(raw.offerPrice || "").match(/\d+(?:\.\d+)?(?:\s*-\s*\d+(?:\.\d+)?)?/);
    const offerDisplay = priceRangeMatch
      ? `${priceRangeMatch[0].replace(/\s+/g, "")} 港元`
      : (offer != null ? `${Number.isFinite(Number(offer)) ? Number(offer).toFixed(2) : offer} 港元` : "待披露");
    const offerKpi = priceRangeMatch
      ? `HK$${priceRangeMatch[0].replace(/\s*-\s*/g, "–").replace(/\s+/g, "")}`
      : (offer != null ? `HK$${Number.isFinite(Number(offer)) ? Number(offer).toFixed(2) : offer}` : "待披露");
    const feeDisplay = entryFee != null
      ? `${Number(entryFee).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} 港元`
      : "待披露";
    const feeKpi = entryFee != null
      ? `HK$${Math.round(entryFee).toLocaleString("en-US")}`
      : "待披露";
    const rawDecScore = hkDecision ? (finiteOrNull(hkDecision.score) ?? finiteOrNull(hkDecision.totalScore)) : null;
    const decisionScore = rawDecScore != null
      ? Math.max(12, Math.min(100, Math.round(Number(rawDecScore))))
      : null;
    // 现金申购保本涨幅参考：发行价 × (1 + 1.0085% HKEX认购规费 + 0.15% 卖出摩擦 ≈ 1.0116，即涨约 +1.2% 保本)
    const cashBreakeven = offer != null && offer > 0 ? offer * 1.0116 : null;
    const cashBreakevenVal = cashBreakeven != null
      ? `${cashBreakeven >= 100 ? cashBreakeven.toFixed(1) : cashBreakeven.toFixed(2)}港元`
      : "";
    let thirdKpi = { label: "每手股数", value: lotFormatted, tone: "plain" };
    if (raw.greyMarketDate) {
      thirdKpi = { label: "暗盘日", value: `${String(raw.greyMarketDate).slice(5, 10)}暗盘`, tone: "plain" };
    } else if (pendingList && raw.listingDate) {
      thirdKpi = { label: "预计上市", value: `${String(raw.listingDate).slice(5, 10)}上市`, tone: "plain" };
    } else if (hkDecision && hkDecision.cohortWinPct != null) {
      thirdKpi = {
        label: "同档胜率",
        value: `胜率${hkDecision.cohortWinPct}%`,
        tone: hkDecision.cohortWinPct >= 60 ? "worth" : (hkDecision.cohortWinPct < 45 ? "avoid" : "plain"),
      };
    } else if (raw.listingDate) {
      thirdKpi = { label: "预计上市", value: `${String(raw.listingDate).slice(5, 10)}上市`, tone: "plain" };
    }
    const kpiColumns = [
      { label: "一手本金", value: feeKpi, tone: "plain" },
      { label: "招股价", value: offerKpi, tone: "plain" },
      thirdKpi,
    ];
    let actionLine = "现金1手 · 不上杠杆 · 保本 +1.2%";
    if (pendingList) {
      actionLine = listingOffset === 0
        ? "今日挂牌上市 · 关注首日分批纪律"
        : "已截止申购 · 盯上市前夜暗盘 · 保本 +1.2%";
    } else if (closed) {
      actionLine = "申购已截止 · 查看招股与历史对照";
    } else if (deadlineOffset == null || raw.dateValidation?.status === "unverified") {
      actionLine = "日期待核 · 以港交所最新公告为准";
    } else if (!freshHk) {
      actionLine = "数据待更新 · 申购前请核对公告";
    } else if (hkDecision) {
      if (hkDecision.applyTone === "avoid") {
        actionLine = "不建议申购 · 严禁杠杆 · 谨防破发";
      } else if (hkDecision.leverageTone === "worth") {
        actionLine = /可10倍融资/.test(String(hkDecision.leverageShort || ""))
          ? "可10倍融资 · 多户现金1手 · 保本 +1.2%"
          : "多户现金1手 · 超500倍可融资 · 保本 +1.2%";
      } else {
        actionLine = "现金1手 · 不上杠杆 · 保本 +1.2%";
      }
    }
    const shortChips = hkDecision && Array.isArray(hkDecision.cardDecisionRows)
      ? hkDecision.cardDecisionRows.map((dr) => {
          if (pendingList && dr.key === "apply") {
            return {
              key: "stage",
              label: "当前阶段",
              value: listingOffset === 0 ? "今日挂牌盯首日" : "已截止·盯前夜暗盘",
              tone: verdictTone || "caution",
            };
          }
          const rawLbl = String(dr.label || "");
          if (dr.key === "exit" || /中签.*价/.test(rawLbl)) {
            return {
              key: dr.key,
              label: "保本涨幅",
              value: cashBreakevenVal ? `+1.2% (${cashBreakevenVal})` : "约+1.2%",
              tone: "plain",
            };
          }
          const cleanLbl = rawLbl.replace(/建议|参考/g, "");
          return {
            key: dr.key,
            label: cleanLbl,
            value: String(dr.value || "").split(/[（(·，,]/)[0].trim().replace(/HK\$\s*([\d.]+)/i, "$1港元").slice(0, 11),
            tone: dr.tone || "flat",
          };
        })
      : [];
    const breakevenVal = cashBreakevenVal;
    const compactStats = [
      { label: "发行价", value: offerDisplay.replace(/\s+/g, "") },
      { label: "一手本金", value: entryFee != null ? `${Math.round(entryFee).toLocaleString("en-US")}港元` : "待披露" },
      { label: "保荐人", value: sponsorShort2 || "待披露" },
      hkCornerstoneStat(raw),
    ];
    return {
      id: item.id,
      name: shortCompanyName(item.name, item.code || "新股", 10),
      code: rawCode ? `${rawCode}.HK` : "",
      tagPills,
      compactPills,
      stageSteps,
      badgeText: verdictBadge,
      statusLabel: verdictBadge,
      tone: verdictTone,
      reason: item.one || "招股资料仅供参考，请核对最新公告",
      deadlineLabel: deadlineOffset == null ? "截止日期待核" : `截止 ${String(deadline).slice(0, 10)}`,
      countdownClean,
      kpiColumns,
      actionLine,
      applyWindowText,
      scheduleLine: scheduleParts.join(" · "),
      countdownPill,
      cornerstoneLine,
      deadlineOffset,
      listingOffset,
      pendingList,
      isAlreadyListed,
      closed,
      isStaleClosed: Boolean(closed && !pendingList && !isAlreadyListed && deadlineOffset != null && deadlineOffset < -14),
      decisionScore,
      decisionRows: hkDecision ? hkDecision.cardDecisionRows : [],
      shortChips,
      breakevenText: breakevenVal ? `保本涨幅 +1.2% · ${breakevenVal}` : "",
      compactStats,
      stats: [
        { label: "发行价", value: offerDisplay },
        { label: "每手股数", value: lotFormatted },
        { label: "一手本金", value: feeDisplay },
        hkCornerstoneStat(raw),
      ],
    };
  });
  // 招股中排最前，待挂牌上市按最近上市日紧随其后，日期待核次之，往期已截止排最后。
  const applyOrder = (row) => {
    if (!row.closed && row.deadlineOffset != null && !row.isAlreadyListed) return 0;
    if (row.pendingList) return 1;
    if (row.deadlineOffset == null) return 2;
    return 3;
  };
  applyList.sort((left, right) => {
    const diff = applyOrder(left) - applyOrder(right);
    if (diff !== 0) return diff;
    if (left.pendingList && right.pendingList) {
      return (left.listingOffset ?? 99) - (right.listingOffset ?? 99);
    }
    return 0;
  });
  // 首张及值得申购/即将挂牌新股突出展示四步进度与深海蓝主行动栏，形成清晰单焦点主次秩序。
  applyList.forEach((row, rowIndex) => {
    row.showStageTrack = (!row.closed && (row.tone === "worth" || rowIndex === 0)) || (row.pendingList && rowIndex < 2);
    row.isPrimaryCta = row.tone === "worth" || rowIndex === 0;
  });
  const nonListedApply = applyList.filter((r) => !r.isAlreadyListed);
  const hasScheduledFresh = nonListedApply.some((r) => !r.isStaleClosed && r.deadlineOffset != null);
  const freshApplyList = hasScheduledFresh
    ? nonListedApply.filter((r) => !r.isStaleClosed && r.deadlineOffset != null)
    : nonListedApply.filter((r) => !r.isStaleClosed);
  const staleApplyCount = Math.max(0, nonListedApply.length - freshApplyList.length);

  const computeExitList = () => exitItems.map((item) => {
    const plan = buildHkExitPlan(item, { evidence: strategyEvidence, snapshot });
    const offerNum = parseOfferPrice(item.raw && item.raw.offerPrice);
    const offerLabel = offerNum != null ? `发行价 HK$ ${offerNum}` : "发行价待更新";
    const name = shortCompanyName(item.name, item.code || "新股", 10);
    const oversub = finiteOrNull(item.raw && item.raw.publicOversubscription);
    return {
      id: item.id,
      name,
      badgeText: item.badge || "待定",
      tone: hkTone(item.group),
      offerLabel,
      text: `${name} · ${offerLabel}`,
      tier: oversub == null ? "" : (oversub >= HK_HOT_OVERSUBSCRIPTION ? "hot" : "cool"),
      oversubText: oversub != null ? `抢购 ${Math.round(oversub).toLocaleString("en-US")} 倍` : "",
      plan,
    };
  });

  const oneLotValues = [];
  const sponsorAgg = new Map();
  const industryAgg = new Map();
  const bucketDefs = [
    { key: "cool", label: "冷门 (<15倍)", min: 0, max: 15, items: [] },
    { key: "warm", label: "温和 (15–100倍)", min: 15, max: 100, items: [] },
    { key: "hot", label: "火热 (≥100倍)", min: 100, max: Infinity, items: [] },
  ];

  const historyRowsAll = endedItems.map((item) => {
    const raw = item.raw || {};
    const rev = raw.historicalReview || {};
    const grey = finiteOrNull(rev.greyMarketChange);
    const firstDay = finiteOrNull(rev.firstDayChange);
    const fee = finiteOrNull(raw.entryFee);
    const oversub = finiteOrNull(raw.publicOversubscription);
    const oneLot = finiteOrNull(raw.oneLotRate);
    if (oneLot != null && oneLot > 0) oneLotValues.push(oneLot);
    const pnl = finiteOrNull(raw.oneLotPnl) != null
      ? Math.round(Number(raw.oneLotPnl))
      : ((fee != null && fee > 0 && firstDay != null) ? Math.round((fee * firstDay) / 100) : null);
    if (oversub != null && firstDay != null) {
      const targetBucket = bucketDefs.find((b) => oversub >= b.min && oversub < b.max);
      if (targetBucket) targetBucket.items.push({ firstDay, oneLot, pnl });
    }
    const indName = String(raw.industry || "").split(/[\/、·,，]/)[0].trim();
    if (indName && indName !== "待整理" && firstDay != null) {
      const indCur = industryAgg.get(indName) || { name: indName, count: 0, up: 0, sumFd: 0, sumPnl: 0, pnlCount: 0 };
      indCur.count += 1;
      if (firstDay > 0) indCur.up += 1;
      indCur.sumFd += firstDay;
      if (pnl != null) {
        indCur.sumPnl += pnl;
        indCur.pnlCount += 1;
      }
      industryAgg.set(indName, indCur);
    }
    const rawSponsors = (Array.isArray(raw.sponsorNames) && raw.sponsorNames.length)
      ? raw.sponsorNames
      : (raw.sponsor ? String(raw.sponsor).split(/[、,，/]/) : []);
    const seenSp = new Set();
    for (const spRaw of rawSponsors) {
      const spName = normalizeHkSponsorShort(spRaw);
      if (!spName || seenSp.has(spName) || firstDay == null) continue;
      seenSp.add(spName);
      const cur = sponsorAgg.get(spName) || { name: spName, count: 0, up: 0, sumFd: 0, bestName: "", bestFd: -1e9 };
      cur.count += 1;
      if (firstDay > 0) cur.up += 1;
      cur.sumFd += firstDay;
      if (firstDay > cur.bestFd) {
        cur.bestFd = firstDay;
        cur.bestName = shortCompanyName(item.name, item.code || "新股", 5);
      }
      sponsorAgg.set(spName, cur);
    }

    const rawCode = String(item.code || raw.stockCode || "").replace(/\.HK$/i, "");
    const crowdBits = [];
    if (oversub != null) {
      crowdBits.push(`${oversub >= 100 ? Math.round(oversub).toLocaleString("en-US") : oversub.toFixed(1)}x`);
    }
    if (oneLot != null) {
      crowdBits.push(`签${oneLot >= 10 ? oneLot.toFixed(0) : oneLot.toFixed(1)}%`);
    }
    const hkCloses = Array.isArray(raw.klines) && raw.klines.length >= 3
      ? raw.klines.map((b) => Number(b && b[3])).filter((v) => Number.isFinite(v) && v > 0).slice(-40)
      : [];
    const rowObj = {
      id: item.id,
      name: shortCompanyName(item.name, item.code || "新股", 7),
      code: rawCode || "",
      listingDateIso: raw.listingDate ? String(raw.listingDate).slice(0, 10) : "",
      date: raw.listingDate ? String(raw.listingDate).slice(5) : "",
      crowdText: crowdBits.join(" · "),
      oversubNum: oversub,
      greyNum: grey,
      firstDayNum: firstDay,
      pnlNum: pnl,
      sparkSrc: "",
      greyText: grey != null ? signedPct(grey, 1) : "—",
      greyTone: grey == null ? "flat" : (grey > 0 ? "up" : (grey < 0 ? "down" : "flat")),
      firstDayText: firstDay != null ? signedPct(firstDay, 1) : "—",
      firstDayTone: firstDay == null ? "flat" : (firstDay > 0 ? "up" : (firstDay < 0 ? "down" : "flat")),
      pnlText: pnl != null ? `${pnl >= 0 ? "+" : "-"}HK$${Math.abs(pnl).toLocaleString("en-US")}` : "—",
      pnlTone: pnl == null ? "flat" : (pnl > 0 ? "up" : (pnl < 0 ? "down" : "flat")),
    };
    if (hkCloses.length >= 3) {
      Object.defineProperty(rowObj, "_sparkCloses", { value: hkCloses, enumerable: false });
    }
    return rowObj;
  }).sort((a, b) => String(b.listingDateIso || "").localeCompare(String(a.listingDateIso || "")));
  hydrateHkHistorySparks(historyRowsAll.slice(0, 6));
  // 超购热度条用对数刻度（10000 倍满格），一手盈亏条按样本里最大盈亏归一。
  const refAbsPnl = 3000;
  historyRowsAll.forEach((row) => {
    row.heatPct = row.oversubNum != null && row.oversubNum > 0
      ? Math.min(100, Math.max(6, Math.round((Math.log10(row.oversubNum + 1) / 4) * 100)))
      : 0;
    row.pnlPct = row.pnlNum != null && row.pnlNum !== 0
      ? Math.min(100, Math.max(8, Math.round((Math.abs(row.pnlNum) / refAbsPnl) * 100)))
      : 0;
  });
  const computeReturnDist = () => {
    const fdSamples = historyRowsAll.map((r) => r.firstDayNum).filter((v) => v != null);
    if (fdSamples.length < 6) return null;
    const bigUp = fdSamples.filter((v) => v >= 20).length;
    const mildUp = fdSamples.filter((v) => v > 0 && v < 20).length;
    const flatN = fdSamples.filter((v) => v === 0).length;
    const dropN = fdSamples.filter((v) => v < 0).length;
    const tot = fdSamples.length;
    const distItems = [
      { key: "big", label: "大涨", count: bigUp, color: "#D9483B" },
      { key: "mild", label: "微涨", count: mildUp, color: "#C89B5E" },
      ...(flatN > 0 ? [{ key: "flat", label: "持平", count: flatN, color: "#94A3B8" }] : []),
      { key: "drop", label: "破发", count: dropN, color: "#198F5E" },
    ].filter((d) => d.count > 0).map((d) => ({
      ...d,
      countText: `${d.count}只`,
      widthPct: Math.max(6, Math.round((d.count / tot) * 100)),
    }));
    return { total: tot, segments: distItems };
  };
  const historyRows = historyRowsAll.slice(0, 6);
  const statsSummary = buildHkHistoryStats(snapshot);
  const computeHistorySummary = () => {
    const avgOneLot = oneLotValues.length
      ? `${(oneLotValues.reduce((s, v) => s + v, 0) / oneLotValues.length).toFixed(1)}%`
      : "—";
    return statsSummary.sampleCount > 0 ? [
      { label: "首日上涨率", value: statsSummary.firstDayWinRate || "—" },
      { label: "1手中签率", value: avgOneLot },
      { label: "暗盘首日同向", value: statsSummary.greyToFirstDirection || "—" },
      { label: "最高首日涨", value: statsSummary.maxFirstDay ? statsSummary.maxFirstDay.label : `${statsSummary.sampleCount}只` },
    ] : [];
  };

  const computeSponsorRows = () => [...sponsorAgg.values()]
    .filter((entry) => entry.count >= 2)
    .sort((a, b) => (b.count - a.count) || ((b.up / b.count) - (a.up / a.count)))
    .slice(0, 6)
    .map((entry) => {
      const winPct = Math.round((entry.up / entry.count) * 100);
      const avgFd = entry.sumFd / entry.count;
      return {
        name: entry.name,
        countText: `保荐 ${entry.count} 只`,
        recordText: `${entry.up}涨 ${entry.count - entry.up}不涨`,
        winPct,
        winText: `${winPct}%`,
        winTone: winPct >= 60 ? "up" : (winPct <= 35 ? "down" : "flat"),
        avgFdText: signedPct(avgFd, 1),
        avgTone: avgFd > 0 ? "up" : (avgFd < 0 ? "down" : "flat"),
        bestNote: entry.bestName ? `代表：${entry.bestName} (${signedPct(entry.bestFd, 1)})` : "",
      };
    });

  const computeCrowdBuckets = () => bucketDefs
    .filter((b) => b.items.length > 0)
    .map((b) => {
      const up = b.items.filter((x) => x.firstDay > 0).length;
      const winPct = Math.round((up / b.items.length) * 100);
      const avgFd = b.items.reduce((s, x) => s + x.firstDay, 0) / b.items.length;
      const lots = b.items.map((x) => x.oneLot).filter((v) => v != null);
      const avgLot = lots.length ? `${(lots.reduce((s, v) => s + v, 0) / lots.length).toFixed(1)}%` : "—";
      return {
        key: b.key,
        label: b.label,
        countText: `${b.items.length}只`,
        winPct,
        winText: `${winPct}%`,
        winTone: winPct >= 60 ? "up" : (winPct <= 35 ? "down" : "flat"),
        avgLotText: avgLot,
        avgFdText: signedPct(avgFd, 1),
        fdTone: avgFd > 0 ? "up" : (avgFd < 0 ? "down" : "flat"),
      };
    });

  const computeIndustryRows = () => [...industryAgg.values()]
    .filter((entry) => entry.count >= 2)
    .sort((a, b) => (b.count - a.count) || ((b.up / b.count) - (a.up / a.count)))
    .slice(0, 5)
    .map((entry) => {
      const winPct = Math.round((entry.up / entry.count) * 100);
      const avgFd = entry.sumFd / entry.count;
      const avgPnl = entry.pnlCount > 0 ? Math.round(entry.sumPnl / entry.pnlCount) : null;
      return {
        name: entry.name.length > 6 ? entry.name.slice(0, 6) : entry.name,
        countText: `${entry.count}只`,
        winPct,
        winText: `${winPct}%`,
        winTone: winPct >= 60 ? "up" : (winPct <= 35 ? "down" : "flat"),
        avgFdText: signedPct(avgFd, 1),
        fdTone: avgFd > 0 ? "up" : (avgFd < 0 ? "down" : "flat"),
        avgPnlText: avgPnl != null ? `${avgPnl >= 0 ? "+" : "-"}HK$${Math.abs(avgPnl).toLocaleString("en-US")}` : "—",
        pnlTone: avgPnl == null ? "flat" : (avgPnl > 0 ? "up" : (avgPnl < 0 ? "down" : "flat")),
      };
    });

  const stageDefs = [
    { key: "greyMarketChange", label: "前夜暗盘" },
    { key: "firstDayChange", label: "上市首日" },
    { key: "fiveDayChange", label: "首周五日" },
    { key: "fiveDayHighChange", label: "首周冲高" },
  ];
  const computeStageCompare = () => stageDefs.map((st) => {
    const vals = endedItems
      .map((it) => finiteOrNull(it.raw?.historicalReview?.[st.key]))
      .filter((v) => v != null);
    if (!vals.length) return null;
    const up = vals.filter((v) => v > 0).length;
    const winPct = Math.round((up / vals.length) * 100);
    const avg = vals.reduce((s, v) => s + v, 0) / vals.length;
    return {
      key: st.key,
      label: st.label,
      sampleText: `${vals.length}只`,
      winPct,
      winText: `${winPct}%`,
      winTone: winPct >= 55 ? "up" : (winPct <= 40 ? "down" : "flat"),
      avgNum: avg,
      avgText: signedPct(avg, 1),
      avgTone: avg > 0 ? "up" : (avg < 0 ? "down" : "flat"),
    };
  }).filter(Boolean);

  const openApply = applyList.filter((r) => !r.closed && r.deadlineOffset != null && r.deadlineOffset >= 0);
  const pendingListApply = applyList.filter((r) => r.pendingList);
  const worthApply = openApply.filter((r) => r.tone === "worth");
  const answerBar = snapshot.actionsFresh === false
    ? "数据待更新 · 招股状态请核对港交所公告"
    : (openApply.length
      ? (worthApply.length
        ? `招股中 ${openApply.length} 只 · 样本靠前：${worthApply.slice(0, 3).map((r) => r.name).join("、")}`
        : `招股中 ${openApply.length} 只 · 暂无高分样本`)
      : (pendingListApply.length
        ? `待上市 ${pendingListApply.length} 只（${pendingListApply[0].name} ${pendingListApply[0].countdownPill}）· 近 ${statsSummary.sampleCount || historyRowsAll.length} 只胜率 ${statsSummary.firstDayWinRate || "—"}`
        : `暂无在招新股 · 近 ${statsSummary.sampleCount || historyRowsAll.length} 只首日胜率 ${statsSummary.firstDayWinRate || "—"}`));

  const gmHk = (snapshot && snapshot.globalMarkets) || getBundledGlobalMarkets() || {};
  const gmHkIdx = gmHk.indices || {};
  const hsiObj = gmHkIdx.hsi;
  const hstechObj = gmHkIdx.hstech;
  const hkdcnyObj = gmHkIdx.hkdcny;
  const hkMarketStrip = [];
  if (hsiObj && finiteOrNull(hsiObj.price) > 0) {
    const pct = finiteOrNull(hsiObj.changePercent) || 0;
    hkMarketStrip.push({
      key: "hsi",
      label: "恒生指数",
      priceText: Number(hsiObj.price).toLocaleString("en-US", { maximumFractionDigits: 0 }),
      deltaText: signedPct(pct, 2),
      tone: pct > 0 ? "up" : (pct < 0 ? "down" : "flat"),
    });
  }
  if (hstechObj && finiteOrNull(hstechObj.price) > 0) {
    const pct = finiteOrNull(hstechObj.changePercent) || 0;
    hkMarketStrip.push({
      key: "hstech",
      label: "恒生科技",
      priceText: Number(hstechObj.price).toLocaleString("en-US", { maximumFractionDigits: 0 }),
      deltaText: signedPct(pct, 2),
      tone: pct > 0 ? "up" : (pct < 0 ? "down" : "flat"),
    });
  }
  if (hkdcnyObj && finiteOrNull(hkdcnyObj.price) > 0) {
    hkMarketStrip.push({
      key: "fx",
      label: "港币汇率",
      priceText: `¥${Number(hkdcnyObj.price).toFixed(3)}`,
      deltaText: "1港元折人民币",
      tone: "flat",
    });
  }

  const bHkSnap = getBundled();
  const rawPipeline = (snapshot && snapshot.hk && snapshot.hk.pipeline) || (bHkSnap && bHkSnap.hk && bHkSnap.hk.pipeline) || null;
  let pipeline = null;
  if (rawPipeline && Array.isArray(rawPipeline.items) && rawPipeline.items.length) {
    const pItems = rawPipeline.items
      .filter((it) => it && it.name && it.phipDate)
      .map((it, idx) => ({
        id: String(it.id || `phip-${idx}`),
        name: String(it.name),
        fullName: String(it.fullName || it.name),
        industry: String(it.industry || "综合企业"),
        sponsor: String(it.sponsor || it.leadSponsor || (Array.isArray(it.sponsors) ? it.sponsors.join("、") : "") || ""),
        applyDate: String(it.applyDate || ""),
        phipDate: String(it.phipDate),
        phipShort: `${String(it.phipDate).slice(5)}过聆讯`,
        statusPill: it.hasOc ? "已委任协调人" : "已过聆讯",
        phipPdfUrl: String(it.phipPdfUrl || ""),
      }));
    if (pItems.length) {
      const activeTotal = finiteOrNull(rawPipeline.totalActiveApplicants) || pItems.length;
      pipeline = {
        updatedAt: String(rawPipeline.updatedAt || ""),
        totalActiveApplicants: activeTotal,
        hearingPassedCount: pItems.length,
        summaryBadge: `主板排队 ${activeTotal} 家 · 待招 ${pItems.length} 家`,
        items: pItems,
      };
    }
  }

  const alreadyListedCodes = new Set(applyList.filter((r) => r.isAlreadyListed).map((r) => normHkCode(r.code || r.id)));
  const todayListed = historyRowsAll
    .filter((r) => r.firstDayNum != null && (alreadyListedCodes.has(normHkCode(r.code || r.id)) || r.listingDateIso === todayCn))
    .slice(0, 4)
    .map((r) => ({
      id: r.id,
      name: r.name,
      code: r.code ? `${r.code}.HK` : "",
      dateTag: r.listingDateIso === todayCn ? "今日上市" : `${r.date}上市`,
      firstDayText: r.firstDayText,
      firstDayTone: r.firstDayTone,
      pnlText: r.pnlText !== "—" ? `一手 ${r.pnlText}` : "",
      pnlTone: r.pnlTone,
    }));

  return defineLazyGetters({
    answerBar,
    hkMarketStrip,
    pipeline,
    todayListed,
    applyList,
    freshApplyList,
    staleApplyCount,
    applyTiles: [],
    firstDayChart: hkFirstDayChart(snapshot),
    historyRows,
    historyRowsAll,
    historyTotal: historyRowsAll.length,
  }, {
    exitList: computeExitList,
    exitChart: () => hkExitTierChart(buildHkExitBands(snapshot)),
    stageCompare: computeStageCompare,
    returnDist: computeReturnDist,
    historySummary: computeHistorySummary,
    sponsorRows: computeSponsorRows,
    crowdBuckets: computeCrowdBuckets,
    industryRows: computeIndustryRows,
    playbook: () => formatHkPlaybookForSection(buildHkBacktestPlaybook(snapshot)),
  });
}

function buildSectionPlainGuide(market) {
  if (market === "hk") {
    return {
      tag: "看图说明",
      shortHint: "申购结论 · 0息1手 · 首日分位",
      whatText: "看什么：申购港股新股（未中签全额退本金），博取上市前夜暗盘或首日差价。",
      howText: "怎么用：①看「申购结论」定打不打 → ②优先多户现金1手(0息) → ③中签对照参考位分批止盈。",
    };
  }
  if (market === "us") {
    return {
      tag: "看图说明",
      shortHint: "宽基ETF定投 · 30只龙头高低位置",
      whatText: "看什么：上方为美股三大指数与低费率宽基ETF；下方为30只核心美股高低位置。",
      howText: "怎么用：求稳优先定投 VOO/QQQ/SCHD；单只个股标「偏便宜」分批看，标「短期偏高」不追。",
    };
  }
  if (market === "a") {
    return {
      tag: "看图说明",
      shortHint: "本金年领试算 · 红利ETF与20只收息股",
      whatText: "看什么：精选3只红利ETF与20只高现金分红龙头，点 1万–100万 实时换算预计年领股息。",
      howText: "怎么用：挑「高性价比」里标的或买一篮子红利ETF分批攒；除息日前买入享当期分红，满1年免红利税。",
    };
  }
  if (market === "gold") {
    return {
      tag: "看图说明",
      shortHint: "沪金/国际金同屏折算 · 三段位置标尺",
      whatText: "看什么：对照上海金（元/克）与国际金（美元/盎司），负溢价代表国内金价无虚高。",
      howText: "怎么用：优先选银行积存金或黄金ETF（避开高工费首饰金）；标尺圆点靠左低位区分批关注。",
    };
  }
  if (market === "guru") {
    return {
      tag: "看图说明",
      shortHint: "15家大佬重仓 · 共同加减方向",
      whatText: "看什么：巴菲特、李录等15家机构法定披露重仓（按规滞后最多45天，非实时买卖单）。",
      howText: "怎么用：先看「共同加减」与2家以上撞车重仓股，再回美股/A股页等低位分批布局。",
    };
  }
  return null;
}

// 「近期申购」顶上一张零轴柱：最近上市的新股首日涨跌，从早到晚一根一根排，
// 看打新行情冷热。和首页「港股首日」卡同一份 hkFirstDaySeries。
function hkFirstDayChart(snapshot) {
  const series = hkFirstDaySeries(snapshot);
  const changes = series.map((item) => item.change);
  if (changes.length < 3) return null;
  const up = changes.filter((value) => value > 0).length;
  const flat = changes.filter((value) => value === 0).length;
  const down = changes.filter((value) => value < 0).length;
  const winPct = Math.round((up / changes.length) * 100);
  const maxVal = Math.max(...changes);
  const minVal = Math.min(...changes);
  const donutSrc = donutSvg([
    { value: up, color: "#EB6353" },
    ...(flat > 0 ? [{ value: flat, color: "#93B0CD" }] : []),
    { value: down, color: "#3FB984" },
  ], { size: 112, strokeWidth: 13, trackColor: "#244D78", innerFill: "none" });
  return {
    count: changes.length,
    lastDate: series[series.length - 1].date,
    winPctText: `${winPct}%`,
    donutSrc,
    skylineSrc: hkHeroSkylineSvg(),
    upText: `${up}只涨`,
    flatDownText: `${changes.length - up}只平/跌`,
    rangeText: `最高 ${signedPct(maxVal, 1)} · 最低 ${signedPct(minVal, 1)}`,
    ...zeroAxisBars(changes.slice(-36)),
  };
}

// 「申购结束」视图的同类新股涨跌中位数，按超购热度分两批画横条，零轴居中。
// 数字和详情页 hkExitTierBarsVisual() 同一份 buildHkExitBands 统计。
function hkExitTierChart(bands) {
  if (!bands || !bands.sampleCount) return null;
  const stages = [
    { key: "grey", label: "前夜" },
    { key: "firstDay", label: "首日" },
    { key: "fiveDay", label: "首周" },
  ];
  const tiers = [
    { key: "hot", label: `抢购≥${HK_HOT_OVERSUBSCRIPTION}倍` },
    { key: "cool", label: "一般" },
  ];
  const groups = stages.map((stage) => ({
    label: stage.label,
    bars: tiers
      .map((tier) => {
        const band = bands[tier.key] && bands[tier.key][stage.key];
        if (!band || !band.n || band.p50 == null) return null;
        return { tier: tier.key, label: tier.label, value: band.p50, ratioText: `${band.positive}/${band.n}` };
      })
      .filter(Boolean),
  })).filter((group) => group.bars.length);
  if (!groups.length) return null;
  const values = groups.flatMap((group) => group.bars.map((bar) => bar.value));
  const maxPos = Math.max(0, ...values);
  const maxNeg = Math.max(0, ...values.map((value) => -value));
  const span = Math.max(maxPos + maxNeg, 1e-6);
  const zero = (maxNeg / span) * 100;
  groups.forEach((group) => {
    group.bars.forEach((bar) => {
      const width = Math.max(1.5, (Math.abs(bar.value) / span) * 100);
      bar.left = bar.value >= 0 ? zero : Math.max(0, zero - width);
      bar.width = width;
      bar.dir = bar.value >= 0 ? "up" : "down";
      bar.valueText = signedPct(bar.value);
    });
  });
  return {
    zero,
    groups,
    legend: tiers,
    sampleText: `${bands.sampleCount} 只历史样本 · 平均涨跌 · 上涨/总数`,
  };
}

// 保留用户已经选中的中签新股；它不再存在（比如刷新后下架了）就退回第一只。
function resolveHkExitSelection(exitList, preferredId) {
  if (!exitList.length) return { index: 0, id: "", view: null };
  const idx = exitList.findIndex((item) => item.id === preferredId);
  const index = idx >= 0 ? idx : 0;
  const picked = exitList[index];
  return {
    index,
    id: picked.id,
    view: {
      id: picked.id,
      name: picked.name,
      text: picked.text,
      badgeText: picked.badgeText,
      tone: picked.tone,
      tier: picked.tier,
      oversubText: picked.oversubText,
      showTierChart: !picked.plan.ended,
      plan: picked.plan,
    },
  };
}

function usTone(signalTone) {
  if (signalTone === "good") return "worth";
  if (signalTone === "bad") return "avoid";
  return "caution";
}

function finiteOrNull(value) {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function signedPct(value, digits = 1) {
  if (value == null) return "—";
  const rounded = Number(value.toFixed(digits));
  if (rounded === 0) return digits > 0 ? `0.${"0".repeat(digits)}%` : "0%";
  return `${rounded > 0 ? "+" : ""}${value.toFixed(digits)}%`;
}

// 一条收盘走势（美股每行 60 日、红利 ETF 90 日），出成 SVG 图片；首尾涨跌写成旁边的数字。
// history 两种形状都认：纯数字数组，或 {date, close}。size 要和 WXML 里图片的 CSS 宽高同比例。
const US_SPARK_SIZE = { width: 260, height: 64 };
const A_FUND_SPARK_SIZE = { width: 640, height: 120 };

function historySpark(item, size) {
  const closes = ((item.raw && item.raw.history) || [])
    .map((entry) => finiteOrNull(entry && entry.close != null ? entry.close : entry))
    .filter((value) => value != null);
  if (closes.length < 10) return { hasSpark: false, sparkSrc: "", sparkTone: "flat", sparkDays: 0, sparkChangeText: "" };
  const first = closes[0];
  const last = closes[closes.length - 1];
  return {
    hasSpark: true,
    sparkSrc: sparklineSvg(sampleSeries(closes), { ...size, color: "slate" }),
    sparkTone: toneOf(last - first),
    sparkDays: closes.length,
    sparkChangeText: first ? signedPct(((last - first) / first) * 100) : "",
  };
}

// 七姐妹每行右侧只留现价和今日涨跌；PE、营收、60 日位置交给走势图和详情页。
function usMetrics(item) {
  const raw = item.raw || {};
  const price = finiteOrNull(raw.price);
  const change = finiteOrNull(raw.changePercent);
  return {
    priceText: price != null ? `$${price.toFixed(2)}` : "—",
    changeText: signedPct(change, 2),
    changeTone: change == null ? "flat" : (change >= 0 ? "up" : "down"),
  };
}

// 美股页按原型忠实复刻：只有「七姐妹」「热门三只」两个视图。原型 demo 数据
// 给每只股票编了一句「event」叙事（比如「云业务增长改善」），快照里没有
// 新闻源、没有公告字段，编事件就是凭空造。换成 usSignal 已经用 PE、质量门、
// 60日价格位置算出的结论句——详情页在用同一份判断，不是另起一套话术。
// 每行下面那条参考价：跟详情页「下单参考」卡同一个价、同一个「风险升高就暂不买」。
function usOrderFields(item, signal) {
  const raw = (item && item.raw) || {};
  const isInsufficient = Boolean(signal && signal.label === "资料不足");
  const noBuy = Boolean(signal && (signal.label === "风险升高" || isInsufficient));
  const order = usOrderState(raw, noBuy);
  if (!order) {
    const stale = signal && signal.label === "数据待更新";
    return {
      order: null,
      hasOrder: false,
      orderTone: "",
      orderLabel: "",
      orderValue: "",
      orderNote: "",
      verdictBadge: stale ? "数据待更新" : plainLabel((signal && signal.label) || "观察中"),
      verdictTone: stale ? "settled" : usTone(signal && signal.tone),
      refRangeText: "",
    };
  }
  const line = usOrderLine(order);
  let verdictBadge = "价格适中 · 等低位";
  let verdictTone = "caution";
  if (isInsufficient) {
    verdictBadge = "财务待核 · 暂不设低接";
    verdictTone = "caution";
  } else if (order.state === "buy") {
    verdictBadge = "偏便宜 · 可关注";
    verdictTone = "worth";
  } else if (order.state === "stop") {
    verdictBadge = "跌破警戒 · 先观望";
    verdictTone = "avoid";
  } else if (order.state === "sell") {
    verdictBadge = "短期偏高 · 分批止盈区";
    verdictTone = "caution";
  } else if (order.noBuy || (signal && signal.tone === "bad")) {
    verdictBadge = "风险偏高 · 暂不追";
    verdictTone = "avoid";
  } else if (signal && signal.tone === "good") {
    verdictBadge = "偏便宜 · 可分批看";
    verdictTone = "worth";
  }
  const refRangeText = order.noBuy
    ? `暂不设低接位 · 警戒位 $${order.stop.toFixed(1)}`
    : `参考区间 $${order.buy.toFixed(1)}–$${order.sell.toFixed(1)}${order.state === "buy" ? " · 已在低位" : (order.buyGapPct > 0 ? ` · 距低${Math.round(order.buyGapPct)}%` : "")}`;
  return {
    order,
    hasOrder: true,
    orderTone: line ? line.tone : "",
    orderLabel: line ? line.label : "",
    orderValue: line ? line.value : "",
    orderNote: line ? line.note : "",
    verdictBadge,
    verdictTone,
    refRangeText,
  };
}

function usFactChips(item, spark) {
  const fund = (item.raw && item.raw.fund) || {};
  const chips = [];
  const pe = finiteOrNull(fund.pe);
  const revG = finiteOrNull(fund.revenueGrowth);
  if (pe != null && pe > 0) chips.push({ label: `市盈率 ${pe.toFixed(0)}倍`, tone: "plain" });
  if (revG != null) chips.push({ label: `营收 ${signedPct(revG, 1)}`, tone: revG >= 0 ? "up" : "down" });
  if (spark && spark.hasSpark && spark.sparkChangeText) {
    chips.push({ label: `${spark.sparkDays}日 ${spark.sparkChangeText}`, tone: spark.sparkTone || "plain" });
  }
  return chips;
}

function heatTileTone(delta, strongThreshold = 3) {
  if (delta == null || !Number.isFinite(delta)) return "flat";
  if (delta >= strongThreshold) return "up-strong";
  if (delta > 0.05) return "up-soft";
  if (delta <= -strongThreshold) return "down-strong";
  if (delta < -0.05) return "down-soft";
  return "flat";
}

function yieldTileTone(yieldPct) {
  if (yieldPct == null || !Number.isFinite(yieldPct)) return "flat";
  if (yieldPct >= 5) return "yield-high";
  if (yieldPct >= 3.5) return "yield-mid";
  return "yield-low";
}

function buildUsHeatmap(allList, mode = "day") {
  const list = (Array.isArray(allList) ? allList : []).map((row) => {
    const rawDelta = mode === "perf60" ? row.sortPerf60 : parseFloat(String(row.changeText || "").replace("%", ""));
    const val = Number.isFinite(rawDelta) ? rawDelta : null;
    const threshold = mode === "perf60" ? 12 : 2.5;
    return {
      id: row.id,
      shortName: String(row.name || "").slice(0, 5),
      code: row.code,
      val,
      valText: val != null ? signedPct(val, 1) : "—",
      subText: row.priceText || "",
      tileTone: heatTileTone(val, threshold),
    };
  });
  return list.sort((a, b) => (b.val ?? -1e9) - (a.val ?? -1e9));
}

function buildAHeatmap(allList, mode = "yield") {
  const list = Array.isArray(allList) ? allList : [];
  if (mode === "change") {
    return list
      .map((row) => {
        const val = row.sortChange;
        return {
          id: row.id,
          shortName: String(row.name || "").slice(0, 5),
          code: String(row.code || "").replace(/\.(SH|SZ)$/i, ""),
          val,
          valText: val != null ? signedPct(val, 2) : "—",
          subText: row.priceText || "",
          tileTone: heatTileTone(val, 2),
        };
      })
      .sort((a, b) => (b.val ?? -1e9) - (a.val ?? -1e9));
  }
  return list
    .map((row) => {
      const y = row.sortYield;
      return {
        id: row.id,
        shortName: String(row.name || "").slice(0, 5),
        code: String(row.code || "").replace(/\.(SH|SZ)$/i, ""),
        y,
        valText: y != null ? `${y.toFixed(2)}%` : "暂缺",
        subText: row.sortStability > 0 ? `稳${row.sortStability}分` : row.priceText,
        tileTone: yieldTileTone(y),
      };
    })
    .sort((a, b) => (b.y ?? -1e9) - (a.y ?? -1e9));
}

function formatUsdLarge(value) {
  const n = finiteOrNull(value);
  if (n == null) return "—";
  const abs = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  if (abs >= 1e12) return `${sign}$${(abs / 1e12).toFixed(2)}万亿`;
  if (abs >= 1e8) return `${sign}$${Math.round(abs / 1e8).toLocaleString("en-US")}亿`;
  if (abs >= 1e4) return `${sign}$${Math.round(abs / 1e4)}万`;
  return `${sign}$${Math.round(abs)}`;
}

function medianOf(nums) {
  const valid = (Array.isArray(nums) ? nums : []).filter((v) => v != null && Number.isFinite(v)).sort((a, b) => a - b);
  if (!valid.length) return null;
  const mid = Math.floor(valid.length / 2);
  return valid.length % 2 ? valid[mid] : (valid[mid - 1] + valid[mid]) / 2;
}

function shortGuruPersonName(rawName) {
  const s = String(rawName || "").trim();
  if (!s) return "";
  const tail = s.includes("·") ? s.split("·").pop().trim() : s.split("/")[0].trim();
  return tail.replace(/（.*?）|\(.*?\)/g, "").slice(0, 6);
}

function buildUsGuruHolderMap(snapshot) {
  const map = new Map();
  const investors = Array.isArray(snapshot && snapshot.investors) ? snapshot.investors : [];
  for (const inv of investors) {
    const holdings = Array.isArray(inv && inv.holdings) ? inv.holdings : [];
    const seen = new Set();
    for (const h of holdings) {
      if (!h || h.putCall) continue;
      const sym = String(h.ticker || h.code || "").trim().toUpperCase();
      if (!sym || seen.has(sym)) continue;
      seen.add(sym);
      const cur = map.get(sym) || { count: 0, names: [] };
      cur.count += 1;
      const shortInv = shortGuruPersonName(inv.name);
      if (shortInv) cur.names.push(shortInv);
      map.set(sym, cur);
    }
  }
  return map;
}

function plainSecFormLabel(form) {
  const f = String(form || "").trim().toUpperCase();
  if (f === "10-Q") return "季度财报";
  if (f === "10-K") return "年度财报";
  if (f === "8-K") return "重大事项";
  if (f === "6-K") return "境外公告";
  if (f === "20-F") return "境外年报";
  if (f === "4") return "高管持股";
  return f || "官方备案";
}

function usStockRow(item, sparkCache = null, guruMap = null) {
  const signal = buildStrategySignal(item);
  const cacheKey = item.code || item.id;
  const spark = sparkCache && cacheKey && sparkCache.has(cacheKey)
    ? sparkCache.get(cacheKey)
    : historySpark(item, US_SPARK_SIZE);
  if (sparkCache && cacheKey) sparkCache.set(cacheKey, spark);
  const raw = item.raw || {};
  const fund = raw.fund || {};
  const closes = (Array.isArray(raw.history) ? raw.history : [])
    .map((entry) => finiteOrNull(entry && entry.close != null ? entry.close : entry))
    .filter((value) => value != null);
  const perf60 = closes.length >= 2 && closes[0] > 0
    ? ((closes[closes.length - 1] - closes[0]) / closes[0]) * 100
    : null;
  const lo60 = closes.length >= 10 ? Math.min(...closes) : null;
  const hi60 = closes.length >= 10 ? Math.max(...closes) : null;
  const curPrice = finiteOrNull(raw.price);
  const sortPos60 = (lo60 != null && hi60 != null && hi60 > lo60 && curPrice != null)
    ? Math.max(0, Math.min(100, Math.round(((curPrice - lo60) / (hi60 - lo60)) * 100)))
    : null;
  const pe = finiteOrNull(fund.pe);
  const mcap = finiteOrNull(fund.marketCap);
  const capChip = mcap != null && mcap >= 1e8
    ? (mcap >= 1e12 ? `$${(mcap / 1e12).toFixed(2)}万亿` : `$${Math.round(mcap / 1e8)}亿`)
    : "";
  const symUpper = String(item.code || item.id || "").toUpperCase();
  const guruHit = guruMap ? guruMap.get(symUpper) : null;
  const guruCount = guruHit ? guruHit.count : 0;
  const guruChip = guruCount >= 2 ? `${guruCount}家大师重仓` : (guruCount === 1 ? "大师重仓" : "");
  const shortTag = shortTagFor("us", item.id, item.code);
  const hasRangeBar = lo60 != null && hi60 != null && sortPos60 != null;
  const isUsBank = US_BANK_SYMBOLS.has(symUpper);
  const gm = cleanUsGrossMargin(symUpper, fund.grossMargin);
  const pm = finiteOrNull(fund.profitMargin);
  const roe = finiteOrNull(fund.roe);
  const revG = finiteOrNull(fund.revenueGrowth);
  const ocf = isUsBank ? null : finiteOrNull(fund.operatingCashFlow);
  const rawCapex = isUsBank ? null : finiteOrNull(fund.capitalExpenditures);
  const absCapex = rawCapex != null ? Math.abs(rawCapex) : null;
  const fcf = isUsBank
    ? null
    : (finiteOrNull(fund.freeCashFlow) != null
      ? finiteOrNull(fund.freeCashFlow)
      : (ocf != null && absCapex != null ? ocf - absCapex : null));
  const cash = isUsBank ? null : finiteOrNull(fund.liquidAssets != null ? fund.liquidAssets : fund.cashAndEquivalents);
  const hi52 = finiteOrNull(raw.high52w);
  const lo52 = finiteOrNull(raw.low52w);
  const dd52 = finiteOrNull(raw.drawdown52w) != null
    ? finiteOrNull(raw.drawdown52w)
    : (hi52 != null && hi52 > 0 && curPrice != null ? Number((((curPrice - hi52) / hi52) * 100).toFixed(1)) : null);
  const ma200 = finiteOrNull(raw.ma200);
  const ma200Gap = finiteOrNull(raw.ma200GapPct) != null
    ? finiteOrNull(raw.ma200GapPct)
    : (ma200 != null && ma200 > 0 && curPrice != null ? Number((((curPrice - ma200) / ma200) * 100).toFixed(1)) : null);
  const ret1y = finiteOrNull(raw.return1y);
  const peg = (pe != null && pe > 0 && pe < 250 && revG != null && revG >= 5)
    ? Number((pe / revG).toFixed(2))
    : null;
  const divY = finiteOrNull(raw.dividendYield);
  const fcfYield = fcf != null && mcap != null && mcap > 0 ? Number(((fcf / mcap) * 100).toFixed(1)) : null;
  const rawOrderFields = usOrderFields(item, signal);
  const ord = rawOrderFields.order;
  const hasVisualTrack = Boolean(ord && !ord.noBuy && ord.sell > ord.buy && curPrice != null);
  const buyDotPct = hasVisualTrack
    ? Math.max(0, Math.min(100, Math.round(((curPrice - ord.buy) / (ord.sell - ord.buy)) * 100)))
    : (sortPos60 != null ? sortPos60 : 50);
  const buyShort = hasVisualTrack ? `$${Math.round(ord.buy)}` : (lo60 != null ? `$${Math.round(lo60)}` : "");
  const sellShort = hasVisualTrack ? `$${Math.round(ord.sell)}` : (hi60 != null ? `$${Math.round(hi60)}` : "");
  const rangeCompact = hasVisualTrack
    ? `$${Math.round(ord.buy)}–${Math.round(ord.sell)}`
    : (lo60 != null && hi60 != null ? `$${Math.round(lo60)}–${Math.round(hi60)}` : "");
  const highPeNearHigh = pe != null && pe > 32 && dd52 != null && dd52 > -8 && curPrice != null && ma200 != null && curPrice > ma200;
  let guardedVerdictTone = rawOrderFields.verdictTone;
  let guardedVerdictBadge = rawOrderFields.verdictBadge;
  let shortVerdict = "价格适中";
  if (rawOrderFields.verdictBadge === "数据待更新") {
    shortVerdict = sortPos60 != null
      ? (sortPos60 <= 28 ? "近3月偏低" : (sortPos60 >= 75 ? "短期偏高" : "价格适中"))
      : "休市";
  } else if (rawOrderFields.verdictBadge.startsWith("财务待核")) {
    shortVerdict = "财务待核";
  } else if (highPeNearHigh && rawOrderFields.verdictTone === "worth") {
    shortVerdict = ord && ord.state === "sell" ? "短期偏高" : "价格适中";
    guardedVerdictTone = "caution";
    guardedVerdictBadge = "估值不低 · 等回调";
  } else if (rawOrderFields.verdictTone === "worth") shortVerdict = "偏便宜";
  else if (rawOrderFields.verdictTone === "avoid") shortVerdict = "短期偏高";
  else if (ord && ord.state === "sell") shortVerdict = "短期偏高";
  const subParts = [item.code];
  if (pe != null && pe > 0 && pe < 250) subParts.push(`市盈率${Math.round(pe)}倍`);
  if (dd52 != null && dd52 <= -1) subParts.push(`距年内高点 ${Math.round(dd52)}%`);
  const rowSubPrefix = subParts.filter(Boolean).join(" · ");
  const hardMetaParts = [];
  if (capChip) hardMetaParts.push(`市值 ${capChip}`);
  if (pe != null && pe > 0) hardMetaParts.push(`市盈率 ${pe.toFixed(0)}倍`);
  if (revG != null) hardMetaParts.push(`营收 ${signedPct(revG, 0)}`);
  if (hasVisualTrack && buyShort) hardMetaParts.push(`低吸 ${buyShort}`);
  else if (guruChip) hardMetaParts.push(guruChip);
  const hardMetaLine = hardMetaParts.slice(0, 4).join(" · ");
  return {
    id: item.id,
    name: item.name,
    code: item.code,
    rowSubPrefix,
    shortTag,
    guruChip,
    guruCount,
    hardMetaLine,
    hasRangeBar,
    hasVisualTrack: hasVisualTrack || hasRangeBar,
    buyDotPct,
    buyShort,
    sellShort,
    rangeCompact,
    shortVerdict,
    lo60Text: lo60 != null ? `$${lo60.toFixed(0)}` : "",
    hi60Text: hi60 != null ? `$${hi60.toFixed(0)}` : "",
    pos60Pct: sortPos60 != null ? sortPos60 : 50,
    posChip: sortPos60 != null ? (sortPos60 <= 25 ? "近3月偏便宜" : (sortPos60 >= 75 ? "近3月偏高" : "近3月适中")) : "",
    posTone: sortPos60 != null ? (sortPos60 <= 25 ? "cool" : (sortPos60 >= 75 ? "warn" : "plain")) : "plain",
    peChip: pe != null && pe > 0 ? `市盈率 ${pe.toFixed(0)}倍` : "",
    capChip,
    gmText: gm != null ? `${gm.toFixed(1)}%` : "—",
    gmBar: gm != null ? Math.max(8, Math.min(100, Math.round(gm))) : 0,
    pmText: pm != null ? `${pm.toFixed(1)}%` : "—",
    roeText: roe != null ? `${roe.toFixed(1)}%` : "—",
    revGText: revG != null ? signedPct(revG, 1) : "—",
    revGTone: revG == null ? "flat" : (revG >= 15 ? "up" : (revG < 0 ? "down" : "flat")),
    ocfText: formatUsdLarge(ocf),
    capexText: absCapex != null ? formatUsdLarge(absCapex) : "—",
    fcfNum: fcf,
    fcfText: fcf != null ? formatUsdLarge(fcf) : "—",
    fcfTone: fcf == null ? "flat" : (fcf > 0 ? "worth" : "down"),
    cashText: formatUsdLarge(cash),
    mcapText: formatUsdLarge(mcap),
    hi52Text: hi52 != null ? `$${hi52.toFixed(0)}` : "—",
    lo52Text: lo52 != null ? `$${lo52.toFixed(0)}` : "—",
    dd52Num: dd52,
    dd52Text: dd52 != null ? (dd52 <= -0.5 ? `${dd52.toFixed(1)}%` : "近新高") : "—",
    dd52Tone: dd52 != null && dd52 <= -20 ? "worth" : "flat",
    ma200Num: ma200,
    ma200GapNum: ma200Gap,
    ma200ShortText: ma200Gap != null ? signedPct(ma200Gap, 1) : "—",
    ma200Tone: ma200Gap != null && ma200Gap < 0 ? "worth" : "flat",
    ret1yNum: ret1y,
    ret1yText: ret1y != null ? signedPct(ret1y, 1) : "—",
    ret1yTone: ret1y == null ? "flat" : (ret1y > 0 ? "up" : (ret1y < 0 ? "down" : "flat")),
    pegNum: peg,
    pegText: peg != null ? `PEG ${peg.toFixed(1)}` : "",
    divYieldText: divY != null && divY > 0 ? `息 ${divY.toFixed(2)}%` : "",
    fcfYieldText: fcfYield != null ? `${fcfYield.toFixed(1)}%` : (divY != null && divY > 0 ? `息${divY.toFixed(1)}%` : "—"),
    peNumText: pe != null && pe > 0 ? `${pe.toFixed(1)}倍` : "—",
    badgeText: plainLabel(signal.label),
    tone: usTone(signal.tone),
    reason: signal.action,
    asOfText: referenceDateText([raw.asOf]),
    isSeven: MAGNIFICENT_SEVEN.includes(symUpper),
    sortPe: pe,
    sortMargin: gm,
    sortGrowth: revG,
    sortPerf60: perf60,
    sortRet1y: ret1y,
    sortMa200Gap: ma200Gap,
    sortPos60,
    sortMcap: mcap,
    ...usMetrics(item),
    ...spark,
    ...rawOrderFields,
    verdictBadge: guardedVerdictBadge,
    verdictTone: guardedVerdictTone,
  };
}

function buildUsSevenCompare(sevenRaw) {
  if (!Array.isArray(sevenRaw) || !sevenRaw.length) return null;
  const pes = sevenRaw.map((r) => (r.sortPe > 0 && r.sortPe < 250 ? r.sortPe : null)).filter((v) => v != null);
  const medPe = medianOf(pes);
  const medGm = medianOf(sevenRaw.map((r) => r.sortMargin));
  const medGrowth = medianOf(sevenRaw.map((r) => r.sortGrowth));
  const totalMcap = sevenRaw.reduce((sum, r) => sum + (r.sortMcap > 0 ? r.sortMcap : 0), 0);
  const benchPills = [
    totalMcap > 0 ? { label: "七巨头总市值", value: formatUsdLarge(totalMcap) } : null,
    medPe != null ? { label: "中位市盈率", value: `${medPe.toFixed(1)}倍` } : null,
    medGm != null ? { label: "中位毛利率", value: `${medGm.toFixed(1)}%` } : null,
    medGrowth != null ? { label: "中位营收增速", value: signedPct(medGrowth, 1) } : null,
  ].filter(Boolean);

  const maxFcf = Math.max(1, ...sevenRaw.map((r) => (r.fcfNum != null ? Math.abs(r.fcfNum) : 0)));
  const maxAbsRet1y = Math.max(15, ...sevenRaw.map((r) => (r.ret1yNum != null ? Math.abs(r.ret1yNum) : 0)));
  const rows = sevenRaw.map((r) => {
    const order = r.order;
    let buyGapText = "待更新";
    let buyGapTone = "flat";
    if (order) {
      if (order.noBuy) {
        buyGapText = "暂不低接";
        buyGapTone = "down";
      } else if (order.state === "buy") {
        buyGapText = "已在低位区";
        buyGapTone = "worth";
      } else if (order.buyGapPct > 0) {
        buyGapText = `距低位 ${order.buyGapPct.toFixed(1)}%`;
        buyGapTone = order.buyGapPct <= 6 ? "worth" : "flat";
      }
    }
    const peBetter = medPe != null && r.sortPe > 0 && r.sortPe <= medPe;
    return {
      id: r.id,
      name: shortCompanyName(r.name, r.code, 4),
      code: r.code,
      shortTag: r.shortTag,
      priceText: r.priceText,
      changeText: r.changeText,
      changeTone: r.changeTone,
      peText: r.peNumText,
      peTone: peBetter ? "worth" : (r.sortPe != null && r.sortPe >= 80 ? "down" : "flat"),
      posText: r.sortPos60 != null ? `${r.sortPos60}%分位` : "—",
      posBar: r.sortPos60 != null ? Math.max(6, Math.min(100, Math.round(r.sortPos60))) : 0,
      buyGapText,
      buyGapTone,
      verdictBadge: r.verdictBadge,
      verdictTone: r.verdictTone,
      revGText: r.revGText,
      revGTone: r.revGTone,
      gmText: r.gmText,
      gmBar: r.gmBar,
      pmRoeText: `${r.pmText} / ${r.roeText}`,
      ocfText: r.ocfText,
      capexText: r.capexText,
      fcfText: r.fcfText,
      fcfTone: r.fcfTone,
      fcfBar: r.fcfNum != null ? Math.max(8, Math.min(100, Math.round((Math.abs(r.fcfNum) / maxFcf) * 100))) : 0,
      cashText: r.cashText,
      mcapText: r.mcapText,
      hi52Text: r.hi52Text,
      dd52Text: r.dd52Text,
      dd52Tone: r.dd52Tone,
      dd52Bar: r.dd52Num != null && r.dd52Num < -0.5 ? Math.max(8, Math.min(100, Math.round((Math.abs(r.dd52Num) / 40) * 100))) : 0,
      ma200ShortText: r.ma200ShortText,
      ma200Tone: r.ma200Tone,
      ret1yText: r.ret1yText,
      ret1yTone: r.ret1yTone,
      ret1yBar: r.ret1yNum != null ? Math.max(8, Math.min(100, Math.round((Math.abs(r.ret1yNum) / maxAbsRet1y) * 100))) : 0,
      pegText: r.pegText,
      fcfYieldText: r.fcfYieldText,
      guruText: r.guruCount > 0 ? `${r.guruCount}家大师` : "—",
    };
  });

  const compareChartSrc = groupedBarsSvg(
    rows.map((r, idx) => ({
      a: Math.min(85, Math.max(0, Number(sevenRaw[idx] && sevenRaw[idx].sortPe) || 0)),
      b: Math.max(-25, Math.min(85, Number(sevenRaw[idx] && sevenRaw[idx].sortGrowth) || 0)),
    })),
    { width: 620, height: 132, colorA: "#133A63", colorB: "#C89B5E", negColorB: "#229A68" }
  );
  const dd52ChartSrc = divergingColumnsSvg(
    sevenRaw.map((r) => (r && r.ma200GapNum != null ? Number(r.ma200GapNum) : 0)),
    { width: 620, height: 126, posColor: "#C89B5E", negColor: "#198F5E" }
  );
  const MAG7_TICK_ZH = { NVDA: "英伟达", MSFT: "微软", AAPL: "苹果", GOOGL: "谷歌", AMZN: "亚马逊", META: "Meta", TSLA: "特斯拉" };
  const chartTickNames = rows.map((r) => MAG7_TICK_ZH[String(r.code || "").toUpperCase()] || String(r.name || "").replace(/-[A-Z]$/i, "").slice(0, 3));

  return { benchPills, rows, compareChartSrc, dd52ChartSrc, chartTickNames };
}

function buildUsModule(snapshot) {
  const items = allItems(snapshot, "us");
  const sevenItems = items.filter((item) => item.group === "seven");
  const hotItems = items.filter((item) => item.group === "hot");
  const sparkCache = new Map();
  const guruMap = buildUsGuruHolderMap(snapshot);

  const sevenRaw = sevenItems.map((item) => usStockRow(item, sparkCache, guruMap));
  const triggerOrders = sevenRaw.map((r) => r.order).filter(Boolean);
  const triggerTiles = triggerOrders.length ? countTiles(triggerOrders, US_TRIGGERS) : [];
  const sevenList = sevenRaw.map(({
    order: _order,
    sortPe: _sp,
    sortMargin: _sm,
    sortGrowth: _sg,
    sortPerf60: _sf,
    sortPos60: _spos,
    sortMcap: _smc,
    fcfNum: _fcf,
    ...row
  }) => {
    const rawEv = eventBrief(snapshot, row.code);
    const shortEv = rawEv ? String(rawEv).split(/[；;。，,]/)[0].trim().slice(0, 18) : "";
    const evDate = eventFactFor(snapshot, row.code).eventDate || "";
    return {
      ...row,
      event: rawEv,
      eventShort: shortEv ? `${evDate ? `${evDate.slice(5)} ` : ""}${shortEv}` : "",
      eventDate: evDate,
    };
  });
  const sevenWorth = sevenList.filter((r) => r.verdictTone === "worth");
  const sevenAvoid = sevenList.filter((r) => r.verdictTone === "avoid");
  const sevenMidCount = Math.max(0, sevenList.length - sevenWorth.length - sevenAvoid.length);
  const sevenTotal = Math.max(1, sevenList.length);
  const sevenSummaryBar = sevenList.length ? {
    cheapCount: sevenWorth.length,
    midCount: sevenMidCount,
    highCount: sevenAvoid.length,
    cheapPct: Math.round((sevenWorth.length / sevenTotal) * 100),
    midPct: Math.round((sevenMidCount / sevenTotal) * 100),
    highPct: Math.max(0, 100 - Math.round((sevenWorth.length / sevenTotal) * 100) - Math.round((sevenMidCount / sevenTotal) * 100)),
  } : null;
  const allSevenStale = sevenList.length > 0 && sevenList.every((r) => r.verdictBadge === "数据待更新");
  const answerBar = snapshot.actionsFresh === false || allSevenStale
    ? "美股休市或报价待更新 · 下一交易日收盘后展示参考区间"
    : (sevenWorth.length
      ? `七大巨头 ${sevenWorth.length} 只偏便宜可关注：${sevenWorth.map((r) => r.name).join("、")}`
      : "七大巨头当前均未进低接区，建议等回调至参考区间");
  const labelCounts = new Map();
  sevenList.forEach((item) => {
    const entry = labelCounts.get(item.badgeText) || { label: item.badgeText, tone: item.tone, count: 0 };
    entry.count += 1;
    labelCounts.set(item.badgeText, entry);
  });
  const toneOrder = { worth: 0, caution: 1, avoid: 2 };
  const sevenMix = [...labelCounts.values()].sort((left, right) => (toneOrder[left.tone] ?? 3) - (toneOrder[right.tone] ?? 3));
  const sevenHint = sevenMix.map((entry) => `${entry.count} 家${entry.label}`).join(" · ") || "七姐妹判断待更新";

  const hotHint = hotItems.length
    ? `样本内热度前 ${hotItems.length} 只`
    : "近期没有明显热度突出的美股";

  let _allList = null;
  let _hotList = null;
  let _filingsFeed = null;
  let _sectorDonut = null;

  const ETF_ROLE_META = {
    VOO: { zhName: "标普500", role: "稳跟美国大盘" },
    QQQ: { zhName: "纳指100", role: "科技龙头" },
    SCHD: { zhName: "美股红利", role: "季度稳派息" },
    JEPQ: { zhName: "纳指高息", role: "科技股月月领息" },
    O: { zhName: "月月收租股", role: "商业地产月月派息" },
    SGOV: { zhName: "美元短债", role: "月月领美元息" },
  };
  const gm = (snapshot && snapshot.globalMarkets) || getBundledGlobalMarkets() || {};
  const gmIndices = gm.indices || {};
  const formatIdxNum = (v) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return "—";
    return n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  };
  const indexSpecs = [
    { key: "spx", name: "标普500", etfSymbol: "VOO", etfLabel: "标普500 VOO", shortEtfLabel: "标普500" },
    { key: "ixic", name: "纳斯达克", etfSymbol: "QQQ", etfLabel: "纳指100 QQQ", shortEtfLabel: "纳指100" },
    { key: "dji", name: "道琼斯", etfSymbol: "DIA", etfLabel: "道琼斯 DIA", shortEtfLabel: "道琼斯" },
  ];
  const closesByKey = new Map();
  const klinesByKey = new Map();
  const weekKlinesByKey = new Map();
  const return1yByKey = new Map();
  const investReturnsByKey = new Map();
  const asOfByKey = new Map();
  const indexEntries = indexSpecs.map((sp) => {
    const rawIdx = gmIndices[sp.key] || {};
    const price = Number(rawIdx.price);
    const chg = Number(rawIdx.change) || 0;
    const pct = Number(rawIdx.changePercent) || 0;
    const arrow = pct > 0 ? "▲" : (pct < 0 ? "▼" : "•");
    const sign = pct > 0 ? "+" : "";
    const asOfMd = rawIdx.asOf ? String(rawIdx.asOf).slice(5, 10) : "";
    const closePrefix = asOfMd ? `美股 ${asOfMd} 收盘` : "美股最新收盘";
    const rawSeries = Array.isArray(rawIdx.series) ? rawIdx.series : (Array.isArray(rawIdx.history) ? rawIdx.history : []);
    const closes = rawSeries
      .map((h) => Number(h && h.close != null ? h.close : h))
      .filter((v) => Number.isFinite(v) && v > 0);
    closesByKey.set(sp.key, closes);
    if (rawIdx.asOf) asOfByKey.set(sp.key, String(rawIdx.asOf));
    if (rawIdx.investReturns && typeof rawIdx.investReturns === "object") {
      investReturnsByKey.set(sp.key, rawIdx.investReturns);
    }
    if (Array.isArray(rawIdx.klines) && rawIdx.klines.length >= 8) {
      klinesByKey.set(sp.key, rawIdx.klines);
    }
    if (Array.isArray(rawIdx.weekKlines) && rawIdx.weekKlines.length >= 6) {
      weekKlinesByKey.set(sp.key, rawIdx.weekKlines);
    }
    const idxRet1y = finiteOrNull(rawIdx.return1y);
    if (idxRet1y != null) {
      return1yByKey.set(sp.key, idxRet1y);
    }
    return {
      key: sp.key,
      name: sp.name,
      etfSymbol: sp.etfSymbol,
      etfLabel: sp.etfLabel,
      shortEtfLabel: sp.shortEtfLabel,
      asOfMd,
      priceText: formatIdxNum(price),
      deltaText: `${arrow} ${sign}${chg.toFixed(2)}  ${sign}${pct.toFixed(2)}%`,
      shortDeltaText: `${sign}${pct.toFixed(2)}%`,
      arrowDeltaText: `${arrow} ${sign}${pct.toFixed(2)}%`,
      closeDeltaLine: `${closePrefix} ${arrow} ${sign}${pct.toFixed(2)}%`,
      tone: pct > 0 ? "up" : (pct < 0 ? "down" : "flat"),
    };
  });
  const macroList = Array.isArray(gm.upcomingMacro) && gm.upcomingMacro.length
    ? gm.upcomingMacro
    : (Array.isArray(gm.calendar && gm.calendar.macros) ? gm.calendar.macros : []);
  const nextMacro = macroList.length ? macroList[0] : null;
  const macroLine = nextMacro && nextMacro.date
    ? `美联储下次议息日 · ${nextMacro.date}`
    : "";
  const macroStripParts = [];
  const vixObj = gmIndices.vix;
  const vixPx = finiteOrNull(vixObj && vixObj.price);
  if (vixPx != null && vixPx > 0) {
    const vixMood = vixPx < 18 ? "温和" : (vixPx >= 25 ? "偏高" : "中性");
    macroStripParts.push(`恐慌指数 ${vixPx.toFixed(1)}(${vixMood})`);
  }
  const us10yObj = gmIndices.us10y;
  const us10yPx = finiteOrNull(us10yObj && us10yObj.price);
  if (us10yPx != null && us10yPx > 0) {
    macroStripParts.push(`10年美债 ${us10yPx.toFixed(2)}%`);
  }
  if (nextMacro && nextMacro.date) {
    macroStripParts.push(`议息 ${String(nextMacro.date).slice(5, 10)}`);
  }
  const macroStripText = macroStripParts.join(" · ");
  const bUsSnap = getBundled();
  const rawSleeves = Array.isArray(snapshot && snapshot.us && snapshot.us.sleeveQuotes) && snapshot.us.sleeveQuotes.length
    ? snapshot.us.sleeveQuotes
    : (Array.isArray(bUsSnap && bUsSnap.us && bUsSnap.us.sleeveQuotes) ? bUsSnap.us.sleeveQuotes : []);
  const etfList = rawSleeves
    .filter((q) => q && q.symbol && finiteOrNull(q.price) > 0)
    .map((q) => {
      const sym = String(q.symbol).toUpperCase();
      const meta = ETF_ROLE_META[sym] || { zhName: q.name || sym, role: "基准ETF" };
      const chg = finiteOrNull(q.changePercent);
      const dy = finiteOrNull(q.dividendYield);
      const er = finiteOrNull(q.expenseRatio);
      const ret1y = finiteOrNull(q.return1y);
      const closes = Array.isArray(q.history)
        ? q.history.map((h) => finiteOrNull(h?.close ?? h)).filter((v) => v != null && v > 0)
        : [];
      closesByKey.set(sym, closes);
      if (Array.isArray(q.klines) && q.klines.length >= 8) {
        klinesByKey.set(sym, q.klines);
      }
      if (Array.isArray(q.weekKlines) && q.weekKlines.length >= 6) {
        weekKlinesByKey.set(sym, q.weekKlines);
      }
      if (ret1y != null) {
        return1yByKey.set(sym, ret1y);
      }
      const chgText = signedPct(chg, 2);
      const arrow = chg == null ? "•" : (chg > 0 ? "▲" : (chg < 0 ? "▼" : "•"));
      const dyTag = dy != null && dy > 0 ? ` · 年息 ${dy.toFixed(2)}%` : "";
      const erTag = er != null && er >= 0 ? `年费${er.toFixed(2)}%` : meta.role;
      const ret1yTag = ret1y != null ? `近1年${signedPct(ret1y, 1)}` : "";
      const hi52 = finiteOrNull(q.high52w) ?? (closes.length ? Math.max(...closes) : null);
      const lo52 = finiteOrNull(q.low52w) ?? (closes.length ? Math.min(...closes) : null);
      const pxNum = Number(q.price);
      const hasPos52 = Boolean(hi52 != null && lo52 != null && hi52 > lo52 && pxNum > 0);
      const pos52Pct = hasPos52
        ? Math.max(4, Math.min(96, Math.round(((pxNum - lo52) / (hi52 - lo52)) * 100)))
        : 50;
      const pos52Tone = pos52Pct <= 30 ? "worth" : (pos52Pct >= 78 ? "avoid" : "caution");
      const asOfMd = q.asOf ? String(q.asOf).slice(5, 10) : "";
      return {
        symbol: sym,
        zhName: meta.zhName,
        shortRole: meta.role,
        plainRoleLine: er != null && er >= 0 ? `${meta.role} · 年费${er.toFixed(2)}%` : (ret1yTag ? `${meta.role} · ${ret1yTag}` : meta.role),
        role: er != null ? `${meta.role} · 年费${er.toFixed(2)}%` : meta.role,
        feeAndReturn: [erTag, ret1yTag].filter(Boolean).join(" · "),
        hasPos52,
        pos52Pct,
        pos52Tone,
        priceText: `$${pxNum.toFixed(2)}`,
        changeText: chgText,
        changeTone: chg == null ? "flat" : (chg >= 0 ? "up" : "down"),
        yieldText: dy != null && dy > 0 ? `息${dy.toFixed(1)}%` : (ret1yTag || ""),
        deltaLine: `${asOfMd ? `美股 ${asOfMd} 收盘` : "美股最新收盘"} ${arrow} ${chgText}${dyTag}`,
        sparkSrc: closes.length >= 10 ? cleanSparkSvg(closes.slice(-60), { width: 148, height: 42 }) : "",
        asOfText: asOfMd,
      };
    });
  const coreEtfSymbols = new Set(["VOO", "QQQ", "SCHD"]);
  const coreEtfList = etfList.filter((e) => coreEtfSymbols.has(e.symbol));
  const resolvedCoreEtfs = coreEtfList.length >= 3 ? coreEtfList.slice(0, 3) : etfList.slice(0, 3);
  const etfTriCompare = [
    { sym: "VOO", sub: "稳跟美国大盘", kind: "ret" },
    { sym: "QQQ", sub: "科技龙头", kind: "ret" },
    { sym: "SGOV", sub: "月月领美元息", kind: "yield" },
  ].map((spec) => {
    const hit = etfList.find((e) => e.symbol === spec.sym);
    if (!hit) return null;
    const rawQ = rawSleeves.find((q) => String((q && q.symbol) || "").toUpperCase() === spec.sym) || {};
    const r1y = finiteOrNull(rawQ.return1y);
    const dy = finiteOrNull(rawQ.dividendYield);
    const er = finiteOrNull(rawQ.expenseRatio);
    const mainMetric = spec.kind === "yield"
      ? (dy != null && dy > 0 ? `年息 ${dy.toFixed(2)}%` : (r1y != null ? `近1年 ${signedPct(r1y, 1)}` : hit.priceText))
      : (r1y != null ? `近1年 ${signedPct(r1y, 1)}` : (dy != null && dy > 0 ? `年息 ${dy.toFixed(2)}%` : hit.priceText));
    const mainTone = spec.kind === "yield" ? "worth" : (r1y != null ? (r1y >= 0 ? "up" : "down") : "flat");
    return {
      symbol: spec.sym,
      sub: spec.sub,
      mainMetric,
      mainTone,
      feeText: er != null ? `费率 ${er.toFixed(2)}%` : hit.priceText,
    };
  }).filter(Boolean);
  const US_HORIZON_DEFS = [
    { key: "1y", label: "1年", years: 1, months: 12 },
    { key: "3y", label: "3年", years: 3, months: 36 },
    { key: "5y", label: "5年", years: 5, months: 60 },
    { key: "10y", label: "10年", years: 10, months: 120 },
  ];
  const US_PRINCIPAL_OPTS = [1, 10, 50, 100];
  const formatWanHero = (wan) => {
    const n = Number(wan);
    if (!Number.isFinite(n)) return "—";
    if (n >= 100) return `¥${n.toFixed(1)}万`;
    return `¥${n.toFixed(2)}万`;
  };
  const formatWanBar = (wan) => {
    const n = Number(wan);
    if (!Number.isFinite(n)) return "—";
    if (n >= 100) return `¥${n.toFixed(0)}万`;
    if (n >= 10) return `¥${n.toFixed(1)}万`;
    return `¥${n.toFixed(2)}万`;
  };
  const formatProfitWan = (profitWan) => {
    const n = Number(profitWan);
    if (!Number.isFinite(n)) return "—";
    const sign = n >= 0 ? "+" : "-";
    const abs = Math.abs(n);
    if (abs < 1) return `${sign}¥${Math.round(abs * 10000).toLocaleString("en-US")}`;
    if (abs >= 100) return `${sign}¥${abs.toFixed(1)}万`;
    return `${sign}¥${abs.toFixed(2)}万`;
  };
  const resolveIndexInvestData = (idxKey) => {
    const spec = indexSpecs.find((s) => s.key === idxKey) || indexSpecs[0];
    const ir = investReturnsByKey.get(spec.key) || null;
    const rawHorizons = (ir && ir.horizons && typeof ir.horizons === "object") ? ir.horizons : {};
    const horizons = {};
    let hasEtfBasis = Boolean(ir && ir.etfSymbol);
    for (const def of US_HORIZON_DEFS) {
      const h = rawHorizons[def.key];
      const totalPct = finiteOrNull(h && h.totalPct);
      if (totalPct != null) {
        const years = Number(h.years) > 0 ? Number(h.years) : def.years;
        let cagrPct = finiteOrNull(h.cagrPct);
        if (cagrPct == null) {
          const factor = 1 + totalPct / 100;
          cagrPct = factor > 0 ? (Math.pow(factor, 1 / years) - 1) * 100 : totalPct / years;
        }
        horizons[def.key] = { totalPct, cagrPct, years };
      }
    }
    if (!horizons["1y"]) {
      const etfRet = return1yByKey.get(spec.etfSymbol);
      const idxRet = return1yByKey.get(spec.key);
      const closes = closesByKey.get(spec.key) || [];
      const computed1y = (closes.length >= 20 && closes[0] > 0)
        ? ((closes[closes.length - 1] - closes[0]) / closes[0]) * 100
        : null;
      const fallback1y = etfRet != null ? etfRet : (idxRet != null ? idxRet : computed1y);
      if (fallback1y != null) {
        if (etfRet != null) hasEtfBasis = true;
        horizons["1y"] = { totalPct: fallback1y, cagrPct: fallback1y, years: 1 };
      }
    }
    const rawMonthly = Array.isArray(ir && ir.monthlyCloses) ? ir.monthlyCloses : [];
    const monthlyCloses = rawMonthly
      .map((entry) => {
        if (entry && typeof entry === "object") {
          const c = finiteOrNull(entry.close ?? entry.value);
          return c != null && c > 0 ? { date: String(entry.date || "").trim(), close: c } : null;
        }
        const c = finiteOrNull(entry);
        return c != null && c > 0 ? { date: "", close: c } : null;
      })
      .filter(Boolean);
    return {
      key: spec.key,
      name: spec.name,
      etfSymbol: (ir && ir.etfSymbol) || spec.etfSymbol,
      etfLabel: (ir && ir.etfLabel) || spec.etfLabel,
      basis: (ir && ir.basis) || (hasEtfBasis ? "含息复权总回报" : "价格指数回测"),
      asOf: (ir && ir.asOf) || asOfByKey.get(spec.key) || "",
      hasEtfBasis,
      horizons,
      monthlyCloses,
    };
  };
  const investDataByKey = new Map(indexSpecs.map((sp) => [sp.key, resolveIndexInvestData(sp.key)]));
  const sliceMonthlyByYears = (monthlyCloses, years) => {
    if (!Array.isArray(monthlyCloses) || monthlyCloses.length < 2) return [];
    const last = monthlyCloses[monthlyCloses.length - 1];
    const lastMatch = String(last && last.date || "").match(/^(\d{4})-(\d{2})/);
    if (lastMatch && years < 10) {
      const cutY = Number(lastMatch[1]) - years;
      const cutIso = `${cutY}-${lastMatch[2]}`;
      const sliced = monthlyCloses.filter((p) => String(p.date || "").slice(0, 7) >= cutIso);
      if (sliced.length >= 4) return sliced;
    }
    if (years >= 10) return monthlyCloses;
    const ptsPerYear = monthlyCloses.length > 75 ? 12 : 6;
    const take = Math.max(4, Math.round(years * ptsPerYear) + 1);
    return monthlyCloses.slice(-take);
  };
  const boardCache = new Map();
  const boardPointsCache = new Map();
  const getIndexKlinePoints = (activeKey = "spx", rangeKey = "5y", chartMode = "line", principalWan = 10, horizonKey = null) => {
    const safeWan = US_PRINCIPAL_OPTS.includes(Number(principalWan)) ? Number(principalWan) : 10;
    const hKey = horizonKey || (["1y", "3y", "5y", "10y"].includes(rangeKey) ? rangeKey : "5y");
    const cacheId = `${activeKey}|${rangeKey}|${chartMode}|${safeWan}|${hKey}`;
    if (!boardCache.has(cacheId)) buildIndexBoard(activeKey, rangeKey, chartMode, safeWan, hKey);
    return boardPointsCache.get(cacheId) || [];
  };
  const buildIndexBoard = (activeKey = "spx", rangeKey = "5y", chartMode = "line", principalWan = 10, horizonKey = null) => {
    const safeWan = US_PRINCIPAL_OPTS.includes(Number(principalWan)) ? Number(principalWan) : 10;
    const reqHorizon = horizonKey || (["1y", "3y", "5y", "10y"].includes(rangeKey) ? rangeKey : "5y");
    const cacheId = `${activeKey}|${rangeKey}|${chartMode}|${safeWan}|${reqHorizon}`;
    if (boardCache.has(cacheId)) return boardCache.get(cacheId);
    const upperKey = String(activeKey || "").toUpperCase();
    const etfMatch = etfList.find((e) => e.symbol === upperKey);
    const idxMatch = indexEntries.find((e) => e.key === activeKey);
    const active = etfMatch
      ? {
        key: etfMatch.symbol,
        name: `${etfMatch.zhName} ETF (${etfMatch.symbol})`,
        shortName: etfMatch.zhName,
        priceText: etfMatch.priceText,
        deltaText: etfMatch.deltaLine,
        shortDeltaText: etfMatch.changeText,
        tone: etfMatch.changeTone,
        closes: closesByKey.get(etfMatch.symbol) || [],
        klines: klinesByKey.get(etfMatch.symbol) || [],
        weekKlines: weekKlinesByKey.get(etfMatch.symbol) || [],
        return1y: return1yByKey.get(etfMatch.symbol),
      }
      : (idxMatch
        ? {
          ...idxMatch,
          shortName: idxMatch.name,
          closes: closesByKey.get(idxMatch.key) || [],
          klines: klinesByKey.get(idxMatch.key) || [],
          weekKlines: weekKlinesByKey.get(idxMatch.key) || [],
          return1y: return1yByKey.get(idxMatch.key),
        }
        : (indexEntries[0]
          ? {
            ...indexEntries[0],
            shortName: indexEntries[0].name,
            closes: closesByKey.get(indexEntries[0].key) || [],
            klines: klinesByKey.get(indexEntries[0].key) || [],
            weekKlines: weekKlinesByKey.get(indexEntries[0].key) || [],
            return1y: return1yByKey.get(indexEntries[0].key),
          }
          : null));
    if (!active) return null;
    const heroIdxKey = investDataByKey.has(active.key) ? active.key : "spx";
    const activeInvest = investDataByKey.get(heroIdxKey) || resolveIndexInvestData("spx");
    const pickAvailableHorizon = (want) => {
      if (activeInvest.horizons[want]) return want;
      for (const cand of ["5y", "3y", "1y", "10y"]) {
        if (activeInvest.horizons[cand]) return cand;
      }
      return "1y";
    };
    const effectiveHorizon = pickAvailableHorizon(reqHorizon);
    const effDef = US_HORIZON_DEFS.find((d) => d.key === effectiveHorizon) || US_HORIZON_DEFS[0];
    const effHData = activeInvest.horizons[effectiveHorizon] || { totalPct: 0, cagrPct: 0, years: effDef.years };
    const finalWan = safeWan * (1 + effHData.totalPct / 100);
    const profitWan = safeWan * (effHData.totalPct / 100);
    const rawCompareBars = indexSpecs.map((sp) => {
      const inv = investDataByKey.get(sp.key);
      const hObj = (inv && inv.horizons && inv.horizons[effectiveHorizon])
        || (inv && inv.horizons && inv.horizons["1y"])
        || { totalPct: 0, cagrPct: 0, years: effDef.years };
      const fWan = safeWan * (1 + hObj.totalPct / 100);
      const rawLbl = String((inv && inv.etfLabel) || sp.etfLabel || sp.name);
      return {
        key: sp.key,
        label: rawLbl.replace(/\s*\(([^)]+)\)/g, " $1").trim(),
        totalPct: hObj.totalPct,
        finalWan: fWan,
        finalText: formatWanBar(fWan),
        pctText: `${hObj.totalPct >= 0 ? "+" : ""}${Math.abs(hObj.totalPct) >= 100 ? Math.round(hObj.totalPct) : hObj.totalPct.toFixed(1)}%`,
        pctTone: hObj.totalPct > 0.05 ? "up" : (hObj.totalPct < -0.05 ? "down" : "flat"),
        isActive: sp.key === heroIdxKey,
      };
    }).sort((a, b) => b.totalPct - a.totalPct);
    const allNonNeg = rawCompareBars.every((b) => b.totalPct >= 0);
    const maxMetric = allNonNeg
      ? Math.max(10, ...rawCompareBars.map((b) => b.totalPct))
      : Math.max(1, ...rawCompareBars.map((b) => b.finalWan));
    const compareBars = rawCompareBars.map((b) => ({
      ...b,
      barPct: allNonNeg
        ? Math.max(16, Math.min(100, Math.round((b.totalPct / maxMetric) * 100)))
        : Math.max(18, Math.min(100, Math.round((b.finalWan / maxMetric) * 100))),
    }));
    const anyEtfBasis = indexSpecs.some((sp) => {
      const inv = investDataByKey.get(sp.key);
      return inv && inv.hasEtfBasis;
    });
    const returnHero = {
      principalWan: safeWan,
      principalOptions: US_PRINCIPAL_OPTS.map((w) => ({ wan: w, label: `${w}万`, active: w === safeWan })),
      requestedHorizon: reqHorizon,
      effectiveHorizon,
      effectiveLabel: effDef.label,
      horizonOptions: US_HORIZON_DEFS.map((d) => ({
        key: d.key,
        label: d.label,
        available: Boolean(activeInvest.horizons[d.key]),
        active: d.key === effectiveHorizon,
      })),
      horizonFallbackNote: effectiveHorizon !== reqHorizon
        ? `当前仅含近${effDef.label}历史数据，已自动展示近${effDef.label}回报`
        : "",
      heroPrompt: `${safeWan}万买${activeInvest.name} · 近${effDef.label}复利回测`,
      finalText: formatWanHero(finalWan),
      profitPrefix: profitWan >= 0 ? "净赚" : "浮亏",
      profitText: formatProfitWan(profitWan),
      profitTone: profitWan > 0.001 ? "up" : (profitWan < -0.001 ? "down" : "flat"),
      cagrText: `年化 ${signedPct(effHData.cagrPct, 1)}`,
      totalPctText: signedPct(effHData.totalPct, 1),
      compareTitle: `三大指数同期回报对比（${safeWan}万 · 近${effDef.label}）`,
      compareBars,
      disclaimer: anyEtfBasis
        ? "按ETF原币含息复权回测，历史不代表未来"
        : "按对应指数原币回测，历史不代表未来",
    };

    const rawK = active.klines || [];
    const rawWk = active.weekKlines || [];
    const hasKline = rawK.length >= 8;
    const rawMode = chartMode || "line";
    const isKlineRequested = rawMode === "dayK" || rawMode === "weekK";
    const effectiveMode = (!hasKline && isKlineRequested) ? "line" : rawMode;
    const isKlineMode = effectiveMode === "dayK" || effectiveMode === "weekK";

    const fmtBound = (v) => (etfMatch ? `$${Number(v).toFixed(1)}` : Math.round(Number(v)).toLocaleString("en-US"));
    const kPrefix = etfMatch ? "$" : "";
    const kDigits = etfMatch ? 2 : 0;
    const kEndIso = String((gmIndices[active.key] && gmIndices[active.key].asOf) || activeInvest.asOf || (snapshot && snapshot.updatedAt) || "");
    let chartSrc = "";
    let maLegend = null;
    let klineAxis = null;
    let klinePoints = [];
    let trendMeta = null;
    let usedMonthly = false;
    let rangeSummary = "";
    let rangeTone = "flat";

    if (effectiveMode === "dayK") {
      const kCount = 45;
      chartSrc = klineSvg(rawK, { width: 640, height: 196, maxBars: kCount });
      const kPack = buildKlineInteractive(rawK, { width: 640, height: 196, maxBars: kCount, endDate: kEndIso, prefix: kPrefix, digits: kDigits });
      if (kPack) {
        klineAxis = { yTicks: kPack.yTicks, startDate: kPack.startDate, endDate: kPack.endDate };
        klinePoints = kPack.points;
      }
      const meta = computeKlineMeta(rawK, kCount);
      if (meta) {
        maLegend = {
          ma5Text: meta.ma5 != null ? `5日均线 ${fmtBound(meta.ma5)}` : "",
          ma20Text: meta.ma20 != null ? `20日均线 ${fmtBound(meta.ma20)}` : "",
          hiLoText: `高 ${fmtBound(meta.high)} / 低 ${fmtBound(meta.low)}`,
        };
      }
    } else if (effectiveMode === "weekK") {
      const wk = rawWk.length >= 12 ? rawWk : aggregateWeeklyKlines(rawK);
      const wkBars = Math.min(26, Math.max(18, wk.length));
      const useWk = wk.length >= 4;
      chartSrc = useWk
        ? klineSvg(wk, { width: 640, height: 196, maxBars: wkBars })
        : klineSvg(rawK, { width: 640, height: 196, maxBars: 45 });
      const kPack = buildKlineInteractive(useWk ? wk : rawK, { width: 640, height: 196, maxBars: useWk ? wkBars : 45, endDate: kEndIso, isWeekly: useWk, prefix: kPrefix, digits: kDigits });
      if (kPack) {
        klineAxis = { yTicks: kPack.yTicks, startDate: kPack.startDate, endDate: kPack.endDate };
        klinePoints = kPack.points;
      }
      const meta = computeKlineMeta(useWk ? wk : rawK, wkBars);
      if (meta) {
        maLegend = {
          ma5Text: meta.ma5 != null ? `5周均线 ${fmtBound(meta.ma5)}` : "",
          ma20Text: meta.ma20 != null ? `${wk.length >= 20 ? "20周均线" : `${wk.length}周均线`} ${fmtBound(meta.ma20)}` : "",
          hiLoText: `高 ${fmtBound(meta.high)} / 低 ${fmtBound(meta.low)}`,
        };
      }
    } else {
      let trendPts = [];
      let trendLabel = `近${effDef.label}`;
      let trendPrefix = kPrefix;
      let trendDigits = kDigits;
      if (effectiveMode === "line3m") {
        trendPts = (active.closes || []).slice(-63);
        trendLabel = "近3月";
      } else if (effectiveHorizon === "1y" || effectiveMode === "line1y") {
        trendPts = (active.closes || []).slice(-252);
        trendLabel = trendPts.length >= 180 ? "近1年" : `近${trendPts.length}日`;
        if (trendPts.length < 4 && activeInvest.monthlyCloses.length >= 4) {
          trendPts = sliceMonthlyByYears(activeInvest.monthlyCloses, 1);
          usedMonthly = true;
          trendPrefix = "$";
          trendDigits = 1;
        }
      } else {
        const monthlySlice = sliceMonthlyByYears(activeInvest.monthlyCloses, effDef.years);
        if (monthlySlice.length >= 4) {
          trendPts = monthlySlice;
          usedMonthly = true;
          trendLabel = `近${effDef.label}`;
          trendPrefix = "$";
          trendDigits = 1;
        } else {
          trendPts = (active.closes || []).slice(-252);
          trendLabel = trendPts.length >= 180 ? "近1年" : `近${trendPts.length}日`;
        }
      }
      const builtTrend = buildSectionTrendChart(trendPts, {
        width: 640,
        height: 220,
        prefix: trendPrefix,
        digits: trendDigits,
        endDate: kEndIso,
        isMonthly: usedMonthly,
        periodLabel: trendLabel,
      });
      if (builtTrend) {
        const { src: trendSrc, ...trendMetaSlim } = builtTrend.chartView;
        chartSrc = trendSrc;
        trendMeta = trendMetaSlim;
        klinePoints = builtTrend.touchPoints;
        rangeTone = builtTrend.chartView.changeTone;
        rangeSummary = `${trendLabel} ${builtTrend.chartView.changePctText}`;
      }
    }
    if (!chartSrc) {
      const fallbackSlice = (active.closes || []).slice(-252);
      chartSrc = fallbackSlice.length >= 4
        ? marketAreaSvg(fallbackSlice, { width: 640, height: 220, tone: "navy" })
        : "";
    }
    const ETF_BACKED_CHART_TITLE = {
      spx: "标普500 (VOO复权)",
      ixic: "纳指100 (QQQ复权)",
      dji: "道琼斯 (DIA复权)",
    };
    const chartTitle = (!isKlineMode && usedMonthly && !etfMatch && ETF_BACKED_CHART_TITLE[active.key])
      ? ETF_BACKED_CHART_TITLE[active.key]
      : (active.shortName || active.name);
    const subCards = etfMatch
      ? indexEntries.slice(0, 2)
      : indexEntries.filter((e) => e.key !== active.key);
    const builtBoard = {
      activeKey: active.key,
      name: active.name,
      shortName: active.shortName || active.name,
      chartTitle,
      rangeKey: effectiveHorizon,
      horizonKey: effectiveHorizon,
      chartMode: effectiveMode,
      isKlineMode,
      hasKline,
      maLegend,
      klineAxis,
      trendMeta,
      returnHero,
      tabs: indexEntries.map((e) => ({ key: e.key, name: e.name })),
      activeName: etfMatch ? active.name : "",
      activeEtfSymbol: etfMatch ? etfMatch.symbol : "",
      activeEtfCta: etfMatch ? `看 ${etfMatch.symbol} 详情 ›` : "",
      priceText: active.priceText,
      deltaText: etfMatch ? active.deltaText : (active.closeDeltaLine || active.shortDeltaText || active.deltaText),
      shortDeltaText: active.shortDeltaText || active.deltaText,
      rangeSummary,
      rangeTone,
      tone: active.tone,
      chartSrc,
      subCards,
      macroLine,
      macroStripText,
    };
    boardPointsCache.set(cacheId, klinePoints);
    boardCache.set(cacheId, builtBoard);
    return builtBoard;
  };

  const computeAllList = () => {
    if (_allList) return _allList;
    _allList = usPoolItems(snapshot)
      .map((item) => usStockRow(item, sparkCache, guruMap))
      .sort((left, right) => compareUsOrder(left.order, right.order))
      .map(({ order, ...row }) => row);
    return _allList;
  };

  const computeSectorDonut = () => {
    if (_sectorDonut !== null) return _sectorDonut;
    const all = computeAllList();
    const buckets = [
      { key: "chip", label: "AI与芯片", syms: new Set(["NVDA", "AMD", "AVGO", "TSM", "ASML", "ARM", "SMCI"]), color: "#133A63", count: 0 },
      { key: "cloud", label: "云与软件", syms: new Set(["MSFT", "ORCL", "PLTR", "CRWD", "NOW", "CRM", "SNOW"]), color: "#3B6E9C", count: 0 },
      { key: "net", label: "消费科技", syms: new Set(["AAPL", "GOOGL", "AMZN", "META", "TSLA", "NFLX", "UBER", "SHOP"]), color: "#C89B5E", count: 0 },
      { key: "fin", label: "金融支付", syms: new Set(["BRK.B", "JPM", "V", "MA", "COIN", "MSTR", "SLM", "HRB"]), color: "#5E8C7A", count: 0 },
      { key: "life", label: "医药零售", syms: new Set(["LLY", "COST", "WMT", "UNH"]), color: "#8D7B68", count: 0 },
    ];
    for (const row of all) {
      const sym = String(row.code || row.id || "").toUpperCase();
      const b = buckets.find((x) => x.syms.has(sym)) || buckets[2];
      b.count += 1;
    }
    const active = buckets.filter((b) => b.count > 0);
    _sectorDonut = active.length >= 2 ? {
      src: donutSvg(active.map((b) => ({ value: b.count, color: b.color })), { size: 144, strokeWidth: 20 }),
      centerMain: `${all.length}只`,
      legend: active.map((b) => ({ key: b.key, label: b.label, countText: `${b.count}只`, color: b.color })),
    } : undefined;
    return _sectorDonut;
  };

  const computeHotList = () => {
    if (_hotList) return _hotList;
    _hotList = hotItems.map((item) => {
      const baseRow = usStockRow(item, sparkCache, guruMap);
      const raw = item.raw || {};
      const fund = raw.fund || {};
      let takeText = "质量待核";
      let takeTone = "caution";
      if (usQualityEligibility(fund) === true) { takeText = "质量达标"; takeTone = "worth"; }
      else if (usQualityEligibility(fund) === false) { takeText = "质量不达标"; takeTone = "avoid"; }
      const heat = finiteOrNull(raw.heatScore);
      const volRatio = finiteOrNull(raw.volumeRatio);
      return {
        ...baseRow,
        why: item.heatDriver || "",
        event: eventBrief(snapshot, item.code),
        eventDate: eventFactFor(snapshot, item.code).eventDate || "",
        takeText,
        takeTone,
        heatText: heat != null ? String(Math.round(heat)) : "—",
        heatBar: heat != null ? Math.max(12, Math.min(100, Math.round(heat))) : 0,
        volChip: volRatio != null ? `热度 ${volRatio.toFixed(1)}倍` : "",
      };
    });
    return _hotList;
  };

  const computeFilingsFeed = () => {
    if (_filingsFeed) return _filingsFeed;
    const allList = computeAllList();
    const poolByCode = new Map(allList.map((row) => [String(row.code || "").toUpperCase(), row]));
    const rawFilings = Array.isArray(snapshot && snapshot.us && snapshot.us.filings)
      ? snapshot.us.filings
      : [];
    const seenFilingKeys = new Set();
    _filingsFeed = rawFilings
      .filter((entry) => entry && entry.symbol && entry.filingDate)
      .slice()
      .sort((a, b) => String(b.filingDate || "").localeCompare(String(a.filingDate || "")))
      .filter((entry) => {
        const sig = `${String(entry.symbol).toUpperCase()}|${entry.filingDate}|${entry.form || ""}|${(entry.labels || []).join(",")}`;
        if (seenFilingKeys.has(sig)) return false;
        seenFilingKeys.add(sig);
        return true;
      })
      .slice(0, 24)
      .map((entry, idx) => {
        const sym = String(entry.symbol || "").toUpperCase();
        const matched = poolByCode.get(sym);
        const labels = Array.isArray(entry.labels) ? entry.labels.filter(Boolean) : [];
        return {
          key: `sec-${sym}-${entry.filingDate}-${idx}`,
          id: matched ? matched.id : sym,
          name: matched ? shortCompanyName(matched.name, sym, 6) : tickerShortZh(sym, sym),
          code: sym,
          form: entry.form || "8-K",
          formZh: plainSecFormLabel(entry.form),
          date: String(entry.filingDate || ""),
          summary: labels.join(" · ") || "公开备案",
          sourceUrl: entry.sourceUrl || "",
        };
      });
    return _filingsFeed;
  };

  let _sevenCompare = null;
  let _sevenHeatmap = null;

  return {
    answerBar,
    triggerTiles,
    sevenList,
    sevenSummaryBar,
    get sevenCompare() {
      if (!_sevenCompare) _sevenCompare = buildUsSevenCompare(sevenRaw);
      return _sevenCompare;
    },
    get sevenHeatmap() {
      if (!_sevenHeatmap) _sevenHeatmap = buildUsHeatmap(sevenList, "day");
      return _sevenHeatmap;
    },
    sevenHint,
    sevenMix,
    hotHint,
    etfList,
    etfTriCompare,
    coreEtfList: resolvedCoreEtfs,
    buildIndexBoard,
    getIndexKlinePoints,
    get sectorDonut() { return computeSectorDonut(); },
    get allList() { return computeAllList(); },
    get hotList() { return computeHotList(); },
    get filingsFeed() { return computeFilingsFeed(); },
  };
}

// 借鉴 Stock Events：用 5 个颜色圆点展示近 5 个所属年度是否连续稳定派息（绿=稳/增，琥珀=减息，灰=缺记录）。
function buildDividendDots(raw) {
  const detail = getDividendStability(raw);
  const win = Array.isArray(detail.window) ? detail.window : [];
  if (!win.length) return [];
  const changeByYear = new Map((detail.changes || []).map((c) => [c.toYear, c]));
  return win.map((entry) => {
    const yy = String(entry.year || "").slice(-2);
    if (!entry.complete || !(entry.perTenSharesRmb > 0)) {
      return { year: yy, state: "miss" };
    }
    const ch = changeByYear.get(entry.year);
    return { year: yy, state: ch && ch.decreased ? "cut" : "ok" };
  });
}

function aTone(group) {
  if (group === "prime") return "worth";
  if (group === "watch") return "avoid";
  return "caution";
}

function aVerdictFields(raw, stability, fresh) {
  if (!fresh) {
    return {
      verdictBadge: "数据待更新",
      verdictTone: "settled",
      refRangeText: "",
      plan: null,
      order: null,
    };
  }
  const plan = yieldImpliedPlan(raw);
  const order = aOrderState(raw);
  if (!plan || !(plan.price > 0)) {
    return {
      verdictBadge: stability != null && stability >= 75 ? "分红稳 · 区间待核" : "分红待核",
      verdictTone: "caution",
      refRangeText: "",
      plan: null,
      order: null,
    };
  }
  let verdictBadge = stability != null && stability >= 75 ? "分红稳 · 价格适中" : "价格适中 · 观察";
  let verdictTone = "caution";
  if (plan.zone === "add") {
    verdictBadge = stability != null && stability >= 75 ? "分红稳 · 性价比高" : "高股息 · 性价比高";
    verdictTone = "worth";
  } else if (plan.zone === "trim") {
    verdictBadge = "短期偏高 · 等回调";
    verdictTone = "avoid";
  }
  const gapNote = order && order.state === "buy"
    ? "（已在高息区）"
    : (order && order.buyGapPct > 0 ? `（距低接 ${order.buyGapPct.toFixed(1)}%）` : "");
  return {
    verdictBadge,
    verdictTone,
    refRangeText: `参考区间 ¥${plan.addPrice.toFixed(2)} – ¥${plan.trimPrice.toFixed(2)}${gapNote}`,
    plan,
    order,
  };
}

function computeADividendDepth(raw) {
  const hist = Array.isArray(raw && raw.financials && raw.financials.dividendHistory)
    ? raw.financials.dividendHistory
    : [];
  const byYr = new Map();
  const datedMonths = [];
  let isMulti = false;
  for (const yrObj of hist) {
    const yNum = Number(yrObj && yrObj.year);
    const dists = Array.isArray(yrObj && yrObj.distributions) ? yrObj.distributions : [];
    const paid = dists.filter((d) => finiteOrNull(d && d.perTenSharesRmb) > 0);
    if (yNum >= 2024 && paid.length >= 2) isMulti = true;
    if (yNum >= 2023) {
      for (const d of paid) {
        const ex = String((d && d.exDividendDate) || "").slice(0, 10);
        if (/^\d{4}-\d{2}-\d{2}$/.test(ex)) {
          const m = Number(ex.slice(5, 7));
          if (m >= 1 && m <= 12) datedMonths.push({ ex, m });
        }
      }
    }
    const sumDps = paid.reduce((acc, d) => acc + Number(d.perTenSharesRmb) / 10, 0);
    if (Number.isFinite(yNum) && sumDps > 0) byYr.set(yNum, sumDps);
  }
  datedMonths.sort((a, b) => b.ex.localeCompare(a.ex));
  const pickedMonths = [];
  const targetCount = isMulti ? 2 : 1;
  for (const entry of datedMonths) {
    if (!pickedMonths.includes(entry.m)) pickedMonths.push(entry.m);
    if (pickedMonths.length >= targetCount) break;
  }
  pickedMonths.sort((a, b) => a - b);
  const payoutMonthsTag = pickedMonths.length ? `${pickedMonths.join("/")}月派` : "";
  const latestYr = [2026, 2025, 2024].find((y) => byYr.has(y)) || null;
  let consec = 0;
  if (latestYr) {
    for (let y = latestYr; byYr.has(y); y -= 1) consec += 1;
  }
  const cagr5y = (latestYr && byYr.has(latestYr) && byYr.has(latestYr - 5) && byYr.get(latestYr - 5) > 0)
    ? (((byYr.get(latestYr) / byYr.get(latestYr - 5)) ** (1 / 5)) - 1) * 100
    : null;
  return { consec, isMulti, cagr5y, payoutMonthsTag, payoutMonths: pickedMonths };
}

function buildACleanSpark(raw) {
  const closes = (Array.isArray(raw && raw.history) ? raw.history : [])
    .map((entry) => finiteOrNull(entry && entry.close != null ? entry.close : entry))
    .filter((v) => v != null && v > 0);
  return closes.length >= 8 ? cleanSparkSvg(closes.slice(-60), { width: 136, height: 48 }) : "";
}

function buildAStabilityNote(raw, item, depth, stabilityDetail, stability, upcomingByCode) {
  const cleanCode = String(item.code || item.id || "").replace(/\.(SH|SZ)$/i, "");
  const up = upcomingByCode && upcomingByCode.get(cleanCode);
  const payMonthsPlain = depth && Array.isArray(depth.payoutMonths) && depth.payoutMonths.length
    ? `${depth.payoutMonths.join("/")}月发钱`
    : "";
  if (up && up.exMd) {
    const tail = stabilityDetail && stabilityDetail.decreaseCount === 0 ? " · 5年0减息" : "";
    return {
      stabilityNote: `${up.exMd}将除息${tail}`,
      plainSubline: [cleanCode, `${up.exMd}将除息`, payMonthsPlain].filter(Boolean).join(" · "),
      hasUpcomingEx: true,
    };
  }
  const decCount = stabilityDetail && stabilityDetail.decreaseCount != null ? stabilityDetail.decreaseCount : null;
  let consecPlain = "";
  let stabilityNote = "";
  if (cleanCode === "600938" || (stability == null && depth.consec >= 3 && depth.consec <= 4 && decCount === 0)) {
    stabilityNote = `回A连派${depth.consec || 4}年`;
    consecPlain = `回A连续分红${depth.consec || 4}年`;
  } else if (cleanCode === "600011" || (stability == null && depth.consec >= 2 && depth.consec <= 4)) {
    stabilityNote = `近${depth.consec || 3}年恢复`;
    consecPlain = `近${depth.consec || 3}年恢复分红`;
  } else if (depth.consec >= 5 && decCount === 0) {
    stabilityNote = `连派${depth.consec}年 · 5年0减息`;
    consecPlain = depth.consec >= 10 ? "连续分红10+年" : `连续分红${depth.consec}年`;
  } else if (depth.consec >= 4 && depth.isMulti) {
    stabilityNote = `连派${depth.consec}年 · 一年2派`;
    consecPlain = depth.consec >= 10 ? "连续分红10+年" : `连续分红${depth.consec}年`;
  } else if (depth.consec >= 3) {
    stabilityNote = decCount > 0 ? `连派${depth.consec}年 · 5年${decCount}次减息` : `连派${depth.consec}年`;
    consecPlain = depth.consec >= 10 ? "连续分红10+年" : `连续分红${depth.consec}年`;
  } else {
    stabilityNote = shortTagFor("a", item.id, item.code, raw && raw.industry);
    consecPlain = stabilityNote;
  }
  return {
    stabilityNote,
    plainSubline: [cleanCode, payMonthsPlain, consecPlain].filter(Boolean).join(" · "),
    hasUpcomingEx: false,
  };
}

function computeA1yPosAndAction(raw, plan, yPct, fresh) {
  const price = finiteOrNull(raw && raw.currentPrice);
  const rawHist = Array.isArray(raw && raw.history) ? raw.history : [];
  const closes = rawHist
    .map((h) => finiteOrNull(h && typeof h === "object" ? h.close : h))
    .filter((v) => v != null && v > 0);
  if (price != null && price > 0) closes.push(price);
  let pos1y = null;
  if (price != null && price > 0 && closes.length >= 10) {
    let lo = Math.min(...closes);
    let hi = Math.max(...closes);
    const hi52 = finiteOrNull(raw && raw.high52w);
    const lo52 = finiteOrNull(raw && raw.low52w);
    // 防范旧快照把腾讯 A 股协议的跌停价/量比误填进 high52w/low52w
    if (hi52 != null && hi52 >= hi && hi52 <= hi * 1.35) hi = hi52;
    if (lo52 != null && lo52 <= lo && lo52 >= lo * 0.65) lo = lo52;
    if (hi > lo) {
      pos1y = Math.max(5, Math.min(95, Math.round(((price - lo) / (hi - lo)) * 100)));
    }
  }
  if (pos1y == null && plan && plan.trimPrice > plan.addPrice && price != null) {
    pos1y = Math.max(5, Math.min(95, Math.round(((price - plan.addPrice) / (plan.trimPrice - plan.addPrice)) * 100)));
  }
  if (!fresh) {
    return { pos1y, actionTag: "待更新", actionTone: "settled" };
  }
  // 诚实估值状态：与 yieldImpliedPlan 的 zone 口径严格一致，高于参考偏贵价稳重标「短期偏高」
  if (plan && plan.zone === "trim") {
    return { pos1y, actionTag: "短期偏高", actionTone: "avoid" };
  }
  if (
    (plan && plan.zone === "add")
    || (!plan && pos1y != null && pos1y <= 35 && (yPct == null || yPct >= 3.2))
  ) {
    return { pos1y, actionTag: "性价比高", actionTone: "worth" };
  }
  if (pos1y != null && pos1y >= 85 && (yPct == null || yPct < 4.5)) {
    return { pos1y, actionTag: "短期偏高", actionTone: "avoid" };
  }
  return { pos1y, actionTag: "价格适中", actionTone: "caution" };
}

function aRankedList(items, lens, fresh = true, upcomingByCode = null) {
  const mapped = items
    .filter((item) => item.lensRank && item.lensRank[lens])
    .sort((left, right) => left.lensRank[lens] - right.lensRank[lens])
    .map((item) => {
      const raw = item.raw || {};
      const historicalYield = getHistoricalDividendYield(raw);
      const stabilityDetail = getDividendStability(raw);
      const stability = stabilityDetail.score != null ? stabilityDetail.score : aShareDividendStability(raw);
      const { verdictBadge, verdictTone, refRangeText, plan } = aVerdictFields(raw, stability, fresh);
      const recordedYears = Array.isArray(stabilityDetail.years) ? stabilityDetail.years.length : 0;
      const metricText = lens === "stable5"
        ? (stability != null ? String(stability) : "—")
        : (historicalYield ? historicalYield.yieldPercent.toFixed(2) : "—");
      const stableParts = [];
      if (recordedYears > 0) stableParts.push(`收录${recordedYears}年分红`);
      if (stabilityDetail.decreaseCount != null) stableParts.push(`近5年${stabilityDetail.decreaseCount}次减息`);
      if (historicalYield) stableParts.push(`股息率 ${historicalYield.yieldPercent.toFixed(2)}%`);
      const yieldParts = [];
      if (historicalYield) yieldParts.push(`${historicalYield.year}年分红 · ${historicalYield.priceAsOf.slice(0, 10)}股价`);
      if (stability != null) yieldParts.push(`稳定度 ${stability}分`);
      const curPrice = finiteOrNull(raw.currentPrice);
      const change = finiteOrNull(raw.changePercent);
      const yPct = historicalYield ? historicalYield.yieldPercent : null;
      const { pos1y, actionTag, actionTone } = computeA1yPosAndAction(raw, plan, yPct, fresh);
      const pricePos = pos1y;
      const priceZone = plan ? plan.zone : "";
      const annualPer10kText = yPct != null ? `投10万年领 ¥${Math.round(yPct * 1000).toLocaleString("en-US")}` : "";
      const cashShortText = yPct != null ? `10万约领 ¥${Math.round(yPct * 1000).toLocaleString("en-US")}/年` : "";
      const yieldHeroText = yPct != null ? `${yPct.toFixed(2)}%` : "—";
      const shortZone = actionTag;
      const buyShort = plan ? `¥${plan.addPrice.toFixed(1)}` : "";
      const sellShort = plan ? `¥${plan.trimPrice.toFixed(1)}` : "";
      const rangeCompact = plan ? `¥${plan.addPrice.toFixed(1)}–${plan.trimPrice.toFixed(1)}` : "";
      const depth = computeADividendDepth(raw);
      const stableTag = depth.consec >= 6 && stabilityDetail.decreaseCount === 0
        ? `连派${depth.consec}年`
        : (recordedYears >= 5 && stabilityDetail.decreaseCount === 0
          ? "5年稳派"
          : (depth.consec >= 4 ? `连派${depth.consec}年` : (recordedYears >= 3 ? `${recordedYears}年派息` : shortTagFor("a", item.id, item.code, raw.industry))));
      const { stabilityNote, plainSubline, hasUpcomingEx } = buildAStabilityNote(raw, item, depth, stabilityDetail, stability, upcomingByCode);
      const dataChips = [];
      if (depth.isMulti) dataChips.push("一年多派");
      if (lens === "stable5" && historicalYield) dataChips.push(`股息 ${historicalYield.yieldPercent.toFixed(2)}%`);
      if (lens !== "stable5" && stability != null) dataChips.push(`稳定度 ${stability}分`);
      return {
        id: item.id,
        rank: item.lensRank[lens],
        origRank: item.lensRank[lens],
        name: item.name,
        code: formatACode(item.code, item.id),
        codeShort: String(item.code || item.id || "").replace(/\.(SH|SZ)$/i, ""),
        shortTag: shortTagFor("a", item.id, item.code, raw.industry),
        stableTag,
        stabilityNote,
        plainSubline,
        hasUpcomingEx,
        payoutMonthsTag: depth.payoutMonthsTag,
        payoutMonths: depth.payoutMonths,
        rangeCompact,
        annualPer10kText,
        cashShortText,
        yieldHeroText,
        shortZone,
        actionTag,
        actionTone,
        buyShort,
        sellShort,
        dataChips,
        badgeText: item.badge,
        tone: aTone(item.group),
        verdictBadge,
        verdictTone,
        refRangeText,
        metricText,
        metricUnit: lens === "stable5" ? "分" : "%",
        metricLabel: lens === "stable5" ? "稳定性" : "历史股息率",
        stability,
        historicalYield: yPct,
        stableBasis: stableParts.join(" · "),
        yieldBasis: yieldParts.join(" · "),
        yearDots: buildDividendDots(raw),
        buyText: plan ? money(plan.addPrice, "¥") : "待更新",
        sellText: plan ? money(plan.trimPrice, "¥") : "待更新",
        priceText: curPrice != null ? money(curPrice, "¥") : "",
        changeText: change != null ? signedPct(change, 1) : "",
        changeTone: change == null ? "flat" : (change >= 0 ? "up" : "down"),
        hasPricePos: pricePos != null,
        pricePos,
        priceLabelPos: pricePos != null ? Math.max(14, Math.min(86, pricePos)) : 0,
        priceZone,
      };
    });
  if (lens === "stable5") {
    mapped.sort((a, b) => (
      ((b.stability ?? -1) - (a.stability ?? -1))
      || ((b.historicalYield ?? -1) - (a.historicalYield ?? -1))
      || (a.origRank - b.origRank)
    ));
    mapped.forEach((row, idx) => { row.rank = idx + 1; });
  }
  return mapped;
}

function lifeExpenseHint(annualRmb) {
  const amt = Number(annualRmb);
  if (!Number.isFinite(amt) || amt <= 0) return "";
  if (amt < 500) return "约抵大半年话费";
  if (amt < 1200) return "约抵全年手机话费";
  if (amt < 3000) return "约抵全年水电燃气费";
  if (amt < 6000) return "约抵全年小区物业费";
  if (amt < 15000) return "约抵全家一趟年度旅行";
  return `月均约领 ¥${Math.round(amt / 12).toLocaleString("en-US")} 买菜零花`;
}

function buildLifeSummaryLine(list, wan = 10) {
  const yields = (Array.isArray(list) ? list : [])
    .map((r) => (r.historicalYield != null ? r.historicalYield : r.sortYield))
    .filter((v) => v != null && Number.isFinite(v) && v > 0);
  if (!yields.length) return "";
  const avgY = yields.reduce((s, v) => s + v, 0) / yields.length;
  const annual = Math.round(avgY * 100 * wan);
  const life = lifeExpenseHint(annual);
  return `投${wan}万均领 ¥${annual.toLocaleString("en-US")}/年${life ? ` · ${life}` : ""}`;
}

function formatPrincipalIncome(yieldPct, wan = 10) {
  if (!Number.isFinite(yieldPct) || yieldPct <= 0) return "";
  const annual = Math.round(yieldPct * 100 * wan);
  if (wan <= 1) return `投1万年息 ¥${annual.toLocaleString("en-US")}`;
  const monthly = Math.round(annual / 12);
  return `投${wan}万年领 ¥${annual.toLocaleString("en-US")} · 月均 ¥${monthly.toLocaleString("en-US")}`;
}

function buildACashHero(list, wan = 10, bondYield10y = null) {
  const yields = (Array.isArray(list) ? list : [])
    .map((r) => (r.historicalYield != null ? r.historicalYield : r.sortYield))
    .filter((v) => v != null && Number.isFinite(v) && v > 0);
  if (!yields.length) return null;
  const avgY = yields.reduce((s, v) => s + v, 0) / yields.length;
  const annual = Math.round(avgY * 100 * wan);
  const monthly = Math.round(annual / 12);
  const y10 = finiteOrNull(bondYield10y && bondYield10y.yield10y);
  let bondSpreadText = "";
  let bondSpreadShort = "";
  let bondVisual = null;
  let extraRmb = null;
  if (y10 != null && y10 > 0 && avgY > y10) {
    const spread = avgY - y10;
    extraRmb = Math.round(spread * 100 * wan);
    bondSpreadText = `较10年国债(${y10.toFixed(2)}%)息差 +${spread.toFixed(2)}% · 年多领 ¥${extraRmb.toLocaleString("en-US")}`;
    bondSpreadShort = `高于10年国债 +${spread.toFixed(2)}%`;
    bondVisual = {
      equityLabel: `收息组合 ${avgY.toFixed(2)}%`,
      bondLabel: `10年国债 ${y10.toFixed(2)}%`,
      bondYieldText: `${y10.toFixed(2)}%`,
      equityPct: 100,
      bondPct: Math.max(14, Math.min(92, Math.round((y10 / avgY) * 100))),
      extraBadge: `+¥${extraRmb.toLocaleString("en-US")}/年`,
    };
  }
  const heroSubline = extraRmb != null && extraRmb > 0
    ? `月均约 ¥${monthly.toLocaleString("en-US")} · 均息 ${avgY.toFixed(2)}% · 比10年国债多领 +¥${extraRmb.toLocaleString("en-US")}/年`
    : `月均约 ¥${monthly.toLocaleString("en-US")} · 均息 ${avgY.toFixed(2)}%`;
  const monthHits = new Array(12).fill(0);
  for (const r of (Array.isArray(list) ? list : [])) {
    const ms = Array.isArray(r && r.payoutMonths) ? r.payoutMonths : [];
    for (const m of ms) {
      if (m >= 1 && m <= 12) monthHits[m - 1] += 1;
    }
  }
  const maxHit = Math.max(1, ...monthHits);
  const rhythmBars = monthHits.map((cnt, idx) => ({
    month: idx + 1,
    active: cnt > 0,
    heightPct: cnt > 0 ? Math.max(30, Math.round((cnt / maxHit) * 100)) : 16,
  }));
  return {
    annualText: `¥${annual.toLocaleString("en-US")}`,
    monthlyText: `¥${monthly.toLocaleString("en-US")}`,
    avgYieldText: `${avgY.toFixed(2)}%`,
    heroSubline,
    bondExtraText: extraRmb != null && extraRmb > 0 ? `+¥${extraRmb.toLocaleString("en-US")}/年` : "",
    bondSpreadText,
    bondSpreadShort,
    bondVisual,
    rhythmBars,
    monthBars: rhythmBars,
  };
}

function withPrincipalWan(list, wan = 10) {
  const safeWan = Number(wan) > 0 ? Number(wan) : 10;
  return (Array.isArray(list) ? list : []).map((row) => {
    const y = row.historicalYield != null ? row.historicalYield : row.sortYield;
    const annual = y != null && Number.isFinite(y) && y > 0 ? Math.round(y * 100 * safeWan) : null;
    return {
      ...row,
      annualPer10kText: y != null ? formatPrincipalIncome(y, safeWan) : row.annualPer10kText,
      cashShortText: annual != null ? `${safeWan}万约领 ¥${annual.toLocaleString("en-US")}/年` : (row.cashShortText || ""),
    };
  });
}

// 收息选股列表首屏极简瘦身：列表页仅保留左右两列所需字段，彻底省掉 SVG 折线与无标点阵 setData。
function slimAPickRows(list) {
  return (Array.isArray(list) ? list : []).map((r) => ({
    id: r.id,
    rank: r.rank,
    name: r.name,
    codeShort: r.codeShort,
    plainSubline: r.plainSubline || [r.codeShort, r.payoutMonthsTag, r.stabilityNote].filter(Boolean).join(" · "),
    hasUpcomingEx: Boolean(r.hasUpcomingEx),
    actionTag: r.actionTag,
    actionTone: r.actionTone,
    yieldHeroText: r.yieldHeroText,
    cashShortText: r.cashShortText,
    priceText: r.priceText,
    changeText: r.changeText,
    changeTone: r.changeTone,
    historicalYield: r.historicalYield,
    sortYield: r.sortYield,
  }));
}

function extractRecentAnnualDistributions(raw) {
  const hist = Array.isArray(raw && raw.financials && raw.financials.dividendHistory)
    ? raw.financials.dividendHistory
    : [];
  const all = [];
  for (const yr of hist) {
    const dists = Array.isArray(yr && yr.distributions) ? yr.distributions : [];
    for (const d of dists) {
      const exDate = String((d && d.exDividendDate) || "").trim();
      const perTen = finiteOrNull(d && d.perTenSharesRmb);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(exDate) || !(perTen > 0)) continue;
      const stamp = Date.parse(`${exDate}T00:00:00Z`);
      if (!Number.isFinite(stamp)) continue;
      const basis = String((d && d.reportBasis) || "");
      const periodKind = /-12-31$/.test(basis)
        ? "final"
        : (/-06-30$/.test(basis)
          ? "interim"
          : (/-09-30$/.test(basis) ? "q3" : (/-03-31$/.test(basis) ? "q1" : `m${Number(exDate.slice(5, 7))}`)));
      all.push({
        exDate,
        stamp,
        month: Number(exDate.slice(5, 7)),
        periodKind,
        perTen,
        plan: `每10股发¥${perTen.toFixed(2)}`,
      });
    }
  }
  if (!all.length) return [];
  all.sort((a, b) => b.stamp - a.stamp);
  const maxStamp = all[0].stamp;
  const cutoff = maxStamp - 365 * 86400000;
  const byMonth = new Map();
  const seenKind = new Set();
  for (const entry of all) {
    if (entry.stamp < cutoff) break;
    if (seenKind.has(entry.periodKind) || byMonth.has(entry.month)) continue;
    seenKind.add(entry.periodKind);
    byMonth.set(entry.month, entry);
  }
  return [...byMonth.values()].sort((a, b) => a.month - b.month);
}

function cleanUpcomingPlanText(detail, status) {
  const raw = String(detail || "").replace(/\s+/g, "");
  const tenMatch = raw.match(/10派\s*([0-9.]+)\s*元?/);
  if (tenMatch) return `每10股发¥${Number(tenMatch[1]).toFixed(2)}（含税）`;
  const perShare = raw.match(/每股派发现金红利\s*([0-9.]+)\s*元/);
  if (perShare) return `每10股发¥${(Number(perShare[1]) * 10).toFixed(2)}（含税）`;
  const ratioMatch = raw.match(/(?:不低于|不超过|占)[^0-9]{0,8}([0-9]{1,2}(?:\.[0-9]+)?)%/);
  if (ratioMatch) return `拟现金分红比例 ${ratioMatch[1]}%`;
  if (raw.includes("中期")) return "拟实施中期现金分红";
  if (raw.length <= 22 && raw.length > 0) return raw;
  return String(status || "").includes("股东") ? "年度分红方案待除权派息" : "现金分红预案待实施";
}

function cleanUpcomingStatus(status) {
  const s = String(status || "");
  if (s.includes("股东")) return "股东会通过";
  if (s.includes("董事会")) return "董事会预案";
  if (s.includes("预披露")) return "预披露";
  return s.slice(0, 6) || "待实施";
}

function buildADividendCalendar(items, snapshot) {
  const byMonth = new Map();
  for (let m = 1; m <= 12; m += 1) byMonth.set(m, []);
  let multiCount = 0;
  const upcomingRows = [];
  const todayCn = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
  const gmUpcoming = snapshot?.globalMarkets?.calendar?.upcomingDividends || getBundledGlobalMarkets()?.calendar?.upcomingDividends || [];
  for (const u of (Array.isArray(gmUpcoming) ? gmUpcoming : [])) {
    const exDate = String(u.exDividendDate || u.date || "").slice(0, 10);
    const isFutureDated = /^\d{4}-\d{2}-\d{2}$/.test(exDate) && exDate >= todayCn;
    if (String(u.status || "").includes("实施分配") && !isFutureDated && !u.isUpcoming) continue;
    const cleanId = String(u.targetId || u.code || "").replace(/\.(SH|SZ)$/i, "");
    const tenMatch = String(u.detail || "").replace(/\s+/g, "").match(/10派\s*([0-9.]+)\s*元?/);
    const shortPlan = tenMatch ? `每10股发¥${Number(tenMatch[1]).toFixed(2)}` : cleanUpcomingPlanText(u.detail, u.status);
    upcomingRows.push({
      key: u.id || `${cleanId}-${u.date || ""}`,
      id: cleanId,
      name: u.name || cleanId,
      code: formatACode(u.code, cleanId),
      status: isFutureDated ? "即将除息" : cleanUpcomingStatus(u.status),
      planText: cleanUpcomingPlanText(u.detail, u.status),
      shortPlan,
      exDate: isFutureDated ? exDate : "",
      exMd: isFutureDated ? exDate.slice(5, 10) : "",
      noticeShort: isFutureDated ? exDate.slice(5, 10) : (String(u.date || "").slice(5, 10) || "待定"),
      isFutureDated,
    });
    if (upcomingRows.length >= 6) break;
  }
  for (const item of items) {
    const raw = item.raw || {};
    if (raw.assetType === "fund") continue;
    const dists = extractRecentAnnualDistributions(raw);
    if (!dists.length) continue;
    if (dists.length >= 2) multiCount += 1;
    const freqLabel = dists.length >= 3 ? `一年${dists.length}派` : (dists.length === 2 ? "一年2派" : "一年1派");
    const price = finiteOrNull(raw.currentPrice);
    for (const d of dists) {
      const dps = d.perTen / 10;
      const singleYieldPct = price != null && price > 0 ? (dps / price) * 100 : null;
      byMonth.get(d.month).push({
        key: `${item.id}-${d.exDate}`,
        id: item.id,
        name: shortCompanyName(item.name, item.code, 6),
        code: formatACode(item.code, item.id),
        freqLabel,
        isMulti: dists.length >= 2,
        exDate: d.exDate,
        dayNum: String(d.exDate || "").slice(8, 10) || "--",
        monthLabel: `${Number(String(d.exDate || "").slice(5, 7)) || d.month}月`,
        planShort: d.plan || `每10股发¥${d.perTen.toFixed(2)}`,
        dps,
        price,
        singleYieldPct,
      });
    }
  }
  const months = [];
  let coveredMonths = 0;
  for (let m = 1; m <= 12; m += 1) {
    const rows = byMonth.get(m);
    rows.sort((a, b) => (b.singleYieldPct ?? 0) - (a.singleYieldPct ?? 0));
    if (rows.length > 0) coveredMonths += 1;
    months.push({
      month: m,
      label: `${m}月`,
      count: rows.length,
      countText: rows.length ? `${rows.length}只` : "无",
      tone: rows.length >= 4 ? "rich" : (rows.length > 0 ? "has" : "empty"),
    });
  }
  const curMonth = new Date().getMonth() + 1;
  let defaultMonth = curMonth;
  if (!(byMonth.get(defaultMonth) || []).length) {
    const upcoming = months.find((x) => x.month > curMonth && x.count > 0) || months.find((x) => x.count > 0);
    if (upcoming) defaultMonth = upcoming.month;
  }
  const counts12 = months.map((x) => x.count);
  const maxMonthCount = Math.max(1, ...counts12);
  months.forEach((item) => {
    item.barPct = item.count > 0 ? Math.max(16, Math.round((item.count / maxMonthCount) * 100)) : 0;
  });
  const summaryText = `全年 ${coveredMonths} 个派息月 · ${multiCount} 只一年多派`;
  const preferredPeaks = [5, 6, 7, 12]
    .map((m) => months[m - 1])
    .filter((item) => item && item.count > 0);
  const peakMonths = preferredPeaks.length >= 3
    ? preferredPeaks
    : [...months].filter((x) => x.count > 0).sort((a, b) => b.count - a.count).slice(0, 4).sort((a, b) => a.month - b.month);
  return {
    months,
    peakMonths,
    byMonth,
    upcomingRows,
    defaultMonth,
    summaryText,
    chartSrcFor(activeM) {
      return monthDensitySvg(counts12, { activeMonth: activeM });
    },
  };
}

function formatCalendarRows(rows, wan = 10) {
  return (Array.isArray(rows) ? rows : []).map((r) => {
    let cashNote = "";
    if (r.price != null && r.price > 0 && r.dps > 0) {
      const cash = Math.round(((wan * 10000) / r.price) * r.dps);
      cashNote = `投${wan}万单次约领 ¥${cash.toLocaleString("en-US")}`;
    }
    const dpsPlainText = r.dps != null && Number(r.dps) > 0
      ? `每10股发¥${(Number(r.dps) * 10).toFixed(2)}`
      : r.planShort;
    return {
      ...r,
      dpsPlainText,
      cashNote,
    };
  });
}

// 指标条按榜内最大值归一：稳定性满分 100，股息率按榜首那只画满。
function withMetricBars(list, lens) {
  const values = list.map((item) => (lens === "stable5" ? item.stability : item.historicalYield)).filter((value) => value != null);
  const max = lens === "stable5" ? 100 : Math.max(...values, 1e-6);
  return list.map((item) => {
    const value = lens === "stable5" ? item.stability : item.historicalYield;
    return { ...item, metricBar: value != null ? Math.max(4, Math.round((value / max) * 100)) : 0 };
  });
}

// 组合全量 20 只 A 股收息股池（不改动 allItems(snapshot,'a') 的精选样本边界，让「全部20只」「派息月历」「热力图」真正覆盖全部 20 只股票）。
function aFullStockPool(snapshot) {
  const curated = allItems(snapshot, "a");
  const byId = new Map();
  for (const item of curated) {
    if (item && item.id && !(item.raw && item.raw.assetType === "fund")) {
      byId.set(String(item.id), item);
    }
  }
  for (const item of allAShareStockItems(snapshot)) {
    if (item && item.id && !byId.has(String(item.id))) {
      byId.set(String(item.id), item);
    }
  }
  return [...byId.values()];
}

// 前五只展示名字和对应分红指标，其余页签按需懒计算，首屏仅算 5 条。
function buildAModule(snapshot) {
  const items = allItems(snapshot, "a");
  const fullStocks = aFullStockPool(snapshot);
  const fresh = snapshot.actionsFresh !== false;
  const todayCn = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
  const gmUpcoming = snapshot?.globalMarkets?.calendar?.upcomingDividends || getBundledGlobalMarkets()?.calendar?.upcomingDividends || [];
  const upcomingByCode = new Map();
  let upcomingHero = null;
  for (const u of (Array.isArray(gmUpcoming) ? gmUpcoming : [])) {
    const exDate = String(u.exDividendDate || u.date || "").slice(0, 10);
    const isFutureDated = /^\d{4}-\d{2}-\d{2}$/.test(exDate) && exDate >= todayCn;
    if (String(u.status || "").includes("实施分配") && !isFutureDated && !u.isUpcoming) continue;
    const cleanId = String(u.targetId || u.code || "").replace(/\.(SH|SZ)$/i, "");
    const tenMatch = String(u.detail || "").replace(/\s+/g, "").match(/10派\s*([0-9.]+)\s*元?/);
    const shortPlan = tenMatch ? `每10股发¥${Number(tenMatch[1]).toFixed(2)}` : cleanUpcomingPlanText(u.detail, u.status);
    const exMd = isFutureDated ? exDate.slice(5, 10) : "";
    if (cleanId && !upcomingByCode.has(cleanId)) {
      upcomingByCode.set(cleanId, { id: cleanId, name: u.name || cleanId, exMd, shortPlan, isFutureDated });
    }
    if (!upcomingHero || (isFutureDated && !upcomingHero.isFutureDated)) {
      upcomingHero = {
        id: cleanId,
        isFutureDated,
        text: isFutureDated
          ? `近期发钱预告：${u.name || cleanId} ${exMd} 除息 · ${shortPlan}`
          : `近期发钱预告：${u.name || cleanId} · ${shortPlan}`,
      };
    }
  }
  const stableList = withMetricBars(aRankedList(items, "stable5", fresh, upcomingByCode), "stable5");
  let _yieldList = null;
  let _allPack = null;
  let _lowList = null;
  let _fundsPack = null;
  let _calendar = null;
  const ensureAll = () => {
    if (!_allPack) _allPack = aAllModule(fullStocks, fresh, upcomingByCode);
    return _allPack;
  };
  const ensureLowList = () => {
    if (!_lowList) {
      const toneRank = { worth: 0, caution: 1, avoid: 2, settled: 3 };
      _lowList = ensureAll().allList
        .slice()
        .sort((a, b) => (
          ((toneRank[a.actionTone] ?? 3) - (toneRank[b.actionTone] ?? 3))
          || ((b.sortYield ?? -1e9) - (a.sortYield ?? -1e9))
        ))
        .map((row, idx) => ({ ...row, rank: idx + 1 }));
    }
    return _lowList;
  };
  const ensureCalendar = () => {
    if (!_calendar) _calendar = buildADividendCalendar(fullStocks, snapshot);
    return _calendar;
  };
  const A_ETF_PILL_LABELS = {
    "515180": "中证红利",
    "512890": "红利低波",
    "510880": "上证红利",
  };
  const A_ETF_POSITIONING_LITE = {
    "515180": "费率最低 · 适合长持",
    "512890": "低波抗跌 · 回撤更小",
    "510880": "老牌高息 · 央国企为主",
  };
  const A_ETF_FALLBACK_FEE_LITE = {
    "515180": "0.20%",
    "512890": "0.60%",
    "510880": "0.60%",
  };
  const ensureFundSources = () => {
    if (_fundsPack) return _fundsPack;
    const rawFunds = (Array.isArray(snapshot?.aShare?.funds) && snapshot.aShare.funds.length)
      ? snapshot.aShare.funds
      : (getBundled()?.aShare?.funds || []);
    const fundItems = [];
    const seenCodes = new Set();
    for (const f of rawFunds) {
      if (!f || !f.code) continue;
      const cleanId = String(f.code).replace(/\.(SH|SZ)$/i, "");
      if (seenCodes.has(cleanId)) continue;
      seenCodes.add(cleanId);
      fundItems.push({
        id: cleanId,
        market: "a",
        code: f.code,
        name: f.name || f.shortName || "红利ETF",
        badge: "红利ETF",
        raw: { ...f, assetType: "fund" },
      });
    }
    if (!fundItems.length) {
      for (const it of items) {
        if (it && it.raw && it.raw.assetType === "fund") fundItems.push(it);
      }
    }
    const liteViews = fundItems.map((it) => {
      const raw = it.raw || {};
      const cleanId = String(it.id || it.code || "").replace(/\.(SH|SZ)$/i, "");
      const price = finiteOrNull(raw.currentPrice);
      const change = finiteOrNull(raw.changePercent);
      const divYield = finiteOrNull(raw.dividendYield);
      const ret1y = finiteOrNull(raw.return1y);
      const fees = String(raw.expenseRatio || "").match(/\d+(?:\.\d+)?(?=%)/g) || [];
      const feeTotal = fees.reduce((sum, value) => sum + Number(value), 0);
      const feeText = fees.length ? `${feeTotal.toFixed(2)}%` : (A_ETF_FALLBACK_FEE_LITE[cleanId] || "--");
      return {
        id: cleanId,
        pillLabel: A_ETF_PILL_LABELS[cleanId] || raw.shortName || cleanId,
        name: it.name,
        code: cleanId,
        divYieldText: divYield != null && divYield > 0 ? `${divYield.toFixed(2)}%` : "--",
        ret1yText: ret1y != null ? signedPct(ret1y, 1) : "--",
        ret1yTone: ret1y == null ? "flat" : (ret1y >= 0 ? "up" : "down"),
        feeText,
        isLowestFee: cleanId === "515180",
        positioning: A_ETF_POSITIONING_LITE[cleanId] || "红利宽基ETF",
        priceText: price != null ? `¥${price.toFixed(3)}` : "—",
        changeText: change != null ? signedPct(change, 2) : "",
        changeTone: toneOf(change || 0),
      };
    });
    const tabs = liteViews.map((v) => ({
      id: v.id,
      code: v.code,
      label: v.pillLabel,
    }));
    const itemById = new Map(fundItems.map((it) => [String(it.id || it.code || "").replace(/\.(SH|SZ)$/i, ""), it]));
    const fullById = new Map();
    const pointsById = new Map();
    const resolveFullFund = (targetId) => {
      const cleanId = itemById.has(String(targetId || ""))
        ? String(targetId)
        : (fundItems[0] ? String(fundItems[0].id || fundItems[0].code || "").replace(/\.(SH|SZ)$/i, "") : "");
      if (!cleanId) return null;
      if (!fullById.has(cleanId)) {
        const it = itemById.get(cleanId);
        if (!it) return null;
        const { view, dayKPoints, weekKPoints, line1mPoints, line3mPoints, line1yPoints } = aFundView(it, A_ETF_PILL_LABELS[cleanId] || it.raw?.shortName || cleanId);
        fullById.set(cleanId, view);
        pointsById.set(cleanId, { dayKPoints, weekKPoints, line1mPoints, line3mPoints, line1yPoints });
      }
      return fullById.get(cleanId) || null;
    };
    _fundsPack = {
      liteViews,
      tabs,
      itemById,
      resolveFullFund,
      pointsById,
      firstId: fundItems[0] ? String(fundItems[0].id || fundItems[0].code || "").replace(/\.(SH|SZ)$/i, "") : "",
    };
    return _fundsPack;
  };
  const sectorBuckets = [
    { key: "bank", label: "银行金融", re: /银行|金融/u, color: "#133A63", count: 0, yields: [] },
    { key: "util", label: "公用交通", re: /水电|电力|火电|通信|高速|铁路|公用/u, color: "#3B6E9C", count: 0, yields: [] },
    { key: "res", label: "能源材料", re: /煤炭|油气|石油|石化|钢铁|建材|水泥|能源/u, color: "#C89B5E", count: 0, yields: [] },
    { key: "mfg", label: "家电制造", re: /家电|制造|白电/u, color: "#5E8C7A", count: 0, yields: [] },
  ];
  for (const st of fullStocks) {
    const ind = String(st?.raw?.industry || st?.raw?.financials?.industry || "");
    const hit = sectorBuckets.find((b) => b.re.test(ind)) || sectorBuckets[1];
    hit.count += 1;
    const hy = getHistoricalDividendYield(st.raw || {});
    if (hy && hy.yieldPercent > 0) hit.yields.push(hy.yieldPercent);
  }
  const activeSectors = sectorBuckets.filter((b) => b.count > 0).map((b) => {
    const avgY = b.yields.length ? b.yields.reduce((s, v) => s + v, 0) / b.yields.length : null;
    return { ...b, avgY };
  });
  const maxSecYield = Math.max(1, ...activeSectors.map((b) => b.avgY || 0));
  const sectorDonut = activeSectors.length >= 2 ? {
    src: donutSvg(activeSectors.map((b) => ({ value: b.count, color: b.color })), { size: 144, strokeWidth: 20 }),
    centerMain: `${fullStocks.length}只`,
    legend: activeSectors.map((b) => ({
      key: b.key,
      label: b.label,
      countText: `${b.count}只`,
      avgYieldText: b.avgY != null ? `均息 ${b.avgY.toFixed(2)}%` : "",
      yieldBar: b.avgY != null ? Math.max(18, Math.round((b.avgY / maxSecYield) * 100)) : 0,
      color: b.color,
    })),
  } : null;

  const cheapNames = fresh
    ? fullStocks
      .filter((it) => {
        const p = yieldImpliedPlan(it.raw);
        return p && p.zone === "add";
      })
      .map((it) => it.name)
    : [];
  const answerBar = !fresh
    ? "数据待更新 · 暂不展示参考区间"
    : (cheapNames.length
      ? `20 只收息股 · 高息偏便宜 ${cheapNames.length} 只：${cheapNames.slice(0, 3).join("、")}`
      : `${fullStocks.length} 只收息股 · 优选 5 年连续稳分红`);
  const bondYield10y = (snapshot && snapshot.aShare && snapshot.aShare.bondYield10y)
    || (getBundled()?.aShare?.bondYield10y)
    || null;
  const rawFundsEarly = (Array.isArray(snapshot?.aShare?.funds) && snapshot.aShare.funds.length)
    ? snapshot.aShare.funds
    : (getBundled()?.aShare?.funds || []);
  const etfYieldNums = rawFundsEarly.map((f) => finiteOrNull(f && f.dividendYield)).filter((v) => v != null && v > 0);
  const etfTopYieldText = etfYieldNums.length ? `${Math.max(...etfYieldNums).toFixed(2)}%` : "4.39%";
  return {
    answerBar,
    bondYield10y,
    upcomingHero,
    etfTopYieldText,
    sectorDonut,
    stableList,
    get yieldList() {
      if (!_yieldList) _yieldList = withMetricBars(aRankedList(items, "yield5", fresh, upcomingByCode), "yield5");
      return _yieldList;
    },
    get lowList() { return ensureLowList(); },
    get allList() { return ensureAll().allList; },
    get triggerTiles() { return ensureAll().triggerTiles; },
    get calendar() { return ensureCalendar(); },
    get fund() {
      const pack = ensureFundSources();
      return pack.resolveFullFund(pack.firstId);
    },
    get funds() {
      return ensureFundSources().liteViews;
    },
    get fundTabs() {
      return ensureFundSources().tabs;
    },
    getFundById(id) {
      const pack = ensureFundSources();
      return pack.resolveFullFund(id);
    },
    getFundKlinePoints(id, mode = "line3m") {
      const pack = ensureFundSources();
      const targetId = pack.itemById.has(String(id || "")) ? String(id) : pack.firstId;
      if (!targetId) return [];
      pack.resolveFullFund(targetId);
      const pts = pack.pointsById.get(targetId);
      if (!pts) return [];
      if (mode === "weekK") return pts.weekKPoints || [];
      if (mode === "dayK") return pts.dayKPoints || [];
      if (mode === "line1m") return pts.line1mPoints || [];
      if (mode === "line1y") return pts.line1yPoints || [];
      return pts.line3mPoints || pts.line1yPoints || pts.dayKPoints || [];
    },
  };
}

// 「全部」：每只股票（红利 ETF 在下面单独一张卡）现价离参考买入/卖出价多远，
// 到价的排最上面。参考价跟详情页、榜单每行同一个 yieldImpliedPlan。
// 数据过期时现价是旧的，不说「已到」，整条参考价和顶上两格都不显示。
function aAllModule(items, fresh, upcomingByCode = null) {
  const rows = items
    .filter((item) => !(item.raw && item.raw.assetType === "fund"))
    .map((item) => {
      const raw = item.raw || {};
      const historicalYield = getHistoricalDividendYield(raw);
      const stabilityDetail = getDividendStability(raw);
      const stability = stabilityDetail.score != null ? stabilityDetail.score : aShareDividendStability(raw);
      const { verdictBadge, verdictTone, refRangeText, plan, order } = aVerdictFields(raw, stability, fresh);
      const line = aOrderLine(order);
      const price = finiteOrNull(raw.currentPrice);
      const change = finiteOrNull(raw.changePercent);
      const factParts = [];
      if (historicalYield) factParts.push(`股息率 ${historicalYield.yieldPercent.toFixed(2)}%`);
      if (stability != null) factParts.push(`稳定度 ${stability}分`);
      const yPct = historicalYield ? historicalYield.yieldPercent : null;
      const { pos1y, actionTag, actionTone } = computeA1yPosAndAction(raw, plan, yPct, fresh);
      const annualPer10kText = yPct != null ? `投10万年领 ¥${Math.round(yPct * 1000).toLocaleString("en-US")}` : "";
      const cashShortText = yPct != null ? `10万约领 ¥${Math.round(yPct * 1000).toLocaleString("en-US")}/年` : "";
      const yieldHeroText = yPct != null ? `${yPct.toFixed(2)}%` : "—";
      const shortZone = actionTag;
      const hasPricePos = pos1y != null;
      const pricePos = pos1y != null ? pos1y : 50;
      const buyShort = plan ? `¥${plan.addPrice.toFixed(1)}` : "";
      const sellShort = plan ? `¥${plan.trimPrice.toFixed(1)}` : "";
      const rangeCompact = plan ? `¥${plan.addPrice.toFixed(1)}–${plan.trimPrice.toFixed(1)}` : "";
      const recYears = Array.isArray(stabilityDetail.years) ? stabilityDetail.years.length : 0;
      const depth = computeADividendDepth(raw);
      const stableTag = depth.consec >= 6 && stabilityDetail.decreaseCount === 0
        ? `连派${depth.consec}年`
        : (recYears >= 5 && stabilityDetail.decreaseCount === 0
          ? "5年稳派"
          : (depth.consec >= 4 ? `连派${depth.consec}年` : (recYears >= 3 ? `${recYears}年派息` : shortTagFor("a", item.id, item.code, raw.industry))));
      const { stabilityNote, plainSubline, hasUpcomingEx } = buildAStabilityNote(raw, item, depth, stabilityDetail, stability, upcomingByCode);
      const pbVal = finiteOrNull(raw.pb);
      const peVal = finiteOrNull(raw.pe);
      const roeVal = finiteOrNull(raw.financials && raw.financials.roe);
      const payoutVal = finiteOrNull(raw.financials && raw.financials.payoutRatio);
      const dataChips = [];
      if (historicalYield) dataChips.push(`股息 ${historicalYield.yieldPercent.toFixed(2)}%`);
      if (pbVal != null && pbVal > 0) dataChips.push(`市净 ${pbVal.toFixed(2)}倍`);
      else if (peVal != null && peVal > 0) dataChips.push(`市盈率 ${peVal.toFixed(1)}倍`);
      if (payoutVal != null && payoutVal > 0) dataChips.push(`派息率 ${Math.round(payoutVal)}%`);
      else if (roeVal != null && roeVal > 0) dataChips.push(`净资产收益率 ${roeVal.toFixed(1)}%`);
      return {
        order,
        id: item.id,
        name: item.name,
        code: formatACode(item.code, item.id),
        codeShort: String(item.code || item.id || "").replace(/\.(SH|SZ)$/i, ""),
        shortTag: shortTagFor("a", item.id, item.code, raw.industry),
        stableTag,
        stabilityNote,
        plainSubline,
        hasUpcomingEx,
        payoutMonthsTag: depth.payoutMonthsTag,
        payoutMonths: depth.payoutMonths,
        rangeCompact,
        annualPer10kText,
        cashShortText,
        yieldHeroText,
        shortZone,
        actionTag,
        actionTone,
        hasPricePos,
        pricePos,
        buyShort,
        sellShort,
        dataChips,
        factSummary: factParts.join(" · "),
        yearDots: buildDividendDots(raw),
        sortYield: historicalYield ? historicalYield.yieldPercent : null,
        sortStability: stability != null ? Number(stability) : null,
        sortPb: pbVal,
        sortCuts: stabilityDetail.decreaseCount,
        sortChange: change,
        badgeText: item.badge,
        tone: aTone(item.group),
        verdictBadge,
        verdictTone,
        refRangeText,
        priceText: price != null ? money(price, "¥") : "—",
        asOfText: referenceDateText([raw.priceAsOf || raw.asOf]),
        changeText: signedPct(change, 1),
        changeTone: change == null ? "flat" : (change >= 0 ? "up" : "down"),
        hasOrder: Boolean(order),
        orderTone: line ? line.tone : "",
        orderLabel: line ? line.label : "",
        orderValue: line ? line.value : "",
        orderNote: line ? line.note : "",
      };
    })
    .sort((left, right) => compareAOrder(left.order, right.order));
  const orders = rows.map((row) => row.order);
  return {
    allList: rows.map(({ order, ...row }, idx) => ({ ...row, rank: idx + 1 })),
    triggerTiles: orders.some(Boolean) ? countTiles(orders, A_TRIGGERS) : [],
  };
}

// 红利 ETF：大字现价 + 今日涨跌 + 90 日走势线；跟踪指数和年费率（管理费+托管费相加）
// 缩成底下一行小字。
function aFundView(item, pillLabel = "") {
  const raw = item.raw || {};
  const cleanCode = String(item.code || item.id || "").replace(/\.(SH|SZ)$/i, "");
  const price = finiteOrNull(raw.currentPrice);
  const change = finiteOrNull(raw.changePercent);
  const divYield = finiteOrNull(raw.dividendYield);
  const ret1y = finiteOrNull(raw.return1y);
  const fees = String(raw.expenseRatio || "").match(/\d+(?:\.\d+)?(?=%)/g) || [];
  const feeTotal = fees.reduce((sum, value) => sum + Number(value), 0);
  const stats = [
    { label: "跟踪", value: String(raw.trackingIndex || "—").replace(/指数$/, "") },
    { label: "年费率", value: fees.length ? `${feeTotal.toFixed(2)}%` : "—" },
  ];
  const rawKlines = Array.isArray(raw.klines) ? raw.klines : [];
  let hasKline = false;
  let dayKSrc = "";
  let weekKSrc = "";
  let dayKLegend = null;
  let weekKLegend = null;
  let dayKAxis = null;
  let weekKAxis = null;
  let dayKPoints = [];
  let weekKPoints = [];
  if (rawKlines.length >= 8) {
    const fmtF = (v) => `¥${Number(v).toFixed(3)}`;
    const fEndIso = String(raw.priceAsOf || raw.asOf || "");
    dayKSrc = klineSvg(rawKlines, { width: 640, height: 196, maxBars: 40 });
    const dPack = buildKlineInteractive(rawKlines, { width: 640, height: 196, maxBars: 40, endDate: fEndIso, prefix: "¥", digits: 3 });
    if (dPack) {
      dayKAxis = { yTicks: dPack.yTicks, startDate: dPack.startDate, endDate: dPack.endDate };
      dayKPoints = dPack.points;
    }
    const dMeta = computeKlineMeta(rawKlines, 40);
    const wkBars = aggregateWeeklyKlines(rawKlines);
    const useWk = wkBars.length >= 4;
    weekKSrc = useWk
      ? klineSvg(wkBars, { width: 640, height: 196, maxBars: 16 })
      : dayKSrc;
    const wPack = buildKlineInteractive(useWk ? wkBars : rawKlines, { width: 640, height: 196, maxBars: useWk ? 16 : 40, endDate: fEndIso, isWeekly: useWk, prefix: "¥", digits: 3 });
    if (wPack) {
      weekKAxis = { yTicks: wPack.yTicks, startDate: wPack.startDate, endDate: wPack.endDate };
      weekKPoints = wPack.points;
    }
    const wMeta = computeKlineMeta(useWk ? wkBars : rawKlines, 16);
    hasKline = Boolean(dayKSrc);
    dayKLegend = dMeta ? {
      ma5Text: dMeta.ma5 != null ? `5日均线 ${fmtF(dMeta.ma5)}` : "",
      ma20Text: dMeta.ma20 != null ? `20日均线 ${fmtF(dMeta.ma20)}` : "",
      hiLoText: `高 ${fmtF(dMeta.high)} / 低 ${fmtF(dMeta.low)}`,
    } : null;
    weekKLegend = wMeta ? {
      ma5Text: wMeta.ma5 != null ? `5周均线 ${fmtF(wMeta.ma5)}` : "",
      ma20Text: wMeta.ma20 != null ? `20周均线 ${fmtF(wMeta.ma20)}` : "",
      hiLoText: `高 ${fmtF(wMeta.high)} / 低 ${fmtF(wMeta.low)}`,
    } : null;
  }
  const A_ETF_POSITIONING = {
    "515180": "费率最低 · 适合长持",
    "512890": "低波抗跌 · 回撤更小",
    "510880": "老牌高息 · 央国企为主",
  };
  const A_ETF_FALLBACK_FEE = {
    "515180": "0.20%",
    "512890": "0.60%",
    "510880": "0.60%",
  };
  const badgeText = divYield != null && divYield > 0
    ? `年息 ${divYield.toFixed(2)}%`
    : (ret1y != null ? `近1年 ${signedPct(ret1y, 1)}` : (fees.length ? `费率 ${feeTotal.toFixed(2)}%` : (item.badge || "红利ETF")));
  const feeText = fees.length ? `${feeTotal.toFixed(2)}%` : (A_ETF_FALLBACK_FEE[cleanCode] || "--");
  const rawHist = Array.isArray(raw.history) && raw.history.length >= 2
    ? raw.history
    : rawKlines.map((k) => (Array.isArray(k) ? k[3] : (k && k.close)));
  const fEndIsoTrend = String(raw.priceAsOf || raw.asOf || "");
  const buildAFundTrend = (sliceCount, pLabel) => {
    const sliced = sliceCount > 0 ? rawHist.slice(-sliceCount) : rawHist;
    return buildSectionTrendChart(sliced, {
      width: 640,
      height: 220,
      prefix: "¥",
      digits: 3,
      endDate: fEndIsoTrend,
      periodLabel: pLabel,
    });
  };
  const t1m = buildAFundTrend(22, "近1月");
  const t3m = buildAFundTrend(63, "近3月");
  const t1y = buildAFundTrend(252, "近1年");
  const view = {
    id: cleanCode || item.id,
    pillLabel: pillLabel || cleanCode,
    name: item.name,
    code: cleanCode,
    badgeText,
    divYieldNum: divYield,
    divYieldText: divYield != null && divYield > 0 ? `${divYield.toFixed(2)}%` : "--",
    ret1yText: ret1y != null ? signedPct(ret1y, 1) : "--",
    ret1yTone: ret1y == null ? "flat" : (ret1y >= 0 ? "up" : "down"),
    feeText,
    isLowestFee: cleanCode === "515180",
    positioning: A_ETF_POSITIONING[cleanCode] || "红利宽基ETF",
    priceText: price != null ? `¥${price.toFixed(3)}` : "—",
    asOfText: referenceDateText([raw.priceAsOf || raw.asOf]),
    changeText: change != null ? signedPct(change, 2) : "",
    changeTone: toneOf(change || 0),
    stats,
    hasKline,
    dayKSrc,
    weekKSrc,
    dayKLegend,
    weekKLegend,
    dayKAxis,
    weekKAxis,
    trend1m: t1m ? t1m.chartView : null,
    trend3m: t3m ? t3m.chartView : null,
    trend1y: t1y ? t1y.chartView : null,
    ...historySpark(item, A_FUND_SPARK_SIZE),
  };
  return {
    view,
    dayKPoints,
    weekKPoints,
    line1mPoints: t1m ? t1m.touchPoints : [],
    line3mPoints: t3m ? t3m.touchPoints : [],
    line1yPoints: t1y ? t1y.touchPoints : [],
  };
}

// 黄金周期胶囊：1月 / 3月(默认) / 全部
const GOLD_PERIODS = [
  { id: "month", label: "1月", fullLabel: "近1月", months: 1 },
  { id: "quarter", label: "3月", fullLabel: "近3月", months: 3 },
  { id: "all", label: "全部", fullLabel: "全部" },
];

function goldTone(zoneTone) {
  if (zoneTone === "good") return "worth";
  if (zoneTone === "bad") return "avoid";
  return "caution";
}

function goldRangeText(range, digits) {
  const low = Number(range?.low);
  const high = Number(range?.high);
  if (!Number.isFinite(low) && !Number.isFinite(high)) return "";
  if (Number.isFinite(low) && Number.isFinite(high) && low !== high) {
    return `${low.toFixed(digits)}–${high.toFixed(digits)}`;
  }
  const value = Number.isFinite(low) ? low : high;
  return Number.isFinite(value) ? value.toFixed(digits) : "";
}

// 观察区间条：风险下沿、观察低位、观察上沿三个研究价位和现价画在同一根轴上，
// 现价落在哪一段一眼可见——取代原来两张价位卡 + 一句「现价 X，仍在观察低位」。
function goldLadder(price, watch, upper, risk, digits) {
  const current = finiteOrNull(price);
  const watchLow = finiteOrNull(watch?.low ?? watch?.high);
  const watchHigh = finiteOrNull(watch?.high ?? watch?.low);
  const upperLow = finiteOrNull(upper?.low ?? upper?.high);
  const upperHigh = finiteOrNull(upper?.high ?? upper?.low);
  const riskLow = finiteOrNull(risk?.low ?? risk?.high);
  if (current == null || watchLow == null || upperLow == null) return null;
  const points = [current, watchLow, watchHigh, upperLow, upperHigh, riskLow].filter((value) => value != null);
  const min = Math.min(...points);
  const max = Math.max(...points);
  const pad = (max - min) * 0.06 || 1;
  const lo = min - pad;
  const span = max + pad - lo;
  const at = (value) => Math.round(((value - lo) / span) * 1000) / 10;
  const priceLeft = at(current);
  // 每格底下一句现价离这条线多远（再跌/再涨几%、现价在内、已到），口径以现价为底。
  const notes = goldLevelNotes(current, watchLow, watchHigh, upperLow, riskLow);
  const note = (key) => ({ note: notes[key] ? notes[key].text : "", noteTone: notes[key] ? notes[key].tone : "" });
  return {
    watchLeft: at(watchLow),
    watchWidth: Math.max(1.5, at(watchHigh) - at(watchLow)),
    upperLeft: at(upperLow),
    upperWidth: Math.max(1.5, at(upperHigh) - at(upperLow)),
    hasRisk: riskLow != null,
    riskLeft: riskLow != null ? at(riskLow) : 0,
    priceLeft,
    priceLabelLeft: Math.max(12, Math.min(88, priceLeft)),
    priceText: current.toFixed(digits),
    tiles: [
      { key: "risk", label: "风险下沿", value: riskLow != null ? riskLow.toFixed(digits) : "—", ...note("risk") },
      { key: "watch", label: "观察低位", value: goldRangeText(watch, digits) || "—", ...note("watch") },
      { key: "upper", label: "观察上沿", value: goldRangeText(upper, digits) || "—", ...note("upper") },
    ],
  };
}

function slimUsAllRows(rows) {
  return (Array.isArray(rows) ? rows : []).map((r) => ({
    id: r.id,
    name: r.name,
    code: r.code,
    verdictBadge: r.verdictBadge,
    shortVerdict: r.shortVerdict,
    verdictTone: r.verdictTone,
    rowSubPrefix: r.rowSubPrefix,
    hasSpark: Boolean(r.hasSpark),
    sparkSrc: r.sparkSrc || "",
    priceText: r.priceText,
    changeText: r.changeText,
    changeTone: r.changeTone,
  }));
}

function slimAFundForMode(fund, mode = "line3m") {
  if (!fund || typeof fund !== "object") return null;
  const activeMode = (!mode || mode === "line") ? "line3m" : mode;
  const isDay = activeMode === "dayK";
  const isWeek = activeMode === "weekK";
  const isKlineMode = isDay || isWeek;
  let activeTrend = null;
  if (!isKlineMode) {
    if (activeMode === "line1m") activeTrend = fund.trend1m || fund.trend3m || fund.trend1y || null;
    else if (activeMode === "line1y") activeTrend = fund.trend1y || fund.trend3m || fund.trend1m || null;
    else activeTrend = fund.trend3m || fund.trend1y || fund.trend1m || null;
  }
  const { trend1m: _t1, trend3m: _t3, trend1y: _t1y, ...base } = fund;
  return {
    ...base,
    isKlineMode,
    activeTrend,
    dayKSrc: isDay ? (fund.dayKSrc || "") : "",
    weekKSrc: isWeek ? (fund.weekKSrc || "") : "",
    sparkSrc: (!isKlineMode && !activeTrend) ? (fund.sparkSrc || "") : "",
    dayKAxis: isDay ? (fund.dayKAxis || null) : null,
    weekKAxis: isWeek ? (fund.weekKAxis || null) : null,
    dayKLegend: isDay ? (fund.dayKLegend || null) : null,
    weekKLegend: isWeek ? (fund.weekKLegend || null) : null,
  };
}

// 黄金走势图：统一极简渐变面积走势图（trendAreaSvg / buildTrendInteractive）+ 触摸查价。
function goldLineChart(history, digits, source, prefix = "", fullLabel = "") {
  const built = buildSectionTrendChart(history, {
    width: 640,
    height: 220,
    prefix,
    digits,
    periodLabel: fullLabel,
  });
  if (!built) return null;
  const { chartView, touchPoints } = built;
  const rangePos = chartView.rangePos;
  const rangeMood = rangePos <= 25 ? "靠近区间低位" : (rangePos >= 75 ? "靠近区间高位" : "处于区间中段");
  const rangeTone = rangePos <= 25 ? "cool" : (rangePos >= 75 ? "warn" : "flat");
  const posLabel = rangePos <= 25 ? "区间偏低" : (rangePos >= 75 ? "区间偏高" : "区间居中");
  return {
    ...chartView,
    source,
    posLabel,
    rangeMood,
    rangeTone,
    touchPoints,
  };
}

function goldPeriodCharts(series, digits, prefix = "") {
  const chartsByPeriod = {};
  const last = series.rows[series.rows.length - 1];
  if (!last) return { chartsByPeriod, periods: [] };
  const periods = GOLD_PERIODS.filter((period) => {
    let rows = series.rows;
    if (period.months) {
      const cutoff = new Date(`${last.date}T00:00:00Z`);
      const endDay = cutoff.getUTCDate();
      cutoff.setUTCMonth(cutoff.getUTCMonth() - period.months, 1);
      const monthDays = new Date(Date.UTC(cutoff.getUTCFullYear(), cutoff.getUTCMonth() + 1, 0)).getUTCDate();
      cutoff.setUTCDate(Math.min(endDay, monthDays));
      const firstDay = cutoff.toISOString().slice(0, 10);
      rows = rows.filter((row) => row.date >= firstDay);
    }
    const chart = goldLineChart(rows, digits, series.source, prefix, period.fullLabel || period.label);
    if (!chart) return false;
    chartsByPeriod[period.id] = chart;
    return true;
  }).map(({ id, label }) => ({ id, label }));
  return { chartsByPeriod, periods };
}

function plainGoldZone(zoneLabel, fresh, pctRank = null, macroCautious = false) {
  if (!fresh) return "数据待更新";
  const z = String(zoneLabel || "");
  if (z === "仍在观察低位" || z.includes("低位")) return macroCautious ? "低位观察" : "偏低关注区";
  if (z === "进入观察上沿") return "偏高分批区";
  if (z === "触及风险下沿" || z.includes("风险下沿")) return "触及警戒位";
  if (pctRank != null && Number.isFinite(pctRank) && pctRank <= 25) return macroCautious ? "低位观察" : "近半年偏低区";
  if (pctRank != null && Number.isFinite(pctRank) && pctRank >= 78) return "近半年偏高区";
  return "中性观察区";
}

function buildGoldModule(snapshot) {
  const gold = snapshot.gold || {};
  const answer = gold.answer || {};
  const freshGold = snapshot.actionsFresh !== false && gold.actionsFresh !== false;
  const plan = goldPlanView(answer.pricePlan);
  const international = gold.quotes?.international || {};
  const domestic = domesticGoldClose(snapshot) || {};

  const intlSeriesAll = historicalGoldSeries(snapshot, "international");
  const domSeriesAll = historicalGoldSeries(snapshot, "domestic");
  const computeRangePos = (rows, curPrice) => {
    const vals = (rows || []).map((r) => finiteOrNull(r.close)).filter((v) => v != null && v > 0);
    const p = finiteOrNull(curPrice);
    if (vals.length < 10 || p == null) return null;
    const lo = Math.min(...vals);
    const hi = Math.max(...vals);
    return hi > lo ? Math.max(0, Math.min(100, Math.round(((p - lo) / (hi - lo)) * 100))) : 50;
  };
  const intlPct180 = computeRangePos(intlSeriesAll.rows, international.price) ?? finiteOrNull(international.percentile180);
  const domPct90 = computeRangePos(domSeriesAll.rows, domestic.price) ?? finiteOrNull(domestic.percentile30);

  const intlZone = goldZoneForPrice(international.price, plan.internationalWatch, plan.internationalUpper, plan.internationalRisk);
  const cnyZone = goldZoneForPrice(domestic.price, plan.domesticWatch, plan.domesticUpper, plan.domesticRisk);
  const intlWatchText = freshGold && plan.internationalWatch ? `关注区间 $${goldRangeText(plan.internationalWatch, 0)}` : "";
  const domWatchText = freshGold && plan.domesticWatch ? `关注区间 ¥${goldRangeText(plan.domesticWatch, 0)}/克` : "";

  const intlChange = finiteOrNull(international.changePercent);
  const domChange = finiteOrNull(domestic.changePercent);
  const domPriceNum = finiteOrNull(domestic.price);
  const rawShuibei = gold.quotes?.shuibei || null;
  const rawBrandRetail = gold.quotes?.brandRetail || null;
  const shuibeiSpread = finiteOrNull(rawShuibei && rawShuibei.spreadOverSge) ?? 12;
  const shuibeiBase = finiteOrNull(rawShuibei && rawShuibei.price)
    ?? ((domPriceNum != null && domPriceNum > 0) ? Math.round(domPriceNum + shuibeiSpread) : null);
  const brandRetail = finiteOrNull(rawBrandRetail && rawBrandRetail.price)
    ?? ((domPriceNum != null && domPriceNum > 0)
      ? (domPriceNum >= 755 && domPriceNum <= 775 ? 1071 : Math.round(domPriceNum * 1.398))
      : null);
  const shuibeiSavePerGram = finiteOrNull(rawBrandRetail && rawBrandRetail.savePerGram)
    ?? ((brandRetail != null && shuibeiBase != null)
      ? Math.max(0, Math.round(brandRetail - shuibeiBase))
      : 293);
  const topGoldMacro = finiteOrNull(answer.score);
  const rawDomMacro = finiteOrNull(answer.scores?.domestic?.score);
  const domMacroScore = topGoldMacro != null && rawDomMacro != null
    ? Math.min(topGoldMacro, rawDomMacro)
    : (rawDomMacro ?? topGoldMacro);
  const intlMacroScore = finiteOrNull(answer.scores?.international?.score ?? answer.score);
  const answerActionStr = String(answer.action || "");
  const domMacroCautious = (domMacroScore != null && domMacroScore < 55) || /等待|观望/.test(answerActionStr);
  const intlMacroCautious = (intlMacroScore != null && intlMacroScore < 55) || /等待|观望/.test(answerActionStr);
  const intlBadge = plainGoldZone(intlZone.label, freshGold && Boolean(plan.internationalWatch), intlPct180, intlMacroCautious);
  const domBadge = plainGoldZone(cnyZone.label, freshGold && Boolean(plan.domesticWatch), domPct90, domMacroCautious);
  const domVerdictTone = freshGold && plan.domesticWatch
    ? (domBadge === "低位观察" ? "caution" : (domBadge.includes("偏低") ? "worth" : goldTone(cnyZone.tone)))
    : "settled";
  const intlVerdictTone = freshGold && plan.internationalWatch
    ? (intlBadge === "低位观察" ? "caution" : (intlBadge.includes("偏低") ? "worth" : goldTone(intlZone.tone)))
    : "settled";
  const domAsOfText = referenceDateText([domestic.asOf], "收盘");
  const domShortAsOf = domestic.asOf ? String(domestic.asOf).slice(5, 10) : "";
  const domChangeText = domChange != null ? signedPct(domChange, 2) : "";
  const domChangeTone = domChange == null ? "flat" : (domChange >= 0 ? "up" : "down");
  const quotes = [
    {
      id: "cny",
      label: "国内上海金",
      shortLabel: "上海金",
      prefix: "¥",
      shortUnit: "/克",
      code: "上金所",
      priceText: hasNumber(domestic.price) ? Number(domestic.price).toFixed(2) : "待更新",
      unit: "元/克",
      asOfText: domAsOfText,
      shortAsOf: domShortAsOf,
      changeText: domChangeText,
      changeTone: domChangeTone,
      verdictBadge: domBadge,
      verdictTone: domVerdictTone,
      watchRangeText: domWatchText,
    },
    {
      id: "usd",
      label: "国际金价",
      shortLabel: "国际金",
      prefix: "$",
      shortUnit: "/盎司",
      code: "纽约期金",
      priceText: hasNumber(international.price)
        ? Math.round(Number(international.price)).toLocaleString("en-US")
        : "待更新",
      unit: "美元/盎司",
      asOfText: referenceDateText([international.asOf]),
      shortAsOf: international.asOf ? String(international.asOf).slice(5, 10) : "",
      changeText: intlChange != null ? signedPct(intlChange, 2) : "",
      changeTone: intlChange == null ? "flat" : (intlChange >= 0 ? "up" : "down"),
      verdictBadge: intlBadge,
      verdictTone: intlVerdictTone,
      watchRangeText: intlWatchText,
    },
    {
      id: "shuibei",
      label: "深圳水贝金",
      shortLabel: "水贝金",
      prefix: "¥",
      shortUnit: "/克",
      code: "深圳水贝",
      sourceTag: "批发参考",
      priceText: shuibeiBase != null ? String(Math.round(shuibeiBase)) : "待更新",
      unit: "元/克",
      asOfText: domAsOfText,
      shortAsOf: domShortAsOf,
      changeText: domChangeText,
      changeTone: domChangeTone,
      verdictBadge: domBadge,
      verdictTone: domVerdictTone,
      watchRangeText: domWatchText,
    },
  ];

  const buildGoldThermo = (curPrice, watch, upper, risk, pctRank, prefix, unitShort, digits, periodWord, asOfStr = "", macroScore = null) => {
    const p = finiteOrNull(curPrice);
    if (p == null) return null;
    if (!freshGold || !watch || !upper) {
      if (pctRank == null) return null;
      const md = String(asOfStr || "").slice(5, 10);
      return {
        verdictTitle: `${periodWord}第 ${pctRank}% 历史分位${md ? `（按 ${md} 收盘）` : ""}`,
        verdictTone: "settled",
        dotPct: Math.max(6, Math.min(94, Math.round(pctRank))),
        pctBadgeText: `${periodWord}第${pctRank}%分位`,
        shortPctText: `收盘 ${prefix}${p.toFixed(digits)} · ${periodWord}第${pctRank}%分位`,
        subText: `最新收盘 ${prefix}${p.toFixed(digits)}${unitShort} · 休市期间展示客观历史分位`,
        leftNote: "低位可分批",
        midNote: "中位宜定投",
        rightNote: "高位慎追涨",
        lowRange: "",
        highRange: "",
      };
    }
    const wLo = finiteOrNull(watch.low ?? watch.high);
    const wHi = finiteOrNull(watch.high ?? watch.low);
    const uLo = finiteOrNull(upper.low ?? upper.high);
    const uHi = finiteOrNull(upper.high ?? upper.low);
    const rLo = finiteOrNull(risk?.low ?? risk?.high);
    const macroCautious = (macroScore != null && macroScore < 55) || /等待|观望/.test(answerActionStr);
    let verdictTitle = "处于中间观望区 · 不急追高";
    let verdictTone = "caution";
    if (rLo != null && p <= rLo) {
      verdictTitle = "跌破支撑位 · 先多看少动";
      verdictTone = "avoid";
    } else if (wHi != null && p <= wHi) {
      verdictTitle = macroCautious ? "处于低位观察区 · 等待企稳" : "处于便宜区 · 可分批关注";
      verdictTone = macroCautious ? "caution" : "worth";
    } else if (uLo != null && p >= uLo) {
      verdictTitle = "处于偏贵区 · 注意分批止盈";
      verdictTone = "avoid";
    } else if (pctRank != null && pctRank <= 25) {
      verdictTitle = wHi != null ? `处于近期回调低位 · 接近关注线 ${prefix}${wHi.toFixed(digits)}` : "处于近期回调低位 · 可留意";
      verdictTone = macroCautious ? "caution" : "worth";
    } else {
      verdictTitle = wHi != null ? `处于中间观望区 · 等回调至 ${prefix}${wHi.toFixed(digits)} 以下` : "处于中间观望区 · 不急追高";
      verdictTone = "caution";
    }
    // 标尺圆点线性严格对齐展示的历史分位（如第9%分位即落在9%位置），缺分位时按低吸~偏贵区间线性映射
    let gaugePct = 50;
    if (pctRank != null && Number.isFinite(pctRank)) {
      gaugePct = Math.max(6, Math.min(94, Math.round(pctRank)));
    } else if (wLo != null && uHi != null && uHi > wLo) {
      gaugePct = Math.max(6, Math.min(94, Math.round(((p - wLo) / (uHi - wLo)) * 100)));
    }
    const lowRange = goldRangeText(watch, digits);
    const highRange = goldRangeText(upper, digits);
    return {
      verdictTitle,
      verdictTone,
      dotPct: gaugePct,
      pctBadgeText: pctRank != null ? `${periodWord}第${pctRank}%分位` : `现价 ${prefix}${p.toFixed(digits)}`,
      shortPctText: pctRank != null ? `现价 ${prefix}${p.toFixed(digits)} · ${periodWord}第${pctRank}%分位` : `现价 ${prefix}${p.toFixed(digits)}`,
      subText: `现价 ${prefix}${p.toFixed(digits)}${unitShort}${pctRank != null ? ` · ${periodWord}第 ${pctRank}% 分位` : ""}`,
      leftNote: wHi != null ? `低位可分批 ≤${prefix}${wHi.toFixed(digits)}` : "低位可分批",
      midNote: "中位宜定投",
      rightNote: uLo != null ? `高位慎追涨 ≥${prefix}${uLo.toFixed(digits)}` : "高位慎追涨",
      lowRange,
      highRange,
    };
  };

  const buildGoldActionCard = (curPrice, watch, upper, risk, pctRank, prefix, unitShort, digits, macroScore = null) => {
    const p = finiteOrNull(curPrice);
    const steps = [
      { key: "buy", label: "分批买入" },
      { key: "hold", label: "持有观察" },
      { key: "sell", label: "分批止盈" },
    ];
    if (!freshGold || p == null || !watch || !upper) {
      return {
        activeKey: "hold",
        activeTone: "settled",
        statusLabel: "持有观察",
        shortTip: "休市期间暂观望，待最新收盘同步后再决策",
        steps,
        headline: "当前建议：持有观察 · 休市或报价待刷新",
        emptyRule: "待最新交易日收盘区间同步后再分批布局，不盲目追单",
        holderRule: "已有仓位继续持有，参考下方历史收盘位置观察",
      };
    }
    const wLo = finiteOrNull(watch.low ?? watch.high);
    const wHi = finiteOrNull(watch.high ?? watch.low);
    const uLo = finiteOrNull(upper.low ?? upper.high);
    const rLo = finiteOrNull(risk?.low ?? risk?.high);
    const lowRange = goldRangeText(watch, digits);
    const highRange = goldRangeText(upper, digits);
    const pText = `${prefix}${p.toFixed(digits)}`;
    const rText = rLo != null ? `${prefix}${rLo.toFixed(digits)}${unitShort}` : "下方支撑位";
    const uText = uLo != null ? `${prefix}${uLo.toFixed(digits)}${unitShort}` : "上方偏贵区";
    const wHiText = wHi != null ? `${prefix}${wHi.toFixed(digits)}${unitShort}` : "低吸区";

    let activeKey = "hold";
    let activeTone = "caution";
    let statusLabel = "持有观察";
    let shortTip = prefix === "¥"
      ? "中位宜定投 · 不急追涨，优先银行积存金或黄金ETF"
      : "中位宜定投 · 不急追涨，回调再分批布局";
    let headline = "当前建议：持有观察 · 暂不追高一把买";
    let emptyRule = `等跌进 ${prefix}${lowRange}${unitShort} 再分批买（现价 ${pText}，别追高）`;
    let holderRule = `守住 ${rText} 继续拿；涨到 ${uText} 以上再分批卖`;

    if (uLo != null && p >= uLo) {
      activeKey = "sell";
      activeTone = "avoid";
      statusLabel = "分批止盈";
      shortTip = "高位慎追涨 · 勿追高，已有仓位可分批止盈";
      headline = "当前建议：分批止盈 · 已进偏贵区勿追买";
      emptyRule = `现价偏高先别买，耐心等回落至 ${wHiText} 附近再看`;
      holderRule = `已进 ${prefix}${highRange}${unitShort} 止盈区，可分批卖 1/3 锁利`;
    } else if (rLo != null && p <= rLo) {
      activeKey = "hold";
      activeTone = "avoid";
      statusLabel = "先看企稳";
      shortTip = "触及下方支撑 · 先看企稳，勿急抄底";
      headline = "当前建议：先看企稳 · 已触及下方警戒位";
      emptyRule = `短线跌破 ${rText} 先别急接飞刀，等止跌企稳再分批`;
      holderRule = `触及警戒线 ${rText}，重仓者控仓位、轻仓者观望`;
    } else if ((wHi != null && p <= wHi) || (wLo != null && p <= wLo)) {
      if ((macroScore != null && macroScore < 55) || /等待|观望/.test(answerActionStr)) {
        activeKey = "hold";
        activeTone = "caution";
        statusLabel = "低位观察";
        shortTip = prefix === "¥"
          ? "低位偏弱 · 等待企稳再分批，优先积存金/黄金ETF省工费"
          : "低位偏弱 · 宏观承压，小步观察等企稳";
        headline = "当前建议：低位观察 · 价处低位但宏观偏弱";
        emptyRule = `价格已进 ${prefix}${lowRange}${unitShort} 低位，但综合评分 ${Math.round(macroScore)} 分偏弱，宜小步试探勿重仓`;
        holderRule = `低位区无需恐慌清仓，守住 ${rText} 观察宏观拐点`;
      } else {
        activeKey = "buy";
        activeTone = "worth";
        statusLabel = "分批买入";
        shortTip = prefix === "¥"
          ? "低位可分批 · 优先银行积存金/黄金ETF，避开金店工费"
          : "低位可分批 · 可分批配置黄金ETF (GLD/IAU)";
        headline = "当前建议：分批买入 · 已进入低吸观察区";
        emptyRule = `已在 ${prefix}${lowRange}${unitShort} 低吸区，分 2–3 批买（选积存金/ETF）`;
        holderRule = `低位区无需恐慌卖出，守住 ${rText} 安心持有`;
      }
    } else if (wHi != null && p > wHi) {
      const gapPct = ((p - wHi) / p) * 100;
      if (gapPct <= 2.0 || (pctRank != null && pctRank <= 25)) {
        headline = `当前建议：持有观察 · 距低吸区仅差 ${gapPct.toFixed(1)}%`;
        shortTip = prefix === "¥"
          ? "近低位区 · 中位宜定投，回调可分批买积存金/ETF"
          : `近低位区 · 距低位仅差 ${gapPct.toFixed(1)}%，中位宜定投`;
      }
    }

    return {
      activeKey,
      activeTone,
      statusLabel,
      shortTip,
      steps,
      headline,
      emptyRule,
      holderRule,
      channelTip: prefix === "¥"
        ? "省钱渠道：买银行积存金 / 黄金ETF（紧贴沪金价，避开金店百元工费）"
        : "配置渠道：美股账户可看黄金ETF（GLD / IAU），免实物保管溢价",
    };
  };

  const goldKlinesRaw = (gold && gold.klines) || (getBundled()?.gold?.klines) || {};
  const buildGoldKPack = (rawK, prefix, digits, endIso = "") => {
    if (!Array.isArray(rawK) || rawK.length < 8) return {};
    const fmt = (v) => `${prefix}${Number(v).toFixed(digits)}`;
    const dSrc = klineSvg(rawK, { width: 640, height: 196, maxBars: 42 });
    const dPack = buildKlineInteractive(rawK, { width: 640, height: 196, maxBars: 42, endDate: endIso, prefix, digits });
    const dAxis = dPack ? { yTicks: dPack.yTicks, startDate: dPack.startDate, endDate: dPack.endDate } : null;
    const dPoints = dPack ? dPack.points : [];
    const dMeta = computeKlineMeta(rawK, 42);
    let _wkPack = null;
    const ensureWeekPack = () => {
      if (_wkPack) return _wkPack;
      const wk = aggregateWeeklyKlines(rawK);
      const useWk = wk.length >= 4;
      const wSrc = useWk ? klineSvg(wk, { width: 640, height: 196, maxBars: 17 }) : dSrc;
      const wPack = buildKlineInteractive(useWk ? wk : rawK, { width: 640, height: 196, maxBars: useWk ? 17 : 42, endDate: endIso, isWeekly: useWk, prefix, digits });
      const wMeta = computeKlineMeta(useWk ? wk : rawK, 17);
      _wkPack = {
        wSrc,
        wAxis: wPack ? { yTicks: wPack.yTicks, startDate: wPack.startDate, endDate: wPack.endDate } : dAxis,
        wPoints: wPack ? wPack.points : dPoints,
        wLegend: wMeta ? {
          ma5Text: wMeta.ma5 != null ? `5周均线 ${fmt(wMeta.ma5)}` : "",
          ma20Text: wMeta.ma20 != null ? `20周均线 ${fmt(wMeta.ma20)}` : "",
          hiLoText: `高 ${fmt(wMeta.high)} / 低 ${fmt(wMeta.low)}`,
        } : null,
      };
      return _wkPack;
    };
    return defineLazyGetters({
      hasKline: Boolean(dSrc),
      klineDailySrc: dSrc,
      klineDailyAxis: dAxis,
      getKlinePoints: (mode) => (mode === "weekK" ? ensureWeekPack().wPoints : dPoints),
      klineDailyLegend: dMeta ? {
        ma5Text: dMeta.ma5 != null ? `5日均线 ${fmt(dMeta.ma5)}` : "",
        ma20Text: dMeta.ma20 != null ? `20日均线 ${fmt(dMeta.ma20)}` : "",
        hiLoText: `高 ${fmt(dMeta.high)} / 低 ${fmt(dMeta.low)}`,
      } : null,
    }, {
      klineWeeklySrc: () => ensureWeekPack().wSrc,
      klineWeeklyAxis: () => ensureWeekPack().wAxis,
      klineWeeklyLegend: () => ensureWeekPack().wLegend,
    });
  };

  const attachGoldKPack = (target, pack) => {
    if (!pack || !pack.hasKline) return target;
    target.hasKline = true;
    target.klineDailySrc = pack.klineDailySrc;
    target.klineDailyAxis = pack.klineDailyAxis;
    target.klineDailyLegend = pack.klineDailyLegend;
    target.getKlinePoints = pack.getKlinePoints;
    return defineLazyGetters(target, {
      klineWeeklySrc: () => pack.klineWeeklySrc,
      klineWeeklyAxis: () => pack.klineWeeklyAxis,
      klineWeeklyLegend: () => pack.klineWeeklyLegend,
    });
  };

  const shiftGoldRange = (rng, delta) => {
    if (!rng || typeof rng !== "object") return rng;
    const out = { ...rng };
    if (finiteOrNull(out.low) != null) out.low = Number((Number(out.low) + delta).toFixed(2));
    if (finiteOrNull(out.high) != null) out.high = Number((Number(out.high) + delta).toFixed(2));
    return out;
  };
  const shuibeiSeriesAll = {
    ...domSeriesAll,
    rows: (domSeriesAll.rows || []).map((row) => {
      const c = finiteOrNull(row && row.close);
      return c != null ? { ...row, close: Number((c + shuibeiSpread).toFixed(2)) } : row;
    }),
  };
  const shuibeiRawKlines = Array.isArray(goldKlinesRaw.domestic)
    ? goldKlinesRaw.domestic.map((bar) => (
      Array.isArray(bar) && bar.length >= 4
        ? [
          Number((Number(bar[0]) + shuibeiSpread).toFixed(2)),
          Number((Number(bar[1]) + shuibeiSpread).toFixed(2)),
          Number((Number(bar[2]) + shuibeiSpread).toFixed(2)),
          Number((Number(bar[3]) + shuibeiSpread).toFixed(2)),
          ...bar.slice(4),
        ]
        : bar
    ))
    : [];
  const domKPack = buildGoldKPack(goldKlinesRaw.domestic, "¥", 1, domestic.asOf || snapshot.updatedAt);
  const shuibeiKPack = buildGoldKPack(shuibeiRawKlines, "¥", 1, domestic.asOf || snapshot.updatedAt);
  const intlKPack = buildGoldKPack(goldKlinesRaw.international, "$", 0, international.asOf || snapshot.updatedAt);
  const domCharts = goldPeriodCharts(domSeriesAll, 1, "¥");
  const shuibeiCharts = goldPeriodCharts(shuibeiSeriesAll, 1, "¥");
  const intlCharts = goldPeriodCharts(intlSeriesAll, 0, "$");
  const cnyActionCard = buildGoldActionCard(domestic.price, plan.domesticWatch, plan.domesticUpper, plan.domesticRisk, domPct90, "¥", "/克", 0, domMacroScore);
  const cnyThermo = buildGoldThermo(domestic.price, plan.domesticWatch, plan.domesticUpper, plan.domesticRisk, domPct90, "¥", "/克", 0, "近3月", domestic.asOf, domMacroScore);
  const cnyLadder = goldLadder(domestic.price, plan.domesticWatch, plan.domesticUpper, plan.domesticRisk, 1);
  const sbWatch = shiftGoldRange(plan.domesticWatch, shuibeiSpread);
  const sbUpper = shiftGoldRange(plan.domesticUpper, shuibeiSpread);
  const sbRisk = shiftGoldRange(plan.domesticRisk, shuibeiSpread);
  const sbPriceForCalc = shuibeiBase != null ? shuibeiBase : (domPriceNum != null ? domPriceNum + shuibeiSpread : null);
  const shuibeiThermo = buildGoldThermo(sbPriceForCalc, sbWatch, sbUpper, sbRisk, domPct90, "¥", "/克", 0, "近3月", domestic.asOf, domMacroScore);
  const shuibeiLadder = goldLadder(sbPriceForCalc, sbWatch, sbUpper, sbRisk, 1);
  const shuibeiActionCard = {
    ...buildGoldActionCard(sbPriceForCalc, sbWatch, sbUpper, sbRisk, domPct90, "¥", "/克", 0, domMacroScore),
    shortTip: `上金所+¥${Math.round(shuibeiSpread)}参考 · 素圈工费约¥10–20/克 · 按克计价防一口价`,
  };

  const perCurrency = {
    cny: attachGoldKPack({
      currencyLabel: "上海金 · 元/克",
      zoneLabel: domBadge,
      zoneTone: domVerdictTone,
      actionCard: cnyActionCard,
      thermometer: cnyThermo,
      ladder: cnyLadder,
      ...domCharts,
      chartNote: "人民币金收盘资料待核验",
    }, domKPack),
    usd: attachGoldKPack({
      currencyLabel: "国际金 · 美元/盎司",
      zoneLabel: intlBadge,
      zoneTone: intlVerdictTone,
      actionCard: buildGoldActionCard(international.price, plan.internationalWatch, plan.internationalUpper, plan.internationalRisk, intlPct180, "$", "/盎司", 0, intlMacroScore),
      thermometer: buildGoldThermo(international.price, plan.internationalWatch, plan.internationalUpper, plan.internationalRisk, intlPct180, "$", "/盎司", 0, "近半年", international.asOf, intlMacroScore),
      ladder: goldLadder(international.price, plan.internationalWatch, plan.internationalUpper, plan.internationalRisk, 0),
      ...intlCharts,
      chartNote: "国际金收盘资料不足",
    }, intlKPack),
    shuibei: attachGoldKPack({
      currencyLabel: "深圳水贝 · 元/克",
      zoneLabel: domBadge,
      zoneTone: domVerdictTone,
      actionCard: shuibeiActionCard,
      thermometer: shuibeiThermo || cnyThermo,
      peerCompare: {
        label: "较品牌金店",
        valueText: `省约 ¥${shuibeiSavePerGram}/克`,
        ctaText: "",
      },
      ladder: shuibeiLadder || cnyLadder,
      ...shuibeiCharts,
      chartNote: "人民币金收盘资料待核验",
    }, shuibeiKPack),
  };

  const fxPrice = finiteOrNull(gold.quotes?.usdCny?.price);
  const etf = gold.quotes?.etf || {};
  const etfPrice = finiteOrNull(etf.price);
  const etfChange = finiteOrNull(etf.changePercent);
  const convertedGram = (hasNumber(international.price) && fxPrice != null && fxPrice > 0)
    ? (Number(international.price) * fxPrice) / 31.1034768
    : null;
  const rawIndicatorsEarly = Array.isArray(gold.indicators) ? gold.indicators : [];
  const silverQuoteEarly = gold.quotes?.silver || (getBundled()?.gold?.quotes?.silver) || null;
  const silverUsdEarly = finiteOrNull(silverQuoteEarly && silverQuoteEarly.price);
  const indGsrEarly = rawIndicatorsEarly.find((x) => x && x.id === "goldSilverRatio");
  const gsrEarlyVal = indGsrEarly && hasNumber(indGsrEarly.value)
    ? Number(indGsrEarly.value)
    : (hasNumber(international.price) && silverUsdEarly != null && silverUsdEarly > 0 ? Number((Number(international.price) / silverUsdEarly).toFixed(1)) : null);
  const spreadDiff = (convertedGram != null && domPriceNum != null && convertedGram > 0) ? (domPriceNum - convertedGram) : null;
  const compareTiles = [
    convertedGram != null ? {
      key: "conv",
      label: "国际金折算",
      value: `¥${convertedGram.toFixed(1)}/克`,
      sub: `实时汇率 ${fxPrice.toFixed(2)}`,
    } : null,
    spreadDiff != null ? {
      key: "spread",
      label: "国内折溢价",
      value: spreadDiff <= 0 ? `便宜 ¥${Math.abs(spreadDiff).toFixed(1)}/克` : `高出 ¥${spreadDiff.toFixed(1)}/克`,
      sub: `上海金 ¥${domPriceNum.toFixed(1)}/克`,
    } : (domPriceNum != null ? {
      key: "sge",
      label: "上海金收盘",
      value: `¥${domPriceNum.toFixed(2)}/克`,
      sub: domestic.asOf ? `${String(domestic.asOf).slice(5)} 收盘` : "上金所",
    } : null),
    domPriceNum != null ? {
      key: "bar10",
      label: "10克标准金条",
      value: `约 ¥${Math.round(domPriceNum * 10).toLocaleString("en-US")}`,
      sub: `100克约 ¥${(domPriceNum / 100).toFixed(2)}万`,
    } : null,
    gsrEarlyVal != null && gsrEarlyVal > 0 ? {
      key: "gsr",
      label: "白银与金银比",
      value: `${gsrEarlyVal.toFixed(1)}倍`,
      sub: silverUsdEarly != null ? `白银 $${silverUsdEarly.toFixed(1)} · 均值70倍` : "历史均值 65–75倍",
    } : (etfPrice != null ? {
      key: "gld",
      label: "美股黄金ETF",
      value: `$${etfPrice.toFixed(1)}`,
      sub: etfChange != null ? `单日 ${signedPct(etfChange, 1)}` : "GLD基准",
    } : null),
  ].filter(Boolean);

  let spreadBadge = "";
  if (convertedGram != null && domPriceNum != null && convertedGram > 0) {
    const diff = domPriceNum - convertedGram;
    const diffPct = (diff / convertedGram) * 100;
    spreadBadge = `上海金较国际折算 ${diff >= 0 ? "+" : "-"}¥${Math.abs(diff).toFixed(1)}/克（${signedPct(diffPct, 2)}）`;
  }
  const intlRows = intlSeriesAll.rows || [];
  const domRows = domSeriesAll.rows || [];
  const buildReturnPillsForSeries = (rows, tailLabel) => {
    const closes = (rows || []).map((r) => finiteOrNull(r.close)).filter((v) => v != null && v > 0);
    const pills = [];
    if (closes.length >= 6) {
      const lastC = closes[closes.length - 1];
      for (const [days, label] of [[5, "近5日"], [20, "近20日"], [60, "近60日"], [closes.length, tailLabel]]) {
        if (closes.length >= days && days >= 5) {
          const baseC = closes[closes.length - days];
          if (baseC > 0) {
            const pct = ((lastC - baseC) / baseC) * 100;
            pills.push({ label, valueText: signedPct(pct, 1), tone: pct > 0.05 ? "up" : (pct < -0.05 ? "down" : "flat") });
          }
        }
      }
    }
    return pills;
  };
  const cnyReturnPills = buildReturnPillsForSeries(domRows, "近3月");
  const usdReturnPills = buildReturnPillsForSeries(intlRows, "近半年");
  const returnPills = cnyReturnPills.length ? cnyReturnPills : usdReturnPills;

  const goldGauge = null;

  const answerBar = !freshGold
    ? "数据待更新 · 暂不展示黄金参考区间"
    : `国际金当前处于${intlBadge}${intlWatchText ? ` · ${intlWatchText}` : ""}`;

  const rawIndicators = Array.isArray(gold.indicators) ? gold.indicators : [];
  const findInd = (id) => rawIndicators.find((x) => x && x.id === id);
  const macroItems = [];
  const indReal = findInd("realYield");
  if (indReal && hasNumber(indReal.value)) {
    const rv = Number(indReal.value);
    macroItems.push({
      key: "realYield",
      label: "美债实际利率",
      valueText: `${rv.toFixed(2)}%`,
      barPct: Math.max(12, Math.min(96, Math.round(((rv + 0.5) / 4.0) * 100))),
      note: rv >= 2.0 ? "利率高位" : "温和区间",
    });
  }
  const indInf = findInd("breakeven");
  if (indInf && hasNumber(indInf.value)) {
    const bv = Number(indInf.value);
    macroItems.push({
      key: "breakeven",
      label: "10年通胀预期",
      valueText: `${bv.toFixed(2)}%`,
      barPct: Math.max(14, Math.min(96, Math.round((bv / 3.5) * 100))),
      note: "抗通胀锚",
    });
  }
  const indDxy = findInd("dollar");
  if (indDxy && hasNumber(indDxy.value)) {
    const dv = Number(indDxy.value);
    const chg20 = finiteOrNull(indDxy.change20);
    macroItems.push({
      key: "dollar",
      label: "广义美元指数",
      valueText: dv.toFixed(1),
      barPct: Math.max(15, Math.min(96, Math.round(((dv - 95) / 40) * 100))),
      note: chg20 != null ? `20日${signedPct(chg20, 1)}` : "反向锚点",
    });
  }
  const indPos = findInd("positioning");
  if (indPos && hasNumber(indPos.value)) {
    const pv = Number(indPos.value);
    macroItems.push({
      key: "positioning",
      label: "国际大资金多仓",
      valueText: `${pv.toFixed(0)}%`,
      barPct: Math.max(10, Math.min(96, Math.round(pv * 1.6))),
      note: pv >= 42 ? "多头拥挤" : "仓位健康",
    });
  }
  const silverQuote = gold.quotes?.silver || (getBundled()?.gold?.quotes?.silver) || null;
  const silverUsd = finiteOrNull(silverQuote && silverQuote.price);
  const indGsr = findInd("goldSilverRatio");
  const gsrVal = indGsr && hasNumber(indGsr.value)
    ? Number(indGsr.value)
    : (hasNumber(international.price) && silverUsd != null && silverUsd > 0 ? Number((Number(international.price) / silverUsd).toFixed(1)) : null);
  if (gsrVal != null && gsrVal > 0) {
    macroItems.push({
      key: "goldSilverRatio",
      label: "金银比",
      valueText: `${gsrVal.toFixed(1)}倍`,
      barPct: Math.max(16, Math.min(96, Math.round(((gsrVal - 45) / 55) * 100))),
      note: silverUsd != null ? `白银 $${silverUsd.toFixed(1)}` : "金银比价",
    });
  }
  if (convertedGram != null && domPriceNum != null && convertedGram > 0) {
    const diff = domPriceNum - convertedGram;
    const diffPct = (diff / convertedGram) * 100;
    macroItems.push({
      key: "sgeSpread",
      label: "境内外价差",
      valueText: `${diff >= 0 ? "+" : "-"}¥${Math.abs(diff).toFixed(1)}`,
      barPct: Math.max(14, Math.min(94, Math.round(50 + diffPct * 12))),
      note: `折溢 ${signedPct(diffPct, 1)}`,
    });
  }

  const buildForceBarsForCurrency = (posPct, periodWord, isCny) => {
    const bars = [];
    if (posPct != null) {
      const posBull = posPct <= 35;
      const posBear = posPct >= 78;
      bars.push({
        key: "pos",
        label: "价格高低",
        detail: posBull ? `${periodWord}第 ${posPct}% 偏低位` : (posBear ? `${periodWord}第 ${posPct}% 偏高位` : `${periodWord}第 ${posPct}% 中间位`),
        tag: posBull ? "偏利好" : (posBear ? "偏施压" : "中性"),
        tone: posBull ? "worth" : (posBear ? "avoid" : "caution"),
        barPct: Math.max(12, Math.min(95, posPct)),
      });
    }
    if (indReal && hasNumber(indReal.value)) {
      const rv = Number(indReal.value);
      const rateBear = rv >= 2.0;
      const rateBull = rv <= 1.35;
      bars.push({
        key: "rate",
        label: "利息成本",
        detail: rateBear ? `美债实息 ${rv.toFixed(2)}% 偏高` : (rateBull ? `美债实息 ${rv.toFixed(2)}% 偏低` : `美债实息 ${rv.toFixed(2)}% 温和`),
        tag: rateBull ? "偏利好" : (rateBear ? "偏施压" : "中性"),
        tone: rateBull ? "worth" : (rateBear ? "avoid" : "caution"),
        barPct: Math.max(16, Math.min(94, Math.round(((rv + 0.3) / 3.6) * 100))),
      });
    }
    if (isCny && convertedGram != null && domPriceNum != null && convertedGram > 0) {
      const diff = domPriceNum - convertedGram;
      const premBull = diff <= 1.5;
      const premBear = diff >= 10;
      bars.push({
        key: "spread",
        label: "国内折溢价",
        detail: diff <= 0
          ? `国内较国际便宜 ¥${Math.abs(diff).toFixed(1)}/克`
          : `国内较国际高 ¥${diff.toFixed(1)}/克`,
        tag: premBull ? "买着划算" : (premBear ? "溢价偏高" : "价差正常"),
        tone: premBull ? "worth" : (premBear ? "avoid" : "caution"),
        barPct: Math.max(16, Math.min(92, Math.round(50 + ((diff / convertedGram) * 100) * 12))),
      });
    } else if (indDxy && hasNumber(indDxy.value)) {
      const dv = Number(indDxy.value);
      const chg20 = finiteOrNull(indDxy.change20) || 0;
      const usdBull = chg20 <= -0.8;
      const usdBear = chg20 >= 1.0;
      bars.push({
        key: "usd",
        label: "美元强弱",
        detail: `美元指数 ${dv.toFixed(1)}（20日${signedPct(chg20, 1)}）`,
        tag: usdBull ? "偏利好" : (usdBear ? "偏施压" : "中性"),
        tone: usdBull ? "worth" : (usdBear ? "avoid" : "caution"),
        barPct: Math.max(16, Math.min(92, Math.round(((dv - 95) / 40) * 100))),
      });
    }
    return bars;
  };
  perCurrency.cny.forceBars = buildForceBarsForCurrency(domPct90, "近3月", true);
  perCurrency.usd.forceBars = buildForceBarsForCurrency(intlPct180, "近半年", false);
  perCurrency.shuibei.forceBars = perCurrency.cny.forceBars;
  perCurrency.cny.returnPills = cnyReturnPills;
  perCurrency.usd.returnPills = usdReturnPills;
  perCurrency.shuibei.returnPills = cnyReturnPills;
  const forceBars = perCurrency.cny.forceBars;

  const etf518 = gold.quotes?.etf518880 || gold.quotes?.cnEtf || gold.quotes?.domesticEtf || (getBundled()?.gold?.quotes?.etf518880) || null;
  const etf518Price = finiteOrNull(etf518 && (etf518.price ?? etf518.currentPrice));
  const etf518Chg = finiteOrNull(etf518 && etf518.changePercent);
  const parityCard = (convertedGram != null || spreadDiff != null || etf518Price != null || gsrVal != null) ? {
    convertedLabel: "国际折算",
    convertedValue: convertedGram != null ? `¥${convertedGram.toFixed(1)}/克` : "—",
    convertedSub: fxPrice != null ? `汇率 ${fxPrice.toFixed(2)}` : "",
    spreadLabel: spreadDiff != null && spreadDiff < 0 ? "国内折价" : "国内溢价",
    spreadValue: spreadDiff != null ? `${spreadDiff >= 0 ? "+" : "-"}¥${Math.abs(spreadDiff).toFixed(1)}/克` : "—",
    spreadTone: spreadDiff == null ? "flat" : (spreadDiff > 0.05 ? "up" : (spreadDiff < -0.05 ? "down" : "flat")),
    etfLabel: "黄金ETF (518880)",
    etfValue: etf518Price != null && etf518Price > 0 ? `¥${etf518Price.toFixed(3)}` : "华安黄金ETF",
    etfSub: etf518Price != null && etf518Price > 0
      ? (etf518Chg != null ? `单日 ${signedPct(etf518Chg, 2)}` : "场内紧贴沪金")
      : "场内紧贴沪金 · 免工费",
    etfTone: etf518Chg == null ? "flat" : (etf518Chg > 0.05 ? "up" : (etf518Chg < -0.05 ? "down" : "flat")),
    silverLabel: "白银 / 金银比",
    silverValue: gsrVal != null && gsrVal > 0 ? `${gsrVal.toFixed(1)}倍` : (silverUsd != null ? `$${silverUsd.toFixed(2)}` : "—"),
    silverSub: silverUsd != null ? `白银 $${silverUsd.toFixed(2)}/盎司` : "历史均值 65–75倍",
  } : null;

  return { answerBar, quotes, perCurrency, parityLine: "", parityCard, compareTiles, macroItems, forceBars, spreadBadge, returnPills, goldGauge };
}

// 币种/周期切换只在这几个预计算好的结构里挑数据，不重新访问快照或重算——
// 和 resolveHkExitSelection 同一个思路。
function resolveGoldView(goldModule, currency, periodId) {
  if (!goldModule) {
    return {
      badgeText: "", zoneTone: "caution", currencyLabel: "", periods: [], period: periodId,
      chart: null, chartNote: "", ladder: null, thermometer: null, actionCard: null,
      activeQuote: null, peerQuote: null, peerCompare: null,
    };
  }
  const activeKey = goldModule.perCurrency[currency]
    ? currency
    : (goldModule.perCurrency.cny ? "cny" : "usd");
  const cur = goldModule.perCurrency[activeKey];
  const periodOk = cur.periods.some((item) => item.id === periodId);
  const activePeriod = periodOk ? periodId : (cur.periods.some((p) => p.id === "quarter") ? "quarter" : (cur.periods[0] ? cur.periods[0].id : periodId));
  const rawChart = cur.chartsByPeriod[activePeriod] || null;
  const chartPoints = rawChart && Array.isArray(rawChart.touchPoints) ? rawChart.touchPoints : [];
  let chart = null;
  if (rawChart) {
    const { touchPoints: _tp, ...slimChart } = rawChart;
    chart = slimChart;
  }
  const qList = Array.isArray(goldModule.quotes) ? goldModule.quotes : [];
  const activeQuote = qList.find((q) => q.id === activeKey) || qList[0] || null;
  const peerQuote = activeKey === "cny"
    ? (qList.find((q) => q.id === "usd") || null)
    : (activeKey === "usd" ? (qList.find((q) => q.id === "cny") || null) : null);
  const peerCompare = activeKey === "shuibei" ? (cur.peerCompare || null) : null;
  return {
    badgeText: cur.zoneLabel,
    zoneTone: cur.zoneTone,
    currencyLabel: cur.currencyLabel,
    activeQuote,
    peerQuote,
    peerCompare,
    periods: cur.periods,
    period: activePeriod,
    chart,
    chartPoints,
    hasKline: Boolean(cur.hasKline),
    klineDailySrc: cur.klineDailySrc || "",
    klineWeeklySrc: cur.klineWeeklySrc || "",
    klineDailyAxis: cur.klineDailyAxis || null,
    klineWeeklyAxis: cur.klineWeeklyAxis || null,
    klineDailyPoints: typeof cur.getKlinePoints === "function" ? cur.getKlinePoints("dayK") : [],
    klineWeeklyPoints: typeof cur.getKlinePoints === "function" ? cur.getKlinePoints("weekK") : [],
    klineDailyLegend: cur.klineDailyLegend || null,
    klineWeeklyLegend: cur.klineWeeklyLegend || null,
    chartNote: chart ? "" : cur.chartNote,
    ladder: cur.ladder,
    thermometer: cur.thermometer || null,
    actionCard: cur.actionCard || null,
    forceBars: cur.forceBars || goldModule.forceBars || [],
    returnPills: cur.returnPills || goldModule.returnPills || [],
  };
}

// 持仓表中文名优先：能识别中文简称直接写「苹果」「美国运通」「腾讯控股」，代码单独放右侧蓝色胶囊。
const HAS_HAN = /[\u4e00-\u9fa5]/u;
function guruHoldingName(holding) {
  if (!holding) return holdingLabel(holding);
  const suffix = instrumentSuffix(holding.putCall);
  const shortZh = tickerShortZh(holding.ticker, holding.issuer || holding.name);
  if (shortZh && (HAS_HAN.test(shortZh) || shortZh.toUpperCase() !== String(holding.ticker || "").trim().toUpperCase())) {
    return `${shortZh}${suffix}`;
  }
  const byName = tickerShortZh(holding.issuer || holding.name || "");
  if (byName && HAS_HAN.test(byName)) return `${byName}${suffix}`;
  return holdingLabel(holding);
}

// 「机构持仓」跟随原型的「共同方向/机构持仓」两个视图，数据全部来自
// smartMoneyItems（今日答案同一份 profiles）和 buildGuruTrend（未来持仓
// 趋势同一份季度加减仓聚合），不新起一套计算。
const SECTION_STOCK_ALIAS_RULES = [
  { market: "us", id: "TSM", pattern: /\bTSMC?\b|TAIWAN\s+SEMICONDUCTOR|台积电/i },
  { market: "us", id: "NFLX", pattern: /\bNFLX\b|NETFLIX|奈飞/i },
  { market: "us", id: "GOOGL", pattern: /\bGOOG[L]?\b|ALPHABET|谷歌/i },
  { market: "us", id: "AAPL", pattern: /\bAAPL\b|APPLE\s+INC|苹果/i },
  { market: "us", id: "MSFT", pattern: /\bMSFT\b|MICROSOFT|微软/i },
  { market: "us", id: "AMZN", pattern: /\bAMZN\b|AMAZON\.?COM|亚马逊/i },
  { market: "us", id: "NVDA", pattern: /\bNVDA\b|NVIDIA|英伟达/i },
  { market: "us", id: "META", pattern: /\bMETA\b|META\s+PLATFORMS/i },
  { market: "us", id: "TSLA", pattern: /\bTSLA\b|TESLA|特斯拉/i },
  { market: "us", id: "BRK.B", pattern: /\bBRK\.?[AB]\b|BERKSHIRE\s+HATHAWAY|伯克希尔/i },
  { market: "us", id: "JPM", pattern: /\bJPM\b|JPMORGAN\s+CHASE|摩根大通/i },
  { market: "a", id: "600941", pattern: /\b600941\b|\b0941\b|CHINA\s+MOBILE|中国移动/i },
  { market: "a", id: "600036", pattern: /\b600036\b|\b3968\b|CHINA\s+MERCHANTS\s+BANK|招商银行/i },
  { market: "guru-stock", id: "0700.HK", pattern: /\b0?700\b|TENCENT\s+HOLDINGS|腾讯控股/i, exclude: /MUSIC|音乐|\bTME\b/i },
  { market: "guru-stock", id: "BABA", pattern: /\bBABA\b|\b9988\b|ALIBABA|阿里巴巴/i },
  { market: "guru-stock", id: "PDD", pattern: /\bPDD\b|PINDUODUO|PDD\s+HOLDINGS|拼多多/i },
  { market: "guru-stock", id: "MU", pattern: /\bMU\b|MICRON\s+TECH|美光科技/i },
  { market: "guru-stock", id: "BAC", pattern: /\bBAC\b|BANK\s+OF\s+AMER|美国银行/i },
  { market: "guru-stock", id: "300750.SZ", pattern: /\b300750\b|\bCATL\b|CONTEMPORARY\s+AMPEREX|宁德时代/i },
  { market: "guru-stock", id: "2318.HK", pattern: /\b2318\b|PING\s*AN\s+INSUR|中国平安/i },
  { market: "guru-stock", id: "AXP", pattern: /\bAXP\b|AMERICAN\s+EXPRESS|美国运通/i },
  { market: "guru-stock", id: "KO", pattern: /\bKO\b|COCA[\s-]*COLA|可口可乐/i },
  { market: "guru-stock", id: "600519.SH", pattern: /\b600519\b|KWEICHOW\s+MOUTAI|MOUTAI|贵州茅台/i },
  { market: "guru-stock", id: "0981.HK", pattern: /\b0?981\b|\b688981\b|\bSMIC\b|SEMICONDUCTOR\s+MANUFACTURING\s+INT|中芯国际/i },
  { market: "guru-stock", id: "3690.HK", pattern: /\b3690\b|MEITUAN|美团/i },
];

const SECTION_HK_ENGLISH_ALIASES = [
  [/ZHONGJI\s+INNOLIGHT/i, "中际旭创"],
  [/DONGSHAN\s+PRES?ISION/i, "东山精密"],
  [/LUXSHARE/i, "立讯精密"],
  [/NEXCHIP/i, "晶合集成"],
  [/THREE[\s-]*CIRCLE/i, "三环集团"],
];

function buildStockLinkResolver(snapshot) {
  const usSet = new Set(((snapshot && snapshot.us && snapshot.us.stocks) || []).map((s) => String(s.symbol || "").toUpperCase()));
  for (const sl of (snapshot && snapshot.us && snapshot.us.sleeveQuotes) || []) {
    if (sl && sl.symbol) usSet.add(String(sl.symbol).toUpperCase());
  }
  const usNameMap = new Map();
  for (const sym of usSet) {
    const zh = tickerShortZh(sym, sym);
    if (zh) usNameMap.set(zh, sym);
  }
  if (usSet.has("GOOGL")) usNameMap.set("谷歌", "GOOGL");
  const aCodeSet = new Set();
  const aNameMap = new Map();
  for (const q of (snapshot && snapshot.aShare && snapshot.aShare.quotes) || []) {
    const clean = String((q && q.code) || "").replace(/\.(SH|SZ)$/i, "").toUpperCase();
    if (!clean) continue;
    aCodeSet.add(clean);
    if (q.name) aNameMap.set(String(q.name).trim(), clean);
  }
  for (const f of (snapshot && snapshot.aShare && snapshot.aShare.funds) || []) {
    const clean = String((f && f.code) || "").replace(/\.(SH|SZ)$/i, "").toUpperCase();
    if (clean) aCodeSet.add(clean);
  }
  const hkCodeMap = new Map();
  const hkNameMap = new Map();
  for (const hk of allItems(snapshot, "hk") || []) {
    if (!hk || !hk.id) continue;
    const idStr = String(hk.id).trim();
    const rawC = String(hk.code || hk.id || "").trim().toUpperCase().replace(/\.HK$/i, "");
    const noZero = rawC.replace(/^0+/, "");
    if (rawC) hkCodeMap.set(rawC, idStr);
    if (noZero && /^\d+$/.test(noZero)) hkCodeMap.set(noZero, idStr);
    const fullNm = String(hk.name || "").trim();
    const shortNm = shortCompanyName(fullNm, fullNm, 12).trim();
    if (fullNm && fullNm.length >= 2) hkNameMap.set(fullNm.toUpperCase(), idStr);
    if (shortNm && shortNm.length >= 2) hkNameMap.set(shortNm.toUpperCase(), idStr);
  }
  return (rawTicker, displayName) => {
    const rawStr = String(rawTicker || "").trim();
    const sym = rawStr.toUpperCase().replace(/\.(SH|SZ|US)$/i, "");
    if (sym && usSet.has(sym)) return { linkMarket: "us", linkId: sym };
    if (sym === "GOOG" && usSet.has("GOOGL")) return { linkMarket: "us", linkId: "GOOGL" };
    if (sym === "SPY" || sym === "IVV") {
      if (usSet.has("VOO")) return { linkMarket: "us", linkId: "VOO" };
    }
    if (sym && aCodeSet.has(sym)) return { linkMarket: "a", linkId: sym };
    const cleanDisp = String(displayName || "").replace(/（.*?）|\(.*?\)|看跌|看涨/g, "").trim();
    if (cleanDisp && usNameMap.has(cleanDisp)) return { linkMarket: "us", linkId: usNameMap.get(cleanDisp) };
    if (cleanDisp && aNameMap.has(cleanDisp)) return { linkMarket: "a", linkId: aNameMap.get(cleanDisp) };
    const gqHit = findGuruQuote(snapshot, rawTicker, cleanDisp || displayName);
    if (gqHit && gqHit.key) return { linkMarket: "guru-stock", linkId: gqHit.key };

    const probe = `${rawStr} ${cleanDisp}`.trim();
    for (const rule of SECTION_STOCK_ALIAS_RULES) {
      if (rule.exclude && rule.exclude.test(probe)) continue;
      if (!rule.pattern.test(probe)) continue;
      if (rule.market === "us" && usSet.has(rule.id)) return { linkMarket: "us", linkId: rule.id };
      if (rule.market === "a" && aCodeSet.has(rule.id)) return { linkMarket: "a", linkId: rule.id };
      if (rule.market === "guru-stock") {
        const aliasGq = findGuruQuote(snapshot, rule.id, "");
        if (aliasGq && aliasGq.key) return { linkMarket: "guru-stock", linkId: aliasGq.key };
      }
    }

    const hkCodeCand = rawStr.toUpperCase().replace(/\.HK$/i, "");
    const hkNoZero = hkCodeCand.replace(/^0+/, "");
    if ((/\.HK$/i.test(rawStr) || /^\d{4,5}$/.test(hkCodeCand)) && hkNoZero) {
      const hkId = hkCodeMap.get(hkCodeCand) || hkCodeMap.get(hkNoZero);
      if (hkId) return { linkMarket: "hk", linkId: hkId };
    }
    if (cleanDisp && cleanDisp.length >= 2) {
      const hkByNm = hkNameMap.get(cleanDisp.toUpperCase());
      if (hkByNm) return { linkMarket: "hk", linkId: hkByNm };
    }
    for (const [pat, zhTarget] of SECTION_HK_ENGLISH_ALIASES) {
      if (pat.test(probe)) {
        const hkByAlias = hkNameMap.get(zhTarget.toUpperCase());
        if (hkByAlias) return { linkMarket: "hk", linkId: hkByAlias };
      }
    }
    return { linkMarket: "", linkId: "" };
  };
}

function guruTrendRow(row, resolveLink) {
  const allEntries = [...row.adders, ...row.cutters];
  const counts = { up: 0, new: 0, down: 0, exit: 0 };
  for (const entry of allEntries) counts[entry.type] += 1;
  let badge = [["up", "增持"], ["new", "新进"], ["down", "减持"], ["exit", "清仓"]]
    .filter(([type]) => counts[type] > 0)
    .map(([type, label]) => `${counts[type]}家${label}`)
    .join(" · ");
  if (allEntries.length === 1 && allEntries[0].who) {
    const actMap = { up: "增持", new: "新进", down: "减持", exit: "清仓" };
    const person = shortGuruPersonName(allEntries[0].who);
    if (person && person !== allEntries[0].id) {
      badge = `${person} · ${actMap[allEntries[0].type] || "调仓"}`;
    }
  }
  const tone = row.adders.length && row.cutters.length ? "caution" : (row.adders.length ? "worth" : "avoid");
  const label = tickerShortZh(row.symbol || row.name, row.issuer) || tickerZhLabel(row.name || row.symbol, row.issuer) || "待更新";
  const rawSym = String(row.symbol || "").trim().toUpperCase();
  const code = /^[A-Z0-9]{1,6}(\.[A-Z]{1,2})?$/.test(rawSym) && label.toUpperCase() !== rawSym && !label.includes(rawSym) ? rawSym : "";
  const link = typeof resolveLink === "function" ? resolveLink(rawSym, label) : { linkMarket: "", linkId: "" };
  const addTotal = row.adders.length;
  const cutTotal = row.cutters.length;
  const moveSum = Math.max(1, addTotal + cutTotal);
  const addWidth = Math.round((addTotal / moveSum) * 100);
  const cutWidth = 100 - addWidth;
  return { key: row.symbol || row.name, label, code, tone, badge, addWidth, cutWidth, ...link };
}

function guruTrendRowsFrom(trend, resolveLink) {
  if (!trend) return [];
  if (Array.isArray(trend.notableMoves) && trend.notableMoves.length) {
    return trend.notableMoves.map((r) => guruTrendRow(r, resolveLink));
  }
  const picked = [
    ...(trend.consensusAdds || []).slice(0, 2),
    ...(trend.split || []).slice(0, 1),
    ...(trend.consensusCuts || []).slice(0, 2),
  ];
  const rows = picked.length ? picked : [...(trend.adds || []).slice(0, 3), ...(trend.cuts || []).slice(0, 3)];
  return rows.map((r) => guruTrendRow(r, resolveLink));
}

function hasAdjacentGuruReports(investor) {
  const match = /^(\d{4})-(03-31|06-30|09-30|12-31)$/.exec(investor?.reportDate || "");
  if (!match) return false;
  const [, year, quarterEnd] = match;
  if (quarterEnd === "03-31") return investor.previousReportDate === `${Number(year) - 1}-12-31`;
  const previousQuarterEnd = { "06-30": "03-31", "09-30": "06-30", "12-31": "09-30" }[quarterEnd];
  return investor.previousReportDate === `${year}-${previousQuarterEnd}`;
}

// 报告期"2026-06-30" → "26年2季"，8 期历史挤在一条横向图表里，完整日期放不下；
// 「26Q2」是行内缩写，读者不认。
function guruQuarterLabel(reportDate) {
  const match = /^(\d{4})-(\d{2})-\d{2}$/.exec(String(reportDate || ""));
  if (!match) return reportDate || "待更新";
  const quarter = Math.ceil(Number(match[2]) / 3);
  return `${match[1].slice(2)}年${quarter}季`;
}

// 机构持仓规模用"亿/万亿"这类中文财经媒体惯用单位，不是原始美元/人民币数字。
function guruFundSizeText(value, currency) {
  if (!Number.isFinite(Number(value))) return "暂缺";
  const amount = Number(value);
  const trim = (text) => String(text).replace(/\.0$/, "");
  if (Math.abs(amount) >= 1e12) return `${currency}${trim((amount / 1e12).toFixed(2))}万亿`;
  if (Math.abs(amount) >= 1e9) return `${currency}${Math.round(amount / 1e8).toLocaleString("en-US")}亿`;
  if (Math.abs(amount) >= 1e8) return `${currency}${trim((amount / 1e8).toFixed(1))}亿`;
  if (Math.abs(amount) >= 1e4) return `${currency}${trim((amount / 1e4).toFixed(1))}万`;
  return `${currency}${amount.toFixed(0)}`;
}

function guruQuarterCode(reportDate, isMonthly = false) {
  const match = /^(\d{4})-(\d{2})-\d{2}$/.exec(String(reportDate || ""));
  if (!match) return guruQuarterLabel(reportDate);
  const month = Number(match[2]);
  if (isMonthly && ![3, 6, 9, 12].includes(month)) return `${match[1]}年${month}月`;
  return `${match[1]}Q${Math.ceil(month / 3)}`;
}

// history 按 reportDate 逆序存放（最新在前），图表按时间从左到右读，先转成正序。
function guruHistoryChart(history, currency, latestMeta = null) {
  const baseRows = (history || []).filter((row) => row && Number.isFinite(Number(row.portfolioValue)));
  const merged = [...baseRows];
  if (
    latestMeta
    && latestMeta.reportDate
    && Number.isFinite(Number(latestMeta.portfolioValue))
    && Number(latestMeta.portfolioValue) > 0
    && merged.length >= 1
    && latestMeta.previousReportDate
    && merged[0].reportDate === latestMeta.previousReportDate
    && merged[0].reportDate !== latestMeta.reportDate
  ) {
    merged.unshift({
      reportDate: latestMeta.reportDate,
      portfolioValue: Number(latestMeta.portfolioValue),
    });
  }
  if (merged.length < 2) return null;
  const chronological = [...merged].reverse().slice(-8);
  const values = chronological.map((row) => Number(row.portfolioValue));
  const low = Math.min(...values);
  const high = Math.max(...values);
  const latest = values[values.length - 1];
  const prev = values.length >= 2 ? values[values.length - 2] : null;
  const latestRow = chronological[chronological.length - 1];
  const qoqPct = prev != null && prev > 0 ? ((latest - prev) / prev) * 100 : null;
  const qoqText = qoqPct != null ? `较上季 ${qoqPct >= 0 ? "+" : ""}${qoqPct.toFixed(1)}%` : "";
  const qoqTone = qoqPct == null ? "flat" : (qoqPct > 0.05 ? "up" : (qoqPct < -0.05 ? "down" : "flat"));
  const span = Math.max(high - low, 1);
  return {
    latestPeriodBadge: guruQuarterCode(latestRow.reportDate),
    latestValueText: guruFundSizeText(latest, currency),
    qoqText,
    qoqTone,
    columns: chronological.map((row, index) => {
      const value = values[index];
      const isLatest = index === values.length - 1;
      const isHigh = value === high;
      const isLow = value === low;
      return {
        id: `${index}-${row.reportDate}`,
        label: guruQuarterLabel(row.reportDate),
        height: Math.round(16 + ((value - low) / span) * 84),
        tone: isLatest ? "latest" : (isHigh ? "peak" : (isLow ? "floor" : "")),
      };
    }),
    lowLabel: `最低 ${guruFundSizeText(low, currency)}`,
    latestLabel: `最新 ${guruFundSizeText(latest, currency)}`,
    highLabel: `最高 ${guruFundSizeText(high, currency)}`,
  };
}

// 图表只画持仓规模的形状，具体每期的持仓数/新增清仓数还是要靠表格给准确数字。
function guruHistoryRows(history, currency) {
  return (history || []).map((row) => {
    const hasNew = Number.isFinite(Number(row.newCount));
    const hasSold = Number.isFinite(Number(row.soldCount));
    return {
      key: row.reportDate || `${Math.random()}`,
      period: guruQuarterLabel(row.reportDate),
      reportDate: row.reportDate || "待更新",
      valueText: guruFundSizeText(row.portfolioValue, currency),
      positionCountText: Number.isFinite(Number(row.positionCount)) ? `${row.positionCount}只` : "暂缺",
      moveText: hasNew || hasSold ? `新增${hasNew ? Number(row.newCount) : 0} · 清仓${hasSold ? Number(row.soldCount) : 0}` : "无更早数据可比",
    };
  });
}

function buildGuruModule(snapshot) {
  const groupRank = { us: 0, hk: 1, a: 2 };
  const GURU_US_ORDER = {
    buffett: 0,
    druckenmiller: 1,
    ackman: 2,
    dalio: 3,
    lilu: 4,
    wood: 5,
    munger: 6,
    leopold: 7,
    burry: 99,
  };
  const GURU_PILL_SHORT = {
    buffett: "巴菲特",
    druckenmiller: "德鲁肯米勒",
    ackman: "阿克曼",
    dalio: "达利欧",
    lilu: "李录",
    wood: "木头姐",
    munger: "芒格",
    leopold: "利奥波德",
    burry: "伯里",
    "jpm-china-growth": "摩根中国",
    "fidelity-china-special": "富达中国",
    "value-partners-classic": "惠理价值",
    "chinaamc-largecap": "华夏大盘",
    "fullgoal-tianhui": "富国天惠",
    "xq-herun": "兴全合润",
  };
  const GURU_HERO_TITLE = {
    buffett: "伯克希尔 · 巴菲特",
    druckenmiller: "杜肯家办 · 德鲁肯米勒",
    ackman: "潘兴广场 · 阿克曼",
    dalio: "桥水基金 · 达利欧",
    lilu: "喜马拉雅 · 李录",
    wood: "方舟投资 · 木头姐",
    munger: "每日期刊 · 芒格",
    leopold: "态势感知 · 利奥波德",
    burry: "赛恩资本 · 伯里",
    "jpm-china-growth": "摩根中国增长",
    "fidelity-china-special": "富达中国特殊",
    "value-partners-classic": "惠理价值基金",
    "chinaamc-largecap": "华夏大盘 · 屠环宇",
    "fullgoal-tianhui": "富国天惠 · 朱少醒",
    "xq-herun": "兴全合润 · 谢治宇",
  };
  const GURU_STYLE_TAG = {
    buffett: "长期护城河复利 · 能力圈与估值纪律",
    druckenmiller: "宏观主线择势 · 少数高确信龙头集中",
    ackman: "深度研究集中持股 · 重视催化与估值",
    dalio: "宏观全天候视野 · 公开多头交叉验证",
    lilu: "价值深度研究 · 中概与全球龙头集中",
    wood: "聚焦颠覆式创新 · 高成长高波动主题",
    munger: "集中逆向价值 · 延续既有公开组合",
    leopold: "AI算力与半导体产业链高集中主题",
    burry: "逆向定价错配 · 仓位含期权风险雷达",
    "value-partners-classic": "深度价值掘金 · 跨周期港股估值修复",
    "fidelity-china-special": "港股龙头与低估成长 · 现金流优先",
    "jpm-china-growth": "盈利质量与持续成长 · 精选港股核心",
    "chinaamc-largecap": "AI半导体与高端制造 · 景气成长结构",
    "fullgoal-tianhui": "自下而上选企业基因 · 长期均衡成长",
    "xq-herun": "科技景气与产业供需 · 均衡精选龙头",
  };
  const rawProfiles = allItems(snapshot, "guru").filter((item) => item.group !== "overlap");
  let latestGuruReportTs = 0;
  for (const prof of rawProfiles) {
    const m = String(prof?.raw?.reportDate || "").match(/^(\d{4}-\d{2}-\d{2})/);
    if (m) {
      const ts = Date.parse(`${m[1]}T00:00:00Z`);
      if (Number.isFinite(ts) && ts > latestGuruReportTs) latestGuruReportTs = ts;
    }
  }
  const isDiscontinuedGuru = (prof) => {
    if (!latestGuruReportTs) return false;
    const m = String(prof?.raw?.reportDate || "").match(/^(\d{4}-\d{2}-\d{2})/);
    if (!m) return false;
    const ts = Date.parse(`${m[1]}T00:00:00Z`);
    return Number.isFinite(ts) && (latestGuruReportTs - ts) > 270 * 86400000;
  };
  const profiles = rawProfiles.sort((a, b) => {
    const ga = groupRank[a.group] ?? 3;
    const gb = groupRank[b.group] ?? 3;
    if (ga !== gb) return ga - gb;
    const aDisc = isDiscontinuedGuru(a) ? 1 : 0;
    const bDisc = isDiscontinuedGuru(b) ? 1 : 0;
    if (aDisc !== bDisc) return aDisc - bDisc;
    if (a.group === "us" && b.group === "us") {
      const ao = GURU_US_ORDER[String(a.id || "").toLowerCase()] ?? 50;
      const bo = GURU_US_ORDER[String(b.id || "").toLowerCase()] ?? 50;
      if (ao !== bo) return ao - bo;
    }
    const aPri = /berkshire|巴菲特/i.test(`${a.id} ${a.name}`) ? -1 : 0;
    const bPri = /berkshire|巴菲特/i.test(`${b.id} ${b.name}`) ? -1 : 0;
    return aPri - bPri;
  });
  const resolveStockLink = buildStockLinkResolver(snapshot);
  const usLiveMap = new Map();
  const usFundBySym = new Map(
    ((snapshot && snapshot.us && snapshot.us.fundamentals) || []).filter((f) => f && f.symbol).map((f) => [String(f.symbol).toUpperCase(), f]),
  );
  let brkReturn1y = null;
  for (const st of (snapshot && snapshot.us && snapshot.us.stocks) || []) {
    if (!st || !st.symbol) continue;
    const sym = String(st.symbol).toUpperCase();
    if (sym === "BRK.B" || sym === "BRK-B") {
      const r1y = finiteOrNull(st.return1y);
      if (r1y != null) brkReturn1y = r1y;
    }
    const fd = usFundBySym.get(sym) || {};
    const px = finiteOrNull(st.price);
    const pe = finiteOrNull(fd.pe);
    const dd = finiteOrNull(st.drawdown52w);
    const uCloses = Array.isArray(st.history)
      ? st.history.map((e) => Number(e && e.close != null ? e.close : e)).filter((v) => Number.isFinite(v) && v > 0)
      : [];
    const priceChip = px != null ? `$${px.toFixed(px >= 100 ? 0 : 1)}` : "";
    const valChip = pe != null && pe > 0 && pe < 250 ? `市盈率 ${pe.toFixed(0)}倍` : (dd != null && dd <= -5 ? `距年内高点 ${dd.toFixed(0)}%` : "");
    const bits = [];
    if (px != null) bits.push(`现价 $${px.toFixed(px >= 100 ? 0 : 1)}`);
    if (pe != null && pe > 0 && pe < 250) bits.push(`市盈率 ${pe.toFixed(0)}倍`);
    if (dd != null && dd <= -5) bits.push(`距年内高点 ${dd.toFixed(0)}%`);
    if (bits.length) {
      let _spark = null;
      usLiveMap.set(sym, {
        text: bits.join(" · "),
        priceChip,
        valChip,
        get sparkSrc() {
          if (_spark === null) _spark = uCloses.length >= 8 ? cleanSparkSvg(uCloses.slice(-45), { width: 96, height: 28 }) : "";
          return _spark;
        },
        sector: shortTagFor("us", sym, sym),
      });
    }
  }
  const aFundByCode = new Map(
    ((snapshot && snapshot.aShare && snapshot.aShare.fundamentals) || [])
      .filter((f) => f && f.code)
      .map((f) => [String(f.code).replace(/\.(SH|SZ)$/i, ""), f]),
  );
  const aLiveMap = new Map();
  for (const qt of (snapshot && snapshot.aShare && snapshot.aShare.quotes) || []) {
    if (!qt || !qt.code) continue;
    const cleanId = String(qt.code).replace(/\.(SH|SZ)$/i, "");
    const px = finiteOrNull(qt.currentPrice);
    const qtWithFund = qt.financials ? qt : { ...qt, financials: aFundByCode.get(cleanId) || null };
    const hy = getHistoricalDividendYield(qtWithFund);
    const pb = finiteOrNull(qt.pb);
    const aCloses = Array.isArray(qt.history)
      ? qt.history.map((e) => Number(e && e.close != null ? e.close : e)).filter((v) => Number.isFinite(v) && v > 0)
      : [];
    const priceChip = px != null ? `¥${px.toFixed(2)}` : "";
    const valChip = hy && hy.yieldPercent > 0 ? `息 ${hy.yieldPercent.toFixed(1)}%` : (pb != null && pb > 0 ? `市净率 ${pb.toFixed(2)}倍` : "");
    const bits = [];
    if (px != null) bits.push(`现价 ¥${px.toFixed(2)}`);
    if (hy && hy.yieldPercent > 0) bits.push(`息 ${hy.yieldPercent.toFixed(1)}%`);
    else if (pb != null && pb > 0) bits.push(`市净率 ${pb.toFixed(2)}倍`);
    if (bits.length) {
      let _spark = null;
      aLiveMap.set(cleanId, {
        text: bits.join(" · "),
        priceChip,
        valChip,
        get sparkSrc() {
          if (_spark === null) _spark = aCloses.length >= 8 ? cleanSparkSvg(aCloses.slice(-45), { width: 96, height: 28 }) : "";
          return _spark;
        },
        sector: shortTagFor("a", cleanId, qt.code, qt.industry),
      });
    }
  }
  const inferGuruHoldingSector = (nameStr, tickerStr) => {
    const p = `${nameStr} ${tickerStr}`;
    if (/腾讯|阿里|美团|拼多多|网易|谷歌|META|微软|亚马逊|百度|快手|京东|携程|APPLE|AAPL|MSFT|GOOG|AMZN/i.test(p)) return "科技互联网";
    if (/台积电|英伟达|博通|半导体|中微|阿斯麦|NVDA|TSM|AVGO|ASML|AMD|高通|中际旭创/i.test(p)) return "芯片算力";
    if (/茅台|五粮液|泸州|可口可乐|消费|服饰|安踏|李宁|百胜|海底捞|美的|格力|海尔|KO|COST|WMT/i.test(p)) return "消费品牌";
    if (/银行|保险|平安|招行|美国运通|美银|摩根|签证|万事达|证券|港交所|AXP|BAC|JPM|V|MA|MCO|CB/i.test(p)) return "金融服务";
    if (/医药|生物|药明|恒瑞|迈瑞|强生|礼来|联合健康|LLY|UNH|ABBV/i.test(p)) return "医药健康";
    if (/石油|海油|神华|紫金|能源|雪佛龙|西方石油|宁德|电力|长江|CVX|OXY/i.test(p)) return "能源资源";
    return "核心龙头";
  };
  // 增减需要前后两期可比。单期申报里的持仓不能当成新进；按需懒计算，首屏不跑。
  const investors = Array.isArray(snapshot.investors) ? snapshot.investors.filter(hasAdjacentGuruReports) : [];
  let _trendPack = null;
  const ensureGuruTrendPack = () => {
    if (_trendPack) return _trendPack;
    // 兼容远端旧版 CDN guru.json 被剥离的 null 字段：仅对 isLive===true 的实时 13F 机构做浅克隆补回，
    // 期权仍保留 "Put"/"Call"，无 isLive 或无 changeType/issuer 的单测与静态样本严禁触碰。
    const trendInvestors = investors.map((inv) => {
      if (!inv || inv.isLive !== true) return inv;
      const nextHoldings = Array.isArray(inv.holdings)
        ? inv.holdings.map((h) => (h && !("putCall" in h) && h.changeType ? { ...h, putCall: null } : h))
        : inv.holdings;
      const nextSold = Array.isArray(inv.sold)
        ? inv.sold.map((s) => (s && !("putCall" in s) && s.issuer ? { ...s, putCall: null } : s))
        : inv.sold;
      return { ...inv, holdings: nextHoldings, sold: nextSold };
    });
    const trend = buildGuruTrend(trendInvestors, snapshot);
    const trendRows = guruTrendRowsFrom(trend, resolveStockLink);
    const trendTitle = trend.reportPeriod ? `报告期截至 ${trend.reportPeriod}` : "持仓变化";
    const trendHint = trend.reportPeriod ? `${trend.investorCount}家机构的部分持仓 · 与上季度比较，披露有滞后` : "";
    const trendEmptyText = trend.reportPeriod ? "这些样本暂无可展示的持仓变化" : "暂无同一报告期可比较的持仓资料";

    const rawBoard = trend.quarterlyBoard || {
      period: trend.reportPeriod || "",
      investorCount: trend.investorCount || 0,
      trackedCount: Array.isArray(snapshot.investors) ? snapshot.investors.length : 0,
      totalCount: 0,
      counts: { all: 0, newBuys: 0, adds: 0, trims: 0, sells: 0 },
      newBuys: [],
      adds: [],
      trims: [],
      sells: [],
    };
    const enrichBoardRow = (row) => {
      if (!row) return null;
      const fallbackLink = row.linkId ? { linkMarket: row.linkMarket, linkId: row.linkId } : resolveStockLink(row.code || row.symbol, row.stockName);
      const dispName = tickerShortZh(row.code || row.symbol, row.stockName) || row.stockName || row.symbol;
      const showCode = row.code && dispName.toUpperCase() !== row.code && !dispName.includes(row.code) ? row.code : "";
      return {
        ...row,
        name: dispName,
        stockName: dispName,
        code: showCode,
        linkMarket: fallbackLink.linkMarket || "",
        linkId: fallbackLink.linkId || "",
      };
    };
    const qNewBuys = (rawBoard.newBuys || []).map(enrichBoardRow).filter(Boolean);
    const qAdds = (rawBoard.adds || []).map(enrichBoardRow).filter(Boolean);
    const qTrims = (rawBoard.trims || []).map(enrichBoardRow).filter(Boolean);
    const qSells = (rawBoard.sells || []).map(enrichBoardRow).filter(Boolean);
    const quarterlyBoard = {
      ...rawBoard,
      newBuys: qNewBuys,
      adds: qAdds,
      trims: qTrims,
      sells: qSells,
    };

    const pickBalancedAll = () => {
      const picked = [];
      const seenKey = new Set();
      const take = (arr, limit) => {
        let taken = 0;
        for (const r of arr) {
          if (taken >= limit) break;
          if (!r || seenKey.has(r.key)) continue;
          seenKey.add(r.key);
          picked.push(r);
          taken += 1;
        }
      };
      take(qNewBuys, 2);
      take(qAdds, 4);
      take(qTrims, 3);
      take(qSells, 3);
      if (picked.length < 12) {
        for (const pool of [qAdds, qTrims, qSells, qNewBuys]) {
          for (const r of pool) {
            if (picked.length >= 12) break;
            if (!r || seenKey.has(r.key)) continue;
            seenKey.add(r.key);
            picked.push(r);
          }
        }
      }
      return picked;
    };
    const quarterlyAllRows = pickBalancedAll();
    const quarterlyPills = rawBoard.totalCount > 0
      ? [
          { id: "all", label: "全部", count: rawBoard.totalCount },
          { id: "new", label: "新进", count: qNewBuys.length },
          { id: "add", label: "加仓", count: qAdds.length },
          { id: "trim", label: "减持", count: qTrims.length },
          { id: "sell", label: "清仓", count: qSells.length },
        ]
      : [];
    const quarterlySummary = rawBoard.totalCount > 0
      ? `新进 ${qNewBuys.length} · 加仓 ${qAdds.length} · 减持 ${qTrims.length} · 清仓 ${qSells.length}`
      : "";

    const actionTotal = Math.max(1, qNewBuys.length + qAdds.length + qTrims.length + qSells.length);
    const actionBars = rawBoard.totalCount > 0
      ? [
          { key: "new", label: "新进", count: qNewBuys.length, pct: Math.round((qNewBuys.length / actionTotal) * 100), color: "#137A4D" },
          { key: "add", label: "加仓", count: qAdds.length, pct: Math.round((qAdds.length / actionTotal) * 100), color: "#133A63" },
          { key: "trim", label: "减持", count: qTrims.length, pct: Math.round((qTrims.length / actionTotal) * 100), color: "#C89B5E" },
          { key: "sell", label: "清仓", count: qSells.length, pct: Math.round((qSells.length / actionTotal) * 100), color: "#C94A3D" },
        ].filter((b) => b.count > 0)
      : [];
    _trendPack = {
      trend,
      trendRows,
      quarterlyBoard,
      quarterlyPills,
      quarterlySummary,
      actionBars,
      quarterlyRowsByFilter: {
        all: quarterlyAllRows,
        new: qNewBuys.slice(0, 14),
        add: qAdds.slice(0, 14),
        trim: qTrims.slice(0, 14),
        sell: qSells.slice(0, 14),
      },
      trendTitle,
      trendHint,
      trendEmptyText,
      actionDonut: null,
    };
    return _trendPack;
  };
  const parseVerifiedAnnualized = (smProfile, perf) => {
    const perfRaw = String((smProfile && smProfile.performanceValue) || "");
    const m = perfRaw.match(/-?\d+(?:\.\d+)?/);
    if (m) {
      const num = Number(m[0]);
      const approx = perfRaw.includes("约") ? "≈" : "";
      const text = `${approx}${/\.\d{2,}/.test(m[0]) ? num.toFixed(1) : m[0]}%`;
      return { num, text, approx: Boolean(approx), source: "static" };
    }
    const kind = String((perf && perf.kind) || "");
    const dynAnn = finiteOrNull(perf && perf.annualized);
    if (dynAnn != null && kind !== "unavailable" && kind !== "13f_sim") {
      return { num: dynAnn, text: `${dynAnn.toFixed(1)}%`, approx: false, source: "dynamic" };
    }
    return { num: null, text: "", approx: false, source: "" };
  };

  const buildGuruYieldBoard = (item, smProfile, perf, rowsCount, discontinued) => {
    const idKey = String(item.id || "");
    const ann = parseVerifiedAnnualized(smProfile, perf);
    const kind = String((perf && perf.kind) || "");
    const dyn1yRaw = finiteOrNull(perf && perf.return1y);
    const dyn1y = dyn1yRaw != null ? dyn1yRaw : (idKey === "buffett" ? brkReturn1y : null);
    const dyn3y = finiteOrNull(perf && perf.return3y);
    const dyn5y = finiteOrNull(perf && perf.return5y);
    const dynAnn = finiteOrNull(perf && perf.annualized);
    const staticDetail = String((smProfile && smProfile.performanceDetail) || "");
    const staticBasis = String((smProfile && smProfile.performanceBasis) || "");
    const basisTag = String((perf && perf.basisTag) || "").trim();
    const basisNoteDyn = String((perf && perf.basisNote) || "").trim();

    let leftLabel = "历史年化";
    let leftValue = ann.text || "未公开";
    let leftTone = ann.num != null ? "gold" : "muted";
    let leftSub = "";
    let rightLabel = "近1年参考";
    let rightValue = "—";
    let rightTone = "muted";
    let rightSub = "";
    let honestyCue = "";

    const extractPeriodSub = (detail) => {
      if (!detail) return "";
      const parts = detail.split("·").map((s) => s.trim()).filter(Boolean);
      return parts[0] ? parts[0].slice(0, 18) : "";
    };

    if (idKey === "burry" || discontinued) {
      leftLabel = "历史年化";
      leftValue = ann.text || "≈26.0%";
      leftTone = "gold";
      leftSub = "2000–2008 历史净回报";
      rightLabel = "近1年状态";
      rightValue = "已停更";
      rightTone = "muted";
      rightSub = "2025Q3末期 · 含大额期权";
    } else if (idKey === "dalio") {
      leftLabel = "长期年化";
      leftValue = "净值未公开";
      leftTone = "muted";
      leftSub = "宏观对冲 · 含期货与债券";
      if (dyn1y != null) {
        rightLabel = "近1年参考";
        rightValue = signedPct(dyn1y, 1);
        rightTone = dyn1y >= 0 ? "up" : "down";
        rightSub = basisTag || "公开ETF参考 · 仅美股多头";
      } else {
        rightLabel = "公开持仓口径";
        rightValue = "仅美股多头";
        rightTone = "muted";
        rightSub = "不含债券/商品/空头对冲";
      }
    } else if (idKey === "leopold") {
      leftLabel = "长期年化";
      leftValue = "2024新设";
      leftTone = "muted";
      leftSub = "成立时间短 · 暂无长期年化";
      rightLabel = "公开持仓口径";
      rightValue = "含高比期权";
      rightTone = "muted";
      rightSub = "期权未披露行权价 · 不简算";
    } else if (idKey === "lilu" || idKey === "munger") {
      if (idKey === "munger" && (dynAnn != null || dyn3y != null)) {
        leftLabel = dynAnn != null ? "公开持仓年化" : "公开持仓近3年";
        const lv = dynAnn != null ? dynAnn : dyn3y;
        leftValue = signedPct(lv, 1);
        leftTone = lv >= 0 ? "gold" : "down";
        leftSub = "4只正股100%复权实算";
      } else {
        leftLabel = "长期年化";
        leftValue = "未公开";
        leftTone = "muted";
        leftSub = idKey === "lilu" ? "私募净值未公开" : "证券组合净值未单列";
      }
      if (dyn1y != null) {
        rightLabel = "近1年模拟";
        rightValue = signedPct(dyn1y, 1);
        rightTone = dyn1y >= 0 ? "up" : "down";
        rightSub = basisTag || (idKey === "munger" ? "4只正股复权实算" : "公开持仓模拟 · 不含港A");
      } else {
        rightLabel = "公开持仓";
        rightValue = `${rowsCount}只正股`;
        rightTone = "gold";
        rightSub = "100%公开重仓 · 零期权低换手";
      }
    } else {
      leftLabel = "历史年化";
      leftValue = ann.text || (dynAnn != null ? `${dynAnn.toFixed(1)}%` : "待核验");
      leftTone = (ann.num != null || dynAnn != null) ? "gold" : "muted";
      const subMap = {
        buffett: "1965–2025 伯克希尔复利",
        druckenmiller: "1981–2010 历史基金回报",
        ackman: "2004–2025 核心策略基金净值",
        wood: "2014–2026 ARKK 官方净值",
        "value-partners-classic": "1993–2026 Class A USD",
        "fidelity-china-special": "2010–2026 英镑复权基金净值",
        "jpm-china-growth": "近10年累计 +107.9%",
        "chinaamc-largecap": "2004–2026（24年换帅）",
        "fullgoal-tianhui": "2005–2026 朱少醒连任",
        "xq-herun": "2010–2026 谢治宇13年起任",
      };
      leftSub = subMap[idKey] || extractPeriodSub(staticDetail) || "公开披露长期年化";

      if (idKey === "wood") {
        const w5 = dyn5y != null ? dyn5y : -10.6;
        honestyCue = `波动提示：近5年 ${signedPct(w5, 1)}，长期年化须结合近5年回撤同看`;
      }

      if (dyn1y != null) {
        rightLabel = "近1年参考";
        rightValue = signedPct(dyn1y, 1);
        rightTone = dyn1y >= 0 ? "up" : "down";
        const defaultTagMap = {
          buffett: "BRK-B 公开股价",
          druckenmiller: "公开持仓模拟",
          ackman: "PSH 公开市场复权",
          wood: "ARKK 公开基金净值",
          "value-partners-classic": "惠理月报官方净值",
          "fidelity-china-special": "FCSS 官方/伦交所复权",
          "jpm-china-growth": "JCGI 官方/伦交所复权",
          "chinaamc-largecap": "公募公开复权净值",
          "fullgoal-tianhui": "公募公开复权净值",
          "xq-herun": "公募公开复权净值",
        };
        rightSub = basisTag || defaultTagMap[idKey] || "公开参考口径";
      } else if (idKey === "wood") {
        rightLabel = "近5年年化";
        rightValue = "-10.6%";
        rightTone = "down";
        rightSub = "高波动 · 须结合回撤看";
      } else {
        rightLabel = "历史参照";
        if (idKey === "buffett") {
          rightValue = "标普 10.5%";
          rightTone = "gold";
          rightSub = "同期基准对比 · 60年长跑";
        } else if (idKey === "druckenmiller") {
          rightValue = "零亏损年度";
          rightTone = "gold";
          rightSub = "当前家办完整回报不公开";
        } else {
          const cumM = staticDetail.match(/累计\s*([+-]?[\d,.]+%)/);
          if (cumM) {
            rightValue = cumM[1];
            rightTone = "gold";
            rightSub = "公开累计回报 · 历史口径";
          } else {
            rightValue = "口径待同步";
            rightTone = "muted";
            rightSub = basisTag || "仅展示已核验长期年化";
          }
        }
      }
    }

    const basisRaw = [basisNoteDyn, staticBasis].filter(Boolean)[0] || "";
    const basisClean = basisRaw.replace(/。$/, "");
    const basisNote = basisClean
      ? `口径：${basisClean}；历史业绩不代表未来`
      : (kind === "13f_sim"
        ? "口径：按公开持仓模拟，不含非美资产与现金；历史业绩不代表未来"
        : "口径：公开披露历史参考，不构成收益承诺");

    return {
      leftLabel,
      leftValue,
      leftTone,
      leftSub,
      rightLabel,
      rightValue,
      rightTone,
      rightSub,
      honestyCue,
      basisNote,
      sortAnnualized: ann.num,
      pillPerfText: ann.text,
    };
  };

  const GURU_LEADERBOARD_NAME = {
    druckenmiller: "德鲁肯米勒 · 杜肯家办",
    buffett: "巴菲特 · 伯克希尔",
    "chinaamc-largecap": "华夏大盘 · 屠环宇",
    ackman: "阿克曼 · 潘兴广场",
    "fullgoal-tianhui": "富国天惠 · 朱少醒",
    "xq-herun": "兴全合润 · 谢治宇",
    "value-partners-classic": "惠理价值 · 惠理基金",
    wood: "木头姐 · 方舟投资",
    "fidelity-china-special": "富达中国 · 尼科尔斯",
    "jpm-china-growth": "摩根中国 · 摩根资管",
    munger: "芒格 · 每日期刊",
    lilu: "李录 · 喜马拉雅",
    dalio: "达利欧 · 桥水基金",
    leopold: "利奥波德 · 态势感知",
    burry: "伯里 · 赛恩资本",
  };
  const marketTag = { us: "美", hk: "港", a: "A" };
  const institutionList = profiles.map((item, idx) => {
    const idStr = String(item.id || "");
    const smProfile = SMART_PROFILE_BY_ID.get(idStr) || item.raw?.profile || null;
    const perfObj = item.raw?.performance || null;
    const ann = parseVerifiedAnnualized(smProfile, perfObj);
    const discontinued = isDiscontinuedGuru(item) || idStr === "burry" || String((perfObj && perfObj.kind) || "") === "historical_only";
    const pillBase = GURU_PILL_SHORT[idStr] || shortGuruPersonName(item.name) || item.name || "待更新";
    const mungerAnnNum = (!discontinued && idStr === "munger" && finiteOrNull(perfObj && perfObj.annualized) != null)
      ? Number(perfObj.annualized)
      : null;
    const sortAnnualized = discontinued ? null : (ann.num != null ? ann.num : mungerAnnNum);
    const sortAnnualizedTier = discontinued ? 0 : (ann.num != null ? 2 : (mungerAnnNum != null ? 1 : 0));
    const annDisplayText = !discontinued
      ? (ann.num != null ? `年化 ${ann.text}` : (mungerAnnNum != null ? `公开持仓年化 ${mungerAnnNum.toFixed(1)}%` : ""))
      : "";
    const annSubText = !discontinued
      ? (ann.num != null ? `年化 ${ann.text}` : (mungerAnnNum != null ? `公开持仓年化 ${mungerAnnNum.toFixed(1)}%` : (idStr === "lilu" ? "公开持仓模拟" : "")))
      : (ann.text ? `历史年化 ${ann.text}` : "末期2025Q3");
    const wood5yVal = idStr === "wood" ? finiteOrNull(perfObj && perfObj.return5y) : null;
    const wood5yText = idStr === "wood"
      ? (wood5yVal != null ? `近5年 ${signedPct(wood5yVal, 1)}` : "近5年 -10.6%")
      : "";
    const raw1y = finiteOrNull(perfObj && perfObj.return1y);
    const ret1yNum = discontinued ? null : (raw1y != null ? raw1y : (idStr === "buffett" ? brkReturn1y : null));
    const ret1yDisplayText = ret1yNum != null ? `近1年 ${signedPct(ret1yNum, 1)}` : "";
    const ret1yTone = ret1yNum == null ? "muted" : (ret1yNum >= 0 ? "up" : "down");
    let statusLabel = "业绩待核";
    let statusSub = "公开口径未披露";
    if (discontinued) {
      statusLabel = "已停更";
      statusSub = ann.text ? `历史年化 ${ann.text}` : "末期2025Q3";
    } else if (idStr === "dalio") {
      statusLabel = "宏观对冲";
      statusSub = "净值未公开";
    } else if (idStr === "leopold") {
      statusLabel = "2024新设";
      statusSub = "含高比期权";
    } else if (idStr === "lilu") {
      statusLabel = "年化未公开";
      statusSub = ret1yDisplayText || "私募未公开";
    }
    const rawHolds = Array.isArray(item.raw?.holdings) ? item.raw.holdings : [];
    const top5Sum = rawHolds.slice(0, 5).reduce((s, h) => s + (Number(h && h.weight) || 0), 0);
    const repHoldCount = finiteOrNull(item.raw?.positionCoverage?.reportedHoldings);
    const effectiveCount = repHoldCount != null && repHoldCount > 0 ? repHoldCount : rawHolds.length;
    const top5Text = top5Sum > 0 && effectiveCount >= 5 ? `前5占${Math.round(top5Sum)}%` : "";
    const countText = repHoldCount != null && repHoldCount > 0
      ? (repHoldCount < 5 ? `全量${repHoldCount}只` : `共${repHoldCount}只`)
      : (rawHolds.length ? (rawHolds.length < 5 ? `全量${rawHolds.length}只` : `前${rawHolds.length}重仓`) : "");
    const rawPeriodText = guruQuarterCode(item.raw?.reportDate, item.group === "hk");
    const periodText = String(rawPeriodText || "").replace(/^(\d{4})年(\d{1,2})月$/, "$1.$2月");
    const metaLine = [top5Text, countText, periodText].filter(Boolean).join(" · ");
    const displayName = GURU_LEADERBOARD_NAME[idStr] || GURU_HERO_TITLE[idStr] || item.name || "待更新";
    return {
      id: idStr,
      defaultOrder: idx,
      name: item.name || "待更新",
      displayName,
      pillName: discontinued ? `${pillBase}(停)` : pillBase,
      org: item.raw?.profile?.org || "待更新",
      tag: marketTag[item.group] || "",
      marketBadge: marketTag[item.group] || "美",
      marketGroup: item.group || "us",
      discontinued,
      discontinuedTag: discontinued ? "停更" : "",
      hasPerf: Boolean(sortAnnualized != null),
      perfText: ann.text || (mungerAnnNum != null ? `${mungerAnnNum.toFixed(1)}%` : ""),
      sortAnnualized,
      sortAnnualizedTier,
      annDisplayText,
      annSubText,
      ret1yNum,
      ret1yDisplayText,
      ret1yTone,
      isWood: idStr === "wood",
      wood5yText,
      statusLabel,
      statusSub,
      metaLine,
    };
  });
  const ratedCount = institutionList.filter((x) => x.sortAnnualized != null).length;
  const profileById = new Map(profiles.map((item) => [String(item.id || ""), item]));
  const computedHoldings = new Map();
  const buildOneHolding = (id) => {
    if (computedHoldings.has(id)) return computedHoldings.get(id);
    const item = profileById.get(String(id || ""));
    if (!item) return null;
    const holdings = Array.isArray(item.raw?.holdings) ? item.raw.holdings : [];
    const topWeight = Math.max(...holdings.slice(0, 10).map((holding) => Number(holding.weight)).filter(Number.isFinite), 1e-6);
    const rows = holdings.slice(0, 10).map((holding, idx) => {
      const weight = Number(holding.weight);
      const move = String(holding.changeLabel || "");
      const putCallVal = String((holding && holding.putCall) || "").trim().toLowerCase();
      const isPut = putCallVal === "put";
      const isCall = putCallVal === "call";
      const rawDispName = guruHoldingName(holding);
      const displayName = (isPut || isCall)
        ? rawDispName.replace(/（看[跌涨]期权）$/u, "").trim() || rawDispName
        : rawDispName;
      const rawTicker = String(holding.ticker || holding.code || "").trim().toUpperCase();
      const code = /^[A-Z0-9]{1,6}(\.[A-Z]{1,2})?$/.test(rawTicker) && displayName.toUpperCase() !== rawTicker && !displayName.includes(rawTicker) ? rawTicker : "";
      const link = holding && holding.putCall ? { linkMarket: "", linkId: "" } : resolveStockLink(rawTicker, displayName);
      let liveHit = link.linkMarket === "us"
        ? usLiveMap.get(String(link.linkId || "").toUpperCase())
        : (link.linkMarket === "a" ? aLiveMap.get(String(link.linkId || "")) : null);
      if (!liveHit && link.linkMarket === "guru-stock") {
        const gq = findGuruQuote(snapshot, link.linkId, displayName);
        if (gq && gq.quote && Number.isFinite(Number(gq.quote.price))) {
          const q = gq.quote;
          const pfx = q.currency === "HKD" ? "HK$" : (q.currency === "CNY" ? "¥" : "$");
          const px = Number(q.price);
          const priceChip = `${pfx}${px.toFixed(px >= 100 ? 0 : 1)}`;
          liveHit = { priceChip };
        }
      }
      const sectorName = inferGuruHoldingSector(displayName, rawTicker);
      let moveShort = "";
      let moveDir = "";
      let isNewOrAdd = false;
      if (isPut) {
        moveShort = "看跌期权·勿当正股";
        moveDir = "put";
        isNewOrAdd = false;
      } else if (isCall) {
        moveShort = /新进|新建/.test(move) ? "新进·看涨" : (/增持/.test(move) ? "加仓·看涨" : "看涨期权");
        moveDir = "call";
        isNewOrAdd = /新进|新建|增持/.test(move);
      } else if (/新进|新建/.test(move)) {
        moveShort = "新进";
        moveDir = "new";
        isNewOrAdd = true;
      } else if (/增持/.test(move)) {
        const pctM = move.match(/\+\s*(\d+(?:\.\d+)?)%/);
        const mulM = move.match(/(\d+(?:\.\d+)?倍)/);
        moveShort = pctM ? `加仓 +${Math.round(Number(pctM[1]))}%` : (mulM ? `加仓 ${mulM[1]}` : "加仓");
        moveDir = "add";
        isNewOrAdd = true;
      } else if (/减持|清仓|退出/.test(move)) {
        if (/清仓|退出/.test(move)) {
          moveShort = "清仓";
        } else {
          const pctM = move.match(/-\s*(\d+(?:\.\d+)?)%/);
          moveShort = pctM ? `减持 -${Math.round(Number(pctM[1]))}%` : "减持";
        }
        moveDir = "trim";
      }
      const holdValNum = finiteOrNull(holding.value);
      const holdCur = item.group === "a" ? "¥" : "$";
      const holdMoneyChip = holdValNum != null && holdValNum > 0
        ? `持仓 ${guruFundSizeText(holdValNum, holdCur)}`
        : "";
      const livePriceLabel = liveHit && liveHit.priceChip ? `现价 ${liveHit.priceChip}` : "";
      const basisTag = !holdMoneyChip
        ? (item.group === "hk" ? "月报重仓" : (item.group === "a" ? "季报重仓" : ""))
        : "";
      const subMetaLine = [holdMoneyChip, livePriceLabel, basisTag, (!holdMoneyChip && !livePriceLabel ? sectorName : "")].filter(Boolean).join(" · ");
      return {
        rank: idx + 1,
        isTop3: idx < 3,
        name: displayName,
        code,
        ...link,
        weightNum: Number.isFinite(weight) ? weight : 0,
        weightText: Number.isFinite(weight) ? `${weight.toFixed(1)}%` : "—",
        weightBar: Number.isFinite(weight) ? Math.max(4, Math.round((weight / topWeight) * 100)) : 0,
        moveShort,
        moveDir,
        isNewOrAdd,
        subMetaLine,
        livePriceChip: liveHit ? liveHit.priceChip : "",
        sectorName,
      };
    });
    const secWeights = new Map();
    for (const r of rows) {
      if (r.weightNum > 0 && r.sectorName) {
        secWeights.set(r.sectorName, (secWeights.get(r.sectorName) || 0) + r.weightNum);
      }
    }
    const secSortedAll = [...secWeights.entries()].sort((a, b) => b[1] - a[1]);
    const DARK_SEC_COLORS = ["#E5BA73", "#5CC8FF", "#4AD295", "#B794F6", "#6B86A6"];
    const top5Rows = rows.slice(0, 5).filter((r) => r.weightNum > 0);
    const top5Sum = top5Rows.reduce((s, r) => s + r.weightNum, 0);
    const rawSoldForAct = Array.isArray(item.raw?.sold) ? item.raw.sold : [];
    let qNewCount = 0;
    let qAddCount = 0;
    let qCutCount = 0;
    let qPutCount = 0;
    for (const h of holdings) {
      const pc = String((h && h.putCall) || "").trim().toLowerCase();
      if (pc === "put") {
        qPutCount += 1;
        continue;
      }
      const ch = String((h && h.changeLabel) || "");
      if (/新进|新建/.test(ch)) qNewCount += 1;
      else if (/增持/.test(ch)) qAddCount += 1;
      else if (/减持/.test(ch)) qCutCount += 1;
    }
    const qSoldCount = rawSoldForAct.length;
    const activityParts = [];
    if (qNewCount || qAddCount || qCutCount || qSoldCount) {
      activityParts.push(`新进 ${qNewCount}`);
      activityParts.push(`加仓 ${qAddCount}`);
      activityParts.push(`减持 ${qCutCount}`);
      if (qSoldCount > 0) activityParts.push(`清仓 ${qSoldCount}`);
    }
    const activitySummary = activityParts.length
      ? activityParts.join(" · ")
      : (qPutCount > 0
        ? `本期含 ${qPutCount} 项看跌期权对冲`
        : (item.group === "hk" ? "月报定期披露 · 聚焦核心重仓" : "本季重仓基本持平"));
    const idKey = String(item.id || "");
    const smProfile = SMART_PROFILE_BY_ID.get(idKey) || item.raw?.profile || null;
    const heroTitle = GURU_HERO_TITLE[idKey] || item.name || "机构组合";
    const styleTag = GURU_STYLE_TAG[idKey]
      || (smProfile && smProfile.how ? String(smProfile.how).split(/[；。]/)[0].slice(0, 22) : "长期基本面精选重仓");
    const currencyForSize = item.group === "a" ? "¥" : "$";
    const pSizeRaw = finiteOrNull(item.raw?.portfolioValue)
      ?? finiteOrNull(Array.isArray(item.raw?.history) && item.raw.history[0]?.portfolioValue);
    const fundSizeText = pSizeRaw != null && pSizeRaw > 0 ? guruFundSizeText(pSizeRaw, currencyForSize) : "";
    let concentration = null;
    if (top5Rows.length >= 2 && top5Sum > 0) {
      const allSecSum = secSortedAll.reduce((s, x) => s + x[1], 0);
      const secLegend = [];
      const top4Secs = secSortedAll.slice(0, 4);
      const top4Sum = top4Secs.reduce((s, x) => s + x[1], 0);
      top4Secs.forEach(([label, w], idx) => {
        secLegend.push({
          key: `sec-${idx}`,
          color: DARK_SEC_COLORS[idx % DARK_SEC_COLORS.length],
          name: label,
          value: Math.round(w * 10) / 10,
          pctText: `${w.toFixed(0)}%`,
        });
      });
      const restSec = Math.max(0, Math.max(100, allSecSum) - top4Sum);
      if (restSec >= 3) {
        secLegend.push({
          key: "sec-rest",
          color: "#527196",
          name: "其余行业",
          value: Math.round(restSec * 10) / 10,
          pctText: `${restSec.toFixed(0)}%`,
        });
      }
      const repHoldCount = finiteOrNull(item.raw?.positionCoverage?.reportedHoldings);
      const totalCountText = repHoldCount != null && repHoldCount > 0 ? `共持${repHoldCount}只` : (rows.length ? `${rows.length}只重仓` : "");
      concentration = {
        topSumText: `前5占 ${top5Sum.toFixed(0)}%`,
        fundSizeText,
        totalCountText,
        centerMain: `${top5Sum.toFixed(0)}%`,
        centerSub: "前5占",
        activitySummary,
        donutSrc: donutSvg(
          secLegend.length >= 2
            ? secLegend
            : [{ value: top5Sum, color: "#E5BA73" }, { value: Math.max(1, 100 - top5Sum), color: "#284B73" }],
          { size: 156, strokeWidth: 16, trackColor: "#1E3E66", innerFill: "#132C4D" },
        ),
        legend: secLegend,
      };
    }
    const currency = item.group === "a" ? "¥" : "$";
    const history = Array.isArray(item.raw?.history) ? item.raw.history : [];
    const isLive = Boolean(item.raw?.isLive);
    const rawSold = Array.isArray(item.raw?.sold) ? item.raw.sold : [];
    const soldPills = rawSold.slice(0, 6).map((s, idx) => {
      const disp = guruHoldingName(s);
      const rawT = String(s?.ticker || "").trim().toUpperCase();
      const lnk = s && s.putCall ? { linkMarket: "", linkId: "" } : resolveStockLink(rawT, disp);
      return {
        key: `sold-${idx}-${rawT || disp}`,
        name: disp,
        code: rawT,
        ...lnk,
      };
    });
    const trackingScore = Number.isFinite(Number(item.raw?.trackingScore)) ? Number(item.raw.trackingScore) : null;
    const refTime = Date.parse(snapshot.updatedAt || "") || Date.now();
    const repMatch = String(item.raw?.reportDate || "").match(/(\d{4}-\d{2}-\d{2})/);
    const repAgeDays = repMatch ? Math.round((refTime - Date.parse(`${repMatch[1]}T00:00:00Z`)) / 86400000) : 0;
    const isScionFinal = /scion|burry|伯里/i.test(`${item.id || ""} ${item.name || ""} ${item.raw?.org || ""} ${item.raw?.profile?.org || ""}`)
      && String(item.raw?.reportDate || "").startsWith("2025-09");
    const filingNote = isScionFinal
      ? "赛恩资本(Scion)已停止美股季报披露，2025Q3 为末期公开持仓"
      : (repAgeDays > 190 ? "较早报告期持仓，仅作风格复盘" : "");
    const historyChartBuilt = guruHistoryChart(history, currency, {
      reportDate: item.raw?.reportDate,
      previousReportDate: item.raw?.previousReportDate,
      portfolioValue: item.raw?.portfolioValue,
    });
    const periodBadge = guruQuarterCode(item.raw?.reportDate, item.group === "hk");
    const newAddCount = rows.filter((r) => r.isNewOrAdd).length;
    const yieldBoard = buildGuruYieldBoard(item, smProfile, item.raw?.performance || null, rows.length, isDiscontinuedGuru(item));
    const built = {
      rows,
      newAddCount,
      heroTitle,
      styleTag,
      singleSizeText: fundSizeText,
      soldPills,
      filingNote,
      yieldBoard,
      concentration,
      periodBadge,
      hint: rows.length ? `前 ${Math.min(5, rows.length)} 大重仓股` : "暂无持仓披露",
      stats: [],
      isLive,
      trackingScore,
      historyChart: historyChartBuilt,
      historyRowsData: guruHistoryRows(history, currency),
      historyFallbackHoldings: (!historyChartBuilt && history.length < 2) ? rows.slice(0, 8) : [],
      historyHint: history.length >= 2
        ? `近 ${historyChartBuilt ? historyChartBuilt.columns.length : history.length} 期公开报告规模变化`
        : (rows.length ? `${periodBadge ? `${periodBadge} · ` : ""}月报单期披露 · 当期重仓分布` : ""),
      historyChartEmptyText: history.length >= 2
        ? "规模未披露 · 下表为各期新增/清仓"
        : "仅有最新一期披露",
    };
    computedHoldings.set(id, built);
    return built;
  };
  const holdingsByInstitution = new Proxy({}, {
    get(_, prop) {
      return typeof prop === "string" ? buildOneHolding(prop) : undefined;
    },
  });
  // 跨机构共同重仓统计：跨美/港/A三市场归一识别同一家公司（腾讯/阿里/台积电/拼多多/宁德时代/谷歌等）。
  const canonicalGuruEntity = (h) => {
    const rawSym = String((h && (h.ticker || h.code)) || "").trim().replace(/\.(HK|SH|SZ|US)$/i, "").toUpperCase();
    const disp = guruHoldingName(h);
    const probe = `${rawSym} ${disp} ${(h && (h.issuer || h.name)) || ""}`;
    if (/\b0?700\b|TENCENT|腾讯控股/i.test(probe)) return { key: "0700.HK", name: "腾讯控股", code: "0700.HK" };
    if (/\b9988\b|\bBABA\b|ALIBABA|阿里巴巴/i.test(probe)) return { key: "BABA", name: "阿里巴巴", code: "BABA" };
    if (/\bTSMC?\b|TAIWAN\s+SEMICONDUCTOR|台积电/i.test(probe)) return { key: "TSM", name: "台积电", code: "TSM" };
    if (/\bPDD\b|PINDUODUO|拼多多/i.test(probe)) return { key: "PDD", name: "拼多多", code: "PDD" };
    if (/\b9999\b|\bNTES\b|NETEASE|网易/i.test(probe)) return { key: "9999.HK", name: "网易", code: "9999.HK" };
    if (/\b2899\b|ZIJIN\s+MINING|紫金矿业/i.test(probe)) return { key: "2899.HK", name: "紫金矿业", code: "2899.HK" };
    if (/\b300750\b|\bCATL\b|CONTEMPORARY\s+AMPEREX|宁德时代/i.test(probe)) return { key: "300750", name: "宁德时代", code: "300750" };
    if (/\b2318\b|PING\s+AN|中国平安/i.test(probe)) return { key: "2318.HK", name: "中国平安", code: "2318.HK" };
    if (/\b600036\b|\b3968\b|CHINA\s+MERCHANTS\s+BANK|招商银行/i.test(probe)) return { key: "600036", name: "招商银行", code: "600036" };
    if (/\b300308\b|ZHONGJI\s+INNOLIGHT|中际旭创/i.test(probe)) return { key: "300308", name: "中际旭创", code: "300308" };
    if (/^(GOOG|GOOGL)$/.test(rawSym) || /ALPHABET/i.test(probe)) return { key: "GOOGL", name: "谷歌", code: "GOOGL" };
    if (!rawSym) return null;
    return {
      key: rawSym,
      name: disp,
      code: /^[A-Z0-9]{1,6}(\.[A-Z]{1,2})?$/.test(rawSym) && disp.toUpperCase() !== rawSym ? rawSym : "",
    };
  };
  const overlapMap = new Map();
  let activeGuruCount = 0;
  for (const prof of profiles) {
    if (isDiscontinuedGuru(prof)) continue;
    activeGuruCount += 1;
    const holds = Array.isArray(prof.raw?.holdings) ? prof.raw.holdings : [];
    const seenInProf = new Set();
    for (const h of holds.slice(0, 10)) {
      if (h && h.putCall) continue;
      const ent = canonicalGuruEntity(h);
      if (!ent || !ent.key || seenInProf.has(ent.key)) continue;
      seenInProf.add(ent.key);
      const cur = overlapMap.get(ent.key) || {
        key: ent.key,
        name: ent.name,
        code: ent.code,
        ...resolveStockLink(ent.key, ent.name),
        count: 0,
        holders: [],
      };
      cur.count += 1;
      cur.holders.push(GURU_PILL_SHORT[String(prof.id || "")] || shortGuruPersonName(prof.name));
      overlapMap.set(ent.key, cur);
    }
  }
  const overlapSorted = [...overlapMap.values()]
    .filter((entry) => entry.count >= 2)
    .sort((a, b) => b.count - a.count)
    .slice(0, 6);
  const maxOverlap = Math.max(...overlapSorted.map((r) => r.count), 1);
  const overlapRows = overlapSorted.map((entry, idx) => ({
    ...entry,
    rank: idx + 1,
    isTop3: idx < 3,
    barWidth: Math.max(22, Math.round((entry.count / maxOverlap) * 100)),
    holderPills: entry.holders.slice(0, 6),
    holdersText: entry.holders.slice(0, 6).join(" · "),
  }));

  const defaultId = String((profiles[0] && profiles[0].id) || "");
  const effectiveGuruCount = activeGuruCount || profiles.length;
  const answerBar = overlapRows.length
    ? `${effectiveGuruCount} 家当期机构共同重仓前 ${ Math.min(3, overlapRows.length) }：${overlapRows.slice(0, 3).map((r) => `${r.name}(${r.count}家)`).join("、")}`
    : `已收录 ${profiles.length} 家顶级机构最新公开持仓（季度披露有滞后，仅学思路不照抄）`;
  const findHoldersSummary = (rawTicker, rawName) => {
    const needleTick = String(rawTicker || "").trim().toUpperCase().replace(/\.(HK|SH|SZ|US)$/i, "");
    const needleName = String(rawName || "").replace(/（.*?）|\(.*?\)|看跌|看涨/g, "").trim().toLowerCase();
    const matches = [];
    for (const prof of profiles) {
      const holds = Array.isArray(prof.raw?.holdings) ? prof.raw.holdings : [];
      for (const h of holds) {
        if (!h) continue;
        const hTick = String(h.ticker || h.code || "").trim().toUpperCase().replace(/\.(HK|SH|SZ|US)$/i, "");
        const hDisp = guruHoldingName(h).replace(/（.*?）|\(.*?\)|看跌|看涨/g, "").trim().toLowerCase();
        const hRaw = String(h.issuer || h.name || "").trim().toLowerCase();
        const matched = (needleTick && hTick && hTick === needleTick)
          || (needleName && (hDisp === needleName || hRaw === needleName));
        if (matched) {
          const w = finiteOrNull(h.weight);
          const valNum = finiteOrNull(h.value);
          const cur = prof.group === "a" ? "¥" : "$";
          matches.push({
            guruId: prof.id,
            guruName: shortGuruPersonName(prof.name),
            weightText: w != null ? `${w.toFixed(1)}%` : "—",
            valueText: valNum != null && valNum > 0 ? guruFundSizeText(valNum, cur) : "",
            changeLabel: String(h.changeLabel || "公开持有"),
          });
          break;
        }
      }
    }
    return matches;
  };

  return defineLazyGetters({
    answerBar,
    profiles,
    overlapRows,
    institutionList,
    ratedCount,
    holdingsByInstitution,
    findHoldersSummary,
    resolveStockLink,
    defaultId,
  }, {
    trend: () => ensureGuruTrendPack().trend,
    trendRows: () => ensureGuruTrendPack().trendRows,
    quarterlyBoard: () => ensureGuruTrendPack().quarterlyBoard,
    quarterlyPills: () => ensureGuruTrendPack().quarterlyPills,
    quarterlySummary: () => ensureGuruTrendPack().quarterlySummary,
    actionBars: () => ensureGuruTrendPack().actionBars,
    quarterlyRowsByFilter: () => ensureGuruTrendPack().quarterlyRowsByFilter,
    actionDonut: () => ensureGuruTrendPack().actionDonut,
    trendTitle: () => ensureGuruTrendPack().trendTitle,
    trendHint: () => ensureGuruTrendPack().trendHint,
    trendEmptyText: () => ensureGuruTrendPack().trendEmptyText,
  });
}

const GURU_EMPTY_HOLDINGS = {
  rows: [],
  hint: "持仓证据不足，暂不展示",
  stats: [],
  isLive: false,
  trackingScore: null,
  historyChart: null,
  historyRowsData: [],
  historyHint: "机构样本待更新",
  historyChartEmptyText: "机构样本待更新",
};

// 「跟着谁看」默认只露前 4 家，其余折进「展开」——11 家机构一次铺开，
// 这一屏最占地方的就是它。折叠只影响默认展示条数，「机构持仓」picker
// 里的 guruInstitutionList 仍然是全量，不受这个截断影响。
const GURU_INSTITUTION_PREVIEW_COUNT = 4;
function institutionListShown(list, expanded) {
  if (expanded) return list;
  return list.slice(0, GURU_INSTITUTION_PREVIEW_COUNT);
}

// 「重仓前十」默认只露前 5 条，跟机构列表同一套「展开」模式，不新发明交互。
const GURU_HOLDINGS_PREVIEW_COUNT = 5;
function holdingsRowsShown(rows, expanded) {
  if (expanded) return rows;
  return rows.slice(0, GURU_HOLDINGS_PREVIEW_COUNT);
}
function filterGuruHoldings(rows, filter, expanded) {
  const list = Array.isArray(rows) ? rows : [];
  const filtered = filter === "buy" ? list.filter((r) => r && r.isNewOrAdd) : list;
  return {
    total: filtered.length,
    shown: filter === "buy" ? filtered : holdingsRowsShown(filtered, expanded),
  };
}

// 机构切换（「跟着谁看」点行 / 「重仓前五」下拉选）共用同一份「预先算好
// 全部、只挑一个」的模式，和 resolveHkExitSelection、resolveGoldView 一路。
function buildGuruLeaderboardRows(list, sortMode = "annualized", marketFilter = "all") {
  const mode = sortMode === "return1y" ? "return1y" : "annualized";
  const mkt = ["us", "hk", "a"].includes(marketFilter) ? marketFilter : "all";
  const filtered = (Array.isArray(list) ? list : []).filter((item) => item && (mkt === "all" || item.marketGroup === mkt));
  const sorted = filtered.slice().sort((a, b) => {
    const aDisc = a.discontinued ? 1 : 0;
    const bDisc = b.discontinued ? 1 : 0;
    if (aDisc !== bDisc) return aDisc - bDisc;
    if (mode === "return1y") {
      const aHas = a.ret1yNum != null && Number.isFinite(Number(a.ret1yNum)) ? 1 : 0;
      const bHas = b.ret1yNum != null && Number.isFinite(Number(b.ret1yNum)) ? 1 : 0;
      if (aHas !== bHas) return bHas - aHas;
      if (aHas && bHas && Number(b.ret1yNum) !== Number(a.ret1yNum)) {
        return Number(b.ret1yNum) - Number(a.ret1yNum);
      }
      return (a.defaultOrder ?? 99) - (b.defaultOrder ?? 99);
    }
    const aHas = a.sortAnnualized != null && Number.isFinite(Number(a.sortAnnualized)) ? 1 : 0;
    const bHas = b.sortAnnualized != null && Number.isFinite(Number(b.sortAnnualized)) ? 1 : 0;
    if (aHas !== bHas) return bHas - aHas;
    if (aHas && bHas) {
      if (Number(b.sortAnnualized) !== Number(a.sortAnnualized)) {
        return Number(b.sortAnnualized) - Number(a.sortAnnualized);
      }
      const tierDiff = (b.sortAnnualizedTier || 0) - (a.sortAnnualizedTier || 0);
      if (tierDiff !== 0) return tierDiff;
    } else {
      const aHas1y = a.ret1yNum != null ? 1 : 0;
      const bHas1y = b.ret1yNum != null ? 1 : 0;
      if (aHas1y !== bHas1y) return bHas1y - aHas1y;
    }
    return (a.defaultOrder ?? 99) - (b.defaultOrder ?? 99);
  });
  return sorted.map((item, idx) => {
    const isRated = mode === "return1y"
      ? (!item.discontinued && item.ret1yNum != null)
      : (!item.discontinued && item.sortAnnualized != null);
    const isTop3 = isRated && idx < 3;
    let primaryYieldText = item.statusLabel || "业绩待核";
    let primaryYieldTone = "muted";
    let subYieldText = item.statusSub || "";
    let subYieldTone = (!item.discontinued && mode !== "return1y" && item.ret1yDisplayText && subYieldText === item.ret1yDisplayText)
      ? (item.ret1yTone || "muted")
      : "muted";
    if (mode === "return1y") {
      if (isRated && item.ret1yDisplayText) {
        primaryYieldText = item.ret1yDisplayText;
        primaryYieldTone = item.ret1yTone || "muted";
        subYieldText = item.annSubText || item.statusSub || "";
        subYieldTone = "muted";
      }
    } else if (isRated && item.annDisplayText) {
      primaryYieldText = item.annDisplayText;
      primaryYieldTone = isTop3 ? "gold" : "navy";
      if (item.isWood) {
        subYieldText = item.wood5yText || "近5年 -10.6%";
        subYieldTone = "warn";
      } else if (item.ret1yDisplayText) {
        subYieldText = item.ret1yDisplayText;
        subYieldTone = item.ret1yTone || "muted";
      } else {
        subYieldText = item.statusSub || "";
        subYieldTone = "muted";
      }
    }
    return {
      ...item,
      rank: idx + 1,
      isTop3,
      isUnrated: !isRated,
      isMutedRow: Boolean(item.discontinued || !isRated),
      primaryYieldText,
      primaryYieldTone,
      subYieldText,
      subYieldTone,
    };
  });
}

function resolveGuruInstitution(guruModule, institutionId) {
  const list = guruModule ? guruModule.institutionList : [];
  if (!list.length) return { index: 0, id: "", name: "", org: "", holdings: GURU_EMPTY_HOLDINGS };
  const requestedIdx = list.findIndex((item) => item.id === institutionId);
  const defaultIdx = list.findIndex((item) => item.id === guruModule.defaultId);
  const index = requestedIdx >= 0 ? requestedIdx : Math.max(0, defaultIdx);
  const picked = list[index];
  return {
    index,
    id: picked.id,
    name: picked.name,
    org: picked.org,
    holdings: guruModule.holdingsByInstitution[picked.id] || GURU_EMPTY_HOLDINGS,
  };
}

function buildOverview(snapshot, market) {
  if (market === "hk") {
    // 历史资料无法保证当前招股状态，不给单只新股生成页头结论。
    return {
      metrics: [],
      target: "",
      targetId: "",
      grade: "",
      gradeGroup: "",
      canOpenTarget: false,
      canOpenGrade: false,
    };
  }

  if (market === "us") {
    const items = allItems(snapshot, "us");
    const hot = items.filter((item) => item.group === "hot");
    const seven = items.filter((item) => item.group === "seven");
    // 结论行原来取「全样本综合分最高的那一只」，选出来的是行业观察里的
    // 万事达——底下四张答案卡讲的全是七姐妹和热度三只，页头却挂着一只
    // 一次都没出现过的票，徽章还写着「七姐妹」。这一栏的结论只从七姐妹里选，
    // 七姐妹缺数据时才退到热度三只。
    const best = (list) => [...list]
      .map((item) => ({ item, score: scoreForItem(item).score }))
      .filter((entry) => entry.score != null)
      .sort((left, right) => right.score - left.score)[0]?.item || list[0] || null;
    // 徽章原来按「属于低估七姐妹」写死成「低估可买入」，可下面列表给同一只 Meta
    // 标的是「等回撤」——同一屏两个相反的说法。现在徽章直接用列表里那个策略
    // 结论，挑人也按列表的结论排：可分批观察 > 等回撤 > 风险升高，同档看评分。
    const toneRank = { good: 0, warn: 1, bad: 2 };
    const signalled = seven.map((item) => ({ item, signal: buildStrategySignal(item), score: scoreForItem(item).score }));
    signalled.sort((left, right) => (
      ((toneRank[left.signal.tone] ?? 3) - (toneRank[right.signal.tone] ?? 3))
      || ((right.score ?? -1) - (left.score ?? -1))
    ));
    const leadEntry = signalled[0] || null;
    const lead = leadEntry ? leadEntry.item : (best(hot) || null);
    const leadLabel = leadEntry ? leadEntry.signal.label : (lead ? buildStrategySignal(lead).label : "");
    const leadId = lead ? String(lead.id || lead.code || "") : "";
    // 「七姐妹 7」「热度前三 3」这两格原来单独占一整排，可两个数都是固定的
    // ——七姐妹恒定 7 只、热度前三恒定取 3 只，点开又是下面「七姐妹近期怎么了」
    // 「最热的三只」两张答案卡、以及「分组浏览」里同一个分组，同一件事印三遍。
    // 数字和入口都留给答案卡和分组浏览，这里的结论行只补答案卡没有的：综合分。
    return {
      metrics: [],
      // 页头写代码（MA、GOOGL）就得读的人自己翻译一遍，其它四栏的结论行
      // 写的都是中文名，这里跟上。
      target: lead ? shortCompanyName(lead.name, lead.code || "美股", 6) : "待更新",
      targetId: leadId,
      grade: lead ? (leadLabel || "待定") : "—",
      gradeGroup: leadEntry ? "seven" : "hot",
      canOpenTarget: Boolean(leadId),
      canOpenGrade: Boolean(lead),
    };
  }

  if (market === "a") {
    const items = allItems(snapshot, "a");
    const ranked = [...items]
      .map((item) => ({ item, score: scoreForItem(item).score }))
      .filter((entry) => entry.score != null)
      .sort((left, right) => right.score - left.score);
    const top = ranked[0]?.item || items[0];
    const topId = top ? String(top.id || "") : "";
    // 「收息样本 12」「优等收息 1」这两格原来单独占一整排，可两个数在分组浏览里
    // 一点就能看到、跟这里说的是同一件事，同一个数字印两遍。
    // 结论行原来还挂「收息分75」，下面列表同一只写的是「83分」（分红稳定性），
    // 两个分并排读者会问哪个对；结论行只留徽章。
    return {
      metrics: [],
      target: top ? shortCompanyName(top.name, top.code || "—", 10) : "—",
      grade: top ? (top.badge || "待定") : "—",
      targetId: topId,
      gradeGroup: top?.group || "prime",
      canOpenTarget: Boolean(topId),
      canOpenGrade: Boolean(top?.group),
    };
  }

  if (market === "gold") {
    const gold = snapshot.gold || {};
    const answer = gold.answer || {};
    // 「国际金/盎司 $4416」「人民币金/克 ¥947.1」这两格是裸数字，往下一屏
    // 「现在怎么做」面板里同样两个价、外加一张真实走势图已经摆在那——数字印两遍，
    // 走势图反而要往下翻才看得到。去掉这两格数字，让走势图成为进页面后第一眼
    // 看到的黄金内容。「观察分」不是裸重复（下面拆成国际/人民币两个分），
    // 折进结论行说清是两者综合的一个分。
    return {
      metrics: [],
      target: "黄金",
      targetId: "track",
      // 国际/人民币两个观察分已经画在下方币种卡片里，徽章只留动作——
      // 「等待更好价格 · 观察分XX」一行装不下，分数总被截断。
      // 数据过期时 answer.action 是一整句「数据过期，暂不提供动作」，徽章装不下被截成省略号，
      // 而下面的红色提示条已经把「数据已陈旧」说清楚了，这里只留两个字。
      grade: snapshot.actionsFresh === false
        ? "待更新"
        : (gold.actionsFresh === false ? "资料待补齐" : "历史参考"),
      gradeGroup: "track",
      canOpenTarget: true,
      canOpenGrade: true,
    };
  }

  const profiles = allItems(snapshot, "guru");
  // leader 原本取 profiles[0]，也就是数组里排头的那条（港股组的惠理价值
  // 13.2% 年化）；而正下方第一行「业绩靠前持仓」用的是 daily-answers 里
  // 美股→港股→A股 的取法（德鲁肯米勒 约 30% 年化）。同一屏两处各说一个「领头」，
  // 数还不一样。这里按 daily-answers 的同一条规则取，两处说的是同一个人。
  const leader = ["us", "hk", "a"]
    .map((group) => profiles.find((item) => item.group === group))
    .find(Boolean) || profiles[0];
  const leaderId = leader ? String(leader.id || "") : "";
  const hkCount = profiles.filter((item) => item.group === "hk").length;
  const usCount = profiles.filter((item) => item.group === "us").length;
  const aCount = profiles.filter((item) => item.group === "a").length;
  const topPerf = leader?.badge || leader?.raw?.profile?.performanceValue || "—";
  return {
    metrics: [
      // 光写「3」不知道是 3 什么；跟下面「展开其余 11 家」同一个量词。
      { label: "港股", value: `${hkCount}家`, action: "group", group: "hk", enabled: hkCount > 0 },
      { label: "美股", value: `${usCount}家`, action: "group", group: "us", enabled: usCount > 0 },
      { label: "A股", value: `${aCount}家`, action: "group", group: "a", enabled: aCount > 0 },
    ],
    // 6 个字会把「斯坦利·德鲁肯米勒」削成「斯坦利·德鲁」，看着像个完整名字，
    // 其实是另一个人。放宽到 10 字，真放不下时交给 CSS 的省略号，至少能看出被截了。
    // 一个人名加年化不是「结论」，读者会问结论是什么；跟下面答案卡「业绩靠前持仓」同一个说法。
    label: "业绩靠前",
    target: leader ? shortCompanyName(leader.name, "机构", 10) : "待更新",
    targetId: leaderId,
    grade: topPerf,
    gradeGroup: leader?.group || "hk",
    canOpenTarget: Boolean(leaderId),
    canOpenGrade: Boolean(leader?.group),
  };
}

// 展开层正文按行拆开。空行是段落间隔，不是一行空文字；开头的全角空格是
// 「上一行的补充」（比如某只股票的同期公告），拆成一档更浅的样式，
// 而不是让它和主行一样重。
function sheetLines(text) {
  return String(text || "").split("\n").map((line, index) => {
    const trimmed = line.replace(/^\u3000+/, "");
    return {
      key: `line-${index}`,
      text: trimmed,
      blank: !trimmed,
      sub: trimmed !== line,
    };
  });
}

// 栏目页最底部一行轻量入口，不占正文：看完数据还没有账户 / 想要信息 / 想交流的人，顺手就能点进去。
// 每个栏目只放一条，进的都是 pages/guide 或 pages/community 的二级页。
const NEXT_LINKS = {
  hk: { id: "hk-open", ask: "需要港股渠道参考？", go: "查看港股指引", url: "/pages/guide/index?topic=hk-open&from=section" },
  us: { id: "us-start", ask: "需要美股渠道参考？", go: "查看美股指引", url: "/pages/guide/index?topic=us-start&from=section" },
  a: { id: "a-open", ask: "还没有A股账户？", go: "查看A股开户", url: "/pages/guide/index?topic=a-open&from=section" },
  gold: { id: "info", ask: "查阅海外一手数据？", go: "查看海外访问指引", url: "/pages/guide/index?topic=info&from=section" },
  guru: { id: "community", ask: "想继续交流？", go: "了解会员群", url: "/pages/community/index?from=section" },
};

const VIP_CACHE_KEY = "wangchao_community_vip_v1";

function readIsVip() {
  try {
    if (typeof wx === "undefined" || !wx || typeof wx.getStorageSync !== "function") return false;
    const cached = wx.getStorageSync(VIP_CACHE_KEY);
    return Boolean(cached && cached.paid);
  } catch (_e) {
    return false;
  }
}

function formatHkPlaybookForSection(pb) {
  if (!pb || typeof pb !== "object") return pb;
  const rows = Array.isArray(pb.tierTable) ? pb.tierTable : [];
  const tierTable = rows.map((row) => {
    const shortLabel = String(row.label || "").replace(/倍/g, "x");
    const oneLot = String(row.oneLotText || "—").trim();
    const aTail = String(row.aTailText || "—").trim().replace(/^稳中/, "稳");
    const rawAdv = String(row.leverageAdvice || "").trim();
    let adviceShort = rawAdv;
    if (/10倍融资/.test(rawAdv)) adviceShort = "10倍融资";
    else if (/现金1手/.test(rawAdv)) adviceShort = "现金1手";
    else if (/放弃/.test(rawAdv)) adviceShort = "放弃防破";
    return {
      ...row,
      shortLabel,
      rateText: `${oneLot}/${aTail}`,
      adviceShort,
    };
  });
  return { ...pb, tierTable };
}

const DELIVERY_CARDS = {
  hk: {
    kicker: "自助通道 · 会员通道",
    title: "港股打新 · 落地服务",
    primaryId: "hk-open",
    primaryTag: "自助通道",
    primaryTitle: "港股合规渠道",
    primaryUrl: "/pages/guide/index?topic=hk-open&from=section",
    offlineTag: "会员通道",
    offlineTitle: "付费进群 · 加岳老师",
    remark: "港股打新",
  },
  us: {
    kicker: "自助通道 · 会员通道",
    title: "美股配置 · 落地服务",
    primaryId: "us-start",
    primaryTag: "自助通道",
    primaryTitle: "美股合规与省税",
    primaryUrl: "/pages/guide/index?topic=us-start&from=section",
    offlineTag: "会员通道",
    offlineTitle: "付费进群 · 加岳老师",
    remark: "美股配置",
  },
  a: {
    kicker: "自助通道 · 会员通道",
    title: "A股收息 · 落地服务",
    primaryId: "a-open",
    primaryTag: "自助通道",
    primaryTitle: "A股低佣开户码",
    primaryUrl: "/pages/guide/index?topic=a-open&from=section",
    offlineTag: "会员通道",
    offlineTitle: "付费进群 · 加岳老师",
    remark: "A股收息",
  },
  gold: {
    kicker: "自助通道 · 会员通道",
    title: "黄金配置 · 落地服务",
    primaryId: "a-open",
    primaryTag: "自助通道",
    primaryTitle: "买黄金ETF(518880)",
    primaryUrl: "/pages/guide/index?topic=a-open&from=gold",
    offlineTag: "会员通道",
    offlineTitle: "付费进群 · 加岳老师",
    remark: "水贝买金",
  },
  guru: {
    kicker: "自助通道 · 会员通道",
    title: "名人跟单 · 落地服务",
    primaryId: "guru-radar",
    primaryTag: "自助通道",
    primaryTitle: "私行工具与雷达",
    primaryUrl: "/pages/workspace/index?tab=watch",
    offlineTag: "会员通道",
    offlineTitle: "付费进群 · 加岳老师",
    remark: "名人跟单",
  },
};

const SCENE_ENTRIES = {
  a: { id: "scene_a_cashflow", text: "家庭月领现金流规划 · 反推需要多少本金", url: "/pages/workspace/index?tab=today" },
  hk: { id: "scene_hk_ipo", text: "打新保本涨幅与借钱盈亏测算", url: "/pages/workspace/index?tab=ipo" },
  us: { id: "scene_us_overview", text: "家庭全球资产总账 · 股金配比测算", url: "/pages/workspace/index?tab=overview" },
  gold: { id: "scene_gold_stress", text: "黄金抗跌测算 · 配10%/20%黄金少亏多少", url: "/pages/workspace/index?tab=overview&sub=stress" },
  guru: { id: "scene_guru_watch", text: "机构低估共识雷达 · 哪些好公司正便宜", url: "/pages/workspace/index?tab=watch" },
};

// 跨页内存缓存：同一份快照版本内反复进出某栏目时直接命中，零重复计算。
const SECTION_CACHE = new Map();

function getCachedSectionData(snapshot, market, versionKey) {
  const cacheKey = `${versionKey}|${market}`;
  if (SECTION_CACHE.has(cacheKey)) return SECTION_CACHE.get(cacheKey);
  if (SECTION_CACHE.size > 10) SECTION_CACHE.clear();
  const entry = {
    overview: plainOverview(buildOverview(snapshot, market)),
    sourceLinks: market === "guru" ? marketSources(snapshot, market) : [],
    hkModule: market === "hk" ? buildHkModule(snapshot) : null,
    usModule: market === "us" ? buildUsModule(snapshot) : null,
    aModule: market === "a" ? buildAModule(snapshot) : null,
    goldModule: market === "gold" ? buildGoldModule(snapshot) : null,
    guruModule: market === "guru" ? buildGuruModule(snapshot) : null,
  };
  SECTION_CACHE.set(cacheKey, entry);
  return entry;
}

registerSectionPrewarm((snapshot, market, versionKey) => {
  if (!snapshot || !market || !versionKey) return false;
  getCachedSectionData(snapshot, market, versionKey);
  return true;
});

Page({
  data: {
    market: "hk",
    sectionAdUnitId: PRODUCT.sectionAdUnitId,
    meta: META.hk,
    groups: [],
    overview: {
      metrics: [],
      target: "",
      targetId: "",
      grade: "",
      gradeGroup: "",
      canOpenTarget: false,
      canOpenGrade: false,
    },
    source: "正在读取同步数据",
    freshness: freshnessBanner("正在读取同步数据", "fresh"),
    disclaimer: String(RESEARCH_DISCLAIMER || "").replace(/。$/, ""),
    playbooks: [],
    answers: [],
    deepLinks: [],
    sourceLinks: [],
    // 港股打新专属：原型的「近期申购/中签后」两个视图，只有 market==='hk' 时渲染。
    hkSubTab: "apply",
    hkApplyList: [],
    hkTodayListed: [],
    hkMarketStrip: [],
    hkApplyShown: [],
    hkStaleApplyCount: 0,
    hkShowStaleApply: false,
    hkApplyTiles: [],
    hkFirstDayChart: null,
    hkStageCompare: [],
    hkExitOptions: [],
    hkExitIndex: 0,
    hkExitSelectedId: "",
    hkExitView: null,
    hkExitChart: null,
    hkHistorySummary: [],
    hkHistoryRows: [],
    hkHistoryTotal: 0,
    hkHistoryLimit: 6,
    hkHistorySort: "latest",
    hkShowAllHistory: false,
    hkSponsorRows: [],
    hkCrowdBuckets: [],
    hkIndustryRows: [],
    hkPlaybook: null,
    hkRulesOpen: false,
    hkPipeline: null,
    hkPipelineShown: [],
    hkPipelineOpen: false,
    hkShowAllPipeline: false,
    sectionPlainGuide: null,
    plainGuideOpen: false,
    sectionAnswerBar: "",
    displayMode: "simple",
    sectionReady: false,
    klineHover: null,
    goldKlineAxis: null,
    // 美股专属：深海蓝复利回报主卡 + 极简走势图 + 七大巨头/比价/宽基/全部30只。
    usSubTab: "seven",
    usIndexKey: "spx",
    usPrincipalWan: 10,
    usHorizon: "5y",
    usIndexRange: "5y",
    usIndexChartMode: "line",
    usIndexBoard: null,
    usCompareDim: "val",
    usSevenCompare: null,
    usHeatMode: "day",
    usHeatmap: [],
    usSevenHeatmap: [],
    usAllFilter: "all",
    usAllSort: "default",
    usAllTotal: 0,
    usAllLimit: 8,
    usAllShown: [],
    usShowAllPool: false,
    usEtfList: [],
    usEtfTriCompare: [],
    usSectorDonut: null,
    usTriggerTiles: [],
    usSevenList: [],
    usSevenSummaryBar: null,
    usSevenHint: "",
    usSevenMix: [],
    usHotList: [],
    usHotHint: "",
    usFilingsList: [],
    usFilingsCount: 0,
    // A股收息专属：3大主Tab（收息选股/红利ETF/派息月历）+ 选股内4轻量胶囊（高性价比/高股息/稳分红/全部20只）
    aSubTab: "picks",
    aPickFilter: "low",
    aPickList: [],
    aPickTotal: 0,
    aShowAllPicks: false,
    aUpcomingHero: null,
    aEtfTopYieldText: "4.39%",
    aFunds: [],
    aPrincipalWan: 10,
    aLifeSummary: "",
    aCashHero: null,
    aCalendarMonths: [],
    aCalendarPeakMonths: [],
    aCalendarMonth: 7,
    aCalendarRows: [],
    aUpcomingDividends: [],
    aCalendarSummary: "",
    aHeatMode: "yield",
    aHeatmap: [],
    aAllFilter: "all",
    aAllSort: "default",
    aAllTotal: 0,
    aAllShown: [],
    aShowAllPool: false,
    aTriggerTiles: [],
    aYieldList: [],
    aFundId: "515180",
    aFundTabs: [],
    aFund: null,
    aFundChartMode: "line3m",
    hkReturnDist: null,
    // 黄金追踪专属：顶部支持 上海金(cny) / 国际金(usd) / 水贝金(shuibei) 三档切换。
    goldCurrency: "cny",
    goldPeriod: "quarter",
    goldChartMode: "line",
    goldHasKline: false,
    goldKlineSrc: "",
    goldKlineLegend: null,
    goldQuotes: [],
    goldActiveQuote: null,
    goldPeerQuote: null,
    goldPeerCompare: null,
    goldZoneTone: "caution",
    goldCurrencyLabel: "",
    goldPeriods: [],
    goldChart: null,
    goldChartNote: "",
    goldLadder: null,
    goldThermometer: null,
    goldParityLine: "",
    goldParityCard: null,
    goldCompareTiles: [],
    goldMacroItems: [],
    goldForceBars: [],
    goldActionCard: null,
    goldMacroOpen: false,
    goldSpreadBadge: "",
    goldReturnPills: [],
    goldGauge: null,
    // 机构持仓专属：模仿富途「明星机构持仓」，一进来直接看各家机构重仓，点铭牌秒切。
    guruSubTab: "holdings",
    guruTrendRows: [],
    guruQuarterFilter: "all",
    guruQuarterPills: [],
    guruQuarterRows: [],
    guruQuarterSummary: "",
    guruOverlapRows: [],
    guruActionDonut: null,
    guruActionBars: [],
    guruSoldPills: [],
    guruPeriodBadge: "",
    guruHeroTitle: "",
    guruStyleTag: "",
    guruSingleSizeText: "",
    guruHoldingsFilter: "all",
    guruNewAddCount: 0,
    guruTrendTitle: "持仓变化",
    guruTrendHint: "",
    guruTrendEmptyText: "正在读取披露资料",
    guruInstitutionList: [],
    guruInstitutionListShown: [],
    guruLeaderboardRows: [],
    guruInstitutionTotal: 0,
    guruPillSort: "annualized",
    guruMarketFilter: "all",
    guruRatedCount: 0,
    guruYieldBoard: null,
    guruInstitutionExpanded: false,
    guruInstitutionIndex: 0,
    guruInstitutionId: "",
    guruInstitutionName: "",
    guruInstitutionOrg: "",
    guruHoldingsTotal: 0,
    guruHoldingsRowsShown: [],
    guruHoldingsExpanded: false,
    guruConcentration: null,
    guruSectorMix: [],
    guruFilingNote: "",
    guruHoldingsHint: "",
    guruHoldingStats: [],
    guruIsLive: false,
    guruHistoryChart: null,
    guruHistoryRowsData: [],
    guruHistoryHoldings: [],
    guruHistoryHint: "",
    guruHistoryChartEmptyText: "",
    // 策略摘要、数据出处不是机构持仓这一栏要立刻看到的内容，收进底部
    // 可展开区域，默认收起。
    guruMoreOpen: false,
    dataAsOf: "",
    // 只有黄金栏目页会用到；其余四栏恒为 null，wx:if 直接整块不渲染。
    // 展开层。wx.showModal 会把 content 里的 \n 当成空格吞掉——七姐妹那张卡
    // 十几行事实会连成一堵墙，这是用户花钱买的正文，不能这么给。
    // 所以自己渲染：每行一个 text，空行留白，缩进行降一级。
    answerSheet: null,
    sceneEntry: null,
    nextLink: null,
    deliveryCard: null,
    isVip: false,
    holidayFooterNote: "",
    yueQrVisible: false,
    yueQrRemark: "",
  },
  onLoad(options = {}) {
    const market = META[options.market] ? options.market : "hk";
    const playbooks = market === "guru"
      ? MASTER_PLAYBOOKS.map((item) => ({
        id: item.id,
        name: item.name,
        tag: item.tag,
        principle: item.principle,
        sensitivity: item.sensitivity,
        valueLens: item.valueLens,
        doNot: item.doNot,
        sourceNote: item.sourceNote,
      }))
      : [];
    const nextLink = market === "guru" && !PRODUCT.showPaidCommunity ? null : (NEXT_LINKS[market] || null);
    const deliveryCard = DELIVERY_CARDS[market] || null;
    const sceneEntry = SCENE_ENTRIES[market] || null;
    const displayMode = getDisplayMode();
    const isVip = readIsVip();
    const sectionPlainGuide = buildSectionPlainGuide(market);
    this._targetMarket = market;
    this._klineRects = Object.create(null);
    this._klineRectQuerying = Object.create(null);
    this._klineTouchOrigin = null;
    this._klineLastMoveAt = 0;
    this._usIndexKlinePoints = [];
    this._aFundKlinePoints = [];
    this._usEtfHydrated = false;
    this._usAllHydrated = false;
    this._aTabLoaded = Object.create(null);
    this._guruHistoryInstId = "";
    this._guruPillSortDirty = false;
    wx.setNavigationBarTitle({ title: META[market].title });
    track("section_open", { market: String(market), from: "direct" });
    const initPatch = {
      market,
      meta: META[market],
      playbooks,
      sceneEntry,
      nextLink,
      deliveryCard,
      isVip,
      yueQrVisible: false,
      yueQrRemark: "",
      displayMode,
      sectionPlainGuide,
    };
    this.setData(initPatch);
    if (this._sentViewData) {
      Object.assign(this._sentViewData, initPatch);
    }
    if (SECTION_CACHE.size === 0 && typeof wx !== "undefined" && wx && typeof wx.canIUse === "function" && typeof setTimeout === "function") {
      setTimeout(() => this.refresh(), 16);
      return;
    }
    this.refresh();
  },
  onShow() {
    const mode = getDisplayMode();
    const isVip = readIsVip();
    const patch = {};
    if (mode !== this.data.displayMode) patch.displayMode = mode;
    if (isVip !== Boolean(this.data.isVip)) patch.isVip = isVip;
    if (Object.keys(patch).length) {
      this.setData(patch);
    }
  },
  onUnload() {
    if (this._klineHideTimer) clearTimeout(this._klineHideTimer);
  },
  onPullDownRefresh() {
    this.refresh(() => wx.stopPullDownRefresh(), true);
  },
  retryFreshness() { this.refresh(null, true); },
  // 和新闻资讯页同一套交互：小程序打不开任意外链，来源只能复制出去自己核对。
  copySourceLink(event) {
    const url = String(event.currentTarget.dataset.url || "");
    if (!url) return;
    track("news_source_copy", { market: String(this.data.market || "") });
    wx.setClipboardData({
      data: url,
      success: () => wx.showToast({ title: "已复制来源链接", icon: "success" }),
      fail: () => wx.showToast({ title: "复制失败", icon: "none" }),
    });
  },
  buildDeepLinks(snapshot, market) {
    if (market === "hk") {
      const stats = buildHkHistoryStats(snapshot);
      // 「在售新股」分组一直存在（值得打/暂缓观察/暂不建议全在里面），但
      // catalog:false 让它进不了下面的分组网格，之前也没有别的入口指向它——
      // 用户点不进这个分组，只能靠改 URL。这里补一张卡片当入口，用真实计数
      // 拼说明文字，不编内容。
      const hkGroups = groupDefinitions(snapshot, "hk");
      const countOf = (id) => hkGroups.find((item) => item.id === id)?.count || 0;
      const liveCount = countOf("live");
      const liveBreakdown = [
        countOf("worth") ? `值得打 ${countOf("worth")}` : null,
        countOf("caution") ? `暂缓观察 ${countOf("caution")}` : null,
        countOf("avoid") ? `暂不建议 ${countOf("avoid")}` : null,
      ].filter(Boolean).join(" · ");
      const settledCount = countOf("settled");
      return [
        {
          id: "history",
          group: "ended",
          title: "历史样本对照",
          help: stats.summary,
          enabled: stats.sampleCount > 0,
        },
        {
          id: "live",
          group: "live",
          title: "在售新股",
          help: liveCount > 0 ? `在售 ${liveCount} 只 · ${liveBreakdown}` : "当前没有在售新股",
          enabled: liveCount > 0,
        },
        {
          id: "settled",
          group: "settled",
          title: "申购结束观察",
          help: settledCount > 0 ? `已配发 ${settledCount} 只 · 上市前夜暗盘/首日观察中` : "暂无已配发新股",
          enabled: settledCount > 0,
        },
      ];
    }
    if (market === "us") {
      return [
        {
          id: "hot10",
          group: "hot10",
          title: "热度前十",
          help: "公开热度横向比较，热度≠买入信号",
          enabled: true,
        },
        {
          id: "value",
          group: "value",
          title: "性价比观察",
          help: "质量·估值·热度综合排序，非收益承诺",
          enabled: true,
        },
      ];
    }
    if (market === "guru") {
      return [{
        id: "overlap",
        group: "overlap",
        title: "交叉重叠",
        help: "多机构共同持有，仅供研究对照",
        enabled: true,
      }];
    }
    return [];
  },
  refresh(done, force = false) {
    const reqMarket = this._targetMarket || this.data.market;
    loadSnapshot((snapshot, source, meta = {}) => {
      const market = this._targetMarket || this.data.market;
      const versionKey = meta.versionKey || snapshotVersionKey(snapshot, meta.kind);
      if (!force && versionKey && versionKey === this._renderedKey) return;
      this._renderedKey = versionKey;

      const isDedicated = ["hk", "us", "a", "gold", "guru"].includes(market);
      const deepLinks = isDedicated ? [] : this.buildDeepLinks(snapshot, market)
        .map((item) => ({ ...item, icon: tileIcon(item.group) }));
      const answers = isDedicated ? [] : buildDailyAnswers(snapshot, market, { holdings: listHoldings() });
      const coveredGroups = new Set([
        ...deepLinks.filter((item) => item.enabled).map((item) => item.group),
        ...answers.filter((item) => item.enabled && item.action === "group" && item.group).map((item) => item.group),
      ]);
      const groups = isDedicated ? [] : groupDefinitions(snapshot, market)
        .filter((item) => item.count > 0 && item.catalog !== false && !coveredGroups.has(item.id))
        .map((item) => ({ ...item, icon: tileIcon(item.id) }));

      const cached = getCachedSectionData(snapshot, market, versionKey);
      this._cachedSources = cached.sourceLinks || [];
      const dataAsOf = marketReferenceAsOf(snapshot, market, meta.kind);
      const closeDateHint = market === "gold"
        ? String((snapshot && snapshot.gold && snapshot.gold.quotes && (snapshot.gold.quotes.domestic?.asOf || snapshot.gold.quotes.international?.asOf)) || dataAsOf)
        : dataAsOf;
      const nextFreshness = freshnessBanner(source, meta.kind, {
        market,
        updatedAt: snapshot && snapshot.updatedAt,
        closeDate: closeDateHint,
      });
      const holidayFooterNote = (nextFreshness && nextFreshness.show && nextFreshness.tone === "muted" && nextFreshness.label)
        ? String(nextFreshness.label).replace(/\s*·\s*最近收盘/, "，最近收盘")
        : "";
      const patch = {
        market,
        meta: this.data.meta,
        displayMode: getDisplayMode(),
        isVip: readIsVip(),
        sectionReady: true,
        nextLink: this.data.nextLink,
        overview: cached.overview,
        answers: this.data.market === "guru" ? [] : answers,
        source,
        freshness: nextFreshness,
        holidayFooterNote,
        dataAsOf,
        sectionPlainGuide: buildSectionPlainGuide(market),
      };
      if (market === "guru") patch.playbooks = this.data.playbooks;
      if (!isDedicated) {
        patch.groups = groups;
        patch.deepLinks = deepLinks;
      }

      if (market === "hk" && cached.hkModule) {
        const hkModule = cached.hkModule;
        this._hkModule = hkModule;
        const hkPipe = hkModule.pipeline || null;
        const hkPipeMeta = hkPipe
          ? { summaryBadge: hkPipe.summaryBadge, hearingPassedCount: hkPipe.hearingPassedCount }
          : null;
        Object.assign(patch, {
          sectionAnswerBar: hkModule.answerBar || "",
          hkMarketStrip: hkModule.hkMarketStrip || [],
          hkTodayListed: hkModule.todayListed || [],
          hkPipeline: hkPipeMeta,
          hkPipelineShown: hkPipe ? (this.data.hkShowAllPipeline ? hkPipe.items : hkPipe.items.slice(0, 5)) : [],
          hkApplyShown: this.data.hkShowStaleApply ? hkModule.applyList : (hkModule.freshApplyList || hkModule.applyList),
          hkStaleApplyCount: hkModule.staleApplyCount || 0,
          hkFirstDayChart: hkModule.firstDayChart,
          hkHistoryRows: slimHkHistoryRows((hkModule.historyRowsAll || hkModule.historyRows || []).slice(0, 6), 4),
          hkHistoryTotal: hkModule.historyTotal || (hkModule.historyRowsAll || hkModule.historyRows || []).length,
        });
        if (this.data.hkSubTab === "exit") {
          this._hkExitList = hkModule.exitList;
          const hkSelection = resolveHkExitSelection(hkModule.exitList, this.data.hkExitSelectedId);
          const sortedHist = sortHkHistoryRows(hkModule.historyRowsAll || hkModule.historyRows || [], this.data.hkHistorySort);
          const histLimit = Math.max(6, Number(this.data.hkHistoryLimit) || 6);
          const shownHist = slimHkHistoryRows(sortedHist.slice(0, histLimit), 4);
          Object.assign(patch, {
            hkStageCompare: hkModule.stageCompare || [],
            hkReturnDist: hkModule.returnDist || null,
            hkExitOptions: hkModule.exitList.map((item) => ({ id: item.id, text: item.text })),
            hkExitIndex: hkSelection.index,
            hkExitSelectedId: hkSelection.id,
            hkExitView: hkSelection.view,
            hkExitChart: hkModule.exitChart,
            hkHistorySummary: hkModule.historySummary || [],
            hkHistoryRows: shownHist,
            hkHistoryTotal: hkModule.historyTotal || sortedHist.length,
            hkShowAllHistory: shownHist.length >= sortedHist.length,
          });
        } else if (this.data.hkSubTab === "sponsors") {
          Object.assign(patch, {
            hkPlaybook: hkModule.playbook || null,
            hkSponsorRows: hkModule.sponsorRows || [],
            hkCrowdBuckets: hkModule.crowdBuckets || [],
            hkIndustryRows: hkModule.industryRows || [],
          });
        }
      } else if (market === "us" && cached.usModule) {
        const usModule = cached.usModule;
        const needFullEtf = this.data.usSubTab === "etf";
        this._usEtfHydrated = needFullEtf;
        this._usAllHydrated = this.data.usSubTab === "all";
        const liteEtfs = needFullEtf
          ? (usModule.etfList || [])
          : (usModule.etfList || []).map(({ sparkSrc: _s, ...lite }) => lite);
        const usBoard = usModule.buildIndexBoard
          ? usModule.buildIndexBoard(
            this.data.usIndexKey,
            this.data.usIndexRange,
            this.data.usIndexChartMode,
            this.data.usPrincipalWan,
            this.data.usHorizon,
          )
          : null;
        this._usIndexKlinePoints = usModule.getIndexKlinePoints
          ? usModule.getIndexKlinePoints(
            this.data.usIndexKey,
            this.data.usIndexRange,
            this.data.usIndexChartMode,
            this.data.usPrincipalWan,
            this.data.usHorizon,
          )
          : [];
        Object.assign(patch, {
          sectionAnswerBar: usModule.answerBar || "",
          usSevenList: slimUsSevenRows(usModule.sevenList),
          usSevenSummaryBar: usModule.sevenSummaryBar || null,
          usEtfList: liteEtfs,
          usEtfTriCompare: usModule.etfTriCompare || [],
          usIndexBoard: usBoard,
        });
        if (this.data.usSubTab === "compare") {
          patch.usSevenCompare = usModule.sevenCompare || null;
          if (this.data.usCompareDim === "filings") patch.usFilingsList = usModule.filingsFeed || [];
        }
        if (this.data.usSubTab === "hot") patch.usHotList = usModule.hotList;
        if (this.data.usSubTab === "filings") patch.usFilingsList = usModule.filingsFeed || [];
        if (this.data.usSubTab === "all") {
          const fullUs = this.applyUsView(usModule.allList, this.data.usAllFilter, this.data.usAllSort);
          this._usAllList = fullUs;
          const usLimit = Math.max(8, Number(this.data.usAllLimit) || 8);
          patch.usAllTotal = fullUs.length;
          patch.usAllShown = slimUsAllRows(fullUs.slice(0, usLimit));
          patch.usShowAllPool = patch.usAllShown.length >= fullUs.length;
          patch.usSectorDonut = usModule.sectorDonut || null;
        }
        this._usModule = usModule;
      } else if (market === "a" && cached.aModule) {
        const aModule = cached.aModule;
        this._aModule = aModule;
        const wan = this.data.aPrincipalWan || 10;
        const pickFilter = this.data.aPickFilter || "low";
        const pickSource = this.resolveAPickPool(aModule, pickFilter);
        const pickWithWan = slimAPickRows(withPrincipalWan(pickSource, wan));
        this._aPickFull = pickWithWan;
        const showAllP = this.data.aShowAllPicks || pickFilter === "stable" || pickFilter === "yield";
        const isEtfTab = this.data.aSubTab === "etf";
        const selectedFund = isEtfTab
          ? (aModule.getFundById ? aModule.getFundById(this.data.aFundId) : aModule.fund)
          : null;
        const activeFundId = (selectedFund && selectedFund.id) || this.data.aFundId || "515180";
        this._aFundKlinePoints = isEtfTab && aModule.getFundKlinePoints
          ? aModule.getFundKlinePoints(activeFundId, this.data.aFundChartMode)
          : [];
        this._aTabLoaded = {
          picks: wan,
          etf: isEtfTab ? 1 : 0,
          calendar: this.data.aSubTab === "calendar" ? wan : 0,
        };
        Object.assign(patch, {
          sectionAnswerBar: aModule.answerBar || "",
          aUpcomingHero: aModule.upcomingHero || null,
          aEtfTopYieldText: aModule.etfTopYieldText || "4.39%",
          aPickList: showAllP ? pickWithWan : pickWithWan.slice(0, 8),
          aPickTotal: pickWithWan.length,
          aLifeSummary: buildLifeSummaryLine(pickSource, wan),
          aCashHero: buildACashHero(pickSource, wan, aModule.bondYield10y),
          aFundId: activeFundId,
          aFundTabs: aModule.fundTabs || [],
          aFunds: aModule.funds || [],
          aFund: isEtfTab ? slimAFundForMode(selectedFund, this.data.aFundChartMode) : null,
        });
        if (this.data.aSubTab === "calendar") {
          const cal = aModule.calendar;
          const m = cal.byMonth.has(this.data.aCalendarMonth) && (cal.byMonth.get(this.data.aCalendarMonth) || []).length
            ? this.data.aCalendarMonth
            : cal.defaultMonth;
          patch.aCalendarMonths = cal.months;
          patch.aCalendarPeakMonths = cal.peakMonths || [];
          patch.aCalendarMonth = m;
          patch.aCalendarSummary = cal.summaryText;
          patch.aCalendarRows = formatCalendarRows(cal.byMonth.get(m) || [], wan);
          patch.aUpcomingDividends = cal.upcomingRows || [];
        }
      } else if (market === "gold" && cached.goldModule) {
        const goldModule = cached.goldModule;
        this._goldModule = goldModule;
        const activeCur = ((this.data.goldCurrency === "cny" || this.data.goldCurrency === "shuibei") && !goldModule.perCurrency.cny?.periods?.length && goldModule.perCurrency.usd?.periods?.length)
          ? "usd"
          : this.data.goldCurrency;
        const goldView = resolveGoldView(goldModule, activeCur, this.data.goldPeriod);
        const rawGMode = this.data.goldChartMode || "line";
        const gMode = (rawGMode === "dayK" || rawGMode === "weekK")
          ? (goldView.hasKline ? rawGMode : "line")
          : "line";
        const isLineMode = gMode === "line";
        this._goldKlinePoints = isLineMode
          ? (goldView.chartPoints || [])
          : (gMode === "weekK" ? goldView.klineWeeklyPoints : goldView.klineDailyPoints);
        Object.assign(patch, {
          sectionAnswerBar: goldModule.answerBar || "",
          goldCurrency: activeCur,
          goldChartMode: gMode,
          goldHasKline: goldView.hasKline,
          goldKlineSrc: isLineMode ? "" : (gMode === "weekK" ? goldView.klineWeeklySrc : goldView.klineDailySrc),
          goldKlineAxis: isLineMode ? null : (gMode === "weekK" ? goldView.klineWeeklyAxis : goldView.klineDailyAxis),
          goldQuotes: goldModule.quotes,
          goldActiveQuote: goldView.activeQuote || null,
          goldPeerQuote: goldView.peerQuote || null,
          goldPeerCompare: goldView.peerCompare || null,
          goldParityCard: goldModule.parityCard || null,
          goldMacroItems: goldModule.macroItems || [],
          goldActionCard: goldView.actionCard || null,
          goldPeriod: goldView.period,
          goldZoneTone: goldView.zoneTone,
          goldCurrencyLabel: goldView.currencyLabel,
          goldPeriods: goldView.periods,
          goldChart: isLineMode ? goldView.chart : null,
          goldChartNote: goldView.chartNote,
          goldThermometer: goldView.thermometer,
        });
      } else if (market === "guru" && cached.guruModule) {
        const guruModule = cached.guruModule;
        this._guruModule = guruModule;
        const guruSelection = resolveGuruInstitution(guruModule, this.data.guruInstitutionId || guruModule.defaultId);
        this._guruHoldingsRows = guruSelection.holdings.rows;
        const hFilter = this.data.guruHoldingsFilter || "all";
        const hFiltered = filterGuruHoldings(guruSelection.holdings.rows, hFilter, this.data.guruHoldingsExpanded);
        const leaderboardRows = buildGuruLeaderboardRows(
          guruModule.institutionList,
          this.data.guruPillSort,
          this.data.guruMarketFilter,
        );
        this._guruPillSortDirty = this.data.guruSubTab !== "history";
        this._guruHistoryInstId = this.data.guruSubTab === "history" ? guruSelection.id : "";
        Object.assign(patch, {
          sectionAnswerBar: guruModule.answerBar || "",
          sourceLinks: this.data.guruMoreOpen ? cached.sourceLinks : [],
          guruLeaderboardRows: slimGuruLeaderboardRows(leaderboardRows),
          guruInstitutionTotal: guruModule.institutionList.length,
          guruRatedCount: guruModule.ratedCount || 0,
          guruInstitutionIndex: guruSelection.index,
          guruInstitutionId: guruSelection.id,
          guruInstitutionName: guruSelection.name,
          guruInstitutionOrg: guruSelection.org,
          guruHeroTitle: guruSelection.holdings.heroTitle || guruSelection.name,
          guruStyleTag: guruSelection.holdings.styleTag || "",
          guruSingleSizeText: guruSelection.holdings.singleSizeText || "",
          guruNewAddCount: guruSelection.holdings.newAddCount || 0,
          guruHoldingsFilter: hFilter,
          guruHoldingsTotal: hFiltered.total,
          guruHoldingsRowsShown: hFiltered.shown,
          guruSoldPills: guruSelection.holdings.soldPills || [],
          guruPeriodBadge: guruSelection.holdings.periodBadge || "",
          guruConcentration: guruSelection.holdings.concentration || null,
          guruYieldBoard: guruSelection.holdings.yieldBoard || null,
          guruFilingNote: guruSelection.holdings.filingNote || "",
          guruHoldingsHint: guruSelection.holdings.hint,
          guruIsLive: guruSelection.holdings.isLive,
        });
        if (this.data.guruSubTab === "trend") {
          const qFilter = this.data.guruQuarterFilter || "all";
          const qMap = guruModule.quarterlyRowsByFilter || {};
          Object.assign(patch, {
            guruTrendRows: guruModule.trendRows,
            guruQuarterPills: guruModule.quarterlyPills || [],
            guruQuarterRows: qMap[qFilter] || qMap.all || [],
            guruQuarterSummary: guruModule.quarterlySummary || "",
            guruActionBars: guruModule.actionBars || [],
            guruOverlapRows: guruModule.overlapRows || [],
            guruActionDonut: null,
            guruTrendTitle: guruModule.trendTitle,
            guruTrendHint: guruModule.trendHint,
            guruTrendEmptyText: guruModule.trendEmptyText,
          });
        } else if (this.data.guruSubTab === "history") {
          const sortedInstList = this.sortGuruInstitutionList(guruModule.institutionList, this.data.guruPillSort);
          Object.assign(patch, {
            guruInstitutionList: slimGuruPillRows(sortedInstList),
            guruHistoryChart: guruSelection.holdings.historyChart,
            guruHistoryRowsData: (guruSelection.holdings.historyRowsData || []).slice(0, 5),
            guruHistoryHoldings: guruSelection.holdings.historyFallbackHoldings || [],
            guruHistoryHint: guruSelection.holdings.historyHint,
            guruHistoryChartEmptyText: guruSelection.holdings.historyChartEmptyText,
          });
        }
      }

      setDataIfChanged(this, patch);
    }, done, { force, market: reqMarket });
  },
  togglePlainGuide() {
    this.setData({ plainGuideOpen: !this.data.plainGuideOpen });
  },
  openPlainGuideSheet() {
    const pg = this.data.sectionPlainGuide;
    if (!pg) return;
    this.setData({
      answerSheet: {
        title: `${this.data.meta?.title || "栏目"} · 快速看图指南`,
        lines: [
          { key: "g1", text: pg.whatText || "" },
          { key: "g2", blank: true },
          { key: "g3", text: pg.howText || "" },
        ],
        confirmLabel: "知道了",
      },
    });
  },
  toggleHkRules() {
    this.setData({ hkRulesOpen: !this.data.hkRulesOpen });
  },
  switchHkSubTab(event) {
    const id = event.currentTarget.dataset.id;
    if (!id || id === this.data.hkSubTab) return;
    const patch = { hkSubTab: id };
    const mod = this._hkModule;
    if (id === "exit" && mod && !this.data.hkStageCompare.length) {
      this._hkExitList = mod.exitList;
      const hkSelection = resolveHkExitSelection(mod.exitList, this.data.hkExitSelectedId);
      const sortedHist = sortHkHistoryRows(mod.historyRowsAll || mod.historyRows || [], this.data.hkHistorySort);
      const histLimit = Math.max(6, Number(this.data.hkHistoryLimit) || 6);
      const alreadyHasInitial = this.data.hkHistorySort === "latest"
        && histLimit === 6
        && Array.isArray(this.data.hkHistoryRows)
        && this.data.hkHistoryRows.length === Math.min(6, sortedHist.length);
      Object.assign(patch, {
        hkStageCompare: mod.stageCompare || [],
        hkReturnDist: mod.returnDist || null,
        hkExitOptions: mod.exitList.map((item) => ({ id: item.id, text: item.text })),
        hkExitIndex: hkSelection.index,
        hkExitSelectedId: hkSelection.id,
        hkExitView: hkSelection.view,
        hkExitChart: mod.exitChart,
        hkHistorySummary: mod.historySummary || [],
        hkHistoryTotal: mod.historyTotal || sortedHist.length,
        hkShowAllHistory: histLimit >= sortedHist.length,
      });
      if (!alreadyHasInitial) {
        patch.hkHistoryRows = slimHkHistoryRows(sortedHist.slice(0, histLimit), 4);
      }
    } else if (id === "sponsors" && mod && !this.data.hkSponsorRows.length) {
      Object.assign(patch, {
        hkPlaybook: mod.playbook || null,
        hkSponsorRows: mod.sponsorRows || [],
        hkCrowdBuckets: mod.crowdBuckets || [],
        hkIndustryRows: mod.industryRows || [],
      });
    }
    this.setData(patch);
    track("section_tab", { market: "hk", tab: String(id) });
  },
  selectHkExit(event) {
    const list = this._hkExitList || (this._hkModule && this._hkModule.exitList) || [];
    const picked = list[Number(event.detail.value)];
    if (!picked) return;
    const selection = resolveHkExitSelection(list, picked.id);
    this.setData({
      hkExitIndex: selection.index,
      hkExitSelectedId: selection.id,
      hkExitView: selection.view,
    });
    track("section_hk_exit_select", { id: String(picked.id) });
  },
  openHkDetail(event) {
    const id = event.currentTarget.dataset.id;
    if (!id) return;
    this.openDetail(id, "section_hk_apply");
  },
  toggleHkStaleApply() {
    const next = !this.data.hkShowStaleApply;
    const mod = this._hkModule;
    const nonListed = mod ? (mod.applyList || []).filter((r) => !r.isAlreadyListed) : [];
    this.setData({
      hkShowStaleApply: next,
      hkApplyShown: mod ? (next ? nonListed : (mod.freshApplyList || nonListed)) : (this.data.hkApplyShown || []),
    });
  },
  toggleHkPipelineOpen() {
    this.setData({ hkPipelineOpen: !this.data.hkPipelineOpen });
  },
  toggleHkPipelineAll() {
    const pipe = (this._hkModule && this._hkModule.pipeline) || this.data.hkPipeline;
    if (!pipe || !Array.isArray(pipe.items)) return;
    const next = !this.data.hkShowAllPipeline;
    this.setData({
      hkShowAllPipeline: next,
      hkPipelineShown: next ? pipe.items : pipe.items.slice(0, 5),
    });
  },
  openHkPipelineSheet(event) {
    const id = String(event.currentTarget.dataset.id || "");
    const fallbackName = String(event.currentTarget.dataset.name || "");
    const fallbackUrl = String(event.currentTarget.dataset.url || "");
    const pipe = (this._hkModule && this._hkModule.pipeline) || this.data.hkPipeline;
    const list = (pipe && Array.isArray(pipe.items)) ? pipe.items : (this.data.hkPipelineShown || []);
    const item = list.find((it) => it && ((id && String(it.id) === id) || (fallbackName && it.name === fallbackName)))
      || (fallbackName ? { name: fallbackName, fullName: fallbackName, phipPdfUrl: fallbackUrl } : null);
    if (!item) return;
    const lines = [
      { key: "p-name", text: `公司全称：${item.fullName || item.name}` },
      { key: "p-ind", text: `所属行业：${item.industry || "综合企业"}` },
      { key: "p-status", text: `当前状态：${item.statusPill || "已通过港交所聆讯"}${item.phipDate ? `（${item.phipDate} 过聆讯）` : ""}` },
      { key: "p-sponsor", text: `保荐/承销：${item.sponsor || "详见港交所聆讯资料"}` },
      ...(item.applyDate ? [{ key: "p-apply", text: `主板递表日期：${item.applyDate}` }] : []),
      { key: "p-gap", blank: true },
      { key: "p-tip", sub: true, text: "该公司尚未正式公布招股价格与一手入场费，开启公开招股后将自动转入上方「招股中」列表。" },
    ];
    this.setData({
      answerSheet: {
        title: `${item.name} · 过聆讯摘要`,
        lines,
        confirmLabel: item.phipPdfUrl ? "复制港交所聆讯链接" : "知道了",
        action: item.phipPdfUrl ? "copyUrl" : "",
        copyUrl: item.phipPdfUrl || "",
        copyToast: `已复制${String(item.name || "聆讯").slice(0, 6)}招股书`,
      },
    });
  },
  copyHkPhipLink(event) {
    this.openHkPipelineSheet(event);
  },
  toggleHkHistoryAll() {
    const rawHist = (this._hkModule && (this._hkModule.historyRowsAll || this._hkModule.historyRows)) || this.data.hkHistoryRows || [];
    const sortedHist = sortHkHistoryRows(rawHist, this.data.hkHistorySort);
    const total = sortedHist.length;
    const curShown = (this.data.hkHistoryRows || []).length;
    if (curShown >= total) {
      const resetLimit = Math.min(total, 6);
      this.setData({
        hkHistoryLimit: resetLimit,
        hkShowAllHistory: resetLimit >= total,
        hkHistoryRows: slimHkHistoryRows(sortedHist.slice(0, resetLimit), 4),
      });
      return;
    }
    const nextLimit = Math.min(total, curShown + 15);
    const patch = {
      hkHistoryLimit: nextLimit,
      hkShowAllHistory: nextLimit >= total,
    };
    const added = sortedHist.slice(curShown, nextLimit);
    for (let i = 0; i < added.length; i += 1) {
      patch[`hkHistoryRows[${curShown + i}]`] = slimHkHistoryRow(added[i], curShown + i < 4);
    }
    this.setData(patch);
  },
  sortHkHistory(event) {
    const sortId = String(event.currentTarget.dataset.sort || "latest");
    if (sortId === this.data.hkHistorySort) return;
    const rawHist = (this._hkModule && (this._hkModule.historyRowsAll || this._hkModule.historyRows)) || [];
    const sortedHist = sortHkHistoryRows(rawHist, sortId);
    const nextLimit = Math.min(sortedHist.length, 6);
    this.setData({
      hkHistorySort: sortId,
      hkHistoryLimit: nextLimit,
      hkShowAllHistory: nextLimit >= sortedHist.length,
      hkHistoryRows: slimHkHistoryRows(sortedHist.slice(0, nextLimit), 4),
    });
    track("section_tab", { market: "hk", tab: `hist_${sortId}` });
  },
  switchUsSubTab(event) {
    const id = event.currentTarget.dataset.id;
    if (!id || id === this.data.usSubTab) return;
    const patch = { usSubTab: id };
    const mod = this._usModule;
    if (id === "etf" && mod && !this._usEtfHydrated) {
      patch.usEtfList = mod.etfList || [];
      this._usEtfHydrated = true;
    }
    if (id === "compare" && mod) {
      if (!this.data.usSevenCompare) patch.usSevenCompare = mod.sevenCompare || null;
    }
    if (id === "hot" && !this.data.usHotList.length && mod) {
      patch.usHotList = mod.hotList;
    }
    if ((id === "filings" || (id === "compare" && this.data.usCompareDim === "filings")) && !this.data.usFilingsList.length && mod) {
      patch.usFilingsList = mod.filingsFeed || [];
    }
    if (id === "all" && mod && !this._usAllHydrated) {
      const fullUs = this.applyUsView(mod.allList, this.data.usAllFilter, this.data.usAllSort);
      this._usAllList = fullUs;
      const usLimit = Math.max(8, Number(this.data.usAllLimit) || 8);
      patch.usAllTotal = fullUs.length;
      patch.usAllShown = slimUsAllRows(fullUs.slice(0, usLimit));
      patch.usShowAllPool = patch.usAllShown.length >= fullUs.length;
      patch.usSectorDonut = mod.sectorDonut || null;
      this._usAllHydrated = true;
    }
    this.setData(patch);
    track("section_tab", { market: "us", tab: String(id) });
  },
  switchUsCompareDim(event) {
    const dim = String(event.currentTarget.dataset.dim || "val");
    if (dim === this.data.usCompareDim) return;
    const patch = { usCompareDim: dim };
    if (dim === "filings" && !this.data.usFilingsList.length && this._usModule) {
      patch.usFilingsList = this._usModule.filingsFeed || [];
    }
    this.setData(patch);
    track("section_tab", { market: "us", tab: `cmp_${dim}` });
  },
  switchUsHeatMode(event) {
    const mode = String(event.currentTarget.dataset.mode || "day");
    if (mode === this.data.usHeatMode) return;
    this.setData({
      usHeatMode: mode,
      usHeatmap: buildUsHeatmap((this._usModule && this._usModule.allList) || [], mode),
    });
    track("section_tab", { market: "us", tab: `heat_${mode}` });
  },
  // 借鉴集思录高密度横向对比：多维筛选 + 一键排序美股全池。
  applyUsSort(list, sortId) {
    const rows = Array.isArray(list) ? list.slice() : [];
    if (sortId === "perf60") {
      return rows.sort((a, b) => (b.sortPerf60 ?? -1e9) - (a.sortPerf60 ?? -1e9));
    }
    if (sortId === "ret1y") {
      return rows.sort((a, b) => (b.sortRet1y ?? -1e9) - (a.sortRet1y ?? -1e9));
    }
    if (sortId === "ma200") {
      return rows.sort((a, b) => (a.sortMa200Gap ?? 1e9) - (b.sortMa200Gap ?? 1e9));
    }
    if (sortId === "pe") {
      return rows.sort((a, b) => ((a.sortPe > 0 ? a.sortPe : 1e9) - (b.sortPe > 0 ? b.sortPe : 1e9)));
    }
    if (sortId === "growth") {
      return rows.sort((a, b) => (b.sortGrowth ?? -1e9) - (a.sortGrowth ?? -1e9));
    }
    return rows;
  },
  applyUsView(list, filterId, sortId) {
    const base = Array.isArray(list) ? list : [];
    let filtered = base;
    if (filterId === "seven") filtered = base.filter((row) => row.isSeven);
    else if (filterId === "margin50") filtered = base.filter((row) => row.sortMargin != null && row.sortMargin >= 50);
    else if (filterId === "low35") filtered = base.filter((row) => row.sortPos60 != null && row.sortPos60 <= 35);
    return this.applyUsSort(filtered, sortId);
  },
  filterUsAll(event) {
    const filterId = String(event.currentTarget.dataset.filter || "all");
    if (filterId === this.data.usAllFilter) return;
    const all = (this._usModule && this._usModule.allList) || this._usAllList || [];
    const fullUs = this.applyUsView(all, filterId, this.data.usAllSort);
    this._usAllList = fullUs;
    const nextLimit = Math.min(fullUs.length, 8);
    this.setData({
      usAllFilter: filterId,
      usAllTotal: fullUs.length,
      usAllLimit: nextLimit,
      usShowAllPool: nextLimit >= fullUs.length,
      usAllShown: slimUsAllRows(fullUs.slice(0, nextLimit)),
    });
    track("section_tab", { market: "us", tab: `filter_${filterId}` });
  },
  sortUsAll(event) {
    const sortId = String(event.currentTarget.dataset.sort || "default");
    if (sortId === this.data.usAllSort) return;
    const all = (this._usModule && this._usModule.allList) || this._usAllList || [];
    const fullUs = this.applyUsView(all, this.data.usAllFilter, sortId);
    this._usAllList = fullUs;
    const nextLimit = Math.min(fullUs.length, 8);
    this.setData({
      usAllSort: sortId,
      usAllTotal: fullUs.length,
      usAllLimit: nextLimit,
      usShowAllPool: nextLimit >= fullUs.length,
      usAllShown: slimUsAllRows(fullUs.slice(0, nextLimit)),
    });
    track("section_tab", { market: "us", tab: `sort_${sortId}` });
  },
  toggleUsAllPool() {
    const fullUs = this._usAllList || [];
    const total = fullUs.length;
    const curShown = (this.data.usAllShown || []).length;
    if (curShown >= total) {
      const resetLimit = Math.min(total, 8);
      this.setData({
        usAllLimit: resetLimit,
        usShowAllPool: resetLimit >= total,
        usAllShown: slimUsAllRows(fullUs.slice(0, resetLimit)),
      });
      return;
    }
    const nextLimit = Math.min(total, curShown + 15);
    const added = slimUsAllRows(fullUs.slice(curShown, nextLimit));
    const patch = {
      usAllLimit: nextLimit,
      usShowAllPool: nextLimit >= total,
    };
    for (let i = 0; i < added.length; i += 1) {
      patch[`usAllShown[${curShown + i}]`] = added[i];
    }
    this.setData(patch);
  },
  openUsDetail(event) {
    const id = event.currentTarget.dataset.id;
    if (!id) return;
    this.openDetail(id, "section_us");
  },
  openUsIndexDetail() {
    const activeKey = (this.data.usIndexBoard && this.data.usIndexBoard.activeKey) || this.data.usIndexKey || "spx";
    const id = String(activeKey).trim().toUpperCase();
    if (!id) return;
    this.openDetail(id, "section_us_index");
  },
  selectUsIndexKey(event) {
    const key = String(event.currentTarget.dataset.key || "spx");
    if (key === this.data.usIndexKey || !this._usModule || !this._usModule.buildIndexBoard) return;
    if (this._klineRects) this._klineRects.us = null;
    const usIndexBoard = this._usModule.buildIndexBoard(
      key,
      this.data.usIndexRange,
      this.data.usIndexChartMode,
      this.data.usPrincipalWan,
      this.data.usHorizon,
    );
    this._usIndexKlinePoints = this._usModule.getIndexKlinePoints
      ? this._usModule.getIndexKlinePoints(
        key,
        this.data.usIndexRange,
        this.data.usIndexChartMode,
        this.data.usPrincipalWan,
        this.data.usHorizon,
      )
      : [];
    this.setData({
      usIndexKey: key,
      klineHover: null,
      usIndexBoard,
    });
  },
  selectUsPrincipal(event) {
    const wan = Number(event.currentTarget.dataset.wan) || 10;
    if (wan === this.data.usPrincipalWan || !this._usModule || !this._usModule.buildIndexBoard) return;
    const usIndexBoard = this._usModule.buildIndexBoard(
      this.data.usIndexKey,
      this.data.usIndexRange,
      this.data.usIndexChartMode,
      wan,
      this.data.usHorizon,
    );
    if (!usIndexBoard || !usIndexBoard.returnHero) return;
    this.setData({
      usPrincipalWan: wan,
      "usIndexBoard.returnHero": usIndexBoard.returnHero,
    });
    track("section_tab", { market: "us", tab: `principal_${wan}` });
  },
  selectUsHorizon(event) {
    const horizon = String(event.currentTarget.dataset.horizon || "5y");
    if (!this._usModule || !this._usModule.buildIndexBoard) return;
    if (horizon === this.data.usHorizon && this.data.usIndexChartMode === "line") return;
    if (this._klineRects) this._klineRects.us = null;
    const nextMode = "line";
    const usIndexBoard = this._usModule.buildIndexBoard(
      this.data.usIndexKey,
      horizon,
      nextMode,
      this.data.usPrincipalWan,
      horizon,
    );
    this._usIndexKlinePoints = this._usModule.getIndexKlinePoints
      ? this._usModule.getIndexKlinePoints(
        this.data.usIndexKey,
        horizon,
        nextMode,
        this.data.usPrincipalWan,
        horizon,
      )
      : [];
    this.setData({
      usHorizon: horizon,
      usIndexRange: horizon,
      usIndexChartMode: nextMode,
      klineHover: null,
      usIndexBoard,
    });
    track("section_tab", { market: "us", tab: `horizon_${horizon}` });
  },
  selectUsIndexRange(event) {
    const range = String(event.currentTarget.dataset.range || "5y");
    const nextHorizon = ["1y", "3y", "5y", "10y"].includes(range) ? range : this.data.usHorizon;
    const mappedMode = range === "3m" ? "line3m" : "line";
    if (!this._usModule || !this._usModule.buildIndexBoard) return;
    if (this._klineRects) this._klineRects.us = null;
    const usIndexBoard = this._usModule.buildIndexBoard(
      this.data.usIndexKey,
      range,
      mappedMode,
      this.data.usPrincipalWan,
      nextHorizon,
    );
    this._usIndexKlinePoints = this._usModule.getIndexKlinePoints
      ? this._usModule.getIndexKlinePoints(
        this.data.usIndexKey,
        range,
        mappedMode,
        this.data.usPrincipalWan,
        nextHorizon,
      )
      : [];
    this.setData({
      usHorizon: nextHorizon,
      usIndexRange: range,
      usIndexChartMode: mappedMode,
      klineHover: null,
      usIndexBoard,
    });
  },
  selectUsIndexChartMode(event) {
    const mode = String(event.currentTarget.dataset.mode || "line");
    if (mode === this.data.usIndexChartMode || !this._usModule || !this._usModule.buildIndexBoard) return;
    if (this._klineRects) this._klineRects.us = null;
    const nextRange = mode === "line1y" ? "1y" : (mode === "line3m" ? "3m" : this.data.usIndexRange);
    const nextHorizon = mode === "line1y" ? "1y" : this.data.usHorizon;
    const usIndexBoard = this._usModule.buildIndexBoard(
      this.data.usIndexKey,
      nextRange,
      mode,
      this.data.usPrincipalWan,
      nextHorizon,
    );
    this._usIndexKlinePoints = this._usModule.getIndexKlinePoints
      ? this._usModule.getIndexKlinePoints(
        this.data.usIndexKey,
        nextRange,
        mode,
        this.data.usPrincipalWan,
        nextHorizon,
      )
      : [];
    this.setData({
      usHorizon: nextHorizon,
      usIndexRange: nextRange,
      usIndexChartMode: mode,
      klineHover: null,
      usIndexBoard,
    });
  },
  resolveAPickPool(mod, filterId) {
    if (!mod) return [];
    if (filterId === "yield") return mod.yieldList || [];
    if (filterId === "low") return mod.lowList || [];
    if (filterId === "all") return this.applyAView(mod.allList || [], this.data.aAllFilter, this.data.aAllSort);
    return mod.stableList || [];
  },
  switchASubTab(event) {
    const id = event.currentTarget.dataset.id;
    if (!id || id === this.data.aSubTab) return;
    const patch = { aSubTab: id };
    const mod = this._aModule;
    const wan = this.data.aPrincipalWan || 10;
    this._aTabLoaded = this._aTabLoaded || Object.create(null);
    if (id === "picks" && mod && this._aTabLoaded.picks !== wan) {
      const pickFilter = this.data.aPickFilter || "low";
      const pool = this.resolveAPickPool(mod, pickFilter);
      const listW = slimAPickRows(withPrincipalWan(pool, wan));
      this._aPickFull = listW;
      const showAllP = this.data.aShowAllPicks || pickFilter === "stable" || pickFilter === "yield";
      patch.aPickList = showAllP ? listW : listW.slice(0, 8);
      patch.aPickTotal = listW.length;
      patch.aLifeSummary = buildLifeSummaryLine(pool, wan);
      patch.aCashHero = buildACashHero(pool, wan, mod.bondYield10y);
      this._aTabLoaded.picks = wan;
    }
    if (id === "etf" && mod && !this._aTabLoaded.etf) {
      const curFund = mod.getFundById ? mod.getFundById(this.data.aFundId) : mod.fund;
      const activeFundId = (curFund && curFund.id) || this.data.aFundId || "515180";
      this._aFundKlinePoints = mod.getFundKlinePoints
        ? mod.getFundKlinePoints(activeFundId, this.data.aFundChartMode)
        : [];
      patch.aFundId = activeFundId;
      patch.aFundTabs = mod.fundTabs || [];
      patch.aFunds = mod.funds || [];
      patch.aFund = slimAFundForMode(curFund, this.data.aFundChartMode);
      patch.klineHover = null;
      this._aTabLoaded.etf = 1;
    }
    if (id === "calendar" && mod && this._aTabLoaded.calendar !== wan) {
      const cal = mod.calendar;
      const curM = this.data.aCalendarMonth;
      const m = cal.byMonth.has(curM) && (cal.byMonth.get(curM) || []).length ? curM : cal.defaultMonth;
      patch.aCalendarMonths = cal.months;
      patch.aCalendarPeakMonths = cal.peakMonths || [];
      patch.aCalendarMonth = m;
      patch.aCalendarSummary = cal.summaryText;
      patch.aCalendarRows = formatCalendarRows(cal.byMonth.get(m) || [], wan);
      patch.aUpcomingDividends = cal.upcomingRows || [];
      this._aTabLoaded.calendar = wan;
    }
    this.setData(patch);
    track("section_tab", { market: "a", tab: String(id) });
  },
  switchAPickFilter(event) {
    const filterId = String(event.currentTarget.dataset.filter || "low");
    if (filterId === this.data.aPickFilter) return;
    const mod = this._aModule;
    const wan = this.data.aPrincipalWan || 10;
    const pool = this.resolveAPickPool(mod, filterId);
    const listW = slimAPickRows(withPrincipalWan(pool, wan));
    this._aPickFull = listW;
    const showAllP = filterId === "stable" || filterId === "yield";
    this.setData({
      aPickFilter: filterId,
      aShowAllPicks: showAllP,
      aPickList: showAllP ? listW : listW.slice(0, 8),
      aPickTotal: listW.length,
      aLifeSummary: buildLifeSummaryLine(pool, wan),
      aCashHero: mod ? buildACashHero(pool, wan, mod.bondYield10y) : this.data.aCashHero,
    });
    track("section_tab", { market: "a", tab: `pick_${filterId}` });
  },
  toggleAPicksExpand() {
    const next = !this.data.aShowAllPicks;
    const full = this._aPickFull || [];
    this.setData({
      aShowAllPicks: next,
      aPickList: next ? full : full.slice(0, 8),
    });
  },
  jumpToACalendar() {
    this.switchASubTab({ currentTarget: { dataset: { id: "calendar" } } });
  },
  openAUpcomingStock() {
    const hero = this.data.aUpcomingHero;
    if (hero && hero.id) {
      this.openDetail(hero.id, "section_a_upcoming");
      return;
    }
    this.jumpToACalendar();
  },
  openADividendTaxSheet() {
    const wan = this.data.aPrincipalWan || 10;
    const annualStr = (this.data.aCashHero && this.data.aCashHero.annualText) || `¥${(wan * 400).toLocaleString("en-US")}`;
    const annualNum = Number(String(annualStr).replace(/[^\d.]/g, "")) || (wan * 400);
    const tax20 = Math.round(annualNum * 0.2);
    const tax10 = Math.round(annualNum * 0.1);
    this.setData({
      answerSheet: {
        title: "A股红利税免税说明",
        lines: [
          { key: "t1", text: "持股 ≤ 1个月：红利税 20%（卖出时补扣）" },
          { key: "t2", text: "持股 1个月 ~ 1年：红利税 10%（卖出时补扣）" },
          { key: "t3", text: "持股满 1 年（或买红利ETF）：0% 免税" },
          { key: "t4", blank: true },
          { key: "t5", sub: true, text: `按当前 ${wan} 万本金预计年领 ${annualStr} 测算：持满 1 年可比短持（≤1月）少缴税约 ¥${tax20.toLocaleString("en-US")}，比半年卖出少缴约 ¥${tax10.toLocaleString("en-US")}。` },
        ],
        confirmLabel: "知道了",
      },
    });
    track("section_tab", { market: "a", tab: "tax_rule" });
  },
  selectACalendarMonth(event) {
    const m = Number(event.currentTarget.dataset.month) || 0;
    if (!m || !this._aModule) return;
    const cal = this._aModule.calendar;
    const wan = this.data.aPrincipalWan || 10;
    this.setData({
      aCalendarMonth: m,
      aCalendarRows: formatCalendarRows(cal.byMonth.get(m) || [], wan),
    });
    track("section_tab", { market: "a", tab: `cal_${m}` });
  },
  selectAPrincipal(event) {
    const wan = Number(event.currentTarget.dataset.wan) || 10;
    if (wan === this.data.aPrincipalWan) return;
    const mod = this._aModule;
    const patch = { aPrincipalWan: wan };
    const patchListCashFields = (fieldKey, rows) => {
      if (!Array.isArray(rows)) return;
      const safeWan = wan > 0 ? wan : 10;
      rows.forEach((row, idx) => {
        if (!row) return;
        const y = row.historicalYield != null ? row.historicalYield : row.sortYield;
        if (y != null && Number.isFinite(y) && y > 0) {
          const annual = Math.round(y * 100 * safeWan);
          patch[`${fieldKey}[${idx}].cashShortText`] = `${safeWan}万约领 ¥${annual.toLocaleString("en-US")}/年`;
        }
      });
    };
    if (mod) {
      const tab = this.data.aSubTab;
      const pickFilter = this.data.aPickFilter || "low";
      const activePool = this.resolveAPickPool(mod, pickFilter);
      patch.aLifeSummary = buildLifeSummaryLine(activePool, wan);
      patch.aCashHero = buildACashHero(activePool, wan, mod.bondYield10y);
      if (Array.isArray(this._aPickFull)) this._aPickFull = slimAPickRows(withPrincipalWan(this._aPickFull, wan));
      patchListCashFields("aPickList", this.data.aPickList);
      this._aTabLoaded = this._aTabLoaded || Object.create(null);
      this._aTabLoaded.picks = wan;
      if (tab === "calendar") {
        const cal = mod.calendar;
        patch.aCalendarRows = formatCalendarRows(cal.byMonth.get(this.data.aCalendarMonth) || [], wan);
        this._aTabLoaded.calendar = wan;
      }
    }
    this.setData(patch);
  },
  switchAHeatMode(event) {
    const mode = String(event.currentTarget.dataset.mode || "yield");
    if (mode === this.data.aHeatMode) return;
    this.setData({
      aHeatMode: mode,
      aHeatmap: buildAHeatmap((this._aModule && this._aModule.allList) || [], mode),
    });
    track("section_tab", { market: "a", tab: `heat_${mode}` });
  },
  switchAFund(event) {
    const id = String(event.currentTarget.dataset.id || "");
    if (!id || id === this.data.aFundId || !this._aModule || !this._aModule.getFundById) return;
    const nextFund = this._aModule.getFundById(id);
    if (!nextFund) return;
    if (this._klineRects) this._klineRects.afund = null;
    this._aFundKlinePoints = this._aModule.getFundKlinePoints
      ? this._aModule.getFundKlinePoints(nextFund.id, this.data.aFundChartMode)
      : [];
    this.setData({
      aFundId: nextFund.id,
      aFund: slimAFundForMode(nextFund, this.data.aFundChartMode),
      klineHover: null,
    });
    track("section_tab", { market: "a", tab: `etf_${nextFund.id}` });
  },
  switchAFundChartMode(event) {
    const rawMode = String(event.currentTarget.dataset.mode || "line3m");
    const mode = rawMode === "line" ? "line3m" : rawMode;
    if (!mode || mode === this.data.aFundChartMode) return;
    if (this._klineRects) this._klineRects.afund = null;
    if (this._aModule && this._aModule.getFundKlinePoints) {
      this._aFundKlinePoints = this._aModule.getFundKlinePoints(this.data.aFundId, mode);
    }
    const patch = { aFundChartMode: mode, klineHover: null };
    if (this._aModule && this._aModule.getFundById) {
      const curFund = this._aModule.getFundById(this.data.aFundId);
      if (curFund) {
        const slim = slimAFundForMode(curFund, mode);
        if (this.data.aFund) {
          patch["aFund.isKlineMode"] = slim.isKlineMode;
          patch["aFund.activeTrend"] = slim.activeTrend;
          patch["aFund.dayKSrc"] = slim.dayKSrc;
          patch["aFund.weekKSrc"] = slim.weekKSrc;
          patch["aFund.sparkSrc"] = slim.sparkSrc;
          patch["aFund.dayKAxis"] = slim.dayKAxis;
          patch["aFund.weekKAxis"] = slim.weekKAxis;
          patch["aFund.dayKLegend"] = slim.dayKLegend;
          patch["aFund.weekKLegend"] = slim.weekKLegend;
        } else {
          patch.aFund = slim;
        }
      }
    }
    this.setData(patch);
  },
  jumpToAFundKline() {
    this.switchASubTab({ currentTarget: { dataset: { id: "etf" } } });
  },
  // 借鉴集思录高密度横向对比：多维筛选 + 一键排序 A 股收息池。
  applyASort(list, sortId) {
    const rows = Array.isArray(list) ? list.slice() : [];
    if (sortId === "yield") {
      return rows.sort((a, b) => (b.sortYield ?? -1e9) - (a.sortYield ?? -1e9));
    }
    if (sortId === "stable") {
      return rows.sort((a, b) => (b.sortStability ?? -1e9) - (a.sortStability ?? -1e9) || (b.sortYield ?? -1e9) - (a.sortYield ?? -1e9));
    }
    if (sortId === "pb") {
      return rows.sort((a, b) => ((a.sortPb > 0 ? a.sortPb : 1e9) - (b.sortPb > 0 ? b.sortPb : 1e9)));
    }
    if (sortId === "change") {
      return rows.sort((a, b) => (b.sortChange ?? -1e9) - (a.sortChange ?? -1e9));
    }
    return rows;
  },
  applyAView(list, filterId, sortId) {
    const base = Array.isArray(list) ? list : [];
    let filtered = base;
    if (filterId === "yield4") filtered = base.filter((row) => row.sortYield != null && row.sortYield >= 4);
    else if (filterId === "nocut") filtered = base.filter((row) => row.sortCuts === 0);
    else if (filterId === "stable75") filtered = base.filter((row) => row.sortStability != null && row.sortStability >= 75);
    return this.applyASort(filtered, sortId);
  },
  filterAAll(event) {
    const filterId = String(event.currentTarget.dataset.filter || "all");
    if (filterId === this.data.aAllFilter) return;
    const all = (this._aModule && this._aModule.allList) || this._aAllList || [];
    const wan = this.data.aPrincipalWan || 10;
    const fullA = slimAPickRows(withPrincipalWan(this.applyAView(all, filterId, this.data.aAllSort), wan));
    this._aAllList = fullA;
    this.setData({
      aAllFilter: filterId,
      aAllTotal: fullA.length,
      aAllShown: this.data.aShowAllPool ? fullA : fullA.slice(0, 8),
    });
    track("section_tab", { market: "a", tab: `filter_${filterId}` });
  },
  sortAAll(event) {
    const sortId = String(event.currentTarget.dataset.sort || "default");
    if (sortId === this.data.aAllSort) return;
    const all = (this._aModule && this._aModule.allList) || this._aAllList || [];
    const wan = this.data.aPrincipalWan || 10;
    const fullA = withPrincipalWan(this.applyAView(all, this.data.aAllFilter, sortId), wan);
    const slimFullA = slimAPickRows(fullA);
    this._aAllList = slimFullA;
    this._aPickFull = slimFullA;
    this.setData({
      aAllSort: sortId,
      aPickTotal: slimFullA.length,
      aPickList: this.data.aShowAllPicks ? slimFullA : slimFullA.slice(0, 8),
    });
    track("section_tab", { market: "a", tab: `sort_${sortId}` });
  },
  toggleAAllPool() {
    const next = !this.data.aShowAllPool;
    const fullA = this._aAllList || [];
    this.setData({
      aShowAllPool: next,
      aAllShown: next ? fullA : fullA.slice(0, 8),
    });
  },
  openADetail(event) {
    const id = event.currentTarget.dataset.id;
    if (!id) return;
    this.openDetail(id, "section_a");
  },
  switchGoldCurrency(event) {
    const currency = event.currentTarget.dataset.currency;
    if (!currency || currency === this.data.goldCurrency) return;
    if (this._klineRects) this._klineRects.gold = null;
    const view = resolveGoldView(this._goldModule, currency, this.data.goldPeriod);
    const rawMode = this.data.goldChartMode || "line";
    const gMode = (rawMode === "dayK" || rawMode === "weekK")
      ? (view.hasKline ? rawMode : "line")
      : "line";
    const isLineMode = gMode === "line";
    this._goldKlinePoints = isLineMode
      ? (view.chartPoints || [])
      : (gMode === "weekK" ? view.klineWeeklyPoints : view.klineDailyPoints);
    this.setData({
      goldCurrency: currency,
      goldChartMode: gMode,
      klineHover: null,
      goldHasKline: view.hasKline,
      goldKlineSrc: isLineMode ? "" : (gMode === "weekK" ? view.klineWeeklySrc : view.klineDailySrc),
      goldKlineAxis: isLineMode ? null : (gMode === "weekK" ? view.klineWeeklyAxis : view.klineDailyAxis),
      goldActiveQuote: view.activeQuote || null,
      goldPeerQuote: view.peerQuote || null,
      goldPeerCompare: view.peerCompare || null,
      goldPeriod: view.period,
      goldZoneTone: view.zoneTone,
      goldCurrencyLabel: view.currencyLabel,
      goldPeriods: view.periods,
      goldChart: isLineMode ? view.chart : null,
      goldChartNote: view.chartNote,
      goldThermometer: view.thermometer,
      goldActionCard: view.actionCard || null,
    });
    track("section_tab", { market: "gold", tab: `currency_${currency}` });
  },
  toggleGoldMacro() {
    this.setData({ goldMacroOpen: !this.data.goldMacroOpen });
  },
  switchGoldChartMode(event) {
    const ds = (event && event.currentTarget && event.currentTarget.dataset) || {};
    const mode = String(ds.mode || "line");
    const periodReq = ds.period ? String(ds.period) : this.data.goldPeriod;
    if (mode === this.data.goldChartMode && periodReq === this.data.goldPeriod) return;
    if (this._klineRects) this._klineRects.gold = null;
    const view = resolveGoldView(this._goldModule, this.data.goldCurrency, periodReq);
    const isLineMode = mode === "line";
    this._goldKlinePoints = isLineMode
      ? (view.chartPoints || [])
      : (mode === "weekK" ? view.klineWeeklyPoints : view.klineDailyPoints);
    const patch = {
      goldChartMode: mode,
      goldPeriod: view.period,
      klineHover: null,
      goldKlineSrc: isLineMode ? "" : (mode === "weekK" ? view.klineWeeklySrc : view.klineDailySrc),
      goldKlineAxis: isLineMode ? null : (mode === "weekK" ? view.klineWeeklyAxis : view.klineDailyAxis),
      goldKlineLegend: isLineMode ? null : (mode === "weekK" ? view.klineWeeklyLegend : view.klineDailyLegend),
      goldChart: isLineMode ? view.chart : null,
      goldChartNote: view.chartNote,
    };
    this.setData(patch);
  },
  switchGoldPeriod(event) {
    const period = event.currentTarget.dataset.period;
    if (!period) return;
    if (period === this.data.goldPeriod && this.data.goldChartMode === "line") return;
    if (this._klineRects) this._klineRects.gold = null;
    const view = resolveGoldView(this._goldModule, this.data.goldCurrency, period);
    this._goldKlinePoints = view.chartPoints || [];
    this.setData({
      goldChartMode: "line",
      klineHover: null,
      goldKlineSrc: "",
      goldKlineAxis: null,
      goldKlineLegend: null,
      goldPeriod: view.period,
      goldChart: view.chart,
      goldChartNote: view.chartNote,
    });
  },
  switchGuruSubTab(event) {
    const id = event.currentTarget.dataset.id;
    if (!id || id === this.data.guruSubTab) return;
    const patch = { guruSubTab: id };
    const mod = this._guruModule;
    if (id === "trend" && mod && (!this.data.guruTrendRows.length || !this.data.guruQuarterRows.length)) {
      const qFilter = this.data.guruQuarterFilter || "all";
      const qMap = mod.quarterlyRowsByFilter || {};
      Object.assign(patch, {
        guruTrendRows: mod.trendRows,
        guruQuarterPills: mod.quarterlyPills || [],
        guruQuarterRows: qMap[qFilter] || qMap.all || [],
        guruQuarterSummary: mod.quarterlySummary || "",
        guruActionBars: mod.actionBars || [],
        guruOverlapRows: mod.overlapRows || [],
        guruActionDonut: null,
        guruTrendTitle: mod.trendTitle,
        guruTrendHint: mod.trendHint,
        guruTrendEmptyText: mod.trendEmptyText,
      });
    } else if (id === "history" && mod) {
      const targetInstId = this.data.guruInstitutionId || mod.defaultId;
      if (this._guruPillSortDirty || !this.data.guruInstitutionList.length) {
        const sortedPills = this.sortGuruInstitutionList(mod.institutionList, this.data.guruPillSort);
        patch.guruInstitutionList = slimGuruPillRows(sortedPills);
        this._guruPillSortDirty = false;
      }
      if (this._guruHistoryInstId !== targetInstId) {
        const sel = resolveGuruInstitution(mod, targetInstId);
        Object.assign(patch, {
          guruHistoryChart: sel.holdings.historyChart,
          guruHistoryRowsData: (sel.holdings.historyRowsData || []).slice(0, 5),
          guruHistoryHoldings: sel.holdings.historyFallbackHoldings || [],
          guruHistoryHint: sel.holdings.historyHint,
          guruHistoryChartEmptyText: sel.holdings.historyChartEmptyText,
        });
        this._guruHistoryInstId = sel.id;
      }
    }
    this.setData(patch);
    track("section_tab", { market: "guru", tab: String(id) });
  },
  switchGuruQuarterFilter(event) {
    const id = String((event.currentTarget && event.currentTarget.dataset && event.currentTarget.dataset.id) || "");
    if (!id || id === this.data.guruQuarterFilter) return;
    const mod = this._guruModule;
    const qMap = (mod && mod.quarterlyRowsByFilter) || {};
    this.setData({
      guruQuarterFilter: id,
      guruQuarterRows: qMap[id] || [],
    });
    track("section_tab", { market: "guru", tab: `trend_${id}` });
  },
  sortGuruInstitutionList(list, sortMode = "annualized") {
    const rows = Array.isArray(list) ? list.slice() : [];
    if (sortMode === "annualized" || sortMode === "return1y") {
      return buildGuruLeaderboardRows(rows, sortMode, "all");
    }
    return rows.sort((a, b) => (a.defaultOrder ?? 99) - (b.defaultOrder ?? 99));
  },
  switchGuruPillSort(event) {
    const mode = String((event && event.currentTarget && event.currentTarget.dataset && event.currentTarget.dataset.sort) || "annualized");
    if (mode === this.data.guruPillSort) return;
    const base = (this._guruModule && this._guruModule.institutionList) || [];
    const leaderboardRows = buildGuruLeaderboardRows(base, mode, this.data.guruMarketFilter);
    const patch = {
      guruPillSort: mode,
      guruLeaderboardRows: slimGuruLeaderboardRows(leaderboardRows),
    };
    if (this.data.guruSubTab === "history") {
      patch.guruInstitutionList = slimGuruPillRows(this.sortGuruInstitutionList(base, mode));
      this._guruPillSortDirty = false;
    } else {
      this._guruPillSortDirty = true;
    }
    this.setData(patch);
    track("section_tab", { market: "guru", tab: `pill_sort_${mode}` });
  },
  switchGuruMarketFilter(event) {
    const mkt = String((event && event.currentTarget && event.currentTarget.dataset && event.currentTarget.dataset.mkt) || "all");
    if (mkt === this.data.guruMarketFilter) return;
    const base = (this._guruModule && this._guruModule.institutionList) || [];
    const leaderboardRows = buildGuruLeaderboardRows(base, this.data.guruPillSort, mkt);
    this.setData({
      guruMarketFilter: mkt,
      guruLeaderboardRows: slimGuruLeaderboardRows(leaderboardRows),
    });
    track("section_tab", { market: "guru", tab: `mkt_filter_${mkt}` });
  },
  openGuruDetail(event) {
    const id = String((event && event.currentTarget && event.currentTarget.dataset && event.currentTarget.dataset.id) || "").trim();
    if (!id) return;
    const hit = (this.data.guruLeaderboardRows || []).find((r) => r && r.id === id)
      || ((this._guruModule && this._guruModule.institutionList) || []).find((r) => r && r.id === id);
    if (hit) {
      setDetailSeed({
        market: "guru",
        id,
        title: hit.displayName || hit.name || "",
        code: hit.org || "",
        heroFigure: hit.primaryYieldText || "",
        heroDelta: hit.subYieldText || "",
        heroTone: hit.primaryYieldTone === "up" ? "up" : (hit.primaryYieldTone === "down" ? "down" : "flat"),
        primaryJudgment: hit.metaLine || "",
      });
    }
    track("detail_open", { market: "guru", from: "section_guru_leaderboard" });
    openPage(`/pages/detail/index?market=guru&id=${encodeURIComponent(id)}`);
  },
  applyGuruInstitution(id, extraPatch = null) {
    const selection = resolveGuruInstitution(this._guruModule, id);
    this._guruHoldingsRows = selection.holdings.rows;
    const hFiltered = filterGuruHoldings(selection.holdings.rows, "all", false);
    const nextSubTab = (extraPatch && extraPatch.guruSubTab) || this.data.guruSubTab;
    const patch = {
      ...(extraPatch || {}),
      guruInstitutionIndex: selection.index,
      guruInstitutionId: selection.id,
      guruInstitutionName: selection.name,
      guruInstitutionOrg: selection.org,
      guruHeroTitle: selection.holdings.heroTitle || selection.name,
      guruStyleTag: selection.holdings.styleTag || "",
      guruSingleSizeText: selection.holdings.singleSizeText || "",
      guruNewAddCount: selection.holdings.newAddCount || 0,
      guruHoldingsFilter: "all",
      guruHoldingsTotal: hFiltered.total,
      guruHoldingsExpanded: false,
      guruHoldingsRowsShown: hFiltered.shown,
      guruSoldPills: selection.holdings.soldPills || [],
      guruPeriodBadge: selection.holdings.periodBadge || "",
      guruConcentration: selection.holdings.concentration || null,
      guruYieldBoard: selection.holdings.yieldBoard || null,
      guruFilingNote: selection.holdings.filingNote || "",
      guruHoldingsHint: selection.holdings.hint,
      guruIsLive: selection.holdings.isLive,
    };
    if (nextSubTab === "history") {
      patch.guruHistoryChart = selection.holdings.historyChart;
      patch.guruHistoryRowsData = (selection.holdings.historyRowsData || []).slice(0, 5);
      patch.guruHistoryHoldings = selection.holdings.historyFallbackHoldings || [];
      patch.guruHistoryHint = selection.holdings.historyHint;
      patch.guruHistoryChartEmptyText = selection.holdings.historyChartEmptyText;
      this._guruHistoryInstId = selection.id;
    } else {
      this._guruHistoryInstId = "";
    }
    this.setData(patch);
    track("section_guru_institution_select", { id: String(selection.id || "") });
  },
  // 「跟着谁看」点一行：和原型一样，直接切到「机构持仓」视图看这家的持仓，
  // 不是原地展开。
  switchGuruInstitution(event) {
    const id = event.currentTarget.dataset.id;
    if (!id) return;
    if (id !== this.data.guruInstitutionId) {
      this.applyGuruInstitution(id, { guruSubTab: "holdings" });
    } else if (this.data.guruSubTab !== "holdings") {
      this.setData({ guruSubTab: "holdings" });
    }
    track("section_tab", { market: "guru", tab: "holdings" });
  },
  selectGuruInstitution(event) {
    const list = (this._guruModule && this._guruModule.institutionList) || this.data.guruInstitutionList || [];
    const picked = list[Number(event.detail.value)];
    if (!picked) return;
    this.applyGuruInstitution(picked.id);
  },
  tapGuruPill(event) {
    const id = event.currentTarget.dataset.id;
    if (!id || id === this.data.guruInstitutionId) return;
    this.applyGuruInstitution(id);
  },
  openCurrentGuruDetail() {
    const id = this.data.guruInstitutionId;
    if (!id) {
      wx.showToast({ title: "暂无可查看的机构详情", icon: "none" });
      return;
    }
    this.openDetail(id, "section_guru");
  },
  onSectionKlineTouch(event) {
    const target = String((event.currentTarget && event.currentTarget.dataset && event.currentTarget.dataset.ktarget) || "");
    if (!target) return;
    let points = [];
    if (target === "us") {
      points = this._usIndexKlinePoints || [];
    } else if (target === "gold") {
      points = this._goldKlinePoints || [];
    } else if (target === "afund") {
      points = this._aFundKlinePoints || [];
    }
    if (!points.length) return;
    const touch = (event.touches && event.touches[0])
      || (event.changedTouches && event.changedTouches[0])
      || event.detail;
    const clientX = touch && (touch.clientX ?? touch.pageX ?? touch.x);
    const clientY = touch && (touch.clientY ?? touch.pageY ?? touch.y);
    if (clientX == null || !Number.isFinite(Number(clientX))) return;
    const evType = String((event && event.type) || "");
    const xNum = Number(clientX);
    const yNum = Number.isFinite(Number(clientY)) ? Number(clientY) : null;
    if (evType === "touchstart") {
      this._klineTouchOrigin = { target, x: xNum, y: yNum, locked: null };
    } else if (evType === "touchmove") {
      const origin = this._klineTouchOrigin;
      if (origin && origin.target === target && origin.y != null && yNum != null) {
        const dx = Math.abs(xNum - origin.x);
        const dy = Math.abs(yNum - origin.y);
        if (!origin.locked && (dx >= 6 || dy >= 6)) {
          origin.locked = dy > dx ? "vertical" : "horizontal";
        }
        if (origin.locked === "vertical") return;
      }
      const now = Date.now();
      if (this._klineLastMoveAt && (now - this._klineLastMoveAt) < 32) return;
      this._klineLastMoveAt = now;
    }
    if (this._klineHideTimer) {
      clearTimeout(this._klineHideTimer);
      this._klineHideTimer = null;
    }
    const applyPick = (rect) => {
      if (!rect || !(rect.width > 0)) return;
      const picked = pickTrendOrKlinePoint(points, xNum, rect.left, rect.width);
      if (!picked) return;
      const cur = this.data.klineHover;
      if (cur && cur.target === target && cur.index === picked.index) return;
      this.setData({ klineHover: { target, ...picked } });
    };
    this._klineRects = this._klineRects || Object.create(null);
    if (this._klineRects[target]) {
      applyPick(this._klineRects[target]);
      return;
    }
    this._klineRectQuerying = this._klineRectQuerying || Object.create(null);
    if (this._klineRectQuerying[target]) return;
    if (typeof wx !== "undefined" && wx && typeof wx.createSelectorQuery === "function") {
      this._klineRectQuerying[target] = true;
      wx.createSelectorQuery()
        .in(this)
        .select(`#kstage-${target}`)
        .boundingClientRect((rect) => {
          this._klineRectQuerying[target] = false;
          if (rect && rect.width > 0) {
            this._klineRects[target] = rect;
            applyPick(rect);
          }
        })
        .exec();
    }
  },
  onSectionKlineEnd() {
    this._klineTouchOrigin = null;
    if (!this.data.klineHover) return;
    if (this._klineHideTimer) clearTimeout(this._klineHideTimer);
    this._klineHideTimer = setTimeout(() => {
      this._klineHideTimer = null;
      if (this.data.klineHover) this.setData({ klineHover: null });
    }, 2400);
  },
  openGuruStock(event) {
    const ds = (event && event.currentTarget && event.currentTarget.dataset) || {};
    const { market, id, name, code } = ds;
    let targetMarket = String(market || "").trim();
    let targetId = String(id || "").trim();
    const label = String(name || code || "").trim();
    const isOption = /看涨|看跌|\b(PUT|CALL)\b/i.test(label);
    if ((!targetMarket || !targetId) && !isOption && this._guruModule && typeof this._guruModule.resolveStockLink === "function") {
      const resolved = this._guruModule.resolveStockLink(code, label);
      if (resolved && resolved.linkMarket && resolved.linkId) {
        targetMarket = resolved.linkMarket;
        targetId = resolved.linkId;
      }
    }
    if (!targetMarket || !targetId) {
      wx.showToast({ title: "该海外标的暂未收录深度K线", icon: "none" });
      return;
    }
    const guruPools = [
      this._guruHoldingsRows,
      this.data.guruHoldingsRowsShown,
      this.data.guruOverlapRows,
      this.data.guruQuarterRows,
      this.data.guruTrendRows,
    ];
    for (const pool of guruPools) {
      const hit = Array.isArray(pool) ? pool.find((r) => r && String(r.linkId || r.id) === targetId) : null;
      if (hit) {
        setDetailSeed({
          market: targetMarket,
          id: targetId,
          title: hit.name || hit.label || "",
          code: hit.ticker || hit.code || "",
          heroFigure: hit.livePriceChip || hit.shareText || hit.valueText || "",
          heroDelta: hit.changeLabel || hit.moveShort || "",
          heroTone: "flat",
          primaryJudgment: hit.changeLabel || "",
        });
        break;
      }
    }
    track("detail_open", { market: targetMarket, from: "section_guru_holding" });
    openPage(`/pages/detail/index?market=${encodeURIComponent(targetMarket)}&id=${encodeURIComponent(targetId)}`);
  },
  toggleGuruMore() {
    const next = !this.data.guruMoreOpen;
    const patch = { guruMoreOpen: next };
    if (next && !this.data.sourceLinks.length && this._cachedSources) {
      patch.sourceLinks = this._cachedSources;
    }
    this.setData(patch);
  },
  toggleGuruInstitutionMore() {
    const expanded = !this.data.guruInstitutionExpanded;
    const list = (this._guruModule && this._guruModule.institutionList) || this.data.guruInstitutionList || [];
    this.setData({
      guruInstitutionExpanded: expanded,
      guruInstitutionListShown: institutionListShown(list, expanded),
    });
  },
  switchGuruHoldingsFilter(event) {
    const filter = String((event.currentTarget && event.currentTarget.dataset && event.currentTarget.dataset.filter) || "all");
    if (!filter || filter === this.data.guruHoldingsFilter) return;
    const res = filterGuruHoldings(this._guruHoldingsRows || [], filter, false);
    this.setData({
      guruHoldingsFilter: filter,
      guruHoldingsExpanded: false,
      guruHoldingsTotal: res.total,
      guruHoldingsRowsShown: res.shown,
    });
    track("section_tab", { market: "guru", tab: `holdings_${filter}` });
  },
  toggleGuruHoldingsMore() {
    const expanded = !this.data.guruHoldingsExpanded;
    const res = filterGuruHoldings(this._guruHoldingsRows || [], this.data.guruHoldingsFilter || "all", expanded);
    this.setData({
      guruHoldingsExpanded: expanded,
      guruHoldingsTotal: res.total,
      guruHoldingsRowsShown: res.shown,
    });
  },
  openMetric(event) {
    const { action, group, id, enabled } = event.currentTarget.dataset;
    if (String(enabled) === "false" || enabled === false) {
      wx.showToast({ title: "这一项暂时没有内容", icon: "none" });
      return;
    }
    if (action === "detail" && id) {
      this.openDetail(id, "section_metric");
      return;
    }
    if (action === "group" && group) {
      this.openGroupById(group, "section_metric");
    }
  },
  openInsightTarget() {
    const { targetId, canOpenTarget } = this.data.overview;
    if (!canOpenTarget || !targetId) {
      wx.showToast({ title: "暂无标的可打开", icon: "none" });
      return;
    }
    this.openDetail(targetId, "section_insight_target");
  },
  openInsightGrade() {
    const { gradeGroup, targetId, canOpenGrade, canOpenTarget } = this.data.overview;
    if (canOpenTarget && targetId && (this.data.market === "gold" || this.data.market === "a")) {
      this.openDetail(targetId, "section_insight_grade");
      return;
    }
    if (canOpenGrade && gradeGroup) {
      this.openGroupById(gradeGroup, "section_insight_grade");
      return;
    }
    wx.showToast({ title: "暂无分组可打开", icon: "none" });
  },
  openDetail(id, from = "section") {
    const mkt = this.data.market;
    let seeded = false;
    if (mkt === "gold" && String(id) === "track") {
      const q0 = (this.data.goldQuotes || [])[0];
      setDetailSeed({
        market: "gold",
        id: "track",
        title: "国内外金价对照",
        code: "纽约期金 · 上海金",
        heroFigure: q0 ? `${q0.priceText} ${q0.unit || ""}`.trim() : "",
        heroDelta: q0 ? (q0.changeText || "") : "",
        heroTone: q0 ? (q0.changeTone || "flat") : "flat",
        primaryJudgment: (this.data.goldActionCard && this.data.goldActionCard.headline) || "国内外金价对照",
      });
      seeded = true;
    }
    const pools = [
      this.data.hkApplyShown,
      this.data.hkTodayListed,
      this._hkModule && this._hkModule.applyList,
      this.data.hkHistoryRows,
      this._hkModule && this._hkModule.historyRowsAll,
      this.data.usSevenList,
      this.data.usSevenCompare && this.data.usSevenCompare.rows,
      this._usModule && this._usModule.etfList,
      this.data.usHotList,
      this.data.usEtfList,
      this.data.usAllShown,
      this._usAllList,
      this.data.aPickList,
      this._aPickFull,
      this.data.aYieldList,
      this.data.aAllShown,
      this._aAllList,
      this._aModule && this._aModule.funds,
      this.data.aFund ? [this.data.aFund] : null,
      this.data.aCalendarRows,
      this.data.aUpcomingDividends,
      this._guruModule && this._guruModule.institutionList,
      this.data.guruLeaderboardRows,
      this.data.guruInstitutionList,
    ];
    if (!seeded) {
      const wantUpper = String(id || "").toUpperCase();
      for (const pool of pools) {
        const hit = Array.isArray(pool)
          ? pool.find((r) => r && (String(r.id || "").toUpperCase() === wantUpper || String(r.symbol || "").toUpperCase() === wantUpper))
          : null;
        if (hit) {
          setDetailSeed({
            market: mkt,
            id,
            title: hit.name || (hit.zhName ? `${hit.zhName} ETF` : ""),
            code: hit.code || hit.symbol || "",
            heroFigure: hit.priceText || hit.yieldHeroText || hit.yieldMainText || hit.offerDisplay || "",
            heroDelta: hit.changeText || hit.firstDayText || "",
            heroTone: hit.changeTone || hit.firstDayTone || "flat",
            primaryJudgment: (hit.decision && hit.decision.applyBadge) || hit.actionTag || hit.verdictBadge || hit.badgeText || hit.role || "",
          });
          break;
        }
      }
    }
    track("detail_open", { market: mkt, from });
    openPage(`/pages/detail/index?market=${encodeURIComponent(mkt)}&id=${encodeURIComponent(id)}`);
  },
  openPlaybook(event) {
    const id = event.currentTarget.dataset.id;
    const book = (this.data.playbooks || []).find((item) => item.id === id);
    if (!book) return;
    track("detail_open", { market: "guru", from: "playbook" });
    this.setData({
      answerSheet: {
        title: `${book.name} · ${book.tag}`,
        lines: sheetLines([
          book.principle,
          `敏感度：${book.sensitivity}`,
          `价值透镜：${book.valueLens}`,
          `边界：${book.doNot}`,
          `来源：${book.sourceNote}`,
        ].join("\n")),
        confirmLabel: "",
      },
    });
  },
  // 遮罩点空白处关，正文里点字不关：catchtap 得有个真方法接住冒泡。
  noop() {},
  closeAnswerSheet() {
    this.setData({ answerSheet: null });
  },
  confirmAnswerSheet() {
    const sheet = this.data.answerSheet;
    this.setData({ answerSheet: null });
    if (!sheet) return;
    if (sheet.action === "copyUrl" && sheet.copyUrl) {
      wx.setClipboardData({
        data: sheet.copyUrl,
        success: () => wx.showToast({ title: sheet.copyToast || "已复制链接", icon: "success" }),
        fail: () => wx.showToast({ title: "复制失败", icon: "none" }),
      });
      return;
    }
    if (sheet.action === "detail" && sheet.targetId) this.openDetail(sheet.targetId, "section_answer");
    else if (sheet.action === "group" && sheet.group) this.openGroupById(sheet.group, "section_answer");
  },
  openGroupById(group, from = "section_group") {
    const live = this.data.groups.find((item) => item.id === group);
    if (live && !live.count) {
      wx.showToast({ title: "这一组当前没有项目", icon: "none" });
      return;
    }
    track("list_open", { market: this.data.market, group: String(group), from });
    openPage(`/pages/list/index?market=${this.data.market}&group=${group}`);
  },
  openGroup(event) {
    const group = event.currentTarget.dataset.group;
    this.openGroupById(group, "section_group");
  },
  openDeepLink(event) {
    const group = event.currentTarget.dataset.group;
    const enabled = event.currentTarget.dataset.enabled;
    if (String(enabled) === "false" || enabled === false) {
      wx.showToast({ title: "暂无历史样本", icon: "none" });
      return;
    }
    this.openGroupById(group, "section_deep");
  },
  openAnswer(event) {
    const id = event.currentTarget.dataset.id;
    const item = (this.data.answers || []).find((row) => row.id === id);
    if (!item) return;
    track("section_answer", { market: this.data.market, id: String(id) });
    if (item.modal) {
      const canOpen = (item.action === "detail" && item.targetId) || (item.action === "group" && item.group);
      this.setData({
        answerSheet: {
          title: item.question,
          lines: sheetLines(item.modal),
          // 打不开就不留这个按钮：原来无论有没有目标都印「查看」，点了只是关掉。
          confirmLabel: canOpen ? "查看" : "",
          action: item.action,
          targetId: item.targetId || "",
          group: item.group || "",
        },
      });
      return;
    }
    if (!item.enabled) {
      wx.showToast({ title: item.answer || "这一项暂时没有内容", icon: "none" });
      return;
    }
    if (item.action === "detail" && item.targetId) {
      this.openDetail(item.targetId, "section_answer");
      return;
    }
    if (item.action === "group" && item.group) {
      this.openGroupById(item.group, "section_answer");
    }
  },
  openSceneEntry() {
    const entry = this.data.sceneEntry;
    if (!entry || !entry.url) return;
    track("path_open", { path: entry.id, from: `section_${this.data.market}` });
    openPage(entry.url);
  },
  openGoldChannelCompare() {
    track("path_open", { path: "scene_gold_chan_compare", from: "section_gold" });
    openPage("/pages/workspace/index?tab=overview&sub=goldchan");
  },
  openWorkspaceLink(event) {
    const ds = (event.currentTarget && event.currentTarget.dataset) || {};
    const url = String(ds.url || "");
    if (!url) return;
    track("path_open", { path: String(ds.id || "scene_workspace"), from: `section_${this.data.market}` });
    openPage(url);
  },
  openNextLink() {
    const card = this.data.deliveryCard;
    const link = this.data.nextLink;
    const url = (card && card.primaryUrl) || (link && link.url) || "";
    const id = (card && card.primaryId) || (link && link.id) || "next";
    if (!url) return;
    track("path_open", { path: id, from: `section_${this.data.market}` });
    openPage(url);
  },
  openMemberChannel(event) {
    const isVip = readIsVip() || Boolean(this.data.isVip);
    if (isVip !== Boolean(this.data.isVip)) {
      this.setData({ isVip });
    }
    if (isVip) {
      this.openYueQr(event);
      return;
    }
    const market = String(this.data.market || "hk");
    track("path_open", { path: "community_pay_gate", from: `section_${market}` });
    openPage(`/pages/community/index?from=section_${market}`);
  },
  openYueQr(event) {
    const ds = (event && event.currentTarget && event.currentTarget.dataset) || {};
    const card = this.data.deliveryCard;
    const remark = String(ds.remark || (card && card.remark) || "望岳交流");
    this.setData({
      yueQrVisible: true,
      yueQrRemark: remark,
    });
    track("offer_qr_open", { id: "paid-group", from: `section_${this.data.market}` });
  },
  closeYueQr() {
    if (this.data.yueQrVisible) this.setData({ yueQrVisible: false });
  },
  goBack() {
    wx.navigateBack({ fail: () => goHome() });
  },
  goHome() {
    goHome();
  },
  openLegal() {
    openPage("/pages/legal/index");
  },
  onShareAppMessage() {
    track("share_tap", { page: "section", market: this.data.market });
    return {
      title: `望岳投资｜${this.data.meta.title}`,
      path: `/pages/section/index?market=${this.data.market}`,
    };
  },
  onShareTimeline() {
    return {
      title: `望岳投资｜${this.data.meta.title}`,
      query: `market=${this.data.market}`,
    };
  },
});
