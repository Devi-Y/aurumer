const { loadSnapshot, snapshotVersionKey } = require("../../data/store");
const bundledGlobalMarkets = require("../../data/global-markets");
const { track, trackHomeVisit } = require("../../utils/analytics");
const { FOOTER_DISCLAIMER } = require("../../utils/disclaimer");
const { allItems, usPoolItems } = require("../../utils/answers");
const OFFERS = require("../../config/offers");
const SERVICE_LINKS = require("../../config/services");
const { asOfText } = require("../../utils/dates");
const { openPage } = require("../../utils/nav");
const { sampleSeries } = require("../../utils/sparkline");
const { searchIconSvg, cleanSparkSvg, ipoTrackSvg, brandCrestSvg } = require("../../utils/svg-charts");

const SERVICES = SERVICE_LINKS.filter((entry) => OFFERS.some((offer) =>
  entry.offerIds.includes(offer.id) && (offer.copy || offer.image || offer.pending)));

const MARKET_TAG = {
  hk: "港股",
  us: "美股",
  a: "A股",
  gold: "黄金",
  guru: "名人",
};

const CORE_ENTRIES = [
  {
    id: "hk",
    market: "hk",
    action: "section",
    icon: "/assets/home/hk.svg",
    title: "港股打新",
    sub: "新股与战绩",
    help: "招股资料和上市首日涨跌",
  },
  {
    id: "us",
    market: "us",
    action: "section",
    icon: "/assets/home/us.svg",
    title: "美股指数",
    sub: "标普纳指七雄",
    help: "宽基指数ETF与核心龙头",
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
    title: "黄金投资",
    sub: "沪金与国际金",
    help: "金价·历史走势·折算价差",
  },
  {
    id: "guru",
    market: "guru",
    action: "section",
    icon: "/assets/home/guru.svg",
    title: "名人持仓",
    sub: "15家大佬重仓",
    help: "持仓·动向·长期策略",
  },
];

// 九宫格完整九大核心模块：前五项投研（港股打新/美股指数/A股收息/黄金投资/名人持仓）+ 后四项指引与沟通
const GRID_ENTRIES = [
  ...CORE_ENTRIES.map((item) => ({ ...item })),
  ...SERVICES.map((item) => ({ ...item, action: "page" })),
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
  VOO: "标普500 etf 标普",
  QQQ: "纳指100 纳斯达克 etf",
  SCHD: "美股红利 etf",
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

function buildGlobalOverview(snapshot) {
  const gm = (snapshot && snapshot.globalMarkets) || bundledGlobalMarkets || {};
  const idx = gm.indices || {};
  const specs = [
    { key: "hsi", label: "港股", sub: "恒生指数", market: "hk" },
    { key: "spx", label: "美股", sub: "标普500", market: "us" },
    { key: "sse", label: "A股", sub: "上证指数", market: "a" },
  ];
  return specs.map((sp) => {
    const item = idx[sp.key] || {};
    const pct = Number(item.changePercent) || 0;
    const arrow = pct > 0 ? "▲" : (pct < 0 ? "▼" : "•");
    const sign = pct > 0 ? "+" : "";
    return {
      key: sp.key,
      market: sp.market,
      label: sp.label,
      subName: sp.sub,
      priceText: formatIndexNum(item.price, 1),
      deltaText: `${arrow} ${sign}${pct.toFixed(2)}%`,
      tone: pct > 0 ? "up" : (pct < 0 ? "down" : "flat"),
    };
  });
}

function buildPulseSummary(snapshot) {
  const hkActive = Array.isArray(snapshot?.hk?.listings)
    ? snapshot.hk.listings.filter((x) => x && !x.withdrawn).length
    : 0;
  const sleeves = Array.isArray(snapshot?.us?.sleeveQuotes) ? snapshot.us.sleeveQuotes : [];
  const voo = sleeves.find((x) => x && x.symbol === "VOO");
  const domGold = Number(snapshot?.gold?.quotes?.domestic?.price);
  const parts = [];
  if (hkActive > 0) parts.push(`港股招股关注 ${hkActive} 只`);
  if (voo && Number.isFinite(Number(voo.price))) parts.push(`标普VOO $${Number(voo.price).toFixed(0)}`);
  if (Number.isFinite(domGold) && domGold > 0) parts.push(`沪金 ¥${domGold.toFixed(0)}/克`);
  return parts.length ? parts.join(" · ") : "港美核心指数、A股分红与沪金数据每日盘后自动同步";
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
    entries: GRID_ENTRIES,
    brandCrestSrc: brandCrestSvg(),
    searchIconSrc: searchIconSvg("#133A63"),
    marketOverview: buildGlobalOverview(null),
    pulseSummary: buildPulseSummary(null),
    marketAsOfShort: "盘后自动同步",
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
    this.refreshAnswers();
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
        const rawDate = String(data?.globalMarkets?.updatedAt || data?.updatedAt || "").slice(5, 10);
        this._snapshot = data;
        const patch = {
          marketOverview: buildGlobalOverview(data),
          pulseSummary: buildPulseSummary(data),
          marketAsOfShort: rawDate ? `截至 ${rawDate} · 自动更新` : "盘后自动更新",
        };
        if (nextAsOf !== this.data.dataAsOf) patch.dataAsOf = nextAsOf;
        if (force || !this._dataKey || dataKey !== this._dataKey) {
          this._dataKey = dataKey;
          this._searchIndex = null;
        }
        this.setData(patch);
      },
      done,
      { force },
    );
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
    this.setData({ searchQuery: "", searchResults: [] });
  },
  openSearchResult(event) {
    const { market, id } = event.currentTarget.dataset;
    if (!market || !id) return;
    track("detail_open", { market: String(market), from: "home_search" });
    this.setData({ searchQuery: "", searchResults: [] });
    wx.navigateTo({ url: `/pages/detail/index?market=${encodeURIComponent(market)}&id=${encodeURIComponent(id)}` });
  },
  openMarketOverview(event) {
    const market = (event && event.currentTarget && event.currentTarget.dataset && event.currentTarget.dataset.market) || "us";
    track("section_open", { market: String(market), from: "home_overview" });
    wx.navigateTo({ url: `/pages/section/index?market=${encodeURIComponent(market)}` });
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
      title: "望岳｜投好香港美国的股票 · 配好合适的海外身份 · 守好家庭的现金流",
      path: "/pages/index/index",
    };
  },
  onShareTimeline() {
    return { title: "望岳｜投好香港美国的股票 · 配好合适的海外身份 · 守好家庭的现金流" };
  },
});
