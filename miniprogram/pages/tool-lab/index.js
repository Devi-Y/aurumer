const { loadSnapshot } = require("../../data/store");
const { getDisplayMode } = require("../../utils/display-mode");
const { openPage, goHome } = require("../../utils/nav");
const { usPoolItems } = require("../../utils/answers");
const { groupedBarsSvg, dualLineSvg, donutSvg, gaugeSvg } = require("../../utils/svg-charts");

const TOOL_TABS = [
  { id: "compound", label: "复利计算" },
  { id: "valuation", label: "资产估值" },
  { id: "risk", label: "风险评估" },
  { id: "compare", label: "投资对比" },
];

const COMPARE_PAIRS = [
  { id: "nvda-msft", label: "英伟达 vs 微软", market: "us", leftId: "NVDA", rightId: "MSFT" },
  { id: "aapl-googl", label: "苹果 vs 谷歌", market: "us", leftId: "AAPL", rightId: "GOOGL" },
  { id: "cjdl-zsyh", label: "长江电力 vs 招商银行", market: "a", leftId: "600900", rightId: "600036" },
  { id: "zgsh-zgyd", label: "中国神华 vs 中国移动", market: "a", leftId: "601088", rightId: "600941" },
];

function computeCompound(principalWan, monthlyYuan, years, ratePct) {
  const rMonth = ratePct / 100 / 12;
  let balance = principalWan * 10000;
  let invested = principalWan * 10000;
  const groups = [];
  const step = Math.max(1, Math.floor(years / 6));
  for (let y = 1; y <= years; y += 1) {
    for (let m = 0; m < 12; m += 1) {
      balance = balance * (1 + rMonth) + monthlyYuan;
      invested += monthlyYuan;
    }
    if (y % step === 0 || y === years) {
      groups.push({
        label: `第${y}年`,
        a: Math.round(invested / 10000),
        b: Math.round(balance / 10000),
      });
    }
  }
  const profit = Math.max(0, balance - invested);
  return {
    totalWan: (balance / 10000).toFixed(1),
    investedWan: (invested / 10000).toFixed(1),
    profitWan: (profit / 10000).toFixed(1),
    multiple: (balance / Math.max(1, invested)).toFixed(2),
    chartSrc: groupedBarsSvg(groups, { width: 600, height: 180, colorA: "#93AFCB", colorB: "#133A63" }),
    milestones: groups.slice(-4),
  };
}

function buildValuationScan(snapshot) {
  if (!snapshot) return { gaugeSrc: gaugeSvg(38), cheapRows: [], fairRows: [] };
  const rows = [];
  for (const q of (snapshot.aShare && snapshot.aShare.quotes) || []) {
    const pe = Number(q.pe);
    const yld = Number(q.currentDividendYield);
    if (!(pe > 0) && !(yld > 0)) continue;
    const isCheap = (yld >= 4.2) || (pe > 0 && pe <= 12);
    rows.push({
      key: `a:${q.code}`,
      market: "a",
      id: q.code.replace(/\.(SH|SZ)$/i, ""),
      name: q.name,
      code: q.code,
      priceText: `¥${Number(q.currentPrice || 0).toFixed(2)}`,
      valText: `PE ${pe > 0 ? pe.toFixed(1) : "—"} · 股息 ${yld > 0 ? `${yld.toFixed(2)}%` : "—"}`,
      tag: isCheap ? "偏便宜·高息" : "估值适中",
      tone: isCheap ? "cheap" : "fair",
      score: (yld || 0) * 10 - (pe || 15),
    });
  }
  for (const it of usPoolItems(snapshot).slice(0, 12)) {
    const raw = it.raw || {};
    const f = ((snapshot.us && snapshot.us.fundamentals) || []).find((x) => x.symbol === it.id) || {};
    const pe = Number(f.pe || raw.pe);
    const hist = (Array.isArray(raw.history) ? raw.history : []).map((h) => Number(h?.close ?? h)).filter((v) => v > 0);
    const lo = hist.length ? Math.min(...hist) : 0;
    const hi = hist.length ? Math.max(...hist) : 0;
    const pos = hi > lo ? Math.round(((Number(raw.price) - lo) / (hi - lo)) * 100) : 50;
    const isCheap = pos <= 35 || (pe > 0 && pe <= 24);
    rows.push({
      key: `us:${it.id}`,
      market: "us",
      id: it.id,
      name: it.name,
      code: `${it.id}.US`,
      priceText: `$${Number(raw.price || 0).toFixed(2)}`,
      valText: `${pe > 0 ? `PE ${pe.toFixed(1)} · ` : ""}近60日分位 ${pos}%`,
      tag: isCheap ? "区间低位" : (pos >= 78 ? "偏高位" : "估值适中"),
      tone: isCheap ? "cheap" : (pos >= 78 ? "high" : "fair"),
      score: isCheap ? (80 - pos) : (40 - pos * 0.3),
    });
  }
  rows.sort((a, b) => b.score - a.score);
  return {
    gaugeSrc: gaugeSvg(42, { width: 280, height: 150 }),
    cheapRows: rows.filter((r) => r.tone === "cheap").slice(0, 6),
    fairRows: rows.filter((r) => r.tone !== "cheap").slice(0, 6),
  };
}

function buildRiskResult(q1, q2, q3) {
  const total = q1 + q2 + q3;
  if (total <= 4) {
    return {
      level: "稳健收息型（R2）",
      desc: "优先看重本金安全与每年确定性分红现金流，适合低波红利底仓。",
      alloc: [
        { label: "高股息红利底仓", pct: 45, color: "#133A63" },
        { label: "短债与现金储备", pct: 30, color: "#D9A85B" },
        { label: "黄金抗通胀配置", pct: 15, color: "#7D9AB8" },
        { label: "宽基指数增强", pct: 10, color: "#4D82B8" },
      ],
    };
  }
  if (total <= 7) {
    return {
      level: "均衡配置型（R3）",
      desc: "兼顾现金流防守与核心资产长期增值，攻守平衡。",
      alloc: [
        { label: "宽基与科技龙头", pct: 40, color: "#133A63" },
        { label: "高股息收息资产", pct: 35, color: "#D9A85B" },
        { label: "黄金对冲仓位", pct: 15, color: "#4D82B8" },
        { label: "机动现金储备", pct: 10, color: "#8BA2B8" },
      ],
    };
  }
  return {
    level: "进取成长型（R4）",
    desc: "能承受阶段性 20%+ 净值波动，追求全球优质龙头长期复利。",
    alloc: [
      { label: "港美科技与成长龙头", pct: 55, color: "#133A63" },
      { label: "高股息压舱底仓", pct: 25, color: "#D9A85B" },
      { label: "黄金与另类对冲", pct: 10, color: "#4D82B8" },
      { label: "逢低加仓现金", pct: 10, color: "#8BA2B8" },
    ],
  };
}

function buildCompareView(pairId, snapshot) {
  const pair = COMPARE_PAIRS.find((p) => p.id === pairId) || COMPARE_PAIRS[0];
  if (!snapshot) return { pair, ready: false };
  if (pair.market === "us") {
    const stocks = (snapshot.us && snapshot.us.stocks) || [];
    const funds = (snapshot.us && snapshot.us.fundamentals) || [];
    const sA = stocks.find((s) => s.symbol === pair.leftId) || {};
    const sB = stocks.find((s) => s.symbol === pair.rightId) || {};
    const fA = funds.find((f) => f.symbol === pair.leftId) || {};
    const fB = funds.find((f) => f.symbol === pair.rightId) || {};
    const hA = (sA.history || []).map((x) => Number(x?.close ?? x)).filter((v) => v > 0);
    const hB = (sB.history || []).map((x) => Number(x?.close ?? x)).filter((v) => v > 0);
    const retA = hA.length >= 2 ? (((hA[hA.length - 1] - hA[0]) / hA[0]) * 100).toFixed(1) : "0.0";
    const retB = hB.length >= 2 ? (((hB[hB.length - 1] - hB[0]) / hB[0]) * 100).toFixed(1) : "0.0";
    return {
      pair,
      ready: true,
      leftName: sA.nameZh || pair.leftId,
      rightName: sB.nameZh || pair.rightId,
      chartSrc: dualLineSvg(hA, hB, { width: 600, height: 180, colorA: "#133A63", colorB: "#C89B5E" }),
      rows: [
        { label: "最新价", left: `$${Number(sA.price || 0).toFixed(2)}`, right: `$${Number(sB.price || 0).toFixed(2)}` },
        { label: "近60日涨跌", left: `${Number(retA) >= 0 ? "+" : ""}${retA}%`, right: `${Number(retB) >= 0 ? "+" : ""}${retB}%` },
        { label: "市盈率 PE", left: fA.pe ? `${Number(fA.pe).toFixed(1)}` : "—", right: fB.pe ? `${Number(fB.pe).toFixed(1)}` : "—" },
        { label: "营收增速", left: fA.revenueGrowth != null ? `${Number(fA.revenueGrowth).toFixed(1)}%` : "—", right: fB.revenueGrowth != null ? `${Number(fB.revenueGrowth).toFixed(1)}%` : "—" },
      ],
    };
  }
  const quotes = (snapshot.aShare && snapshot.aShare.quotes) || [];
  const qA = quotes.find((q) => q.code.startsWith(pair.leftId)) || {};
  const qB = quotes.find((q) => q.code.startsWith(pair.rightId)) || {};
  const hA = (qA.history || []).map((x) => Number(x?.close ?? x)).filter((v) => v > 0).slice(-60);
  const hB = (qB.history || []).map((x) => Number(x?.close ?? x)).filter((v) => v > 0).slice(-60);
  const retA = hA.length >= 2 ? (((hA[hA.length - 1] - hA[0]) / hA[0]) * 100).toFixed(1) : "0.0";
  const retB = hB.length >= 2 ? (((hB[hB.length - 1] - hB[0]) / hB[0]) * 100).toFixed(1) : "0.0";
  return {
    pair,
    ready: true,
    leftName: qA.name || pair.leftId,
    rightName: qB.name || pair.rightId,
    chartSrc: dualLineSvg(hA, hB, { width: 600, height: 180, colorA: "#133A63", colorB: "#C89B5E" }),
    rows: [
      { label: "最新价", left: `¥${Number(qA.currentPrice || 0).toFixed(2)}`, right: `¥${Number(qB.currentPrice || 0).toFixed(2)}` },
      { label: "近60日涨跌", left: `${Number(retA) >= 0 ? "+" : ""}${retA}%`, right: `${Number(retB) >= 0 ? "+" : ""}${retB}%` },
      { label: "历史股息率", left: qA.currentDividendYield ? `${Number(qA.currentDividendYield).toFixed(2)}%` : "—", right: qB.currentDividendYield ? `${Number(qB.currentDividendYield).toFixed(2)}%` : "—" },
      { label: "市盈率 PE", left: qA.pe ? `${Number(qA.pe).toFixed(1)}` : "—", right: qB.pe ? `${Number(qB.pe).toFixed(1)}` : "—" },
    ],
  };
}

Page({
  data: {
    displayMode: "simple",
    toolTabs: TOOL_TABS,
    activeTool: "compound",
    // 复利参数
    principalOptions: [10, 30, 50, 100],
    principalWan: 30,
    monthlyOptions: [0, 3000, 5000, 10000],
    monthlyYuan: 5000,
    yearOptions: [5, 10, 15, 20],
    years: 15,
    rateOptions: [4, 6, 8, 10],
    ratePct: 8,
    compound: computeCompound(30, 5000, 15, 8),
    // 估值扫描
    valuation: { gaugeSrc: "", cheapRows: [], fairRows: [] },
    // 风险测评
    q1: 2,
    q2: 2,
    q3: 2,
    riskResult: null,
    riskDonutSrc: "",
    // 投资对比
    comparePairs: COMPARE_PAIRS,
    activePair: "nvda-msft",
    compareView: { ready: false },
  },
  onLoad(options = {}) {
    this._snapshot = null;
    const tool = TOOL_TABS.some((t) => t.id === options.tool) ? options.tool : "compound";
    this.updateRisk(2, 2, 2);
    this.setData({ displayMode: getDisplayMode(), activeTool: tool });
    wx.setNavigationBarTitle({ title: TOOL_TABS.find((t) => t.id === tool)?.label || "投资工具箱" });
    loadSnapshot((snap) => {
      this._snapshot = snap;
      this.setData({
        valuation: buildValuationScan(snap),
        compareView: buildCompareView(this.data.activePair, snap),
      });
    });
  },
  switchTool(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    wx.setNavigationBarTitle({ title: TOOL_TABS.find((t) => t.id === id)?.label || "投资工具箱" });
    this.setData({ activeTool: id });
  },
  pickPrincipal(e) {
    const v = Number(e.currentTarget.dataset.val);
    this.setData({ principalWan: v, compound: computeCompound(v, this.data.monthlyYuan, this.data.years, this.data.ratePct) });
  },
  pickMonthly(e) {
    const v = Number(e.currentTarget.dataset.val);
    this.setData({ monthlyYuan: v, compound: computeCompound(this.data.principalWan, v, this.data.years, this.data.ratePct) });
  },
  pickYears(e) {
    const v = Number(e.currentTarget.dataset.val);
    this.setData({ years: v, compound: computeCompound(this.data.principalWan, this.data.monthlyYuan, v, this.data.ratePct) });
  },
  pickRate(e) {
    const v = Number(e.currentTarget.dataset.val);
    this.setData({ ratePct: v, compound: computeCompound(this.data.principalWan, this.data.monthlyYuan, this.data.years, v) });
  },
  answerRisk(e) {
    const { q, val } = e.currentTarget.dataset;
    const next = { q1: this.data.q1, q2: this.data.q2, q3: this.data.q3, [q]: Number(val) };
    this.updateRisk(next.q1, next.q2, next.q3);
  },
  updateRisk(q1, q2, q3) {
    const res = buildRiskResult(q1, q2, q3);
    const donut = donutSvg(res.alloc.map((a) => ({ value: a.pct, color: a.color })), { size: 180, strokeWidth: 28 });
    this.setData({ q1, q2, q3, riskResult: res, riskDonutSrc: donut });
  },
  switchPair(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    this.setData({
      activePair: id,
      compareView: buildCompareView(id, this._snapshot),
    });
  },
  openStock(e) {
    const { market, id } = e.currentTarget.dataset;
    if (market && id) openPage(`/pages/detail/index?market=${encodeURIComponent(market)}&id=${encodeURIComponent(id)}`);
  },
  goBack() {
    wx.navigateBack({ fail: () => goHome() });
  },
  goHome() {
    goHome();
  },
});
