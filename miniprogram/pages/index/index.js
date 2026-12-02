const { loadSnapshot, snapshotVersionKey } = require("../../data/store");
const globalMarkets = require("../../data/global-markets");
const { track, trackHomeVisit } = require("../../utils/analytics");
const { FOOTER_DISCLAIMER } = require("../../utils/disclaimer");
const { allItems, usPoolItems } = require("../../utils/answers");
const OFFERS = require("../../config/offers");
const SERVICE_LINKS = require("../../config/services");
const { asOfText } = require("../../utils/dates");
const { openPage, openTab } = require("../../utils/nav");
const { getDisplayMode } = require("../../utils/display-mode");
const { sampleSeries } = require("../../utils/sparkline");
const { searchIconSvg, cleanSparkSvg, ipoTrackSvg, brandCrestSvg, uiMiniIconSvg } = require("../../utils/svg-charts");

const SERVICES = SERVICE_LINKS.filter((entry) => OFFERS.some((offer) =>
  entry.offerIds.includes(offer.id) && (offer.copy || offer.image || offer.pending)));

const MARKET_TAG = {
  hk: "港股",
  us: "美股",
  a: "A股",
  gold: "黄金",
  guru: "机构",
};

const CORE_ENTRIES = [
  {
    id: "hk",
    market: "hk",
    action: "section",
    icon: "/assets/home/hk.svg",
    title: "港股打新",
    sub: "招股与战绩",
    help: "招股资料和上市首日涨跌",
  },
  {
    id: "us",
    market: "us",
    action: "section",
    icon: "/assets/home/us.svg",
    title: "美股投资",
    sub: "七巨头估值",
    help: "七家大公司和热门股票",
  },
  {
    id: "a",
    market: "a",
    action: "section",
    icon: "/assets/home/a.svg",
    title: "A股收息",
    sub: "稳分红高息",
    help: "分红稳定性和历史股息率",
  },
  {
    id: "gold",
    market: "gold",
    action: "section",
    icon: "/assets/home/gold.svg",
    title: "黄金追踪",
    sub: "上海金走势",
    help: "金价·历史走势·对照",
  },
  {
    id: "guru",
    market: "guru",
    action: "section",
    icon: "/assets/home/guru.svg",
    title: "聪明钱跟踪",
    sub: "大佬重仓股",
    help: "持仓·动向·趋势",
  },
];

// 保留完整九项入口供服务门禁核验与更多服务抽屉调用
const GRID_ENTRIES = [
  ...CORE_ENTRIES.map((item) => ({ ...item })),
  ...SERVICES.map((item) => ({ ...item, action: "page" })),
];

// 首页「常用功能」2×2 核心四宫格（严格对齐预览图 Screen 1）
const FEATURED_FUNCTIONS = [
  {
    id: "fn-hk",
    title: "港股打新",
    sub: "招股与首日战绩",
    icon: "/assets/home/hk.svg",
    url: "/pages/section/index?market=hk",
  },
  {
    id: "fn-val",
    title: "资产估值",
    sub: "港美A高低分位",
    icon: "/assets/home/valuation.svg",
    url: "/pages/tool-lab/index?tool=valuation",
  },
  {
    id: "fn-cal",
    title: "分红日历",
    sub: "派息与打新排期",
    icon: "/assets/home/calendar.svg",
    url: "/pages/calendar/index?tab=div",
  },
  {
    id: "fn-guru",
    title: "名人持仓",
    sub: "15家顶级机构",
    icon: "/assets/home/guru.svg",
    url: "/pages/section/index?market=guru",
  },
];

const QUICK_PILLS = [
  { id: "a", title: "A股收息", url: "/pages/section/index?market=a" },
  { id: "us", title: "美股七巨头", url: "/pages/section/index?market=us" },
  { id: "gold", title: "黄金追踪", url: "/pages/section/index?market=gold" },
  { id: "know", title: "财富知识", url: "/pages/knowledge/index" },
  { id: "paid-group", title: "会员群", url: "/pages/community/index" },
  { id: "accounts", title: "港美股指引", url: "/pages/guide/index?topic=accounts" },
  { id: "a-open", title: "A股开户", url: "/pages/guide/index?topic=a-open" },
  { id: "info", title: "海外访问", url: "/pages/guide/index?topic=info" },
];

const SEARCH_ALIASES = {
  "600036": "招行",
  "601398": "工行 宇宙行",
  "601939": "建行",
  "601288": "农行",
  "601988": "中行",
  "601328": "交行",
  "600900": "长电 水电",
  "601088": "神华 煤炭",
  "600938": "海油 中海油",
  "600941": "移动 中移动",
  "515180": "红利etf 中证红利 etf",
  GOOGL: "google 谷歌 alphabet",
  META: "facebook fb 脸书",
  AAPL: "iphone 苹果",
  MSFT: "microsoft 微软",
  NVDA: "nvidia 英伟达 老黄",
  AMZN: "amazon 亚马逊",
  TSLA: "tesla 特斯拉 马斯克",
  TSM: "tsmc 台积电",
};

function formatIndexNum(val, digits = 1) {
  const n = Number(val);
  if (!Number.isFinite(n)) return "—";
  return n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function buildGlobalOverview() {
  const idx = (globalMarkets && globalMarkets.indices) || {};
  const specs = [
    { key: "sse", label: "A股", tab: "a" },
    { key: "hsi", label: "港股", tab: "hk" },
    { key: "spx", label: "美股", tab: "us" },
  ];
  return specs.map((sp) => {
    const item = idx[sp.key] || {};
    const pct = Number(item.changePercent) || 0;
    const arrow = pct > 0 ? "▲" : (pct < 0 ? "▼" : "•");
    const sign = pct > 0 ? "+" : "";
    return {
      key: sp.key,
      marketTab: sp.tab,
      label: sp.label,
      subName: item.name || sp.label,
      priceText: formatIndexNum(item.price, 1),
      deltaText: `${arrow} ${sign}${pct.toFixed(2)}%`,
      tone: pct > 0 ? "up" : (pct < 0 ? "down" : "flat"),
    };
  });
}

function buildHotPicks(snapshot) {
  const usPool = usPoolItems(snapshot);
  const hkPool = allItems(snapshot, "hk");
  const aPool = allItems(snapshot, "a").filter((item) => (item.raw && item.raw.assetType) !== "fund");
  const itemMap = new Map();
  for (const item of usPool) itemMap.set(`us:${item.id}`, { market: "us", item });
  for (const item of hkPool) itemMap.set(`hk:${item.id}`, { market: "hk", item });
  for (const item of aPool) itemMap.set(`a:${item.id}`, { market: "a", item });
  const keys = [
    usPool[0] && `us:${usPool[0].id}`,
    aPool[0] && `a:${aPool[0].id}`,
    hkPool[0] && `hk:${hkPool[0].id}`,
  ].filter(Boolean);
  return keys.map((key) => {
    const { market, item } = itemMap.get(key);
    const raw = item.raw || {};
    let figure = "";
    if (market === "us" && Number.isFinite(Number(raw.price))) figure = `$${Number(raw.price).toFixed(2)}`;
    else if (market === "a" && Number.isFinite(Number(raw.currentPrice))) figure = `¥${Number(raw.currentPrice).toFixed(2)}`;
    else if (market === "hk" && raw.offerPrice) figure = `HK$${String(raw.offerPrice).replace(/[^\d.-]/g, "")}`;
    let sparkSrc = "";
    if (market === "hk") {
      sparkSrc = ipoTrackSvg({ stepIndex: 0, lockPercent: Number(raw.cornerstonePercent) || 32, width: 180, height: 48 });
    } else {
      const closes = (Array.isArray(raw.history) ? raw.history : [])
        .map((e) => Number(e && e.close != null ? e.close : e))
        .filter((v) => Number.isFinite(v) && v > 0)
        .slice(-30);
      if (closes.length >= 6) sparkSrc = cleanSparkSvg(sampleSeries(closes, 24), { width: 180, height: 48 });
    }
    return { key, market, id: item.id, label: item.name, figure, sparkSrc };
  });
}

function buildSearchIndex(snapshot) {
  const rows = [];
  const seen = new Set();
  const pushItem = (market, item) => {
    if (!item || !item.id) return;
    if (market === "guru" && item.group === "overlap") return;
    const normId = market === "a"
      ? String(item.id || "").replace(/\.(SH|SZ)$/i, "").toUpperCase()
      : (market === "hk" ? String(item.id || "").replace(/\.HK$/i, "").toUpperCase() : String(item.id || ""));
    const key = `${market}:${normId}`;
    if (seen.has(key)) return;
    seen.add(key);
    const raw = item.raw || {};
    const name = String(item.name || "");
    let code = String(item.code || "");
    if (market === "a" && code && !/\.(SH|SZ)$/i.test(code)) {
      code = /^6|^5/.test(code) ? `${code}.SH` : `${code}.SZ`;
    } else if (market === "guru" && !code && raw.profile && raw.profile.org) {
      code = String(raw.profile.org);
    }
    let figure = "";
    if (market === "us" && Number.isFinite(Number(raw.price))) figure = `$${Number(raw.price).toFixed(2)}`;
    else if (market === "a" && Number.isFinite(Number(raw.currentPrice))) {
      figure = raw.assetType === "fund" ? `¥${Number(raw.currentPrice).toFixed(3)}` : `¥${Number(raw.currentPrice).toFixed(2)}`;
    } else if (market === "hk" && item.badge) figure = String(item.badge);
    else if (market === "guru" && raw.reportDate) figure = String(raw.reportDate).slice(0, 10);
    const alias = SEARCH_ALIASES[normId.toUpperCase()] || "";
    const holdingNames = market === "guru" && Array.isArray(raw.holdings)
      ? raw.holdings.slice(0, 10).map((h) => ({
          short: String(h.shortName || h.ticker || "").trim(),
          hay: `${h.shortName || ""} ${h.ticker || ""} ${h.name || ""}`.toLowerCase(),
        })).filter((h) => h.short)
      : [];
    const holdingHay = holdingNames.map((h) => h.hay).join(" ");
    rows.push({
      key,
      market,
      marketTag: MARKET_TAG[market] || "资料",
      id: market === "a" ? normId : item.id,
      name,
      code,
      figure,
      holdingNames,
      primaryHay: `${name} ${code} ${alias}`.toLowerCase(),
      haystack: `${name} ${code} ${alias} ${holdingHay} ${MARKET_TAG[market] || ""}`.toLowerCase(),
    });
  };
  for (const item of usPoolItems(snapshot)) pushItem("us", item);
  for (const market of ["a", "hk", "guru", "gold"]) {
    for (const item of allItems(snapshot, market)) pushItem(market, item);
  }
  for (const quote of (snapshot && snapshot.aShare && snapshot.aShare.quotes) || []) {
    if (quote && quote.code && quote.name) {
      pushItem("a", { id: quote.code, name: quote.name, code: quote.code, raw: quote });
    }
  }
  return rows;
}

Page({
  data: {
    displayMode: "simple",
    entries: GRID_ENTRIES,
    featuredFunctions: FEATURED_FUNCTIONS,
    quickPills: QUICK_PILLS,
    brandCrestSrc: brandCrestSvg(),
    searchIconSrc: searchIconSvg("#133A63"),
    bellIconSrc: uiMiniIconSvg("bell"),
    bulbIconSrc: uiMiniIconSvg("bulb"),
    marketOverview: buildGlobalOverview(),
    marketInsight: (globalMarkets && globalMarkets.insight) || {
      title: "今日市场解读",
      summary: "全球核心指数与龙头分红稳健，点击查看多市场全景",
    },
    showSearchPanel: false,
    searchQuery: "",
    searchResults: [],
    dataAsOf: "",
    footerDisclaimer: FOOTER_DISCLAIMER,
  },
  onLoad() {
    trackHomeVisit();
    this._snapshot = null;
    this._searchIndex = null;
    this._dataKey = "";
    this.setData({ displayMode: getDisplayMode() });
    this.refreshAnswers();
  },
  onShow() {
    const mode = getDisplayMode();
    if (mode !== this.data.displayMode) {
      this.setData({ displayMode: mode });
    }
  },
  onPullDownRefresh() {
    this.refreshAnswers(() => wx.stopPullDownRefresh(), true);
  },
  refreshAnswers(done, force = false) {
    loadSnapshot(
      (data, source, meta = {}) => {
        const kind = meta.kind || "aging";
        const dataKey = snapshotVersionKey(data, "");
        const nextAsOf = asOfText(data.updatedAt, kind);
        this._snapshot = data;
        const patch = {};
        if (nextAsOf !== this.data.dataAsOf) patch.dataAsOf = nextAsOf;
        if (force || !this._dataKey || dataKey !== this._dataKey) {
          this._dataKey = dataKey;
          this._searchIndex = null;
        }
        if (Object.keys(patch).length) this.setData(patch);
      },
      done,
      { force },
    );
  },
  toggleSearchPanel() {
    const next = !this.data.showSearchPanel;
    if (next && !this._searchIndex && this._snapshot) {
      this._searchIndex = buildSearchIndex(this._snapshot);
    }
    this.setData({
      showSearchPanel: next,
      searchQuery: next ? this.data.searchQuery : "",
      searchResults: next ? this.data.searchResults : [],
    });
  },
  onSearchInput(event) {
    const query = String((event.detail && event.detail.value) || "").trim();
    if (!query) {
      this.setData({ searchQuery: "", searchResults: [] });
      return;
    }
    if (!this._searchIndex && this._snapshot) {
      this._searchIndex = buildSearchIndex(this._snapshot);
    }
    const q = query.toLowerCase();
    const matches = (this._searchIndex || [])
      .filter((row) => row.haystack.includes(q))
      .sort((a, b) => Number(b.primaryHay.includes(q)) - Number(a.primaryHay.includes(q)))
      .slice(0, 8)
      .map((row) => {
        if (row.market === "guru" && !row.primaryHay.includes(q) && row.holdingNames.length) {
          const hit = row.holdingNames.find((h) => h.hay.includes(q));
          if (hit) return { ...row, figure: `重仓 ${hit.short}` };
        }
        return row;
      });
    this.setData({ searchQuery: query, searchResults: matches });
  },
  clearSearch() {
    this.setData({ searchQuery: "", searchResults: [], showSearchPanel: false });
  },
  openSearchResult(event) {
    const { market, id } = event.currentTarget.dataset;
    if (!market || !id) return;
    track("detail_open", { market: String(market), from: "home_search" });
    this.setData({ searchQuery: "", searchResults: [], showSearchPanel: false });
    wx.navigateTo({ url: `/pages/detail/index?market=${encodeURIComponent(market)}&id=${encodeURIComponent(id)}` });
  },
  openMarketOverview(event) {
    const tab = (event && event.currentTarget && event.currentTarget.dataset && event.currentTarget.dataset.tab) || "a";
    track("market_tab_open", { tab: String(tab), from: "home_overview" });
    openTab(`/pages/market/index?tab=${encodeURIComponent(tab)}`);
  },
  openToolsTab() {
    track("tools_tab_open", { from: "home_more" });
    openTab("/pages/tools/index");
  },
  openCalendarBell() {
    track("calendar_open", { from: "home_bell" });
    openPage("/pages/calendar/index?tab=div");
  },
  openInsight() {
    track("knowledge_open", { from: "home_insight" });
    openPage("/pages/knowledge/index");
  },
  openFeaturedFn(event) {
    const url = event.currentTarget.dataset.url;
    if (!url) return;
    track("path_open", { path: String(event.currentTarget.dataset.id || ""), from: "home_fn" });
    openPage(url);
  },
  openQuickPill(event) {
    const url = event.currentTarget.dataset.url;
    if (!url) return;
    track("path_open", { path: String(event.currentTarget.dataset.id || ""), from: "home_pill" });
    openPage(url);
  },
  openGridEntry(event) {
    const id = event.currentTarget.dataset.id;
    const entry = this.data.entries.find((item) => item.id === id);
    if (!entry) return;
    if (entry.action === "page") {
      track("path_open", { path: String(entry.id), from: "grid" });
      openPage(entry.url);
      return;
    }
    if (entry.action === "section") {
      track("section_open", { market: String(entry.id), from: "grid" });
      wx.navigateTo({ url: `/pages/section/index?market=${entry.id}` });
    }
  },
  onShareAppMessage() {
    track("share_tap", { page: "home" });
    return {
      title: "望潮｜看懂全球资产 · 掌握财富方向",
      path: "/pages/index/index",
    };
  },
  onShareTimeline() {
    return { title: "望潮｜看懂全球资产 · 掌握财富方向" };
  },
});
