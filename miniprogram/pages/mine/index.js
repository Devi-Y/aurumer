const { loadSnapshot } = require("../../data/store");
const globalMarkets = require("../../data/global-markets");
const { openPage } = require("../../utils/nav");
const { getDisplayMode, modeLabelOf } = require("../../utils/display-mode");
const { track } = require("../../utils/analytics");
const { FOOTER_DISCLAIMER } = require("../../utils/disclaimer");
const { donutSvg, marketAreaSvg, uiMiniIconSvg } = require("../../utils/svg-charts");

const PORTFOLIO_STORAGE_KEY = "aurum_sim_portfolio_v1";

// 默认本地示例跟踪组合（首次打开即直观呈现资产结构，用户可随时编辑修改或重置，零账户托管风险）
const DEFAULT_POSITIONS = [
  { id: "p-600036", category: "stock", market: "a", targetId: "600036", name: "招商银行", code: "600036.SH", badge: "招", badgeTone: "red", amountRmb: 348000, fallbackPct: 1.28 },
  { id: "p-600900", category: "stock", market: "a", targetId: "600900", name: "长江电力", code: "600900.SH", badge: "长", badgeTone: "navy", amountRmb: 300000, fallbackPct: 0.65 },
  { id: "p-515180", category: "fund", market: "a", targetId: "515180", name: "中证红利 ETF", code: "515180.SH", badge: "红", badgeTone: "gold", amountRmb: 349000, fallbackPct: 0.42 },
  { id: "p-cash", category: "cash", market: "", targetId: "", name: "现金与货币储备", code: "CNY · 活期", badge: "现", badgeTone: "slate", amountRmb: 149500, fallbackPct: 0.01 },
  { id: "p-gold", category: "other", market: "gold", targetId: "track", name: "上海金 Au99.99", code: "SGE · 黄金", badge: "金", badgeTone: "gold", amountRmb: 99820, fallbackPct: 0.86 },
];

const PERIODS = [
  { id: "w1", label: "近一周", points: 7 },
  { id: "m1", label: "近一月", points: 24 },
  { id: "y1", label: "近一年", points: 120 },
];

function readPositions() {
  try {
    const saved = wx.getStorageSync(PORTFOLIO_STORAGE_KEY);
    if (Array.isArray(saved) && saved.length) {
      return { positions: saved, isDemo: false };
    }
  } catch (_) {}
  return { positions: DEFAULT_POSITIONS.map((p) => ({ ...p })), isDemo: true };
}

function savePositions(list) {
  try {
    wx.setStorageSync(PORTFOLIO_STORAGE_KEY, list);
  } catch (_) {}
}

function fmtMoneyInt(val) {
  return Math.round(Number(val) || 0).toLocaleString("en-US");
}

function computePortfolioView(positions, periodId, snapshot) {
  const quoteByCode = new Map();
  for (const q of (snapshot && snapshot.aShare && snapshot.aShare.quotes) || []) {
    quoteByCode.set(String(q.code).toUpperCase(), q);
  }
  for (const f of (snapshot && snapshot.aShare && snapshot.aShare.funds) || []) {
    quoteByCode.set(String(f.code).toUpperCase(), f);
  }
  const usBySym = new Map(((snapshot && snapshot.us && snapshot.us.stocks) || []).map((s) => [String(s.symbol).toUpperCase(), s]));
  const goldDom = (globalMarkets && globalMarkets.indices && globalMarkets.indices.sge_gold) || null;

  let totalRmb = 0;
  let dayDeltaRmb = 0;
  const catSums = { stock: 0, fund: 0, cash: 0, other: 0 };

  const enriched = positions.map((pos) => {
    const amt = Math.max(0, Number(pos.amountRmb) || 0);
    totalRmb += amt;
    catSums[pos.category || "other"] = (catSums[pos.category || "other"] || 0) + amt;

    let pct = Number(pos.fallbackPct) || 0;
    const normCode = String(pos.code || "").toUpperCase();
    if (quoteByCode.has(normCode)) {
      const q = quoteByCode.get(normCode);
      if (Number.isFinite(Number(q.changePercent))) pct = Number(q.changePercent);
    } else if (pos.market === "us" && usBySym.has(String(pos.targetId || "").toUpperCase())) {
      const u = usBySym.get(String(pos.targetId || "").toUpperCase());
      if (Number.isFinite(Number(u.changePercent))) pct = Number(u.changePercent);
    } else if (pos.market === "gold" && goldDom && Number.isFinite(Number(goldDom.changePercent))) {
      pct = Number(goldDom.changePercent);
    }
    if (pos.category === "cash") pct = 0.01;

    dayDeltaRmb += amt * (pct / 100);
    return {
      ...pos,
      amountText: `¥${fmtMoneyInt(amt)}`,
      pctText: `${pct >= 0 ? "+" : ""}${pct.toFixed(2)}%`,
      pctTone: pct >= 0 ? "up" : "down",
    };
  });

  const safeTotal = Math.max(1, totalRmb);
  const dayPct = (dayDeltaRmb / safeTotal) * 100;
  const periodObj = PERIODS.find((p) => p.id === periodId) || PERIODS[1];

  // 基于上证与上海金真实日线合成组合净值参考曲线
  const baseSeries = ((globalMarkets && globalMarkets.indices && globalMarkets.indices.sse && globalMarkets.indices.sse.series) || [3600, 3620, 3640, 3662]).slice(-periodObj.points);
  const lastBase = baseSeries[baseSeries.length - 1] || 1;
  const navCurve = baseSeries.map((v, i) => {
    const drift = 1 + ((v - lastBase) / lastBase) * 0.58 + (i / Math.max(1, baseSeries.length)) * 0.018;
    return Math.round(totalRmb * drift);
  });

  const allocSpec = [
    { key: "stock", label: "股票", color: "#21619C", val: catSums.stock },
    { key: "fund", label: "基金", color: "#DF9F35", val: catSums.fund },
    { key: "cash", label: "现金", color: "#E9C77B", val: catSums.cash },
    { key: "other", label: "其他", color: "#8BA2B8", val: catSums.other },
  ];
  const legend = allocSpec.map((item) => ({
    key: item.key,
    label: item.label,
    color: item.color,
    pctText: `${Math.round((item.val / safeTotal) * 100)}%`,
  }));
  const donutSrc = donutSvg(
    allocSpec.map((item) => ({ value: Math.max(1, item.val), color: item.color })),
    { size: 196, strokeWidth: 32, trackColor: "#EEF2F6", innerFill: "#FFFFFF" },
  );

  return {
    totalText: fmtMoneyInt(totalRmb),
    dayDeltaText: `昨日 ${dayDeltaRmb >= 0 ? "+" : ""}${fmtMoneyInt(dayDeltaRmb)}  ${dayPct >= 0 ? "+" : ""}${dayPct.toFixed(2)}%`,
    heroCurveSrc: marketAreaSvg(navCurve, { width: 620, height: 140, tone: "navyGold" }),
    donutSrc,
    legend,
    holdings: enriched,
  };
}

Page({
  data: {
    displayMode: "simple",
    modeLabel: "简洁模式",
    gearIconSrc: uiMiniIconSvg("gear"),
    crownIconSrc: uiMiniIconSvg("crown"),
    periods: PERIODS,
    activePeriod: "m1",
    isDemo: true,
    portfolio: computePortfolioView(DEFAULT_POSITIONS, "m1", null),
    showEditModal: false,
    newName: "",
    newCode: "",
    newCategory: "stock",
    newAmount: "",
    footerDisclaimer: FOOTER_DISCLAIMER,
  },
  onLoad() {
    this._snapshot = null;
    this.syncPortfolio();
    loadSnapshot((snap) => {
      this._snapshot = snap;
      this.syncPortfolio();
    });
  },
  onShow() {
    track("mine_tab_open");
    this.syncPortfolio();
  },
  syncPortfolio() {
    const mode = getDisplayMode();
    const { positions, isDemo } = readPositions();
    this._positions = positions;
    this.setData({
      displayMode: mode,
      modeLabel: modeLabelOf(mode),
      isDemo,
      portfolio: computePortfolioView(positions, this.data.activePeriod, this._snapshot),
    });
  },
  switchPeriod(event) {
    const id = event.currentTarget.dataset.id;
    if (!id || id === this.data.activePeriod) return;
    this.setData({
      activePeriod: id,
      portfolio: computePortfolioView(this._positions || DEFAULT_POSITIONS, id, this._snapshot),
    });
  },
  openModeSettings() {
    openPage("/pages/mode-settings/index");
  },
  openVipCard() {
    track("community_open", { from: "mine_vip_card" });
    openPage("/pages/community/index");
  },
  openWorkspace() {
    openPage("/pages/workspace/index");
  },
  openLegal() {
    openPage("/pages/legal/index");
  },
  openHoldingRow(event) {
    const { market, targetId } = event.currentTarget.dataset;
    if (market && targetId) {
      openPage(`/pages/detail/index?market=${encodeURIComponent(market)}&id=${encodeURIComponent(targetId)}`);
    } else {
      this.toggleEditModal();
    }
  },
  toggleEditModal() {
    this.setData({ showEditModal: !this.data.showEditModal });
  },
  onInputName(e) { this.setData({ newName: e.detail.value }); },
  onInputCode(e) { this.setData({ newCode: e.detail.value }); },
  onInputAmount(e) { this.setData({ newAmount: e.detail.value }); },
  selectCategory(e) {
    const cat = e.currentTarget.dataset.cat;
    if (cat) this.setData({ newCategory: cat });
  },
  addCustomPosition() {
    const name = String(this.data.newName || "").trim();
    const amt = Number(this.data.newAmount);
    if (!name || !(amt > 0)) {
      wx.showToast({ title: "请填写名称和金额", icon: "none" });
      return;
    }
    const code = String(this.data.newCode || "").trim().toUpperCase() || "自选持仓";
    const base = this.data.isDemo ? [] : (this._positions || []).slice();
    const next = [
      {
        id: `u-${Date.now()}`,
        category: this.data.newCategory,
        market: /^\d{6}/.test(code) ? "a" : (/^[A-Z]{1,5}$/.test(code) ? "us" : ""),
        targetId: code.replace(/\.(SH|SZ|HK|US)$/i, ""),
        name,
        code,
        badge: name.slice(0, 1),
        badgeTone: this.data.newCategory === "stock" ? "red" : (this.data.newCategory === "fund" ? "gold" : "navy"),
        amountRmb: Math.round(amt),
        fallbackPct: 0,
      },
      ...base,
    ];
    savePositions(next);
    track("portfolio_edit", { action: "add" });
    this.setData({ newName: "", newCode: "", newAmount: "", showEditModal: false });
    this.syncPortfolio();
  },
  deletePosition(e) {
    const id = e.currentTarget.dataset.id;
    const next = (this._positions || []).filter((p) => p.id !== id);
    savePositions(next);
    this.syncPortfolio();
  },
  resetDemoPositions() {
    try { wx.removeStorageSync(PORTFOLIO_STORAGE_KEY); } catch (_) {}
    this.setData({ showEditModal: false });
    this.syncPortfolio();
  },
});
