const { loadSnapshot } = require("../../data/store");
const globalMarkets = require("../../data/global-markets");
const { consumeTabQuery, openPage } = require("../../utils/nav");
const { getDisplayMode } = require("../../utils/display-mode");
const { track } = require("../../utils/analytics");
const { FOOTER_DISCLAIMER } = require("../../utils/disclaimer");
const { allItems, usPoolItems } = require("../../utils/answers");
const { marketAreaSvg, flowBarsSvg } = require("../../utils/svg-charts");

const MARKET_TABS = [
  { id: "a", label: "A股" },
  { id: "hk", label: "港股" },
  { id: "us", label: "美股" },
  { id: "gold", label: "黄金" },
  { id: "fx", label: "外汇" },
];

const PERIODS = [
  { id: "m1", label: "近1月", points: 22 },
  { id: "m3", label: "近3月", points: 62 },
  { id: "m6", label: "近半年", points: 120 },
  { id: "y1", label: "近1年", points: 240 },
];

function fmtNum(val, digits = 2) {
  const n = Number(val);
  if (!Number.isFinite(n)) return "—";
  return n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function signedStr(val, digits = 2, suffix = "") {
  const n = Number(val);
  if (!Number.isFinite(n)) return "—";
  return `${n > 0 ? "+" : ""}${n.toFixed(digits)}${suffix}`;
}

function buildMarketView(tabId, periodId, snapshot) {
  const idxMap = (globalMarkets && globalMarkets.indices) || {};
  const cfgByTab = {
    a: {
      heroKey: "sse",
      subKeys: ["szse", "chinext"],
      flowTitle: "市场成交与资金脉搏",
      flowLabel: "沪深两市实时成交额",
      flowValue: globalMarkets.aShareTurnoverYi ? `${globalMarkets.aShareTurnoverYi.toLocaleString("en-US")}亿` : "10,991亿",
      flowTone: "up",
      deepLabel: "进入 A股收息深度榜（20只）›",
      deepUrl: "/pages/section/index?market=a",
    },
    hk: {
      heroKey: "hsi",
      subKeys: ["hstech", "hscei"],
      flowTitle: "港股新股与主板脉搏",
      flowLabel: "近50只新股首日上涨胜率",
      flowValue: "52.0%",
      flowTone: "up",
      deepLabel: "进入 港股打新与战绩专区 ›",
      deepUrl: "/pages/section/index?market=hk",
    },
    us: {
      heroKey: "spx",
      subKeys: ["ixic", "dji"],
      flowTitle: "美股科技与宽基脉搏",
      flowLabel: "VOO 标普500基准最新价",
      flowValue: "$679.33",
      flowTone: "up",
      deepLabel: "进入 美股七巨头与30只核心池 ›",
      deepUrl: "/pages/section/index?market=us",
    },
    gold: {
      heroKey: "sge_gold",
      subKeys: ["comex_gold"],
      flowTitle: "国内外金价折算对照",
      flowLabel: "上海金 Au99.99 单位克价",
      flowValue: `${fmtNum((idxMap.sge_gold && idxMap.sge_gold.price) || 780, 2)} 元/克`,
      flowTone: "up",
      deepLabel: "进入 黄金买卖观察区间详情 ›",
      deepUrl: "/pages/section/index?market=gold",
    },
    fx: {
      heroKey: "usdcnh",
      subKeys: ["hkdcny", "eurusd"],
      flowTitle: "跨境换汇参考汇率",
      flowLabel: "100 港币折合人民币",
      flowValue: idxMap.hkdcny ? `¥${(Number(idxMap.hkdcny.price) * 100).toFixed(2)}` : "¥84.95",
      flowTone: "flat",
      deepLabel: "查看 港美股换汇与渠道指引 ›",
      deepUrl: "/pages/guide/index?topic=accounts",
    },
  };

  const cfg = cfgByTab[tabId] || cfgByTab.a;
  const hero = idxMap[cfg.heroKey] || idxMap.sse || {};
  const digits = Number.isFinite(hero.digits) ? hero.digits : 2;
  const periodObj = PERIODS.find((p) => p.id === periodId) || PERIODS[0];
  const fullSeries = Array.isArray(hero.series) ? hero.series : [];
  const sliced = fullSeries.slice(-periodObj.points);
  const pct = Number(hero.changePercent) || 0;
  const tone = pct >= 0 ? "up" : "down";
  const arrow = pct > 0 ? "▲" : (pct < 0 ? "▼" : "•");

  const subCards = cfg.subKeys
    .map((k) => idxMap[k])
    .filter(Boolean)
    .map((sub) => {
      const sp = Number(sub.changePercent) || 0;
      const sa = sp > 0 ? "▲" : (sp < 0 ? "▼" : "•");
      return {
        key: sub.key,
        name: sub.name,
        priceText: fmtNum(sub.price, sub.digits ?? 2),
        deltaText: `${sa} ${signedStr(sub.change, sub.digits ?? 2)} ${signedStr(sp, 2, "%")}`,
        tone: sp > 0 ? "up" : (sp < 0 ? "down" : "flat"),
      };
    });

  // 代表性核心标的速览
  let leaders = [];
  if (snapshot) {
    if (tabId === "a") {
      leaders = (snapshot.aShare?.quotes || []).slice(0, 4).map((q) => ({
        key: q.code,
        market: "a",
        id: q.code.replace(/\.(SH|SZ)$/i, ""),
        name: q.name,
        code: q.code,
        rightMain: `¥${Number(q.currentPrice || 0).toFixed(2)}`,
        rightSub: q.currentDividendYield ? `股息 ${Number(q.currentDividendYield).toFixed(2)}%` : signedStr(q.changePercent, 2, "%"),
        tone: "up",
      }));
    } else if (tabId === "us") {
      leaders = usPoolItems(snapshot).slice(0, 4).map((it) => {
        const ch = Number(it.raw?.changePercent) || 0;
        return {
          key: it.id,
          market: "us",
          id: it.id,
          name: it.name,
          code: `${it.id}.US`,
          rightMain: `$${Number(it.raw?.price || 0).toFixed(2)}`,
          rightSub: signedStr(ch, 2, "%"),
          tone: ch >= 0 ? "up" : "down",
        };
      });
    } else if (tabId === "hk") {
      leaders = allItems(snapshot, "hk").slice(0, 4).map((it) => ({
        key: it.id,
        market: "hk",
        id: it.id,
        name: it.name,
        code: it.code || `${it.id}.HK`,
        rightMain: it.raw?.offerPrice ? String(it.raw.offerPrice).replace(/\s+/g, "") : (it.badge || "招股"),
        rightSub: it.badge || "查看分析",
        tone: "up",
      }));
    }
  }

  return {
    heroName: hero.name || "上证指数",
    heroAsOf: hero.asOf || "",
    heroPrice: fmtNum(hero.price, digits),
    heroDelta: `${arrow} ${signedStr(hero.change, digits)}  ${signedStr(pct, 2, "%")}`,
    heroTone: tone,
    chartSrc: marketAreaSvg(sliced, { width: 640, height: 180, tone }),
    subCards,
    flowTitle: cfg.flowTitle,
    flowLabel: cfg.flowLabel,
    flowValue: cfg.flowValue,
    flowTone: cfg.flowTone,
    flowChartSrc: flowBarsSvg(hero.recentBars || []),
    deepLabel: cfg.deepLabel,
    deepUrl: cfg.deepUrl,
    leaders,
  };
}

Page({
  data: {
    displayMode: "simple",
    tabs: MARKET_TABS,
    activeTab: "a",
    periods: PERIODS,
    activePeriod: "m1",
    view: buildMarketView("a", "m1", null),
    footerDisclaimer: FOOTER_DISCLAIMER,
  },
  onLoad(options = {}) {
    this._snapshot = null;
    const initTab = options.tab && MARKET_TABS.some((t) => t.id === options.tab) ? options.tab : "a";
    this.setData({
      displayMode: getDisplayMode(),
      activeTab: initTab,
      view: buildMarketView(initTab, this.data.activePeriod, null),
    });
    this.refreshData();
  },
  onShow() {
    const mode = getDisplayMode();
    const query = consumeTabQuery("/pages/market/index");
    const nextTab = query && query.tab && MARKET_TABS.some((t) => t.id === query.tab)
      ? query.tab
      : this.data.activeTab;
    this.setData({
      displayMode: mode,
      activeTab: nextTab,
      view: buildMarketView(nextTab, this.data.activePeriod, this._snapshot),
    });
  },
  onPullDownRefresh() {
    this.refreshData(() => wx.stopPullDownRefresh(), true);
  },
  refreshData(done, force = false) {
    loadSnapshot(
      (snap) => {
        this._snapshot = snap;
        this.setData({
          view: buildMarketView(this.data.activeTab, this.data.activePeriod, snap),
        });
      },
      done,
      { force },
    );
  },
  switchTab(event) {
    const id = event.currentTarget.dataset.id;
    if (!id || id === this.data.activeTab) return;
    track("market_tab_open", { tab: String(id) });
    this.setData({
      activeTab: id,
      view: buildMarketView(id, this.data.activePeriod, this._snapshot),
    });
  },
  switchPeriod(event) {
    const id = event.currentTarget.dataset.id;
    if (!id || id === this.data.activePeriod) return;
    this.setData({
      activePeriod: id,
      view: buildMarketView(this.data.activeTab, id, this._snapshot),
    });
  },
  openDeepChannel() {
    const url = this.data.view && this.data.view.deepUrl;
    if (url) openPage(url);
  },
  openLeaderDetail(event) {
    const { market, id } = event.currentTarget.dataset;
    if (!market || !id) return;
    openPage(`/pages/detail/index?market=${encodeURIComponent(market)}&id=${encodeURIComponent(id)}`);
  },
});
