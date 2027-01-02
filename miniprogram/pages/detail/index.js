const { openPage, goHome } = require("../../utils/nav");
const { getDisplayMode } = require("../../utils/display-mode");
const { takeDetailSeed } = require("../../utils/nav-seed");
const { setDataIfChanged } = require("../../utils/set-data");
const PRODUCT = require("../../config/product");
const { track } = require("../../utils/analytics");
const { RESEARCH_DISCLAIMER, RISK_LABEL } = require("../../utils/disclaimer");
const { loadSnapshot, snapshotVersionKey, getBundledSnapshot } = require("../../data/store");
const { plainLabel, simpleHighlights } = require("../../utils/plain-reading");
const { freshnessBanner } = require("../../utils/freshness-ui");
const { prevTradingDateStr, clampTradingDateStr } = require("../../utils/action-freshness");
const { allItems, allAShareStockItems, findItem, findGuruQuote, money, INVESTOR_NAMES, formatRange, shortCompanyName, shortOrgList, normalizeHkAction, usHeatDriver, tickerZhLabel, tickerShortZh, usPoolItems, usSleeveItems, usIndexItems } = require("../../utils/answers");
const { scoreForItem } = require("../../utils/strategy-score");
const { buildStrategySignal } = require("../../utils/strategy-signals");
const { buildHkExitPlan, buildHkExitBands, HK_HOT_OVERSUBSCRIPTION } = require("../../utils/hk-exit-plan");
const { buildHkDecisionProfile } = require("../../utils/hk-decision");
const { isPositionChange, instrumentSuffix } = require("../../utils/guru-changes");
const { hkLeverageEligible, goldPlanView, yieldImpliedPlan, cleanUsGrossMargin, US_BANK_SYMBOLS, isABankCode } = require("../../utils/market-lenses");
const { goldTurningViews } = require("../../utils/daily-answers");
const strategyEvidence = require("../../data/strategy-evidence");
function getBundled() {
  try {
    return typeof getBundledSnapshot === "function" ? getBundledSnapshot() : null;
  } catch (_) {
    return null;
  }
}
const { captureFact, captureDecisionEvidence } = require("../../utils/fact-snapshot");
const { marketSources, dedupeSources, sourceName } = require("../../utils/sources");
const { filingsFor, formatFiling, formatFilingLine, filingCoverageNote } = require("../../utils/us-filings");
const { eventSummary, eventSources, eventFactFor } = require("../../utils/us-event-facts");
const { getDividendStability } = require("../../utils/dividend-stability");
// 「毛利率 43%」本身不回答"这算高还是低"。望岳池子里 30 只美股、20 只 A 股
// 的同口径字段就摆在快照里，把它算成「池内第 6/30」是零新增数据的一次密度提升。
const { poolRankVisual } = require("./pool-rank");
const { sparklineSvg, sampleSeries } = require("../../utils/sparkline");
const {
  PALETTE,
  toDataUri,
  donutSvg,
  gaugeSvg,
  groupedBarsSvg,
  zoneSparklineSvg,
  pentagonSvg,
  snowflakeSvg,
  dualLineSvg,
  aggregateWeeklyKlines,
  computeKlineMeta,
  klineSvg,
  buildKlineInteractive,
  pickKlinePoint,
  trendAreaSvg,
  buildTrendInteractive,
  pickTrendPoint,
} = require("../../utils/svg-charts");

const LOCAL_B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function svgDataUri(svg) {
  if (typeof toDataUri === "function") return toDataUri(svg);
  const str = String(svg || "");
  let out = "";
  for (let i = 0; i < str.length; i += 3) {
    const n = ((str.charCodeAt(i) & 255) << 16)
      | (((i + 1 < str.length ? str.charCodeAt(i + 1) : 0) & 255) << 8)
      | ((i + 2 < str.length ? str.charCodeAt(i + 2) : 0) & 255);
    out += LOCAL_B64[(n >> 18) & 63] + LOCAL_B64[(n >> 12) & 63]
      + (i + 1 < str.length ? LOCAL_B64[(n >> 6) & 63] : "=")
      + (i + 2 < str.length ? LOCAL_B64[n & 63] : "=");
  }
  return `data:image/svg+xml;base64,${out}`;
}

function buildDualLineCompareVisual(selfSeries, benchSeries, { title, selfName, benchName }) {
  const cleanA = (Array.isArray(selfSeries) ? selfSeries : []).map(Number).filter((v) => Number.isFinite(v) && v > 0);
  const cleanB = (Array.isArray(benchSeries) ? benchSeries : []).map(Number).filter((v) => Number.isFinite(v) && v > 0);
  const len = Math.min(cleanA.length, cleanB.length);
  if (len < 10) return null;
  const subA = cleanA.slice(-len);
  const subB = cleanB.slice(-len);
  const pctA = ((subA[subA.length - 1] - subA[0]) / subA[0]) * 100;
  const pctB = ((subB[subB.length - 1] - subB[0]) / subB[0]) * 100;
  const alpha = pctA - pctB;
  const fmt = (v) => `${v >= 0 ? "+" : ""}${v.toFixed(1)}%`;
  const src = dualLineSvg(subA, subB);
  if (!src) return null;
  return withChartMeta({
    kind: "dualline",
    title,
    src,
    selfLegend: `${selfName} ${fmt(pctA)}`,
    benchLegend: `${benchName} ${fmt(pctB)}`,
    alphaText: `${alpha >= 0 ? "跑赢" : "跑输"} ${fmt(alpha)}`,
    alphaTone: alpha >= 0 ? "up" : "down",
  });
}
const { annualRank } = require("../../utils/smart-money");
// 黄金四个报价之间唯一那条换算（1 金衡盎司 = 31.1035 克），栏目页和详情页共用。
const { goldParity } = require("../../utils/gold-parity");
const { recentChange, historicalGoldSeries, domesticGoldClose } = require("../../utils/gold-series");
const { marketReferenceAsOf } = require("../../utils/historical-reference");
// 快照给的日期有 ISO 时间戳、M/D/YYYY、YYYY-MM-DD 三种写法混着来。新闻资讯页
// 一进门就归一到 YYYY-MM-DD，这一页以前没做，于是同一屏并排出现「行情截至
// 2026-09-02T20:00:00.000Z」和「披露日期 2026-08-14」。共用同一个归一函数。
const { toDay, dayText, asOfText, marketDayText } = require("../../utils/dates");
function fmtMarketDate(value, market = "") {
  if (!value) return "";
  if (typeof marketDayText === "function") return marketDayText(value, market);
  return toDay(value) || dayText(value);
}
const { isQuickStarred, toggleQuickStar } = require("../../utils/quick-stars");
const { recordFootprint } = require("../../utils/footprints");
const {
  REASON_OPTIONS,
  REVIEW_CONDITION_OPTIONS,
  addDaysLabel,
  todayLabelLocal,
} = require("../../utils/change-center");
const { loadWorkspace, saveDecision, saveWatchItem } = require("../../services/member");

function normalizeMatchCode(value) {
  return String(value || "")
    .trim()
    .toUpperCase()
    .replace(/\.HK$/i, "")
    .replace(/\.(SH|SZ)$/i, "");
}

const VIP_CACHE_KEY = "wangchao_community_vip_v1";

function readIsVipFromCache() {
  try {
    if (typeof wx !== "undefined" && wx && typeof wx.getStorageSync === "function") {
      const cached = wx.getStorageSync(VIP_CACHE_KEY);
      return Boolean(cached && cached.paid);
    }
  } catch (_) {}
  return false;
}

function normalizeHolidayDataAsOf(rawAsOf, freshness) {
  const text = String(rawAsOf || "");
  if (!freshness || freshness.tone !== "muted") return text;
  const closeMatch = String(freshness.footerNote || freshness.label || "").match(/\d{4}-\d{2}-\d{2}/);
  if (closeMatch && /^资料整理\s+\d{4}-\d{2}-\d{2}/.test(text)) {
    return `最近收盘 ${closeMatch[0]}`;
  }
  return text;
}

const DETAIL_META = {
  hk: { label: "港股打新", icon: "/assets/home/hk.svg", tone: "hk" },
  us: { label: "美股投资", icon: "/assets/home/us.svg", tone: "us" },
  a: { label: "A股收息", icon: "/assets/home/a.svg", tone: "a" },
  gold: { label: "黄金追踪", icon: "/assets/home/gold.svg", tone: "gold" },
  guru: { label: "聪明钱跟踪", icon: "/assets/home/guru.svg", tone: "guru" },
  "guru-stock": { label: "机构重仓股", icon: "/assets/home/guru.svg", tone: "guru" },
};

function hasNumber(value) {
  return value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value));
}

function formatPercent(value) {
  return hasNumber(value)
    ? `${Number(value) >= 0 ? "+" : ""}${Number(value).toFixed(2)}%`
    : "暂缺";
}

function formatLarge(value) {
  if (!hasNumber(value)) return "暂缺";
  const amount = Number(value);
  const trim = (text) => String(text).replace(/\.0$/, "");
  if (Math.abs(amount) >= 1e12) return `${trim((amount / 1e12).toFixed(2))}万亿`;
  if (Math.abs(amount) >= 1e8) return `${trim((amount / 1e8).toFixed(1))}亿`;
  if (Math.abs(amount) >= 1e4) return `${trim((amount / 1e4).toFixed(1))}万`;
  return amount.toFixed(0);
}


function formatNumber(value, suffix = "") {
  return hasNumber(value) ? `${Number(value).toFixed(2)}${suffix}` : "暂缺";
}

function plainExchangeLabel(rawEx) {
  const s = String(rawEx || "").trim();
  if (!s) return null;
  if (/nasdaq|nms|ngm|ncm/i.test(s)) return "纳斯达克";
  if (/nyse|nyq/i.test(s)) return "纽交所";
  if (/arca|pcx|bats|amex|ase/i.test(s)) return "美股交易所";
  return s;
}

function plainMarketStateLabel(rawState) {
  const s = String(rawState || "").trim().toUpperCase();
  if (!s) return null;
  if (s === "CLOSED") return "已收盘";
  if (s === "REGULAR") return "交易中";
  if (s.startsWith("PRE")) return "盘前交易";
  if (s.startsWith("POST")) return "盘后交易";
  return rawState;
}

function plainSecFormBadge(rawForm) {
  const s = String(rawForm || "").trim().toUpperCase();
  if (!s) return "官方公告";
  if (s === "10-K" || s === "10-K/A") return "年度财报";
  if (s === "10-Q" || s === "10-Q/A") return "季度财报";
  if (s === "8-K" || s === "8-K/A") return "重大事项公告";
  if (s === "20-F" || s === "20-F/A") return "年度财报";
  if (s === "6-K" || s === "6-K/A") return "临时公告";
  if (s === "4") return "高管持股变动";
  if (s === "13F-HR") return "机构季报持仓";
  return s;
}

function formatPortfolioMoney(val, prefix = "$") {
  if (!hasNumber(val) || Number(val) <= 0) return "";
  const n = Number(val);
  if (n >= 1e12) return `${prefix}${(n / 1e12).toFixed(2)}万亿`;
  if (n >= 1e8) return `${prefix}${Math.round(n / 1e8).toLocaleString("en-US")}亿`;
  if (n >= 1e6) return `${prefix}${(n / 1e8).toFixed(1)}亿`;
  return `${prefix}${formatLarge(n)}`;
}

function isSparseValue(value) {
  const text = String(value == null ? "" : value).trim();
  if (!text) return true;
  return ["暂缺", "待公布", "待解析", "待核验", "暂未披露", "—", "暂无", "资料不足"].includes(text);
}

function compactFacts(rows, limit = 24) {
  return (rows || [])
    .filter((row) => Array.isArray(row) && row[0] && !isSparseValue(row[1]))
    .slice(0, limit);
}

function daysFromToday(dateText) {
  if (!dateText) return null;
  const stamp = Date.parse(String(dateText).replace(/\./g, "-"));
  if (Number.isNaN(stamp)) return null;
  const today = new Date();
  const start = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const target = Date.UTC(new Date(stamp).getUTCFullYear(), new Date(stamp).getUTCMonth(), new Date(stamp).getUTCDate());
  return Math.round((target - start) / 86400000);
}

function hkCohortVisual(evidence) {
  const hk = evidence && evidence.markets ? evidence.markets.hk : null;
  if (!hk) return null;
  const rows = [
    hasNumber(hk.averageGreyMarket)
      ? { label: "样本暗盘", value: hk.averageGreyMarket, valueText: `${Number(hk.averageGreyMarket).toFixed(1)}%` }
      : null,
    hasNumber(hk.averageFirstDay)
      ? { label: "样本首日", value: hk.averageFirstDay, valueText: `${Number(hk.averageFirstDay).toFixed(1)}%` }
      : null,
    hasNumber(hk.firstDayWinRate)
      ? { label: "首日胜率", value: hk.firstDayWinRate, valueText: `${Number(hk.firstDayWinRate).toFixed(1)}%` }
      : null,
  ].filter(Boolean);
  if (rows.length < 2) return null;
  return solidVisual(rows, "历史样本对照");
}

function setCharts(base, ...charts) {
  base.charts = charts.filter(Boolean);
  base.visual = base.charts[0] || null;
}

const DETAIL_CORNERSTONE_NOISE_RE = /禁售期|财务报告准则|会计准则|补充协议|配发结果|历史财务|公允价值|招股章程|全球发售|香港发售|国际发售|发售股份|联交所|证券及期货|概无|不适用|董事|监事|亏损|增值税|所得税|外商投资企业|中国结算|中央结算|税法|拨备|减值|应收|折旧|摊销/u;

function cleanDetailCornerstones(values) {
  if (!Array.isArray(values)) return [];
  const seen = new Set();
  const out = [];
  for (const v of values) {
    const s = String(v || "").trim();
    if (!s || s.length < 2 || s.length > 22) continue;
    if (DETAIL_CORNERSTONE_NOISE_RE.test(s)) continue;
    if (seen.has(s)) continue;
    seen.add(s);
    out.push(s);
  }
  return out;
}

function normalizeDetailSponsorShort(rawName) {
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
  return s
    .replace(/（香港）|\(香港\)|（国际）|\(国际\)|（亚洲）|\(亚洲\)|有限责任公司|股份有限公司|有限公司|金融控股|企业融资|融资|证券|国际|资本/gu, "")
    .trim()
    .slice(0, 6);
}

function buildSponsorTrackCard(raw, snapshot) {
  const names = Array.isArray(raw && raw.sponsorNames) && raw.sponsorNames.length
    ? raw.sponsorNames
    : (raw && raw.sponsor ? String(raw.sponsor).split(/[、,，/]/) : []);
  const targetSponsors = [...new Set(names.map(normalizeDetailSponsorShort).filter(Boolean))];
  if (!targetSponsors.length) return null;
  const hist = Array.isArray(snapshot && snapshot.hk && snapshot.hk.history) ? snapshot.hk.history : [];
  const rows = [];
  for (const sp of targetSponsors.slice(0, 2)) {
    const matched = hist.filter((h) => {
      const hList = Array.isArray(h && h.sponsorNames) && h.sponsorNames.length
        ? h.sponsorNames
        : (h && h.sponsor ? String(h.sponsor).split(/[、,，/]/) : []);
      return hList.map(normalizeDetailSponsorShort).includes(sp) && hasNumber(h?.historicalReview?.firstDayChange);
    });
    if (!matched.length) continue;
    const up = matched.filter((h) => Number(h.historicalReview.firstDayChange) > 0).length;
    const avg = matched.reduce((s, h) => s + Number(h.historicalReview.firstDayChange), 0) / matched.length;
    rows.push([
      `${sp}保荐样本`,
      `${matched.length}只（${up}涨 · 胜率${Math.round((up / matched.length) * 100)}%）`,
    ]);
    rows.push([
      `${sp}首日均涨`,
      `${avg >= 0 ? "+" : ""}${avg.toFixed(1)}%`,
    ]);
  }
  if (!rows.length) return null;
  return metricTilesVisual(rows, "保荐人历史战绩对照");
}

function buildSponsorSummaryShort(raw, snapshot) {
  const names = Array.isArray(raw && raw.sponsorNames) && raw.sponsorNames.length
    ? raw.sponsorNames
    : (raw && raw.sponsor ? String(raw.sponsor).split(/[、,，/]/) : []);
  const targetSponsors = [...new Set(names.map(normalizeDetailSponsorShort).filter(Boolean))];
  if (!targetSponsors.length) return "";
  const hist = Array.isArray(snapshot && snapshot.hk && snapshot.hk.history) ? snapshot.hk.history : [];
  const primary = targetSponsors[0];
  const matched = hist.filter((h) => {
    const hList = Array.isArray(h && h.sponsorNames) && h.sponsorNames.length
      ? h.sponsorNames
      : (h && h.sponsor ? String(h.sponsor).split(/[、,，/]/) : []);
    return hList.map(normalizeDetailSponsorShort).includes(primary) && hasNumber(h?.historicalReview?.firstDayChange);
  });
  const suffix = targetSponsors.length > 1 ? `等${targetSponsors.length}家` : "";
  if (matched.length > 0) {
    const up = matched.filter((h) => Number(h.historicalReview.firstDayChange) > 0).length;
    const winPct = Math.round((up / matched.length) * 100);
    return `${primary}${suffix} · 胜率${winPct}% (${matched.length}只)`;
  }
  return targetSponsors.slice(0, 2).join(" / ");
}

const GURU_STYLE_TAGLINES = {
  druckenmiller: "宏观趋势狙击 · 高确信集中表达",
  burry: "深度逆向研究 · 擅长周期与估值错配",
  buffett: "护城河复利 · 长期持有现金牛蓝筹",
  ackman: "极度集中持股 · 深度研究驱动重估",
  wood: "颠覆式创新成长 · 高弹性高波动赛道",
  lilu: "深度价值投资 · 极度集中长线持有",
  dalio: "全天候宏观对冲 · 跨资产风险平价",
  munger: "逆向集中持股 · 长期坚守少数护城河",
  leopold: "AI算力与半导体主题 · 2024新设高集中",
  "value-partners-classic": "港股深度价值 · 三十年跨周期低估挖掘",
  "fidelity-china-special": "中国特殊情况 · 龙头与低估中小盘并行",
  "jpm-china-growth": "盈利质量与增长并重 · 均衡配置港股核心",
  "chinaamc-largecap": "老牌成长均衡 · 聚焦AI算力与先进制造",
  "fullgoal-tianhui": "二十年自下而上选股 · 重企业基因淡择时",
  "xq-herun": "科技景气与周期反转结合 · 均衡控回撤",
};

function plainGuruCopy(text) {
  return String(text || "")
    .replace(/Scion\s*已停报\s*13F/gi, "赛恩资本已停更美股季报")
    .replace(/Scion\s*已注销\s*SEC\s*备案/gi, "赛恩资本已停更美股季报")
    .replace(/13F\s*公开多头模拟/gi, "公开重仓模拟")
    .replace(/13F\s*全量/gi, "公开全量")
    .replace(/13F\s*多头模拟/gi, "美股重仓模拟")
    .replace(/13F\s*仅反映/gi, "美股季报仅反映")
    .replace(/13F\s*仅含/gi, "季报仅含")
    .replace(/13F/gi, "美股季报")
    .replace(/复权\s*NAV/gi, "复权净值")
    .replace(/\bNAV\b/g, "净值")
    .replace(/\bSEC\b/g, "美国证监会");
}

function formatGuruQuarter(reportDate, profileReport, isLive, group, isPaused) {
  const rawStr = String(reportDate || profileReport || "").trim();
  const m = rawStr.match(/(\d{4})-(\d{2})/);
  if (!m) return rawStr ? rawStr.slice(0, 12) : "定期报告";
  const year = m[1];
  const month = Number(m[2]);
  if (!isLive && group === "hk") {
    return `${year}-${m[2]} 月报`;
  }
  const q = month <= 3 ? "Q1" : (month <= 6 ? "Q2" : (month <= 9 ? "Q3" : "Q4"));
  return `${year}${q}${isPaused ? " · 已停更" : ""}`;
}

function joinNames(values, fallback = "暂缺") {
  if (Array.isArray(values) && values.length) return shortOrgList(values, "", 2);
  const text = String(fallback || "").trim();
  if (!text || text === "暂缺") return "";
  const parts = text.split(/[、,，/]/).map((part) => part.trim()).filter(Boolean);
  return shortOrgList(parts.length ? parts : [text], "", 2);
}

function announceKindLabel(kind, reason) {
  if (reason && String(reason).trim()) return String(reason).trim().slice(0, 10);
  const map = {
    pricing: "定价公告",
    prospectus: "招股书",
    allotment: "配发结果",
    listing: "上市安排",
    withdrawn: "取消发行",
    update: "进展更新",
  };
  const key = String(kind || "").trim().toLowerCase();
  return map[key] || (key ? "公告已解析" : "");
}

function researchNoteShort(view = {}) {
  const state = String(view.state || "");
  if (state === "complete") return "公开资料齐全";
  if (state === "limited") return "公开资料待补";
  if (state === "withdrawn") return "发行取消";
  if (state === "review") return "待再核验";
  const note = String(view.note || "").trim();
  return note ? note.slice(0, 10) : "";
}

function compactRangeText(range, digits = 0) {
  if (!range) return null;
  const low = Number(range.low);
  const high = Number(range.high);
  if (Number.isFinite(low) && Number.isFinite(high) && low !== high) {
    return `${low.toFixed(digits)}–${high.toFixed(digits)}`;
  }
  const value = Number.isFinite(low) ? low : high;
  return Number.isFinite(value) ? value.toFixed(digits) : null;
}

function withChartMeta(chart) {
  if (!chart) return null;
  // 图表教学文案与卡片内重复说明一律关闭，保持安静通透的图表视图。
  if (chart.hint) {
    const clean = { ...chart };
    delete clean.hint;
    return clean;
  }
  return chart;
}

function trimTakeaway(text, max = 30, fallback = "") {
  const s = String(text || "").replace(/\s+/g, " ").trim();
  if (!s) return fallback;
  const firstClause = s.split(/[。\n]/)[0].trim() || s;
  return firstClause.length > max ? `${firstClause.slice(0, max - 1)}…` : firstClause;
}

let lineChartSeq = 0;

// 券商行情图那种折线走势：出成 SVG 图片（utils/sparkline.js，和首页走势卡同一套画法）。
// 以前用 canvas 原生层，切 tab 后偶尔整张画到页头上、自己的格子空着；图片跟着布局走，
// 也不用等节点量尺寸再重画。600×200 和 .line-chart-img 的 100%×200rpx 大致同比例。
const LINE_SVG = { width: 600, height: 200, grid: true };

function priceVisual(history, title, formatter = (value) => Number(value).toFixed(2), hint, changeLabel = "涨跌") {
  const values = (history || []).filter(hasNumber).map(Number);
  if (values.length < 2) return null;
  const low = Math.min(...values);
  const high = Math.max(...values);
  const latest = values[values.length - 1];
  const change = values[0] ? ((latest - values[0]) / Math.abs(values[0])) * 100 : 0;
  return withChartMeta({
    kind: "line",
    title,
    src: sparklineSvg(values, LINE_SVG),
    lowLabel: `最低 ${formatter(low)}`,
    latestLabel: `期末 ${formatter(latest)}`,
    highLabel: `最高 ${formatter(high)}`,
    // 只留涨跌一格：时间段写在标题里（「近180日国际金价」），最低/最新/最高在图下；
    // 「中位」是统计词，「样本 181」读者不知道是什么的 181，都撤掉。
    stats: [
      { label: changeLabel, value: `${change >= 0 ? "+" : ""}${change.toFixed(1)}%` },
    ],
  }, hint || "曲线越靠上价格越高；只看历史，不预测明天。");
}

// 借鉴韭圈儿×Claude 高颜值研报卡片：把结构化结论、体检条、依据与风险画成可保存转发的高清海报图。
function drawRoundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function wrapPosterText(ctx, text, x, y, maxWidth, lineHeight, maxLines) {
  const chars = Array.from(String(text || ""));
  let line = "";
  let lineCount = 0;
  let curY = y;
  for (let i = 0; i < chars.length; i++) {
    const test = line + chars[i];
    if (ctx.measureText(test).width > maxWidth && line) {
      lineCount += 1;
      if (lineCount >= maxLines) {
        ctx.fillText(`${line.slice(0, Math.max(0, line.length - 1))}…`, x, curY);
        return curY + lineHeight;
      }
      ctx.fillText(line, x, curY);
      line = chars[i];
      curY += lineHeight;
    } else {
      line = test;
    }
  }
  if (line) {
    ctx.fillText(line, x, curY);
    curY += lineHeight;
  }
  return curY;
}

function paintSharePoster(ctx, width, height, view, dataAsOf) {
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "#f4f6fa";
  ctx.fillRect(0, 0, width, height);

  // 顶部深海精装横幅
  const headerH = 128;
  const headerGrad = ctx.createLinearGradient(0, 0, width, headerH);
  headerGrad.addColorStop(0, "#0d1a33");
  headerGrad.addColorStop(0.6, "#162b52");
  headerGrad.addColorStop(1, "#1d3c74");
  ctx.fillStyle = headerGrad;
  ctx.fillRect(0, 0, width, headerH);

  ctx.fillStyle = "rgba(255,255,255,0.72)";
  ctx.font = "600 11px -apple-system, sans-serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillText(`望岳投资 · ${view.marketLabel || "公开研究卡片"}`, 20, 18);

  ctx.textAlign = "right";
  ctx.fillText(String(dataAsOf || "历史资料参考").slice(0, 22), width - 20, 18);

  ctx.textAlign = "left";
  ctx.fillStyle = "#ffffff";
  ctx.font = "700 24px -apple-system, sans-serif";
  ctx.fillText(String(view.title || "").slice(0, 12), 20, 44);

  if (view.code) {
    ctx.fillStyle = "rgba(255,255,255,0.68)";
    ctx.font = "500 12px -apple-system, sans-serif";
    ctx.fillText(String(view.code), 20, 78);
  }

  // 结论卡片
  let y = 104;
  drawRoundedRect(ctx, 16, y, width - 32, 92, 14);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.strokeStyle = "#e6ebf3";
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = "#1d5fd1";
  ctx.font = "700 12px -apple-system, sans-serif";
  ctx.fillText(`核心结论 · ${view.primaryJudgment || "先看依据"}`, 30, y + 14);

  ctx.fillStyle = "#0f172a";
  ctx.font = "500 12px -apple-system, sans-serif";
  const reasonText = (view.overview && view.overview.reason) || view.answer || "历史资料仅供研究对照";
  wrapPosterText(ctx, reasonText, 30, y + 36, width - 60, 18, 2);
  y += 104;

  // 核心指标双格
  const highlights = (view.highlights || []).slice(0, 2);
  if (highlights.length) {
    const cellW = (width - 42) / 2;
    highlights.forEach((cell, idx) => {
      const cx = 16 + idx * (cellW + 10);
      drawRoundedRect(ctx, cx, y, cellW, 56, 12);
      ctx.fillStyle = "#ffffff";
      ctx.fill();
      ctx.strokeStyle = "#e6ebf3";
      ctx.stroke();
      ctx.fillStyle = "#64748b";
      ctx.font = "500 11px -apple-system, sans-serif";
      ctx.fillText(String(cell.label || ""), cx + 12, y + 10);
      ctx.fillStyle = "#0f172a";
      ctx.font = "700 16px -apple-system, sans-serif";
      ctx.fillText(String(cell.value || "—").slice(0, 14), cx + 12, y + 29);
    });
    y += 68;
  }

  // Simply Wall St 客观体检条
  const checks = ((view.overview && view.overview.healthChecks) || []).slice(0, 3);
  if (checks.length) {
    const cardH = 34 + checks.length * 32;
    drawRoundedRect(ctx, 16, y, width - 32, cardH, 12);
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    ctx.strokeStyle = "#e6ebf3";
    ctx.stroke();
    ctx.fillStyle = "#334155";
    ctx.font = "700 12px -apple-system, sans-serif";
    ctx.fillText("客观体检对照", 30, y + 12);
    checks.forEach((chk, idx) => {
      const ry = y + 34 + idx * 30;
      ctx.fillStyle = "#475569";
      ctx.font = "500 11px -apple-system, sans-serif";
      ctx.textAlign = "left";
      ctx.fillText(chk.label, 30, ry);
      ctx.fillStyle = chk.tone === "good" ? "#15803d" : (chk.tone === "warn" ? "#b45309" : "#0f172a");
      ctx.font = "700 11px -apple-system, sans-serif";
      ctx.textAlign = "right";
      ctx.fillText(chk.valueText, width - 30, ry);
      ctx.textAlign = "left";
      drawRoundedRect(ctx, 30, ry + 16, width - 60, 6, 3);
      ctx.fillStyle = "#e6ebf2";
      ctx.fill();
      const fillW = Math.max(8, Math.round(((width - 60) * Math.min(100, Math.max(5, Number(chk.percent) || 0))) / 100));
      drawRoundedRect(ctx, 30, ry + 16, fillW, 6, 3);
      ctx.fillStyle = chk.tone === "good" ? "#16a34a" : (chk.tone === "warn" ? "#d97706" : "#1d5fd1");
      ctx.fill();
    });
    y += cardH + 12;
  }

  // 主要风险框
  const riskText = (view.overview && view.overview.keyRisk) || view.risk || "";
  if (riskText && y < height - 92) {
    drawRoundedRect(ctx, 16, y, width - 32, 68, 12);
    ctx.fillStyle = "#fffbeb";
    ctx.fill();
    ctx.strokeStyle = "#fde68a";
    ctx.stroke();
    ctx.fillStyle = "#b45309";
    ctx.font = "700 11px -apple-system, sans-serif";
    ctx.fillText("主要风险提示", 30, y + 10);
    ctx.fillStyle = "#78350f";
    ctx.font = "500 11px -apple-system, sans-serif";
    wrapPosterText(ctx, riskText, 30, y + 28, width - 60, 16, 2);
  }

  // 底部免责与品牌落款
  ctx.fillStyle = "#94a3b8";
  ctx.font = "500 10px -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("公开历史资料整理，不构成投资建议 · 微信搜「望岳投资」免费查阅", width / 2, height - 24);
  ctx.textAlign = "left";
}

function barVisual(rows, title, options = {}) {
  const usable = (rows || []).filter((item) => hasNumber(item.value));
  if (!usable.length) return null;
  const max = Math.max(...usable.map((item) => Math.abs(Number(item.value))), 1);
  // 每行已经写着标签和数值，不再在上面加「对比项/最高项」把同一组数念第二遍。
  return withChartMeta({
    kind: "bars",
    title,
    stats: [],
    items: usable.map((item, index) => ({
      id: `${index}-${item.label}`,
      label: item.label,
      valueText: item.valueText,
      width: Math.max(14, Math.round((Math.abs(Number(item.value)) / max) * 100)),
      tone: Number(item.value) < 0 ? "down" : "up",
    })),
  }, options.hint);
}

/**
 * 用报告所属年度汇总已过除息日的分红，和稳定性榜共用同一份记录。
 * 自然年收到的钱可能来自两个报告年度，不能直接拿它判断年度减息。
 * 支持按 5年 / 10年 / 全部（实际收录年限，不凑满）自由切换回看。
 */
function dividendHistoryVisual(raw, asOf, rangeId = "10") {
  const cutoff = asOf || raw.snapshotUpdatedAt || raw.priceAsOf || raw.asOf;
  if (!cutoff) return null;
  const result = getDividendStability(raw, { asOf: cutoff });
  if (!result.expectedYears.length) return null;
  const years = result.years || [];
  const totalYears = years.length;
  const endYear = Math.max(result.endYear, ...years.map((row) => row.year));
  const earliestYear = years.length ? Math.min(result.startYear, ...years.map((row) => row.year)) : result.startYear;
  const startYear = rangeId === "all"
    ? earliestYear
    : rangeId === "5"
      ? Math.max(endYear - 4, earliestYear)
      : Math.max(endYear - 9, earliestYear);
  const yearMap = new Map(years.map((row) => [row.year, row]));
  const rows = Array.from({ length: endYear - startYear + 1 }, (_, index) => {
    const year = startYear + index;
    return yearMap.get(year) || { year, perTenSharesRmb: null, complete: false };
  }).reverse();
  const maximum = Math.max(...rows.map((row) => Number(row.perTenSharesRmb) || 0), 1);
  const ranges = [];
  if (totalYears > 5) {
    ranges.push({ id: "5", label: "近5年" });
    if (totalYears > 10) ranges.push({ id: "10", label: "近10年" });
    ranges.push({ id: "all", label: `全部${totalYears}年` });
  }
  const activeRange = ranges.some((r) => r.id === rangeId)
    ? rangeId
    : (ranges[0] ? ranges[ranges.length - 1].id : "all");
  return withChartMeta({
    kind: "bars",
    isDividendHistory: true,
    activeRange,
    ranges,
    title: "所属年度分红（每10股，含税）",
    stats: [
      { label: "近5年资料", value: `${result.observedYears.length}/5年` },
      { label: "分红稳定性", value: result.score == null ? "资料不足" : `${result.score}分` },
      ...(totalYears > 0 ? [{ label: "已收录", value: `${totalYears}年` }] : []),
    ],
    items: rows.map((row) => ({
      id: `dividend-${row.year}`,
      label: `${row.year}年`,
      valueText: hasNumber(row.perTenSharesRmb)
        ? `¥${Number(row.perTenSharesRmb).toFixed(2)}${row.complete ? "" : " · 未完整"}`
        : "资料缺失",
      width: hasNumber(row.perTenSharesRmb) ? Math.max(8, Math.round((Number(row.perTenSharesRmb) / maximum) * 100)) : 0,
      tone: "up",
    })),
  });
}

/** 扁平竖柱对比：仅用于同一量纲的指标。 */
function solidVisual(rows, title, options = {}) {
  const usable = (rows || []).filter((item) => hasNumber(item.value));
  if (!usable.length) return null;
  const max = Math.max(...usable.map((item) => Math.abs(Number(item.value))), 1);
  const unique = new Set(usable.map((item) => Number(item.value).toFixed(4)));
  // 柱顶已经标着数值，多根柱子时不再重复「对比项/最高/最低」；只有全一样高时说一声，免得像没画出来。
  return withChartMeta({
    kind: "solid",
    title,
    stats: options.stats !== false && (usable.length === 1 || unique.size === 1)
      ? [{ label: "说明", value: unique.size === 1 ? "数值相同" : "单值" }]
      : [],
    items: usable.map((item, index) => ({
      id: `${index}-${item.label}`,
      label: item.label,
      valueText: item.valueText,
      height: Math.max(22, Math.round((Math.abs(Number(item.value)) / max) * 100)),
      tone: Number(item.value) < 0 ? "down" : "up",
    })),
  }, options.hint);
}

function scoreMeter(score, title, badge, hint) {
  if (!hasNumber(score)) return null;
  const value = Math.max(0, Math.min(100, Math.round(Number(score))));
  return withChartMeta({
    kind: "meter",
    // 卡片标题写的是「国际金观察分」「收息观察分」，里面那一格却统一硬编成
    // 「研究分」——五类资产里四类的分名和自己的标题对不上。分值连同满分口径
    // 一起并进标题，格子里只留真正是另一码事的「结论」。
    title: `${title} ${value}/100`,
    percent: value,
    lowLabel: "0",
    midLabel: "",
    highLabel: "100",
    stats: badge ? [{ label: "结论", value: String(badge) }] : [],
  }, hint || "");
}

function meterVisual(history, currentPrice, title, formatter = money, hint) {
  const values = (history || []).filter(hasNumber).map(Number);
  if (values.length < 2 || !hasNumber(currentPrice)) return null;
  const low = Math.min(...values);
  const high = Math.max(...values);
  const price = Number(currentPrice);
  const percent = high === low ? 50 : Math.round(((price - low) / (high - low)) * 100);
  const clamped = Math.max(0, Math.min(100, percent));
  const distanceLow = price - low;
  const distanceHigh = high - price;
  return withChartMeta({
    kind: "meter",
    title,
    percent: clamped,
    lowLabel: formatter(low),
    midLabel: `${clamped}%`,
    highLabel: formatter(high),
    stats: [
      { label: "最低", value: formatter(low) },
      { label: "当前", value: formatter(price) },
      { label: "最高", value: formatter(high) },
      { label: "距低", value: formatter(distanceLow) },
      { label: "距高", value: formatter(distanceHigh) },
    ],
  }, hint || "越靠近右边，越接近这段时间的高价。");
}

/** 与 meterVisual 同构，但区间来自显式 low/high（如按股息率回推的参考买卖价），
 * 不是历史价格数组；复用同一个 meter 图表模板，不需要新增 WXML。 */
function bandMeterVisual(low, high, current, title, formatter = money, hint) {
  if (!hasNumber(low) || !hasNumber(high) || !hasNumber(current)) return null;
  const lowValue = Math.min(Number(low), Number(high));
  const highValue = Math.max(Number(low), Number(high));
  const price = Number(current);
  const percent = highValue === lowValue ? 50 : Math.round(((price - lowValue) / (highValue - lowValue)) * 100);
  const clamped = Math.max(0, Math.min(100, percent));
  return withChartMeta({
    kind: "meter",
    title,
    percent: clamped,
    lowLabel: formatter(lowValue),
    midLabel: `样本报价 ${formatter(price)}`,
    highLabel: formatter(highValue),
    stats: [
      { label: "高息低位区", value: formatter(lowValue) },
      { label: "最新报价", value: formatter(price) },
      { label: "低息高位区", value: formatter(highValue) },
    ],
  }, hint || "");
}

function metricTilesVisual(metrics, title = "关键数据", hint) {
  const rows = (metrics || [])
    .filter((row) => Array.isArray(row) && row[1] && !isSparseValue(row[1]))
    .slice(0, 8);
  if (rows.length < 2) return null;
  return withChartMeta({
    kind: "tiles",
    title,
    stats: [],
    items: rows.map((row, index) => ({
      id: `${index}-${row[0]}`,
      label: row[0],
      valueText: String(row[1]),
    })),
  }, hint);
}

/** 招股区间：固定价不画三柱（易误解）；有高低差才画对比。 */
function offerBandVisual(raw, offerPriceText) {
  const low = hasNumber(raw.priceLow) ? Number(raw.priceLow) : null;
  const high = hasNumber(raw.priceHigh) ? Number(raw.priceHigh) : null;
  const offerMatch = String(raw.offerPrice || "").match(/[\d.]+/);
  const offer = offerMatch ? Number(offerMatch[0]) : null;
  if (low == null && high == null && offer == null) return null;
  if (low != null && high != null && low === high) {
    return metricTilesVisual([
      ["招股价", offerPriceText || `${low} 港元`],
      ["定价方式", "固定招股价"],
    ], "招股价说明");
  }
  if (low != null && high != null && low !== high) {
    return solidVisual([
      { label: "招股低", value: low, valueText: `${low}` },
      ...(offer != null ? [{ label: "招股价", value: offer, valueText: offerPriceText || `${offer}` }] : []),
      { label: "招股高", value: high, valueText: `${high}` },
    ], "招股价格带", { hint: "单位：港元。柱越高，价格越高。" });
  }
  return null;
}

/** 纯 ASCII Base64 SVG 散点图：零原生 Canvas 依赖，真机 100% 锐利且无白屏风险。 */
function buildScatterSvg(points) {
  const w = 560;
  const h = 220;
  const padL = 28;
  const padR = 28;
  const padT = 22;
  const padB = 24;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const xs = points.map((p) => Number(p.x));
  const ys = points.map((p) => Number(p.y));
  const xMin = Math.min(0, ...xs);
  const xMax = Math.max(0, ...xs);
  const yMin = Math.min(0, ...ys);
  const yMax = Math.max(0, ...ys);
  const xSpan = Math.max(xMax - xMin, 10);
  const ySpan = Math.max(yMax - yMin, 10);
  const xLo = xMin - xSpan * 0.22;
  const xHi = xMax + xSpan * 0.22;
  const yLo = yMin - ySpan * 0.22;
  const yHi = yMax + ySpan * 0.22;
  const f1 = (v) => String(Math.round(v * 10) / 10);
  const xAt = (v) => padL + ((v - xLo) / Math.max(xHi - xLo, 1e-6)) * plotW;
  const yAt = (v) => padT + (1 - (v - yLo) / Math.max(yHi - yLo, 1e-6)) * plotH;
  const zeroX = xAt(0);
  const zeroY = yAt(0);
  const mapped = points.map((p) => ({
    x: xAt(Number(p.x)),
    y: yAt(Number(p.y)),
    tone: p.tone || "self",
  }));
  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">`,
    `<rect x="0" y="0" width="${w}" height="${h}" rx="12" fill="#F7F9FC"/>`,
    `<rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" rx="6" fill="#FFFFFF" stroke="#E2E8F0" stroke-width="1.2"/>`,
  ];
  if (xLo < 0 && xHi > 0) {
    parts.push(`<line x1="${f1(zeroX)}" y1="${padT}" x2="${f1(zeroX)}" y2="${padT + plotH}" stroke="#CBD5E1" stroke-width="1.2" stroke-dasharray="4 4"/>`);
  }
  if (yLo < 0 && yHi > 0) {
    parts.push(`<line x1="${padL}" y1="${f1(zeroY)}" x2="${padL + plotW}" y2="${f1(zeroY)}" stroke="#CBD5E1" stroke-width="1.2" stroke-dasharray="4 4"/>`);
  }
  if (mapped.length === 2) {
    parts.push(`<line x1="${f1(mapped[0].x)}" y1="${f1(mapped[0].y)}" x2="${f1(mapped[1].x)}" y2="${f1(mapped[1].y)}" stroke="#94A3B8" stroke-width="1.2" stroke-opacity="0.55" stroke-dasharray="3 3"/>`);
  }
  for (const pt of mapped) {
    const fill = pt.tone === "cohort" ? "#C89B5E" : "#133A63";
    parts.push(`<circle cx="${f1(pt.x)}" cy="${f1(pt.y)}" r="12" fill="${fill}" fill-opacity="0.16"/>`);
    parts.push(`<circle cx="${f1(pt.x)}" cy="${f1(pt.y)}" r="6" fill="${fill}" stroke="#FFFFFF" stroke-width="2"/>`);
  }
  parts.push("</svg>");
  return svgDataUri(parts.join(""));
}

/** 散点图：两个可比的点（通常是"本股"和"历史样本均值"）摆在同一个二维
 * 平面上，使用纯 SVG 渲染（中文图例与坐标说明在 WXML 侧呈现）。 */
function scatterVisual(points, title, xLabel, yLabel, hint) {
  const usable = (points || []).filter((point) => point && hasNumber(point.x) && hasNumber(point.y));
  if (usable.length < 2) return null;
  const cleanPoints = usable.map((point) => ({
    label: point.label,
    x: Number(point.x),
    y: Number(point.y),
    tone: point.tone || "self",
  }));
  const fmtSigned = (v) => `${v >= 0 ? "+" : ""}${v.toFixed(1)}%`;
  return withChartMeta({
    kind: "scatter",
    src: buildScatterSvg(cleanPoints),
    title,
    xLabel,
    yLabel,
    legend: cleanPoints.map((pt) => ({
      label: pt.label,
      tone: pt.tone,
      coordsText: `暗盘 ${fmtSigned(pt.x)} / 首日 ${fmtSigned(pt.y)}`,
    })),
    stats: cleanPoints.map((point) => ({
      label: point.label,
      value: `${point.x.toFixed(1)} / ${point.y.toFixed(1)}`,
    })),
  }, hint);
}

/** 上市后表现曲线：把暗盘/首日/五日/五日最高四个独立百分比，串成一条从
 * 发行价（0%）出发的涨跌路径——复用现成的 line 图表种类和画法；比四根独立柱子更看得出"越走越强/越走越弱"的走势。 */
function hkPerformanceCurveVisual(review) {
  const points = [
    { label: "发行价", value: 0 },
    hasNumber(review?.greyMarketChange) ? { label: "暗盘", value: Number(review.greyMarketChange) } : null,
    hasNumber(review?.firstDayChange) ? { label: "首日", value: Number(review.firstDayChange) } : null,
    hasNumber(review?.fiveDayChange) ? { label: "五日", value: Number(review.fiveDayChange) } : null,
    hasNumber(review?.fiveDayHighChange) ? { label: "五日最高", value: Number(review.fiveDayHighChange) } : null,
  ].filter(Boolean);
  if (points.length < 3) return null;
  const values = points.map((point) => point.value);
  const latest = points[points.length - 1];
  const low = Math.min(...values);
  const high = Math.max(...values);
  return withChartMeta({
    kind: "line",
    title: "上市后表现曲线",
    src: sparklineSvg(values, LINE_SVG),
    lowLabel: `最低 ${formatPercent(low)}`,
    latestLabel: `${latest.label} ${formatPercent(latest.value)}`,
    highLabel: `最高 ${formatPercent(high)}`,
    stats: points.map((point) => ({ label: point.label, value: formatPercent(point.value) })),
  }, "以发行价为基准（0%）；曲线向上表示相对发行价上涨。");
}

/** 本股 vs 历史样本：把 hkCohortVisual 里两个独立柱状平均值，换成"本股"和
 * "样本均值"两个点摆在暗盘×首日的平面上——散点比柱状图更容易看出本股相对
 * 历史样本是偏强还是偏弱、方向是否一致（同涨/同跌/背离）。 */
function hkCohortScatterVisual(review, evidence) {
  const hk = evidence && evidence.markets ? evidence.markets.hk : null;
  if (!hk || !hasNumber(hk.averageGreyMarket) || !hasNumber(hk.averageFirstDay)) return null;
  if (!hasNumber(review?.greyMarketChange) || !hasNumber(review?.firstDayChange)) return null;
  const points = [
    { label: "本股", x: Number(review.greyMarketChange), y: Number(review.firstDayChange), tone: "self" },
    { label: "样本均值", x: Number(hk.averageGreyMarket), y: Number(hk.averageFirstDay), tone: "cohort" },
  ];
  return scatterVisual(
    points,
    "暗盘×首日：本股对照样本",
    "暗盘涨跌%",
    "首日涨跌%",
    `样本均值来自 ${hk.points || "多"} 个 IPO 事件，只作对照，不预测本股。`,
  );
}

/** 「打中后观察分位」原来是四行密文字，每行把热/冷两档中位、映射价、收正
 * 只数、区间挤在一句里，读起来很费劲。改成横向柱状图：中位涨跌一眼比出
 * 超购热门批（≥1000倍）和一般批的差距；收正只数并入柱子自己的数字，历史
 * 样本量与首日胜率挪到底部 stats。分档口径和原文字版一致——暗盘/首日
 * 能分档就分档，分不开时退回合并中位；首周历史上从不分档，只有一档。 */
function hkExitTierBarsVisual(bands) {
  if (!bands) return null;
  const rows = [];
  const addTier = (key, label) => {
    const hot = bands.hot && bands.hot[key];
    const cool = bands.cool && bands.cool[key];
    if (hot && hot.n && hasNumber(hot.p50) && cool && cool.n && hasNumber(cool.p50)) {
      rows.push({ label: `${label}·热门批`, value: hot.p50, valueText: `${formatPercent(hot.p50)}（${hot.positive}/${hot.n}收正）` });
      rows.push({ label: `${label}·一般批`, value: cool.p50, valueText: `${formatPercent(cool.p50)}（${cool.positive}/${cool.n}收正）` });
    } else {
      const combined = bands[key];
      if (combined && combined.n && hasNumber(combined.p50)) {
        rows.push({ label, value: combined.p50, valueText: `${formatPercent(combined.p50)}（${combined.positive}/${combined.n}收正）` });
      }
    }
  };
  addTier("grey", "暗盘");
  addTier("firstDay", "首日");
  const fiveDay = bands.fiveDay;
  if (fiveDay && fiveDay.n && hasNumber(fiveDay.p50)) {
    rows.push({ label: "首周", value: fiveDay.p50, valueText: `${formatPercent(fiveDay.p50)}（${fiveDay.positive}/${fiveDay.n}收正）` });
  }
  if (rows.length < 2) return null;
  const chart = barVisual(rows, "打中后同类新股涨跌分布", { stats: false });
  if (!chart) return null;
  chart.stats = [
    { label: "历史样本", value: `${bands.sampleCount || 0}只` },
    { label: "热门批口径", value: `超购${HK_HOT_OVERSUBSCRIPTION}倍以上` },
  ];
  return chart;
}

/** 用户五步打新规则：用柱状图展示每一步的判定强度，比纯文字列表更快看出
 * 在哪一步定案——通过/命中=100（决定性正向或放行），不通过=0（一票否决，
 * 只在第一步出现），未命中=50（不否决，进入下一步）。只有真正跑到的步骤
 * 才在 personalRule.steps 里，后面步骤因为提前收敛压根没跑，图上不出现——
 * 不是被隐藏，是没发生。 */
function personalRuleStepsVisual(personalRule) {
  const steps = (personalRule && personalRule.steps) || [];
  if (steps.length < 2) return null;
  // 不通过用负值而不是 0——solidVisual 按正负分配颜色（down=暖色警示），一票
  // 否决的那一步理应是满格的暖色柱子，不能矮矮地和"未命中"一样是绿色。
  const strengthOf = (result) => {
    if (result === "通过" || result === "命中") return 100;
    if (result === "不通过") return -100;
    if (result === "未命中") return 50;
    return null;
  };
  const rows = steps
    .map((step) => {
      const strength = strengthOf(step.result);
      return strength == null ? null : { label: `第${step.step}步`, value: strength, valueText: step.result };
    })
    .filter(Boolean);
  if (rows.length < 2) return null;
  const chart = solidVisual(rows, "我的五步打新规则", { stats: false });
  if (!chart) return null;
  chart.stats = [{ label: "结论", value: personalRule.verdict || "—" }];
  return chart;
}

function historyStats(history) {
  const values = (history || []).filter(hasNumber).map(Number).sort((left, right) => left - right);
  if (!values.length) return null;
  const middle = Math.floor(values.length / 2);
  const median = values.length % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2;
  return { low: values[0], median, high: values[values.length - 1], count: values.length };
}

function investorHoldings(snapshot, symbol) {
  return (snapshot.investors || [])
    .map((investor) => {
      const holding = (investor.holdings || []).find((entry) => entry.ticker === symbol);
      if (!holding) return null;
      return {
        investorId: investor.id || "",
        name: INVESTOR_NAMES[investor.id] || investor.name,
        // 这只票自己的详情页也会读到这份持仓：不标出期权，读的人会以为
        // 这家机构是在买正股，而实际可能是一张方向相反的看跌/看涨期权。
        value: `${formatNumber(holding.weight, "%")}${instrumentSuffix(holding.putCall)} · ${holding.changeLabel || "变化待核验"}`,
      };
    })
    .filter(Boolean);
}

const HK_LOOKUP_CACHE = typeof WeakMap === "function" ? new WeakMap() : null;

const DETAIL_STOCK_ALIAS_RULES = [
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

const HK_ENGLISH_NAME_ALIASES = [
  [/ZHONGJI\s+INNOLIGHT/i, "中际旭创"],
  [/DONGSHAN\s+PRES?ISION/i, "东山精密"],
  [/LUXSHARE/i, "立讯精密"],
  [/NEXCHIP/i, "晶合集成"],
  [/THREE[\s-]*CIRCLE/i, "三环集团"],
];

function getHkStockLookup(snapshot) {
  if (!snapshot) return { byCode: new Map(), byName: new Map() };
  if (HK_LOOKUP_CACHE && HK_LOOKUP_CACHE.has(snapshot)) return HK_LOOKUP_CACHE.get(snapshot);
  const byCode = new Map();
  const byName = new Map();
  const hkItems = allItems(snapshot, "hk") || [];
  for (const it of hkItems) {
    if (!it || !it.id) continue;
    const idStr = String(it.id).trim();
    const rawCode = String(it.code || it.id || "").trim().toUpperCase().replace(/\.HK$/i, "");
    const noZero = rawCode.replace(/^0+/, "");
    if (rawCode) byCode.set(rawCode, idStr);
    if (noZero && /^\d+$/.test(noZero)) byCode.set(noZero, idStr);
    const fullName = String(it.name || "").trim();
    const shortNm = shortCompanyName(fullName, fullName, 12).trim();
    if (fullName && fullName.length >= 2) byName.set(fullName.toUpperCase(), idStr);
    if (shortNm && shortNm.length >= 2) byName.set(shortNm.toUpperCase(), idStr);
  }
  const res = { byCode, byName };
  if (HK_LOOKUP_CACHE) HK_LOOKUP_CACHE.set(snapshot, res);
  return res;
}

function matchGuruHoldingToTarget(holding, targetSym, targetName) {
  if (!holding) return false;
  const targetClean = String(targetSym || "").trim().toUpperCase();
  const targetStripped = targetClean.replace(/\.(HK|SH|SZ|US)$/i, "");
  const targetNoZero = targetStripped.replace(/^0+/, "");
  const targetNameClean = String(targetName || "").replace(/（.*?）|\(.*?\)|看跌|看涨/g, "").trim().toLowerCase();
  const targetShort = tickerShortZh(targetSym, targetName).replace(/（.*?）|\(.*?\)|看跌|看涨/g, "").trim().toLowerCase();

  const hRawTick = String(holding.ticker || holding.code || "").trim();
  const hTickUpper = hRawTick.toUpperCase();
  const hStripped = hTickUpper.replace(/\.(HK|SH|SZ|US)$/i, "");
  const hNoZero = hStripped.replace(/^0+/, "");
  const hIssuer = String(holding.issuer || holding.name || "").trim();
  const hProbe = `${hRawTick} ${hIssuer}`;
  const hZh = tickerShortZh(hRawTick, hIssuer).replace(/（.*?）|\(.*?\)|看跌|看涨/g, "").trim().toLowerCase();
  const hRawLower = hIssuer.toLowerCase();

  for (const rule of DETAIL_STOCK_ALIAS_RULES) {
    const targetIsRule = targetClean === rule.id
      || (rule.id === "BABA" && targetClean === "9988.HK")
      || (rule.market === "guru-stock" && targetStripped && targetStripped === rule.id.replace(/\.(HK|SH|SZ|US)$/i, ""));
    if (targetIsRule) {
      if (rule.exclude && rule.exclude.test(hProbe)) return false;
      if (rule.pattern.test(hProbe) || (hZh && rule.pattern.test(hZh))) return true;
    }
  }
  if (targetClean === "0700.HK" && /MUSIC|音乐|\bTME\b/i.test(hProbe)) return false;

  return Boolean(
    (targetStripped && hStripped && (hStripped === targetStripped || (targetNoZero && /^\d+$/.test(targetNoZero) && hNoZero === targetNoZero)))
    || (targetNameClean && (hZh === targetNameClean || hRawLower === targetNameClean))
    || (targetShort && targetShort.length >= 2 && (hZh === targetShort || (targetNameClean && hZh.includes(targetShort) && targetShort === targetNameClean)))
  );
}

function findAllGuruHolders(snapshot, rawTicker, rawName) {
  if (!snapshot) return [];
  const guruProfiles = allItems(snapshot, "guru").filter((it) => it && it.group !== "overlap");
  const out = [];
  for (const prof of guruProfiles) {
    const holds = Array.isArray(prof.raw?.holdings) ? prof.raw.holdings : [];
    for (const h of holds) {
      if (!h) continue;
      if (matchGuruHoldingToTarget(h, rawTicker, rawName)) {
        const w = hasNumber(h.weight) ? Number(h.weight) : null;
        const valText = formatPortfolioMoney(h.value, prof.group === "a" ? "¥" : "$");
        out.push({
          investorId: prof.id || "",
          name: INVESTOR_NAMES[prof.id] || prof.name || prof.id,
          shortName: (prof.raw?.profile?.name || prof.name || prof.id).split("/")[0].trim(),
          weight: w,
          weightText: w != null ? `${w.toFixed(1)}%` : "—",
          valueText: valText,
          changeLabel: String(h.changeLabel || "公开持有"),
          putCall: h.putCall || null,
          value: `${w != null ? `${w.toFixed(1)}%` : "—"}${instrumentSuffix(h.putCall)}${valText ? ` · ${valText}` : ""} · ${h.changeLabel || "公开持有"}`,
        });
        break;
      }
    }
  }
  return out.sort((a, b) => (b.weight ?? -1) - (a.weight ?? -1));
}

function resolveDetailStockLink(snapshot, rawTicker, rawName) {
  if (!snapshot) return { linkMarket: "", linkId: "" };
  const rawTickStr = String(rawTicker || "").trim();
  const sym = rawTickStr.toUpperCase().replace(/\.(SH|SZ|US)$/i, "");
  const cleanName = String(rawName || "").replace(/（.*?）|\(.*?\)|看跌|看涨/g, "").trim();
  const probe = `${rawTickStr} ${cleanName}`.trim();

  const usStocks = (snapshot.us && snapshot.us.stocks) || [];
  const usSleeves = (snapshot.us && snapshot.us.sleeveQuotes) || [];
  const hasUs = (code) => {
    const u = String(code || "").toUpperCase();
    return usStocks.some((s) => String(s.symbol || "").toUpperCase() === u)
      || usSleeves.some((s) => String(s.symbol || "").toUpperCase() === u);
  };
  if (sym && hasUs(sym)) return { linkMarket: "us", linkId: sym };
  if (sym === "GOOG" && hasUs("GOOGL")) return { linkMarket: "us", linkId: "GOOGL" };
  if ((sym === "SPY" || sym === "IVV") && hasUs("VOO")) return { linkMarket: "us", linkId: "VOO" };
  if (cleanName) {
    for (const s of [...usStocks, ...usSleeves]) {
      const sSym = String((s && s.symbol) || "").toUpperCase();
      if (!sSym) continue;
      const zh = tickerShortZh(sSym, sSym);
      if (zh && zh === cleanName) return { linkMarket: "us", linkId: sSym };
    }
  }

  const aQuotes = (snapshot.aShare && snapshot.aShare.quotes) || [];
  const aFunds = (snapshot.aShare && snapshot.aShare.funds) || [];
  const findA = (code, nm) => {
    for (const q of aQuotes) {
      const cleanCode = String((q && q.code) || "").replace(/\.(SH|SZ)$/i, "").toUpperCase();
      if (code && cleanCode === code) return cleanCode;
      if (nm && q && q.name && (nm === q.name || nm.includes(q.name))) return cleanCode;
    }
    for (const f of aFunds) {
      const cleanCode = String((f && f.code) || "").replace(/\.(SH|SZ)$/i, "").toUpperCase();
      if (code && cleanCode === code) return cleanCode;
    }
    return "";
  };
  const aHit = findA(sym, cleanName);
  if (aHit) return { linkMarket: "a", linkId: aHit };

  const gqHit = findGuruQuote(snapshot, rawTicker, cleanName || rawName);
  if (gqHit && gqHit.key) {
    return { linkMarket: "guru-stock", linkId: gqHit.key };
  }

  for (const rule of DETAIL_STOCK_ALIAS_RULES) {
    if (rule.exclude && rule.exclude.test(probe)) continue;
    if (!rule.pattern.test(probe)) continue;
    if (rule.market === "us" && hasUs(rule.id)) return { linkMarket: "us", linkId: rule.id };
    if (rule.market === "a") {
      const aliasA = findA(rule.id, "");
      if (aliasA) return { linkMarket: "a", linkId: aliasA };
    }
    if (rule.market === "guru-stock") {
      const aliasGq = findGuruQuote(snapshot, rule.id, "");
      if (aliasGq && aliasGq.key) return { linkMarket: "guru-stock", linkId: aliasGq.key };
    }
  }

  const hkLookup = getHkStockLookup(snapshot);
  const hkCodeCand = rawTickStr.toUpperCase().replace(/\.HK$/i, "");
  const hkNoZero = hkCodeCand.replace(/^0+/, "");
  if ((/\.HK$/i.test(rawTickStr) || /^\d{4,5}$/.test(hkCodeCand)) && hkNoZero) {
    const hkId = hkLookup.byCode.get(hkCodeCand) || hkLookup.byCode.get(hkNoZero);
    if (hkId) return { linkMarket: "hk", linkId: hkId };
  }
  if (cleanName && cleanName.length >= 2) {
    const hkByName = hkLookup.byName.get(cleanName.toUpperCase());
    if (hkByName) return { linkMarket: "hk", linkId: hkByName };
  }
  for (const [pat, zhTarget] of HK_ENGLISH_NAME_ALIASES) {
    if (pat.test(probe)) {
      const hkByAlias = hkLookup.byName.get(zhTarget.toUpperCase());
      if (hkByAlias) return { linkMarket: "hk", linkId: hkByAlias };
    }
  }
  return { linkMarket: "", linkId: "" };
}

function baseView(item) {
  const meta = DETAIL_META[item.market] || DETAIL_META.hk;
  return {
    title: item.name,
    code: item.code,
    badge: item.badge,
    marketLabel: meta.label,
    icon: meta.icon,
    tone: meta.tone,
    score: item.scoreText || (item.score > 0 ? `${item.score} 分` : "待核验"),
    rank: item.rank ? `第 ${item.rank} 名` : "当前分类",
    answer: item.one,
    metrics: [],
    highlights: [],
    visual: null,
    charts: [],
    facts: [],
    holdings: [],
    analysis: [],
    factsTitle: "详细资料",
    metricsTitle: "关键数据",
    actions: [],
    risk: "数据不足时宁可不给硬答案。",
    riskItems: [],
    riskLabel: RISK_LABEL,
    pageHelp: "",
    sourceNote: "公开资料整理",
    disclaimer: RESEARCH_DISCLAIMER,
  };
}

function buildHKView(base, item, snapshot) {
  const raw = item.raw || {};
  const review = raw.historicalReview || {};
  const answer = raw.publicAnswer || {};
  const ended = item.group === "ended";
  const offerPrice = raw.offerPrice || (raw.priceLow && raw.priceHigh ? `${raw.priceLow}-${raw.priceHigh}港元` : "待公布");
  const sponsors = joinNames(raw.sponsorNames, raw.sponsor || "");
  const underwriters = joinNames(raw.underwriterNames, "");
  const cleanCsList = cleanDetailCornerstones(raw.cornerstoneInvestors);
  const cornerstones = joinNames(cleanCsList, "");
  const stabilizer = shortOrgList([raw.stabilizingManager].filter(Boolean), "", 1);
  const lotSize = raw.boardLot || (raw.boardLotShares ? `${raw.boardLotShares}` : null);
  const offer = hasNumber(raw.priceHigh) ? Number(raw.priceHigh)
    : (hasNumber(raw.priceLow) ? Number(raw.priceLow) : null);
  const publicShares = hasNumber(raw.publicOfferShares) ? Number(raw.publicOfferShares) : null;
  const publicValue = offer != null && publicShares != null ? offer * publicShares : null;
  const daysToDeadline = daysFromToday(raw.offerDeadline || raw.offerEnd);
  const daysToListing = daysFromToday(raw.listingDate);
  const announce = raw.announcementExtraction || {};
  const prospectus = raw.prospectusExtraction || {};
  // group 是否 ended 只看上游配发结果/结论，不看日期——认购截止到配发结果出来
  // 之前有个空档，这段时间 group 仍是「非 ended」，但「可关注申购」这种邀请
  // 继续申购的措辞已经不成立了，得单独判一次日期。
  const deadlinePassed = !ended && daysToDeadline != null && daysToDeadline < 0;
  // 原定上市日已过但快照仍没有上市结果时，不能继续把旧进度写成「等待上市」。
  const listingProgressUnverified = !ended && daysToListing != null && daysToListing < 0;
  const deadlineLabel = (value) => (value == null ? null : (value < 0 ? "已截止" : (value === 0 ? "今天" : `${value}天`)));
  const hkFresh = (!snapshot || snapshot.actionsFresh !== false) && raw.actionsFresh !== false;
  const isWithdrawn = Boolean(raw.withdrawn || item.group === "cancelled");
  base.hkDecision = !ended && !isWithdrawn
    ? buildHkDecisionProfile(item, snapshot, { fresh: hkFresh })
    : null;

  // 单一事实来源：在招/待上市港股新股结论唯一取自 utils/hk-decision.js（applyVerdict），
  // 彻底杜绝 Hero「值得申购」+ 次胶囊「可研究申购」+ 下方「谨慎参与」三重冲突。
  let unifiedVerdict = "谨慎参与";
  let unifiedTone = "caution";
  if (isWithdrawn) {
    unifiedVerdict = "已取消发行";
    unifiedTone = "settled";
  } else if (ended) {
    if (hasNumber(review.firstDayChange)) {
      const fd = Number(review.firstDayChange);
      unifiedVerdict = `已上市 ${fd >= 0 ? "+" : ""}${fd.toFixed(1)}%`;
      unifiedTone = fd > 0.05 ? "up" : (fd < -0.05 ? "down" : "settled");
    } else if (hasNumber(raw.currentPrice) && hasNumber(raw.offerPriceValue) && Number(raw.offerPriceValue) > 0) {
      const cum = ((Number(raw.currentPrice) - Number(raw.offerPriceValue)) / Number(raw.offerPriceValue)) * 100;
      unifiedVerdict = `已上市 ${cum >= 0 ? "+" : ""}${cum.toFixed(1)}%`;
      unifiedTone = cum > 0.05 ? "up" : (cum < -0.05 ? "down" : "settled");
    } else {
      unifiedVerdict = "已上市";
      unifiedTone = "settled";
    }
  } else if (!hkFresh) {
    unifiedVerdict = "数据待更新";
    unifiedTone = "settled";
  } else if (listingProgressUnverified) {
    unifiedVerdict = "进展待核";
    unifiedTone = "settled";
  } else if (deadlinePassed) {
    unifiedVerdict = "认购已截止";
    unifiedTone = "settled";
  } else if (base.hkDecision && base.hkDecision.applyVerdict) {
    unifiedVerdict = base.hkDecision.applyVerdict;
    unifiedTone = base.hkDecision.applyTone || "caution";
  }

  base._hkUnifiedVerdict = unifiedVerdict;
  base._hkUnifiedTone = unifiedTone;
  base.badge = unifiedVerdict;
  // 详情页读的是 raw.publicAnswer，绕过了 hkActionFromItem，所以退掉的措辞要在
  // 这里再过一次同一个归一化，否则首页改好了详情页还留着「卖点」。
  base.answer = listingProgressUnverified
    ? "原定上市日期已过，上市及配发进展待核验。"
    : deadlinePassed
    ? `认购已截止，等待${raw.listingDate ? `上市（${raw.listingDate}）` : "配发结果"}。`
    : (normalizeHkAction(answer.action, "") || item.one || item.badge);
  base.metrics = ended
    ? compactFacts([
        ["是否申购", item.badge || answer.verdict || "已结束"],
        ["一手中签", hasNumber(raw.oneLotRate) ? `${Number(raw.oneLotRate).toFixed(1)}%` : null],
        ["招股价", offerPrice],
        ["一手入场", hasNumber(raw.entryFee) ? `${Number(raw.entryFee).toFixed(0)}港元` : null],
        ["暗盘涨跌", formatPercent(review.greyMarketChange)],
        ["首日涨跌", formatPercent(review.firstDayChange)],
        ["五日涨跌", formatPercent(review.fiveDayChange)],
        ["五日最高", formatPercent(review.fiveDayHighChange)],
        ["上市日期", raw.listingDate],
        ["公开认购", hasNumber(raw.publicOversubscription) ? `${Number(raw.publicOversubscription).toFixed(2)}倍` : null],
        ["公开发售", publicShares != null ? formatLarge(publicShares) : null],
        ["公开发售额", publicValue != null ? `${formatLarge(publicValue)}港元` : null],
      ], 12)
    : compactFacts([
        ["是否申购", item.badge || "先看结论"],
        ["研究分", hasNumber(answer.score) ? `${Number(answer.score)}` : null],
        ["一手入场", hasNumber(raw.entryFee) ? `${Number(raw.entryFee).toFixed(0)}港元` : null],
        ["招股价", offerPrice],
        ["一手中签", hasNumber(raw.oneLotRate) ? `${Number(raw.oneLotRate).toFixed(1)}%` : null],
        ["认购截止", raw.offerDeadline || raw.offerEnd],
        ["截止剩余", deadlineLabel(daysToDeadline)],
        ["上市日期", raw.listingDate],
        ["距预计上市", daysToListing != null && daysToListing >= 0 ? `${daysToListing}天` : null],
        ["一手股数", lotSize ? `${lotSize}股` : null],
        ["公开发售", publicShares != null ? formatLarge(publicShares) : null],
        ["发售额估", publicValue != null ? `${formatLarge(publicValue)}港元` : null],
        ["公开认购", hasNumber(raw.publicOversubscription) ? `${Number(raw.publicOversubscription).toFixed(2)}倍` : null],
        ["大机构锁仓(基石)", hasNumber(raw.cornerstonePercent) ? `${Number(raw.cornerstonePercent).toFixed(1)}%` : null],
      ], 14);

  base.highlights = ended
    ? [
        hasNumber(review.greyMarketChange) ? { label: "前夜", value: formatPercent(review.greyMarketChange) } : null,
        hasNumber(review.firstDayChange) ? { label: "首日", value: formatPercent(review.firstDayChange) } : null,
        hasNumber(review.fiveDayChange) ? { label: "五日", value: formatPercent(review.fiveDayChange) } : null,
        hasNumber(raw.oneLotRate)
          ? { label: "中签", value: `${Number(raw.oneLotRate).toFixed(1)}%` }
          : (offer != null ? { label: "发行价", value: `${offer.toFixed(2)}港元` } : null),
      ].filter(Boolean)
    : [
        // 第一格原本又写一遍 item.badge，和正上方那条绿色「结论」条一字不差；
        // 退成「研究分」又会和标题下那枚「研究分 77」胶囊在同一屏撞第二次。
        // 中签率、公开认购倍数要等配售结果才有，有就优先显示；都没有时改放上市
        // 日——打新的人这一屏真正缺的是钱要锁到哪天，而它只躺在「资料」里。
        // 另外「一手 3949」「招股 19.55」都没有单位，单位直接写进数字。
        hasNumber(raw.oneLotRate)
          ? { label: "一手中签", value: `${Number(raw.oneLotRate).toFixed(1)}%` }
          : (hasNumber(raw.publicOversubscription)
            ? { label: "公开认购", value: `${Number(raw.publicOversubscription).toFixed(1)}倍` }
            : { label: listingProgressUnverified ? "原定上市" : "预计上市", value: raw.listingDate ? String(raw.listingDate).slice(5) : "待公布" }),
        { label: "一手金额", value: hasNumber(raw.entryFee) ? `${Number(raw.entryFee).toFixed(0)}港元` : "待公布" },
        { label: "招股价", value: offer != null ? `${offer.toFixed(2)}港元` : "待公布" },
        // 「截止 0天」读起来像已经结束了，其实是今天最后一天；负数则是
        // 认购期已过、配发结果还没出来的空档，写「已截止」而不是「-2天」。
        {
          label: "认购截止",
          value: daysToDeadline == null
            ? (raw.offerDeadline || "待公布")
            : (daysToDeadline > 0 ? `还剩${daysToDeadline}天` : deadlineLabel(daysToDeadline)),
        },
      ];

  const scheduleTiles = metricTilesVisual([
    ["招股开始", raw.offerStart],
    ["认购截止", raw.offerDeadline || raw.offerEnd],
    [listingProgressUnverified ? "原定上市" : "预计上市", raw.listingDate],
    ["截止剩余", deadlineLabel(daysToDeadline)],
    ["距预计上市", daysToListing != null && daysToListing >= 0 ? `${daysToListing}天` : null],
  ].filter((row) => row[1]), "认购时间表", "先看还能不能打、什么时候上市。");

  const capitalTiles = metricTilesVisual([
    ["招股价", offer != null ? `${offer.toFixed(2)}港元` : offerPrice],
    ["一手入场", hasNumber(raw.entryFee) ? `${Number(raw.entryFee).toFixed(0)}港元` : null],
    ["一手股数", lotSize ? `${lotSize}股` : null],
    ["公开发售股数", publicShares != null ? formatLarge(publicShares) : null],
    ["公开发售额", publicValue != null ? `${formatLarge(publicValue)}港元` : null],
    ["公开认购", hasNumber(raw.publicOversubscription) ? `${Number(raw.publicOversubscription).toFixed(2)}倍` : null],
  ].filter((row) => row[1]), "发行规模", "金额与股数都来自公开招股资料。");

  const structureTiles = metricTilesVisual([
    ["保荐人", sponsors || null],
    ["承销商", underwriters || null],
    ["护盘稳价机构", stabilizer || null],
    ["大机构锁仓方(基石)", cornerstones || null],
    ["大机构锁仓占比", hasNumber(raw.cornerstonePercent) ? `${Number(raw.cornerstonePercent).toFixed(1)}%` : null],
    ["大机构锁仓金额", hasNumber(raw.cornerstoneAmount) ? formatLarge(raw.cornerstoneAmount) : null],
    ["A+H", raw.isAH === true ? "是" : (raw.isAH === false ? "否" : null)],
    ["所属行业", raw.industry || null],
  ].filter((row) => row[1]), "中介与结构", "以港交所公开招股文件披露为准。");

  // 解析字段数、基石占比、一手中签、公开认购这些数字已经并入下面的雷达图；
  // 这里只留雷达图管不了的分类信息（状态/类型/文字说明/来源），不重复摆数字。
  const qualityTiles = metricTilesVisual([
    ["资料状态", raw.researchView?.label || null],
    ["公告类型", announceKindLabel(announce.kind, announce.reason) || null],
    ["资料说明", researchNoteShort(raw.researchView) || null],
    ["来源", sourceName(raw.source) || "港交所"],
  ].filter((row) => row[1]), "资料说明", "数据与状态均来自港交所公开公告。");

  const qualityRadar = null;
  const sponsorTrackTiles = buildSponsorTrackCard(raw, snapshot);
  const performanceCurve = hkPerformanceCurveVisual(review);
  const cohortScatter = hkCohortScatterVisual(review, strategyEvidence);
  const ruleSteps = personalRuleStepsVisual(raw.personalRule);
  // ended（已上市）看自己这一只的实际结果，走 performanceCurve；非 ended
  // （还在认购中）没有本股结果，只能看同类历史样本分布，走这张分档柱状图。
  const exitTierBars = ended ? null : hkExitTierBarsVisual(buildHkExitBands(snapshot));

  if (ended) {
    setCharts(
      base,
      performanceCurve,
      cohortScatter || hkCohortVisual(strategyEvidence),
      qualityRadar,
      capitalTiles,
      structureTiles,
      sponsorTrackTiles,
      qualityTiles,
      scoreMeter(answer.score, "研究分", item.badge || answer.verdict),
    );
    base.pageHelp = "";
  } else {
    setCharts(
      base,
      scoreMeter(answer.score, "研究分", item.badge || answer.verdict),
      ruleSteps,
      qualityRadar,
      scheduleTiles,
      capitalTiles,
      offerBandVisual(raw, offerPrice),
      sponsorTrackTiles,
      exitTierBars,
      hkCohortVisual(strategyEvidence),
      structureTiles,
      qualityTiles,
    );
    base.pageHelp = "";
  }

  const statsSummary = strategyEvidence && strategyEvidence.hkSummary ? strategyEvidence.hkSummary : null;
  let hkWinDonut = null;
  const hkHistList = Array.isArray(snapshot?.hk?.history) ? snapshot.hk.history : [];
  const fdValid = hkHistList
    .map((h) => Number(h?.historicalReview?.firstDayChange))
    .filter((v) => Number.isFinite(v));
  if (fdValid.length >= 5) {
    const upN = fdValid.filter((v) => v > 0).length;
    const flatN = fdValid.filter((v) => v === 0).length;
    const downN = fdValid.filter((v) => v < 0).length;
    const winPct = Math.round((upN / fdValid.length) * 100);
    const segs = [
      { label: "首日上涨", value: upN, pctText: `${upN}只 (${winPct}%)`, color: "#dc4c3e" },
      ...(flatN > 0 ? [{ label: "首日持平", value: flatN, pctText: `${flatN}只`, color: "#94a3b8" }] : []),
      { label: "首日破发", value: downN, pctText: `${downN}只 (${Math.round((downN / fdValid.length) * 100)}%)`, color: "#159960" },
    ].filter((s) => s.value > 0);
    hkWinDonut = withChartMeta({
      kind: "donut",
      title: `近${fdValid.length}只新股首日涨跌分布`,
      src: donutSvg(segs),
      centerMain: `${winPct}%`,
      centerSub: "首日胜率",
      legend: segs,
    });
  }
  let hkStructureDonut = null;
  const effectiveCsPct = hasNumber(raw.cornerstonePercent) && Number(raw.cornerstonePercent) > 0
    ? Number(raw.cornerstonePercent)
    : (hasNumber(raw.cornerstoneAmount) && publicValue != null && publicValue > 0
      ? (Number(raw.cornerstoneAmount) / (publicValue * 10)) * 100
      : null);
  if (effectiveCsPct != null && effectiveCsPct >= 3 && effectiveCsPct < 95) {
    const csPct = effectiveCsPct;
    const restPct = Math.max(0, 100 - csPct);
    const segs = [
      { label: "大机构锁仓(基石)", value: csPct, pctText: `${csPct.toFixed(1)}%`, color: "#133A63" },
      { label: "公开及配售流通", value: restPct, pctText: `${restPct.toFixed(1)}%`, color: "#E2DCD0" },
    ];
    hkStructureDonut = withChartMeta({
      kind: "donut",
      title: "全球发售锁仓结构",
      src: donutSvg(segs),
      centerMain: `${csPct.toFixed(0)}%`,
      centerSub: "机构锁仓",
      legend: segs,
    });
  }

  // 四标签下「申购」「卖出」「依据」各自拥有的图表，不再靠标题正则猜归属。
  base.subscribeCharts = (ended
    ? [hkStructureDonut, qualityRadar, capitalTiles, structureTiles, sponsorTrackTiles, offerBandVisual(raw, offerPrice)]
    : [hkStructureDonut, ruleSteps, qualityRadar, scheduleTiles, capitalTiles, sponsorTrackTiles, offerBandVisual(raw, offerPrice), structureTiles]
  ).filter(Boolean);
  // hkCohortVisual/cohortScatter 恒放最后一位兜底：即便还没配发结果，卖出
  // tab 也不能是空的。exitTierBars 放最前——它是「打中后观察分位」原本
  // 那批文字的直接替代，理应是非 ended 卖出 tab 第一眼看到的内容。
  base.sellCharts = (ended
    ? [performanceCurve, hkWinDonut, cohortScatter || hkCohortVisual(strategyEvidence)]
    : [hkWinDonut, exitTierBars, hkCohortVisual(strategyEvidence)]
  ).filter(Boolean);
  base.evidenceCharts = (ended
    ? [sponsorTrackTiles, capitalTiles, structureTiles, qualityTiles]
    : [scoreMeter(answer.score, "研究分", item.badge || answer.verdict), ruleSteps, qualityTiles]
  ).filter(Boolean);
  base.overviewCharts = (ended
    ? [performanceCurve, hkWinDonut]
    : [hkStructureDonut || hkWinDonut]
  ).filter(Boolean).slice(0, 1);

  base.facts = compactFacts([
    ["公司全称", item.name],
    ["股票代码", raw.code || item.code],
    ["所属行业", raw.industry],
    ["招股期", raw.offerStart && raw.offerDeadline ? `${raw.offerStart}至${raw.offerDeadline}` : null],
    ["上市日期", raw.listingDate],
    ["一手股数", lotSize ? `${lotSize}股` : null],
    ["一手入场", hasNumber(raw.entryFee) ? `${Number(raw.entryFee).toFixed(0)}港元` : null],
    ["招股价", offer != null ? `${offer.toFixed(2)}港元` : null],
    ["保荐人", sponsors || null],
    ["承销商", underwriters || null],
    ["护盘稳价机构", stabilizer || null],
    ["大机构锁仓方(基石)", cornerstones || null],
    ["大机构锁仓金额", hasNumber(raw.cornerstoneAmount) ? formatLarge(raw.cornerstoneAmount) : null],
    ["大机构锁仓占比", hasNumber(raw.cornerstonePercent) ? `${Number(raw.cornerstonePercent).toFixed(2)}%` : null],
    ["公开发售股数", publicShares != null ? formatLarge(publicShares) : null],
    ["公开发售额", publicValue != null ? `${formatLarge(publicValue)}港元` : null],
    ["公开认购", hasNumber(raw.publicOversubscription) ? `${Number(raw.publicOversubscription).toFixed(2)}倍` : null],
    ["一手中签率", hasNumber(raw.oneLotRate) ? `${Number(raw.oneLotRate).toFixed(2)}%` : null],
    ended && hasNumber(review.greyMarketChange) ? ["前夜暗盘表现", formatPercent(review.greyMarketChange)] : null,
    ended && hasNumber(review.firstDayChange) ? ["上市首日表现", formatPercent(review.firstDayChange)] : null,
    ended && hasNumber(review.fiveDayChange) ? ["首周5日收盘", formatPercent(review.fiveDayChange)] : null,
    ended && hasNumber(review.fiveDayHighChange) ? ["首周最高冲高", formatPercent(review.fiveDayHighChange)] : null,
    ["A+H", raw.isAH === true ? "是" : (raw.isAH === false ? "否" : null)],
    ["资料来源", sourceName(raw.source) || "港交所公开文件"],
  ]);

  const endedResultParts = [
    hasNumber(review.greyMarketChange) ? `暗盘 ${formatPercent(review.greyMarketChange)}` : null,
    hasNumber(review.firstDayChange) ? `首日 ${formatPercent(review.firstDayChange)}` : null,
    hasNumber(review.fiveDayChange) ? `五日 ${formatPercent(review.fiveDayChange)}` : null,
    hasNumber(review.fiveDayHighChange) ? `最高冲高 ${formatPercent(review.fiveDayHighChange)}` : null,
  ].filter(Boolean);
  // 招股价/上市日/一手中签率/公开认购已在上方 highlights 与 facts 表展示，此处不拼重复公开事实。
  base.analysis = ended
    ? (endedResultParts.length ? [{ title: "结果", body: endedResultParts.join(" · ") }] : [])
    : (deadlinePassed ? [] : [
        {
          title: "是否适合借钱打新",
          body: hkLeverageEligible(item) ? "可考虑适度融资，仍建议控制仓位" : "不建议借钱融资，用现金打1手更稳妥",
        },
      ]);
  base.actions = [];
  base.riskItems = ended
    ? [
        { title: "历史复盘边界", body: "历史表现仅作复盘，不代表未来走势。" },
      ]
    : [
        { title: "破发与中签风险", body: "新股存在破发与低中签率风险。" },
      ];
  base.risk = base.riskItems.map((entry) => `${entry.title}：${entry.body}`).join(" ");
  if (ended && item.rank) base.score = `首日涨幅第 ${item.rank} 名`;
  base.sourceNote = sourceName(raw.source) || "港交所公开文件与历史结果整理";
  // 供 buildOverview 拼「阶段与关键节点」卡片，避免重算一遍 ended/截止/上市日逻辑。
  base.stageInfo = {
    ended,
    deadlinePassed,
    listingProgressUnverified,
    daysToDeadline,
    daysToListing,
    listingDate: raw.listingDate || "",
    offerDeadline: raw.offerDeadline || raw.offerEnd || "",
    firstDayChange: review.firstDayChange,
  };
  base.hkIpoCalc = !ended && !isWithdrawn && hasNumber(raw.entryFee) && Number(raw.entryFee) > 0
    ? {
        entryFee: Number(raw.entryFee),
        lotSize: lotSize ? `${lotSize}股` : "1手",
      }
    : null;

  // 私行深海蓝港股打新 Hero 卡数据：3列大号关键指标 + 底部四节点进度条，零重复
  const cleanCodeHk = String(raw.code || item.code || item.id || "").replace(/\.HK$/i, "").trim();
  const displayCodeHk = cleanCodeHk ? `${cleanCodeHk}.HK` : "";
  const offerKpiVal = (hasNumber(raw.priceLow) && hasNumber(raw.priceHigh) && Number(raw.priceLow) !== Number(raw.priceHigh))
    ? `HK$${Number(raw.priceLow).toFixed(2)}–${Number(raw.priceHigh).toFixed(2)}`
    : (offer != null
      ? `HK$${offer.toFixed(2)}`
      : (raw.offerPrice ? `HK$${String(raw.offerPrice).replace(/港元|HK\$/gi, "").trim()}` : "待公布"));
  const lotNumMatch = String(lotSize || "").replace(/,/g, "").match(/\d+/);
  const lotNumText = lotNumMatch ? `${Number(lotNumMatch[0]).toLocaleString("en-US")}股` : "";
  const entryKpiVal = hasNumber(raw.entryFee)
    ? `HK$${Math.round(Number(raw.entryFee)).toLocaleString("en-US")}`
    : "待公布";
  const dlIso = String(raw.offerDeadline || raw.offerEnd || "").slice(0, 10);
  const ldIso = String(raw.listingDate || "").slice(0, 10);
  let timingKpiLabel = "截止/上市";
  let timingKpiVal = "日期待核";
  let timingKpiSub = "";
  if (ended) {
    timingKpiLabel = "上市状态";
    timingKpiVal = "已上市";
    timingKpiSub = ldIso || "";
  } else if (isWithdrawn) {
    timingKpiLabel = "发行状态";
    timingKpiVal = "已取消";
    timingKpiSub = "";
  } else if (deadlinePassed) {
    timingKpiLabel = "截止/上市";
    timingKpiVal = "已截止";
    timingKpiSub = ldIso ? `${ldIso.slice(5)} 上市` : "等配发结果";
  } else if (dlIso) {
    timingKpiLabel = "截止/上市";
    timingKpiVal = daysToDeadline === 0 ? "今日截止" : `${dlIso.slice(5)} 截止`;
    timingKpiSub = ldIso ? `${ldIso.slice(5)} 上市` : (daysToDeadline > 0 ? `剩 ${daysToDeadline} 天` : "");
  } else if (ldIso) {
    timingKpiLabel = "预计上市";
    timingKpiVal = `${ldIso.slice(5)} 上市`;
    timingKpiSub = "";
  }
  const hkStepIdx = ended ? 3 : (item.group === "settled" ? 2 : (deadlinePassed ? 1 : 0));
  const hkHeroStages = ["招股", "截止", "配发", "上市"].map((label, idx) => ({
    label,
    state: idx < hkStepIdx ? "done" : (idx === hkStepIdx ? "now" : "todo"),
  }));
  base.hkHero = {
    title: shortCompanyName(item.name || base.title, base.title, 10),
    code: displayCodeHk,
    verdictText: unifiedVerdict,
    verdictTone: unifiedTone,
    ended,
    withdrawn: isWithdrawn,
    kpis: [
      {
        key: "offer",
        label: ended ? "发行价" : "招股价",
        value: offerKpiVal,
        sub: ended && hasNumber(raw.currentPrice) ? `现价 HK$${Number(raw.currentPrice).toFixed(2)}` : "",
      },
      {
        key: "entry",
        label: "一手入场费",
        value: entryKpiVal,
        sub: lotNumText ? `${lotNumText}/手` : "",
      },
      {
        key: "timing",
        label: timingKpiLabel,
        value: timingKpiVal,
        sub: timingKpiSub,
      },
    ],
    stages: hkHeroStages,
    stagePct: Math.round((hkStepIdx / 3) * 100),
  };

  // 「怎么看」首屏三格可视化决策卡：彻底替代原本拥挤的 5 行堆叠文本墙
  if (!ended && !isWithdrawn) {
    if (!hkFresh) {
      base.hkDecisionStrip = {
        stale: true,
        title: "打新决策速览",
        verdictText: "数据待更新",
        verdictTone: "settled",
        subtitle: "招股数据待更新，请核港交所公告",
        tiles: [],
      };
    } else if (base.hkDecision) {
      const dec = base.hkDecision;
      let applyMain = "现金1手";
      let applySub = "不上杠杆 · 0息";
      if (dec.applyTone === "avoid") {
        applyMain = "建议放弃";
        applySub = "严禁杠杆防破发";
      } else if (/10倍融资冲刺/.test(dec.leverageShort || "")) {
        applyMain = "可10倍融资";
        applySub = "配多户现金1手";
      } else if (/超500倍/.test(dec.leverageShort || "")) {
        applyMain = "多户现金1手";
        applySub = "超500倍可融资";
      }
      const allotMain = String(dec.allotmentShort || "待披露")
        .replace(/^预计1手\s*/, "")
        .replace(/^1手\s*/, "")
        .trim() || "待披露";
      const allotSub = dec.publicLots
        ? `公开 ${dec.publicLots.toLocaleString("en-US")} 手`
        : "多户现金1手提签";
      const pxMatch = String(dec.exitPriceShort || "").match(/HK\$[\d,.]+/);
      const exitMain = dec.applyTone === "avoid"
        ? (pxMatch ? `保本 ${pxMatch[0]}` : "及早落袋")
        : (pxMatch ? `${pxMatch[0]}起` : "待定价映射");
      const exitSub = dec.applyTone === "avoid" ? "暗盘破发不死扛" : "暗盘冲高卖半";
      const winSubtitle = dec.cohortWinPct != null
        ? `同特征 ${dec.cohortCount} 只历史首日胜率 ${dec.cohortWinPct}%`
        : (dec.winRateText || "同特征历史样本对照");
      base.hkDecisionStrip = {
        stale: false,
        title: "打新决策速览",
        verdictText: unifiedVerdict,
        verdictTone: unifiedTone,
        subtitle: winSubtitle,
        tiles: [
          { key: "apply", label: "申购建议", value: applyMain, sub: applySub, tone: dec.leverageTone || unifiedTone },
          { key: "allot", label: "预计中签", value: allotMain, sub: allotSub, tone: "plain" },
          { key: "exit", label: "参考卖点", value: exitMain, sub: exitSub, tone: dec.applyTone === "avoid" ? "avoid" : "brand" },
        ],
      };
    }
  }

  // 紧凑「发行要素卡」：仅保留 Hero 中未出现过的非重复核心事实（绝不重复招股价或一手本金）
  const sponsorVal = buildSponsorSummaryShort(raw, snapshot);
  const industryVal = raw.industry
    ? `${raw.industry}${raw.isAH === true ? " · A+H" : (raw.isAH === false ? " · 非A+H" : "")}`
    : (raw.isAH === true ? "A+H两地上市" : "独立新股");
  if (ended) {
    base.hkFactCard = {
      title: "首日与中签复盘",
      rows: [
        hasNumber(review.greyMarketChange) ? { key: "grey", label: "暗盘涨跌", value: formatPercent(review.greyMarketChange), tone: Number(review.greyMarketChange) >= 0 ? "up" : "down" } : null,
        hasNumber(review.firstDayChange) ? { key: "first", label: "首日涨跌", value: formatPercent(review.firstDayChange), tone: Number(review.firstDayChange) >= 0 ? "up" : "down" } : null,
        hasNumber(raw.publicOversubscription) ? { key: "over", label: "公开超购", value: `${Math.round(Number(raw.publicOversubscription)).toLocaleString("en-US")}倍` } : null,
        hasNumber(raw.oneLotRate) ? { key: "lot", label: "一手中签率", value: `${Number(raw.oneLotRate).toFixed(1)}%` } : null,
        sponsorVal ? { key: "sponsor", label: "主保荐人", value: sponsorVal } : null,
        hasNumber(raw.cornerstonePercent) ? { key: "cs", label: "大机构锁仓", value: `${Number(raw.cornerstonePercent).toFixed(1)}%` } : null,
      ].filter(Boolean).slice(0, 6),
    };
  } else {
    const pubLotsNum = (hasNumber(raw.publicOfferLots) && Number(raw.publicOfferLots) > 0)
      ? Math.round(Number(raw.publicOfferLots))
      : (publicShares != null && hasNumber(raw.boardLotShares) && Number(raw.boardLotShares) > 0
        ? Math.round(publicShares / Number(raw.boardLotShares))
        : null);
    const pubPart = hasNumber(raw.publicOversubscription)
      ? `超购 ${Math.round(Number(raw.publicOversubscription)).toLocaleString("en-US")}倍`
      : (pubLotsNum ? `公开 ${pubLotsNum.toLocaleString("en-US")}手` : (publicShares != null ? `公开 ${formatLarge(publicShares)}股` : ""));
    const csPart = hasNumber(raw.cornerstonePercent)
      ? `基石 ${Number(raw.cornerstonePercent).toFixed(1)}%`
      : (cleanCsList.length ? `基石 ${cleanCsList.length}家` : "无基石披露");
    const supplyVal = [pubPart, csPart].filter(Boolean).join(" · ");
    const greyIso = raw.greyMarketDate
      ? String(raw.greyMarketDate).slice(0, 10)
      : (ldIso ? prevTradingDateStr(ldIso, "hk") : "");
    const scheduleVal = (greyIso && ldIso)
      ? `${greyIso.slice(5)} 暗盘 · ${ldIso.slice(5)} 上市`
      : (ldIso ? `${ldIso.slice(5)} 上市` : "待港交所公告");
    base.hkFactCard = {
      title: "发行要素",
      rows: [
        { key: "sponsor", label: "主保荐人", value: sponsorVal || "待披露" },
        { key: "industry", label: "行业赛道", value: industryVal },
        { key: "supply", label: "公开发售 / 基石", value: supplyVal || "待披露" },
        { key: "dates", label: "暗盘 / 上市日", value: scheduleVal },
      ],
    };
  }
}

function buildUSEtfView(base, item, snapshot) {
  const raw = item.raw || {};
  const meta = raw.etfMeta || {};
  const isIndex = Boolean(raw.isIndex);
  const symUpper = String(raw.symbol || item.code || item.id || "").toUpperCase();
  const history = (Array.isArray(raw.history) ? raw.history : [])
    .map((v) => (v && typeof v === "object" ? Number(v.close) : Number(v)))
    .filter((v) => Number.isFinite(v) && v > 0);
  const range = historyStats(history);
  const quote = hasNumber(raw.price) && Number(raw.price) > 0 ? Number(raw.price) : null;
  const quoteDate = fmtMarketDate(raw.asOf, "us");
  const hi52 = hasNumber(raw.high52w) ? Number(raw.high52w) : (range ? range.high : null);
  const lo52 = hasNumber(raw.low52w) ? Number(raw.low52w) : (range ? range.low : null);
  const pos52 = (quote != null && hi52 != null && lo52 != null && hi52 > lo52)
    ? Math.max(0, Math.min(100, Math.round(((quote - lo52) / (hi52 - lo52)) * 100)))
    : null;
  const fmtVal = (v) => {
    if (!hasNumber(v)) return "暂缺";
    return isIndex
      ? Number(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      : money(v);
  };
  const fmtValShort = (v) => {
    if (!hasNumber(v)) return "—";
    return isIndex ? Math.round(Number(v)).toLocaleString("en-US") : money(v);
  };
  const erText = hasNumber(raw.expenseRatio) ? `${Number(raw.expenseRatio).toFixed(2)}%` : "以招募书为准";
  const dyText = hasNumber(raw.dividendYield) && Number(raw.dividendYield) > 0 ? `${Number(raw.dividendYield).toFixed(2)}%` : "随成分派发";
  const ret1yText = hasNumber(raw.return1y) ? formatPercent(raw.return1y) : (range ? formatPercent(((history[history.length - 1] - history[0]) / history[0]) * 100) : "暂缺");

  base.isUsEtf = true;
  base.isUsIndex = isIndex;
  base.title = raw.shortName || meta.shortName || item.name || symUpper;
  base.code = symUpper;
  base.badge = meta.shortTag || (isIndex ? "美股核心指数" : "美股ETF");
  base.score = "";
  base.answer = meta.note || "一篮子美股分散配置工具。";

  base.metrics = isIndex
    ? compactFacts([
        ["最新点位", fmtVal(quote)],
        ["报价日涨跌", formatPercent(raw.changePercent)],
        ["近1年涨跌", ret1yText],
        ["对应宽基ETF", meta.etfTicker || "VOO / QQQ"],
        ["52周最低", lo52 != null ? fmtVal(lo52) : null],
        ["52周最高", hi52 != null ? fmtVal(hi52) : null],
        ["距52周高点", hasNumber(raw.drawdown52w) ? `${Number(raw.drawdown52w).toFixed(1)}%` : null],
      ], 12)
    : compactFacts([
        ["历史报价", money(quote)],
        ["报价日涨跌", formatPercent(raw.changePercent)],
        ["年管理费", erText],
        ["年股息率", dyText],
        ["近1年涨跌", ret1yText],
        ["派息节奏", meta.freq || "按季派息"],
        ["52周最低", lo52 != null ? money(lo52) : null],
        ["52周最高", hi52 != null ? money(hi52) : null],
      ], 12);

  base.highlights = isIndex
    ? [
        { label: "性质", value: meta.shortTag || "核心指数" },
        { label: "对应ETF", value: meta.etfTicker || "宽基ETF" },
        { label: "近1年", value: ret1yText },
        { label: "52周分位", value: pos52 != null ? `${pos52}%` : "—" },
      ].filter((c) => c.value && c.value !== "暂缺")
    : [
        { label: "年管理费", value: erText },
        { label: "年化股息", value: dyText },
        { label: "近1年", value: ret1yText },
        { label: "派息节奏", value: meta.freq || "按季派息" },
      ].filter((c) => c.value && c.value !== "暂缺");

  const chart = range ? priceVisual(history, `近 ${range.count} 个交易日收盘走势`, fmtVal, "", "区间涨跌") : null;
  const posGauge = (pos52 != null && lo52 != null && hi52 != null)
    ? withChartMeta({
        kind: "gauge",
        title: "近1年高低位置表盘",
        src: gaugeSvg(pos52, { mode: "price" }),
        badgeMain: `${pos52}% 分位`,
        lowLabel: `低 ${fmtValShort(lo52)}`,
        midLabel: range ? `中位 ${fmtValShort(range.median)}` : "",
        highLabel: `高 ${fmtValShort(hi52)}`,
      })
    : null;
  const etfInfoTiles = metricTilesVisual(
    isIndex
      ? [
          ["指数定位", meta.shortTag || "美股基准"],
          ["对应ETF", meta.etfTicker || "VOO / QQQ"],
          ["近1年涨跌", ret1yText],
          ["52周分位", pos52 != null ? `${pos52}%` : null],
        ].filter((r) => r[1] && r[1] !== "暂缺")
      : [
          ["年管理费", erText],
          ["股息率", dyText],
          ["近1年涨跌", ret1yText],
          ["派息频率", meta.freq || "按季派息"],
        ],
    isIndex ? "核心基准要素" : "核心配置要素",
  );

  const bUsSnap = getBundled();
  const rawSleeves = Array.isArray(snapshot?.us?.sleeveQuotes) && snapshot.us.sleeveQuotes.length
    ? snapshot.us.sleeveQuotes
    : (Array.isArray(bUsSnap?.us?.sleeveQuotes) ? bUsSnap.us.sleeveQuotes : []);
  const vooObj = rawSleeves.find((s) => String(s?.symbol || "").toUpperCase() === "VOO");
  const vooCloses = Array.isArray(vooObj?.history) ? vooObj.history.map((h) => Number(h?.close ?? h)).filter((v) => v > 0) : [];
  const vsVooVisual = symUpper !== "VOO" && symUpper !== "SPX" && history.length >= 20 && vooCloses.length >= 20
    ? buildDualLineCompareVisual(history, vooCloses, {
        title: `近${Math.min(history.length, vooCloses.length)}日走势对比标普500`,
        selfName: symUpper,
        benchName: "标普500(VOO)",
      })
    : null;

  setCharts(base, chart, posGauge, etfInfoTiles, vsVooVisual);
  base.overviewCharts = [vsVooVisual || posGauge].filter(Boolean).slice(0, 1);
  base.trendCharts = [vsVooVisual, chart, posGauge].filter(Boolean);
  base.dynamicsCharts = [];
  base.evidenceCharts = [etfInfoTiles, posGauge].filter(Boolean);

  base.facts = compactFacts([
    ["代码", symUpper],
    ["中文简称", meta.zhName || item.name],
    ["覆盖标的", meta.tracking || raw.name],
    ["编制/管理机构", meta.issuer || "公开市场机构"],
    !isIndex ? ["年管理费率", erText] : ["对应宽基ETF", meta.etfTicker || null],
    !isIndex ? ["近1年股息率", dyText] : null,
    !isIndex ? ["派息频率", meta.freq || "按季派息"] : null,
    ["52周区间", (lo52 != null && hi52 != null) ? `${fmtVal(lo52)} – ${fmtVal(hi52)}` : null],
    ["距52周高点", hasNumber(raw.drawdown52w) ? `${Number(raw.drawdown52w).toFixed(1)}%` : null],
    ["近1年回报", ret1yText],
    ["收录样本日", history.length ? `${history.length}个交易日` : null],
    ["行情截至", quoteDate],
  ]);
  base.holdings = isIndex ? [] : investorHoldings(snapshot, symUpper);
  base.dynamics = null;
  base.analysis = isIndex
    ? [
        { title: "指数定位", body: trimTakeaway(meta.note, 28, "反映美股大盘走势，不可直接交易") },
        { title: "配置方式", body: `可借低费率ETF（${meta.etfTicker || "VOO / QQQ"}）定投` },
      ]
    : [
        { title: "核心定位", body: trimTakeaway(meta.note, 28, "一篮子分散持仓，降低单股波动") },
        { title: "定投与税务", body: "宜分批定投；非美分红预扣10%税" },
      ];
  base.actions = [];
  base.riskItems = [
    { title: "波动与汇率", body: "随美股大盘波动，换汇受汇率影响。" },
  ];
  base.risk = base.riskItems.map((entry) => `${entry.title}：${entry.body}`).join(" ");
  base.sourceNote = quoteDate ? `公开美股行情 · 截至 ${quoteDate}` : "公开美股行情";
}

function clampSnowScore(val, fallback = 50) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(15, Math.min(96, Math.round(n)));
}

function blendSnowScores(parts, fallback = 50) {
  let sumW = 0;
  let sumV = 0;
  for (const [val, w] of parts) {
    if (val != null && Number.isFinite(Number(val)) && w > 0) {
      sumV += Math.max(12, Math.min(98, Number(val))) * w;
      sumW += w;
    }
  }
  return sumW > 0 ? clampSnowScore(sumV / sumW, fallback) : fallback;
}

function snowToneFor(score) {
  if (score >= 70) return "emerald";
  if (score >= 50) return "gold";
  return "crimson";
}

function buildSnowflakeVisual(rawAxes, title = "五维体检雪花图", options = {}) {
  const dims = (Array.isArray(rawAxes) ? rawAxes : []).slice(0, 5).map((d) => {
    const score = clampSnowScore(d && d.score, 50);
    return {
      label: String((d && d.label) || ""),
      score,
      tone: snowToneFor(score),
    };
  });
  if (dims.length < 5) return null;
  const avgScore = Math.round(dims.reduce((s, d) => s + d.score, 0) / 5);
  const tone = snowToneFor(avgScore);
  const isMarketMode = options && options.mode === "market";
  const gradeLabel = isMarketMode
    ? (avgScore >= 70 ? "走势占优" : (avgScore >= 50 ? "均衡观察" : "偏弱留意"))
    : (avgScore >= 70 ? "体检良好" : (avgScore >= 50 ? "均衡观察" : "重点留意"));
  const ranked = [...dims].sort((a, b) => b.score - a.score);
  const best = ranked[0];
  const second = ranked[1];
  const worst = ranked[ranked.length - 1];
  let takeaway = "";
  if (isMarketMode) {
    if (avgScore >= 75 && worst.score >= 60) {
      takeaway = `五维行情共识均衡，${best.label}项最突出`;
    } else if (avgScore >= 70) {
      takeaway = `${best.label}与${second.label}占优，留意${worst.label}偏弱`;
    } else if (avgScore >= 50) {
      takeaway = `${best.label}具支撑，${worst.label}相对偏弱`;
    } else {
      takeaway = `${worst.label}偏弱，仅反映量价与机构共识`;
    }
  } else if (avgScore >= 75 && worst.score >= 60) {
    takeaway = `五维均衡扎实，${best.label}项最亮眼`;
  } else if (avgScore >= 70) {
    takeaway = `${best.label}${second.label}突出，留意${worst.label}偏弱`;
  } else if (avgScore >= 50) {
    takeaway = `${best.label}具支撑，${worst.label}有待改善`;
  } else {
    takeaway = `${worst.label}承压明显，宜多看财务依据`;
  }
  return withChartMeta({
    kind: "snowflake",
    title,
    src: snowflakeSvg(dims, { width: 210, height: 210 }),
    avgScore,
    avgScoreText: `${avgScore}分`,
    tone,
    gradeLabel,
    takeaway,
    dims,
  });
}

function buildGuruQuoteSnowflake({ raw, investors }) {
  const quote = raw || {};
  const klines = Array.isArray(quote.klines) ? quote.klines : [];
  const rawCloses = klines.length
    ? klines.map((bar) => (Array.isArray(bar) ? Number(bar[3]) : Number(bar && bar.close)))
    : (Array.isArray(quote.history) ? quote.history.map((v) => Number(v && typeof v === "object" ? v.close : v)) : []);
  const closes = rawCloses.filter((v) => Number.isFinite(v) && v > 0);
  const price = hasNumber(quote.price) && Number(quote.price) > 0
    ? Number(quote.price)
    : (closes.length ? closes[closes.length - 1] : null);

  // 1) 位置：当前价在真实 52 周高低区间中的便宜度
  const hi52 = hasNumber(quote.high52w) && Number(quote.high52w) > 0
    ? Number(quote.high52w)
    : (closes.length ? Math.max(...closes) : null);
  const lo52 = hasNumber(quote.low52w) && Number(quote.low52w) > 0
    ? Number(quote.low52w)
    : (closes.length ? Math.min(...closes) : null);
  const pos52 = (price != null && hi52 != null && lo52 != null && hi52 > lo52)
    ? Math.max(0, Math.min(1, (price - lo52) / (hi52 - lo52)))
    : 0.5;
  const posScore = clampSnowScore(20 + (1 - pos52) * 72, 50);

  // 2) 动能：45 日真实 K 线收价趋势与 MA20 相对位置
  let ma20Sub = null;
  let trend45Sub = null;
  if (closes.length >= 5 && price != null) {
    const maSlice = closes.slice(-Math.min(20, closes.length));
    const ma20 = maSlice.reduce((s, v) => s + v, 0) / maSlice.length;
    if (ma20 > 0) {
      const ma20GapPct = ((price - ma20) / ma20) * 100;
      ma20Sub = 54 + Math.max(-22, Math.min(22, ma20GapPct)) * 1.9;
    }
    const firstClose = closes[0];
    if (firstClose > 0) {
      const ret45Pct = ((price - firstClose) / firstClose) * 100;
      trend45Sub = 54 + Math.max(-35, Math.min(35, ret45Pct)) * 1.1;
    }
  }
  const momentumScore = blendSnowScores([[ma20Sub, 0.58], [trend45Sub, 0.42]], 50);

  // 3) 稳健：45 日真实日振幅 / 波动率低波得分
  const amps = klines
    .map((bar) => {
      const hi = Array.isArray(bar) ? Number(bar[1]) : Number(bar && bar.high);
      const lo = Array.isArray(bar) ? Number(bar[2]) : Number(bar && bar.low);
      return (Number.isFinite(hi) && Number.isFinite(lo) && lo > 0 && hi >= lo) ? ((hi - lo) / lo) * 100 : null;
    })
    .filter((v) => v != null && Number.isFinite(v));
  const avgAmp = amps.length ? (amps.reduce((s, v) => s + v, 0) / amps.length) : null;
  let dailyVol = null;
  if (closes.length >= 5) {
    const rets = [];
    for (let i = 1; i < closes.length; i += 1) {
      if (closes[i - 1] > 0) rets.push(((closes[i] - closes[i - 1]) / closes[i - 1]) * 100);
    }
    if (rets.length >= 3) {
      const meanR = rets.reduce((s, v) => s + v, 0) / rets.length;
      const variance = rets.reduce((s, v) => s + ((v - meanR) ** 2), 0) / rets.length;
      dailyVol = Math.sqrt(Math.max(0, variance));
    }
  }
  const ampSub = avgAmp != null ? (96 - Math.max(0, avgAmp - 0.8) * 15) : null;
  const volSub = dailyVol != null ? (95 - Math.max(0, dailyVol - 0.5) * 19) : null;
  const steadyScore = blendSnowScores([[ampSub, 0.55], [volSub, 0.45]], 52);

  // 4) 共识：真实统计 15 家 investors 中持有 / 加仓家数及合计权重
  const sym = String(quote.symbol || quote.code || "").trim().toUpperCase();
  const stockName = String(quote.name || "").trim();
  const invList = Array.isArray(investors) ? investors : [];
  let holderCount = 0;
  let addCount = 0;
  let cutCount = 0;
  let totalWeight = 0;
  for (const inv of invList) {
    const holds = Array.isArray(inv && inv.holdings) ? inv.holdings : [];
    let matchedHolding = null;
    for (const h of holds) {
      if (!h || h.putCall) continue;
      if (matchGuruHoldingToTarget(h, sym, stockName)) {
        matchedHolding = h;
        break;
      }
    }
    if (matchedHolding) {
      holderCount += 1;
      if (hasNumber(matchedHolding.weight) && Number(matchedHolding.weight) > 0) {
        totalWeight += Number(matchedHolding.weight);
      }
      const chgProbe = `${matchedHolding.changeType || ""} ${matchedHolding.changeLabel || ""}`;
      if (/\b(up|new)\b|新进|新建|增持|加仓/i.test(chgProbe)) addCount += 1;
      else if (/\bdown\b|减持|减仓/i.test(chgProbe)) cutCount += 1;
    }
  }
  let consensusScore;
  if (holderCount <= 0) {
    consensusScore = 28;
  } else {
    const cntSub = 36 + Math.min(4, holderCount) * 13;
    const wtSub = 34 + Math.min(58, totalWeight * 1.4);
    const actAdj = addCount * 7 - cutCount * 4;
    consensusScore = clampSnowScore(blendSnowScores([[cntSub, 0.55], [wtSub, 0.45]], 50) + actAdj, 50);
  }

  // 5) 强弱：近 20 日涨跌幅与近 20 日区间相对强弱
  let ret20Sub = null;
  let pos20Sub = null;
  if (closes.length >= 5 && price != null) {
    const baseIdx = Math.max(0, closes.length - 21);
    const base20 = closes[baseIdx];
    if (base20 > 0) {
      const ret20Pct = ((price - base20) / base20) * 100;
      ret20Sub = 54 + Math.max(-25, Math.min(25, ret20Pct)) * 1.65;
    }
    const recent20 = closes.slice(-Math.min(20, closes.length));
    const lo20 = Math.min(...recent20);
    const hi20 = Math.max(...recent20);
    if (hi20 > lo20) {
      const pos20 = Math.max(0, Math.min(1, (price - lo20) / (hi20 - lo20)));
      pos20Sub = 24 + pos20 * 66;
    }
  }
  const strengthScore = blendSnowScores([[ret20Sub, 0.72], [pos20Sub, 0.28]], 50);

  return buildSnowflakeVisual([
    { label: "位置", score: posScore },
    { label: "动能", score: momentumScore },
    { label: "稳健", score: steadyScore },
    { label: "共识", score: consensusScore },
    { label: "强弱", score: strengthScore },
  ], "五维行情与共识雪花图", { mode: "market" });
}

function buildUsSnowflake({ raw, fund, isUsBank, cleanGm, fcfValue, cashValue, pricePosition }) {
  const pe = hasNumber(fund.pe) && Number(fund.pe) > 0 ? Number(fund.pe) : null;
  const peSub = pe != null
    ? (pe <= 15 ? 92 - (pe - 8) * 0.6 : (pe <= 35 ? 88 - (pe - 15) * 1.6 : 56 - (pe - 35) * 0.8))
    : null;
  const hi52 = hasNumber(raw.high52w) ? Number(raw.high52w) : null;
  const lo52 = hasNumber(raw.low52w) ? Number(raw.low52w) : null;
  const px = hasNumber(raw.price) ? Number(raw.price) : (hasNumber(raw.currentPrice) ? Number(raw.currentPrice) : null);
  const pos52 = (px != null && hi52 != null && lo52 != null && hi52 > lo52)
    ? Math.max(0, Math.min(1, (px - lo52) / (hi52 - lo52)))
    : pricePosition;
  const posSub = pos52 != null ? 20 + (1 - pos52) * 70 : null;
  const valueScore = peSub != null
    ? blendSnowScores([[peSub, 0.68], [posSub, 0.32]], 52)
    : blendSnowScores([[32, 0.42], [posSub, 0.58]], 42);

  const revG = hasNumber(fund.revenueGrowth) ? Number(fund.revenueGrowth) : null;
  const revSub = revG != null ? 46 + Math.max(-35, Math.min(55, revG)) * 1.05 : null;
  const revHist = Array.isArray(fund.revenueHistory) ? fund.revenueHistory.filter(hasNumber).map(Number) : [];
  let revTrendSub = null;
  if (revHist.length >= 2 && revHist[revHist.length - 1] > 0 && revHist[0] > 0) {
    const yrs = revHist.length - 1;
    const cagr = (((revHist[0] / revHist[revHist.length - 1]) ** (1 / yrs)) - 1) * 100;
    if (Number.isFinite(cagr)) revTrendSub = 48 + Math.max(-25, Math.min(45, cagr)) * 1.05;
  }
  const growthScore = blendSnowScores([[revSub, 0.68], [revTrendSub, 0.32]], 50);

  const roeSub = hasNumber(fund.roe) ? 34 + Math.max(-20, Math.min(60, Number(fund.roe))) * 1.15 : null;
  const pmSub = hasNumber(fund.profitMargin) ? 36 + Math.max(-30, Math.min(50, Number(fund.profitMargin))) * 1.25 : null;
  const gmSub = cleanGm != null ? 24 + Math.max(0, Math.min(85, Number(cleanGm))) * 0.86 : null;
  const profitScore = blendSnowScores([[roeSub, 0.4], [pmSub, 0.38], [gmSub, 0.22]], 52);

  const mcap = hasNumber(fund.marketCap) && Number(fund.marketCap) > 0 ? Number(fund.marketCap) : null;
  const niPos = hasNumber(fund.netIncome) ? (Number(fund.netIncome) > 0 ? 78 : 30) : null;
  let healthScore;
  if (isUsBank) {
    const bankRoe = hasNumber(fund.roe) ? 46 + Math.max(0, Number(fund.roe)) * 2.2 : null;
    const bankLiq = hasNumber(fund.liquidAssets) && Number(fund.liquidAssets) > 0 ? 78 : 60;
    healthScore = blendSnowScores([[bankRoe, 0.45], [niPos, 0.35], [bankLiq, 0.2]], 68);
  } else {
    let fcfSub = null;
    if (fcfValue != null) {
      if (fcfValue > 0 && mcap) {
        const fcfYield = (fcfValue / mcap) * 100;
        fcfSub = 54 + Math.min(40, fcfYield * 8.5);
      } else if (fcfValue > 0) {
        fcfSub = 52 + Math.log10(Math.max(1, fcfValue / 1e8)) * 12;
      } else {
        fcfSub = 26;
      }
    }
    const cashSub = cashValue != null && cashValue > 0
      ? 50 + Math.log10(Math.max(1, cashValue / 1e8)) * 12
      : (hasNumber(fund.liquidAssets) && Number(fund.liquidAssets) > 0 ? 64 : null);
    healthScore = blendSnowScores([[fcfSub, 0.5], [cashSub, 0.3], [niPos, 0.2]], 56);
  }

  const dy = hasNumber(raw.dividendYield) && Number(raw.dividendYield) >= 0 ? Number(raw.dividendYield) : 0;
  const ret1y = hasNumber(raw.return1y) ? Number(raw.return1y) : null;
  const ma200Gap = hasNumber(raw.ma200GapPct) ? Number(raw.ma200GapPct) : null;
  const retSub = ret1y != null ? 52 + Math.max(-55, Math.min(80, ret1y)) * 0.55 : null;
  const maSub = ma200Gap != null ? 54 + Math.max(-35, Math.min(35, ma200Gap)) * 0.65 : null;
  const dySub = dy >= 0.4 ? Math.min(92, 46 + dy * 14) : null;
  const returnScore = dy >= 1.5
    ? blendSnowScores([[dySub, 0.48], [retSub, 0.34], [maSub, 0.18]], 54)
    : blendSnowScores([[retSub, 0.62], [maSub, 0.28], [dySub, 0.1]], 52);

  return buildSnowflakeVisual([
    { label: "估值", score: valueScore },
    { label: "成长", score: growthScore },
    { label: "赚钱", score: profitScore },
    { label: "健康", score: healthScore },
    { label: "回报", score: returnScore },
  ], "五维体检雪花图");
}

function buildAShareSnowflake({ raw, financials, historical, isBank, cleanCc, cleanFcf, cleanFcfMargin, stabilityInfo, aYieldRankPct, cnBond10y }) {
  const pe = hasNumber(raw.pe) && Number(raw.pe) > 0 ? Number(raw.pe) : null;
  const pb = hasNumber(raw.pb) && Number(raw.pb) > 0 ? Number(raw.pb) : null;
  const peSub = pe != null
    ? (pe <= 8 ? 90 : (pe <= 15 ? 90 - (pe - 8) * 2.2 : (pe <= 25 ? 74 - (pe - 15) * 2.4 : 50 - (pe - 25) * 1.2)))
    : null;
  const pbSub = pb != null
    ? (pb <= 0.7 ? 92 : (pb <= 1.5 ? 92 - (pb - 0.7) * 22 : (pb <= 3.0 ? 74 - (pb - 1.5) * 16 : 50 - (pb - 3.0) * 8)))
    : null;
  const hi52 = hasNumber(raw.high52w) ? Number(raw.high52w) : null;
  const lo52 = hasNumber(raw.low52w) ? Number(raw.low52w) : null;
  const px = hasNumber(raw.currentPrice) ? Number(raw.currentPrice) : null;
  const posSub = (px != null && hi52 != null && lo52 != null && hi52 > lo52)
    ? 22 + (1 - Math.max(0, Math.min(1, (px - lo52) / (hi52 - lo52)))) * 66
    : null;
  const spreadSub = (historical && hasNumber(historical.yieldPercent) && cnBond10y != null)
    ? 44 + (Number(historical.yieldPercent) - cnBond10y) * 15
    : null;
  const valueScore = blendSnowScores([[peSub, 0.38], [pbSub, 0.3], [spreadSub ?? posSub, 0.32]], 56);

  const revG = hasNumber(financials.revenueGrowth) ? Number(financials.revenueGrowth) : null;
  const npG = hasNumber(financials.netProfitGrowth) ? Number(financials.netProfitGrowth) : null;
  const revSub = revG != null ? 52 + Math.max(-25, Math.min(25, revG)) * 1.6 : null;
  const npSub = npG != null ? 52 + Math.max(-30, Math.min(30, npG)) * 1.25 : null;
  const stabBase = stabilityInfo && stabilityInfo.score != null ? Number(stabilityInfo.score) : null;
  const growthScore = blendSnowScores([[revSub, 0.45], [npSub, 0.4], [stabBase, 0.15]], 50);

  const roe = hasNumber(financials.roe) ? Number(financials.roe) : null;
  const roeSub = roe != null ? 24 + Math.max(0, Math.min(22, roe)) * 3.5 : null;
  let nmSub = null;
  if (hasNumber(financials.netProfit) && hasNumber(financials.revenue) && Number(financials.revenue) > 0) {
    const nm = (Number(financials.netProfit) / Number(financials.revenue)) * 100;
    if (Number.isFinite(nm)) nmSub = 28 + Math.max(-10, Math.min(45, nm)) * 1.45;
  }
  const profitScore = blendSnowScores([[roeSub, 0.65], [nmSub, 0.35]], 52);

  const payout = hasNumber(financials.payoutRatio) && Number(financials.payoutRatio) > 0 ? Number(financials.payoutRatio) : null;
  const payoutSafe = payout != null
    ? (payout >= 25 && payout <= 78 ? 84 : (payout > 78 && payout <= 95 ? 64 : (payout > 95 ? 42 : 66)))
    : null;
  let healthScore;
  if (isBank) {
    const bankRoe = roe != null ? 44 + Math.max(0, Math.min(18, roe)) * 2.8 : null;
    healthScore = blendSnowScores([[payoutSafe, 0.4], [bankRoe, 0.35], [stabBase, 0.25]], 72);
  } else {
    const ccSub = hasNumber(cleanCc) ? 30 + Math.max(0, Math.min(2.2, Number(cleanCc))) * 30 : null;
    const fcfMSub = hasNumber(cleanFcfMargin)
      ? (Number(cleanFcfMargin) >= 0 ? 52 + Math.min(42, Number(cleanFcfMargin) * 1.15) : 46 + Math.max(-30, Number(cleanFcfMargin)) * 1.0)
      : (hasNumber(cleanFcf) ? (Number(cleanFcf) > 0 ? 74 : 36) : null);
    healthScore = blendSnowScores([[ccSub, 0.4], [fcfMSub, 0.35], [payoutSafe, 0.25]], 58);
  }

  let dividendScore;
  if (historical && hasNumber(historical.yieldPercent)) {
    const ySub = 24 + Math.max(0, Math.min(6.5, Number(historical.yieldPercent))) * 11.5;
    const rSub = aYieldRankPct != null ? 28 + Math.max(0, Math.min(100, aYieldRankPct)) * 0.68 : null;
    dividendScore = blendSnowScores([[ySub, 0.45], [stabBase, 0.35], [rSub ?? ySub, 0.2]], 60);
  } else {
    dividendScore = stabBase != null ? clampSnowScore(stabBase, 45) : 45;
  }

  return buildSnowflakeVisual([
    { label: "估值", score: valueScore },
    { label: "成长", score: growthScore },
    { label: "赚钱", score: profitScore },
    { label: "健康", score: healthScore },
    { label: "分红", score: dividendScore },
  ], "五维体检雪花图");
}

function buildUSView(base, item, snapshot) {
  const raw = item.raw || {};
  if (raw.assetType === "etf") {
    buildUSEtfView(base, item, snapshot);
    return;
  }
  const fund = raw.fund || {};
  const history = (Array.isArray(raw.history) ? raw.history : []).filter((value) => hasNumber(value) && Number(value) > 0);
  const range = historyStats(history);
  const symbol = raw.symbol || item.code;
  const eventFact = eventFactFor(snapshot, symbol);
  const eventVerified = eventFact.state === "verified";
  const event = eventSummary(snapshot, symbol);
  const quote = hasNumber(raw.price) && Number(raw.price) > 0 ? Number(raw.price) : null;
  const quoteDate = fmtMarketDate(raw.asOf, "us");
  const chart = range && priceVisual(history, `${range.count} 个交易日价格`, money, "", "区间涨跌");
  const pricePosition = range && quote != null && quoteDate && range.high > range.low
    ? (quote - range.low) / (range.high - range.low)
    : null;
  let priceSummary = "价格区间资料不足。";
  if (pricePosition != null) {
    const position = pricePosition >= 0.75 ? "靠近样本高点" : pricePosition <= 0.25 ? "靠近样本低点" : "在样本区间中部";
    priceSummary = `在 ${range.count} 个交易日样本中，这次报价${position}。`;
  } else if (quote != null && quoteDate) {
    priceSummary = `${quoteDate} 的历史报价为 ${money(quote)}。`;
  }
  base.badge = eventVerified ? "公司近况" : "价格回顾";
  base.score = "";
  base.answer = eventVerified ? event : priceSummary;
  base.usPriceChart = chart || null;
  const holders = investorHoldings(snapshot, raw.symbol);
  // 金额须在 sanitize 阶段转为基础美元（amountUnit=USD）；此处不再猜乘数。
  const symUpper = String(symbol || "").toUpperCase();
  const isUsBank = US_BANK_SYMBOLS.has(symUpper);
  const cashValue = !isUsBank && hasNumber(fund.liquidAssets) ? Number(fund.liquidAssets) : null;
  const ocfValue = !isUsBank && hasNumber(fund.operatingCashFlow) ? Number(fund.operatingCashFlow) : null;
  const moneyUnitNote = fund.amountUnit === "USD" ? "美元" : "公开财报金额";

  base.metrics = [
    ["历史报价", money(quote)],
    ["报价日涨跌", formatPercent(raw.changePercent)],
    ["近5个交易日涨跌", formatPercent(raw.weeklyChange)],
    ["热度", hasNumber(raw.heatScore) ? `${Number(raw.heatScore)} 分` : "暂缺"],
    ["市盈率", hasNumber(fund.pe) ? `${Number(fund.pe).toFixed(1)} 倍` : "暂缺"],
    ["市值", hasNumber(fund.marketCap) ? formatLarge(fund.marketCap) : "暂缺"],
    ["净利润", hasNumber(fund.netIncome) ? formatLarge(fund.netIncome) : null],
    ["经营现金流", ocfValue != null ? formatLarge(ocfValue) : null],
    ["近 60 日最低", range ? money(range.low) : null],
    ["近 60 日最高", range ? money(range.high) : null],
    ["成交量比", hasNumber(raw.volumeRatio) ? `${Number(raw.volumeRatio).toFixed(2)}倍` : null],
  ];
  base.metrics = compactFacts(base.metrics, 14);
  base.highlights = [
    quote != null ? { label: "历史报价", value: money(quote) } : null,
    hasNumber(raw.changePercent) ? { label: "报价日涨跌", value: formatPercent(raw.changePercent) } : null,
  ].filter(Boolean);

  const cleanGm = cleanUsGrossMargin(symbol, fund.grossMargin);
  const clampBarPct = (val) => Math.max(-100, Math.min(100, Number(val)));
  const marginBars = solidVisual([
    cleanGm != null ? { label: "毛利率", value: clampBarPct(cleanGm), valueText: formatPercent(cleanGm) } : null,
    hasNumber(fund.profitMargin) ? { label: "利润率", value: clampBarPct(fund.profitMargin), valueText: formatPercent(fund.profitMargin) } : null,
    hasNumber(fund.roe) ? { label: "净资产收益率", value: clampBarPct(fund.roe), valueText: formatPercent(fund.roe) } : null,
  ].filter(Boolean), "利润率对照");

  const growthTiles = metricTilesVisual([
    ["营收增长", formatPercent(fund.revenueGrowth)],
    ["净利润", hasNumber(fund.netIncome) ? formatLarge(fund.netIncome) : null],
  ].filter((row) => row[1] && !isSparseValue(row[1])), "成长与盈利额");

  const absCapex = !isUsBank && hasNumber(fund.capitalExpenditures) ? Math.abs(Number(fund.capitalExpenditures)) : null;
  const fcfValue = isUsBank
    ? null
    : (hasNumber(fund.freeCashFlow)
      ? Number(fund.freeCashFlow)
      : (ocfValue != null && absCapex != null ? ocfValue - absCapex : null));
  const flowTiles = metricTilesVisual([
    ["经营现金流", ocfValue != null ? formatLarge(ocfValue) : null],
    ["资本开支", absCapex != null ? formatLarge(absCapex) : null],
    ["自由现金流", fcfValue != null ? formatLarge(fcfValue) : null],
  ].filter((row) => row[1]), "期间现金流");

  const stockTiles = metricTilesVisual([
    ["账面现金", hasNumber(fund.cashAndEquivalents) ? formatLarge(fund.cashAndEquivalents) : null],
    ["现金与短期理财", cashValue != null ? formatLarge(cashValue) : null],
    ["短期投资", hasNumber(fund.shortTermInvestments) ? formatLarge(fund.shortTermInvestments) : null],
  ].filter((row) => row[1]), "现金存量");

  const sizeTiles = metricTilesVisual([
    ["市值", hasNumber(fund.marketCap) ? formatLarge(fund.marketCap) : "暂缺"],
    ["市盈率", hasNumber(fund.pe) ? `${Number(fund.pe).toFixed(1)} 倍` : "暂缺"],
    ["热度", hasNumber(raw.heatScore) ? `${Number(raw.heatScore)} 分` : "暂缺"],
    ["成交量比", hasNumber(raw.volumeRatio) ? `${Number(raw.volumeRatio).toFixed(2)} 倍` : "暂缺"],
  ], "估值与热度");

  // 池内分位：同一份快照里 30 只美股的同口径字段，横过来比一遍。
  // 只陈述"比它高的有几只"这个可以自己复算的事实，不含方向判断——所以市盈率
  // 那一行明写"越高越贵"，柱子长不代表好。
  const usPool = Array.isArray(snapshot?.us?.fundamentals) ? snapshot.us.fundamentals : [];
  const usPoolOf = (key) => usPool.map((entry) => (
    entry && (key === "grossMargin" ? cleanUsGrossMargin(entry.symbol, entry.grossMargin) : entry[key])
  ));
  const usRank = poolRankVisual([
    { label: "毛利率", value: cleanGm, valueText: cleanGm != null ? formatPercent(cleanGm) : "", pool: usPoolOf("grossMargin") },
    { label: "利润率", value: fund.profitMargin, valueText: formatPercent(fund.profitMargin), pool: usPoolOf("profitMargin") },
    { label: "净资产收益率", value: fund.roe, valueText: formatPercent(fund.roe), pool: usPoolOf("roe") },
    { label: "营收增长", value: fund.revenueGrowth, valueText: formatPercent(fund.revenueGrowth), pool: usPoolOf("revenueGrowth") },
    {
      label: "市盈率",
      value: fund.pe,
      valueText: hasNumber(fund.pe) ? `${Number(fund.pe).toFixed(1)}倍` : "",
      pool: usPoolOf("pe"),
    },
  ], "池内分位 · 质量与估值", {
    poolLabel: `望岳美股池 ${usPool.length} 只`,
    reading: "池内排名，非全市场",
  });

  const revenueHistory = Array.isArray(fund.revenueHistory) ? fund.revenueHistory.filter(hasNumber).map(Number) : [];
  const chronologicalLabels = (len) => {
    if (len === 4) return ["3年前", "2年前", "上财年", "最新财年"];
    if (len === 3) return ["2年前", "上财年", "最新财年"];
    return Array.from({ length: len }, (_, i) => (i === len - 1 ? "最新期" : `前${len - 1 - i}期`));
  };
  const revChrono = revenueHistory.slice(0, 4).reverse();
  const revLabels = chronologicalLabels(revChrono.length);
  const revenueVisual = revChrono.length >= 2
    ? solidVisual(
        revChrono.map((val, idx) => ({
          label: revLabels[idx],
          value: val,
          valueText: `$${formatLarge(val)}`,
        })),
        "近4财年营收阶梯（美元）",
      )
    : null;
  const netIncomeHistory = Array.isArray(fund.netIncomeHistory) ? fund.netIncomeHistory.filter(hasNumber).map(Number) : [];
  const niChrono = netIncomeHistory.slice(0, 4).reverse();
  const niLabels = chronologicalLabels(niChrono.length);
  const netIncomeVisual = niChrono.length >= 2
    ? solidVisual(
        niChrono.map((val, idx) => ({
          label: niLabels[idx],
          value: val,
          valueText: `${val < 0 ? "-" : ""}$${formatLarge(Math.abs(val))}`,
        })),
        "近4财年净利润阶梯（美元）",
      )
    : null;

  // 对标东方财富 F10 × 富途财报：同一张双色柱状图并排对照「营收 vs 净利润」4财年走势。
  let usDualFinVisual = null;
  if (revChrono.length >= 2 && niChrono.length === revChrono.length) {
    const dualGroups = revChrono.map((revVal, idx) => ({
      id: `fy-${idx}`,
      label: revLabels[idx],
      a: revVal,
      b: niChrono[idx],
      aText: `$${formatLarge(revVal)}`,
      bText: `${niChrono[idx] < 0 ? "-" : ""}$${formatLarge(Math.abs(niChrono[idx]))}`,
      bTone: niChrono[idx] < 0 ? "down" : "up",
    }));
    const dualSrc = groupedBarsSvg(dualGroups);
    if (dualSrc) {
      usDualFinVisual = withChartMeta({
        kind: "dualbars",
        title: "近4财年营收与净利润对比",
        legendA: "总营收",
        legendB: "净利润",
        src: dualSrc,
        items: dualGroups,
      });
    }
  }

  // 对标 IBKR Fundamentals Explorer：对比七大巨头同业中位数双轨对比图。
  const sevenSet = new Set(["NVDA", "MSFT", "AAPL", "GOOGL", "AMZN", "META", "TSLA"]);
  const sevenFunds = usPool.filter((entry) => entry && sevenSet.has(String(entry.symbol || "").toUpperCase()));
  const calcMed = (arr) => {
    const valid = arr.filter((v) => hasNumber(v)).map(Number).sort((a, b) => a - b);
    if (!valid.length) return null;
    const m = Math.floor(valid.length / 2);
    return valid.length % 2 ? valid[m] : (valid[m - 1] + valid[m]) / 2;
  };
  const sMedPe = calcMed(sevenFunds.map((f) => (f.pe > 0 && f.pe < 250 ? f.pe : null)));
  const sMedGm = calcMed(sevenFunds.map((f) => cleanUsGrossMargin(f.symbol, f.grossMargin)));
  const sMedPm = calcMed(sevenFunds.map((f) => f.profitMargin));
  const sMedRevG = calcMed(sevenFunds.map((f) => f.revenueGrowth));
  const makeCmpRow = (id, label, selfVal, peerVal, selfText, peerText, lowerBetter = false) => {
    if (!hasNumber(selfVal) || !hasNumber(peerVal)) return null;
    const a = Math.max(0, Number(selfVal));
    const b = Math.max(0, Number(peerVal));
    const maxV = Math.max(a, b, 1);
    const better = lowerBetter ? Number(selfVal) <= Number(peerVal) : Number(selfVal) >= Number(peerVal);
    return {
      id,
      label,
      selfText,
      peerText,
      selfWidth: Math.max(8, Math.min(100, Math.round((a / maxV) * 100))),
      peerWidth: Math.max(8, Math.min(100, Math.round((b / maxV) * 100))),
      tone: better ? "good" : "warn",
    };
  };
  const cmpRows = [
    hasNumber(fund.pe) && fund.pe > 0 && sMedPe != null
      ? makeCmpRow("pe", "市盈率(越低越便宜)", fund.pe, sMedPe, `${Number(fund.pe).toFixed(1)}倍`, `中位 ${sMedPe.toFixed(1)}倍`, true)
      : null,
    cleanGm != null && sMedGm != null
      ? makeCmpRow("gm", "毛利率", cleanGm, sMedGm, `${Number(cleanGm).toFixed(1)}%`, `中位 ${sMedGm.toFixed(1)}%`)
      : null,
    hasNumber(fund.revenueGrowth) && sMedRevG != null
      ? makeCmpRow("rg", "营收增速", fund.revenueGrowth, sMedRevG, formatPercent(fund.revenueGrowth), `中位 ${formatPercent(sMedRevG)}`)
      : null,
    hasNumber(fund.profitMargin) && fund.profitMargin > -100 && sMedPm != null
      ? makeCmpRow("pm", "净利率", fund.profitMargin, sMedPm, `${Number(fund.profitMargin).toFixed(1)}%`, `中位 ${sMedPm.toFixed(1)}%`)
      : null,
  ].filter(Boolean);
  const usPeerBench = cmpRows.length >= 2
    ? withChartMeta({
        kind: "compare",
        title: "本股 vs 七巨头中位",
        selfLegend: "本股",
        peerLegend: "巨头中位",
        items: cmpRows,
      })
    : null;

  const pos60Gauge = range && quote != null && range.high > range.low
    ? withChartMeta({
        kind: "gauge",
        title: `近${range.count}日价格分位表盘`,
        src: gaugeSvg(Math.round(((quote - range.low) / (range.high - range.low)) * 100), { mode: "price" }),
        badgeMain: `${Math.round(((quote - range.low) / (range.high - range.low)) * 100)}% 分位`,
        lowLabel: `低 ${money(range.low)}`,
        midLabel: `中位 ${money(range.median)}`,
        highLabel: `高 ${money(range.high)}`,
      })
    : null;

  const usSnowflake = buildUsSnowflake({
    raw,
    fund,
    isUsBank,
    cleanGm,
    fcfValue,
    cashValue,
    pricePosition,
  });
  base.snowflake = usSnowflake;
  base.hasPentagon = Boolean(usSnowflake);

  setCharts(
    base,
    chart,
    meterVisual(history, quote, "价格位置", money),
    usPeerBench,
    usRank,
    marginBars,
    growthTiles,
    flowTiles,
    stockTiles,
    sizeTiles,
    usDualFinVisual || revenueVisual,
    netIncomeVisual,
  );
  const bUsSnap = getBundled();
  const rawSleeves = Array.isArray(snapshot?.us?.sleeveQuotes) && snapshot.us.sleeveQuotes.length
    ? snapshot.us.sleeveQuotes
    : (Array.isArray(bUsSnap?.us?.sleeveQuotes) ? bUsSnap.us.sleeveQuotes : []);
  const vooObj = rawSleeves.find((s) => String(s?.symbol || "").toUpperCase() === "VOO");
  const vooCloses = Array.isArray(vooObj?.history) ? vooObj.history.map((h) => Number(h?.close ?? h)).filter((v) => v > 0) : [];
  const usVsVooVisual = symUpper !== "VOO" && history.length >= 15 && vooCloses.length >= 15
    ? buildDualLineCompareVisual(history, vooCloses, {
        title: `近${Math.min(history.length, vooCloses.length)}日走势对比标普500`,
        selfName: symUpper,
        benchName: "标普500(VOO)",
      })
    : null;

  base.overviewCharts = [usSnowflake, usDualFinVisual || usPeerBench || usVsVooVisual || marginBars].filter(Boolean).slice(0, 2);

  // 「价格」保留走势和扇形分位表盘，「动态」集中展示公告与近期营收/盈利趋势。
  base.trendCharts = [
    usVsVooVisual,
    chart,
    pos60Gauge || meterVisual(history, quote, "价格位置", money),
  ].filter(Boolean);
  base.dynamicsCharts = [usDualFinVisual || revenueVisual, usDualFinVisual ? null : netIncomeVisual].filter(Boolean);
  base.evidenceCharts = [
    usPeerBench,
    usRank,
    marginBars,
    growthTiles,
    flowTiles,
    stockTiles,
    sizeTiles,
  ].filter(Boolean);

  base.pageHelp = "";
  base.facts = compactFacts([
    ["代码", raw.symbol || item.code],
    ["交易所", plainExchangeLabel(raw.exchange)],
    ["行情状态", plainMarketStateLabel(raw.marketState)],
    // 原来这一行写 ["数据截至", raw.asOf || fund.period]：行情日期缺失时会退回
    // 财报期，于是一个 2025-12-31 的报告期被标成"数据截至"，读起来像是昨天的行情。
    // 行情和财报是两种日期，各自成行，缺哪个就少哪一行，不互相顶替。
    ["行情截至", fmtMarketDate(raw.asOf, "us")],
    ["金额单位", fund.amountUnit === "USD" ? "美元" : null],
    ["近 60 日中位数", range ? money(range.median) : null],
    ["52周价格区间", (hasNumber(raw.low52w) && hasNumber(raw.high52w)) ? `$${Number(raw.low52w).toFixed(2)} – $${Number(raw.high52w).toFixed(2)}` : null],
    ["距52周高点", hasNumber(raw.drawdown52w) ? `${Number(raw.drawdown52w).toFixed(1)}%` : null],
    ["200日年线", hasNumber(raw.ma200) ? `$${Number(raw.ma200).toFixed(2)}${hasNumber(raw.ma200GapPct) ? `（${Number(raw.ma200GapPct) >= 0 ? "高于年线 +" : "低于年线 "}${Number(raw.ma200GapPct).toFixed(1)}%）` : ""}` : null],
    ["近1年涨跌", hasNumber(raw.return1y) ? formatPercent(raw.return1y) : null],
    ["成长性价比(PEG)", (hasNumber(fund.pe) && Number(fund.pe) > 0 && hasNumber(fund.revenueGrowth) && Number(fund.revenueGrowth) >= 5) ? `${(Number(fund.pe) / Number(fund.revenueGrowth)).toFixed(2)}（市盈率÷营收增速）` : null],
    ["近12个月股息率", hasNumber(raw.dividendYield) && Number(raw.dividendYield) > 0 ? `${Number(raw.dividendYield).toFixed(2)}%` : null],
    ["自由现金流收益率", (fcfValue != null && hasNumber(fund.marketCap) && Number(fund.marketCap) > 0) ? `${((fcfValue / Number(fund.marketCap)) * 100).toFixed(2)}%` : null],
    ["样本交易日", range ? `${range.count}个` : null],
    ["成交量比", hasNumber(raw.volumeRatio) ? `${Number(raw.volumeRatio).toFixed(2)}倍` : null],
    ["营收增长", hasNumber(fund.revenueGrowth) ? formatPercent(fund.revenueGrowth) : null],
    ["毛利率", cleanGm != null ? formatPercent(cleanGm) : null],
    ["利润率", hasNumber(fund.profitMargin) ? formatPercent(fund.profitMargin) : null],
    ["净资产收益率", hasNumber(fund.roe) ? formatPercent(fund.roe) : null],
    ["净利润", hasNumber(fund.netIncome) ? formatLarge(fund.netIncome) : null],
    ["经营现金流", ocfValue != null ? formatLarge(ocfValue) : null],
    ["账面现金", hasNumber(fund.cashAndEquivalents) ? formatLarge(fund.cashAndEquivalents) : null],
    ["现金与短期理财", cashValue != null ? formatLarge(cashValue) : null],
    ["短期投资", hasNumber(fund.shortTermInvestments) ? formatLarge(fund.shortTermInvestments) : null],
    ["市盈率", hasNumber(fund.pe) ? `${Number(fund.pe).toFixed(1)}倍` : null],
    ["市值", hasNumber(fund.marketCap) ? formatLarge(fund.marketCap) : null],
    ["财报期", dayText(fund.period)],
  ]);
  base.holdings = holders;
  // 公告是发行人自己提交的备案，不是我们的归纳，
  // 但也绝不写成「因为业绩所以涨」——只说同期发生了什么，因果留给读的人。
  const usFilings = filingsFor(snapshot, raw.symbol || item.code);
  const filingCards = usFilings.slice(0, 5).map((filing, index) => ({
    key: `filing-${index}-${filing.filingDate}`,
    date: filing.filingDate || "日期待核",
    form: plainSecFormBadge(filing.form),
    summary: (filing.labels || []).join(" · ") || "公开备案",
    sourceUrl: filing.sourceUrl || "",
  }));
  const snapshotBars = [];
  const lo52Dyn = hasNumber(raw.low52w) ? Number(raw.low52w) : (range ? range.low : null);
  const hi52Dyn = hasNumber(raw.high52w) ? Number(raw.high52w) : (range ? range.high : null);
  if (quote != null && lo52Dyn != null && hi52Dyn != null && hi52Dyn > lo52Dyn) {
    const pos52Dyn = Math.max(4, Math.min(96, Math.round(((quote - lo52Dyn) / (hi52Dyn - lo52Dyn)) * 100)));
    snapshotBars.push({
      key: "pos52",
      label: "52周价格分位",
      valueText: `${pos52Dyn}%位（$${lo52Dyn.toFixed(0)}–$${hi52Dyn.toFixed(0)}）`,
      percent: pos52Dyn,
      tone: pos52Dyn <= 35 ? "good" : (pos52Dyn >= 80 ? "warn" : "plain"),
    });
  }
  if (hasNumber(raw.ma200) && hasNumber(raw.ma200GapPct)) {
    const gap200 = Number(raw.ma200GapPct);
    snapshotBars.push({
      key: "ma200",
      label: "距200日年线",
      valueText: `${gap200 >= 0 ? "+" : ""}${gap200.toFixed(1)}%（年线 $${Number(raw.ma200).toFixed(0)}）`,
      percent: Math.max(8, Math.min(96, Math.round(50 + gap200 * 1.5))),
      tone: gap200 <= 0 ? "good" : (gap200 >= 25 ? "warn" : "plain"),
    });
  }
  if (hasNumber(fund.pe) && Number(fund.pe) > 0) {
    const peNum = Number(fund.pe);
    snapshotBars.push({
      key: "pe",
      label: "市盈率",
      valueText: `${peNum.toFixed(1)}倍`,
      percent: Math.max(10, Math.min(96, Math.round((peNum / 60) * 100))),
      tone: peNum <= 25 ? "good" : (peNum >= 45 ? "warn" : "plain"),
    });
  }
  if (hasNumber(fund.revenueGrowth)) {
    const rgNum = Number(fund.revenueGrowth);
    snapshotBars.push({
      key: "rg",
      label: "营收同比增速",
      valueText: formatPercent(rgNum),
      percent: Math.max(10, Math.min(96, Math.round(rgNum >= 0 ? (rgNum / 40) * 100 : 12))),
      tone: rgNum >= 12 ? "good" : (rgNum < 0 ? "warn" : "plain"),
    });
  } else if (cleanGm != null) {
    snapshotBars.push({
      key: "gm",
      label: "毛利率",
      valueText: `${Number(cleanGm).toFixed(1)}%`,
      percent: Math.max(10, Math.min(96, Math.round(Number(cleanGm)))),
      tone: Number(cleanGm) >= 50 ? "good" : "plain",
    });
  }
  const filingBody = usFilings.length
    ? formatFilingLine(usFilings, 3)
    : (snapshotBars.length ? "" : "近期无已收录官方财报公告。");
  base.dynamics = {
    event,
    eventVerified,
    eventSourceUrl: eventVerified ? eventFact.facts[0].sourceUrl : "",
    heat: usHeatDriver(raw),
    filings: filingBody,
    filingCards,
    snapshotBars,
  };
  base.analysis = [];
  base.actions = [];
  base.riskItems = [
    eventVerified
      ? { title: "解读边界", body: "公告与股价同期出现，不直接归因。" }
      : { title: "估值参考", body: "历史价位仅反映波动，需结合财报核对。" },
  ];
  base.risk = base.riskItems.map((entry) => `${entry.title}：${entry.body}`).join(" ");
  base.sourceNote = raw.asOf
    ? `公开行情与财务资料 · 行情截至 ${fmtMarketDate(raw.asOf, "us")}`
    : fund.period
      ? `公开财务资料 · 财报期 ${dayText(fund.period)}`
      : "公开行情与财务资料 · 日期待核验";
}

function buildAShareFundView(base, item, snapshot) {
  const raw = item.raw || {};
  const financials = raw.financials || {};
  const price = hasNumber(raw.currentPrice) ? Number(raw.currentPrice) : null;
  const rawHistoryArr = Array.isArray(raw.history) ? raw.history : [];
  const hasDatedHistory = rawHistoryArr.some((entry) => entry && typeof entry === "object" && /^\d{4}-\d{2}-\d{2}/.test(String(entry.date || "")));
  const historyRows = hasDatedHistory
    ? rawHistoryArr
        .filter((entry) => entry && hasNumber(entry.close ?? entry) && Number(entry.close ?? entry) > 0)
        .map((entry) => (typeof entry === "object" ? entry : { date: "", close: Number(entry) }))
        .sort((left, right) => String(left.date).localeCompare(String(right.date)))
    : rawHistoryArr
        .map((entry) => Number(entry && typeof entry === "object" ? entry.close : entry))
        .filter((v) => Number.isFinite(v) && v > 0)
        .map((close) => ({ date: "", close }));
  const history = historyRows.map((entry) => Number(entry.close));
  const formatFundPrice = (value) => `¥${Number(value).toFixed(3)}`;
  const fundRange = Array.isArray(raw.historyRange) && raw.historyRange.length >= 2
    ? raw.historyRange.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || "")))
    : [];
  const firstDate = historyRows[0] && /^\d{4}-\d{2}-\d{2}/.test(String(historyRows[0].date))
    ? dayText(historyRows[0].date)
    : (fundRange[0] ? dayText(fundRange[0]) : "");
  const lastDate = historyRows.length && /^\d{4}-\d{2}-\d{2}/.test(String(historyRows[historyRows.length - 1].date))
    ? dayText(historyRows[historyRows.length - 1].date)
    : (fundRange[1] ? dayText(fundRange[1]) : "");
  const priceChart = history.length >= 2 ? priceVisual(
    history,
    `${history.length} 个交易日走势`,
    formatFundPrice,
    firstDate && lastDate ? `${firstDate} 至 ${lastDate}` : "",
    "区间涨跌",
  ) : null;
  const pricePosition = meterVisual(history, price, "近1年场内价格位置", formatFundPrice);
  const fundPrice = price == null ? "暂缺" : `¥${price.toFixed(3)}`;
  const change = formatPercent(raw.changePercent);
  const size = hasNumber(financials.fundSize) ? formatLarge(financials.fundSize) : null;
  const indexShort = String(raw.trackingIndex || "红利指数").replace(/指数$/, "");

  const poolYields = ((snapshot && snapshot.aShare && snapshot.aShare.quotes) || [])
    .map((q) => Number(q?.historicalDividendYield?.yieldPercent ?? q?.currentDividendYield))
    .filter((v) => Number.isFinite(v) && v > 0 && v < 20);
  const poolAvgYield = poolYields.length >= 5
    ? poolYields.reduce((s, v) => s + v, 0) / poolYields.length
    : 4.2;
  const directYield = hasNumber(raw.dividendYield) && Number(raw.dividendYield) > 0 ? Number(raw.dividendYield) : null;
  const effYield = directYield != null ? directYield : poolAvgYield;
  const loHist = history.length >= 5 ? Math.min(...history) : null;
  const hiHist = history.length >= 5 ? Math.max(...history) : null;

  base.isAFund = true;
  base.title = raw.shortName || item.name || "红利ETF";
  base.code = raw.code || item.code;
  base.badge = "红利ETF";
  base.answer = `跟踪${raw.trackingIndex || "红利指数"}，一篮子高息股分散收息（场内免印花税与红利税）。`;
  base.metrics = compactFacts([
    ["资产类型", raw.fundType || "ETF"],
    ["跟踪指数", raw.trackingIndex || "红利指数"],
    ["历史报价", fundPrice],
    ["报价日涨跌", change],
    directYield != null ? ["参考股息率", `${directYield.toFixed(2)}%`] : ["红利池参考均息", `${effYield.toFixed(2)}%`],
    hasNumber(raw.return1y) ? ["近1年涨跌", formatPercent(raw.return1y)] : null,
    size ? ["基金规模", size] : null,
    ["管理费托管", raw.expenseRatio || null],
    ["成立日期", raw.inceptionDate || null],
  ], 12);
  base.highlights = [
    { label: "类型", value: "红利ETF" },
    { label: "样本报价", value: fundPrice },
    { label: "报价日", value: change },
    { label: "指数", value: indexShort },
  ].filter((c) => c.value && c.value !== "暂缺");
  const priceBand = solidVisual([
    price != null ? { label: "样本报价", value: price, valueText: fundPrice } : null,
    hasNumber(raw.previousClose) ? { label: "昨收", value: Number(raw.previousClose), valueText: `¥${Number(raw.previousClose).toFixed(3)}` } : null,
  ].filter(Boolean), "ETF价格对照");
  const fundInfoTiles = metricTilesVisual([
    ["跟踪指数", raw.trackingIndex || "红利指数"],
    ["管理人", raw.fundManager || "基金管理人"],
    directYield != null ? ["参考年息", `${directYield.toFixed(2)}%`] : ["池内参考息率", `${effYield.toFixed(2)}%`],
    ["交易税负", "0印花税 · 免红利税"],
  ], "基金核心要素");
  setCharts(
    base,
    priceChart,
    pricePosition,
    priceBand,
    fundInfoTiles,
  );
  base.trendCharts = [
    priceChart,
    pricePosition,
    priceBand,
  ].filter(Boolean);
  base.dividendCharts = [fundInfoTiles, pricePosition].filter(Boolean);
  base.overviewCharts = [];
  base.evidenceCharts = [fundInfoTiles, pricePosition].filter(Boolean);
  base.facts = compactFacts([
    ["基金全称", raw.name || item.name],
    ["基金代码", raw.code || item.code],
    ["资产类型", raw.fundType || "ETF"],
    ["跟踪指数", raw.trackingIndex || "红利指数"],
    ["基金管理人", raw.fundManager || "基金管理人"],
    ["成立日期", raw.inceptionDate],
    size ? ["基金规模", size] : null,
    ["管理费托管", raw.expenseRatio],
    loHist != null && hiHist != null ? ["近1年区间", `¥${loHist.toFixed(3)} – ¥${hiHist.toFixed(3)}`] : null,
    ["价格日期", dayText(raw.priceAsOf || raw.asOf)],
    ["历史样本", history.length ? `${history.length}个交易日` : null],
    ["分红说明", raw.distributionNote || "以基金公告为准"],
    ["资料来源", raw.source || raw.priceSource],
  ]);
  base.analysis = [
    { title: "配置特点", body: "打包高息龙头，场内免印花税与红利税" },
    { title: "核对要点", body: "留意折溢价与费率，偏低位分批定投" },
  ];
  base.actions = [];
  base.risk = "ETF不保本，净值与分红随指数波动。";
  base.riskItems = [
    { title: "净值与分红", body: "ETF不保本，分红以基金公告为准。" },
    { title: "折溢价提醒", body: "场内价可能偏离净值，忌大幅溢价追高。" },
  ];
  base.sourceNote = `${raw.source || raw.priceSource || "公开行情"} · ${dayText(raw.priceAsOf || raw.asOf) || "日期待核"}`;
  const dpsEst = hasNumber(raw.annualDividend) && Number(raw.annualDividend) > 0
    ? Number(raw.annualDividend)
    : (price != null && price > 0 ? price * (effYield / 100) : null);
  const lowTarget = (loHist != null && price != null && loHist > 0 && loHist < price * 0.985)
    ? Number((loHist + (price - loHist) * 0.25).toFixed(3))
    : null;
  base.dividendCalc = (price != null && price > 0 && dpsEst != null && dpsEst > 0)
    ? {
        isFund: true,
        year: directYield != null ? "近12月" : "成分均息",
        yearLabel: directYield != null ? "近12月参考息率" : "红利池参考息率",
        dps: dpsEst,
        price,
        addPrice: lowTarget,
        priceAsOf: dayText(raw.priceAsOf || raw.asOf) || "最新收盘",
        yieldPercent: effYield,
      }
    : null;
}

function buildAShareRiskItems(raw = {}, financials = {}) {
  const industry = String(raw.industry || financials.industry || "");
  const isBank = isABankCode(raw);
  const change = Number(raw.changePercent);
  const revenueGrowth = Number(financials.revenueGrowth);
  const profitGrowth = Number(financials.netProfitGrowth);
  const freeCashFlow = isBank ? NaN : Number(financials.freeCashFlow);
  const cashConversion = isBank ? NaN : Number(financials.cashConversion);
  const operatingSignals = [];
  if (hasNumber(financials.revenueGrowth) && revenueGrowth < 0) operatingSignals.push(`营收同比 ${revenueGrowth.toFixed(1)}%`);
  if (hasNumber(financials.netProfitGrowth) && profitGrowth < 0) operatingSignals.push(`净利润同比 ${profitGrowth.toFixed(1)}%`);
  if (!isBank && hasNumber(financials.freeCashFlow) && freeCashFlow < 0) operatingSignals.push("自由现金流为负");
  else if (!isBank && hasNumber(financials.freeCashFlow) && freeCashFlow === 0) operatingSignals.push("自由现金流为零");
  if (!isBank && hasNumber(financials.cashConversion) && cashConversion < 1) operatingSignals.push(`现金利润比 ${cashConversion.toFixed(2)}`);
  const hasOperatingData = isBank
    ? [financials.revenueGrowth, financials.netProfitGrowth, financials.roe].some(hasNumber)
    : [financials.revenueGrowth, financials.netProfitGrowth, financials.freeCashFlow, financials.cashConversion].some(hasNumber);
  const operatingBody = operatingSignals.length
    ? `${operatingSignals.join("、")}，下期财报核对。`
    : (hasOperatingData ? "财务未见负增长或现金流预警。" : "财务资料不足，暂不判断。");

  let industryBody = "留意行业周期对盈利与派息影响。";
  if (/银行|金融/u.test(industry)) {
    industryBody = "盯净息差、不良率与拨备覆盖率。";
  } else if (/能源|油气|煤炭/u.test(industry)) {
    industryBody = "商品回落或高开支会挤压分红。";
  } else if (/公用事业|水电|电力/u.test(industry)) {
    industryBody = "盯来水利用小时、电价与开支。";
  } else if (/钢铁|水泥|建材/u.test(industry)) {
    industryBody = "强周期行业，先核现金流再看息。";
  } else if (/家电|消费|食品|汽车/u.test(industry)) {
    industryBody = "盯终端需求与毛利率，忌只看往息。";
  } else if (/高速|交通|铁路|港口/u.test(industry)) {
    industryBody = "盯车货流、收费政策与维护开支。";
  }

  const priceBody = hasNumber(raw.changePercent)
    ? `报价日涨跌 ${change >= 0 ? "+" : ""}${change.toFixed(1)}%，历史波动供参考。`
    : "报价日涨跌暂缺。";
  const exitBody = "股价波动需结合最新财报核对。";
  return [
    { title: "经营风险", body: operatingBody },
    { title: "行业风险", body: industryBody },
    { title: "价格风险", body: priceBody },
    { title: "历史风险复核", body: exitBody },
  ];
}

function buildAShareView(base, item, snapshot) {
  if (item.raw?.assetType === "fund") {
    buildAShareFundView(base, item, snapshot);
    return;
  }
  const raw = item.raw || {};
  const financials = raw.financials || {};
  const isBank = isABankCode(raw);
  const cleanOcf = isBank ? null : financials.operatingCashFlow;
  const cleanCapex = isBank ? null : financials.capitalExpenditure;
  const cleanFcf = isBank ? null : financials.freeCashFlow;
  const cleanFcfMargin = isBank ? null : financials.freeCashFlowMargin;
  const cleanCc = isBank ? null : financials.cashConversion;
  const historical = raw.historicalDividendYield;
  const yieldText = historical ? `${Number(historical.yieldPercent).toFixed(2)}%` : "资料待核";
  const dividendText = historical ? `${Number(Number(historical.dividendPerShare).toFixed(7))}元/股` : null;
  base.badge = "历史分红参考";
  base.score = "";
  base.answer = historical
    ? `${historical.year}年度每股分红 ${dividendText}，按 ${historical.priceAsOf} 报价计算，税前股息率 ${yieldText}。`
    : "缺少完整分红或报价资料，历史股息率暂不计算。";
  base.metrics = [
    ["税前历史股息率", yieldText],
    hasNumber(raw.pb) ? ["市净率", `${Number(raw.pb).toFixed(2)}倍`] : ["每股分红（税前）", dividendText],
    hasNumber(raw.pe) ? ["市盈率", `${Number(raw.pe).toFixed(1)}倍`] : ["分红所属年度", historical ? `${historical.year}年` : null],
    historical && hasNumber(financials.payoutRatio) ? ["分红派息率", `${Number(financials.payoutRatio).toFixed(1)}%`] : null,
    isBank
      ? ["归母净利润", hasNumber(financials.netProfit) ? formatLarge(financials.netProfit) : null]
      : ["自由现金流", hasNumber(cleanFcf) ? formatLarge(cleanFcf) : null],
    ["净资产收益率", hasNumber(financials.roe) ? formatPercent(financials.roe) : null],
    hasNumber(raw.marketCap) ? ["总市值", `¥${formatLarge(raw.marketCap)}`] : null,
    ["每股分红（税前）", dividendText],
    ["分红所属年度", historical ? `${historical.year}年` : null],
    ["计算所用报价", historical ? money(historical.price, "¥") : null],
    ["报价日期", historical ? historical.priceAsOf : null],
  ].filter(Boolean);
  const stabilityInfo = getDividendStability(raw, { asOf: snapshot.updatedAt });
  base.highlights = historical ? [
    { label: "税前历史股息率", value: yieldText },
    ...(stabilityInfo.score != null ? [{ label: "近5年稳定性", value: `${stabilityInfo.score}分` }] : [{ label: "分红年度", value: `${historical.year}年` }]),
    ...(!isBank && hasNumber(cleanCc)
      ? [{ label: "现金利润比", value: `${Number(cleanCc).toFixed(2)}倍` }]
      : (hasNumber(financials.roe) ? [{ label: "净资产收益率", value: formatPercent(financials.roe) }] : [])),
    { label: "历史报价", value: money(historical.price, "¥") },
  ] : [{ label: "历史股息率", value: "资料待核" }];
  base.pageHelp = "";
  const yieldDetails = historical ? metricTilesVisual([
    ["税前历史股息率", yieldText],
    ["分红所属年度", `${historical.year}年`],
    ["每股分红（税前）", dividendText],
    ["计算所用报价", money(historical.price, "¥")],
    ["报价日期", historical.priceAsOf],
  ], "历史股息率计算") : null;
  const aHistory = (Array.isArray(raw.history) ? raw.history : [])
    .map((entry) => Number(entry && entry.close != null ? entry.close : entry))
    .filter((value) => Number.isFinite(value) && value > 0);
  const aHistoryDates = Array.isArray(raw.historyRange) && raw.historyRange.length >= 2
    ? raw.historyRange.filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(String(date || "")))
    : (Array.isArray(raw.history) ? raw.history : [])
      .map((entry) => String(entry && entry.date || ""))
      .filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date));
  const aPriceLine = aHistory.length >= 10
    ? priceVisual(
      aHistory,
      `近 ${aHistory.length} 个交易日收盘走势`,
      (value) => money(value, "¥"),
      aHistoryDates.length >= 2 ? `${aHistoryDates[0]} 至 ${aHistoryDates[aHistoryDates.length - 1]} 前复权历史收盘` : "公开前复权历史收盘",
      "区间涨跌",
    )
    : null;
  const aPriceMeter = aHistory.length >= 10 && hasNumber(raw.currentPrice)
    ? meterVisual(aHistory, Number(raw.currentPrice), "历史区间位置", (value) => money(value, "¥"))
    : null;
  let aYieldBandMeter = null;
  let aYieldRankPct = null;
  if (historical && hasNumber(historical.dividendPerShare) && Number(historical.dividendPerShare) > 0 && aHistory.length >= 20 && hasNumber(raw.currentPrice) && Number(raw.currentPrice) > 0) {
    const dpsNum = Number(historical.dividendPerShare);
    const dailyYields = aHistory.map((close) => (dpsNum / close) * 100);
    const minY = Math.min(...dailyYields);
    const maxY = Math.max(...dailyYields);
    const curY = (dpsNum / Number(raw.currentPrice)) * 100;
    if (maxY > minY) {
      const rankPct = Math.round((dailyYields.filter((y) => y <= curY).length / dailyYields.length) * 100);
      aYieldRankPct = rankPct;
      const barPos = Math.max(0, Math.min(100, Math.round(((curY - minY) / (maxY - minY)) * 100)));
      aYieldBandMeter = withChartMeta({
        kind: "gauge",
        title: `近${aHistory.length}日股息率冷热表盘`,
        src: gaugeSvg(barPos, { mode: "yield" }),
        badgeMain: `${curY.toFixed(2)}% · 高于${rankPct}%交易日`,
        percent: barPos,
        lowLabel: `低息 ${minY.toFixed(2)}%`,
        midLabel: `现息 ${curY.toFixed(2)}%`,
        highLabel: `高息 ${maxY.toFixed(2)}%`,
      });
    }
  }
  const cnBond10y = hasNumber(snapshot?.aShare?.bondYield10y?.yield10y)
    ? Number(snapshot.aShare.bondYield10y.yield10y)
    : null;
  let aSnowflake = null;
  if (raw.assetType !== "fund") {
    aSnowflake = buildAShareSnowflake({
      raw,
      financials,
      historical,
      isBank,
      cleanCc,
      cleanFcf,
      cleanFcfMargin,
      stabilityInfo,
      aYieldRankPct,
      cnBond10y,
    });
    base.snowflake = aSnowflake;
    base.hasPentagon = Boolean(aSnowflake);
  }
  const allDists = (Array.isArray(financials.dividendHistory) ? financials.dividendHistory : [])
    .flatMap((yr) => (Array.isArray(yr && yr.distributions) ? yr.distributions : []))
    .filter((d) => d && /^\d{4}-\d{2}-\d{2}$/.test(String(d.exDividendDate || "")) && hasNumber(d.perTenSharesRmb) && Number(d.perTenSharesRmb) > 0)
    .sort((a, b) => String(b.exDividendDate).localeCompare(String(a.exDividendDate)));
  base.recentDistributions = allDists.slice(0, 6).map((d, idx) => {
    const basis = String(d.reportBasis || "");
    let basisShort = "";
    if (/^\d{4}-12-31$/.test(basis)) basisShort = `${basis.slice(0, 4)}年报`;
    else if (/^\d{4}-06-30$/.test(basis)) basisShort = `${basis.slice(0, 4)}中报`;
    else if (/^\d{4}-09-30$/.test(basis)) basisShort = `${basis.slice(0, 4)}三季报`;
    else if (/^\d{4}-03-31$/.test(basis)) basisShort = `${basis.slice(0, 4)}一季报`;
    const perTen = Number(d.perTenSharesRmb);
    const perShare = perTen / 10;
    const rawPlan = String(d.plan || `10派${perTen.toFixed(2)}元`).replace(/\(.*?\)|（.*?）/g, "").trim();
    const planText = Number.isFinite(perTen) && perTen > 0
      ? `每10股派 ¥${perTen.toFixed(2)}（每股 ¥${perShare.toFixed(2)}）`
      : rawPlan;
    return {
      key: `dist-${idx}-${d.exDividendDate}`,
      exDate: String(d.exDividendDate),
      basisShort,
      planText,
    };
  });
  const priceBand = solidVisual([
    hasNumber(raw.currentPrice) ? { label: "样本报价", value: Number(raw.currentPrice), valueText: money(raw.currentPrice, "¥") } : null,
    hasNumber(raw.previousClose) ? { label: "昨收", value: Number(raw.previousClose), valueText: money(raw.previousClose, "¥") } : null,
  ].filter(Boolean), "价格对照");

  const cashQualityTiles = isBank
    ? metricTilesVisual([
        ["归母净利润", formatLarge(financials.netProfit)],
        ["营业总收入", formatLarge(financials.revenue)],
        ["净资产收益率", formatPercent(financials.roe)],
        ["净利润同比", formatPercent(financials.netProfitGrowth)],
      ].filter((row) => row[1] && row[1] !== "暂缺"), "盈利与资本回报")
    : metricTilesVisual([
        ["自由现金流", formatLarge(cleanFcf)],
        ["现金利润比", hasNumber(cleanCc) ? `${Number(cleanCc).toFixed(2)}` : null],
        ["净资产收益率", formatPercent(financials.roe)],
        ["经营现金流", formatLarge(cleanOcf)],
      ].filter((row) => row[1] && row[1] !== "暂缺"), "现金与质量");
  const cashStructureBars = !isBank
    ? solidVisual([
        hasNumber(cleanOcf) ? { label: "经营流入", value: cleanOcf, valueText: formatLarge(cleanOcf) } : null,
        hasNumber(cleanCapex) ? { label: "资本开支", value: Math.abs(Number(cleanCapex)), valueText: formatLarge(Math.abs(Number(cleanCapex))) } : null,
        hasNumber(cleanFcf) ? { label: "自由现金流", value: cleanFcf, valueText: formatLarge(cleanFcf) } : null,
      ].filter(Boolean), "现金流安全垫结构")
    : null;

  // 对标息记：真实分红派息率环形扇形图（现金分红 vs 利润留存）
  let aPayoutDonut = null;
  if (historical && hasNumber(financials.payoutRatio) && Number(financials.payoutRatio) > 0 && Number(financials.payoutRatio) <= 100) {
    const pr = Number(financials.payoutRatio);
    const keep = Math.max(0, 100 - pr);
    const segs = [
      { label: "现金分红", value: pr, pctText: `${pr.toFixed(1)}%`, color: "#0f9f6e" },
      { label: "留存发展", value: keep, pctText: `${keep.toFixed(1)}%`, color: "#cbd5e1" },
    ];
    aPayoutDonut = withChartMeta({
      kind: "donut",
      title: `${financials.payoutYear || "最近"}年度利润派息结构`,
      src: donutSvg(segs),
      centerMain: `${Math.round(pr)}%`,
      centerSub: "分红比例",
      legend: segs,
    });
  }

  // 对标东方财富 F10：近 4 财年营收与归母净利并排双色柱状走势图
  let aDualFinVisual = null;
  const aRevHist = Array.isArray(financials.revenueHistory) ? financials.revenueHistory.slice(0, 4).reverse() : [];
  const aNpHist = Array.isArray(financials.netProfitHistory) ? financials.netProfitHistory.slice(0, 4).reverse() : [];
  if (aRevHist.length >= 2 && aNpHist.length === aRevHist.length) {
    const dualGroups = aRevHist.map((r, idx) => {
      const npVal = Number(aNpHist[idx]?.value) || 0;
      const revVal = Number(r?.value) || 0;
      return {
        id: `afy-${idx}`,
        label: `${r.period}年`,
        a: revVal,
        b: npVal,
        aText: formatLarge(revVal),
        bText: formatLarge(npVal),
        bTone: npVal < 0 ? "down" : "up",
      };
    });
    const dualSrc = groupedBarsSvg(dualGroups);
    if (dualSrc) {
      aDualFinVisual = withChartMeta({
        kind: "dualbars",
        title: "近4财年营收与归母净利对比",
        legendA: "营业总收入",
        legendB: "归母净利润",
        src: dualSrc,
        items: dualGroups,
      });
    }
  }

  // 对标息记 × 东方财富：个股 vs 中证红利ETF(515180) 近90日同起点涨跌叠加走势图
  const etfFund = ((snapshot?.aShare?.funds) || [])[0];
  const etfCloses = Array.isArray(etfFund?.history)
    ? etfFund.history.map((h) => Number(h?.close ?? h)).filter((v) => v > 0)
    : [];
  const aVsEtfVisual = aHistory.length >= 20 && etfCloses.length >= 20
    ? buildDualLineCompareVisual(aHistory, etfCloses, {
        title: `近${Math.min(aHistory.length, etfCloses.length)}日走势对比红利ETF`,
        selfName: shortCompanyName(item.name, raw.code, 4),
        benchName: "红利ETF",
      })
    : null;

  setCharts(
    base,
    aYieldBandMeter,
    yieldDetails,
    cashQualityTiles,
    aPriceLine || priceBand,
    aPriceMeter,
    cashStructureBars,
    aPayoutDonut,
    aDualFinVisual,
  );

  base.trendCharts = aPriceLine
    ? [aVsEtfVisual, aPriceLine, aPriceMeter, aYieldBandMeter].filter(Boolean)
    : [priceBand].filter(Boolean);
  const aDivHistoryChart = dividendHistoryVisual(raw, snapshot.updatedAt);
  base.dividendCharts = [
    aPayoutDonut,
    aYieldBandMeter,
    aDivHistoryChart,
    cashStructureBars,
    yieldDetails,
    cashQualityTiles,
  ].filter(Boolean);
  base.overviewCharts = [
    aSnowflake || aYieldBandMeter || aPayoutDonut,
    aDivHistoryChart,
  ].filter(Boolean).slice(0, 2);
  base.evidenceCharts = [
    aDualFinVisual,
    solidVisual([
      hasNumber(financials.revenueGrowth) ? { label: "营收增长", value: financials.revenueGrowth, valueText: formatPercent(financials.revenueGrowth) } : null,
      hasNumber(financials.roe) ? { label: "净资产收益率", value: financials.roe, valueText: formatPercent(financials.roe) } : null,
    ].filter(Boolean), "成长质量"),
  ].filter(Boolean);

  const bondSpreadPct = (historical && hasNumber(historical.yieldPercent) && cnBond10y != null)
    ? Number(historical.yieldPercent) - cnBond10y
    : null;
  const divHistArr = Array.isArray(financials.dividendHistory) ? financials.dividendHistory : [];
  const divByYr = new Map();
  let hasMultiDivYr = false;
  for (const yrObj of divHistArr) {
    const yNum = Number(yrObj && yrObj.year);
    const dists = Array.isArray(yrObj && yrObj.distributions) ? yrObj.distributions : [];
    const paidDists = dists.filter((d) => hasNumber(d && d.perTenSharesRmb) && Number(d.perTenSharesRmb) > 0);
    if (yNum >= 2024 && paidDists.length >= 2) hasMultiDivYr = true;
    const sumDps = paidDists.reduce((acc, d) => acc + Number(d.perTenSharesRmb) / 10, 0);
    if (Number.isFinite(yNum) && sumDps > 0) divByYr.set(yNum, sumDps);
  }
  const latestPaidYr = [2026, 2025, 2024].find((y) => divByYr.has(y)) || null;
  let consecPaidYears = 0;
  if (latestPaidYr) {
    for (let y = latestPaidYr; divByYr.has(y); y -= 1) consecPaidYears += 1;
  }
  const dpsCagr5y = (latestPaidYr && divByYr.has(latestPaidYr) && divByYr.has(latestPaidYr - 5) && divByYr.get(latestPaidYr - 5) > 0)
    ? (((divByYr.get(latestPaidYr) / divByYr.get(latestPaidYr - 5)) ** (1 / 5)) - 1) * 100
    : null;

  base.facts = compactFacts([
    ["公司全称", item.name],
    ["股票代码", raw.code || item.code],
    ["所属行业", raw.industry || financials.industry],
    ["价格日期", dayText(raw.priceAsOf || raw.asOf)],
    ["财报期", dayText(financials.reportDate || financials.period)],
    ["历史报价", hasNumber(raw.currentPrice) ? money(raw.currentPrice, "¥") : null],
    ["昨收", hasNumber(raw.previousClose) ? money(raw.previousClose, "¥") : null],
    ["报价日涨跌", hasNumber(raw.changePercent) ? formatPercent(raw.changePercent) : null],
    ["税前历史股息率", historical ? yieldText : null],
    bondSpreadPct != null ? ["较10年国债利差", `${bondSpreadPct >= 0 ? "+" : ""}${bondSpreadPct.toFixed(2)}%（国债基准 ${cnBond10y.toFixed(2)}%）`] : null,
    consecPaidYears >= 2 ? ["连续现金分红", `连续 ${consecPaidYears} 年${hasMultiDivYr ? "（含一年多次派息）" : ""}`] : null,
    dpsCagr5y != null && Number.isFinite(dpsCagr5y) ? ["5年分红复合增速", formatPercent(dpsCagr5y)] : null,
    ["分红所属年度", historical ? `${historical.year}年` : null],
    ["每股分红（税前）", dividendText],
    ["股息率计算报价", historical ? money(historical.price, "¥") : null],
    ["股息率报价日期", historical?.priceAsOf],
    ["分红数据来源", historical?.dividendSource],
    ["股息率报价来源", historical?.priceSource],
    !isBank && hasNumber(cleanOcf) ? ["经营现金流", formatLarge(cleanOcf)] : null,
    !isBank && hasNumber(cleanFcf) ? ["自由现金流", formatLarge(cleanFcf)] : null,
    !isBank && hasNumber(cleanFcfMargin) ? ["自由现金流率", formatPercent(cleanFcfMargin)] : null,
    !isBank && hasNumber(cleanCc) ? ["现金利润比", `${Number(cleanCc).toFixed(2)}倍`] : null,
    ["营收", hasNumber(financials.revenue) ? formatLarge(financials.revenue) : null],
    ["营收增长", hasNumber(financials.revenueGrowth) ? formatPercent(financials.revenueGrowth) : null],
    ["净利润", hasNumber(financials.netProfit) ? formatLarge(financials.netProfit) : null],
    ["净利润增长", hasNumber(financials.netProfitGrowth) ? formatPercent(financials.netProfitGrowth) : null],
    ["净资产收益率", hasNumber(financials.roe) ? formatPercent(financials.roe) : null],
    ["资料来源", raw.priceSource || raw.source],
  ]);
  base.analysis = [
    { title: "计算口径", body: historical ? `${historical.year}年度税前分红 ÷ ${historical.priceAsOf} 报价` : "资料不全，暂不计算历史股息率" },
    isBank
      ? { title: "盈利口径", body: `归母净利 ${formatLarge(financials.netProfit)} · 净资产收益率 ${formatPercent(financials.roe)}` }
      : { title: "现金流", body: `经营 ${formatLarge(cleanOcf)} · 自由 ${formatLarge(cleanFcf)}` },
  ].filter(Boolean);
  base.actions = [];
  base.riskItems = buildAShareRiskItems(raw, financials);
  base.risk = base.riskItems.map((entry) => `${entry.title}：${entry.body}`).join(" ");
  base.sourceNote = `${raw.priceSource || raw.source || "公开行情"} · ${financials.source || "公开财务资料"}`;
  // 借鉴息记与 Stock Events：仅在具备真实历史分红与对应股价时提供按股数与成本视角纯算对照，不回退旧估算字段。
  const impliedPlan = snapshot && snapshot.actionsFresh !== false ? yieldImpliedPlan(raw) : null;
  const addPriceCandidate = impliedPlan && hasNumber(impliedPlan.addPrice) && Number(impliedPlan.addPrice) > 0
    ? Number(impliedPlan.addPrice)
    : null;
  base.dividendCalc = historical && hasNumber(historical.dividendPerShare) && hasNumber(historical.price)
    ? {
        year: historical.year,
        dps: Number(historical.dividendPerShare),
        price: Number(historical.price),
        addPrice: addPriceCandidate,
        priceAsOf: historical.priceAsOf,
        yieldPercent: Number(historical.yieldPercent),
      }
    : null;
}

function buildGuruStockView(base, item, snapshot) {
  const raw = item.raw || {};
  const sym = String(raw.symbol || item.code || item.id || "").toUpperCase();
  const srcMkt = raw.sourceMarket || (/\.HK$/i.test(sym) ? "hk" : (/\.(SH|SZ)$/i.test(sym) ? "a" : "us"));
  const pfx = raw.currencyPrefix || (raw.currency === "HKD" || srcMkt === "hk" ? "HK$" : (raw.currency === "CNY" || srcMkt === "a" ? "¥" : "$"));
  const mktLabel = srcMkt === "hk" ? "港股" : (srcMkt === "a" ? "A股" : "美股");
  const price = hasNumber(raw.price) ? Number(raw.price) : null;
  const fmtPx = (v) => (hasNumber(v) ? `${pfx}${Number(v).toFixed(2)}` : "暂缺");
  const closes = (Array.isArray(raw.history) && raw.history.length ? raw.history : (Array.isArray(raw.klines) ? raw.klines.map((b) => Number(b && b[3])) : []))
    .map((v) => Number(v && typeof v === "object" ? v.close : v))
    .filter((v) => Number.isFinite(v) && v > 0);
  const range = historyStats(closes);
  const hi52 = hasNumber(raw.high52w) ? Number(raw.high52w) : (range ? range.high : null);
  const lo52 = hasNumber(raw.low52w) ? Number(raw.low52w) : (range ? range.low : null);
  const pos52 = (price != null && hi52 != null && lo52 != null && hi52 > lo52)
    ? Math.max(0, Math.min(100, Math.round(((price - lo52) / (hi52 - lo52)) * 100)))
    : null;
  const holders = findAllGuruHolders(snapshot, sym, item.name || raw.name);

  base.title = item.name || raw.name || sym;
  base.code = sym;
  base.badge = `${mktLabel} · 机构重仓`;
  base.score = "";
  base.answer = [
    price != null ? `最新参考价 ${fmtPx(price)}` : null,
    hasNumber(raw.changePercent) ? `报价日 ${formatPercent(raw.changePercent)}` : null,
    holders.length ? `已被 ${holders.length} 家追踪机构公开重仓持有` : "公开追踪机构重仓标的",
  ].filter(Boolean).join(" · ");

  base.metrics = compactFacts([
    ["最新报价", fmtPx(price)],
    ["报价日涨跌", hasNumber(raw.changePercent) ? formatPercent(raw.changePercent) : null],
    ["交易市场", mktLabel],
    ["追踪持仓机构", holders.length ? `${holders.length} 家` : "公开跟踪"],
    lo52 != null ? ["区间最低", fmtPx(lo52)] : null,
    hi52 != null ? ["区间最高", fmtPx(hi52)] : null,
    ["数据日期", fmtMarketDate(raw.asOf, srcMkt)],
  ], 10);
  base.highlights = [
    { label: "报价", value: fmtPx(price) },
    { label: "涨跌", value: hasNumber(raw.changePercent) ? formatPercent(raw.changePercent) : "—" },
    { label: "持仓机构", value: holders.length ? `${holders.length}家` : "跟踪中" },
    { label: "市场", value: mktLabel },
  ];
  base.holdings = holders;

  const guruWeightBars = holders.length
    ? barVisual(
        holders.slice(0, 8).map((h) => ({
          label: h.shortName,
          value: h.weight != null ? h.weight : 1,
          valueText: `${h.weightText}${h.changeLabel ? ` · ${h.changeLabel}` : ""}`,
        })),
        "多家机构持仓占比对照",
        { hint: "展示各家机构最新公开报告披露的组合占比（披露存在滞后）。" },
      )
    : null;
  const lineChart = range
    ? priceVisual(closes, `近 ${range.count} 个交易日收盘走势`, fmtPx, fmtMarketDate(raw.asOf, srcMkt) ? `截至 ${fmtMarketDate(raw.asOf, srcMkt)}` : "", "区间涨跌")
    : null;
  const posGauge = (pos52 != null && lo52 != null && hi52 != null)
    ? withChartMeta({
        kind: "gauge",
        title: "区间高低位置表盘",
        src: gaugeSvg(pos52, { mode: "price" }),
        badgeMain: `${pos52}% 分位`,
        lowLabel: `低 ${fmtPx(lo52)}`,
        midLabel: range ? `中位 ${fmtPx(range.median)}` : "",
        highLabel: `高 ${fmtPx(hi52)}`,
      })
    : null;

  const guruSnowflake = buildGuruQuoteSnowflake({
    raw,
    investors: Array.isArray(snapshot && snapshot.investors) ? snapshot.investors : [],
  });
  base.snowflake = guruSnowflake;
  base.hasPentagon = Boolean(guruSnowflake);

  base.overviewCharts = [guruSnowflake, guruWeightBars || posGauge || lineChart].filter(Boolean).slice(0, 2);
  base.trendCharts = [lineChart, posGauge].filter(Boolean);
  base.evidenceCharts = [guruWeightBars, metricTilesVisual(base.metrics.slice(0, 4), "核心报价与持仓概览")].filter(Boolean);
  base.facts = compactFacts([
    ["标的名称", base.title],
    ["交易代码", sym],
    ["交易市场", mktLabel],
    ["计价币种", (raw.currency === "HKD" || srcMkt === "hk") ? "港元(HKD)" : ((raw.currency === "CNY" || srcMkt === "a") ? "人民币(CNY)" : "美元(USD)")],
    ["最新报价", fmtPx(price)],
    ["昨收参考", hasNumber(raw.previousClose) ? fmtPx(raw.previousClose) : null],
    ["区间最低", lo52 != null ? fmtPx(lo52) : null],
    ["区间最高", hi52 != null ? fmtPx(hi52) : null],
    ["数据日期", fmtMarketDate(raw.asOf, srcMkt)],
  ], 12);
  base.analysis = [
    { title: "多机构共识", body: holders.length ? `【望岳研究归纳】共 ${holders.length} 家顶级机构重仓：${holders.slice(0, 4).map((h) => `${h.shortName}(${h.weightText})`).join("、")}` : "【望岳研究归纳】公开机构重点关注蓝筹标的。" },
    { title: "跟随边界", body: "机构季报与月报存在滞后，结合自身仓位与估值独立判断，不盲目照抄。" },
  ];
  base.actions = [];
  base.riskItems = [
    { title: "披露滞后风险", body: "机构公开持仓报告存在数周至一季度滞后，期间可能已调仓。" },
    { title: "波动与汇率风险", body: "权益资产净值存在波动，跨境标的还需留意汇率变化。" },
  ];
  base.risk = base.riskItems.map((entry) => `${entry.title}：${entry.body}`).join(" ");
  base.sourceNote = `公开行情与机构定期披露 · ${fmtMarketDate(raw.asOf, srcMkt) || "最新批次"}`;
}

function buildGuruView(base, item, snapshot) {
  const raw = item.raw || {};
  if (raw.overlap && Array.isArray(raw.overlap.holders)) {
    const ov = raw.overlap;
    const sym = String(ov.symbol || item.code || "").trim().toUpperCase();
    const zhName = tickerShortZh(sym, ov.name) || ov.name || sym;
    const holders = ov.holders.map((h) => {
      const wNum = Number(String(h.weight || "").replace(/[^\d.-]/g, ""));
      return {
        investorId: h.id || "",
        name: h.name || h.id,
        shortName: String(h.name || h.id).split("/")[0].trim(),
        market: h.market || "",
        weightNum: Number.isFinite(wNum) && wNum > 0 ? wNum : null,
        weightPctText: Number.isFinite(wNum) && wNum > 0 ? `${wNum.toFixed(1)}%` : (h.weight || "—"),
        value: `${h.market ? `${h.market} · ` : ""}仓位 ${h.weight || "—"}`,
        linkMarket: h.id ? "guru" : "",
        linkId: h.id || "",
      };
    }).sort((a, b) => (b.weightNum ?? -1) - (a.weightNum ?? -1));
    const topW = Math.max(10, ...holders.map((h) => h.weightNum || 0));
    const enrichedHoldings = holders.map((h) => ({
      ...h,
      code: h.market || "",
      weightBar: h.weightNum != null ? Math.max(10, Math.min(100, Math.round((h.weightNum / topW) * 100))) : 24,
      holdMoneyText: "",
      moveBadge: "",
      moveTone: "flat",
    }));
    const stockLink = resolveDetailStockLink(snapshot, sym, zhName);
    const quoteHit = findGuruQuote(snapshot, sym, zhName);
    const livePxText = quoteHit && quoteHit.quote && Number.isFinite(Number(quoteHit.quote.price))
      ? `${quoteHit.quote.currency === "HKD" ? "HK$" : (quoteHit.quote.currency === "CNY" ? "¥" : "$")}${Number(quoteHit.quote.price).toFixed(2)}`
      : "";

    base.title = zhName;
    base.code = sym;
    base.badge = `${holders.length} 家机构共同重仓`;
    base.score = `${holders.length} 家重叠`;
    base.rank = "";
    base.answer = `${holders.length} 家追踪机构同时重仓 ${zhName}${livePxText ? `（最新价 ${livePxText}）` : ""}：${holders.slice(0, 4).map((h) => `${h.shortName} ${h.weightPctText}`).join("、")}。`;
    base.metrics = compactFacts([
      ["共同持有机构", `${holders.length} 家`],
      ["最高单家占比", holders[0] ? `${holders[0].shortName} ${holders[0].weightPctText}` : null],
      livePxText ? ["最新参考价", livePxText] : null,
      ["标的代码", sym],
    ], 8);
    base.highlights = [
      { label: "重叠机构", value: `${holders.length}家` },
      { label: "最高仓位", value: holders[0] ? holders[0].weightPctText : "—" },
      ...(livePxText ? [{ label: "参考价", value: livePxText }] : []),
    ];
    base.holdings = enrichedHoldings;
    base.overviewHoldings = enrichedHoldings.slice(0, 6);
    base.hasLinkedHoldings = enrichedHoldings.some((h) => Boolean(h.linkId));
    base.soldList = [];

    const overlapBars = barVisual(
      holders.map((h) => ({
        label: h.shortName.slice(0, 7),
        value: h.weightNum != null ? h.weightNum : 1,
        valueText: h.weightPctText,
      })),
      "多机构持仓占比对比",
      { hint: "展示各家追踪机构最新公开报告披露的组合占比（点击下方机构可查看完整持仓）。" },
    );
    const validForDonut = holders.filter((h) => h.weightNum != null && h.weightNum > 0);
    const overlapDonut = validForDonut.length >= 2
      ? withChartMeta({
          kind: "donut",
          title: "共同重仓机构权重分布",
          src: donutSvg(validForDonut.map((h, idx) => ({ value: h.weightNum, color: PALETTE[idx % PALETTE.length] }))),
          centerMain: `${holders.length}家`,
          centerSub: "共同持有",
          legend: validForDonut.map((h, idx) => ({
            label: h.shortName.slice(0, 7),
            value: h.weightNum,
            pctText: h.weightPctText,
            color: PALETTE[idx % PALETTE.length],
          })),
        })
      : null;

    base.overviewCharts = [overlapBars || overlapDonut].filter(Boolean);
    base.holdingsCharts = [overlapBars, overlapDonut].filter(Boolean);
    base.evidenceCharts = [
      overlapBars,
      metricTilesVisual([
        ["重叠机构数", `${holders.length}家`],
        ["涉及市场", [...new Set(holders.map((h) => h.market).filter(Boolean))].join(" / ") || "多市场"],
        ...(livePxText ? [["最新参考价", livePxText]] : []),
        ...(stockLink.linkId ? [["个股行情", "可查看完整K线"]] : []),
      ], "重叠持仓摘要"),
    ].filter(Boolean);
    base.facts = compactFacts([
      ["标的名称", zhName],
      ["标的代码", sym],
      ["共同持有家数", `${holders.length} 家`],
      ...holders.map((h) => [h.shortName, `${h.weightPctText}${h.market ? `（${h.market}）` : ""}`]),
    ], 14);
    base.analysis = [
      { title: "为什么值得对照", body: `【望岳研究归纳】不同风格机构交叉重仓同一家公司，通常意味着其商业模式与现金流受到多方认可。` },
      { title: "跟随边界", body: "应该避免机械抄作业：各家机构买入成本、持仓周期与对冲头寸不同，披露均存在滞后。" },
    ];
    base.actions = [];
    base.riskItems = [
      { title: "披露滞后", body: "公开持仓为季度或月度历史快照，不代表当前实时仓位。" },
      { title: "不含做空对冲", body: "公开申报不含空头与衍生品对冲头寸。" },
    ];
    base.risk = base.riskItems.map((entry) => `${entry.title}：${entry.body}`).join(" ");
    base.pageHelp = "";
    base.sourceNote = "公开事实整理 · 各机构最新季度持仓报告及定期报告";
    return;
  }
  const profile = raw.profile || {};
  const annual = annualRank(profile);
  const holdings = raw.holdings || [];
  const sold = raw.sold || [];
  // 13F 有真正的披露日；港股/A 股这六只基金只有月报、半年报、季报的报告期，
  // answers.js 把报告期一并塞进了 filingDate（「2026-05-29 月报」），Date.parse
  // 直接 NaN，于是「滞后」这一格和「披露滞后」这一行对它们永远是「待核」。
  // 先把日期从字符串里取出来；两者口径不同，不能混成一个词——有披露日就说披露
  // 滞后，只有报告期就说报告期距今；连日期都取不到（「2026年一季报」）才留空。
  const filingDate = raw.filingDate || "";
  const filingDay = (String(filingDate).match(/\d{4}-\d{2}-\d{2}/) || [])[0] || "";
  const filingTime = Date.parse(filingDay);
  const lagDays = Number.isNaN(filingTime)
    ? null
    : Math.max(0, Math.round((Date.now() - filingTime) / (24 * 60 * 60 * 1000)));
  // 「披露滞后 45天」是行话；说成「持仓公布 45天前」。基金月报没有公布日，只有报告期。
  const lagLabel = raw.isLive ? "持仓公布" : "报告截至";
  const lagText = lagDays == null ? null : (lagDays === 0 ? "今天" : `${lagDays}天前`);
  // 港股三只基金的持仓标注是「月报持有」，以前的反向判断会把它当成一次仓位
  // 变化，于是详情页写「本期 3 项仓位变化」——月报根本没说有变化。
  const changed = holdings.filter(isPositionChange);

  const perfFallback = (raw.performance && hasNumber(raw.performance.annualized))
    ? `${Number(raw.performance.annualized).toFixed(1)}% 年化`
    : "";
  const effectivePerfValue = profile.performanceValue || perfFallback;
  base.title = profile.name || base.title;
  base.code = profile.org || base.code;
  base.badge = effectivePerfValue || profile.marketLabel || base.badge;
  base.score = effectivePerfValue || "业绩待核";
  // 「1/9」会被看成一月九日。
  const rankText = annual ? `${annual.count}家中第${annual.rank}` : "";
  base.rank = rankText;
  // 「先看答案」原本只填 profile.marketLabel，渲染出来就是孤零零一个「美股」——
  // 既不是答案，也不是新信息（市场在关键数据里已经单独占了一格）。改成这期 13F
  // 到底说了什么：报告期、第一大持仓、本期有多少项仓位变化，全部取自已算好的字段。
  const topHolding = holdings
    .filter((row) => row && row.ticker)
    .reduce((best, row) => (best && Number(best.weight) >= Number(row.weight) ? best : row), null);
  // 港股/A 股基金的 reportDate 本身就带文体（「2026-05-29 月报」），后面再缀一个
  // 「报告期」就成了「月报 报告期」。前缀式两种写法都读得通。
  base.answer = [
    (raw.reportDate || profile.report) ? `报告期 ${raw.reportDate || profile.report}` : null,
    topHolding
      ? `第一大持仓 ${tickerZhLabel(topHolding.ticker, topHolding.issuer || topHolding.name)}${instrumentSuffix(topHolding.putCall)}${hasNumber(topHolding.weight) ? ` 占${formatNumber(topHolding.weight, "%")}` : ""}`
      : null,
    changed.length ? `本期 ${changed.length} 项仓位变化` : null,
  ].filter(Boolean).join(" · ") || profile.marketLabel || item.badge;
  base.metrics = [
    // performanceValue 自带「年化」二字，标签再写一遍就是「公开年化：13.2% 年化」。
    ["公开年化", String(effectivePerfValue || "待核").replace(/\s*年化$/u, "")],
    ["市场", profile.marketLabel || "待核"],
    ["持仓", `${holdings.length} 只`],
    // 和上面的核心数据同一口径：月报、季报没披露过退出，不能写成「0」。
    ["退出", raw.isLive ? `${sold.length} 只` : "未披露"],
    [lagLabel, lagText || "待核"],
    ["报告期", dayText(raw.reportDate || profile.report) || "待核"],
  ];
  base.highlights = [
    // 第一格原本是 profile.performanceValue，而徽章就是同一个字段，渲染出来是
    // 「年化：13.2% 年化」——同一屏印两遍，「年化」两个字还印了三遍。排名本来
    // 就是按表观年化在同组内排的，把口径写进标签，年化这一格便不必再留一次。
    { label: "年化排名", value: rankText || "暂缺" },
    { label: "持仓", value: `${holdings.length}只` },
    // 清仓数只有 13F 真正披露；月报、季报没说过，写「0」会被读成「一只都没卖」。
    { label: "清仓", value: raw.isLive ? `${sold.length}只` : "未披露" },
    { label: lagLabel, value: lagText || "暂缺" },
  ];
  base.holdings = holdings.slice(0, 10).map((holding) => {
    const shortZh = tickerShortZh(holding.ticker, holding.issuer || holding.name);
    const rawSym = String(holding.ticker || "").trim().toUpperCase();
    const label = shortZh && rawSym && /^[A-Z]{1,5}(\.[A-Z])?$/.test(rawSym) && shortZh.toUpperCase() !== rawSym
      ? `${shortZh}（${rawSym}）`
      : (shortZh || tickerZhLabel(holding.ticker, holding.issuer || holding.name));
    const putCallRaw = String(holding && holding.putCall || "").trim().toLowerCase();
    const isPut = putCallRaw === "put";
    const isCall = putCallRaw === "call";
    const isOption = isPut || isCall;
    const link = isOption
      ? { linkMarket: "", linkId: "" }
      : resolveDetailStockLink(snapshot, rawSym, shortZh || holding.name);
    const holdMoney = formatPortfolioMoney(holding.value, item.group === "a" ? "¥" : "$");
    const weightNum = hasNumber(holding.weight) ? Number(holding.weight) : 0;
    const rawChg = String(holding.changeLabel || "变化待核");
    const isAddOrNew = /新进|增持|加仓|\+/.test(rawChg);
    const chgTone = isAddOrNew ? "up" : (/减持|减仓|-|−/.test(rawChg) ? "down" : "flat");
    const isRealMove = chgTone !== "flat";
    return {
      name: `${label}${instrumentSuffix(holding.putCall)}`,
      shortName: `${shortZh || rawSym}${instrumentSuffix(holding.putCall)}`,
      code: rawSym,
      weightPctText: hasNumber(holding.weight) ? `${weightNum.toFixed(1)}%` : "—",
      weightBar: Math.max(8, Math.min(100, Math.round((weightNum / Math.max(20, Number(holdings[0]?.weight) || 20)) * 100))),
      holdMoneyText: holdMoney,
      moveBadge: isRealMove ? rawChg : "",
      moveTone: chgTone,
      moveText: rawChg,
      isAddOrNew,
      isPut,
      isCall,
      isOption,
      optionFlag: isPut ? "看跌期权·勿当正股" : (isCall ? "看涨期权·含杠杆" : ""),
      optionTone: isPut ? "put" : (isCall ? "call" : ""),
      value: `${holdMoney ? `${holdMoney} · ` : ""}${formatNumber(holding.weight, "%")} · ${rawChg}`,
      ...link,
    };
  });
  base.overviewHoldings = base.holdings;
  base.guruAddedHoldings = base.holdings.filter((h) => h.isAddOrNew);
  base.guruHoldingsCounts = {
    all: base.holdings.length,
    added: base.guruAddedHoldings.length,
  };
  const putCount = base.holdings.filter((h) => h.isPut).length;
  const callCount = base.holdings.filter((h) => h.isCall).length;
  base.guruOptionWarn = putCount > 0
    ? `含 ${putCount} 项看跌期权${callCount > 0 ? `、${callCount} 项看涨期权` : ""} · 美股季报按名义市值申报，勿当正股照抄`
    : (callCount > 0 ? `含 ${callCount} 项看涨期权 · 期权含时间损耗与杠杆，勿按正股仓位照抄` : "");
  base.guruAddedEmptyTip = !raw.isLive && item.group === "hk"
    ? "基金月报仅披露期末十大重仓，不含单季加减仓明细"
    : "本季公开重仓以稳健持有或减持为主，无新进/加仓标的";
  base.hasLinkedHoldings = base.holdings.some((h) => Boolean(h.linkId));

  // 私行深海蓝名人持仓 Hero 卡：机构+季度 + 1行风格 + 规模/持仓数 + 前5集中度环 + 2列真实收益率板
  const guruId = String(item.id || raw.id || "").trim();
  const perf = (raw.performance && typeof raw.performance === "object") ? raw.performance : {};
  const isPausedGuru = guruId === "burry" || perf.kind === "historical_only";
  const latestHist = Array.isArray(raw.history) && raw.history.length ? raw.history[0] : null;
  const pValNum = hasNumber(raw.portfolioValue) && Number(raw.portfolioValue) > 0
    ? Number(raw.portfolioValue)
    : (latestHist && hasNumber(latestHist.portfolioValue) ? Number(latestHist.portfolioValue) : null);
  const pValText = pValNum != null ? formatPortfolioMoney(pValNum, item.group === "a" ? "¥" : "$") : "";
  const repTotalNum = Number(raw.positionCoverage && raw.positionCoverage.reportedHoldings) || holdings.length;
  const top5Arr = holdings.slice(0, 5).filter((h) => hasNumber(h && h.weight) && Number(h.weight) > 0);
  const top5PctSum = top5Arr.reduce((s, h) => s + Number(h.weight), 0);
  const top5RingPct = Math.min(100, Math.max(0, top5PctSum));
  const top5RingSrc = top5RingPct > 0
    ? donutSvg([
        { value: top5RingPct, color: "#E0B879" },
        { value: Math.max(0.5, 100 - top5RingPct), color: "rgba(255,255,255,0.16)" },
      ], { size: 140, strokeWidth: 18, trackColor: "rgba(255,255,255,0.10)", innerFill: "none" })
    : "";

  // 左列：历史年化（取自 smart-money.js，缺省时仅用已核验复权实算；绝不为 dalio/leopold/lilu 编造）
  let annValue = "未公开";
  let annTone = "muted";
  let annSub = guruId === "leopold" ? "2024新设" : (guruId === "dalio" ? "宏观对冲多资产" : "无公开长期净值");
  let annSubTone = "normal";
  if (profile.performanceValue) {
    annValue = String(profile.performanceValue).replace(/\s*年化$/u, "").trim();
    annTone = "gold";
    if (guruId === "wood") {
      annSub = hasNumber(perf.return5y)
        ? `近5年 ${Number(perf.return5y) >= 0 ? "+" : ""}${Number(perf.return5y).toFixed(1)}%`
        : "近5年波动偏大";
      annSubTone = "warn";
    } else if (profile.performanceDetail) {
      const cleaned = String(profile.performanceDetail)
        .replace(/^Duquesne Capital\s*·\s*/i, "")
        .replace(/（[^）]*）/g, "")
        .trim();
      const parts = cleaned.split("·").map((s) => s.trim()).filter(Boolean);
      const bestSeg = parts[0] || cleaned;
      annSub = bestSeg.length > 16 ? `${bestSeg.slice(0, 15)}…` : bestSeg;
    } else {
      annSub = "长期公开业绩";
    }
  } else if (hasNumber(perf.annualized)) {
    annValue = `${Number(perf.annualized).toFixed(1)}%`;
    annTone = "gold";
    annSub = perf.basisTag || "公开复权实算";
  } else if (guruId === "leopold") {
    annValue = "暂无";
  }

  // 右列：近1年参考（取自 investor.performance.return1y；burry/dalio/leopold 绝不编造数字）
  let ret1yValue = "暂未披露";
  let ret1yTone = "muted";
  let ret1ySub = "无公开近1年数据";
  if (hasNumber(perf.return1y)) {
    const r1 = Number(perf.return1y);
    ret1yValue = `${r1 >= 0 ? "+" : ""}${r1.toFixed(1)}%`;
    ret1yTone = r1 > 0.05 ? "up" : (r1 < -0.05 ? "down" : "flat");
    ret1ySub = perf.basisTag || "公开口径参考";
  } else if (guruId === "burry") {
    ret1yValue = "已停更";
    ret1ySub = "末期含期权不简算";
  } else if (guruId === "dalio") {
    ret1yValue = "宏观对冲";
    ret1ySub = "季报仅含美股多头";
  } else if (guruId === "leopold") {
    ret1yValue = "2024新设";
    ret1ySub = "60%+为期权合约";
  } else if (perf.basisTag) {
    ret1yValue = perf.basisTag;
    ret1ySub = "不适用单季简算";
  }

  const mktBadgeShort = item.group === "hk" ? "港股" : (item.group === "a" ? "A股" : "美股");
  base.guruHero = {
    id: guruId,
    marketBadge: mktBadgeShort,
    firmName: profile.org || "",
    guruName: profile.name || base.title,
    quarterText: formatGuruQuarter(raw.reportDate, profile.report, raw.isLive, item.group, isPausedGuru),
    tagline: GURU_STYLE_TAGLINES[guruId] || trimTakeaway(profile.why, 22, "公开定期报告可核验重仓样本"),
    aumText: pValText ? `规模 ${pValText}` : "",
    countText: `共 ${repTotalNum} 只`,
    top5Text: top5PctSum > 0 ? `${Math.round(top5PctSum)}%` : "—",
    top5RingSrc,
    hasRing: Boolean(top5RingSrc),
    yieldBoard: {
      annValue,
      annTone,
      annSub: plainGuruCopy(annSub),
      annSubTone,
      ret1yValue,
      ret1yTone,
      ret1ySub: plainGuruCopy(ret1ySub),
      basisNote: plainGuruCopy(perf.basisNote || profile.performanceBasis || "公开定期报告与历史业绩整理，仅供参考"),
    },
  };
  base.soldList = (Array.isArray(sold) ? sold : []).slice(0, 8).map((s, idx) => {
    const shortZh = tickerShortZh(s.ticker, s.issuer || s.name);
    const rawSym = String(s.ticker || "").trim().toUpperCase();
    const label = shortZh && rawSym && /^[A-Z]{1,5}(\.[A-Z])?$/.test(rawSym) && shortZh.toUpperCase() !== rawSym
      ? `${shortZh}（${rawSym}）`
      : (shortZh || tickerZhLabel(s.ticker, s.issuer || s.name));
    const link = s && s.putCall
      ? { linkMarket: "", linkId: "" }
      : resolveDetailStockLink(snapshot, rawSym, shortZh || s.name);
    return {
      key: `sold-${idx}-${rawSym}`,
      name: `${label}${instrumentSuffix(s.putCall)}`,
      shortName: `${shortZh || rawSym}${instrumentSuffix(s.putCall)}`,
      code: rawSym,
      ...link,
    };
  });

  // 图表标签空间有限：有中文名只写中文名，期权缀「看涨/看跌」两个字，不写 PUT/CALL。
  // 个别 13F 行没有代码只有发行人全名（「CHUBB LIMITED」），对不上中文名时只取首词。
  const chartTicker = (holding) => {
    const raw = String(holding.ticker || "");
    const zh = tickerShortZh(raw, holding.issuer || holding.name);
    const ticker = zh !== raw ? zh : (/\s/.test(raw) && raw.length > 6 ? raw.split(/\s+/)[0] : raw);
    const mark = String(holding.putCall || "").trim().toLowerCase();
    if (mark === "put") return `${ticker}看跌`;
    if (mark === "call") return `${ticker}看涨`;
    return ticker;
  };

  const changeBars = barVisual(
    changed.slice(0, 6).map((holding) => ({
      label: chartTicker(holding),
      value: Number(holding.weight) || 1,
      valueText: String(holding.changeLabel || ""),
    })),
    "仓位变化",
  );

  // 「持仓」标签只放持仓构成本身；「依据」标签放摘要+滞后位置。以前靠
  // pricePattern/financePattern 两条正则去猜这 4 张图该进哪个旧标签，
  // 正则把 4 张全吃进「持仓/业绩」两档，researchCharts 兜底 slice(-2) 又把
  // 「仓位变化」重复搬进「研究」标签，同一张图显示了两遍。改成显式分组后
  // 每张图只出现一次，也不用再猜。
  let guruDonutVisual = null;
  const top5Holdings = holdings.slice(0, 5).filter((h) => hasNumber(h.weight) && Number(h.weight) > 0);
  const top5Sum = top5Holdings.reduce((s, h) => s + Number(h.weight), 0);
  if (top5Holdings.length >= 2 && top5Sum > 0) {
    const denom = Math.max(100, top5Sum);
    const segs = top5Holdings.map((h, idx) => ({
      label: chartTicker(h).slice(0, 6),
      value: Number(h.weight),
      pctText: `${Number(h.weight).toFixed(1)}%`,
      color: PALETTE[idx % PALETTE.length],
    }));
    if (denom - top5Sum >= 2) {
      segs.push({
        label: "其余仓位",
        value: denom - top5Sum,
        pctText: `${(denom - top5Sum).toFixed(1)}%`,
        color: "#cbd5e1",
      });
    }
    guruDonutVisual = withChartMeta({
      kind: "donut",
      title: "重仓仓位构成",
      src: donutSvg(segs),
      centerMain: `${top5Sum.toFixed(0)}%`,
      centerSub: `前${top5Holdings.length}重仓`,
      legend: segs,
    });
  }

  base.holdingsCharts = [
    guruDonutVisual,
    barVisual(holdings.slice(0, 8).map((holding) => ({
      label: chartTicker(holding),
      value: holding.weight,
      valueText: hasNumber(holding.weight) ? `${Number(holding.weight).toFixed(1)}%` : "—",
    })), "持仓权重"),
    changeBars,
  ].filter(Boolean);
  base.overviewCharts = [];
  base.evidenceCharts = [
    // 这里原来把表观年化 ×3 截到 100 当成分数画进 0–100 刻度条，格子里还写着
    // 「研究分 23」——聪明人持仓根本没有研究分，这个 3 倍也没有任何口径依据。
    // 同组年化名次已经在核心数据里，下面几张图又全是真实披露，直接去掉。
    metricTilesVisual([
      ["持仓", `${holdings.length}只`],
      ["清仓", raw.isLive ? `${sold.length}只` : "未披露"],
      [lagLabel, lagText],
      ["有仓位变化", `${changed.length}只`],
    ].filter((row) => row[1]), "本期摘要"),
    // 原来还有一条 0–180 天的「披露滞后位置」刻度条：180 是随手定的上限，
    // 条上的位置不对应任何东西，上面一格已经写了「xx天前」，撤掉。
  ].filter(Boolean);

  base.facts = compactFacts([
    ["机构", profile.name || item.name],
    ["市场", profile.marketLabel],
    ["公开年化", profile.performanceValue],
    ["业绩区间", profile.performanceDetail],
    ["持仓报告", raw.reportDate || profile.report],
    ["披露日期", dayText(filingDate)],
    [lagLabel, lagText],
    ["资料来源", sourceName(raw.source) || "美国证监会持仓申报"],
  ], 12);
  // 报告期/披露日/滞后天数已经在「资料」tab 的 facts 表里各出现过一次，
  // 「只含多头」在风险卡里单独有一条，这里不重复。
  base.analysis = [
    { title: "为什么看它", body: `【望岳研究归纳】${trimTakeaway(profile.why, 26, "公开业绩与持仓可对照学习")}` },
    { title: "怎么学", body: `【望岳研究归纳】${trimTakeaway(profile.how, 26, "学框架，不照抄持仓")}` },
    { title: "跟随边界", body: "应该避免照抄滞后仓位，公开披露不含空头" },
  ];
  base.actions = [];
  base.riskItems = [
    {
      title: "披露滞后",
      body: lagDays == null ? "公开持仓非实时仓位。" : `公布于 ${lagDays} 天前，期间或已调仓。`,
    },
    {
      title: "不含做空对冲",
      body: "公开申报不含空头与衍生品对冲头寸。",
    },
  ];
  base.risk = base.riskItems.map((entry) => `${entry.title}：${entry.body}`).join(" ");
  base.pageHelp = "";
  base.sourceNote = `${sourceName(raw.source || profile.sourceName) || "公开报告"} · ${filingDate || profile.report || "披露待核"}`;
}

function goldCloseVisual(series, label, decimals, currency) {
  const rows = series.rows;
  if (rows.length < 2) return null;
  return priceVisual(rows.map((row) => row.close), `${label}收盘走势`,
    (value) => `${currency}${Number(value).toFixed(decimals)}`,
    `${rows[0].date} 至 ${rows[rows.length - 1].date} · ${series.source}`);
}

function buildGoldView(base, item, snapshot) {
  const gold = item.raw || {};
  const answer = gold.answer || {};
  const freshGold = (!snapshot || snapshot.actionsFresh !== false) && gold.actionsFresh !== false;
  const plan = goldPlanView(freshGold ? answer.pricePlan : null);
  const international = gold.quotes?.international || {};
  const domestic = domesticGoldClose(gold) || {};
  const etf = gold.quotes?.etf || {};
  const etf518 = gold.quotes?.etf518880 || {};
  const silver = gold.quotes?.silver || {};
  const usdCny = gold.quotes?.usdCny || {};
  // 涨跌不用引擎单独给的 returns（它和快照里的日线对不上，首页算出 -7.4%、这里写 -6.6%），
  // 只从历史日线算涨跌；独立报价保留自身日期，不覆盖收盘。
  const internationalHistory = historicalGoldSeries(gold, "international");
  const domesticHistory = historicalGoldSeries(gold, "domestic");
  const intlSeries = internationalHistory.rows;
  const cnySeries = domesticHistory.rows;
  const returns = {
    day20: recentChange(intlSeries, 20),
    day60: recentChange(intlSeries, 60),
    day180: recentChange(intlSeries, 180),
  };
  // 一位小数，跟首页、栏目页同一个写法；-7.45% 和 -7.4% 并排出现会被当成两个数。
  const pct = (value) => (hasNumber(value) ? `${Number(value) >= 0 ? "+" : ""}${Number(value).toFixed(1)}%` : "暂缺");
  const scoreBundle = answer.scores || {};
  const internationalScore = Number(scoreBundle.international?.score ?? answer.internationalScore);
  const domesticScore = Number(scoreBundle.domestic?.score ?? answer.domesticScore);
  const internationalRange = historyStats(intlSeries.map((entry) => entry.close));
  const domesticRange = historyStats(cnySeries.map((entry) => entry.close));
  const rangeText = (range, currency) => range ? `${Number(range.low).toFixed(1)}–${Number(range.high).toFixed(1)} ${currency}` : "待核验";
  const buyIntl = compactRangeText(plan.internationalWatch, 0);
  const sellIntl = compactRangeText(plan.internationalUpper, 0);
  const riskIntl = compactRangeText(plan.internationalRisk, 0);
  const buyCny = compactRangeText(plan.domesticWatch, 1);
  const sellCny = compactRangeText(plan.domesticUpper, 1);
  const riskCny = compactRangeText(plan.domesticRisk, 1);
  const action = "历史走势参考";

  // 标题是这一页说的东西（黄金），不是一个问句——「现在怎么做」当标题，读者会等下面给答案。
  base.title = gold.view === "plan" ? "黄金历史对照" : "黄金";
  // 列表条目的 code 是「黄金 / 观察区」，跟在标题后面就成了「黄金 黄金」。
  // code 还是记录页存档的键，不能清空，只在页头不显示。
  base.hideCode = true;
  base.badge = action;
  // 「先看答案」原本直接用 item.one，而它那一行六项里有五项就是正上方结论条和
  // 四格核心数据的原样重排（继续观察／国际金 4473／人民币金 938／两个观察分），
  // 真正新的只有位置一项。列表页没有那四格，item.one 保持不动，只在详情
  // 页换成同屏还没说过的位置与动能。
  // 「半年位 18%」是上游百分位，读者不知道 18% 是什么的 18%；换成离近180日
  // 最低价还有多远，和「价格」tab 位置条用的是同一组最高最低。
  const aboveLow = internationalRange && hasNumber(international.price) && internationalRange.low > 0
    ? ((Number(international.price) - internationalRange.low) / internationalRange.low) * 100
    : null;
  const aboveLowLabel = "国际金报价较区间最低收盘价";
  base.answer = [
    intlSeries.length ? `国际金收盘至 ${intlSeries[intlSeries.length - 1].date}` : null,
    cnySeries.length ? `人民币金收盘至 ${cnySeries[cnySeries.length - 1].date}` : null,
  ].filter(Boolean).join(" · ") || "收盘资料待核验";
  base.metrics = compactFacts([
    ["样本判断", action],
    ["国际观察分", Number.isFinite(internationalScore) ? `${internationalScore}` : null],
    ["人民币观察分", Number.isFinite(domesticScore) ? `${domesticScore}` : null],
    ["国际金", hasNumber(international.price) ? `$${Math.round(Number(international.price)).toLocaleString("en-US")}/盎司` : null],
    ["人民币金收盘", hasNumber(domestic.price) ? `¥${Number(domestic.price).toFixed(2)}/克` : null],
    [aboveLowLabel, aboveLow != null ? pct(aboveLow) : null],
    hasNumber(etf518.price) ? ["黄金ETF(518880)", `¥${Number(etf518.price).toFixed(3)}`] : null,
    ["美股黄金ETF(GLD)", hasNumber(etf.price) ? `$${Number(etf.price).toFixed(1)}` : null],
    hasNumber(silver.price) && Number(silver.price) > 0 && hasNumber(international.price)
      ? ["金银比", `${(Number(international.price) / Number(silver.price)).toFixed(1)}倍`]
      : null,
    ["美元兑人民币", hasNumber(usdCny.price) ? `${Number(usdCny.price).toFixed(2)}` : null],
    ["近20个交易日涨跌", hasNumber(returns.day20) ? pct(returns.day20) : null],
    ["近60个交易日涨跌", hasNumber(returns.day60) ? pct(returns.day60) : null],
    buyCny ? ["沪金低吸参考", `¥${buyCny}/克`] : (buyIntl ? ["国际金低吸参考", `$${buyIntl}/盎司`] : null),
    sellCny ? ["沪金偏贵参考", `¥${sellCny}/克`] : (sellIntl ? ["国际金偏贵参考", `$${sellIntl}/盎司`] : null),
    riskCny ? ["沪金风险参考", `¥${riskCny}/克`] : (riskIntl ? ["国际金风险参考", `$${riskIntl}/盎司`] : null),
  ], 14);
  base.highlights = [
    // 这两个价一个是美元/盎司、一个是元/克，差三个数量级，均带清晰单位并统一对齐主报价。
    { label: "人民币金收盘/克", value: hasNumber(domestic.price) ? `¥${Number(domestic.price).toFixed(2)}/克` : (cnySeries.length ? `¥${cnySeries[cnySeries.length - 1].close.toFixed(2)}/克` : "—") },
    { label: "国际金/盎司", value: hasNumber(international.price) ? `$${Math.round(Number(international.price)).toLocaleString("en-US")}/盎司` : (intlSeries.length ? `$${Math.round(intlSeries[intlSeries.length - 1].close).toLocaleString("en-US")}/盎司` : "—") },
  ];
  base.pageHelp = "";

  // 四口径同屏：COMEX、折算克价、上海金、黄金ETF/金银比摆在一起。
  // 周末/节假日外汇源（usdCny.asOf）可能停在周六，按交易日钳位并允许 <=4 天休市窗口容错，确保 parityTiles 永不消失。
  const domDay = toDay(domestic.asOf);
  const intlDay = fmtMarketDate(international.asOf, "us");
  const fxRawDay = toDay(usdCny.asOf);
  const fxClamped = fxRawDay && typeof clampTradingDateStr === "function"
    ? clampTradingDateStr(fxRawDay, "a")
    : fxRawDay;
  const sessionCloseEnough = (a, b) => {
    if (!a || !b) return false;
    if (a === b) return true;
    const ta = Date.parse(`${a}T00:00:00Z`);
    const tb = Date.parse(`${b}T00:00:00Z`);
    return Number.isFinite(ta) && Number.isFinite(tb) && Math.abs(ta - tb) <= 4 * 86400000;
  };
  const sameSession = Boolean(
    domDay
    && sessionCloseEnough(intlDay, domDay)
    && (sessionCloseEnough(fxClamped, domDay) || sessionCloseEnough(fxRawDay, domDay)),
  );
  const parity = sameSession
    ? goldParity({ quotes: { ...gold.quotes, domestic } })
    : null;
  const goldSilverRatioVal = hasNumber(international.price) && hasNumber(silver.price) && Number(silver.price) > 0
    ? (Number(international.price) / Number(silver.price))
    : null;
  const parityTiles = parity
    ? {
      kind: "tiles",
      title: "国内外金价与换算对照",
      stats: [
        { label: "国内对国际", value: parity.direction },
        { label: "折算克价", value: `¥${parity.parity}/克` },
        ...(goldSilverRatioVal != null
          ? [{ label: "金银比", value: `${goldSilverRatioVal.toFixed(1)}倍` }]
          : [{ label: "汇率", value: `${parity.rateText.replace("美元兑人民币 ", "")}` }]),
      ],
      items: [
        ...parity.cells.map((cell) => ({
          id: cell.id,
          label: cell.meta ? `${cell.label} · ${cell.meta}` : cell.label,
          valueText: cell.id === "intl"
            ? `$${Math.round(Number(cell.value)).toLocaleString("en-US")}/盎司`
            : `${cell.value} ${cell.unit}`,
        })),
        ...(hasNumber(etf518.price) ? [{
          id: "etf518880",
          label: `华安黄金ETF 518880${hasNumber(etf518.changePercent) ? ` · ${formatPercent(etf518.changePercent)}` : ""}`,
          valueText: `¥${Number(etf518.price).toFixed(3)}`,
        }] : []),
        ...(goldSilverRatioVal != null ? [{
          id: "gsr",
          label: "金银比（国际金÷白银）",
          valueText: `${goldSilverRatioVal.toFixed(1)} 倍`,
        }] : []),
      ],
    }
    : null;

  const formatGoldIndicator = (entry) => {
    if (!entry) return null;
    if (entry.id === "domesticPremium" && parity && hasNumber(parity.premium)) {
      const p = Number(parity.premium);
      return `${p >= 0 ? "+" : ""}${p.toFixed(2)}%`;
    }
    if (!hasNumber(entry.value)) return null;
    const v = Number(entry.value);
    const rounded = Math.abs(v) >= 100 ? v.toFixed(1) : v.toFixed(2);
    return `${rounded}${entry.unit || ""}`;
  };

  const intlHistory = intlSeries.map((entry) => entry.close);
  const turns = goldTurningViews(gold);
  const scoredGold = scoreForItem(item);
  const indicatorTiles = metricTilesVisual(
    (gold.indicators || []).slice(0, 8).map((entry) => [
      entry.label,
      formatGoldIndicator(entry),
    ]),
    "宏观指标",
  );

  // 四标签下「价格」只放走势、位置与四口径对照；「驱动」放近期变化和宏观
  // 指标；「依据」放两个观察分和买卖/风险阈值的深挖图表，跟美股/A股/港股
  // 新股/机构持仓同一套分装规则，不再靠标题正则猜归属（旧版这里用
  // setCharts 塞 10 张图再靠正则分类，超出上限的图会被无声丢弃，「驱动」
  // tab 因此空过）。
  const intlGaugePct = internationalRange && hasNumber(international.price) && internationalRange.high > internationalRange.low
    ? Math.max(0, Math.min(100, Math.round(((Number(international.price) - internationalRange.low) / (internationalRange.high - internationalRange.low)) * 100)))
    : null;
  const intlGoldGauge = intlGaugePct != null
    ? withChartMeta({
        kind: "gauge",
        title: `近${internationalRange.count}日国际金分位表盘`,
        src: gaugeSvg(intlGaugePct, { mode: "price" }),
        badgeMain: `${intlGaugePct}% 分位`,
        lowLabel: `低 $${internationalRange.low.toFixed(0)}`,
        midLabel: `中位 $${internationalRange.median.toFixed(0)}`,
        highLabel: `高 $${internationalRange.high.toFixed(0)}`,
      })
    : null;

  const macroBarRows = (gold.indicators || []).map((entry) => {
    const valStr = formatGoldIndicator(entry);
    if (!valStr) return null;
    const rawV = Number(entry.value);
    let norm = 50;
    if (entry.id === "realYield") norm = Math.max(15, Math.min(95, Math.round((rawV / 4.5) * 100)));
    else if (entry.id === "breakeven") norm = Math.max(15, Math.min(95, Math.round((rawV / 4.0) * 100)));
    else if (entry.id === "dollar") norm = Math.max(20, Math.min(95, Math.round(((rawV - 95) / 40) * 100)));
    else if (entry.id === "positioning") norm = Math.max(12, Math.min(96, Math.round(rawV * 2.2)));
    else if (entry.id === "financialConditions") norm = Math.max(15, Math.min(90, Math.round(50 + rawV * 35)));
    else if (entry.id === "domesticPremium") norm = Math.max(12, Math.min(90, Math.round(50 + (parity && hasNumber(parity.premium) ? Number(parity.premium) * 12 : 0))));
    return {
      label: entry.label,
      value: entry.id === "financialConditions" && rawV < 0 ? -norm : norm,
      valueText: valStr,
    };
  }).filter(Boolean);
  const goldMacroBars = macroBarRows.length >= 3 ? barVisual(macroBarRows, "黄金六维宏观驱动强度") : null;

  const cnyByDate = new Map(cnySeries.map((r) => [r.date, Number(r.close)]));
  const alignedIntl = [];
  const alignedCny = [];
  for (const r of intlSeries) {
    const cVal = cnyByDate.get(r.date);
    if (Number.isFinite(Number(r.close)) && Number.isFinite(cVal) && cVal > 0) {
      alignedIntl.push(Number(r.close));
      alignedCny.push(cVal);
    }
  }
  const goldDualLine = alignedIntl.length >= 10
    ? buildDualLineCompareVisual(alignedIntl, alignedCny, {
        title: `近${alignedIntl.length}个重叠交易日国内外金价对比`,
        selfName: "国际金(美元)",
        benchName: "上海金(人民币)",
      })
    : null;

  base.trendCharts = [
    goldDualLine,
    goldCloseVisual(internationalHistory, "国际金", 0, "$"),
    goldCloseVisual(domesticHistory, "人民币金", 2, "¥"),
    intlGoldGauge,
    parityTiles,
    meterVisual(intlHistory, international.price, "国际金位置", (value) => Number(value).toFixed(0)),
  ].filter(Boolean);
  base.dynamicsCharts = [
    goldMacroBars,
    solidVisual([
      hasNumber(returns.day20) ? { label: "20个交易日", value: returns.day20, valueText: pct(returns.day20) } : null,
      hasNumber(returns.day60) ? { label: "60个交易日", value: returns.day60, valueText: pct(returns.day60) } : null,
      hasNumber(returns.day180) ? { label: "180个交易日", value: returns.day180, valueText: pct(returns.day180) } : null,
    ].filter(Boolean), "区间涨跌"),
    indicatorTiles,
  ].filter(Boolean);
  const convGram = hasNumber(international.price) && hasNumber(usdCny.price) && Number(usdCny.price) > 0
    ? (Number(international.price) * Number(usdCny.price)) / 31.1034768
    : null;
  const fallbackGoldCompare = metricTilesVisual([
    ["国际纽约期金", hasNumber(international.price) ? `$${Number(international.price).toFixed(0)}/盎司` : null],
    ["按汇率折算克价", convGram != null ? `¥${convGram.toFixed(1)}/克` : null],
    ["上海金收盘", hasNumber(domestic.price) ? `¥${Number(domestic.price).toFixed(2)}/克` : null],
    ["美股黄金ETF", hasNumber(etf.price) ? `$${Number(etf.price).toFixed(1)}` : null],
  ].filter((r) => r[1]), "国内外金价对照");
  base.overviewCharts = [intlGoldGauge, parityTiles || goldDualLine].filter(Boolean).slice(0, 2);
  base.evidenceCharts = [
    scoreMeter(internationalScore, "国际金观察分", action),
    scoreMeter(domesticScore, "人民币金观察分", "国内价格"),
    metricTilesVisual([
      ["国际金观察低位", buyIntl],
      ["国际金观察上沿", sellIntl],
      ["人民币金观察低位", buyCny],
      ["人民币金观察上沿", sellCny],
      ["国际金风险", riskIntl],
      ["人民币金风险", riskCny],
    ].filter((row) => row[1]), "价格观察区"),
  ].filter(Boolean);

  const plainGoldUnit = (unit, fallback) => {
    const u = String(unit || fallback || "").trim();
    if (/USD\/oz/i.test(u)) return "美元/盎司";
    if (/CNY\/g/i.test(u)) return "元/克";
    return u;
  };
  const intlUnitLabel = plainGoldUnit(international.currency, "美元/盎司");
  const domUnitLabel = plainGoldUnit(domestic.currency, "元/克");
  base.facts = compactFacts([
    ["样本判断", action],
    ["国际金观察分", Number.isFinite(internationalScore) ? `${internationalScore}` : null],
    ["人民币金观察分", Number.isFinite(domesticScore) ? `${domesticScore}` : null],
    ["国际金价", hasNumber(international.price) ? `${Number(international.price).toFixed(1)} ${intlUnitLabel}` : null],
    ["国际金涨跌", hasNumber(international.changePercent) ? formatPercent(international.changePercent) : null],
    ["国际金截至", fmtMarketDate(international.asOf, "us")],
    ["人民币金价", hasNumber(domestic.price) ? `${Number(domestic.price).toFixed(2)} ${domUnitLabel}` : null],
    ["人民币金涨跌", hasNumber(domestic.changePercent) ? formatPercent(domestic.changePercent) : null],
    ["人民币金收盘日", dayText(domestic.asOf)],
    ["美股黄金ETF(GLD)", hasNumber(etf.price) ? `$${Number(etf.price).toFixed(2)} · ${formatPercent(etf.changePercent)}` : null],
    ["美元兑人民币", hasNumber(usdCny.price) ? `${Number(usdCny.price).toFixed(2)}` : null],
    ["国际金折算克价", parity ? `${parity.parity} 元/克` : null],
    ["上海金折溢价", parity ? `${parity.premium >= 0 ? "+" : ""}${parity.premium}%` : null],
    ["折算口径", parity ? parity.formula : null],
    ["国际金观察低位", buyIntl],
    ["国际金观察上沿", sellIntl],
    ["国际金风险下沿", riskIntl],
    ["人民币金观察低位", buyCny],
    ["人民币金观察上沿", sellCny],
    ["人民币金风险下沿", riskCny],
    ["国际金样本", internationalRange ? `${internationalRange.count}个 · ${rangeText(internationalRange, intlUnitLabel)}` : null],
    ["人民币金样本", domesticRange ? `${domesticRange.count}个 · ${rangeText(domesticRange, domUnitLabel)}` : null],
    ["历史样本区间", internationalRange ? rangeText(internationalRange, intlUnitLabel) : null],
    ...(gold.indicators || []).slice(0, 8).map((entry) => [entry.label, formatGoldIndicator(entry)]),
  ]);
  // 持有观察/观察上沿/现价这三项，「依据」tab 的「价格观察区」图表和 facts
  // 表已经各展示过一遍，这里不再拼第三份「美元金」「人民币金」句子——
  // 「两个评分」已经把两个观察分的口径说清楚了。
  base.analysis = [
    parity
      ? { title: "内外价差", body: trimTakeaway(parity.headline, 28) }
      : null,
    {
      title: "两个评分",
      body: `国际金 ${Number.isFinite(internationalScore) ? internationalScore : "待核"}分 · 人民币金 ${Number.isFinite(domesticScore) ? domesticScore : "待核"}分（满分100）`,
    },
    turns[0] ? { title: `${turns[0].label}拐点`, body: trimTakeaway(turns[0].detail, 28) } : null,
  ].filter(Boolean).slice(0, 3);
  base.actions = [];
  base.riskItems = [
    { title: "国际金风险", body: "受美债利率、美元与资金持仓波动影响。" },
    { title: "人民币金风险", body: "受汇率与上海金折溢价影响，口径勿混用。" },
    { title: "样本边界", body: "仅反映历史收录区间，不作择时指令。" },
  ];
  base.risk = base.riskItems.map((entry) => `${entry.title}：${entry.body}`).join(" ");
  base.sourceNote = (gold.sources || []).filter((source) => source.ok).map((source) => sourceName(source.name)).join(" · ") || "公开行情与宏观资料";
}

// 美股「下单参考」：参考买入价 / 跌破就卖 / 分批卖出价三档，加两个自己判断用的数。
// 三档来自引擎的 pricePlan（清洗层从 technicalPlan 挑出来的），这里只算它们离现价多远，
// 不新造价位；快照过期时 pricePlan 已被剥掉，整张卡不出现。
// 结论是「风险升高」时不给买入价——同一屏一边说先停追、一边给个买入价，读的人会问到底买不买；
// 这时另外两档只对手里已经有的人有用，标上「已持有」，免得读的人问「不买哪来的卖」。
function applyUSOrderPlan(base, item) {
  const raw = item.raw || {};
  const plan = raw.pricePlan;
  const price = Number(raw.price);
  if (!plan || !(price > 0) || !(plan.buy > 0) || !(plan.stop > 0) || !Array.isArray(plan.sell) || !plan.sell.length) return;
  const gap = (level) => {
    const pct = ((level - price) / price) * 100;
    return `${pct >= 0 ? "+" : "−"}${Math.abs(pct).toFixed(1)}%`;
  };
  const noBuy = base.strategy?.label === "风险升高";
  // 「离近60日最高差几%」跟关键风险里那句同一个算法（以最高价为底），同一屏不出两个数。
  const range = historyStats(raw.history);
  const sell = plan.sell.slice(0, 2);
  const rows = [
    noBuy
      ? { key: "buy", label: "参考买入价", value: "暂不买", note: "风险升高" }
      : { key: "buy", label: "参考买入价", value: money(plan.buy), note: gap(plan.buy) },
    { key: "stop", label: noBuy ? "已持有：跌破就卖" : "跌破就卖", value: money(plan.stop), note: gap(plan.stop) },
    {
      key: "sell",
      label: noBuy ? "已持有：分批卖出价" : "分批卖出价",
      value: sell.map((level) => money(level)).join(" / "),
      note: `+${sell.map((level) => Math.abs(((level - price) / price) * 100).toFixed(1)).join("% / +")}%`,
    },
    range && range.high > 0
      ? { key: "high", label: "离近60日最高", value: price >= range.high ? "已是最高" : `差 ${(((range.high - price) / range.high) * 100).toFixed(1)}%` }
      : null,
    plan.dailyMove > 0
      ? { key: "move", label: "一天大概涨跌", value: `约 ${money(plan.dailyMove)}`, note: `约现价的 ${((plan.dailyMove / price) * 100).toFixed(1)}%` }
      : null,
  ].filter(Boolean);
  base.orderPlan = { title: "下单参考", rows };

  // 有了买入价和跌破就卖的价，「关键风险」换成读的人下单前最想知道的：买错了亏多少。
  // 这个价挡不住财报跳空，所以写明可能亏更多，不说成「最多亏」。
  if (!noBuy) {
    const loss = plan.buy - plan.stop;
    base.riskItems = [
      {
        title: "如果买错",
        body: `按参考买入价 ${money(plan.buy)} 买、跌破 ${money(plan.stop)} 就卖，每股约亏 ${money(loss)}（${((loss / plan.buy) * 100).toFixed(1)}%）；财报前后大跌可能亏更多。`,
      },
      ...(base.riskItems || []),
    ];
  }
}

// 「资料」tab 里的官方出处。照新闻资讯页的做法：能核验的地址摆出来，点一下
// 复制走。以前这一页只有 sourceNote 一个来源"名字"，还压在风险 tab 最底下，
// 用户想核对得自己去搜——而快照里其实躺着两类真实深链：港交所每只新股的
// 招股章程/上市公告/配发结果 PDF，以及每家机构自己的 SEC EDGAR 备案页。
//
// 顺序是先条目级深链、后栏目级入口：深链直接指向这一只标的的原始文件，
// 站点入口只是兜底。没有地址的来源不放进来（见 utils/sources.js 的 sourceLink）。
// 决策概览：把结论/先看答案/策略信号里重复的判断合并成一句主判断+一句理由，
// 首屏最多给 3 条依据、1 条风险、1 个下一步关注点，具体口径见 Section 五。
function buildOverview(base, item) {
  if (!["us", "a", "hk", "guru", "gold"].includes(item.market)) return;
  const raw = item.raw || {};
  const strategy = base.strategy || {};
  const evidenceBullets = (base.analysis || [])
    .filter((entry) => entry && entry.title && entry.body)
    .slice(0, 3)
    .map((entry) => `${entry.title}：${entry.body}`);
  const keyRisk = (base.riskItems && base.riskItems[0])
    ? `${base.riskItems[0].title}：${base.riskItems[0].body}`
    : (base.risk || "数据不足时宁可不给硬答案。");
  let nextWatch = "对照历史样本和原始披露；判断变化需等待后续财报、公告或收盘记录。";

  let priceCard = null;
  if (item.market === "us") {
    priceCard = base.usPriceChart || null;
  } else if (item.market === "a") {
    if (raw.assetType === "fund") {
      priceCard = base.trendCharts?.find((chart) => chart.kind === "line") || null;
    } else {
      priceCard = null;
    }
  } else if (item.market === "hk") {
    const stage = base.stageInfo || {};
    const stageLabel = stage.ended
      ? (hasNumber(stage.firstDayChange) ? `已上市 · 首日 ${formatPercent(stage.firstDayChange)}` : "已上市")
      : (stage.listingProgressUnverified ? "上市进展待核" : (stage.deadlinePassed ? "等配发结果" : "认购中"));
    const watchLabel = stage.ended ? "上市日期" : (stage.listingProgressUnverified ? "原定上市" : (stage.deadlinePassed ? "预计上市" : "认购截止"));
    const watchValue = stage.ended
      ? (stage.listingDate || "待核验")
      : (stage.deadlinePassed || stage.listingProgressUnverified ? (stage.listingDate || "待公布") : (stage.offerDeadline || "待公布"));
    if (stage.listingProgressUnverified) {
      nextWatch = "先核对港交所最新上市公告与配发结果，再看上市后的公开价格。";
    }
    priceCard = metricTilesVisual([
      ["当前阶段", stageLabel],
      [watchLabel, watchValue],
      ["大机构锁仓(基石)", hasNumber(raw.cornerstonePercent) ? `${Number(raw.cornerstonePercent).toFixed(1)}%` : null],
      ["所属行业", raw.industry || null],
    ], "阶段与关键节点");
  } else if (item.market === "guru") {
    // guru 没有价格。年化排名/持仓/退出/披露滞后四格已经在标题下的 highlights
    // 条里，概览再摆一遍就是同屏重复；改放持仓权重条，一眼看组合集中在哪。
    priceCard = (base.holdingsCharts || [])[0] || null;
  } else if (item.market === "gold") {
    // 黄金没有单一现价，概览卡原来复用 highlights 摆四格数字（国际金/人民币金/
    // 两个观察分），但这四格和下面「关键依据」、「价格」tab 说的是同一件事。
    // 换成价格走势图，概览一眼看的是"这段时间涨跌"，不是再摆一次同一批数字。
    priceCard = (base.trendCharts || []).find((chart) => chart.kind === "line") || null;
  }

  // 借鉴 Stock Events / Simply Wall St：提炼 2~3 个客观体检微勋章 + 可视化体检进度条 + 两条事实依据，
  // 让普通用户在「怎么看」首屏 20 秒内就能看清结论、图表、依据和主要风险。
  const badges = [];
  const keyFacts = [];
  const healthChecks = [];
  const radarAxes = [];
  let yearDots = [];
  const clampBar = (pct) => Math.max(8, Math.min(100, Math.round(pct)));
  if (item.market === "a" && raw.assetType !== "fund") {
    const fin = raw.financials || {};
    const isBank = isABankCode(raw);
    const stab = getDividendStability(raw, { asOf: raw.snapshotUpdatedAt || raw.priceAsOf || raw.asOf });
    if (Array.isArray(stab.window) && stab.window.length) {
      const changeMap = new Map((stab.changes || []).map((c) => [c.toYear, c]));
      yearDots = stab.window.map((entry) => {
        const yy = String(entry.year || "").slice(-2);
        if (!entry.complete || !(entry.perTenSharesRmb > 0)) return { year: yy, state: "miss" };
        const ch = changeMap.get(entry.year);
        return { year: yy, state: ch && ch.decreased ? "cut" : "ok" };
      });
    }
    if (Array.isArray(stab.years) && stab.years.length > 0) {
      badges.push({ label: `已收录 ${stab.years.length} 年分红`, tone: "good" });
    }
    if (stab.decreaseCount === 0 && stab.observedYears.length === 5) {
      badges.push({ label: "近5年 0 次减息", tone: "good" });
    } else if (stab.decreaseCount != null) {
      badges.push({ label: `近5年 ${stab.decreaseCount} 次减息`, tone: stab.decreaseCount <= 1 ? "plain" : "warn" });
    }
    if (!isBank && hasNumber(fin.cashConversion)) {
      const cc = Number(fin.cashConversion);
      badges.push({ label: `现金利润比 ${cc.toFixed(2)}倍`, tone: cc >= 1 ? "good" : "warn" });
    }
    if (stab.score != null) {
      healthChecks.push({
        label: "近5年分红稳度",
        valueText: `${stab.score}分`,
        percent: clampBar(stab.score),
        tone: stab.score >= 75 ? "good" : (stab.score >= 50 ? "plain" : "warn"),
      });
      radarAxes.push({ label: "分红稳度", value: clampBar(stab.score) });
    }
    if (raw.historicalDividendYield) {
      const hy = raw.historicalDividendYield;
      const yBar = clampBar((Number(hy.yieldPercent) / 8) * 100);
      healthChecks.push({
        label: "税前历史股息率",
        valueText: `${Number(hy.yieldPercent).toFixed(2)}%`,
        percent: yBar,
        tone: Number(hy.yieldPercent) >= 4 ? "good" : "plain",
      });
      radarAxes.push({ label: "股息水平", value: yBar });
      keyFacts.push(`${hy.year}年度税前分红每股 ${Number(hy.dividendPerShare).toFixed(4)} 元，按 ${hy.priceAsOf} 报价算得历史股息率 ${Number(hy.yieldPercent).toFixed(2)}%`);
    }
    if (!isBank && hasNumber(fin.cashConversion)) {
      const cc = Number(fin.cashConversion);
      const ccBar = clampBar((Math.max(0, cc) / 2) * 100);
      healthChecks.push({
        label: "现金利润覆盖",
        valueText: `${cc.toFixed(2)}倍`,
        percent: ccBar,
        tone: cc >= 1 ? "good" : "warn",
      });
      radarAxes.push({ label: "现金覆盖", value: ccBar });
    }
    if (hasNumber(fin.roe)) {
      radarAxes.push({ label: "股东回报", value: clampBar((Math.max(0, Number(fin.roe)) / 25) * 100) });
    }
    if (!isBank && hasNumber(fin.freeCashFlowMargin)) {
      radarAxes.push({ label: "自由现金", value: clampBar((Math.max(0, Number(fin.freeCashFlowMargin)) / 30) * 100) });
    }
    if (isBank) {
      if (hasNumber(fin.netProfit) || hasNumber(fin.roe)) {
        keyFacts.push(`归母净利润 ${formatLarge(fin.netProfit)}${hasNumber(fin.roe) ? `，净资产收益率 ${formatPercent(fin.roe)}` : ""}`);
      }
    } else if (hasNumber(fin.freeCashFlow) || hasNumber(fin.operatingCashFlow)) {
      keyFacts.push(`经营现金流 ${formatLarge(fin.operatingCashFlow)}，自由现金流 ${formatLarge(fin.freeCashFlow)}${hasNumber(fin.roe) ? `，净资产收益率 ${formatPercent(fin.roe)}` : ""}`);
    }
  } else if (item.market === "us") {
    const fin = raw.fund || {};
    const symOv = String(raw.symbol || item.code || item.id || "").toUpperCase();
    const ovGm = cleanUsGrossMargin(symOv, fin.grossMargin);
    const ovBank = US_BANK_SYMBOLS.has(symOv);
    if (ovGm != null) {
      const gm = Number(ovGm);
      badges.push({ label: `毛利率 ${gm.toFixed(1)}%`, tone: gm >= 50 ? "good" : "plain" });
      healthChecks.push({
        label: "毛利率",
        valueText: `${gm.toFixed(1)}%`,
        percent: clampBar(gm),
        tone: gm >= 50 ? "good" : "plain",
      });
      radarAxes.push({ label: "毛利率", value: clampBar(gm) });
    }
    if (hasNumber(fin.profitMargin)) {
      radarAxes.push({ label: "净利率", value: clampBar((Math.max(0, Number(fin.profitMargin)) / 45) * 100) });
    }
    if (hasNumber(fin.revenueGrowth)) {
      const rg = Number(fin.revenueGrowth);
      const rgBar = clampBar(rg >= 0 ? (rg / 40) * 100 : 12);
      badges.push({ label: `营收 ${formatPercent(rg)}`, tone: rg >= 10 ? "good" : "plain" });
      healthChecks.push({
        label: "营收增速",
        valueText: formatPercent(rg),
        percent: rgBar,
        tone: rg >= 10 ? "good" : (rg < 0 ? "warn" : "plain"),
      });
      radarAxes.push({ label: "营收增速", value: rgBar });
    }
    if (hasNumber(fin.roe)) {
      radarAxes.push({ label: "股东回报", value: clampBar((Math.max(0, Number(fin.roe)) / 45) * 100) });
    }
    const closes = (Array.isArray(raw.history) ? raw.history : [])
      .map((entry) => Number(entry && entry.close != null ? entry.close : entry))
      .filter((value) => Number.isFinite(value) && value > 0);
    if (closes.length >= 10 && hasNumber(raw.price)) {
      const lo = Math.min(...closes);
      const hi = Math.max(...closes);
      if (hi > lo) {
        const pos = Math.max(0, Math.min(100, Math.round(((Number(raw.price) - lo) / (hi - lo)) * 100)));
        const posWord = pos <= 25 ? "偏低" : (pos >= 75 ? "偏高" : "居中");
        healthChecks.push({
          label: `近${closes.length}日价格位置`,
          valueText: `${posWord}（${pos}%）`,
          percent: clampBar(pos),
          tone: pos <= 35 ? "good" : (pos >= 80 ? "warn" : "plain"),
        });
        radarAxes.push({ label: "低位缓冲", value: clampBar(100 - pos) });
      }
    }
    if (hasNumber(fin.pe) && Number(fin.pe) > 0) badges.push({ label: `市盈率 ${Number(fin.pe).toFixed(1)}倍`, tone: "plain" });
    if (hasNumber(fin.marketCap) || hasNumber(fin.pe)) {
      keyFacts.push(`公开财务期 ${dayText(fin.period) || "待核"}：市值 ${formatLarge(fin.marketCap)}，市盈率 ${hasNumber(fin.pe) ? `${Number(fin.pe).toFixed(1)}倍` : "暂缺"}`);
    }
    if ((!ovBank && hasNumber(fin.operatingCashFlow)) || hasNumber(fin.netIncome)) {
      keyFacts.push(`盈利与现金：净利润 ${formatLarge(fin.netIncome)}${!ovBank && hasNumber(fin.operatingCashFlow) ? `，经营现金流 ${formatLarge(fin.operatingCashFlow)}` : ""}`);
    }
  } else if (item.market === "hk") {
    if (raw.industry) badges.push({ label: raw.industry, tone: "plain" });
    if (hasNumber(raw.cornerstonePercent)) {
      const cp = Number(raw.cornerstonePercent);
      badges.push({ label: `大机构锁仓 ${cp.toFixed(1)}%`, tone: cp >= 30 ? "good" : "plain" });
      healthChecks.push({ label: "大机构锁仓占比", valueText: `${cp.toFixed(1)}%`, percent: clampBar(cp), tone: cp >= 30 ? "good" : "plain" });
    }
    if (hasNumber(raw.oneLotRate)) {
      const ol = Number(raw.oneLotRate);
      healthChecks.push({ label: "一手中签率", valueText: `${ol.toFixed(1)}%`, percent: clampBar(ol), tone: "plain" });
    }
    if (hasNumber(raw.publicOversubscription)) badges.push({ label: `超购 ${Math.round(Number(raw.publicOversubscription))}倍`, tone: "plain" });
    if (evidenceBullets.length) keyFacts.push(...evidenceBullets.slice(0, 2));
  } else if (item.market === "guru") {
    if (raw.reportDate) badges.push({ label: `报告期 ${dayText(raw.reportDate)}`, tone: "plain" });
    if (hasNumber(raw.trackingScore)) {
      const ts = Number(raw.trackingScore);
      badges.push({ label: `披露完整度 ${ts}分`, tone: ts >= 75 ? "good" : "plain" });
      healthChecks.push({ label: "持仓披露完整度", valueText: `${ts}分`, percent: clampBar(ts), tone: ts >= 75 ? "good" : "plain" });
    }
    if (evidenceBullets.length) keyFacts.push(...evidenceBullets.slice(0, 2));
  } else if (item.market === "gold") {
    const intlSeries = historicalGoldSeries(raw, "international");
    const domSeries = historicalGoldSeries(raw, "domestic");
    if (intlSeries.rows.length) {
      badges.push({ label: `国际金 ${intlSeries.rows.length}日收盘`, tone: "plain" });
      const vals = intlSeries.rows.map((r) => Number(r.close)).filter(Number.isFinite);
      if (vals.length >= 10) {
        const lo = Math.min(...vals);
        const hi = Math.max(...vals);
        if (hi > lo) {
          const pos = Math.max(0, Math.min(100, Math.round(((vals[vals.length - 1] - lo) / (hi - lo)) * 100)));
          healthChecks.push({ label: "国际金区间位置", valueText: `${pos}% 分位`, percent: clampBar(pos), tone: pos <= 35 ? "good" : (pos >= 80 ? "warn" : "plain") });
        }
      }
    }
    if (domSeries.rows.length) badges.push({ label: `上海金 ${domSeries.rows.length}日收盘`, tone: "plain" });
    if (evidenceBullets.length) keyFacts.push(...evidenceBullets.slice(0, 2));
  }
  if (!keyFacts.length && evidenceBullets.length) keyFacts.push(...evidenceBullets.slice(0, 2));

  const filingCount = (base.dynamics && Array.isArray(base.dynamics.filingCards))
    ? base.dynamics.filingCards.length
    : 0;

  // 借鉴 TradingView：仅从真实历史收盘序列提取多周期涨跌对照（近5日/20日/60日/90日）。
  const periodReturns = [];
  const extractCloses = () => {
    if (item.market === "gold") {
      const intl = historicalGoldSeries(raw, "international");
      return (intl.rows || []).map((r) => Number(r.close)).filter((v) => Number.isFinite(v) && v > 0);
    }
    return (Array.isArray(raw.history) ? raw.history : [])
      .map((entry) => Number(entry && entry.close != null ? entry.close : entry))
      .filter((v) => Number.isFinite(v) && v > 0);
  };
  const seriesCloses = extractCloses();
  if (seriesCloses.length >= 6) {
    const lastClose = seriesCloses[seriesCloses.length - 1];
    const pushWindow = (days, label) => {
      if (seriesCloses.length < days) return;
      const baseClose = seriesCloses[seriesCloses.length - days];
      if (!(baseClose > 0)) return;
      const pct = ((lastClose - baseClose) / baseClose) * 100;
      periodReturns.push({
        label,
        valueText: `${pct >= 0 ? "+" : ""}${pct.toFixed(1)}%`,
        tone: pct > 0.05 ? "up" : (pct < -0.05 ? "down" : "flat"),
      });
    };
    pushWindow(5, "近5日");
    pushWindow(20, "近20日");
    pushWindow(60, "近60日");
    if (seriesCloses.length >= 85) pushWindow(seriesCloses.length, `近${seriesCloses.length}日`);
  }

  base.overview = {
    orderPlan: base.orderPlan || null,
    priceCard,
    sparkCard: (base.trendCharts || []).find((c) => c && c.kind === "line") || null,
    scoreCard: base.scoreCard || null,
    badges: badges.slice(0, 3),
    yearDots,
    periodReturns: periodReturns.slice(0, 4),
    healthChecks: healthChecks.slice(0, 3),
    filingCount,
    keyFacts: keyFacts.slice(0, 2),
    evidenceBullets,
    keyRisk,
    nextWatch,
    reason: base.stageInfo && base.stageInfo.listingProgressUnverified
      ? base.answer
      : (strategy.action || base.answer || ""),
  };
}

function buildSourceLinks(item, snapshot) {
  const raw = (item && item.raw) || {};
  const own = [];
  if (item.market === "gold") {
    const domestic = historicalGoldSeries(raw, "domestic");
    if (domestic.rows.length) own.push({ id: "gold-sge-close", name: "上海黄金交易所 Au99.99 每日行情", url: domestic.sourceUrl });
  }
  if (item.market === "hk") {
    own.push(
      raw.prospectusUrl ? { id: "hk-prospectus", name: "招股章程（港交所 PDF）", url: raw.prospectusUrl } : null,
      raw.announcementUrl ? { id: "hk-announcement", name: "上市公告（港交所 PDF）", url: raw.announcementUrl } : null,
      raw.allotmentUrl ? { id: "hk-allotment", name: "配发结果（港交所 PDF）", url: raw.allotmentUrl } : null,
    );
  }
  if (item.market === "guru" && raw.sourceUrl) {
    // 13F 机构（raw.isLive）确实备案在 SEC EDGAR；港股/A 股那几只基金没有 13F，
    // 走的是基金月报/半年报，硬写「美国证监会备案」是张冠李戴。有 raw.source
    // 就用它本来的名字（如「惠理基金月报」），没有才退回「官方原文」。
    const sourceLabel = raw.isLive
      ? "美国证监会备案"
      : sourceName(raw.source || (raw.profile && raw.profile.sourceName)) || "官方原文";
    own.push({ id: "guru-source", name: `${item.name || "该机构"} 的 ${sourceLabel}`, url: raw.sourceUrl });
  }
  if (item.market === "us") {
    own.push(...eventSources(snapshot, raw.symbol || item.code));
    // 「同期公告」那张卡只写日期和事件类型，是我们的转述；能点开核对的原文
    // 才是这一栏成立的理由，所以每条公告都在来源里留一个可复制的深链。
    for (const filing of filingsFor(snapshot, raw.symbol || item.code)) {
      if (!filing.sourceUrl) continue;
      own.push({
        id: `us-filing-${filing.filingDate}-${filing.form}`,
        name: `${formatFiling(filing)}（美国证监会 ${filing.form} 原文）`,
        url: filing.sourceUrl,
      });
    }
  }
  // guru 栏目的市场级出处（sec）是给真正披露 13F 的机构用的；港股/A 股基金
  // 没有 13F 义务，挂 SEC EDGAR 链接是张冠李戴——宁可少这一条，也不能挂错。
  const marketLevel = marketSources(snapshot, item.market).filter(
    (source) => !(item.market === "guru" && source.id === "sec" && !raw.isLive),
  );
  return dedupeSources(own.filter(Boolean).concat(marketLevel));
}

function buildDetailReferencePlan(base, item, snapshot) {
  const raw = (item && item.raw) || {};
  const snapFresh = !snapshot || snapshot.actionsFresh !== false;
  const itemFresh = raw.actionsFresh !== false;
  const fresh = snapFresh && itemFresh;

  if (item.market === "us" && raw.assetType === "etf") {
    const isIdx = Boolean(raw.isIndex);
    const fmtRef = (v) => (isIdx ? Math.round(Number(v)).toLocaleString("en-US") : money(v));
    const fmtRefFull = (v) => (isIdx ? Number(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : money(v));
    const closes = (Array.isArray(raw.history) ? raw.history : [])
      .map((v) => (v && typeof v === "object" ? Number(v.close) : Number(v)))
      .filter((v) => Number.isFinite(v) && v > 0);
    const price = Number(raw.price);
    const lo52 = hasNumber(raw.low52w) ? Number(raw.low52w) : (closes.length ? Math.min(...closes) : NaN);
    const hi52 = hasNumber(raw.high52w) ? Number(raw.high52w) : (closes.length ? Math.max(...closes) : NaN);
    if (!fresh || !(price > 0) || !(hi52 > lo52)) {
      const hasHist = price > 0 && hi52 > lo52;
      const histPos = hasHist ? Math.max(4, Math.min(96, Math.round(((price - lo52) / (hi52 - lo52)) * 100))) : 50;
      const asOfDay = String(raw.asOf || "").slice(0, 10);
      return {
        stale: true,
        title: isIdx ? "近1年指数点位标尺" : "近1年定投位置参考",
        verdictBadge: "数据待更新",
        verdictTone: "settled",
        summary: hasHist
          ? `近52周第 ${histPos}% 分位`
          : "行情待更新",
        ruler: hasHist ? {
          dotPct: histPos,
          tone: "settled",
          leftLabel: `52周低 ${fmtRef(lo52)}`,
          midLabel: `收盘 ${fmtRef(price)}`,
          rightLabel: `52周高 ${fmtRef(hi52)}`,
        } : null,
        rows: [],
      };
    }
    const pos = Math.round(((price - lo52) / (hi52 - lo52)) * 100);
    let verdictBadge = isIdx ? "点位居中 · 宽基定投区" : "位置适中 · 按计划定投";
    let verdictTone = "caution";
    if (pos <= 30) {
      verdictBadge = "近1年偏低 · 宜分批加码";
      verdictTone = "worth";
    } else if (pos >= 80) {
      verdictBadge = "近1年偏高 · 小额定投勿追";
      verdictTone = "caution";
    }
    return {
      stale: false,
      title: isIdx ? "近1年指数点位标尺" : "近1年定投位置参考",
      verdictBadge,
      verdictTone,
      summary: "",
      ruler: {
        dotPct: Math.max(4, Math.min(96, pos)),
        tone: verdictTone,
        leftLabel: `52周低 ${fmtRef(lo52)}`,
        midLabel: `${isIdx ? "点位" : "现价"} ${fmtRef(price)}`,
        rightLabel: `52周高 ${fmtRef(hi52)}`,
      },
      rows: [
        { key: "low", label: "52周低点", value: fmtRefFull(lo52), note: `距低 +${(((price - lo52) / lo52) * 100).toFixed(1)}%` },
        { key: "high", label: "52周高点", value: fmtRefFull(hi52), note: price >= hi52 ? "近新高" : `距高 −${(((hi52 - price) / hi52) * 100).toFixed(1)}%` },
      ],
    };
  }

  if (item.market === "us") {
    const sig = buildStrategySignal(item);
    const plan = fresh ? raw.pricePlan : null;
    const price = Number(raw.price);
    const fmtUsRuler = (v) => {
      const n = Number(v);
      if (!Number.isFinite(n)) return money(v);
      return n >= 100 ? `$${Number(n.toFixed(1))}` : money(n);
    };
    if (!fresh || !plan || !(price > 0) || !(plan.buy > 0) || !(plan.stop > 0) || !Array.isArray(plan.sell) || !plan.sell.length) {
      const closes = (Array.isArray(raw.history) ? raw.history : [])
        .map((v) => (v && typeof v === "object" ? Number(v.close) : Number(v)))
        .filter((v) => Number.isFinite(v) && v > 0);
      const loRef = hasNumber(raw.low52w) ? Number(raw.low52w) : (closes.length >= 10 ? Math.min(...closes) : NaN);
      const hiRef = hasNumber(raw.high52w) ? Number(raw.high52w) : (closes.length >= 10 ? Math.max(...closes) : NaN);
      const hasHist = price > 0 && hiRef > loRef;
      const histPos = hasHist ? Math.max(4, Math.min(96, Math.round(((price - loRef) / (hiRef - loRef)) * 100))) : 50;
      const asOfDay = String(raw.asOf || "").slice(0, 10);
      return {
        stale: true,
        title: "参考买卖位置标尺",
        verdictBadge: "数据待更新",
        verdictTone: "settled",
        summary: hasHist
          ? `历史区间第 ${histPos}% 分位，待刷新`
          : "数据待更新",
        ruler: hasHist ? {
          dotPct: histPos,
          tone: "settled",
          leftLabel: `区间低 ${fmtUsRuler(loRef)}`,
          midLabel: `收盘 ${fmtUsRuler(price)}`,
          rightLabel: `区间高 ${fmtUsRuler(hiRef)}`,
        } : null,
        rows: [],
      };
    }
    const noBuy = sig && (sig.label === "风险升高" || sig.label === "资料不足");
    const usPe = hasNumber(raw.fund && raw.fund.pe) ? Number(raw.fund.pe) : null;
    const usDd52 = hasNumber(raw.drawdown52w) ? Number(raw.drawdown52w) : null;
    const usMa200 = hasNumber(raw.ma200) ? Number(raw.ma200) : null;
    const highPeNearHigh = usPe != null && usPe > 32 && usDd52 != null && usDd52 > -8 && usMa200 != null && price > usMa200;
    let verdictBadge = "价格适中 · 等低位";
    let verdictTone = "caution";
    if (price <= plan.stop) { verdictBadge = "跌破警戒 · 先观望"; verdictTone = "avoid"; }
    else if (price >= plan.sell[0]) { verdictBadge = "偏贵 · 分批止盈区"; verdictTone = "caution"; }
    else if (!noBuy && price <= plan.buy) {
      if (highPeNearHigh) { verdictBadge = "估值不低 · 等回调"; verdictTone = "caution"; }
      else { verdictBadge = "偏便宜 · 可关注"; verdictTone = "worth"; }
    }
    else if (noBuy || (sig && sig.tone === "bad")) { verdictBadge = "风险偏高 · 暂不追"; verdictTone = "avoid"; }
    else if (sig && sig.tone === "good") {
      if (highPeNearHigh) { verdictBadge = "估值不低 · 等回调"; verdictTone = "caution"; }
      else { verdictBadge = "偏便宜 · 可分批看"; verdictTone = "worth"; }
    }
    const gap = (lv) => {
      const pct = ((lv - price) / price) * 100;
      return `${pct >= 0 ? "+" : "−"}${Math.abs(pct).toFixed(1)}%`;
    };
    const sells = plan.sell.slice(0, 2);
    const fmtSell = (v) => {
      const n = Number(v);
      if (!Number.isFinite(n)) return money(v);
      return sells.length > 1 && n >= 100 ? `$${n.toFixed(1)}` : money(n);
    };
    const fmtRuler = (v) => {
      const n = Number(v);
      if (!Number.isFinite(n)) return money(v);
      return n >= 100 ? `$${Number(n.toFixed(1))}` : money(n);
    };
    const spanLo = Math.min(plan.stop, price * 0.96);
    const spanHi = Math.max(sells[0], price * 1.04);
    const dotPct = spanHi > spanLo ? Math.max(4, Math.min(96, Math.round(((price - spanLo) / (spanHi - spanLo)) * 100))) : 50;
    const closesForRuler = (Array.isArray(raw.history) ? raw.history : [])
      .map((v) => (v && typeof v === "object" ? Number(v.close) : Number(v)))
      .filter((v) => Number.isFinite(v) && v > 0);
    const lo52Ref = hasNumber(raw.low52w) ? Number(raw.low52w) : (closesForRuler.length >= 5 ? Math.min(...closesForRuler) : NaN);
    const hi52Ref = hasNumber(raw.high52w) ? Number(raw.high52w) : (closesForRuler.length >= 5 ? Math.max(...closesForRuler) : NaN);
    const pos52Ref = (hi52Ref > lo52Ref && price > 0)
      ? Math.max(4, Math.min(96, Math.round(((price - lo52Ref) / (hi52Ref - lo52Ref)) * 100)))
      : dotPct;
    return {
      stale: false,
      title: "参考买卖位置标尺",
      verdictBadge,
      verdictTone,
      summary: "",
      ruler: !noBuy ? {
        dotPct,
        tone: verdictTone,
        leftLabel: `低吸 ${fmtRuler(plan.buy)}`,
        midLabel: `现价 ${fmtRuler(price)}`,
        rightLabel: `止盈 ${fmtRuler(sells[0])}`,
      } : (hi52Ref > lo52Ref ? {
        dotPct: pos52Ref,
        tone: verdictTone,
        leftLabel: `52周低 ${fmtRuler(lo52Ref)}`,
        midLabel: `现价 ${fmtRuler(price)} (${pos52Ref}%)`,
        rightLabel: `52周高 ${fmtRuler(hi52Ref)}`,
      } : {
        dotPct,
        tone: verdictTone,
        leftLabel: `防守 ${fmtRuler(plan.stop)}`,
        midLabel: `现价 ${fmtRuler(price)}`,
        rightLabel: `止盈 ${fmtRuler(sells[0])}`,
      }),
      rows: [
        noBuy
          ? { key: "buy", label: "低吸参考", value: "暂不设低接位", note: "波动偏高" }
          : { key: "buy", label: "低吸参考", value: money(plan.buy), note: price <= plan.buy ? "已到低吸区" : gap(plan.buy) },
        {
          key: "sell",
          label: "止盈参考",
          value: sells.map(fmtSell).join(" / "),
          note: price >= sells[0] ? "已到止盈区" : `+${Math.abs(((sells[0] - price) / price) * 100).toFixed(1)}%`,
        },
        { key: "stop", label: "防守止损", value: money(plan.stop), note: gap(plan.stop) },
      ],
    };
  }

  if (item.market === "a" && raw.assetType === "fund") {
    const closes = (Array.isArray(raw.history) ? raw.history : [])
      .map((v) => (v && typeof v === "object" ? Number(v.close) : Number(v)))
      .filter((v) => Number.isFinite(v) && v > 0);
    const px = Number(raw.currentPrice);
    const loRef = closes.length >= 5 ? Math.min(...closes) : NaN;
    const hiRef = closes.length >= 5 ? Math.max(...closes) : NaN;
    const hasHist = px > 0 && hiRef > loRef;
    const pos = hasHist ? Math.max(4, Math.min(96, Math.round(((px - loRef) / (hiRef - loRef)) * 100))) : 50;
    const fmtNav = (v) => `¥${Number(v).toFixed(3)}`;
    if (!fresh || !hasHist) {
      return {
        stale: true,
        title: "近1年场内价格标尺",
        verdictBadge: "数据待更新",
        verdictTone: "settled",
        summary: hasHist ? `近1年第 ${pos}% 分位` : "行情待更新",
        ruler: hasHist ? {
          dotPct: pos,
          tone: "settled",
          leftLabel: `区间低 ${fmtNav(loRef)}`,
          midLabel: `收盘 ${fmtNav(px)}`,
          rightLabel: `区间高 ${fmtNav(hiRef)}`,
        } : null,
        rows: [],
      };
    }
    let verdictBadge = "位置适中 · 宜分批定投";
    let verdictTone = "caution";
    if (pos <= 32) {
      verdictBadge = "近1年偏低 · 宜分批攒份额";
      verdictTone = "worth";
    } else if (pos >= 78) {
      verdictBadge = "近1年偏高 · 小额定投勿追";
      verdictTone = "caution";
    }
    return {
      stale: false,
      title: "近1年场内价格标尺",
      verdictBadge,
      verdictTone,
      summary: "",
      ruler: {
        dotPct: pos,
        tone: verdictTone,
        leftLabel: `近1年低 ${fmtNav(loRef)}`,
        midLabel: `现价 ${fmtNav(px)} (${pos}%位)`,
        rightLabel: `近1年高 ${fmtNav(hiRef)}`,
      },
      rows: [
        { key: "low", label: "近1年低点", value: fmtNav(loRef), note: `距低 +${(((px - loRef) / loRef) * 100).toFixed(1)}%` },
        { key: "high", label: "近1年高点", value: fmtNav(hiRef), note: px >= hiRef ? "近新高" : `距高 −${(((hiRef - px) / hiRef) * 100).toFixed(1)}%` },
      ],
    };
  }

  if (item.market === "a" && raw.assetType !== "fund") {
    const stab = getDividendStability(raw, { asOf: (snapshot && snapshot.updatedAt) || raw.priceAsOf || raw.asOf });
    if (!fresh) {
      const closes = (Array.isArray(raw.history) ? raw.history : [])
        .map((v) => (v && typeof v === "object" ? Number(v.close) : Number(v)))
        .filter((v) => Number.isFinite(v) && v > 0);
      const px = Number(raw.currentPrice);
      const loRef = closes.length >= 10 ? Math.min(...closes) : NaN;
      const hiRef = closes.length >= 10 ? Math.max(...closes) : NaN;
      const hasHist = px > 0 && hiRef > loRef;
      const histPos = hasHist ? Math.max(4, Math.min(96, Math.round(((px - loRef) / (hiRef - loRef)) * 100))) : 50;
      const asOfDay = String(raw.priceAsOf || raw.asOf || "").slice(0, 10);
      return {
        stale: true,
        title: "股息高低价格标尺",
        verdictBadge: "数据待更新",
        verdictTone: "settled",
        summary: hasHist
          ? `近期区间第 ${histPos}% 分位，待刷新`
          : "数据待更新",
        ruler: hasHist ? {
          dotPct: histPos,
          tone: "settled",
          leftLabel: `区间低 ${money(loRef, "¥")}`,
          midLabel: `收盘 ${money(px, "¥")}`,
          rightLabel: `区间高 ${money(hiRef, "¥")}`,
        } : null,
        rows: [],
      };
    }
    const plan = yieldImpliedPlan(raw);
    if (!plan || !(plan.price > 0)) return null;
    const isStable = stab && stab.score != null && stab.score >= 75;
    let verdictBadge = isStable ? "分红稳 · 价适中" : "股息适中 · 观察";
    let verdictTone = "caution";
    if (plan.zone === "add") { verdictBadge = isStable ? "分红稳 · 偏便宜" : "高股息 · 偏便宜"; verdictTone = "worth"; }
    else if (plan.zone === "trim") { verdictBadge = "股价偏高 · 等回调"; verdictTone = "avoid"; }
    const spanLo = Math.min(plan.addPrice * 0.94, plan.price * 0.96);
    const spanHi = Math.max(plan.trimPrice * 1.06, plan.price * 1.04);
    const dotPct = spanHi > spanLo ? Math.max(4, Math.min(96, Math.round(((plan.price - spanLo) / (spanHi - spanLo)) * 100))) : 50;
    return {
      stale: false,
      title: "股息高低价格标尺",
      verdictBadge,
      verdictTone,
      summary: "",
      ruler: {
        dotPct,
        tone: verdictTone,
        leftLabel: `高息低接 ${money(plan.addPrice, "¥")}`,
        midLabel: `现价 ${money(plan.price, "¥")}`,
        rightLabel: `低息止盈 ${money(plan.trimPrice, "¥")}`,
      },
      rows: [
        {
          key: "buy",
          label: "高息低接价",
          value: money(plan.addPrice, "¥"),
          note: plan.price <= plan.addPrice ? "已在低位区" : `再跌 ${(((plan.price - plan.addPrice) / plan.price) * 100).toFixed(1)}%`,
        },
        {
          key: "sell",
          label: "低息高位价",
          value: money(plan.trimPrice, "¥"),
          note: plan.price >= plan.trimPrice ? "已在偏高区" : `距高位 +${(((plan.trimPrice - plan.price) / plan.price) * 100).toFixed(1)}%`,
        },
      ],
    };
  }

  if (item.market === "gold") {
    const gPlan = goldPlanView(raw.answer && raw.answer.pricePlan);
    if (!fresh || (!gPlan.internationalWatch && !gPlan.domesticWatch)) {
      return {
        stale: true,
        title: "黄金高低参考标尺",
        verdictBadge: "数据待更新",
        verdictTone: "settled",
        summary: "数据待更新，暂不展示区间",
        rows: [],
      };
    }
    const fmt = (rg, prefix, suffix = "") => {
      if (!rg) return "—";
      const lo = Number(rg.low);
      const hi = Number(rg.high);
      if (Number.isFinite(lo) && Number.isFinite(hi)) return `${prefix}${lo.toFixed(0)}–${prefix}${hi.toFixed(0)}${suffix}`;
      return "—";
    };
    const domClose = domesticGoldClose(raw);
    const domP = Number((domClose && domClose.price) || (raw.quotes && raw.quotes.domestic && raw.quotes.domestic.price));
    const domLo = Number(gPlan.domesticWatch && (gPlan.domesticWatch.high ?? gPlan.domesticWatch.low));
    const domHi = Number(gPlan.domesticUpper && (gPlan.domesticUpper.low ?? gPlan.domesticUpper.high));
    const gScore = hasNumber(raw.answer && raw.answer.score) ? Number(raw.answer.score) : null;
    const gActionRaw = String((raw.answer && raw.answer.action) || "");
    const goldCautious = (gScore != null && gScore < 55) || /等待|观望/.test(gActionRaw);
    const rawGoldTone = domP <= domLo ? "worth" : (domP >= domHi ? "avoid" : "caution");
    const unifiedGoldTone = rawGoldTone === "worth" && goldCautious ? "caution" : rawGoldTone;
    const goldRuler = (domP > 0 && domLo > 0 && domHi > domLo)
      ? {
          dotPct: Math.max(5, Math.min(95, Math.round(((domP - domLo * 0.97) / (domHi * 1.03 - domLo * 0.97)) * 100))),
          tone: unifiedGoldTone,
          leftLabel: `低吸 ≤¥${domLo.toFixed(0)}`,
          midLabel: `沪金 ¥${domP.toFixed(0)}/克`,
          rightLabel: `偏贵 ≥¥${domHi.toFixed(0)}`,
        }
      : null;
    const goldVerdictBadge = goldRuler
      ? (rawGoldTone === "worth"
        ? (goldCautious ? "低位观察 · 等待企稳" : "靠近低位关注区")
        : (rawGoldTone === "avoid" ? "偏贵区 · 注意分批" : "对照高低区间"))
      : "对照高低区间";
    return {
      stale: false,
      title: "黄金高低参考标尺",
      verdictBadge: goldVerdictBadge,
      verdictTone: goldRuler ? unifiedGoldTone : "caution",
      summary: "",
      ruler: goldRuler,
      rows: [
        gPlan.domesticWatch ? { key: "dom", label: "上海金低吸区", value: fmt(gPlan.domesticWatch, "¥", "/克"), note: "" } : null,
        gPlan.internationalWatch ? { key: "intl", label: "国际金低吸区", value: fmt(gPlan.internationalWatch, "$", "/盎司"), note: "" } : null,
      ].filter(Boolean),
    };
  }

  if (item.market === "hk") {
    if (item.group === "ended" || raw.historical || raw.withdrawn || item.group === "cancelled") {
      return null;
    }
    if (!fresh) {
      return {
        stale: true,
        title: "港股打新五维决策参考",
        verdictBadge: "数据待更新",
        verdictTone: "settled",
        summary: "招股数据待更新，请核港交所公告",
        rows: [],
      };
    }
    const dec = base.hkDecision || buildHkDecisionProfile(item, snapshot, { fresh });
    return dec ? dec.detailPlan : null;
  }

  return null;
}

function detailView(item, snapshot) {
  const base = baseView(item);
  if (item.market === "hk") buildHKView(base, item, snapshot);
  else if (item.market === "us") buildUSView(base, item, snapshot);
  else if (item.market === "a") buildAShareView(base, item, snapshot);
  else if (item.market === "gold") buildGoldView(base, item, snapshot);
  else if (item.market === "guru-stock") buildGuruStockView(base, item, snapshot);
  else buildGuruView(base, item, snapshot);

  base.sourceLinks = buildSourceLinks(item, snapshot);
  const showStrategy = item.market !== "us" && item.market !== "guru-stock" && !(item.market === "a" && item.raw?.assetType !== "fund");
  base.strategy = showStrategy ? buildStrategySignal(item, { snapshot, evidence: strategyEvidence }) : null;
  base.orderPlan = buildDetailReferencePlan(base, item, snapshot);
  buildOverview(base, item);

  const scored = showStrategy ? scoreForItem(item) : null;
  if (scored?.score != null) {
    const metrics = Array.isArray(base.metrics) ? base.metrics.slice() : [];
    const hasScore = item.market === "gold"
      ? metrics.some((row) => row[0] === "国际观察分" || row[0] === "人民币观察分")
      : metrics.some((row) => (
      row[0] === scored.label
      || row[0] === "研究分"
      || row[0] === "研究观察分"
      || row[0] === "综合分"
      || row[0] === "收息分"
      || row[0] === "收息观察分"
      || row[0] === "观察分"
      ));
    if (!hasScore) metrics.unshift([scored.label, `${scored.score}`]);
    base.metrics = metrics;
    base.researchScore = scored.score;
    base.researchScoreLabel = scored.label;
    base.researchScoreBasis = "";
  }

  base.evidenceHint = "";

  base.analysis = (base.analysis || []).slice(0, 3).map((entry, index) => ({
    ...entry,
    indexLabel: String(index + 1).padStart(2, "0"),
  }));
  const metricHint = (base.metrics || [])
    .slice(0, 2)
    .map((row) => `${row[1]}`)
    .filter((value) => value && value !== "暂缺" && value !== "待公布" && value !== "待解析")
    .join(" · ");
  const quickAnswer = [base.badge || base.answer, metricHint].filter(Boolean).join(" · ");
  base.quickAnswer = quickAnswer.length > 48 ? `${quickAnswer.slice(0, 48)}…` : (quickAnswer || "先看关键数据");
  // NVDA 这类标的曾把「七姐妹」这种分类标签当结论展示在最显眼的位置；分类
  // 不是判断。美股/A股/港股新股优先用策略信号的真实结论，金/机构持仓两类
  // 未改动结构，公式退化到原来的 badge/quickAnswer，输出与旧版逐字节相同。
  base.primaryJudgment = item.market === "hk"
    ? (base._hkUnifiedVerdict || base.badge || base.quickAnswer)
    : (["us", "a"].includes(item.market)
      ? (base.strategy?.label || base.badge || base.quickAnswer)
      : (base.badge || base.quickAnswer));
  base.metrics = compactFacts(base.metrics || [], 14);
  base.facts = compactFacts(base.facts || [], 28);
  if (!Array.isArray(base.highlights) || !base.highlights.length) {
    base.highlights = (base.metrics || []).slice(0, 4).map((row) => ({
      label: row[0],
      value: row[1],
    }));
  }
  // 四格全是「—」（如已取消发行的新股）就整条不画，一排空格子看着像页面坏了；结论条已经说清楚了。
  if (base.highlights.every((cell) => !cell || cell.value == null || cell.value === "" || cell.value === "—")) {
    base.highlights = [];
  }
  // 偏旧快照保留可核对的历史报价，但不能把报价日的涨跌写成今天的行情。
  { // 无论批次是否新鲜，报价都是带日期的历史参考。
    const historicalLabels = { "现价": "历史报价", "今日": "报价日涨跌" };
    base.highlights = base.highlights.map((cell) => ({ ...cell, label: historicalLabels[cell.label] || cell.label }));
    base.metrics = base.metrics.map((row) => [historicalLabels[row[0]] || row[0], row[1]]);
    base.facts = base.facts.map((row) => [historicalLabels[row[0]] || row[0], row[1]]);
    if (base.overview) {
      base.overview.orderPlan = base.orderPlan || null;
      base.overview.reason = base.answer || "历史资料仅供研究对照";
    }
    if (base.overview && base.overview.keyRisk) {
      base.overview.keyRisk = base.overview.keyRisk.replace(/现价/g, "该次报价");
    }
  }
  base.factsTitle = base.factsTitle || "已披露资料";
  base.metricsTitle = "关键数据";
  base.chartsTitle = "图表解读";
  base.analysisTitle = "研究要点";
  if (!Array.isArray(base.charts)) base.charts = [];
  base.charts = base.charts.filter(Boolean);
  if (!base.charts.length) {
    const fallback = metricTilesVisual(base.metrics);
    if (fallback) base.charts = [fallback];
  }
  // base.charts/base.visual 现在只喂上面「上限从 8 提到 10」年代的正则分类
  // 兜底（summary/price/finance/research 那组旧 tab id）——美股/A股/港股
  // 新股/机构持仓/黄金五个市场都已经改用 trendCharts/dynamicsCharts/...
  // 精确分装，没有市场会再走到这段截断，留作未注册新市场时的安全网。
  base.charts = base.charts.slice(0, 10);
  base.visual = base.charts[0] || null;
  base.group = item.group;
  base.market = item.market;
  // 标题用简称；全称放在公司资料里。黄金条目的 name 是列表里的问句
  // （「现在怎么做」），buildGoldView 已经给了标题，这里不再盖回去。
  if (item.market !== "gold") {
    base.title = (item.raw?.assetType === "fund" || item.raw?.assetType === "etf")
      ? (item.raw.shortName || item.name || base.title)
      : shortCompanyName(item.name || base.title, base.title, 10);
  }
  base.fullName = item.name || base.title;
  if (item.market !== "guru") base.rank = "";
  base.primaryJudgment = plainLabel(base.primaryJudgment);
  base.highlights = (item.market === "hk" && base.stageInfo && base.stageInfo.ended && Array.isArray(item.raw?.klines) && item.raw.klines.length >= 3)
    ? (base.highlights || []).slice(0, 4)
    : simpleHighlights(base.highlights);

  // 对标 Robinhood × Apple 股市：提取最核心的超大号主指标 + 涨跌/状态胶囊 + 双列整洁关键数据。
  const raw = (item && item.raw) || {};
  let heroFigure = "";
  let heroDelta = "";
  let heroTone = "flat";
  if (item.market === "us") {
    if (hasNumber(raw.price)) {
      heroFigure = raw.isIndex
        ? Number(raw.price).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
        : money(raw.price);
    }
    if (hasNumber(raw.changePercent)) {
      const ch = Number(raw.changePercent);
      heroDelta = formatPercent(ch);
      heroTone = ch > 0.01 ? "up" : (ch < -0.01 ? "down" : "flat");
    }
  } else if (item.market === "a") {
    if (hasNumber(raw.currentPrice)) {
      heroFigure = raw.assetType === "fund" ? `¥${Number(raw.currentPrice).toFixed(3)}` : money(raw.currentPrice, "¥");
    }
    if (hasNumber(raw.changePercent)) {
      const ch = Number(raw.changePercent);
      heroDelta = formatPercent(ch);
      heroTone = ch > 0.01 ? "up" : (ch < -0.01 ? "down" : "flat");
    }
  } else if (item.market === "hk") {
    const hasPostListingQuote = hasNumber(raw.currentPrice) && Array.isArray(raw.klines) && raw.klines.length >= 3;
    if (hasPostListingQuote) {
      const curPx = Number(raw.currentPrice);
      heroFigure = `HK$${curPx.toFixed(2)}`;
      if (hasNumber(raw.offerPriceValue) && Number(raw.offerPriceValue) > 0) {
        const cumPct = ((curPx - Number(raw.offerPriceValue)) / Number(raw.offerPriceValue)) * 100;
        heroDelta = `较发行 ${cumPct >= 0 ? "+" : ""}${cumPct.toFixed(1)}%`;
        heroTone = cumPct > 0.05 ? "up" : (cumPct < -0.05 ? "down" : "flat");
      } else if (hasNumber(raw.changePercent)) {
        const ch = Number(raw.changePercent);
        heroDelta = formatPercent(ch);
        heroTone = ch > 0.01 ? "up" : (ch < -0.01 ? "down" : "flat");
      } else {
        heroDelta = base.primaryJudgment || "";
      }
    } else {
      const cleanOffer = String(raw.offerPrice || "").match(/\d+(?:\.\d+)?(?:\s*-\s*\d+(?:\.\d+)?)?/);
      if (cleanOffer) heroFigure = `HK$${cleanOffer[0].replace(/\s+/g, "")}`;
      else if (base.highlights[0]) heroFigure = String(base.highlights[0].value || "");
      // 在招港股新股仅保留单一决策结论（hkHero.verdictText），彻底移除重复的第二枚「可研究申购」胶囊
      heroDelta = "";
      heroTone = base._hkUnifiedTone === "worth" ? "brand" : "flat";
    }
  } else if (item.market === "gold") {
    const intlP = raw.quotes && raw.quotes.international && raw.quotes.international.price;
    const domClose = domesticGoldClose(raw);
    const domQuote = (raw.quotes && raw.quotes.domestic) || {};
    const domP = (domClose && domClose.price) || domQuote.price;
    if (hasNumber(domP)) {
      heroFigure = `¥${Number(domP).toFixed(2)}/克`;
      if (hasNumber(domQuote.changePercent)) {
        const ch = Number(domQuote.changePercent);
        heroDelta = formatPercent(ch);
        heroTone = ch > 0.01 ? "up" : (ch < -0.01 ? "down" : "flat");
      }
    } else if (hasNumber(intlP)) {
      heroFigure = `$${Math.round(Number(intlP)).toLocaleString("en-US")}/盎司`;
    }
  } else if (item.market === "guru-stock") {
    const pfx = raw.currencyPrefix || (raw.currency === "HKD" ? "HK$" : (raw.currency === "CNY" ? "¥" : "$"));
    if (hasNumber(raw.price)) heroFigure = `${pfx}${Number(raw.price).toFixed(2)}`;
    if (hasNumber(raw.changePercent)) {
      const ch = Number(raw.changePercent);
      heroDelta = formatPercent(ch);
      heroTone = ch > 0.01 ? "up" : (ch < -0.01 ? "down" : "flat");
    }
  } else if (item.market === "guru") {
    const latestHist = Array.isArray(raw.history) && raw.history.length ? raw.history[0] : null;
    const pVal = hasNumber(raw.portfolioValue) && Number(raw.portfolioValue) > 0
      ? Number(raw.portfolioValue)
      : (latestHist && hasNumber(latestHist.portfolioValue) ? Number(latestHist.portfolioValue) : null);
    const curPrefix = item.group === "a" ? "¥" : "$";
    if (pVal != null && pVal > 0) {
      heroFigure = formatPortfolioMoney(pVal, curPrefix);
    } else if (base.highlights[0]) {
      heroFigure = String(base.highlights[0].value || "");
    }
    const repTotal = Number(raw.positionCoverage && raw.positionCoverage.reportedHoldings);
    if (repTotal > 0) {
      heroDelta = `共持仓 ${repTotal} 只`;
      heroTone = "brand";
    } else if (hasNumber(raw.trackingScore)) {
      heroDelta = `披露完整度 ${Math.round(Number(raw.trackingScore))}分`;
      heroTone = "brand";
    }
  }
  base.heroFigure = heroFigure;
  base.heroDelta = heroDelta;
  base.heroTone = heroTone;
  const sparkChart = (base.trendCharts || []).find((c) => c && c.kind === "line" && c.src);
  let heroSpark = sparkChart ? sparkChart.src : "";
  let heroSparkLegend = [];
  let kBuyRef = null;
  let kSellRef = null;
  let kPrefix = "$";
  let kDigits = 2;
  const freshSnap = !snapshot || snapshot.actionsFresh !== false;
  const extractTrendPoints = (list) => (Array.isArray(list) ? list : [])
    .map((e) => {
      if (Array.isArray(e)) return { date: String(e[5] || ""), close: Number(e[3]) };
      if (e && typeof e === "object") return { date: String(e.date || e.time || ""), close: Number(e.close != null ? e.close : e.value) };
      return { date: "", close: Number(e) };
    })
    .filter((p) => Number.isFinite(p.close) && p.close > 0);
  let heroTrendPointsAll = [];
  if (item.market === "us") {
    const uHistPts = extractTrendPoints(Array.isArray(raw.history) && raw.history.length ? raw.history : raw.series);
    const uKlinePts = extractTrendPoints(raw.klines);
    heroTrendPointsAll = uHistPts.length >= uKlinePts.length ? uHistPts : uKlinePts;
    const uPlan = freshSnap && raw.actionsFresh !== false ? raw.pricePlan : null;
    const buyLv = uPlan && hasNumber(uPlan.buy) && !(base.orderPlan && base.orderPlan.rows?.[0]?.value === "暂不设低接位") ? Number(uPlan.buy) : null;
    const sellLv = uPlan && Array.isArray(uPlan.sell) && hasNumber(uPlan.sell[0]) ? Number(uPlan.sell[0]) : null;
    kBuyRef = buyLv;
    kSellRef = sellLv;
    kPrefix = raw.isIndex ? "" : "$";
    kDigits = raw.isIndex ? 0 : (raw.price >= 100 ? 1 : 2);
    if (heroTrendPointsAll.length >= 2) {
      if (buyLv) heroSparkLegend.push({ tone: "buy", text: `低位 ${money(buyLv)}` });
      if (sellLv) heroSparkLegend.push({ tone: "sell", text: `高位 ${money(sellLv)}` });
    }
  } else if (item.market === "a") {
    const aHistPts = extractTrendPoints(raw.history);
    const aKlinePts = extractTrendPoints(raw.klines);
    heroTrendPointsAll = aHistPts.length >= aKlinePts.length ? aHistPts : aKlinePts;
    const aPlan = (freshSnap && raw.assetType !== "fund") ? yieldImpliedPlan(raw) : null;
    kBuyRef = aPlan ? aPlan.addPrice : null;
    kSellRef = aPlan ? aPlan.trimPrice : null;
    kPrefix = "¥";
    kDigits = raw.assetType === "fund" ? 3 : 2;
    if (heroTrendPointsAll.length >= 2 && aPlan) {
      heroSparkLegend = [
        { tone: "buy", text: `高息低位 ${money(aPlan.addPrice, "¥")}` },
        { tone: "sell", text: `低息高位 ${money(aPlan.trimPrice, "¥")}` },
      ];
    }
  } else if (item.market === "gold") {
    // 黄金详情主走势与下方沪金标尺 100% 同币种（默认上海金人民币/克，无国内序列时回退国际金美元/盎司）
    const domPts = extractTrendPoints(historicalGoldSeries(raw, "domestic").rows || []);
    const intlPts = extractTrendPoints(historicalGoldSeries(raw, "international").rows || []);
    const useDomGold = domPts.length >= 2;
    heroTrendPointsAll = useDomGold ? domPts : intlPts;
    const gPlan = freshSnap ? goldPlanView(raw.answer && raw.answer.pricePlan) : null;
    if (useDomGold) {
      const gBuy = gPlan?.domesticWatch ? Number(gPlan.domesticWatch.high ?? gPlan.domesticWatch.low) : null;
      const gSell = gPlan?.domesticUpper ? Number(gPlan.domesticUpper.low ?? gPlan.domesticUpper.high) : null;
      kBuyRef = gBuy;
      kSellRef = gSell;
      kPrefix = "¥";
      kDigits = 2;
      if (heroTrendPointsAll.length >= 2) {
        if (gBuy) heroSparkLegend.push({ tone: "buy", text: `沪金低吸 ¥${gBuy.toFixed(0)}/克` });
        if (gSell) heroSparkLegend.push({ tone: "sell", text: `沪金偏贵 ¥${gSell.toFixed(0)}/克` });
      }
    } else {
      const gBuy = gPlan?.internationalWatch ? Number(gPlan.internationalWatch.high ?? gPlan.internationalWatch.low) : null;
      const gSell = gPlan?.internationalUpper ? Number(gPlan.internationalUpper.low ?? gPlan.internationalUpper.high) : null;
      kBuyRef = gBuy;
      kSellRef = gSell;
      kPrefix = "$";
      kDigits = 0;
      if (heroTrendPointsAll.length >= 2) {
        if (gBuy) heroSparkLegend.push({ tone: "buy", text: `偏低 $${gBuy.toFixed(0)}/盎司` });
        if (gSell) heroSparkLegend.push({ tone: "sell", text: `上沿 $${gSell.toFixed(0)}/盎司` });
      }
    }
  } else if (item.market === "guru-stock") {
    const gHistPts = extractTrendPoints(raw.history);
    const gKlinePts = extractTrendPoints(raw.klines);
    heroTrendPointsAll = gHistPts.length >= gKlinePts.length ? gHistPts : gKlinePts;
    kPrefix = raw.currencyPrefix || (raw.currency === "HKD" ? "HK$" : (raw.currency === "CNY" ? "¥" : "$"));
    kDigits = 2;
  } else if (item.market === "hk" && Array.isArray(raw.klines) && raw.klines.length >= 3) {
    heroTrendPointsAll = extractTrendPoints(raw.klines);
    const offerRef = hasNumber(raw.offerPriceValue) && Number(raw.offerPriceValue) > 0 ? Number(raw.offerPriceValue) : null;
    kBuyRef = offerRef;
    kPrefix = "HK$";
    kDigits = 2;
    if (heroTrendPointsAll.length >= 3 && offerRef) {
      heroSparkLegend.push({ tone: "buy", text: `发行价 HK$${offerRef.toFixed(2)}` });
    }
  }

  const clampMkt = item.market === "guru-stock"
    ? (raw.sourceMarket || "us")
    : (item.market === "gold" ? (kPrefix === "¥" ? "a" : "us") : item.market);
  const rawEndCandidate = item.market === "gold"
    ? ((kPrefix === "¥" ? (raw.quotes && raw.quotes.domestic && raw.quotes.domestic.asOf) : "")
      || (raw.quotes && raw.quotes.international && raw.quotes.international.asOf)
      || (raw.quotes && raw.quotes.domestic && raw.quotes.domestic.asOf)
      || raw.asOf)
    : (raw.quoteAsOf || raw.priceAsOf || raw.asOf || "");
  const rawEndDay = fmtMarketDate(rawEndCandidate, clampMkt) || toDay(snapshot && snapshot.updatedAt);
  const heroEndIso = rawEndDay && typeof clampTradingDateStr === "function"
    ? clampTradingDateStr(rawEndDay, clampMkt)
    : rawEndDay;
  if (heroTrendPointsAll.length >= 2) {
    const isLongHist = heroTrendPointsAll.length >= 120;
    const periodDefs = isLongHist
      ? [
          { id: "1m", label: "1月", header: "近1月", count: 22 },
          { id: "3m", label: "3月", header: "近3月", count: 65 },
          { id: "1y", label: "1年", header: "近1年", count: 252 },
        ]
      : (heroTrendPointsAll.length > 25
        ? [
            { id: "1m", label: "1月", header: "近1月", count: 22 },
            { id: "all", label: "全部", header: "近阶段", count: heroTrendPointsAll.length },
          ]
        : [
            { id: "all", label: "全部", header: item.market === "hk" ? "上市以来" : "近阶段", count: heroTrendPointsAll.length },
          ]);
    const defaultPeriod = isLongHist ? "3m" : "all";
    const trendMap = Object.create(null);
    for (const def of periodDefs) {
      const sliced = heroTrendPointsAll.slice(-def.count);
      const pack = buildTrendInteractive(sliced, {
        width: 640,
        height: 220,
        theme: "light",
        buyPrice: kBuyRef,
        sellPrice: kSellRef,
        unitPrefix: kPrefix,
        digits: kDigits,
        endDate: heroEndIso,
        market: clampMkt,
      });
      if (pack && pack.src) {
        trendMap[def.id] = { id: def.id, label: def.label, header: def.header, ...pack };
      }
    }
    const defPack = trendMap[defaultPeriod] || trendMap[periodDefs[0].id] || null;
    if (defPack) {
      base.hasHeroTrend = true;
      base.heroTrendDefaultPeriod = defPack.id;
      base.heroTrendPills = periodDefs.filter((d) => Boolean(trendMap[d.id])).map((d) => ({ id: d.id, label: d.label }));
      base._heroTrendMap = trendMap;
      base.heroTrend = {
        id: defPack.id,
        header: defPack.header,
        src: defPack.src,
        changePctText: defPack.changePctText,
        direction: defPack.direction,
        highText: defPack.highText,
        lowText: defPack.lowText,
        startDateText: defPack.startDateText,
        endDateText: defPack.endDateText,
      };
      heroSpark = defPack.src;
    }
  }

  const rawHeroKlines = item.market === "gold"
    ? (kPrefix === "¥"
      ? ((raw.klines && raw.klines.domestic) || (snapshot && snapshot.gold && snapshot.gold.klines && snapshot.gold.klines.domestic) || [])
      : ((raw.klines && raw.klines.international) || (snapshot && snapshot.gold && snapshot.gold.klines && snapshot.gold.klines.international) || []))
    : ((item.market === "us" || item.market === "a" || item.market === "hk" || item.market === "guru-stock") && Array.isArray(raw.klines) ? raw.klines : []);
  const minHeroKlines = (item.market === "hk" || item.market === "guru-stock") ? 3 : 8;
  if (Array.isArray(rawHeroKlines) && rawHeroKlines.length >= minHeroKlines) {
    const fmtK = (v) => `${kPrefix}${Number(v).toFixed(kDigits)}`;
    const dSrc = klineSvg(rawHeroKlines, { width: 640, height: 204, maxBars: 42, buyPrice: kBuyRef, sellPrice: kSellRef });
    const dPack = buildKlineInteractive(rawHeroKlines, { width: 640, height: 204, maxBars: 42, endDate: heroEndIso, market: clampMkt, buyPrice: kBuyRef, sellPrice: kSellRef, prefix: kPrefix, digits: kDigits });
    const dMeta = computeKlineMeta(rawHeroKlines, 42);
    const wkBars = (Array.isArray(raw.weekKlines) && raw.weekKlines.length >= 6)
      ? raw.weekKlines
      : aggregateWeeklyKlines(rawHeroKlines);
    const hasWeekK = wkBars.length >= 3;
    const wkMax = (Array.isArray(raw.weekKlines) && raw.weekKlines.length >= 6) ? 24 : 16;
    const wSrc = hasWeekK
      ? klineSvg(wkBars, { width: 640, height: 204, maxBars: wkMax, buyPrice: kBuyRef, sellPrice: kSellRef })
      : dSrc;
    const wPack = buildKlineInteractive(hasWeekK ? wkBars : rawHeroKlines, { width: 640, height: 204, maxBars: hasWeekK ? wkMax : 42, endDate: heroEndIso, market: clampMkt, isWeekly: hasWeekK, buyPrice: kBuyRef, sellPrice: kSellRef, prefix: kPrefix, digits: kDigits });
    const wMeta = computeKlineMeta(hasWeekK ? wkBars : rawHeroKlines, wkMax);
    base.hasHeroKline = Boolean(dSrc);
    base.hasHeroWeekKline = hasWeekK;
    base.heroKlineDailySrc = dSrc;
    base.heroKlineWeeklySrc = wSrc;
    base.heroKlineDailyAxis = dPack ? { yTicks: dPack.yTicks, startDate: dPack.startDate, endDate: dPack.endDate } : null;
    base.heroKlineWeeklyAxis = wPack ? { yTicks: wPack.yTicks, startDate: wPack.startDate, endDate: wPack.endDate } : null;
    base._heroDailyPoints = dPack ? dPack.points : [];
    base._heroWeeklyPoints = wPack ? wPack.points : [];
    base.heroKlineDailyLegend = dMeta ? {
      ma5Text: dMeta.ma5 != null ? `5日均 ${fmtK(dMeta.ma5)}` : "",
      ma20Text: dMeta.ma20 != null ? `20日均 ${fmtK(dMeta.ma20)}` : "",
    } : null;
    base.heroKlineWeeklyLegend = wMeta ? {
      ma5Text: wMeta.ma5 != null ? `5周均 ${fmtK(wMeta.ma5)}` : "",
      ma20Text: wMeta.ma20 != null ? `20周均 ${fmtK(wMeta.ma20)}` : "",
    } : null;
  }
  base.heroSpark = heroSpark;
  base.heroSparkLegend = heroSparkLegend;
  Object.assign(base, buildHeroVisualMeta(base, item, snapshot));
  if (!base.hkHero && !base.guruHero) {
    base.pbHero = buildUnifiedPbHero(base, item, snapshot);
  }
  base.keyStats = buildScreenKeyStats(base, item, snapshot);

  return base;
}

function buildUnifiedPbHero(base, item, snapshot) {
  const raw = (item && item.raw) || {};
  const tag = detailShortTag(item);
  const verdictText = (base.orderPlan && base.orderPlan.verdictBadge)
    || base.heroVerdict
    || base.primaryJudgment
    || "";
  const verdictTone = (base.orderPlan && base.orderPlan.verdictTone) || "caution";
  const code = base.hideCode ? "" : (base.displayCode || base.code || "");
  const title = base.title || item.name || "";
  const priceMain = base.heroFigure || "";
  const deltaText = base.heroDelta || "";
  const deltaTone = base.heroTone || "flat";

  if (item.market === "us" && raw.assetType !== "etf") {
    const fund = raw.fund || {};
    const sym = String(raw.symbol || item.code || "").toUpperCase();
    const gm = cleanUsGrossMargin(sym, fund.grossMargin);
    const hasRev = hasNumber(fund.revenueGrowth);
    const hasPm = hasNumber(fund.profitMargin);
    const kpi3Label = hasRev ? "营收增速" : (hasPm ? "净利率" : "近1年涨跌");
    const kpi3Val = hasRev
      ? formatPercent(fund.revenueGrowth)
      : (hasPm ? formatPercent(fund.profitMargin) : (hasNumber(raw.return1y) ? formatPercent(raw.return1y) : "待核"));
    const kpi3Sub = gm != null
      ? `毛利率 ${Number(gm).toFixed(0)}%`
      : (hasRev && hasPm ? `净利率 ${Number(fund.profitMargin).toFixed(0)}%` : "");
    return {
      marketBadge: "美股个股",
      subTag: tag || "核心标的",
      title,
      code,
      verdictText,
      verdictTone,
      priceMain,
      deltaText,
      deltaTone,
      kpis: [
        { key: "mcap", label: "总市值", value: hasNumber(fund.marketCap) ? `$${formatLarge(fund.marketCap)}` : "待核", sub: "" },
        { key: "pe", label: "市盈率", value: hasNumber(fund.pe) && Number(fund.pe) > 0 ? `${Number(fund.pe).toFixed(1)}倍` : "待核", sub: "" },
        { key: "growth", label: kpi3Label, value: kpi3Val, sub: kpi3Sub },
      ],
    };
  }

  if (item.market === "us" && raw.assetType === "etf") {
    const meta = raw.etfMeta || {};
    const history = (Array.isArray(raw.history) ? raw.history : [])
      .map((v) => (v && typeof v === "object" ? Number(v.close) : Number(v)))
      .filter((v) => Number.isFinite(v) && v > 0);
    const range = historyStats(history);
    const hi52 = hasNumber(raw.high52w) ? Number(raw.high52w) : (range ? range.high : null);
    const lo52 = hasNumber(raw.low52w) ? Number(raw.low52w) : (range ? range.low : null);
    const quote = hasNumber(raw.price) ? Number(raw.price) : null;
    const pos52 = (quote != null && hi52 != null && lo52 != null && hi52 > lo52)
      ? Math.max(0, Math.min(100, Math.round(((quote - lo52) / (hi52 - lo52)) * 100)))
      : null;
    const ret1yVal = hasNumber(raw.return1y)
      ? formatPercent(raw.return1y)
      : (range ? formatPercent(((history[history.length - 1] - history[0]) / history[0]) * 100) : "待核");
    if (raw.isIndex) {
      const etfShort = String(meta.etfTicker || "VOO / QQQ").split("/")[0].trim();
      return {
        marketBadge: "美股指数",
        subTag: meta.shortTag || "核心基准",
        title,
        code,
        verdictText,
        verdictTone,
        priceMain,
        deltaText,
        deltaTone,
        kpis: [
          { key: "r1y", label: "近1年涨跌", value: ret1yVal, sub: "" },
          { key: "etf", label: "对应宽基ETF", value: etfShort, sub: "" },
          { key: "pos", label: "52周分位", value: pos52 != null ? `${pos52}%` : "待核", sub: hasNumber(raw.drawdown52w) ? `距高 ${Number(raw.drawdown52w).toFixed(1)}%` : "" },
        ],
      };
    }
    const erVal = hasNumber(raw.expenseRatio) ? `${Number(raw.expenseRatio).toFixed(2)}%` : (meta.expenseRatio || "以公告为准");
    const dyVal = hasNumber(raw.dividendYield) && Number(raw.dividendYield) > 0 ? `${Number(raw.dividendYield).toFixed(2)}%` : "随成分派发";
    return {
      marketBadge: "美股ETF",
      subTag: meta.shortTag || "分散配置",
      title,
      code,
      verdictText,
      verdictTone,
      priceMain,
      deltaText,
      deltaTone,
      kpis: [
        { key: "er", label: "年管理费", value: erVal, sub: "" },
        { key: "dy", label: "年化股息率", value: dyVal, sub: meta.freq || "" },
        { key: "r1y", label: "近1年涨跌", value: ret1yVal, sub: "" },
      ],
    };
  }

  if (item.market === "a" && raw.assetType === "fund") {
    const idxShort = String(raw.trackingIndex || "红利指数").replace(/指数$/, "");
    const dyVal = hasNumber(raw.dividendYield) && Number(raw.dividendYield) > 0 ? `${Number(raw.dividendYield).toFixed(2)}%` : "以公告为准";
    return {
      marketBadge: "红利ETF",
      subTag: idxShort,
      title,
      code,
      verdictText,
      verdictTone,
      priceMain,
      deltaText,
      deltaTone,
      kpis: [
        { key: "dy", label: "参考年息", value: dyVal, sub: "" },
        { key: "r1y", label: "近1年涨跌", value: hasNumber(raw.return1y) ? formatPercent(raw.return1y) : "待核", sub: "" },
        { key: "tax", label: "交易税负", value: "0印花税", sub: "免红利税" },
      ],
    };
  }

  if (item.market === "a") {
    const hy = raw.historicalDividendYield;
    const stab = getDividendStability(raw, { asOf: (snapshot && snapshot.updatedAt) || raw.priceAsOf || raw.asOf });
    const hasHy = Boolean(hy && hasNumber(hy.yieldPercent));
    const yNum = hasHy ? Number(hy.yieldPercent) : null;
    const stabVal = stab && Array.isArray(stab.years) && stab.years.length >= 3
      ? (stab.decreaseCount === 0 ? `连稳 ${stab.years.length}年` : `收录 ${stab.years.length}年`)
      : (stab && stab.score != null ? `稳定度 ${stab.score}分` : "待核");
    const stabSub = stab && stab.score != null && Array.isArray(stab.years) && stab.years.length >= 3
      ? `稳定度 ${stab.score}分`
      : "";
    return {
      marketBadge: "A股收息",
      subTag: tag || "收息龙头",
      title,
      code,
      verdictText,
      verdictTone,
      priceMain,
      deltaText,
      deltaTone,
      kpis: [
        { key: "yield", label: "税前股息率", value: hasHy ? `${yNum.toFixed(2)}%` : "待核", sub: hasHy && hy.year ? `${hy.year}年度` : "" },
        { key: "cash10w", label: "10万年领(税前)", value: hasHy ? `¥${Math.round(yNum * 1000).toLocaleString("en-US")}` : "待核", sub: "" },
        { key: "stab", label: "分红记录", value: stabVal, sub: stabSub },
      ],
    };
  }

  if (item.market === "gold") {
    const intlQuote = (raw.quotes && raw.quotes.international) || {};
    const domClose = domesticGoldClose(raw);
    const domQuote = (raw.quotes && raw.quotes.domestic) || {};
    const domP = (domClose && domClose.price) || domQuote.price;
    const intlP = intlQuote.price;
    const fxP = raw.quotes && raw.quotes.usdCny && raw.quotes.usdCny.price;
    const etf518 = (raw.quotes && raw.quotes.etf518880) || {};
    const etfGld = (raw.quotes && raw.quotes.etf) || {};
    const conv = (hasNumber(intlP) && hasNumber(fxP) && Number(fxP) > 0)
      ? (Number(intlP) * Number(fxP)) / 31.1034768
      : null;
    const spreadSub = (conv != null && hasNumber(domP))
      ? (Number(domP) <= conv ? `国内便宜 ¥${Math.abs(Number(domP) - conv).toFixed(1)}` : `国内高出 ¥${(Number(domP) - conv).toFixed(1)}`)
      : "";
    return {
      marketBadge: "黄金追踪",
      subTag: "上海金主锚",
      title,
      code: "",
      verdictText,
      verdictTone,
      priceMain,
      deltaText,
      deltaTone,
      kpis: [
        {
          key: "intl",
          label: "国际金/盎司",
          value: hasNumber(intlP) ? `$${Math.round(Number(intlP)).toLocaleString("en-US")}` : "待核",
          sub: hasNumber(intlQuote.changePercent) ? `当日 ${formatPercent(intlQuote.changePercent)}` : "",
        },
        {
          key: "parity",
          label: "国际折算",
          value: conv != null ? `¥${conv.toFixed(1)}/克` : "待核",
          sub: spreadSub,
        },
        {
          key: "etf",
          label: "黄金ETF",
          value: hasNumber(etf518.price) ? `¥${Number(etf518.price).toFixed(3)}` : (hasNumber(etfGld.price) ? `$${Number(etfGld.price).toFixed(1)}` : "518880"),
          sub: hasNumber(etf518.price) ? `518880${hasNumber(etf518.changePercent) ? ` ${formatPercent(etf518.changePercent)}` : ""}` : "美股GLD",
        },
      ],
    };
  }

  if (item.market === "guru-stock") {
    const pfx = raw.currencyPrefix || (raw.currency === "HKD" ? "HK$" : (raw.currency === "CNY" ? "¥" : "$"));
    const srcMkt = raw.sourceMarket || "us";
    const holders = Array.isArray(base.holdings) ? base.holdings : [];
    const fmt52 = (v) => {
      const n = Number(v);
      return n >= 100 ? String(Math.round(n)) : n.toFixed(1).replace(/\.0$/, "");
    };
    const rangeText = (hasNumber(raw.low52w) && hasNumber(raw.high52w))
      ? `${pfx}${fmt52(raw.low52w)}–${fmt52(raw.high52w)}`
      : "待核";
    return {
      marketBadge: "机构重仓",
      subTag: srcMkt === "hk" ? "港股蓝筹" : (srcMkt === "a" ? "A股龙头" : "美股蓝筹"),
      title,
      code,
      verdictText: holders.length ? `${holders.length}家机构重仓` : "机构重仓股",
      verdictTone: "worth",
      priceMain,
      deltaText,
      deltaTone,
      kpis: [
        { key: "cnt", label: "重仓机构数", value: holders.length ? `${holders.length} 家` : "跟踪中", sub: "" },
        { key: "top", label: "最高单家仓位", value: holders[0] ? holders[0].weightText : "待核", sub: holders[0] ? holders[0].shortName : "" },
        { key: "r52", label: "52周区间", value: rangeText, sub: "" },
      ],
    };
  }

  if (item.market === "guru" && raw.overlap && Array.isArray(raw.overlap.holders)) {
    const holders = Array.isArray(base.holdings) ? base.holdings : [];
    const markets = [...new Set(holders.map((h) => h && h.market).filter(Boolean))];
    const quoteHit = findGuruQuote(snapshot, String(raw.overlap.symbol || item.code || "").trim().toUpperCase(), title);
    const livePx = quoteHit && quoteHit.quote && hasNumber(quoteHit.quote.price)
      ? `${quoteHit.quote.currency === "HKD" ? "HK$" : (quoteHit.quote.currency === "CNY" ? "¥" : "$")}${Number(quoteHit.quote.price).toFixed(2)}`
      : "";
    return {
      marketBadge: "多机构重叠",
      subTag: markets.join(" / ") || "跨市场共识",
      title,
      code,
      verdictText: "多机构交叉重仓",
      verdictTone: "worth",
      priceMain: livePx || `${holders.length} 家重仓`,
      deltaText: "",
      deltaTone: "flat",
      kpis: [
        { key: "cnt", label: "重仓机构数", value: `${holders.length} 家`, sub: "" },
        { key: "top", label: "最高单家仓位", value: holders[0] ? holders[0].weightPctText : "—", sub: holders[0] ? holders[0].shortName : "" },
        { key: "mkt", label: "涉及市场", value: markets.join("/") || "多市场", sub: "" },
      ],
    };
  }

  return null;
}

function buildScreenKeyStats(base, item, snapshot) {
  const raw = (item && item.raw) || {};
  const push = (list, k, v) => {
    if (k && v && !isSparseValue(v) && v !== "暂缺" && v !== "—") list.push([k, String(v)]);
  };
  const out = [];
  if (item.market === "us" && raw.assetType !== "etf") {
    const fund = raw.fund || {};
    const sym = String(raw.symbol || item.code || "").toUpperCase();
    const isBank = US_BANK_SYMBOLS.has(sym);
    const gm = cleanUsGrossMargin(sym, fund.grossMargin);
    const ocf = !isBank && hasNumber(fund.operatingCashFlow) ? Number(fund.operatingCashFlow) : null;
    const capex = !isBank && hasNumber(fund.capitalExpenditures) ? Math.abs(Number(fund.capitalExpenditures)) : null;
    const fcf = !isBank
      ? (hasNumber(fund.freeCashFlow) ? Number(fund.freeCashFlow) : (ocf != null && capex != null ? ocf - capex : null))
      : null;
    // pbHero 已展示：总市值 / 市盈率 / 营收增速(含毛利率或净利率副标)，此处仅展示非重复核心指标
    push(out, "52周高低", (hasNumber(raw.low52w) && hasNumber(raw.high52w)) ? `$${Number(raw.low52w).toFixed(0)}–$${Number(raw.high52w).toFixed(0)}` : "");
    push(out, "距52周高点", hasNumber(raw.drawdown52w) ? `${Number(raw.drawdown52w).toFixed(1)}%` : "");
    if (fcf != null) push(out, "自由现金流", `${fcf < 0 ? "-" : ""}$${formatLarge(Math.abs(fcf))}`);
    else if (hasNumber(fund.roe)) push(out, "净资产回报", formatPercent(fund.roe));
    if (gm != null && hasNumber(fund.profitMargin)) push(out, "净利率", formatPercent(fund.profitMargin));
    else if (hasNumber(fund.roe) && fcf != null) push(out, "净资产回报", formatPercent(fund.roe));
    if (hasNumber(raw.return1y) && hasNumber(fund.revenueGrowth)) push(out, "近1年涨跌", formatPercent(raw.return1y));
    if (hasNumber(raw.price)) push(out, "1股门槛", `约 $${Math.round(Number(raw.price)).toLocaleString("en-US")}`);
  } else if (item.market === "us" && raw.assetType === "etf") {
    if (raw.isIndex) {
      // pbHero 已展示：近1年涨跌 / 对应宽基ETF / 52周分位
      push(out, "52周高低", (hasNumber(raw.low52w) && hasNumber(raw.high52w))
        ? `${Math.round(Number(raw.low52w)).toLocaleString("en-US")}–${Math.round(Number(raw.high52w)).toLocaleString("en-US")}`
        : "");
      push(out, "指数定位", raw.etfMeta && raw.etfMeta.shortTag ? raw.etfMeta.shortTag : "");
      push(out, "编制机构", raw.etfMeta && raw.etfMeta.issuer ? raw.etfMeta.issuer : "");
    } else {
      // pbHero 已展示：年管理费 / 年化股息率(含派息节奏) / 近1年涨跌
      push(out, "52周高低", (hasNumber(raw.low52w) && hasNumber(raw.high52w)) ? `$${Number(raw.low52w).toFixed(0)}–$${Number(raw.high52w).toFixed(0)}` : "");
      push(out, "距52周高点", hasNumber(raw.drawdown52w) ? `${Number(raw.drawdown52w).toFixed(1)}%` : "");
      if (hasNumber(raw.price)) push(out, "1股门槛", `约 $${Math.round(Number(raw.price)).toLocaleString("en-US")}`);
      push(out, "管理机构", raw.etfMeta && raw.etfMeta.issuer ? raw.etfMeta.issuer : "");
    }
  } else if (item.market === "a" && raw.assetType === "fund") {
    // pbHero 已展示：参考年息 / 近1年涨跌 / 交易税负
    const fCloses = (Array.isArray(raw.history) ? raw.history : [])
      .map((v) => Number(v?.close ?? v))
      .filter((v) => Number.isFinite(v) && v > 0);
    push(out, "跟踪指数", String(raw.trackingIndex || "红利指数").replace(/指数$/, ""));
    if (fCloses.length >= 5) {
      push(out, "近1年高低", `¥${Math.min(...fCloses).toFixed(3)}–¥${Math.max(...fCloses).toFixed(3)}`);
    }
    if (hasNumber(raw.currentPrice)) {
      push(out, "一手门槛", `约 ¥${Math.round(Number(raw.currentPrice) * 100)}`);
    }
    push(out, "管理与托管", raw.expenseRatio ? String(raw.expenseRatio).replace(/管理费\s*|托管费\s*/g, "") : "");
  } else if (item.market === "a" && raw.assetType !== "fund") {
    // pbHero 已展示：税前股息率 / 10万年领(税前) / 分红记录与稳定度
    const fin = raw.financials || {};
    const hy = raw.historicalDividendYield;
    if (hy && hasNumber(hy.dividendPerShare)) {
      push(out, "每股分红", `¥${Number(hy.dividendPerShare).toFixed(2)}/股`);
    }
    push(out, "分红派息率", hasNumber(fin.payoutRatio) ? `${Number(fin.payoutRatio).toFixed(0)}%` : "");
    if (hasNumber(raw.pe) && hasNumber(raw.pb)) {
      push(out, "市盈/市净率", `${Number(raw.pe).toFixed(1)} / ${Number(raw.pb).toFixed(2)}倍`);
    } else if (hasNumber(raw.pb)) {
      push(out, "市净率", `${Number(raw.pb).toFixed(2)}倍`);
    }
    push(out, "总市值", hasNumber(raw.marketCap) ? `¥${formatLarge(raw.marketCap)}` : "");
    if (hasNumber(raw.currentPrice)) {
      push(out, "一手门槛", `约 ¥${Math.round(Number(raw.currentPrice) * 100).toLocaleString("en-US")}`);
    }
  } else if (item.market === "hk") {
    const ended = item.group === "ended";
    const rev = raw.historicalReview || {};
    const lot = raw.boardLot || (raw.boardLotShares ? `${raw.boardLotShares}股` : "");
    if (ended) {
      push(out, "发行价", raw.offerPrice ? String(raw.offerPrice) : "");
      push(out, "暗盘涨跌", hasNumber(rev.greyMarketChange) ? formatPercent(rev.greyMarketChange) : "");
      push(out, "首日涨跌", hasNumber(rev.firstDayChange) ? formatPercent(rev.firstDayChange) : "");
      push(out, "公开超购", hasNumber(raw.publicOversubscription) ? `${Math.round(Number(raw.publicOversubscription)).toLocaleString("en-US")}倍` : "");
      push(out, "一手中签", hasNumber(raw.oneLotRate) ? `${Number(raw.oneLotRate).toFixed(1)}%` : "");
      push(out, "大机构锁仓", hasNumber(raw.cornerstonePercent) ? `${Number(raw.cornerstonePercent).toFixed(1)}%` : "");
    } else {
      const spShort = normalizeDetailSponsorShort((Array.isArray(raw.sponsorNames) && raw.sponsorNames[0]) || raw.sponsor || "");
      const csCount = cleanDetailCornerstones(raw.cornerstoneInvestors).length;
      const pubLots = (hasNumber(raw.publicOfferShares) && hasNumber(raw.boardLotShares) && Number(raw.boardLotShares) > 0)
        ? Math.round(Number(raw.publicOfferShares) / Number(raw.boardLotShares))
        : null;
      push(out, "招股价", raw.offerPrice ? `HK$${String(raw.offerPrice).replace(/港元|HK\$/gi, "").trim()}` : "");
      push(out, "一手本金", hasNumber(raw.entryFee) ? `HK$${Math.round(Number(raw.entryFee)).toLocaleString("en-US")}${lot ? `(${lot.replace(/股$/, "")}股)` : ""}` : "");
      push(out, "大机构锁仓", hasNumber(raw.cornerstonePercent) ? `${Number(raw.cornerstonePercent).toFixed(1)}%${csCount ? `·${csCount}家` : ""}` : (csCount ? `${csCount}家大机构` : ""));
      push(out, "公开发售", pubLots ? `${pubLots.toLocaleString("en-US")}手` : (hasNumber(raw.publicOfferShares) ? `${formatLarge(raw.publicOfferShares)}股` : ""));
      push(out, "主保荐人", spShort || "");
      const dl = raw.offerDeadline ? String(raw.offerDeadline).slice(5) : "";
      const ld = raw.listingDate ? String(raw.listingDate).slice(5) : "";
      push(out, "截止/上市", (dl && ld) ? `${dl}截·${ld}上市` : (ld || dl));
    }
  } else if (item.market === "guru-stock") {
    // pbHero 已展示：重仓机构数 / 最高单家仓位 / 52周区间 / 日期，此处仅放非重复核心项
    const pfx = raw.currencyPrefix || (raw.currency === "HKD" ? "HK$" : (raw.currency === "CNY" ? "¥" : "$"));
    const srcMkt = raw.sourceMarket || "us";
    const mktName = srcMkt === "hk" ? "港股" : (srcMkt === "a" ? "A股" : "美股");
    const curName = (raw.currency === "HKD" || srcMkt === "hk") ? "港元" : ((raw.currency === "CNY" || srcMkt === "a") ? "人民币" : "美元");
    push(out, "交易市场", mktName);
    push(out, "计价币种", curName);
    push(out, "昨收参考", hasNumber(raw.previousClose) ? `${pfx}${Number(raw.previousClose).toFixed(2)}` : "");
    if (hasNumber(raw.price) && hasNumber(raw.low52w) && hasNumber(raw.high52w) && Number(raw.high52w) > Number(raw.low52w)) {
      const p52 = Math.max(0, Math.min(100, Math.round(((Number(raw.price) - Number(raw.low52w)) / (Number(raw.high52w) - Number(raw.low52w))) * 100)));
      push(out, "52周位置", `${p52}% 分位`);
    }
  } else if (item.market === "gold") {
    // pbHero 已展示：上海金 / 国际金($/盎司) / 折算克价+国内折溢价 / 黄金ETF 518880
    const intlP = raw.quotes?.international?.price;
    const silverP = raw.quotes?.silver?.price;
    const fxP = raw.quotes?.usdCny?.price;
    const shuibeiP = raw.quotes?.shuibei?.price;
    const etfGldP = raw.quotes?.etf?.price;
    const domClose = domesticGoldClose(raw);
    const domP = (domClose && domClose.price) || raw.quotes?.domestic?.price;
    push(out, "10克金条约", hasNumber(domP) ? `¥${Math.round(Number(domP) * 10).toLocaleString("en-US")}` : "");
    if (hasNumber(intlP) && hasNumber(silverP) && Number(silverP) > 0) {
      push(out, "金银比", `${(Number(intlP) / Number(silverP)).toFixed(1)}倍`);
    }
    const realY = (raw.indicators || []).find((x) => x && x.id === "realYield");
    push(out, "美债实际利率", realY && hasNumber(realY.value) ? `${Number(realY.value).toFixed(2)}%` : "");
    push(out, "美元兑人民币", hasNumber(fxP) ? Number(fxP).toFixed(2) : "");
    if (hasNumber(shuibeiP)) push(out, "水贝参考价", `¥${Math.round(Number(shuibeiP))}/克`);
    if (hasNumber(etfGldP)) push(out, "美股黄金ETF", `GLD $${Number(etfGldP).toFixed(1)}`);
  } else if (item.market === "guru") {
    if (raw.overlap) return [];
    const profile = raw.profile || {};
    const holds = Array.isArray(raw.holdings) ? raw.holdings : [];
    const top5Pct = holds.slice(0, 5).reduce((s, h) => s + (hasNumber(h?.weight) ? Number(h.weight) : 0), 0);
    const pVal = formatPortfolioMoney(raw.portfolioValue, item.group === "a" ? "¥" : "$");
    const repTotal = Number(raw.positionCoverage && raw.positionCoverage.reportedHoldings) || holds.length;
    const changedN = holds.filter(isPositionChange).length;
    const soldN = Array.isArray(raw.sold) ? raw.sold.length : 0;
    const perfStr = profile.performanceValue
      ? String(profile.performanceValue).replace(/\s*年化$/u, "")
      : (raw.performance && hasNumber(raw.performance.annualized) ? `${Number(raw.performance.annualized).toFixed(1)}%` : "");
    push(out, "长期参考年化", perfStr);
    push(out, "组合披露规模", pVal || "");
    push(out, "前5重仓集中", top5Pct > 0 ? `${top5Pct.toFixed(1)}%` : "");
    push(out, "申报持仓总数", `${repTotal} 只`);
    push(out, "本季调仓动作", raw.isLive ? `${changedN}只变动 · ${soldN}只清仓` : `${changedN}只变动`);
    push(out, "持仓报告期", dayText(raw.reportDate || profile.report) || "");
  }
  if (out.length >= 2) return out.slice(0, 6);
  return (base.metrics || [])
    .filter((row) => row && !/^(历史报价|现价|报价日涨跌|今日|近5个交易日涨跌|近 60 日最低|近 60 日最高|税前历史股息率|计算所用报价|报价日期)$/.test(String(row[0] || "")))
    .slice(0, 6);
}

function detailShortTag(item) {
  const map = {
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
    "600938": "海上油气",
    "600377": "高速公路",
    "600585": "水泥龙头",
    "600011": "火电绿电",
    "601166": "股份银行",
    "600019": "钢铁龙头",
    "515180": "中证红利ETF",
    "512890": "红利低波ETF",
    "510880": "上证红利ETF",
  };
  const cleanId = String((item && item.id) || "").replace(/\.(SH|SZ|HK)$/i, "").toUpperCase();
  const cleanCode = String((item && item.code) || "").replace(/\.(SH|SZ|HK)$/i, "").toUpperCase();
  if (map[cleanId]) return map[cleanId];
  if (map[cleanCode]) return map[cleanCode];
  const raw = (item && item.raw) || {};
  if (raw.industry) return String(raw.industry).split(/[\/、·,，]/)[0].trim().slice(0, 6);
  return "";
}

function buildHeroVisualMeta(base, item, snapshot) {
  const raw = (item && item.raw) || {};
  const tag = detailShortTag(item);
  let displayCode = "";
  const heroTags = [];
  let heroRange = null;
  let heroStages = [];
  let heroVerdict = "";
  const posWord = (p) => (p <= 25 ? "偏低" : (p >= 75 ? "偏高" : "居中"));

  if (item.market === "us") {
    displayCode = String(base.code || item.code || item.id || "").toUpperCase();
    if (raw.assetType === "etf") {
      const meta = raw.etfMeta || {};
      if (meta.shortTag) heroTags.push(meta.shortTag);
      if (raw.isIndex) {
        if (meta.etfHint) heroTags.push(meta.etfHint);
        if (hasNumber(raw.return1y)) heroTags.push(`近1年 ${formatPercent(raw.return1y)}`);
      } else {
        if (hasNumber(raw.expenseRatio)) heroTags.push(`年费 ${Number(raw.expenseRatio).toFixed(2)}%`);
        if (hasNumber(raw.dividendYield) && Number(raw.dividendYield) > 0) heroTags.push(`年息 ${Number(raw.dividendYield).toFixed(2)}%`);
        else heroTags.push("1股起买");
      }
    } else {
      const fund = raw.fund || {};
      const heroGm = cleanUsGrossMargin(displayCode, fund.grossMargin);
      if (tag) heroTags.push(tag);
      heroTags.push("1股起买");
      if (hasNumber(fund.pe) && Number(fund.pe) > 0) heroTags.push(`市盈率 ${Number(fund.pe).toFixed(0)}倍`);
      if (heroGm != null) heroTags.push(`毛利 ${Number(heroGm).toFixed(0)}%`);
    }
    const closes = (Array.isArray(raw.history) ? raw.history : [])
      .map((entry) => Number(entry && entry.close != null ? entry.close : entry))
      .filter((v) => Number.isFinite(v) && v > 0);
    const quote = hasNumber(raw.price) ? Number(raw.price) : null;
    if (closes.length >= 5 && quote != null) {
      const lo = Math.min(...closes);
      const hi = Math.max(...closes);
      if (hi > lo) {
        const pos = Math.max(0, Math.min(100, Math.round(((quote - lo) / (hi - lo)) * 100)));
        const fmtB = (v) => (raw.isIndex ? Math.round(v).toLocaleString("en-US") : `$${v.toFixed(0)}`);
        heroRange = {
          lowLabel: `低 ${fmtB(lo)}`,
          midLabel: `近${closes.length}日${posWord(pos)}（${pos}%）`,
          highLabel: `高 ${fmtB(hi)}`,
          percent: pos,
        };
      }
    }
    heroVerdict = (base.orderPlan && base.orderPlan.verdictBadge)
      || (base.dynamics && base.dynamics.eventVerified ? "有新财报动态" : (heroRange ? `近3月${posWord(heroRange.percent)}区` : "走势对照"));
  } else if (item.market === "a") {
    const rawC = String(base.code || item.code || item.id || "").trim();
    displayCode = /\.(SH|SZ)$/i.test(rawC) ? rawC.toUpperCase() : (/^6|^5/.test(rawC) ? `${rawC}.SH` : `${rawC}.SZ`);
    if (tag) heroTags.push(tag);
    const p = hasNumber(raw.currentPrice) ? Number(raw.currentPrice) : null;
    if (raw.assetType === "fund") {
      heroTags.push("分散高息股");
      if (p != null) heroTags.push(`一手 ¥${Math.round(p * 100)}`);
      heroVerdict = "一篮子高息股";
    } else {
      const stab = getDividendStability(raw, { asOf: (snapshot && snapshot.updatedAt) || raw.priceAsOf || raw.asOf });
      if (stab.decreaseCount === 0 && stab.observedYears.length >= 5) heroTags.push("5年0降息");
      else if (stab.score != null) heroTags.push(`稳定度 ${stab.score}分`);
      if (p != null) heroTags.push(`一手 ¥${Math.round(p * 100).toLocaleString("en-US")}`);
      if (raw.historicalDividendYield && hasNumber(raw.historicalDividendYield.yieldPercent)) {
        heroTags.push(`投1万年息 ¥${Math.round(Number(raw.historicalDividendYield.yieldPercent) * 100)}`);
        heroVerdict = (base.orderPlan && base.orderPlan.verdictBadge)
          || (stab.decreaseCount === 0 && stab.observedYears.length >= 5 ? "5年连续派息" : "历年现金分红");
      } else {
        heroVerdict = (base.orderPlan && base.orderPlan.verdictBadge) || "分红记录核对";
      }
    }
    const closes = (Array.isArray(raw.history) ? raw.history : [])
      .map((entry) => Number(entry && entry.close != null ? entry.close : entry))
      .filter((v) => Number.isFinite(v) && v > 0);
    if (closes.length >= 5 && p != null) {
      const lo = Math.min(...closes);
      const hi = Math.max(...closes);
      if (hi > lo) {
        const digits = raw.assetType === "fund" ? 3 : 2;
        const pos = Math.max(0, Math.min(100, Math.round(((p - lo) / (hi - lo)) * 100)));
        heroRange = {
          lowLabel: `低 ¥${lo.toFixed(digits)}`,
          midLabel: `近${closes.length}日${posWord(pos)}（${pos}%）`,
          highLabel: `高 ¥${hi.toFixed(digits)}`,
          percent: pos,
        };
      }
    }
  } else if (item.market === "hk") {
    const rawC = String(base.code || item.code || item.id || "").replace(/\.HK$/i, "").trim();
    displayCode = rawC ? `${rawC}.HK` : "";
    const stage = base.stageInfo || {};
    if (tag) heroTags.push(tag);
    if (hasNumber(raw.entryFee)) heroTags.push(`一手 HK$${Math.round(Number(raw.entryFee)).toLocaleString("en-US")}`);
    if (hasNumber(raw.cornerstonePercent)) heroTags.push(`大机构锁仓 ${Number(raw.cornerstonePercent).toFixed(0)}%`);
    if (stage.offerDeadline && !stage.ended) heroTags.push(`截止 ${String(stage.offerDeadline).slice(5, 10)}`);
    const stepIdx = stage.ended ? 3 : (item.group === "settled" ? 2 : (stage.deadlinePassed ? 1 : 0));
    if (!base.hasHeroKline) {
      heroStages = ["招股", "截止", "配发", "上市"].map((label, idx) => ({
        label,
        state: idx < stepIdx ? "done" : (idx === stepIdx ? "now" : "todo"),
      }));
    } else if (Array.isArray(raw.klines) && raw.klines.length >= 5 && hasNumber(raw.currentPrice)) {
      const hkLo = Math.min(...raw.klines.map((b) => Number(b[2])).filter((v) => v > 0));
      const hkHi = Math.max(...raw.klines.map((b) => Number(b[1])).filter((v) => v > 0));
      const curP = Number(raw.currentPrice);
      if (hkHi > hkLo) {
        const pos = Math.max(0, Math.min(100, Math.round(((curP - hkLo) / (hkHi - hkLo)) * 100)));
        heroRange = {
          lowLabel: `低 HK$${hkLo.toFixed(2)}`,
          midLabel: `上市${raw.klines.length}日${posWord(pos)}（${pos}%）`,
          highLabel: `高 HK$${hkHi.toFixed(2)}`,
          percent: pos,
        };
      }
    }
    heroVerdict = base._hkUnifiedVerdict || (stage.ended
      ? "已上市复盘"
      : (stage.deadlinePassed ? "认购已截止" : "谨慎参与"));
  } else if (item.market === "gold") {
    displayCode = "纽约期金 · 上海金";
    heroTags.push("纽约期金", "上海金", "黄金ETF对照");
    heroVerdict = "国内外金价对照";
    const intlSeries = historicalGoldSeries(raw, "international");
    const vals = (intlSeries.rows || []).map((r) => Number(r.close)).filter(Number.isFinite);
    if (vals.length >= 5) {
      const lo = Math.min(...vals);
      const hi = Math.max(...vals);
      const last = vals[vals.length - 1];
      if (hi > lo) {
        const pos = Math.max(0, Math.min(100, Math.round(((last - lo) / (hi - lo)) * 100)));
        heroRange = {
          lowLabel: `低 $${lo.toFixed(0)}`,
          midLabel: `近${vals.length}日${posWord(pos)}（${pos}%）`,
          highLabel: `高 $${hi.toFixed(0)}`,
          percent: pos,
        };
      }
    }
  } else if (item.market === "guru-stock") {
    const pfx = raw.currencyPrefix || (raw.currency === "HKD" ? "HK$" : (raw.currency === "CNY" ? "¥" : "$"));
    const srcMkt = raw.sourceMarket || "us";
    displayCode = String(raw.symbol || item.code || item.id || "").toUpperCase();
    heroTags.push(srcMkt === "hk" ? "港股蓝筹" : (srcMkt === "a" ? "A股龙头" : "美股蓝筹"));
    if (base.holdings && base.holdings.length) heroTags.push(`${base.holdings.length}家机构重仓`);
    if (raw.asOf) heroTags.push(`截至 ${fmtMarketDate(raw.asOf, srcMkt)}`);
    heroVerdict = "机构重仓行情";
    const closes = (Array.isArray(raw.history) ? raw.history : [])
      .map((v) => Number(v && typeof v === "object" ? v.close : v))
      .filter((v) => Number.isFinite(v) && v > 0);
    const quote = hasNumber(raw.price) ? Number(raw.price) : null;
    if (closes.length >= 5 && quote != null) {
      const lo = Math.min(...closes);
      const hi = Math.max(...closes);
      if (hi > lo) {
        const pos = Math.max(0, Math.min(100, Math.round(((quote - lo) / (hi - lo)) * 100)));
        heroRange = {
          lowLabel: `低 ${pfx}${lo.toFixed(1)}`,
          midLabel: `近${closes.length}日${posWord(pos)}（${pos}%）`,
          highLabel: `高 ${pfx}${hi.toFixed(1)}`,
          percent: pos,
        };
      }
    }
    return { displayCode, heroTags: heroTags.slice(0, 3), heroRange, heroStages, heroVerdict, heroSectorMix: [] };
  } else if (item.market === "guru") {
    if (raw.overlap && Array.isArray(raw.overlap.holders)) {
      displayCode = String(raw.overlap.symbol || item.code || "").toUpperCase();
      heroTags.push(`${raw.overlap.holders.length}家机构重仓`);
      const markets = [...new Set(raw.overlap.holders.map((h) => h && h.market).filter(Boolean))];
      if (markets.length) heroTags.push(markets.join("/"));
      heroVerdict = "多机构交叉重仓";
      return { displayCode, heroTags: heroTags.slice(0, 3), heroRange, heroStages, heroVerdict, heroSectorMix: [] };
    }
    const primarySrc = String(raw.source || "");
    const fallbackSrc = `${(raw.profile && raw.profile.report) || ""} ${(raw.profile && raw.profile.sourceName) || ""}`;
    displayCode = raw.isLive
      ? "美国证监会披露"
      : (/月度|月报|Factsheet/i.test(primarySrc)
        ? "基金月报披露"
        : (/半年报/i.test(primarySrc)
          ? "基金半年报披露"
          : (/季报|定期报告/i.test(primarySrc)
            ? "基金季报披露"
            : (/月度|月报|Factsheet/i.test(fallbackSrc) ? "基金月报披露" : (/半年报/i.test(fallbackSrc) ? "基金半年报披露" : "基金季报披露")))));
    const profile = raw.profile || {};
    if (profile.org) heroTags.push(profile.org);
    if (profile.marketLabel) heroTags.push(profile.marketLabel);
    if (raw.reportDate) {
      const repStr = String(raw.reportDate).slice(0, 10);
      const repT = Date.parse(`${repStr}T00:00:00Z`);
      const refT = Date.parse((snapshot && snapshot.updatedAt) || "") || Date.now();
      const isOld = Number.isFinite(repT) && (refT - repT) / 86400000 > 190;
      heroTags.push(`期至 ${repStr}${isOld ? "·旧期" : ""}`);
    }
    heroVerdict = "公开重仓披露";
    const gHolds = Array.isArray(raw.holdings) ? raw.holdings.slice(0, 10) : [];
    const secAgg = new Map();
    const inferSec = (str) => {
      if (/腾讯|阿里|美团|拼多多|网易|谷歌|META|微软|亚马逊|百度|京东|APPLE|AAPL|MSFT|GOOG|AMZN/i.test(str)) return "科技互联网";
      if (/台积电|英伟达|博通|半导体|阿斯麦|NVDA|TSM|AVGO|ASML|AMD/i.test(str)) return "芯片算力";
      if (/茅台|五粮液|可口可乐|消费|服饰|安踏|美的|格力|KO|COST|WMT/i.test(str)) return "消费品牌";
      if (/银行|保险|平安|招行|运通|美银|摩根|签证|万事达|AXP|BAC|JPM|V|MA|MCO|CB/i.test(str)) return "金融服务";
      if (/医药|生物|恒瑞|礼来|联合健康|LLY|UNH|ABBV/i.test(str)) return "医药健康";
      if (/石油|海油|神华|紫金|能源|雪佛龙|西方石油|电力|长江|CVX|OXY/i.test(str)) return "能源资源";
      return "核心龙头";
    };
    for (const h of gHolds) {
      const w = Number(h && h.weight);
      if (Number.isFinite(w) && w > 0) {
        const sName = inferSec(`${h.name || ""} ${h.issuer || ""} ${h.ticker || ""}`);
        secAgg.set(sName, (secAgg.get(sName) || 0) + w);
      }
    }
    const topSecs = [...secAgg.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
    const secSum = Math.max(1, topSecs.reduce((s, x) => s + x[1], 0));
    const secPalette = ["#133A63", "#C89B5E", "#3B6E9C"];
    const heroSectorMix = topSecs.length >= 2
      ? topSecs.map(([label, w], idx) => ({
          label,
          pctText: `${w.toFixed(0)}%`,
          widthPct: Math.max(10, Math.round((w / secSum) * 100)),
          color: secPalette[idx % secPalette.length],
        }))
      : [];
    return { displayCode, heroTags: heroTags.slice(0, 3), heroRange, heroStages, heroVerdict, heroSectorMix };
  }

  return { displayCode, heroTags: heroTags.slice(0, 3), heroRange, heroStages, heroVerdict, heroSectorMix: [] };
}

function detailModules(market) {
  if (market === "gold") {
    return [
      { id: "overview", label: "怎么看" },
      { id: "trend", label: "价格" },
      { id: "dynamics", label: "驱动" },
      { id: "evidence", label: "依据" },
    ];
  }
  if (market === "guru-stock") {
    return [
      { id: "overview", label: "怎么看" },
      { id: "trend", label: "价格" },
      { id: "evidence", label: "依据" },
    ];
  }
  if (market === "guru") {
    return [
      { id: "overview", label: "怎么看" },
      { id: "holdings", label: "持仓" },
      { id: "evidence", label: "依据" },
    ];
  }
  // 美股/A股/港股新股/机构持仓改为「决策概览＋标签」，id 全部换新字符串，
  // 避免和上面黄金仍在用的 summary/price/finance/source/research/risk
  // 撞车——WXML 里旧六标签内容块只按 activeModule 判断，不看 market。
  if (market === "us") {
    return [
      { id: "overview", label: "怎么看" },
      { id: "trend", label: "价格" },
      { id: "dynamics", label: "近况" },
      { id: "evidence", label: "依据" },
    ];
  }
  if (market === "a") {
    return [
      { id: "overview", label: "怎么看" },
      { id: "trend", label: "价格" },
      { id: "dividend", label: "分红" },
      { id: "evidence", label: "依据" },
    ];
  }
  return [
    { id: "overview", label: "怎么看" },
    { id: "subscribe", label: "申购" },
    { id: "sell", label: "卖出" },
    { id: "evidence", label: "依据" },
  ];
}

function buildDetailModules(view, market) {
  // 美股/A股/港股新股/机构持仓/黄金：每个 buildXView 已经把图表直接分装进
  // trendCharts/dynamicsCharts/dividendCharts/subscribeCharts/sellCharts/
  // holdingsCharts/evidenceCharts，不再靠标题正则去猜该进哪个 tab。下面的
  // 正则分类逻辑现在没有市场会走到，留作未注册新市场时的兜底，不删。
  if (market === "us" || market === "a" || market === "hk" || market === "guru" || market === "guru-stock" || market === "gold") {
    const mods = view && (view.isUsEtf || view.isAFund)
      ? [
          { id: "overview", label: "怎么看" },
          { id: "trend", label: "价格" },
          { id: "evidence", label: "依据" },
        ]
      : detailModules(market);
    return {
      ...view,
      modules: mods,
      overviewCharts: view.overviewCharts || [],
      trendCharts: view.trendCharts || [],
      dynamicsCharts: view.dynamicsCharts || [],
      dividendCharts: view.dividendCharts || [],
      subscribeCharts: view.subscribeCharts || [],
      sellCharts: view.sellCharts || [],
      holdingsCharts: view.holdingsCharts || [],
      evidenceCharts: view.evidenceCharts || [],
    };
  }
  const charts = Array.isArray(view.charts) ? view.charts : [];
  const chartText = (chart) => String(chart?.title || "");
  const pricePattern = /金|价格|位置|买卖/u;
  const financePattern = /指标|驱动|位置/u;
  const priceCharts = charts.filter((chart) => pricePattern.test(chartText(chart)));
  const financeCharts = charts.filter((chart) => !pricePattern.test(chartText(chart)) && financePattern.test(chartText(chart)));
  const researchCharts = charts.filter((chart) => !priceCharts.includes(chart) && !financeCharts.includes(chart));
  return {
    ...view,
    modules: detailModules(market),
    priceCharts: priceCharts.length ? priceCharts : charts.slice(0, 2),
    financeCharts: financeCharts.length ? financeCharts : charts.slice(0, 2),
    researchCharts: researchCharts.length ? researchCharts : charts.slice(-2),
  };
}

// price/finance/research 是黄金沿用的旧 tab id；trend/dynamics/dividend/
// subscribe/sell/holdings/evidence 是美股/A股/港股新股/机构持仓的新 tab id。
// refresh() 和 switchModule() 共用这一份映射，避免两处各写一次、以后加 tab
// 漏改一处。
function chartsForModule(view, moduleId) {
  const chartMap = {
    // 概览卡的 priceCard 不走 wx:for 的 activeCharts 循环（它是单独一个
    // template 调用，见 wxml），但画布同样要靠 drawActiveLineCharts() 才会
    // 落笔——只有黄金的 priceCard 是 canvas 折线图，其余市场是 meter/tiles，
    // kind 对不上 line/radar/scatter，drawActiveLineCharts() 里天然跳过。
    overview: view.overviewCharts || [],
    price: view.priceCharts,
    finance: view.financeCharts,
    research: view.researchCharts,
    trend: view.trendCharts,
    dynamics: view.dynamicsCharts,
    dividend: view.dividendCharts,
    subscribe: view.subscribeCharts,
    sell: view.sellCharts,
    holdings: view.holdingsCharts,
    evidence: view.evidenceCharts,
  };
  return chartMap[moduleId] || [];
}

const PEER_POOL_CACHE = typeof WeakMap === "function" ? new WeakMap() : null;

function getPeerPoolForMarket(snapshot, item) {
  let byKey = PEER_POOL_CACHE ? PEER_POOL_CACHE.get(snapshot) : null;
  if (!byKey) {
    byKey = {};
    if (PEER_POOL_CACHE) PEER_POOL_CACHE.set(snapshot, byKey);
  }
  if (item.market === "us") {
    if (item.raw?.isIndex) {
      if (!byKey.usIndices) byKey.usIndices = typeof usIndexItems === "function" ? usIndexItems(snapshot) : [];
      return byKey.usIndices;
    }
    if (item.raw?.assetType === "etf") {
      if (!byKey.usSleeves) byKey.usSleeves = usSleeveItems(snapshot);
      return byKey.usSleeves;
    }
    if (!byKey.usItems) byKey.usItems = allItems(snapshot, "us");
    const seven = byKey.usItems.filter((row) => row.group === "seven");
    if (seven.some((row) => row.id === item.id)) return seven;
    if (!byKey.usPool) byKey.usPool = usPoolItems(snapshot);
    return byKey.usPool;
  }
  if (item.market === "a") {
    if (item.raw?.assetType === "fund") {
      if (!byKey.aFunds) {
        byKey.aFunds = ((snapshot && snapshot.aShare && snapshot.aShare.funds) || [])
          .map((f) => (f && f.code ? findItem(snapshot, "a", f.code) : null))
          .filter(Boolean);
      }
      return byKey.aFunds;
    }
    if (!byKey.aPool) {
      const stocks = allAShareStockItems(snapshot);
      byKey.aPool = stocks.length ? stocks : allItems(snapshot, "a").filter((row) => row.raw?.assetType !== "fund");
    }
    return byKey.aPool;
  }
  if (item.market === "guru") {
    if (!byKey.guruPool) byKey.guruPool = allItems(snapshot, "guru").filter((row) => row.group !== "overlap");
    return byKey.guruPool;
  }
  if (item.market === "hk") {
    if (!byKey.hkItems) byKey.hkItems = allItems(snapshot, "hk");
    const live = byKey.hkItems.filter((row) => (row.lenses || []).some((l) => l === "live" || l === "date-pending"));
    return live.some((row) => row.id === item.id) ? live : byKey.hkItems.filter((row) => row.group === item.group);
  }
  return [];
}

// 借鉴抖音连刷体验：自动构建同市场有序队列，详情页内无缝切上一只/下一只，零页面栈堆积。
function buildPeerNav(snapshot, item) {
  if (!snapshot || !item || item.market === "gold") return null;
  const pool = getPeerPoolForMarket(snapshot, item);
  const seen = new Set();
  const unique = pool.filter((row) => {
    if (!row || !row.id || seen.has(row.id)) return false;
    seen.add(row.id);
    return true;
  });
  const index = unique.findIndex((row) => row.id === item.id);
  if (index < 0 || unique.length < 2) return null;
  const pick = (row) => ({ id: row.id, name: shortCompanyName(row.name, row.code || row.id, 6) });
  return {
    prev: pick(unique[(index - 1 + unique.length) % unique.length]),
    next: pick(unique[(index + 1) % unique.length]),
    indexText: `${index + 1}/${unique.length}`,
  };
}

// 借鉴 Perplexity Finance 同池可比公司卡：挑选 3 只同板块核心可比标的，一键原地切换对比。
function buildPeerCompare(snapshot, item) {
  if (!snapshot || !item) return [];
  if (item.market === "a" && item.raw?.assetType !== "fund") {
    const curInd = String(item.raw?.industry || "").split("/")[0].trim();
    const fullQuotes = allAShareStockItems(snapshot);
    const sourcePool = fullQuotes.length ? fullQuotes : allItems(snapshot, "a");
    const peers = sourcePool
      .filter((row) => row && row.id !== item.id && row.raw?.assetType !== "fund");
    peers.sort((a, b) => {
      const aSame = curInd && String(a.raw?.industry || "").includes(curInd) ? 1 : 0;
      const bSame = curInd && String(b.raw?.industry || "").includes(curInd) ? 1 : 0;
      if (aSame !== bSame) return bSame - aSame;
      const ay = a.raw?.historicalDividendYield?.yieldPercent || 0;
      const by = b.raw?.historicalDividendYield?.yieldPercent || 0;
      return by - ay;
    });
    return peers.slice(0, 3).map((row) => {
      const hy = row.raw?.historicalDividendYield;
      const stab = getDividendStability(row.raw);
      return {
        id: row.id,
        name: shortCompanyName(row.name, row.code, 5),
        metric1: hy ? `股息率 ${Number(hy.yieldPercent).toFixed(2)}%` : "股息率待核",
        metric2: stab.score != null ? `稳度 ${stab.score}分` : (row.raw?.industry || "").slice(0, 6),
      };
    });
  }
  if (item.market === "us") {
    const pool = usPoolItems(snapshot).filter((row) => row && row.id !== item.id);
    const isSeven = item.group === "seven";
    pool.sort((a, b) => {
      const aSeven = a.group === "seven" ? 1 : 0;
      const bSeven = b.group === "seven" ? 1 : 0;
      if (isSeven && aSeven !== bSeven) return bSeven - aSeven;
      return (Number(b.raw?.fund?.marketCap) || 0) - (Number(a.raw?.fund?.marketCap) || 0);
    });
    return pool.slice(0, 3).map((row) => {
      const f = row.raw?.fund || {};
      const peerGm = cleanUsGrossMargin(row.code || row.id, f.grossMargin);
      return {
        id: row.id,
        name: shortCompanyName(row.name, row.code, 5),
        metric1: hasNumber(f.pe) && Number(f.pe) > 0 ? `市盈率 ${Number(f.pe).toFixed(0)}倍` : row.code,
        metric2: peerGm != null ? `毛利 ${Number(peerGm).toFixed(0)}%` : "",
      };
    });
  }
  return [];
}

function buildShareCardText(view, dataAsOf) {
  if (!view) return "";
  const lines = [
    `【望岳投资 · 历史资料参考】`,
    `${view.title || ""}${view.code && !view.hideCode ? `（${view.code}）` : ""}`,
    dataAsOf ? `时间口径：${dataAsOf}` : "",
    view.overview?.reason ? `核心结论：${view.overview.reason}` : "",
  ];
  const facts = (view.overview && view.overview.keyFacts) || [];
  facts.forEach((fact, idx) => lines.push(`依据${idx + 1}：${fact}`));
  if (view.overview && view.overview.keyRisk) lines.push(`主要风险：${view.overview.keyRisk}`);
  lines.push("注：以上为公开历史资料整理，仅供参考，不构成投资建议。");
  return lines.filter(Boolean).join("\n");
}

function buildHeroTrendDisplay(pack) {
  if (!pack || !pack.src) return null;
  return {
    id: pack.id,
    header: pack.header || "走势",
    src: pack.src,
    changePctText: pack.changePctText || "",
    direction: pack.direction || "flat",
    highText: pack.highText || "",
    lowText: pack.lowText || "",
    startDateText: pack.startDateText || "",
    endDateText: pack.endDateText || "",
  };
}

function slimViewForSetData(view, activeModule = "overview", heroChartMode = "line", heroTrendPeriod = "") {
  if (!view || typeof view !== "object") return {};
  const {
    charts,
    overviewCharts,
    trendCharts,
    dynamicsCharts,
    dividendCharts,
    subscribeCharts,
    sellCharts,
    holdingsCharts,
    evidenceCharts,
    priceCharts,
    financeCharts,
    researchCharts,
    usPriceChart,
    visual,
    _heroDailyPoints,
    _heroWeeklyPoints,
    _heroTrendMap,
    ...slim
  } = view;
  const needsEvidence = ["evidence", "finance", "research", "source", "risk", "summary"].includes(activeModule);
  if (!needsEvidence) {
    slim.facts = [];
    slim.metrics = [];
    slim.analysis = [];
    slim.riskItems = [];
    slim.sourceLinks = [];
  }
  if (activeModule !== "dynamics" || slim.dynamics === undefined) {
    slim.dynamics = null;
  }
  // 剥离 WXML 零引用的 dead overview.sparkCard，以及已有 Hero/图表时永不渲染的 overview.priceCard
  if (slim.overview && typeof slim.overview === "object") {
    const nextOverview = { ...slim.overview };
    delete nextOverview.sparkCard;
    if (slim.heroSpark || slim.hasHeroTrend || slim.hasHeroKline || slim.hkHero || slim.guruHero || slim.pbHero || (Array.isArray(overviewCharts) && overviewCharts.length > 0)) {
      nextOverview.priceCard = null;
    }
    slim.overview = nextOverview;
  }
  // 名人持仓页在 overview 仅渲染 overviewHoldings，避免与 holdings 重复传输 3.7 KB（切到 holdings 再按需补丁）
  if (slim.market === "guru" && activeModule === "overview" && Array.isArray(slim.overviewHoldings) && slim.overviewHoldings.length) {
    slim.holdings = [];
  }
  if (_heroTrendMap) {
    const pKey = (heroTrendPeriod && _heroTrendMap[heroTrendPeriod])
      ? heroTrendPeriod
      : (view.heroTrendDefaultPeriod || "3m");
    slim.heroTrend = buildHeroTrendDisplay(_heroTrendMap[pKey]);
  }
  if (slim.hasHeroKline || slim.hasHeroTrend) {
    const showLine = heroChartMode === "line" && Boolean(slim.hasHeroTrend);
    const showWeek = !showLine && heroChartMode === "weekK" && slim.hasHeroWeekKline !== false;
    const showDay = !showLine && !showWeek;
    if (!showWeek) slim.heroKlineWeeklySrc = "";
    if (!showDay) slim.heroKlineDailySrc = "";
    if (showLine) {
      slim.heroSpark = "";
    } else if (slim.heroTrend) {
      slim.heroTrend = { ...slim.heroTrend, src: "" };
      slim.heroSpark = "";
    }
  }
  return slim;
}

function overviewChartsWithoutSnowflake(view, fullCharts) {
  if (!Array.isArray(fullCharts) || !fullCharts.length) return [];
  if (!view || !view.snowflake) return fullCharts;
  return fullCharts.filter((c) => c && c.kind !== "snowflake");
}

const DETAIL_VIEW_CACHE = new Map();
const CAPPED_CHART_MODULES = new Set(["trend", "dividend", "evidence"]);

function getCachedDetailView(item, snapshot, versionKey) {
  const cacheKey = `${versionKey}|${item.market}|${item.id}`;
  if (DETAIL_VIEW_CACHE.has(cacheKey)) {
    return { ...DETAIL_VIEW_CACHE.get(cacheKey) };
  }
  if (DETAIL_VIEW_CACHE.size >= 36) {
    const oldestKey = DETAIL_VIEW_CACHE.keys().next().value;
    if (oldestKey) DETAIL_VIEW_CACHE.delete(oldestKey);
  }
  const built = buildDetailModules(detailView(item, snapshot), item.market);
  built.exitPlan = null; // 历史参考保留同类样本图，不给即时卖出指令。
  DETAIL_VIEW_CACHE.set(cacheKey, built);
  return { ...built };
}

function schedulePeerDetailPrewarm(snapshot, peerNav, market, versionKey) {
  if (!snapshot || !peerNav || !versionKey) return;
  const ids = [peerNav.next && peerNav.next.id, peerNav.prev && peerNav.prev.id].filter(Boolean);
  ids.forEach((peerId, idx) => {
    const cacheKey = `${versionKey}|${market}|${peerId}`;
    if (DETAIL_VIEW_CACHE.has(cacheKey)) return;
    setTimeout(() => {
      try {
        if (DETAIL_VIEW_CACHE.has(cacheKey)) return;
        const peerItem = findItem(snapshot, market, peerId);
        if (peerItem) getCachedDetailView(peerItem, snapshot, versionKey);
      } catch (_) {}
    }, 130 + idx * 70);
  });
}

Page({
  data: {
    pricePlanOpen: false,
    overviewMoreOpen: false,
    market: "hk",
    group: "",
    id: "",
    ready: false,
    loading: true,
    loadError: "",
    detailsExpanded: false,
    moreEvidenceExpanded: false,
    moreChartsExpanded: false,
    strategyExpanded: false,
    activeModule: "summary",
    activeCharts: [],
    activeChartsShown: [],
    moreChartsCount: 0,
    peerNav: null,
    view: {},
    source: "正在读取同步数据",
    // 页头那句「数据截至 …」和新闻资讯页、栏目页、明细页共用 asOfText()。
    // 同一份快照在四个页面上说的时间必须是同一个，各写各的迟早会飘。
    dataAsOf: "",
    freshness: freshnessBanner("正在读取同步数据", "fresh"),
    snapshotSheetOpen: false,
    snapshotSaving: false,
    snapshotSaved: false,
    snapshotPreview: null,
    reasonOptions: REASON_OPTIONS,
    reviewConditionOptions: REVIEW_CONDITION_OPTIONS,
    reasonIndex: 0,
    reviewConditionIndex: 0,
    reviewAtPreset: 14,
    snapshotNote: "",
    snapshotReviewAt: "",
    memberActive: false,
    memberToolsEnabled: PRODUCT.memberToolsEnabled,
    writable: false,
    dividendShares: 1000,
    dividendYears: 5,
    dividendCostMode: "spot",
    dividendCalcView: null,
    hkCalcMode: "cash1",
    hkIpoCalcView: null,
    guruHoldingsFilter: "all",
    heroChartMode: "line",
    heroTrendPeriod: "3m",
    heroTrendHover: null,
    heroKlineHover: null,
    displayMode: "simple",
    posterBusy: false,
    starred: false,
    peerCompare: [],
    holdingSheet: null,
    isVip: false,
    yueQrVisible: false,
    yueQrRemark: "",
    yueQrTitle: "添加岳老师微信",
    yueQrSubtitle: "进群交流 · 1v1 答疑 · 深圳线下见面",
  },
  togglePricePlan() { this.setData({ pricePlanOpen: !this.data.pricePlanOpen }); },
  toggleOverviewMore() { this.setData({ overviewMoreOpen: !this.data.overviewMoreOpen }); },
  switchHeroTrendPeriod(event) {
    const period = String(event.currentTarget.dataset.period || "");
    const full = this._fullView;
    const pack = period && full && full._heroTrendMap && full._heroTrendMap[period];
    if (!pack) return;
    if (this.data.heroChartMode === "line" && this.data.heroTrendPeriod === period && this.data.view.heroTrend && this.data.view.heroTrend.src) return;
    this.setData({
      heroChartMode: "line",
      heroTrendPeriod: period,
      heroTrendHover: null,
      heroKlineHover: null,
      "view.heroTrend": buildHeroTrendDisplay(pack),
    });
  },
  switchHeroChartMode(event) {
    const mode = String(event.currentTarget.dataset.mode || "dayK");
    if (!mode || mode === this.data.heroChartMode) return;
    const patch = { heroChartMode: mode, heroKlineHover: null, heroTrendHover: null };
    const full = this._fullView;
    if (mode === "line") {
      const pKey = (full && full._heroTrendMap && full._heroTrendMap[this.data.heroTrendPeriod])
        ? this.data.heroTrendPeriod
        : (full && full.heroTrendDefaultPeriod);
      const pack = pKey && full && full._heroTrendMap && full._heroTrendMap[pKey];
      if (pack) {
        patch.heroTrendPeriod = pKey;
        const curTrend = this.data.view && this.data.view.heroTrend;
        if (!curTrend || !curTrend.src || curTrend.id !== pKey) {
          patch["view.heroTrend"] = buildHeroTrendDisplay(pack);
        }
      } else if (full && full.heroSpark && !this.data.view.heroSpark) {
        patch["view.heroSpark"] = full.heroSpark;
      }
    } else if (full && full.hasHeroKline) {
      if (mode === "weekK" && full.hasHeroWeekKline !== false && full.heroKlineWeeklySrc && !this.data.view.heroKlineWeeklySrc) {
        patch["view.heroKlineWeeklySrc"] = full.heroKlineWeeklySrc;
      } else if ((mode === "dayK" || (mode === "weekK" && full.hasHeroWeekKline === false)) && full.heroKlineDailySrc && !this.data.view.heroKlineDailySrc) {
        patch["view.heroKlineDailySrc"] = full.heroKlineDailySrc;
      }
    }
    this.setData(patch);
  },
  _resolveTouchIntent(event, prefix) {
    const type = String((event && event.type) || "");
    const touch = (event && event.touches && event.touches[0])
      || (event && event.changedTouches && event.changedTouches[0])
      || (event && event.detail);
    const clientX = touch && (touch.clientX ?? touch.pageX ?? touch.x);
    const clientY = touch && (touch.clientY ?? touch.pageY ?? touch.y);
    if (clientX == null || !Number.isFinite(Number(clientX))) return null;
    const x = Number(clientX);
    const y = Number.isFinite(Number(clientY)) ? Number(clientY) : 0;
    const now = Date.now();
    if (type === "tap") {
      return { x, allow: true, immediate: true, now };
    }
    if (type === "touchstart") {
      this[`_${prefix}StartX`] = x;
      this[`_${prefix}StartY`] = y;
      this[`_${prefix}StartAt`] = now;
      this[`_${prefix}Gesture`] = "pending";
      return { x, allow: false, immediate: false, now };
    }
    if (type === "touchmove") {
      let g = this[`_${prefix}Gesture`] || "pending";
      if (g === "scroll") return null;
      if (g === "pending") {
        const dx = Math.abs(x - (this[`_${prefix}StartX`] ?? x));
        const dy = Math.abs(y - (this[`_${prefix}StartY`] ?? y));
        const held = now - (this[`_${prefix}StartAt`] || now);
        // 竖滑角度容错：纵向位移占优时立即放行给页面原生滚动，绝不卡死竖滑
        if (dy > 8 && dy > dx * 1.15 && held < 220) {
          this[`_${prefix}Gesture`] = "scroll";
          return null;
        }
        if (dx > 6 && dx >= dy) {
          g = "scrub";
          this[`_${prefix}Gesture`] = "scrub";
        } else if (held >= 200) {
          g = "scrub";
          this[`_${prefix}Gesture`] = "scrub";
        } else {
          return null;
        }
      }
      return { x, allow: true, immediate: false, now };
    }
    return { x, allow: true, immediate: true, now };
  },
  onHeroTrendTouch(event) {
    if (this.data.heroChartMode !== "line") return;
    const full = this._fullView;
    const pack = full && full._heroTrendMap && full._heroTrendMap[this.data.heroTrendPeriod];
    const points = (pack && pack.points) || [];
    if (!points.length) return;
    const intent = this._resolveTouchIntent(event, "heroTrend");
    if (!intent || !intent.allow) return;
    if (!intent.immediate && this._heroTrendLastTs && (intent.now - this._heroTrendLastTs) < 32) return;
    if (this._heroTrendHideTimer) {
      clearTimeout(this._heroTrendHideTimer);
      this._heroTrendHideTimer = null;
    }
    const applyPick = (rect) => {
      if (!rect || !(rect.width > 0)) return;
      const picked = pickTrendPoint(points, intent.x, rect.left, rect.width);
      if (!picked) return;
      if (this.data.heroTrendHover && this.data.heroTrendHover.index === picked.index) return;
      this._heroTrendLastTs = Date.now();
      this.setData({ heroTrendHover: picked });
    };
    if (this._heroTrendRect && this._heroTrendRect.width > 0) {
      applyPick(this._heroTrendRect);
      return;
    }
    if (this._heroTrendRectQuerying) return;
    if (typeof wx !== "undefined" && wx && typeof wx.createSelectorQuery === "function") {
      this._heroTrendRectQuerying = true;
      wx.createSelectorQuery()
        .in(this)
        .select("#det-tstage")
        .boundingClientRect((rect) => {
          this._heroTrendRectQuerying = false;
          if (rect && rect.width > 0) {
            this._heroTrendRect = rect;
            applyPick(rect);
          }
        })
        .exec();
    }
  },
  onHeroTrendEnd() {
    this._heroTrendGesture = "pending";
    if (!this.data.heroTrendHover) return;
    if (this._heroTrendHideTimer) clearTimeout(this._heroTrendHideTimer);
    this._heroTrendHideTimer = setTimeout(() => {
      this._heroTrendHideTimer = null;
      if (this.data.heroTrendHover) this.setData({ heroTrendHover: null });
    }, 2400);
  },
  onHeroKlineTouch(event) {
    if (this.data.heroChartMode === "line") return;
    const full = this._fullView;
    if (!full) return;
    const useWeek = this.data.heroChartMode === "weekK" && full.hasHeroWeekKline !== false;
    const points = (useWeek ? full._heroWeeklyPoints : full._heroDailyPoints) || [];
    if (!points.length) return;
    const intent = this._resolveTouchIntent(event, "heroKline");
    if (!intent || !intent.allow) return;
    if (!intent.immediate && this._heroKlineLastTs && (intent.now - this._heroKlineLastTs) < 32) return;
    if (this._heroKlineHideTimer) {
      clearTimeout(this._heroKlineHideTimer);
      this._heroKlineHideTimer = null;
    }
    const applyPick = (rect) => {
      if (!rect || !(rect.width > 0)) return;
      const picked = pickKlinePoint(points, intent.x, rect.left, rect.width);
      if (!picked) return;
      if (this.data.heroKlineHover && this.data.heroKlineHover.index === picked.index) return;
      this._heroKlineLastTs = Date.now();
      this.setData({ heroKlineHover: picked });
    };
    if (this._heroKlineRect && this._heroKlineRect.width > 0) {
      applyPick(this._heroKlineRect);
      return;
    }
    if (this._heroKlineRectQuerying) return;
    if (typeof wx !== "undefined" && wx && typeof wx.createSelectorQuery === "function") {
      this._heroKlineRectQuerying = true;
      wx.createSelectorQuery()
        .in(this)
        .select("#det-kstage")
        .boundingClientRect((rect) => {
          this._heroKlineRectQuerying = false;
          if (rect && rect.width > 0) {
            this._heroKlineRect = rect;
            applyPick(rect);
          }
        })
        .exec();
    }
  },
  onHeroKlineEnd() {
    this._heroKlineGesture = "pending";
    if (!this.data.heroKlineHover) return;
    if (this._heroKlineHideTimer) clearTimeout(this._heroKlineHideTimer);
    this._heroKlineHideTimer = setTimeout(() => {
      this._heroKlineHideTimer = null;
      if (this.data.heroKlineHover) this.setData({ heroKlineHover: null });
    }, 2400);
  },
  onUnload() {
    if (this._heroKlineHideTimer) clearTimeout(this._heroKlineHideTimer);
    if (this._heroTrendHideTimer) clearTimeout(this._heroTrendHideTimer);
  },
  onLoad(options = {}) {
    this._detailItem = null;
    this._latestSnapshot = null;
    this._trackedDetailKey = "";
    this._renderedKey = "";
    this._heroKlineRect = null;
    this._heroTrendRect = null;
    this._skipFirstShow = true;
    const displayMode = getDisplayMode();
    const isVip = readIsVipFromCache();
    const market = options.market || "hk";
    const id = decodeURIComponent(options.id || "");
    const snapshotReviewAt = addDaysLabel(todayLabelLocal(), 14);
    this._targetMarket = market;
    this._targetId = id;
    const seed = takeDetailSeed(market, id);
    if (seed) {
      this.setData({
        market,
        id,
        displayMode,
        isVip,
        loadError: "",
        snapshotReviewAt,
        ready: true,
        loading: false,
        view: {
          market: seed.market,
          marketLabel: seed.marketLabel,
          title: seed.title,
          code: seed.code,
          displayCode: seed.code,
          heroFigure: seed.heroFigure,
          heroDelta: seed.heroDelta,
          heroTone: seed.heroTone,
          primaryJudgment: seed.primaryJudgment,
          heroVerdict: seed.primaryJudgment,
          heroTags: seed.heroTags || [],
          modules: [],
          highlights: [],
        },
      });
      if (seed.title) wx.setNavigationBarTitle({ title: seed.title });
      if (typeof wx !== "undefined" && wx && typeof wx.canIUse === "function" && typeof setTimeout === "function") {
        setTimeout(() => this.refresh(), 16);
        return;
      }
    } else {
      this.setData({
        displayMode,
        isVip,
        market,
        id,
        loadError: "",
        snapshotReviewAt,
      });
      if (typeof wx !== "undefined" && wx && typeof wx.canIUse === "function" && typeof setTimeout === "function") {
        setTimeout(() => this.refresh(), 0);
        return;
      }
    }
    this.refresh();
  },
  onShow() {
    const mode = getDisplayMode();
    const isVip = readIsVipFromCache();
    const patch = {};
    if (mode !== this.data.displayMode) patch.displayMode = mode;
    if (isVip !== this.data.isVip) patch.isVip = isVip;
    if (Object.keys(patch).length) {
      this.setData(patch);
    }
    if (this._skipFirstShow) {
      this._skipFirstShow = false;
      return;
    }
    if (PRODUCT.memberToolsEnabled) this.refreshMemberLink();
  },
  onPullDownRefresh() { this.refresh(() => wx.stopPullDownRefresh(), true); },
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
  refreshMemberLink() {
    loadWorkspace()
      .then((workspace) => {
        const code = normalizeMatchCode(this.data.view.code || this.data.id);
        const name = String(this.data.view.title || "");
        const savedWatch = (workspace.watchItems || []).some((item) => {
          const itemCode = normalizeMatchCode(item.code);
          return (code && itemCode === code)
            || (name && item.name && item.name === name);
        });
        const savedDecision = (workspace.decisions || []).some((item) => {
          const itemCode = normalizeMatchCode(item.code);
          return (code && itemCode === code)
            || (name && item.title && item.title.includes(name.slice(0, 8)));
        });
        this.setData({
          memberActive: Boolean(workspace.active),
          writable: Boolean(workspace.writable),
          snapshotSaved: savedWatch || savedDecision,
        });
      })
      .catch(() => {});
  },
  refresh(done, force = false) {
    // 先渲染快照，会员态异步补齐，避免云函数卡住时一直「资料暂不可用」。
    let rendered = false;
    const reqMarketInit = this._targetMarket || this.data.market;
    const shardMarket = reqMarketInit === "guru-stock" ? "guru" : reqMarketInit;
    loadSnapshot((snapshot, source, meta = {}) => {
      rendered = true;
      const versionKey = meta.versionKey || snapshotVersionKey(snapshot, meta.kind);
      if (!force && this._renderedKey && versionKey && versionKey === this._renderedKey) return;
      this._renderedKey = versionKey;
      this._latestSnapshot = snapshot;
      const reqMarket = this._targetMarket || this.data.market;
      const reqId = this._targetId != null ? this._targetId : this.data.id;
      let rawDataAsOf = marketReferenceAsOf(snapshot, reqMarket, meta.kind);
      let freshness = freshnessBanner(source, meta.kind, {
        market: reqMarket,
        updatedAt: snapshot && snapshot.updatedAt,
        closeDate: rawDataAsOf,
      });
      let dataAsOf = normalizeHolidayDataAsOf(rawDataAsOf, freshness);
      try {
        const item = findItem(snapshot, reqMarket, reqId);
        if (!item) {
          this.setData({
            market: reqMarket,
            id: reqId,
            ready: false,
            loading: false,
            loadError: "未找到该标的，请返回列表重试",
            source,
            freshness,
            dataAsOf,
          });
          return;
        }
        rawDataAsOf = marketReferenceAsOf(snapshot, item.market, meta.kind, item);
        freshness = freshnessBanner(source, meta.kind, {
          market: item.market,
          updatedAt: snapshot && snapshot.updatedAt,
          closeDate: rawDataAsOf,
        });
        dataAsOf = normalizeHolidayDataAsOf(rawDataAsOf, freshness);
        const view = getCachedDetailView(item, snapshot, versionKey);
        this._detailItem = item;
        this._fullView = view;
        const firstModuleId = (view.modules && view.modules[0] && view.modules[0].id) || "summary";
        const activeModule = this.data.ready && (view.modules || []).some((m) => m.id === this.data.activeModule)
          ? this.data.activeModule
          : firstModuleId;
        const effectivePeriod = (view._heroTrendMap && view._heroTrendMap[this.data.heroTrendPeriod])
          ? this.data.heroTrendPeriod
          : (view.heroTrendDefaultPeriod || "3m");
        const effectiveChartMode = (!view.hasHeroTrend && view.hasHeroKline && this.data.heroChartMode === "line")
          ? "dayK"
          : this.data.heroChartMode;
        const rawFullCharts = chartsForModule(view, activeModule);
        const fullCharts = activeModule === "overview"
          ? overviewChartsWithoutSnowflake(view, rawFullCharts)
          : rawFullCharts;
        const isCapped = CAPPED_CHART_MODULES.has(activeModule);
        const peerNav = buildPeerNav(snapshot, item);
        this._activeChartsAll = fullCharts;
        this._hydratedEvidence = ["evidence", "finance", "research", "source", "risk", "summary"].includes(activeModule);
        this._hydratedDynamics = activeModule === "dynamics";
        this._hydratedGuruHoldings = !(view.market === "guru" && activeModule === "overview");
        const peerResetPatch = this._pendingPeerReset
          ? {
              overviewMoreOpen: false,
              pricePlanOpen: false,
              detailsExpanded: false,
              moreEvidenceExpanded: false,
              heroKlineHover: null,
            }
          : {};
        this._pendingPeerReset = false;
        setDataIfChanged(this, {
          ...peerResetPatch,
          market: item.market,
          id: reqId,
          snapshotReviewAt: this.data.snapshotReviewAt,
          ready: true,
          loading: false,
          loadError: "",
          heroChartMode: effectiveChartMode,
          heroTrendPeriod: effectivePeriod,
          heroTrendHover: null,
          view: slimViewForSetData(view, activeModule, effectiveChartMode, effectivePeriod),
          peerNav,
          starred: isQuickStarred(item.market, item.id),
          dividendCalcView: view.dividendCalc ? this.formatDividendCalc(view.dividendCalc, this.data.dividendShares, this.data.dividendYears, this.data.dividendCostMode) : null,
          hkIpoCalcView: view.hkIpoCalc ? this.formatHkIpoCalc(view.hkIpoCalc, this.data.hkCalcMode) : null,
          guruHoldingsFilter: "all",
          activeModule,
          moreChartsExpanded: false,
          activeCharts: isCapped ? [] : fullCharts,
          activeChartsShown: isCapped ? fullCharts.slice(0, 1) : [],
          moreChartsCount: isCapped ? Math.max(0, fullCharts.length - 1) : 0,
          group: item.group || "",
          source,
          freshness,
          dataAsOf,
        }, () => {
          schedulePeerDetailPrewarm(snapshot, peerNav, item.market, versionKey);
        });
        wx.setNavigationBarTitle({ title: view.title || "资料详情" });
        const detailKey = `${item.market}:${item.id}`;
        if (this._trackedDetailKey !== detailKey) {
          this._trackedDetailKey = detailKey;
          track("detail_open", {
            market: String(item.market),
            id: String(item.id),
            title: String(view.title || item.name || ""),
            code: String(view.code || item.code || ""),
          });
        }
        recordFootprint({
          market: item.market,
          id: item.id,
          name: view.title || item.name,
          code: view.code || item.code || "",
        });
        if (PRODUCT.memberToolsEnabled) {
          if (typeof wx !== "undefined" && wx && typeof wx.canIUse === "function" && typeof setTimeout === "function") {
            setTimeout(() => this.refreshMemberLink(), 240);
          } else {
            this.refreshMemberLink();
          }
        }
      } catch (error) {
        console.error("[望岳] detail render failed", error);
        this.setData({
          ready: false,
          loading: false,
          loadError: "资料渲染失败，请下拉重试",
          source,
          freshness,
          dataAsOf,
        });
      }
    }, () => {
      if (!rendered) {
        this.setData({
          ready: false,
          loading: false,
          loadError: this.data.loadError || "资料暂不可用",
        });
      }
      if (typeof done === "function") done();
    }, { force, market: shardMarket });
  },
  switchDividendRange(event) {
    const rangeId = String(event.currentTarget.dataset.range || "10");
    if (!this._detailItem || !this._latestSnapshot || !this._fullView) return;
    const nextChart = dividendHistoryVisual(this._detailItem.raw || {}, this._latestSnapshot.updatedAt, rangeId);
    if (!nextChart) return;
    const nextDividendCharts = (this._fullView.dividendCharts || []).map((chart) => (
      chart && chart.isDividendHistory ? nextChart : chart
    ));
    const nextOverviewCharts = (this._fullView.overviewCharts || []).map((chart) => (
      chart && chart.isDividendHistory ? nextChart : chart
    ));
    this._fullView.dividendCharts = nextDividendCharts;
    this._fullView.overviewCharts = nextOverviewCharts;
    if (this.data.activeModule === "dividend") {
      this._activeChartsAll = nextDividendCharts;
      this.setData({
        activeCharts: [],
        activeChartsShown: this.data.moreChartsExpanded ? nextDividendCharts : nextDividendCharts.slice(0, 1),
      });
    } else if (this.data.activeModule === "overview") {
      const ovShown = overviewChartsWithoutSnowflake(this._fullView, nextOverviewCharts);
      this._activeChartsAll = ovShown;
      this.setData({
        activeCharts: ovShown,
        activeChartsShown: [],
      });
    }
  },
  // 抖音式连刷：原地切换上一只/下一只标的，不堆积微信页面栈（重置字段并入 refresh 单次 setData）。
  switchPeer(event) {
    const nextId = String(event.currentTarget.dataset.id || "");
    if (!nextId || nextId === (this._targetId || this.data.id)) return;
    track("detail_open", { market: this._targetMarket || this.data.market, from: "peer_nav" });
    this._renderedKey = "";
    this._heroKlineRect = null;
    this._heroTrendRect = null;
    this._targetId = nextId;
    this._pendingPeerReset = true;
    this.refresh();
    if (typeof wx.pageScrollTo === "function") wx.pageScrollTo({ scrollTop: 0, duration: 150 });
  },
  toggleStar() {
    const item = this._detailItem;
    const view = this._fullView || this.data.view;
    if (!item || !view) return;
    const result = toggleQuickStar({
      market: item.market,
      id: item.id,
      name: view.title || item.name,
      code: view.code || item.code || "",
    });
    this.setData({ starred: result.starred });
    if (result.starred) {
      track("add_holding", { market: String(item.market), from: "quick_star" });
    } else {
      track("holding_delete", { market: String(item.market), from: "quick_star" });
    }
    if (typeof wx.showToast === "function") {
      wx.showToast({ title: result.starred ? "已收藏 · 我的页面直达" : "已取消收藏", icon: "none" });
    }
  },
  formatDividendCalc(calc, shares, years = 5, costMode = "spot") {
    if (!calc || !hasNumber(calc.dps) || !hasNumber(calc.price)) return null;
    const count = Number(shares) || 1000;
    const yrs = Number(years) >= 0 ? Number(years) : 5;
    const dps = Number(calc.dps);
    const spotPrice = Number(calc.price);
    const hasLowTarget = hasNumber(calc.addPrice) && Number(calc.addPrice) > 0 && Number(calc.addPrice) < spotPrice * 0.985;
    const lowPrice = hasLowTarget ? Number(calc.addPrice) : spotPrice * 0.94;
    const dip12Price = spotPrice * 0.88;
    const costModes = [
      { id: "spot", label: "按报价买" },
      { id: "low", label: hasLowTarget ? "低位区买" : "跌6%买" },
      { id: "dip12", label: "跌12%买" },
    ];
    const activeMode = costModes.some((m) => m.id === costMode) ? costMode : "spot";
    const entryPrice = activeMode === "low" ? lowPrice : (activeMode === "dip12" ? dip12Price : spotPrice);
    const annualCash = dps * count;
    const initCost = entryPrice * count;
    const spotCost = spotPrice * count;
    const savedCost = Math.max(0, Math.round(spotCost - initCost));
    const entryYieldPct = entryPrice > 0 ? (dps / entryPrice) * 100 : 0;
    let lifeTag = "约抵半年手机话费";
    if (annualCash >= 15000) lifeTag = `月均领 ¥${Math.round(annualCash / 12).toLocaleString("en-US")} 零花`;
    else if (annualCash >= 6000) lifeTag = "约抵全家年度旅行";
    else if (annualCash >= 3000) lifeTag = "约抵全年小区物业费";
    else if (annualCash >= 1200) lifeTag = "约抵全年水电燃气费";
    else if (annualCash >= 500) lifeTag = "约抵全年手机话费";
    const rate = entryPrice > 0 ? dps / entryPrice : 0;
    const dripShares = yrs > 0 ? Math.floor(count * Math.pow(1 + rate, yrs)) : count;
    const dripGainShares = Math.max(0, dripShares - count);
    const dripAnnualCash = dps * dripShares;
    const yocPct = initCost > 0 ? (dripAnnualCash / initCost) * 100 : 0;
    const dilutedPerShare = Math.max(0, entryPrice - dps * (yrs || 1));
    const pxDigits = calc.isFund || spotPrice < 5 ? 3 : 2;
    const unitWord = calc.isFund ? "份" : "股";
    const dripDonutSrc = dripGainShares > 0
      ? donutSvg([
          { value: count, color: "#133A63" },
          { value: dripGainShares, color: "#C89B5E" },
        ], { size: 112, strokeWidth: 20 })
      : "";
    return {
      shares: count,
      years: yrs,
      costMode: activeMode,
      costModes,
      year: calc.year,
      yearLabel: calc.yearLabel || `${calc.year}年度已实施`,
      unitWord,
      dpsText: `¥${dps.toFixed(4)}`,
      cashText: `¥${annualCash.toFixed(2)}`,
      entryPriceText: `¥${entryPrice.toFixed(pxDigits)}`,
      entryYieldText: `${entryYieldPct.toFixed(2)}%`,
      costLabel: activeMode === "spot" ? `${calc.priceAsOf} 对应市值` : `按 ¥${entryPrice.toFixed(pxDigits)} 买入本金`,
      costDiffText: savedCost > 0 ? `比现价少掏 ¥${savedCost.toLocaleString("en-US")}` : `买入息率 ${entryYieldPct.toFixed(2)}%`,
      lifeTag,
      costText: `¥${Math.round(initCost).toLocaleString("en-US")}`,
      priceAsOf: calc.priceAsOf,
      dripDonutSrc,
      dripSharesText: `${dripShares.toLocaleString("en-US")}${unitWord}`,
      dripGainText: dripGainShares > 0 ? `+${dripGainShares.toLocaleString("en-US")}${unitWord}` : "不变",
      dripCashText: `¥${Math.round(dripAnnualCash).toLocaleString("en-US")}`,
      yocText: `${yocPct.toFixed(2)}%`,
      dilutedCostText: `¥${dilutedPerShare.toFixed(pxDigits)}`,
    };
  },
  selectDividendShares(event) {
    const shares = Number(event.currentTarget.dataset.shares) || 1000;
    const calc = this._fullView && this._fullView.dividendCalc;
    if (!calc) return;
    this.setData({
      dividendShares: shares,
      dividendCalcView: this.formatDividendCalc(calc, shares, this.data.dividendYears, this.data.dividendCostMode),
    });
  },
  selectDividendYears(event) {
    const years = Number(event.currentTarget.dataset.years);
    if (!Number.isFinite(years)) return;
    const calc = this._fullView && this._fullView.dividendCalc;
    if (!calc) return;
    this.setData({
      dividendYears: years,
      dividendCalcView: this.formatDividendCalc(calc, this.data.dividendShares, years, this.data.dividendCostMode),
    });
  },
  selectDividendCostMode(event) {
    const mode = String(event.currentTarget.dataset.mode || "spot");
    if (mode === this.data.dividendCostMode) return;
    const calc = this._fullView && this._fullView.dividendCalc;
    if (!calc) return;
    this.setData({
      dividendCostMode: mode,
      dividendCalcView: this.formatDividendCalc(calc, this.data.dividendShares, this.data.dividendYears, mode),
    });
  },
  openGuruInvestor(event) {
    const id = String(event.currentTarget.dataset.id || "");
    if (!id) {
      wx.showToast({ title: "暂未收录该机构详情", icon: "none" });
      return;
    }
    if (this.data.holdingSheet) this.setData({ holdingSheet: null });
    track("detail_open", { market: "guru", from: "us_detail_guru" });
    openPage(`/pages/detail/index?market=guru&id=${encodeURIComponent(id)}`);
  },
  switchGuruHoldingsFilter(event) {
    const mode = String(event.currentTarget.dataset.filter || "all");
    if (mode !== "all" && mode !== "added") return;
    if (mode === this.data.guruHoldingsFilter) return;
    this.setData({ guruHoldingsFilter: mode });
  },
  openHoldingStock(event) {
    const ds = (event && event.currentTarget && event.currentTarget.dataset) || {};
    const { market, id, name, code } = ds;
    let targetMarket = String(market || "").trim();
    let targetId = String(id || "").trim();
    const label = String(name || code || "").trim();
    const isOption = /看涨|看跌|\b(PUT|CALL)\b/i.test(label) || String(ds.option || "") === "1";
    if (isOption) {
      wx.showToast({ title: "该项为期权合约，勿当正股查阅", icon: "none" });
      return;
    }
    if ((!targetMarket || !targetId) && this._latestSnapshot) {
      const resolved = resolveDetailStockLink(this._latestSnapshot, code, label);
      if (resolved && resolved.linkMarket && resolved.linkId) {
        targetMarket = resolved.linkMarket;
        targetId = resolved.linkId;
      }
    }
    if (targetMarket && targetId) {
      track("detail_open", { market: targetMarket, from: "guru_detail_holding" });
      openPage(`/pages/detail/index?market=${encodeURIComponent(targetMarket)}&id=${encodeURIComponent(targetId)}`);
      return;
    }
    wx.showToast({ title: "该海外标的暂未收录深度K线", icon: "none" });
  },
  closeHoldingSheet() {
    this.setData({ holdingSheet: null });
  },
  noop() {},
  formatHkIpoCalc(calc, mode = "cash1") {
    if (!calc || !hasNumber(calc.entryFee) || !(Number(calc.entryFee) > 0)) return null;
    const fee1 = Number(calc.entryFee);
    const m = String(mode || "cash1");
    const lots = m === "margin10" ? 10 : (m === "cash5" ? 5 : 1);
    const isMargin = m === "margin10";
    const interest = isMargin ? Math.round(fee1 * 9 * 0.039 * (3 / 365)) : 0;
    const brokerFee = isMargin ? 100 : 0;
    const extraCost = interest + brokerFee;
    const principal = isMargin ? Math.ceil(fee1 * 10 * 0.1 + brokerFee) : Math.ceil(fee1 * lots);
    const breakevenPct = ((fee1 * 0.011 + extraCost) / fee1) * 100;
    const gain10 = Math.round(fee1 * 0.1 - extraCost);
    const gain25 = Math.round(fee1 * 0.25 - extraCost);
    const loss10 = Math.round(fee1 * 0.1 + extraCost);
    const fmtHkSigned = (val) => `${val >= 0 ? "+" : "-"}HK$${Math.abs(val).toLocaleString("en-US")}`;
    return {
      mode: m,
      lotsText: `${lots}手（每手${calc.lotSize}）`,
      principalText: `HK$${principal.toLocaleString("en-US")}`,
      costNote: isMargin ? `约 HK$${extraCost} 借钱利息` : "HK$0 现金免息",
      breakevenText: `约 +${breakevenPct.toFixed(1)}%`,
      up10Text: fmtHkSigned(gain10),
      down10Text: `-HK$${loss10.toLocaleString("en-US")}`,
      scenarios: [
        { key: "d10", label: "首日 -10%", valText: `-HK$${loss10.toLocaleString("en-US")}`, tone: "down" },
        { key: "be", label: "保本涨幅", valText: `+${breakevenPct.toFixed(1)}%`, tone: "flat" },
        { key: "u10", label: "首日 +10%", valText: fmtHkSigned(gain10), tone: "up" },
        { key: "u25", label: "首日 +25%", valText: fmtHkSigned(gain25), tone: "up" },
      ],
    };
  },
  selectHkCalcMode(event) {
    const mode = String(event.currentTarget.dataset.mode || "cash1");
    const calc = this._fullView && this._fullView.hkIpoCalc;
    if (!calc) return;
    this.setData({
      hkCalcMode: mode,
      hkIpoCalcView: this.formatHkIpoCalc(calc, mode),
    });
  },
  // 借鉴韭圈儿×Claude：一键把当前详情页绘制成高清研报图片卡，支持长按保存或直接转发群聊。
  generateSharePoster() {
    if (this.data.posterBusy) return;
    const view = this._fullView || this.data.view;
    if (!view || !view.title) return;
    track("share_tap", { page: "detail_poster", market: this.data.market });
    let finished = false;
    let safetyTimer = null;
    const done = () => {
      if (finished) return;
      finished = true;
      if (safetyTimer) {
        clearTimeout(safetyTimer);
        safetyTimer = null;
      }
      if (typeof wx.hideLoading === "function") wx.hideLoading();
      this.setData({ posterBusy: false });
    };
    const onCanvasFail = () => {
      done();
      if (typeof wx.showToast === "function") {
        wx.showToast({ title: "画布暂未就绪，可点击右侧复制文字摘要", icon: "none" });
      }
    };
    if (typeof wx.showLoading === "function") wx.showLoading({ title: "正在生成研报图..." });
    if (typeof setTimeout === "function") {
      safetyTimer = setTimeout(onCanvasFail, 4500);
    }
    this.setData({ posterBusy: true }, () => {
      this.resolveCanvasNode("share-poster-canvas", 0, (ctx, w, h, canvas) => {
        if (finished) return;
        try {
          paintSharePoster(ctx, w, h, view, this.data.dataAsOf);
        } catch (err) {
          done();
          if (typeof wx.showToast === "function") wx.showToast({ title: "海报绘制失败，可先复制文字摘要", icon: "none" });
          return;
        }
        if (typeof wx.canvasToTempFilePath !== "function") {
          done();
          return;
        }
        wx.canvasToTempFilePath({
          canvas,
          fileType: "png",
          quality: 1,
          success: (res) => {
            done();
            if (res && res.tempFilePath && typeof wx.previewImage === "function") {
              wx.previewImage({ current: res.tempFilePath, urls: [res.tempFilePath] });
            }
          },
          fail: () => {
            done();
            if (typeof wx.showToast === "function") wx.showToast({ title: "图片导出失败，可点右侧复制摘要", icon: "none" });
          },
        });
      }, onCanvasFail);
    });
  },
  // 借鉴韭圈儿一图/研报分享：一键复制带日期与风控边界的结构化研报摘要，便于发群交流。
  copyShareCard() {
    const text = buildShareCardText(this._fullView || this.data.view, this.data.dataAsOf);
    if (!text) return;
    track("share_tap", { page: "detail_card", market: this.data.market });
    wx.setClipboardData({
      data: text,
      success: () => wx.showToast({ title: "已复制研报摘要", icon: "success" }),
      fail: () => wx.showToast({ title: "复制失败", icon: "none" }),
    });
  },
  openUsStart() {
    track("path_open", { path: "us-start", from: "detail" });
    openPage("/pages/guide/index?topic=us-start&from=detail");
  },
  openHkOpen() {
    track("path_open", { path: "hk-open", from: "detail" });
    openPage("/pages/guide/index?topic=hk-open&from=detail");
  },
  openAOpen() {
    track("path_open", { path: "a-open", from: "detail" });
    openPage("/pages/guide/index?topic=a-open&from=detail");
  },
  openGoldChannels() {
    track("path_open", { path: "gold-channels", from: "detail_gold" });
    openPage("/pages/workspace/index?tab=overview&sub=goldchan");
  },
  openGuruRadar() {
    track("path_open", { path: "guru-radar", from: "detail_guru" });
    openPage("/pages/workspace/index?tab=watch");
  },
  openMemberChannel(event) {
    const isVip = readIsVipFromCache();
    if (isVip !== this.data.isVip) {
      this.setData({ isVip });
    }
    if (!isVip) {
      track("community_open", { from: `detail_${this.data.market}` });
      openPage("/pages/community/index?from=detail");
      return;
    }
    this.openYueQr(event);
  },
  openYueQr(event) {
    const ds = (event && event.currentTarget && event.currentTarget.dataset) || {};
    const mkt = this.data.market;
    const defaultRemark = mkt === "gold" ? "水贝买金"
      : (mkt === "guru" || mkt === "guru-stock") ? "名人跟单"
      : mkt === "hk" ? "港股打新"
      : mkt === "a" ? "A股收息"
      : "美股答疑";
    const remark = String(ds.remark || defaultRemark);
    const title = String(ds.title || (mkt === "gold" ? "加岳老师微信 · 水贝买金" : "加岳老师微信 · 1v1面聊"));
    const subtitle = String(ds.subtitle || (mkt === "gold" ? "深圳水贝源头通道 · 5渠道比价答疑" : "进群交流 · 1v1 答疑 · 深圳线下见面"));
    track("offer_qr_open", { from: `detail_${mkt}`, remark });
    this.setData({
      yueQrVisible: true,
      yueQrRemark: remark,
      yueQrTitle: title,
      yueQrSubtitle: subtitle,
    });
  },
  closeYueQr() {
    this.setData({ yueQrVisible: false });
  },
  goBack() { wx.navigateBack({ fail: () => goHome() }); },
  goHome() { goHome(); },
  openLegal() { openPage("/pages/legal/index"); },
  toggleDetails() {
    this.setData({ detailsExpanded: !this.data.detailsExpanded });
  },
  toggleMoreEvidence() {
    this.setData({ moreEvidenceExpanded: !this.data.moreEvidenceExpanded });
  },
  toggleMoreCharts() {
    const next = !this.data.moreChartsExpanded;
    const all = this._activeChartsAll || this.data.activeCharts || [];
    this.setData({
      moreChartsExpanded: next,
      activeChartsShown: next ? all : all.slice(0, 1),
    });
  },
  toggleStrategy() {
    this.setData({ strategyExpanded: !this.data.strategyExpanded });
  },
  switchModule(event) {
    const moduleId = String(event.currentTarget.dataset.module || "summary");
    if (!moduleId || moduleId === this.data.activeModule) return;
    const view = this._fullView || this.data.view || {};
    if (!(view.modules || []).some((item) => item.id === moduleId)) return;
    track("detail_module_switch", { market: this.data.market, module: moduleId });
    const rawFullCharts = chartsForModule(view, moduleId);
    const fullCharts = moduleId === "overview"
      ? overviewChartsWithoutSnowflake(view, rawFullCharts)
      : rawFullCharts;
    const isCapped = CAPPED_CHART_MODULES.has(moduleId);
    this._activeChartsAll = fullCharts;
    const patch = {
      activeModule: moduleId,
      moreChartsExpanded: false,
      activeCharts: isCapped ? [] : fullCharts,
      activeChartsShown: isCapped ? fullCharts.slice(0, 1) : [],
      moreChartsCount: isCapped ? Math.max(0, fullCharts.length - 1) : 0,
      detailsExpanded: moduleId === "research" ? this.data.detailsExpanded : false,
      moreEvidenceExpanded: moduleId === "evidence" ? this.data.moreEvidenceExpanded : false,
    };
    // 仅按路径增量补丁 evidence/holdings/dynamics 字段（约 1.8 KB），绝不整包覆写 27.4 KB 的 view
    if (this._fullView && ["evidence", "finance", "research", "source", "risk", "summary"].includes(moduleId) && !this._hydratedEvidence) {
      this._hydratedEvidence = true;
      patch["view.facts"] = this._fullView.facts || [];
      patch["view.metrics"] = this._fullView.metrics || [];
      patch["view.analysis"] = this._fullView.analysis || [];
      patch["view.riskItems"] = this._fullView.riskItems || [];
      patch["view.sourceLinks"] = this._fullView.sourceLinks || [];
    } else if (this._fullView && moduleId === "dynamics" && this._fullView.dynamics != null && !this._hydratedDynamics) {
      this._hydratedDynamics = true;
      patch["view.dynamics"] = this._fullView.dynamics;
    } else if (this._fullView && moduleId === "holdings" && this._fullView.market === "guru" && !this._hydratedGuruHoldings) {
      this._hydratedGuruHoldings = true;
      patch["view.holdings"] = this._fullView.holdings || [];
    }
    this.setData(patch);
  },
  resolveCanvasNode(canvasId, attempt, onReady, onFail) {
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
              setTimeout(() => this.resolveCanvasNode(canvasId, attempt + 1, onReady, onFail), 40);
            } else {
              failOut();
            }
            return;
          }
          const canvas = hit.node;
          const dpr = (wx.getWindowInfo && wx.getWindowInfo().pixelRatio) || 1;
          canvas.width = hit.width * dpr;
          canvas.height = hit.height * dpr;
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            failOut();
            return;
          }
          ctx.scale(dpr, dpr);
          onReady(ctx, hit.width, hit.height, canvas);
        });
    } catch (_) {
      failOut();
    }
  },
  openMember() {
    track("member_open", { from: "detail" });
    openPage("/pages/community/index?from=detail");
  },
  openWorkspace() {
    this.openSnapshotSheet();
  },
  openWorkspaceAction(event) {
    const addon = event.currentTarget.dataset.addon || "track";
    if (addon === "track" || addon === "evidence" || addon === "snapshot") {
      this.openSnapshotSheet();
      return;
    }
    const market = ["hk", "us", "a", "gold"].includes(this.data.market) ? this.data.market : "other";
    const focus = addon === "remind" || addon === "calendar" ? "calendar" : "watch";
    const query = [
      `market=${encodeURIComponent(market)}`,
      `name=${encodeURIComponent(this.data.view.title || "")}`,
      `code=${encodeURIComponent(this.data.view.code || "")}`,
      `addon=${encodeURIComponent(addon)}`,
      `focus=${encodeURIComponent(focus)}`,
    ].join("&");
    track("workspace_open", { from: "detail", addon });
    openPage(`/pages/workspace/index?${query}`);
  },
  openSnapshotSheet() {
    if (this.data.snapshotSaved) {
      track("snapshot_open", { market: this.data.market });
      const market = ["hk", "us", "a", "gold"].includes(this.data.market) ? this.data.market : "other";
      openPage(`/pages/workspace/index?market=${encodeURIComponent(market)}&name=${encodeURIComponent(this.data.view.title || "")}&code=${encodeURIComponent(this.data.view.code || "")}&focus=review&addon=evidence`);
      return;
    }
    const probe = {
      market: ["hk", "us", "a", "gold"].includes(this.data.market) ? this.data.market : "other",
      code: this.data.view.code || this.data.id || "",
      name: this.data.view.title || "",
    };
    const fact = captureFact(probe, this._latestSnapshot);
    const preview = {
      ...fact,
      researchScore: this.data.view.researchScore,
      researchScoreLabel: this.data.view.researchScoreLabel || "研究观察分",
      risk: fact.risk || this.data.view.risk || "",
      analysis: (this.data.view.quickAnswer || this.data.view.answer || "").slice(0, 120),
    };
    track("snapshot_preview", { market: probe.market });
    this.setData({
      snapshotSheetOpen: true,
      snapshotPreview: preview,
      snapshotNote: "",
      reasonIndex: 0,
      reviewConditionIndex: 0,
      reviewAtPreset: 14,
      snapshotNote: "",
      snapshotReviewAt: addDaysLabel(todayLabelLocal(), 14),
    });
  },
  closeSnapshotSheet() {
    this.setData({ snapshotSheetOpen: false });
  },
  selectReasonChip(event) {
    this.setData({ reasonIndex: Number(event.currentTarget.dataset.index) || 0 });
  },
  selectReviewChip(event) {
    this.setData({ reviewConditionIndex: Number(event.currentTarget.dataset.index) || 0 });
  },
  selectReviewAtPreset(event) {
    const days = Number(event.currentTarget.dataset.days) || 14;
    this.setData({
      reviewAtPreset: days,
      snapshotReviewAt: addDaysLabel(todayLabelLocal(), days),
    });
  },
  changeReason(event) {
    this.setData({ reasonIndex: Number(event.detail.value) || 0 });
  },
  changeReviewCondition(event) {
    this.setData({ reviewConditionIndex: Number(event.detail.value) || 0 });
  },
  inputSnapshotNote(event) {
    this.setData({ snapshotNote: event.detail.value });
  },
  inputSnapshotReviewAt(event) {
    this.setData({ snapshotReviewAt: event.detail.value, reviewAtPreset: 0 });
  },
  confirmSnapshotSave() {
    if (this.data.snapshotSaving) return;
    const reason = REASON_OPTIONS[this.data.reasonIndex] || REASON_OPTIONS[0];
    const condition = REVIEW_CONDITION_OPTIONS[this.data.reviewConditionIndex] || REVIEW_CONDITION_OPTIONS[0];
    const market = ["hk", "us", "a", "gold"].includes(this.data.market) ? this.data.market : "other";
    const name = this.data.view.title || "";
    const code = this.data.view.code || this.data.id || "";
    const preview = this.data.snapshotPreview || {};
    const payloadBase = {
      market,
      name,
      code,
      note: this.data.snapshotNote || "",
      thesis: reason.label,
      invalidation: condition.label,
      reasonId: reason.id,
      reasonLabel: reason.label,
      reviewConditionId: condition.id,
      reviewConditionLabel: condition.label,
      nextReviewAt: this.data.snapshotReviewAt || "",
      pageSource: "detail",
      baselineFact: preview,
    };

    // 非会员也可预览；正式保存时若额度不足再进入会员说明。
    this.setData({ snapshotSaving: true });
    wx.showLoading({ title: "正在保存", mask: true });
    const evidence = captureDecisionEvidence({
      title: `决策快照 · ${name}`,
      market,
      name,
      code,
    }, this._latestSnapshot);

    saveWatchItem(payloadBase)
      .then((workspace) => saveDecision({
        title: `决策快照 · ${name}`,
        note: this.data.snapshotNote || "",
        market,
        name,
        code,
        invalidation: condition.label,
        nextReviewAt: this.data.snapshotReviewAt || "",
        reasonId: reason.id,
        reasonLabel: reason.label,
        reviewConditionId: condition.id,
        reviewConditionLabel: condition.label,
        pageSource: "detail",
        evidence,
      }).catch((error) => {
        // 关注基线已写入时，想法额度用尽不阻断主流程。
        if (error && (error.code === "FREE_LIMIT" || error.code === "WORKSPACE_LIMIT")) {
          return workspace;
        }
        throw error;
      }))
      .then(() => {
        track("snapshot_create", { market, free: !this.data.memberActive });
        this.setData({
          snapshotSheetOpen: false,
          snapshotSaved: true,
        });
        wx.showToast({ title: "决策快照已保存", icon: "success" });
      })
      .catch((error) => {
        if (error && (error.code === "ENTITLEMENT_REQUIRED" || error.code === "FREE_LIMIT" || /会员|免费/.test(error.message || ""))) {
          track("member_purchase_from_snapshot", { market });
          this.setData({ snapshotSheetOpen: false });
          wx.showModal({
            title: "保存需要会员或免费额度",
            content: (error.message || "公开答案仍免费。会员用于持续跟踪、决策快照与节点提醒。") + "\n\n刚才只是预览，尚未保存成功。",
            confirmText: "查看会员",
            success: (result) => {
              if (result.confirm) openPage("/pages/community/index?from=detail");
            },
          });
          return;
        }
        wx.showModal({
          title: "未能保存",
          content: error.message || "请稍后重试",
          showCancel: false,
        });
      })
      .finally(() => {
        wx.hideLoading();
        this.setData({ snapshotSaving: false });
      });
  },
  onShareAppMessage() {
    track("share_tap", { page: "detail" });
    return { title: `${this.data.view.title || "研究资料"}｜望岳投资`, path: `/pages/detail/index?market=${this.data.market}&id=${encodeURIComponent(this.data.id)}` };
  },
  onShareTimeline() {
    track("share_tap", { page: "detail", channel: "timeline" });
    return { title: `${this.data.view.title || "研究资料"}｜望岳投资`, query: `market=${this.data.market}&id=${encodeURIComponent(this.data.id)}` };
  },
});
