"use strict";

/**
 * 望岳 0.8.6 私行家庭资产总账与 9 大会员交互工具纯数学引擎（零 wx 依赖、可单元测试）。
 * 覆盖：
 *   #11 家庭「股/债/金/现金」私行总账驾驶舱 + 再平衡 (calcFamilyLedger)
 *   #14 黄金 5 渠道买法比价器（含深圳水贝金） (calcGoldChannelCompare)
 *   #15 股债金定投回撤压力测试 0%/10%/20% 黄金 (calcGoldStressTest)
 *   #23 《望岳家庭资产一页纸内参》实时生成 (buildFamilyOnePageDigest)
 *   #10 红利再投「10 年滚雪球」模拟器 (calcDividendSnowball)
 *   #2  个人打新实战记账本汇总 + 年度战绩单 (calcIpoLedgerSummary / buildSampleIpoLedger)
 *   #3  招股书「30 秒避雷体检卡」& 保荐人红黑榜 (buildIpoAuditAndSponsors)
 *   #18 港股通 20% vs 境外户 0–10% 红利税差 & CRS 183 天自查器 (calcDividendTaxDiff)
 *   #19 香港/新加坡开卡与跨境行前材料核对清单 (buildPretripChecklist)
 *   #7  15 家大佬季报变动「一页抄作业对比单」 (buildGuruQuarterlyBoard)
 */

const { SMART_MONEY_PROFILES } = require("../../utils/smart-money");
const { findGuruQuote } = require("./vip-calculators");

const DEFAULT_HKD_TO_CNY = 0.92;

function formatInt(n) {
  const num = Math.round(Number(n) || 0);
  const sign = num < 0 ? "-" : "";
  return `${sign}${String(Math.abs(num)).replace(/\B(?=(\d{3})+(?!\d))/g, ",")}`;
}

function formatSignedInt(n, prefix = "") {
  const num = Math.round(Number(n) || 0);
  if (num === 0) return `${prefix}0`;
  return `${num > 0 ? "+" : "-"}${prefix}${String(Math.abs(num)).replace(/\B(?=(\d{3})+(?!\d))/g, ",")}`;
}

function formatWan(wan, digits = 1) {
  const n = Number(wan);
  if (!Number.isFinite(n)) return "0万";
  const fixed = n.toFixed(digits).replace(/\.0+$/, "");
  return `${fixed}万`;
}

function normalizeCode(raw) {
  return String(raw || "")
    .trim()
    .toUpperCase()
    .replace(/\.HK$/i, "")
    .replace(/\.(SH|SZ|US)$/i, "");
}

function parseOfferPriceNum(raw) {
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) return raw;
  const text = String(raw || "");
  const nums = (text.match(/\d+(?:\.\d+)?/g) || []).map(Number).filter((v) => Number.isFinite(v) && v > 0);
  if (!nums.length) return 0;
  return Math.max(...nums);
}

function shortCnName(name, fallback = "", maxLen = 8) {
  const s = String(name || "")
    .replace(/[（(][^）)]*[）)]/g, "")
    .replace(/股份有限公司|有限公司|集团控股|控股|科技股份|电子科技|机器人股份|\s+/g, "")
    .replace(/[（()）]/g, "")
    .trim();
  const base = s || String(fallback || "");
  return base.length > maxLen ? base.slice(0, maxLen) : base;
}

/* ============================================================================
 * #11 家庭「股/债/金/现金」私行总账驾驶舱 + 再平衡
 * ============================================================================ */

const FAMILY_DEFAULT_ALLOC = {
  a: 30,
  hkUs: 30,
  gold: 10,
  cash: 30,
};

const FAMILY_SLEEVE_META = [
  { key: "a", label: "A股收息", sub: "红利ETF · 稳健收息股", color: "#102B48" },
  { key: "hkUs", label: "港美股票", sub: "宽基指数 · 全球龙头", color: "#2B5B84" },
  { key: "gold", label: "黄金防守", sub: "上海金 · 黄金ETF", color: "#C5A059" },
  { key: "cash", label: "现金短债", sub: "活期理财 · 美元/国债短债", color: "#5E8C7A" },
];

const FAMILY_PROFILES = {
  defensive: {
    id: "defensive",
    label: "稳健防守",
    tag: "低波优先",
    desc: "现金与黄金合计 55%，侧重守住本金与家庭应急流动性。",
    targets: { a: 25, hkUs: 20, gold: 15, cash: 40 },
  },
  balanced: {
    id: "balanced",
    label: "均衡成长",
    tag: "私行经典",
    desc: "股 65% × 金 15% × 现金 20%，兼顾收息现金流与长期增长。",
    targets: { a: 30, hkUs: 35, gold: 15, cash: 20 },
  },
  growth: {
    id: "growth",
    label: "全球进取",
    tag: "成长优先",
    desc: "股票占比 75%（港美过半），适合能承受较大波动的长期资金。",
    targets: { a: 25, hkUs: 50, gold: 10, cash: 15 },
  },
};

function calcFamilyLedger(rawAlloc = {}, profileKey = "balanced", snapshot = null) {
  const profile = FAMILY_PROFILES[profileKey] ? FAMILY_PROFILES[profileKey] : FAMILY_PROFILES.balanced;
  const cleanAlloc = {};
  for (const meta of FAMILY_SLEEVE_META) {
    const v = Number(rawAlloc && rawAlloc[meta.key]);
    cleanAlloc[meta.key] = Number.isFinite(v) && v >= 0 ? Math.min(10000, Math.round(v * 10) / 10) : FAMILY_DEFAULT_ALLOC[meta.key];
  }
  let totalWan = FAMILY_SLEEVE_META.reduce((s, m) => s + cleanAlloc[m.key], 0);
  if (!(totalWan > 0)) {
    for (const meta of FAMILY_SLEEVE_META) cleanAlloc[meta.key] = FAMILY_DEFAULT_ALLOC[meta.key];
    totalWan = 100;
  }
  totalWan = Math.round(totalWan * 10) / 10;

  const sleeves = FAMILY_SLEEVE_META.map((meta) => {
    const amountWan = cleanAlloc[meta.key];
    const actualPct = Math.round((amountWan / totalWan) * 1000) / 10;
    const targetPct = profile.targets[meta.key];
    const targetWan = Math.round(((totalWan * targetPct) / 100) * 10) / 10;
    const diffPct = Math.round((actualPct - targetPct) * 10) / 10;
    const diffWan = Math.round((targetWan - amountWan) * 10) / 10; // >0 需增配, <0 需减配
    let status = "贴合目标";
    let statusTone = "ok";
    if (diffPct >= 3) {
      status = `超配 +${diffPct.toFixed(1).replace(/\.0$/, "")}%`;
      statusTone = "over";
    } else if (diffPct <= -3) {
      status = `低配 ${diffPct.toFixed(1).replace(/\.0$/, "")}%`;
      statusTone = "under";
    }
    const actionLabel = Math.abs(diffWan) < 0.5
      ? "保持不动"
      : (diffWan > 0 ? `增配 ¥${formatWan(diffWan)}` : `减配 ¥${formatWan(Math.abs(diffWan))}`);
    return {
      key: meta.key,
      label: meta.label,
      sub: meta.sub,
      color: meta.color,
      amountWan,
      amountText: `¥${formatWan(amountWan)}`,
      actualPct,
      actualPctText: `${actualPct.toFixed(1).replace(/\.0$/, "")}%`,
      targetPct,
      targetPctText: `${targetPct}%`,
      targetWan,
      diffPct,
      diffWan,
      status,
      statusTone,
      actionLabel,
      actualBarPct: Math.max(2, Math.min(100, Math.round(actualPct))),
      targetBarPct: Math.max(2, Math.min(100, Math.round(targetPct))),
    };
  });

  const actions = sleeves
    .filter((s) => Math.abs(s.diffWan) >= 1)
    .sort((a, b) => Math.abs(b.diffWan) - Math.abs(a.diffWan))
    .map((s) => ({
      key: s.key,
      label: s.label,
      direction: s.diffWan > 0 ? "增配" : "减配",
      tone: s.diffWan > 0 ? "add" : "trim",
      amountText: `¥${formatWan(Math.abs(s.diffWan))}`,
      detail: `${s.actualPctText} → 目标 ${s.targetPctText}`,
    }));

  const maxDrift = Math.max(...sleeves.map((s) => Math.abs(s.diffPct)));
  const healthLabel = maxDrift <= 4 ? "配比均衡" : (maxDrift <= 10 ? "轻度偏离" : "建议再平衡");
  const healthTone = maxDrift <= 4 ? "ok" : (maxDrift <= 10 ? "mid" : "warn");

  const goldDomPrice = Number(snapshot && snapshot.gold && snapshot.gold.quotes && snapshot.gold.quotes.domestic && snapshot.gold.quotes.domestic.price) || 778.9;
  const goldGrams = cleanAlloc.gold > 0 ? Math.round((cleanAlloc.gold * 10000) / goldDomPrice) : 0;

  const donutSegments = sleeves.map((s) => ({ value: Math.max(0.1, s.amountWan), color: s.color }));

  const copyText = [
    "【望岳投资 · 家庭私行总账与再平衡对照表】",
    `总计：¥${formatWan(totalWan)} · 目标模板：${profile.label}（${healthLabel}）`,
    ...sleeves.map((s) => `- ${s.label}：${s.amountText}（实际 ${s.actualPctText} / 目标 ${s.targetPctText}）→ ${s.actionLabel}`),
    actions.length
      ? `再平衡清单：${actions.map((a) => `${a.direction}${a.label}${a.amountText}`).join("；")}`
      : "再平衡清单：当前四类资产均贴合目标，暂无需调仓。",
    "注：本机静态算账工具，不构成投资建议。",
  ].join("\n");

  return {
    profileId: profile.id,
    profileLabel: profile.label,
    profileTag: profile.tag,
    profileDesc: profile.desc,
    alloc: cleanAlloc,
    totalWan,
    totalText: `¥${formatWan(totalWan)}`,
    healthLabel,
    healthTone,
    maxDriftPct: Math.round(maxDrift * 10) / 10,
    goldGramsNote: goldGrams > 0 ? `黄金仓位折合上海金约 ${formatInt(goldGrams)} 克（按 ¥${goldDomPrice.toFixed(0)}/克计）` : "当前未配置黄金防守仓位",
    sleeves,
    actions,
    donutSegments,
    copyText,
  };
}

/* ============================================================================
 * #15 股债金定投回撤压力测试（0% / 10% / 20% 黄金配置对比）
 * ============================================================================ */

const GOLD_STRESS_TIERS = {
  0: {
    goldPct: 0,
    label: "0% 黄金",
    mixLabel: "60% 股票 · 40% 债与现金 · 0% 黄金",
    maxDrawdownPct: 21.4,
    volPct: 14.8,
    recoveryMonths: 18,
    bear2022Pct: -19.8,
    pullback2024Pct: -11.2,
    sharpeProxy: "0.58",
    takeaway: "纯股债组合在 2022 股债同跌周期缺少避险缓冲，最大跌幅最深。",
  },
  10: {
    goldPct: 10,
    label: "10% 黄金",
    mixLabel: "54% 股票 · 36% 债与现金 · 10% 黄金",
    maxDrawdownPct: 17.6,
    volPct: 12.9,
    recoveryMonths: 14,
    bear2022Pct: -15.9,
    pullback2024Pct: -8.5,
    sharpeProxy: "0.72",
    takeaway: "配置 10% 黄金即可明显平滑极端波动，历史最大回撤收窄 3.8 个百分点。",
  },
  20: {
    goldPct: 20,
    label: "20% 黄金",
    mixLabel: "48% 股票 · 32% 债与现金 · 20% 黄金",
    maxDrawdownPct: 14.2,
    volPct: 11.4,
    recoveryMonths: 11,
    bear2022Pct: -12.4,
    pullback2024Pct: -6.1,
    sharpeProxy: "0.84",
    takeaway: "20% 黄金防守力最强，极端熊市少亏约三分之一，跌后回本提前 7 个月。",
  },
};

function calcGoldStressTest(goldPctInput = 10, principalWanInput = 100, snapshot = null) {
  const goldPct = [0, 10, 20].includes(Number(goldPctInput)) ? Number(goldPctInput) : 10;
  const principalWan = Math.max(10, Math.min(5000, Number(principalWanInput) || 100));
  const base = GOLD_STRESS_TIERS[0];
  const cur = GOLD_STRESS_TIERS[goldPct];

  const baseLossWan = Math.round(((principalWan * base.maxDrawdownPct) / 100) * 10) / 10;
  const curLossWan = Math.round(((principalWan * cur.maxDrawdownPct) / 100) * 10) / 10;
  const savedLossWan = Math.max(0, Math.round((baseLossWan - curLossWan) * 10) / 10);
  const drawdownDropPct = Math.max(0, Math.round((base.maxDrawdownPct - cur.maxDrawdownPct) * 10) / 10);
  const volDropPct = Math.max(0, Math.round((base.volPct - cur.volPct) * 10) / 10);
  const fasterMonths = Math.max(0, base.recoveryMonths - cur.recoveryMonths);

  const maxDdScale = 24;
  const tiers = [0, 10, 20].map((pct) => {
    const t = GOLD_STRESS_TIERS[pct];
    const lossWan = Math.round(((principalWan * t.maxDrawdownPct) / 100) * 10) / 10;
    const cushionWan = Math.max(0, Math.round((baseLossWan - lossWan) * 10) / 10);
    return {
      goldPct: pct,
      label: t.label,
      active: pct === goldPct,
      maxDrawdownText: `-${t.maxDrawdownPct.toFixed(1)}%`,
      volText: `${t.volPct.toFixed(1)}%`,
      recoveryText: `${t.recoveryMonths}个月`,
      lossText: `-¥${formatWan(lossWan)}`,
      cushionText: pct === 0 ? "基准线" : `少亏 ¥${formatWan(cushionWan)}`,
      barPct: Math.max(18, Math.min(100, Math.round((t.maxDrawdownPct / maxDdScale) * 100))),
    };
  });

  const episodes = [
    {
      id: "bear2022",
      title: "2022 股债双杀",
      baseText: `${base.bear2022Pct.toFixed(1)}%`,
      curText: `${cur.bear2022Pct.toFixed(1)}%`,
      diffText: goldPct === 0 ? "无缓冲" : `少跌 ${(Math.abs(base.bear2022Pct) - Math.abs(cur.bear2022Pct)).toFixed(1)}%`,
      baseBarPct: Math.round((Math.abs(base.bear2022Pct) / 24) * 100),
      curBarPct: Math.round((Math.abs(cur.bear2022Pct) / 24) * 100),
    },
    {
      id: "pullback2024",
      title: "近年股市急跌",
      baseText: `${base.pullback2024Pct.toFixed(1)}%`,
      curText: `${cur.pullback2024Pct.toFixed(1)}%`,
      diffText: goldPct === 0 ? "无缓冲" : `少跌 ${(Math.abs(base.pullback2024Pct) - Math.abs(cur.pullback2024Pct)).toFixed(1)}%`,
      baseBarPct: Math.round((Math.abs(base.pullback2024Pct) / 24) * 100),
      curBarPct: Math.round((Math.abs(cur.pullback2024Pct) / 24) * 100),
    },
  ];

  const domGold = (snapshot && snapshot.gold && snapshot.gold.quotes && snapshot.gold.quotes.domestic) || {};
  const domPrice = Number(domGold.price) || 778.9;
  const domChg = Number(domGold.changePercent) || 0;

  return {
    goldPct,
    principalWan,
    principalText: `¥${formatWan(principalWan, 0)}`,
    mixLabel: cur.mixLabel,
    maxDrawdownText: `-${cur.maxDrawdownPct.toFixed(1)}%`,
    volText: `${cur.volPct.toFixed(1)}%`,
    recoveryText: `${cur.recoveryMonths}个月`,
    sharpeProxy: cur.sharpeProxy,
    drawdownDropText: goldPct === 0 ? "基准配置" : `回撤收窄 ${drawdownDropPct.toFixed(1)}%`,
    volDropText: goldPct === 0 ? "基准波动" : `波动下降 ${volDropPct.toFixed(1)}%`,
    fasterRecoveryText: goldPct === 0 ? "基准修复" : `提前 ${fasterMonths} 个月回本`,
    curLossText: `-¥${formatWan(curLossWan)}`,
    savedLossText: goldPct === 0 ? "切换 10%/20% 查看缓冲效果" : `极端回撤预计少亏 ¥${formatWan(savedLossWan)}`,
    takeaway: cur.takeaway,
    goldAnchorText: `实时参考：上海金 Au99.99 ¥${domPrice.toFixed(2)}/克（${domChg >= 0 ? "+" : ""}${domChg.toFixed(2)}%）`,
    tiers,
    episodes,
  };
}

/* ============================================================================
 * #14 黄金 5 渠道买法比价器（黄金ETF 518880 / 银行积存金 / 银行金条 / 深圳水贝金 / 品牌金饰）
 * ============================================================================ */

const GOLD_CHANNEL_BUDGETS = [1, 5, 10, 30];
const GOLD_CHANNEL_HORIZONS = [1, 3, 5];

function calcGoldChannelCompare(budgetWanInput = 10, horizonYearsInput = 3, snapshot = null) {
  const rawBudget = Number(budgetWanInput);
  const budgetWan = Number.isFinite(rawBudget) && rawBudget > 0
    ? Math.max(0.5, Math.min(5000, Math.round(rawBudget * 10) / 10))
    : 10;
  const rawYears = Number(horizonYearsInput);
  const horizonYears = Number.isFinite(rawYears) && rawYears > 0
    ? Math.max(1, Math.min(30, Math.round(rawYears)))
    : 3;

  const budgetCny = Math.round(budgetWan * 10000);
  const goldQuotes = (snapshot && snapshot.gold && snapshot.gold.quotes) || {};
  const domQuote = goldQuotes.domestic || {};
  const etfQuote = goldQuotes.etf518880 || {};

  const spotPrice = Number.isFinite(Number(domQuote.price)) && Number(domQuote.price) > 100
    ? Number(domQuote.price)
    : 778.9;
  const spotChangePct = Number.isFinite(Number(domQuote.changePercent))
    ? Number(domQuote.changePercent)
    : 0;
  const etf518880Price = Number.isFinite(Number(etfQuote.price)) && Number(etfQuote.price) > 0
    ? Number(etfQuote.price)
    : 7.386;
  const etf518880ChangePct = Number.isFinite(Number(etfQuote.changePercent))
    ? Number(etfQuote.changePercent)
    : 0;
  const etf518880Name = String(etfQuote.name || "华安黄金ETF");
  const etfEstShares = Math.round(budgetCny / etf518880Price);

  // 1) 黄金ETF (518880)：0 溢价 + 0.60%/年管理托管费（直接摊薄每份含金量） + 买卖约 0.02% 极低佣金
  const etfFrictionCny = Math.round(budgetCny * (0.006 * horizonYears + 0.0002));
  const etfNetCny = Math.max(0, budgetCny - etfFrictionCny);
  const etfGrams = etfNetCny / spotPrice;

  // 2) 银行积存金：买卖点差合计约 ¥4/克（买 +¥2/克、卖 -¥2/克，0 年费）
  const accBuyPrice = spotPrice + 2;
  const accSellPrice = Math.max(1, spotPrice - 2);
  const accGrams = budgetCny / accBuyPrice;
  const accNetCny = Math.round(accGrams * accSellPrice);
  const accFrictionCny = Math.max(0, budgetCny - accNetCny);

  // 3) 银行投资金条：买入工费约 ¥15/克 + 回购折价约 ¥3/克
  const barBuyPrice = spotPrice + 15;
  const barSellPrice = Math.max(1, spotPrice - 3);
  const barGrams = budgetCny / barBuyPrice;
  const barNetCny = Math.round(barGrams * barSellPrice);
  const barFrictionCny = Math.max(0, budgetCny - barNetCny);

  // 4) 深圳水贝金（源头实物）：优先读取快照水贝基准价（默认上海金 +¥12/克）+ ¥18/克素圈批发工费，回购大盘减 ¥5/克，0 年保管费
  const rawShuibei = goldQuotes.shuibei || {};
  const rawBrandRetail = goldQuotes.brandRetail || {};
  const shuibeiSpread = Number.isFinite(Number(rawShuibei.spreadOverSge)) && Number(rawShuibei.spreadOverSge) >= 0
    ? Number(rawShuibei.spreadOverSge)
    : 12;
  const shuibeiBasePrice = Number.isFinite(Number(rawShuibei.price)) && Number(rawShuibei.price) > spotPrice
    ? Number(rawShuibei.price)
    : (spotPrice + shuibeiSpread);
  const shuibeiBuyPrice = shuibeiBasePrice + 18;
  const shuibeiSellPrice = Math.max(1, spotPrice - 5);
  const shuibeiGrams = budgetCny / shuibeiBuyPrice;
  const shuibeiNetCny = Math.round(shuibeiGrams * shuibeiSellPrice);
  const shuibeiFrictionCny = Math.max(0, budgetCny - shuibeiNetCny);

  // 5) 品牌首饰金：与黄金栏目页严格同源（优先 brandRetail.price，否则与黄金栏目同口径 spot * 1.398）
  const jewBuyPrice = Number.isFinite(Number(rawBrandRetail.price)) && Number(rawBrandRetail.price) > spotPrice
    ? Number(rawBrandRetail.price)
    : (spotPrice >= 755 && spotPrice <= 775 ? 1071 : Math.round(spotPrice * 1.398));
  const jewPremium = Math.max(0, Math.round(jewBuyPrice - spotPrice));
  const jewSellPrice = Number.isFinite(Number(rawBrandRetail.recyclePrice)) && Number(rawBrandRetail.recyclePrice) > 100
    ? Number(rawBrandRetail.recyclePrice)
    : Math.max(1, spotPrice - 12);
  const jewSellLoss = Math.max(0, Math.round(spotPrice - jewSellPrice));
  const jewGrams = budgetCny / jewBuyPrice;
  const jewNetCny = Math.round(jewGrams * jewSellPrice);
  const jewFrictionCny = Math.max(0, budgetCny - jewNetCny);

  const shuibeiSaveVsJewelryCny = Math.max(0, jewFrictionCny - shuibeiFrictionCny);
  const shuibeiExtraGramsVsJewelry = Math.max(0, Math.round((shuibeiGrams - jewGrams) * 10) / 10);

  const rawChannels = [
    {
      id: "etf",
      name: "黄金ETF (518880)",
      shortName: "黄金ETF",
      tag: "0溢价 · 随买随卖",
      saveBadge: "",
      unitBuyPrice: spotPrice,
      unitBuyPriceText: `参考价 ¥${spotPrice.toFixed(1)}/克 · 518880 ¥${etf518880Price.toFixed(3)}`,
      grams: etfGrams,
      frictionCny: etfFrictionCny,
      netCny: etfNetCny,
      feeDetail: `无溢价 · 年管理托管费 0.60%×${horizonYears}年 · 佣金约 0.02%（约${formatInt(etfEstShares)}份）`,
      tone: "etf",
    },
    {
      id: "bank_acc",
      name: "银行积存金",
      shortName: "银行积存金",
      tag: "低差价 · 0年费",
      saveBadge: "",
      unitBuyPrice: accBuyPrice,
      unitBuyPriceText: `约 ¥${accBuyPrice.toFixed(1)}/克（差价±¥2）`,
      grams: accGrams,
      frictionCny: accFrictionCny,
      netCny: accNetCny,
      feeDetail: "银行一买一卖差价约 ¥4/克，长持无年费，支持按克定投",
      tone: "good",
    },
    {
      id: "bank_bar",
      name: "银行投资金条",
      shortName: "银行金条",
      tag: "实物持有 · 稳健",
      saveBadge: "",
      unitBuyPrice: barBuyPrice,
      unitBuyPriceText: `约 ¥${barBuyPrice.toFixed(1)}/克（工费+¥15）`,
      grams: barGrams,
      frictionCny: barFrictionCny,
      netCny: barNetCny,
      feeDetail: "买入工费约 ¥15/克 + 银行回购折价约 ¥3/克（须保留原包装与证书）",
      tone: "mid",
    },
    {
      id: "shuibei",
      name: "深圳水贝金（源头实物）",
      shortName: "深圳水贝金",
      tag: "实物省钱王",
      saveBadge: `比品牌金店省 ¥${formatInt(shuibeiSaveVsJewelryCny)}`,
      unitBuyPrice: shuibeiBuyPrice,
      unitBuyPriceText: `约 ¥${shuibeiBuyPrice.toFixed(1)}/克（点差+¥12 · 工费+¥18）`,
      grams: shuibeiGrams,
      frictionCny: shuibeiFrictionCny,
      netCny: shuibeiNetCny,
      feeDetail: `按克计价：大盘 + ¥12/克水贝点差 + ¥18/克素圈批发工费，回购大盘减 ¥5/克，0 年保管费（较品牌金店多得约 ${shuibeiExtraGramsVsJewelry.toFixed(1)} 克）`,
      tone: "shuibei",
    },
    {
      id: "jewelry",
      name: "品牌首饰金",
      shortName: "品牌金饰",
      tag: "佩戴消费 · 高溢价",
      saveBadge: "",
      unitBuyPrice: jewBuyPrice,
      unitBuyPriceText: `约 ¥${jewBuyPrice.toFixed(1)}/克（溢价+¥${jewPremium}）`,
      grams: jewGrams,
      frictionCny: jewFrictionCny,
      netCny: jewNetCny,
      feeDetail: `品牌门店挂牌溢价约 ¥${jewPremium}/克 + 回收折损约 ¥${jewSellLoss}/克，偏佩戴消费`,
      tone: "warn",
    },
  ].sort((a, b) => (b.netCny - a.netCny) || (b.grams - a.grams));

  const maxFriction = Math.max(1, ...rawChannels.map((c) => c.frictionCny));
  const bestChannel = rawChannels[0];

  const channels = rawChannels.map((c) => {
    const gramsNum = Math.round(c.grams * 100) / 100;
    const frictionPct = Math.round((c.frictionCny / Math.max(1, budgetCny)) * 1000) / 10;
    const netRatioPct = Math.round((c.netCny / Math.max(1, budgetCny)) * 1000) / 10;
    const barPct = Math.max(18, Math.min(100, Math.round((c.netCny / Math.max(1, budgetCny)) * 100)));
    const frictionBarPct = Math.max(4, Math.min(100, Math.round((c.frictionCny / maxFriction) * 100)));
    return {
      id: c.id,
      key: c.id,
      name: c.name,
      shortName: c.shortName,
      tag: c.tag,
      saveBadge: c.saveBadge || "",
      unitBuyPrice: Math.round(c.unitBuyPrice * 10) / 10,
      unitBuyPriceText: c.unitBuyPriceText,
      grams: gramsNum,
      gramsText: `${gramsNum.toFixed(1)} 克`,
      frictionCny: c.frictionCny,
      frictionText: `¥${formatInt(c.frictionCny)}`,
      frictionPct,
      frictionPctText: `${frictionPct.toFixed(1)}%`,
      netCny: c.netCny,
      netText: `¥${formatInt(c.netCny)}`,
      netRatioPct,
      barPct,
      lossTailPct: Math.max(0, 100 - barPct),
      frictionBarPct,
      feeDetail: c.feeDetail,
      isBest: c.id === bestChannel.id,
      isShuibei: c.id === "shuibei",
      tone: c.tone,
    };
  });

  const etfSaveVsJewelryCny = Math.max(0, jewFrictionCny - etfFrictionCny);
  const extraGramsVsJewelry = Math.max(0, Math.round((etfGrams - jewGrams) * 10) / 10);
  const budgetNumText = budgetWan.toFixed(1).replace(/\.0+$/, "");
  const budgetLabel = `${budgetNumText}万`;
  const headline = `买 ${budgetNumText} 万选黄金 ETF 比买品牌金饰立省约 ¥${formatInt(etfSaveVsJewelryCny)}`;
  const shuibeiNote = `买实物首饰选深圳水贝金，比品牌金店立省约 ¥${formatInt(shuibeiSaveVsJewelryCny)}（按克计价 · 素圈工费约¥18/克）`;
  const subConclusion = horizonYears >= 3
    ? `投资配置优先黄金 ETF / 银行积存金（多得约 ${extraGramsVsJewelry.toFixed(1)} 克）；买实物首饰选深圳水贝金比品牌金店多得约 ${shuibeiExtraGramsVsJewelry.toFixed(1)} 克纯金。`
    : `同预算下黄金 ETF 实得约 ${etfGrams.toFixed(1)} 克（比品牌金饰多 ${extraGramsVsJewelry.toFixed(1)} 克）；买实物首饰选深圳水贝金多得约 ${shuibeiExtraGramsVsJewelry.toFixed(1)} 克纯金。`;

  const copyText = [
    `【望岳投资 · 买金 5 种渠道省钱对比（${budgetLabel} · 持有 ${horizonYears} 年）】`,
    headline,
    shuibeiNote,
    `参考金价：上海金 Au99.99 ¥${spotPrice.toFixed(2)}/克 · 黄金ETF 518880 ${etf518880Name} ¥${etf518880Price.toFixed(3)} · 深圳水贝参考 ¥${shuibeiBuyPrice.toFixed(1)}/克（含素圈工费）`,
    ...channels.map((c) => `- ${c.name}：实得 ${c.gramsText} · 费用损耗 ${c.frictionText}(${c.frictionPctText}) · 净剩 ${c.netText}`),
    "注：按当前金价静态测算买卖差价、工费与管理费，不含金价本身涨跌，不构成投资建议。",
  ].join("\n");

  return {
    budgetWan,
    budgetCny,
    budgetText: `¥${budgetLabel}`,
    horizonYears,
    horizonText: `${horizonYears}年`,
    spotPrice,
    spotPriceText: `¥${spotPrice.toFixed(2)}/克`,
    spotChangePct,
    spotChangeText: `${spotChangePct >= 0 ? "+" : ""}${spotChangePct.toFixed(2)}%`,
    etf518880Price,
    etf518880PriceText: `¥${etf518880Price.toFixed(3)}`,
    etf518880ChangePct,
    etf518880ChangeText: `${etf518880ChangePct >= 0 ? "+" : ""}${etf518880ChangePct.toFixed(2)}%`,
    etf518880Name,
    etfEstShares,
    shuibeiBasePrice: Math.round(shuibeiBasePrice * 10) / 10,
    shuibeiBuyPrice: Math.round(shuibeiBuyPrice * 10) / 10,
    shuibeiSaveVsJewelryCny,
    shuibeiSaveVsJewelryText: `¥${formatInt(shuibeiSaveVsJewelryCny)}`,
    shuibeiExtraGramsVsJewelry,
    shuibeiExtraGramsText: `+${shuibeiExtraGramsVsJewelry.toFixed(1)} 克`,
    etfSaveVsJewelryCny,
    etfSaveVsJewelryText: `¥${formatInt(etfSaveVsJewelryCny)}`,
    extraGramsVsJewelry,
    extraGramsText: `+${extraGramsVsJewelry.toFixed(1)} 克`,
    bestChannelId: bestChannel.id,
    bestChannelName: bestChannel.name,
    headline,
    shuibeiNote,
    subConclusion,
    anchorNote: `参考金价：上海金 Au99.99 ¥${spotPrice.toFixed(2)}/克（${spotChangePct >= 0 ? "+" : ""}${spotChangePct.toFixed(2)}%）· 黄金ETF 518880 ¥${etf518880Price.toFixed(3)} · 水贝参考 ¥${shuibeiBuyPrice.toFixed(1)}/克`,
    channels,
    copyText,
  };
}

/* ============================================================================
 * #23 《望岳家庭资产一页纸内参》实时生成
 * ============================================================================ */

const GURU_SHORT_LABELS = {
  buffett: "巴菲特",
  ackman: "阿克曼",
  burry: "伯里",
  wood: "木头姐",
  lilu: "李录",
  druckenmiller: "德鲁肯米勒",
  dalio: "达利欧",
  munger: "芒格",
  leopold: "利奥波德",
  "jpm-china-growth": "摩根中国",
  "fidelity-china-special": "富达中国",
  "value-partners-classic": "惠理价值",
  "chinaamc-largecap": "华夏大盘",
  "fullgoal-tianhui": "富国天惠",
  "xq-herun": "兴全合润",
};

function buildFamilyOnePageDigest(snapshot = null) {
  const asOfRaw = String((snapshot && snapshot.updatedAt) || "").slice(0, 10) || "最新公开批次";

  // ① 本周港股打新/上市节点
  const hkListings = Array.isArray(snapshot && snapshot.hk && snapshot.hk.listings) ? snapshot.hk.listings : [];
  const hkHistory = Array.isArray(snapshot && snapshot.hk && snapshot.hk.history) ? snapshot.hk.history : [];
  const hkRows = hkListings.slice(0, 3).map((item) => {
    const code = normalizeCode(item.code || item.rawCode);
    const name = shortCnName(item.name, code, 7);
    const dateStr = item.listingDate ? `上市 ${String(item.listingDate).slice(5)}` : (item.offerDeadline ? `截止 ${String(item.offerDeadline).slice(5)}` : "招股跟踪");
    const px = item.offerPrice ? String(item.offerPrice).replace(/\s+/g, "") : "待定价";
    return {
      title: `${name} (${code})`,
      meta: `${px} · ${dateStr}`,
    };
  });
  const latestSettled = hkHistory.find((h) => Number.isFinite(Number(h && ((h.historicalReview && h.historicalReview.firstDayChange) ?? h.firstDayChange))));
  let hkFootnote = "暂无最新上市样本";
  if (latestSettled) {
    const fc = Number((latestSettled.historicalReview && latestSettled.historicalReview.firstDayChange) ?? latestSettled.firstDayChange);
    hkFootnote = `最近首日：${shortCnName(latestSettled.name, latestSettled.stockCode, 6)} ${fc >= 0 ? "+" : ""}${fc.toFixed(1)}%（共 ${hkHistory.length} 只样本）`;
  }

  // ② 近期 A 股高息亮点
  const aQuotes = Array.isArray(snapshot && snapshot.aShare && snapshot.aShare.quotes) ? snapshot.aShare.quotes : [];
  const validA = aQuotes
    .filter((q) => q && Number.isFinite(Number(q.currentDividendYield)) && Number(q.currentDividendYield) > 0)
    .sort((x, y) => Number(y.currentDividendYield) - Number(x.currentDividendYield));
  const avgAYield = validA.length
    ? validA.reduce((s, q) => s + Number(q.currentDividendYield), 0) / validA.length
    : 4.15;
  const aRows = validA.slice(0, 3).map((q) => ({
    title: `${shortCnName(q.name, q.code, 6)} (${normalizeCode(q.code)})`,
    meta: `股息率 ${Number(q.currentDividendYield).toFixed(2)}% · ¥${Number(q.currentPrice || 0).toFixed(2)}`,
  }));

  // ③ 15 家大佬本季异动摘要
  const qBoard = buildGuruQuarterlyBoard(snapshot, { quadrant: "all" });
  const formatDigestMoveMeta = (r) => {
    const chg = String(r.changeLabel || "").trim();
    if (r.quadrant === "new") {
      return r.weightText && r.weightText !== "已披露" ? `新进 · 仓位 ${r.weightText}` : "本季新进";
    }
    if (r.quadrant === "exit") {
      return r.putCall ? `清仓(${r.putCall === "Put" ? "看跌期权" : "看涨期权"})` : "本季清仓";
    }
    if (/增持|加仓|减持|新进|清仓/.test(chg)) return chg;
    return `${r.quadrantLabel}${r.weightText && r.weightText !== "已披露" ? ` · ${r.weightText}` : ""}`;
  };
  const guruRows = [
    ...qBoard.quadrants.new.slice(0, 2),
    ...qBoard.quadrants.add.slice(0, 1),
    ...qBoard.quadrants.exit.slice(0, 1),
  ].slice(0, 3).map((r) => ({
    title: `${r.guruName} · ${r.name}`,
    meta: formatDigestMoveMeta(r),
  }));
  const guruFootnote = `15家机构本季披露：新进 ${qBoard.counts.new} · 加仓 ${qBoard.counts.add} · 减持 ${qBoard.counts.trim} · 清仓 ${qBoard.counts.exit}`;

  // ④ 沪金与美股 VIX / 10Y 温度计
  const domGold = (snapshot && snapshot.gold && snapshot.gold.quotes && snapshot.gold.quotes.domestic) || {};
  const indices = (snapshot && snapshot.globalMarkets && snapshot.globalMarkets.indices) || {};
  const vixVal = Number(indices.vix && indices.vix.price);
  const us10yVal = Number(indices.us10y && indices.us10y.price);
  const spxVal = Number(indices.spx && indices.spx.price);
  const spxChg = Number(indices.spx && indices.spx.changePercent);
  const goldVal = Number(domGold.price);
  const goldChg = Number(domGold.changePercent);

  const vixMood = Number.isFinite(vixVal)
    ? (vixVal < 16 ? "情绪平稳" : (vixVal < 24 ? "温和波动" : "避险升温"))
    : "观察中";

  const macroCards = [
    {
      label: "上海金 Au99.99",
      value: Number.isFinite(goldVal) && goldVal > 0 ? `¥${goldVal.toFixed(1)}/克` : "¥778.9/克",
      sub: Number.isFinite(goldChg) ? `${goldChg >= 0 ? "+" : ""}${goldChg.toFixed(2)}%` : "最新收盘",
      tone: goldChg > 0 ? "up" : (goldChg < 0 ? "down" : "flat"),
    },
    {
      label: "美股恐慌指数(VIX)",
      value: Number.isFinite(vixVal) && vixVal > 0 ? vixVal.toFixed(2) : "15.80",
      sub: vixMood,
      tone: Number.isFinite(vixVal) && vixVal >= 24 ? "warn" : "ok",
    },
    {
      label: "10年期美债",
      value: Number.isFinite(us10yVal) && us10yVal > 0 ? `${us10yVal.toFixed(2)}%` : "4.50%",
      sub: "利率基准",
      tone: "flat",
    },
    {
      label: "标普 500",
      value: Number.isFinite(spxVal) && spxVal > 0 ? formatInt(spxVal) : "—",
      sub: Number.isFinite(spxChg) ? `${spxChg >= 0 ? "+" : ""}${spxChg.toFixed(2)}%` : "美股基准",
      tone: spxChg > 0 ? "up" : (spxChg < 0 ? "down" : "flat"),
    },
  ];

  const blocks = [
    {
      num: "01",
      title: "港股打新与上市节点",
      badge: `${hkListings.length}只跟踪`,
      rows: hkRows.length ? hkRows : [{ title: "当前暂无新招股", meta: "可先复盘历史样本" }],
      footnote: hkFootnote,
    },
    {
      num: "02",
      title: "A股收息高息亮点",
      badge: `均息 ${avgAYield.toFixed(2)}%`,
      rows: aRows.length ? aRows : [{ title: "红利底仓观察", meta: "静态均息约 4.2%" }],
      footnote: `20只收息池实时静态均息 ${avgAYield.toFixed(2)}%，长持满1年免红利税`,
    },
    {
      num: "03",
      title: "15家大佬本季异动",
      badge: "季报透视",
      rows: guruRows.length ? guruRows : [{ title: "15家机构季度档案", meta: "点击雷达查看明细" }],
      footnote: guruFootnote,
    },
  ];

  const copyText = [
    `【望岳投资 · 家庭资产一页纸内参｜${asOfRaw}】`,
    "",
    `① 港股打新节点（${hkListings.length}只跟踪）`,
    ...(hkRows.length ? hkRows.map((r) => `  · ${r.title}：${r.meta}`) : ["  · 暂无新股招股"]),
    `  · ${hkFootnote}`,
    "",
    `② A股收息亮点（池均息率 ${avgAYield.toFixed(2)}%）`,
    ...aRows.map((r) => `  · ${r.title}：${r.meta}`),
    "",
    "③ 15家大佬本季异动",
    ...guruRows.map((r) => `  · ${r.title}：${r.meta}`),
    `  · ${guruFootnote}`,
    "",
    "④ 全球温度计",
    `  · ${macroCards.map((c) => `${c.label} ${c.value}(${c.sub})`).join("｜")}`,
    "",
    "注：以上均为公开行情与季报整理，仅供家庭资产复盘参考，不构成投资建议。",
  ].join("\n");

  return {
    asOf: asOfRaw,
    avgAYieldText: `${avgAYield.toFixed(2)}%`,
    blocks,
    macroCards,
    copyText,
  };
}

/* ============================================================================
 * #10 红利再投「10 年滚雪球」模拟器
 * ============================================================================ */

function calcDividendSnowball(snapshot = null, options = {}) {
  const aQuotes = Array.isArray(snapshot && snapshot.aShare && snapshot.aShare.quotes) ? snapshot.aShare.quotes : [];
  const validYields = aQuotes
    .map((q) => Number(q && q.currentDividendYield))
    .filter((v) => Number.isFinite(v) && v > 0 && v < 15);
  const liveAvgYieldPct = validYields.length >= 5
    ? Math.round((validYields.reduce((s, v) => s + v, 0) / validYields.length) * 10) / 10
    : 4.5;

  const principalWan = Math.max(10, Math.min(5000, Number(options.principalWan) || 100));
  const yieldPct = Math.max(1, Math.min(12, Number(options.yieldPct) || liveAvgYieldPct));
  const annualAddWan = Math.max(0, Math.min(500, Number(options.annualAddWan) || 0));
  const rate = yieldPct / 100;

  let balReinvest = principalWan;
  let balSpendPrincipal = principalWan;
  let cumSpentDiv = 0;

  const yearRecords = [];
  for (let y = 1; y <= 15; y += 1) {
    const divReinvest = balReinvest * rate;
    const divSpend = balSpendPrincipal * rate;
    const monthlyReinvestCny = Math.round((divReinvest * 10000) / 12);
    const monthlySpendCny = Math.round((divSpend * 10000) / 12);

    const endPrincipalContrib = principalWan + annualAddWan * y;
    balReinvest = balReinvest + divReinvest + annualAddWan;
    balSpendPrincipal = balSpendPrincipal + annualAddWan;
    cumSpentDiv += divSpend;

    const compoundGainWan = Math.max(0, balReinvest - endPrincipalContrib);
    const spendTotalWealthWan = balSpendPrincipal + cumSpentDiv;

    yearRecords.push({
      year: y,
      label: `第${y}年`,
      reinvestTotalWan: Math.round(balReinvest * 10) / 10,
      principalContribWan: Math.round(endPrincipalContrib * 10) / 10,
      compoundGainWan: Math.round(compoundGainWan * 10) / 10,
      spendTotalWan: Math.round(spendTotalWealthWan * 10) / 10,
      reinvestMonthlyCny: monthlyReinvestCny,
      spendMonthlyCny: monthlySpendCny,
      extraMonthlyCny: Math.max(0, monthlyReinvestCny - monthlySpendCny),
      extraAssetWan: Math.max(0, Math.round((balReinvest - spendTotalWealthWan) * 10) / 10),
    });
  }

  const pickYears = [1, 5, 10, 15];
  const maxBarWan = Math.max(1, yearRecords[14].reinvestTotalWan);

  const milestones = pickYears.map((yr) => {
    const r = yearRecords[yr - 1];
    const principalBarPct = Math.max(8, Math.round((r.principalContribWan / maxBarWan) * 100));
    const totalBarPct = Math.max(principalBarPct, Math.min(100, Math.round((r.reinvestTotalWan / maxBarWan) * 100)));
    const compoundBarPct = Math.max(0, totalBarPct - principalBarPct);
    const spendBarPct = Math.max(8, Math.min(100, Math.round((r.spendTotalWan / maxBarWan) * 100)));
    return {
      year: yr,
      label: r.label,
      reinvestTotalText: `¥${formatWan(r.reinvestTotalWan)}`,
      principalContribText: `¥${formatWan(r.principalContribWan)}`,
      compoundGainText: `+¥${formatWan(r.compoundGainWan)}`,
      spendTotalText: `¥${formatWan(r.spendTotalWan)}`,
      reinvestMonthlyText: `¥${formatInt(r.reinvestMonthlyCny)}/月`,
      spendMonthlyText: `¥${formatInt(r.spendMonthlyCny)}/月`,
      extraMonthlyText: `+¥${formatInt(r.extraMonthlyCny)}/月`,
      extraAssetText: `+¥${formatWan(r.extraAssetWan)}`,
      principalBarPct,
      compoundBarPct,
      totalBarPct,
      spendBarPct,
    };
  });

  const y1 = yearRecords[0];
  const y10 = yearRecords[9];
  const y15 = yearRecords[14];
  const y10Multiplier = y1.reinvestMonthlyCny > 0
    ? (y10.reinvestMonthlyCny / y1.reinvestMonthlyCny).toFixed(2)
    : "1.00";
  const y10CompoundedDiffWan = Math.max(0, Math.round((y10.reinvestTotalWan - y10.spendTotalWan) * 10) / 10);

  const copyText = [
    "【望岳投资 · 红利再投 10 年滚雪球模拟】",
    `起始本金 ¥${formatWan(principalWan, 0)} · 静态息率 ${yieldPct.toFixed(1)}% · 每年新增定投 ¥${formatWan(annualAddWan, 0)}`,
    `第1年月均现金流：¥${formatInt(y1.reinvestMonthlyCny)}/月`,
    `第10年月均现金流：¥${formatInt(y10.reinvestMonthlyCny)}/月（较第1年跃升 ${y10Multiplier} 倍；对比领息花掉多领 ¥${formatInt(y10.extraMonthlyCny)}/月）`,
    `第10年末总资产：再投 ¥${formatWan(y10.reinvestTotalWan)} vs 花掉 ¥${formatWan(y10.spendTotalWan)}（复利多出 ¥${formatWan(y10CompoundedDiffWan)}）`,
    `第15年末总资产：再投 ¥${formatWan(y15.reinvestTotalWan)}（月息 ¥${formatInt(y15.reinvestMonthlyCny)}/月）`,
    "注：按固定静态股息率复利演示，未计股价波动，不构成收益承诺。",
  ].join("\n");

  return {
    principalWan,
    principalText: `¥${formatWan(principalWan, 0)}`,
    yieldPct: Number(yieldPct.toFixed(1)),
    yieldText: `${yieldPct.toFixed(1)}%`,
    liveAvgYieldPct,
    liveAvgYieldText: `${liveAvgYieldPct.toFixed(1)}%`,
    annualAddWan,
    annualAddText: annualAddWan > 0 ? `+¥${formatWan(annualAddWan, 0)}/年` : "无追加",
    year1MonthlyCny: y1.reinvestMonthlyCny,
    year1MonthlyText: `¥${formatInt(y1.reinvestMonthlyCny)}`,
    year10MonthlyCny: y10.reinvestMonthlyCny,
    year10MonthlyText: `¥${formatInt(y10.reinvestMonthlyCny)}`,
    year10SpendMonthlyText: `¥${formatInt(y10.spendMonthlyCny)}`,
    year10ExtraMonthlyText: `+¥${formatInt(y10.extraMonthlyCny)}/月`,
    year10MultiplierText: `${y10Multiplier}倍`,
    year10TotalText: `¥${formatWan(y10.reinvestTotalWan)}`,
    year10GainText: `¥${formatWan(y10.compoundGainWan)}`,
    year10DiffWanText: `¥${formatWan(y10CompoundedDiffWan)}`,
    year15TotalText: `¥${formatWan(y15.reinvestTotalWan)}`,
    year15MonthlyText: `¥${formatInt(y15.reinvestMonthlyCny)}/月`,
    milestones,
    copyText,
  };
}

/* ============================================================================
 * #2 个人打新实战记账本 + 年度战绩单
 * ============================================================================ */

function buildSampleIpoLedger(snapshot = null) {
  const history = Array.isArray(snapshot && snapshot.hk && snapshot.hk.history) ? snapshot.hk.history : [];
  const settled = history.filter((h) => {
    const fc = Number(h && ((h.historicalReview && h.historicalReview.firstDayChange) ?? h.firstDayChange));
    const px = parseOfferPriceNum(h && (h.offerPrice || h.offerPriceValue));
    return Number.isFinite(fc) && px > 0;
  });
  const firstPos = settled.find((h) => Number((h.historicalReview && h.historicalReview.firstDayChange) ?? h.firstDayChange) > 5);
  const firstNeg = settled.find((h) => Number((h.historicalReview && h.historicalReview.firstDayChange) ?? h.firstDayChange) < 0);

  const mkRow = (item, id, fallback) => {
    if (!item) return { id, ...fallback, isSample: true };
    const code = normalizeCode(item.stockCode || item.code);
    const fc = Number((item.historicalReview && item.historicalReview.firstDayChange) ?? item.firstDayChange);
    return {
      id,
      code,
      name: shortCnName(item.name, code, 7),
      offerPrice: Math.round(parseOfferPriceNum(item.offerPrice || item.offerPriceValue) * 100) / 100,
      boardLotShares: Math.max(50, Math.round(Number(item.boardLotShares) || 100)),
      lotsWon: 1,
      feeHkd: 100,
      sellChangePct: Math.round(fc * 10) / 10,
      date: String(item.listingDate || "").slice(0, 10) || "示例",
      isSample: true,
    };
  };

  return [
    mkRow(firstPos, "sample-ipo-1", {
      code: "09875",
      name: "瑶芯微",
      offerPrice: 32.0,
      boardLotShares: 100,
      lotsWon: 1,
      feeHkd: 100,
      sellChangePct: 42.5,
      date: "示例",
    }),
    mkRow(firstNeg, "sample-ipo-2", {
      code: "02600",
      name: "示例新股B",
      offerPrice: 18.0,
      boardLotShares: 200,
      lotsWon: 1,
      feeHkd: 50,
      sellChangePct: -6.5,
      date: "示例",
    }),
  ];
}

function calcIpoLedgerSummary(rawRecords = [], snapshot = null, hkdToCny = DEFAULT_HKD_TO_CNY) {
  const rate = Number.isFinite(Number(hkdToCny)) && Number(hkdToCny) > 0 ? Number(hkdToCny) : DEFAULT_HKD_TO_CNY;
  const userList = Array.isArray(rawRecords) ? rawRecords.filter((r) => r && r.name) : [];
  const usingSamples = userList.length === 0;
  const source = usingSamples ? buildSampleIpoLedger(snapshot) : userList;

  let totalNetHkd = 0;
  let totalFeeHkd = 0;
  let winCount = 0;
  let customCount = 0;

  const entries = source.map((r, idx) => {
    const offerPrice = Math.max(0.1, Number(r.offerPrice) || 10);
    const boardLotShares = Math.max(1, Math.round(Number(r.boardLotShares) || 200));
    const lotsWon = Math.max(1, Math.round(Number(r.lotsWon) || 1));
    const feeHkd = Math.max(0, Number(r.feeHkd) || 0);
    const sellChangePct = Number.isFinite(Number(r.sellChangePct)) ? Number(r.sellChangePct) : 0;
    const allottedHkd = offerPrice * boardLotShares * lotsWon;
    const grossPnlHkd = allottedHkd * (sellChangePct / 100);
    const netPnlHkd = Math.round(grossPnlHkd - feeHkd);
    const netPnlCny = Math.round(netPnlHkd * rate);
    const isSample = Boolean(r.isSample);
    if (!isSample) customCount += 1;
    totalNetHkd += netPnlHkd;
    totalFeeHkd += feeHkd;
    if (netPnlHkd > 0) winCount += 1;

    return {
      id: String(r.id || `ipo-rec-${idx}`),
      code: normalizeCode(r.code || ""),
      name: String(r.name || "自定义新股").slice(0, 10),
      offerPrice,
      boardLotShares,
      lotsWon,
      feeHkd: Math.round(feeHkd),
      sellChangePct: Math.round(sellChangePct * 10) / 10,
      sellChangeText: `${sellChangePct >= 0 ? "+" : ""}${sellChangePct.toFixed(1)}%`,
      netPnlHkd,
      netPnlCny,
      netHkdText: formatSignedInt(netPnlHkd, "HK$"),
      netCnyText: formatSignedInt(netPnlCny, "¥"),
      tone: netPnlHkd > 0 ? "up" : (netPnlHkd < 0 ? "down" : "flat"),
      date: String(r.date || "").slice(0, 10) || "本机记录",
      isSample,
      metaLine: `中${lotsWon}手 · 招股 HK$${offerPrice.toFixed(2)} · 费用 HK$${Math.round(feeHkd)}`,
    };
  });

  const totalCount = entries.length;
  const winRatePct = totalCount > 0 ? Math.round((winCount / totalCount) * 100) : 0;
  const totalNetCny = Math.round(totalNetHkd * rate);

  const copyReportText = [
    "【望岳投资 · 个人港股打新年度战绩单】",
    `累计净盈亏：${formatSignedInt(totalNetHkd, "HK$")}（约 ${formatSignedInt(totalNetCny, "¥")}）`,
    `实战场次：${totalCount} 笔 · 胜率 ${winRatePct}%（${winCount}/${totalCount}） · 总费用 HK$${formatInt(totalFeeHkd)}`,
    ...entries.slice(0, 10).map((e) => `- ${e.name}${e.code ? `(${e.code})` : ""}：${e.sellChangeText} · 净 ${e.netHkdText}`),
    "注：本机实盘流水复盘记录，不构成投资建议。",
  ].join("\n");

  return {
    usingSamples,
    totalCount,
    customCount,
    winCount,
    winRatePct,
    winRateText: `${winRatePct}%`,
    totalFeeHkd: Math.round(totalFeeHkd),
    totalFeeText: `HK$${formatInt(totalFeeHkd)}`,
    totalNetHkd: Math.round(totalNetHkd),
    totalNetCny,
    totalNetHkdText: formatSignedInt(totalNetHkd, "HK$"),
    totalNetCnyText: formatSignedInt(totalNetCny, "¥"),
    netTone: totalNetHkd > 0 ? "up" : (totalNetHkd < 0 ? "down" : "flat"),
    entries,
    copyReportText,
  };
}

/* ============================================================================
 * #3 招股书「30 秒避雷体检卡」& 保荐人红黑榜（基于 106 只真实港股样本）
 * ============================================================================ */

const SPONSOR_CANONICAL_RULES = [
  [/中国国际金融|中金公司|中金香港|CICC/i, "中金公司"],
  [/中信证券|中信里昂|CLSA/i, "中信证券"],
  [/中信建投/i, "中信建投"],
  [/华泰金融|华泰国际/i, "华泰国际"],
  [/国泰海通|国泰君安/i, "国泰海通"],
  [/海通国际/i, "海通国际"],
  [/招商证券/i, "招商证券"],
  [/招银国际/i, "招银国际"],
  [/中银国际/i, "中银国际"],
  [/建银国际/i, "建银国际"],
  [/农银国际/i, "农银国际"],
  [/工银国际/i, "工银国际"],
  [/交银国际/i, "交银国际"],
  [/广发融资|广发证券/i, "广发香港"],
  [/浦银国际/i, "浦银国际"],
  [/中泰国际/i, "中泰国际"],
  [/兴证国际/i, "兴证国际"],
  [/平安证券/i, "平安香港"],
  [/摩根士丹利|大摩/i, "摩根士丹利"],
  [/摩根大通|小摩/i, "摩根大通"],
  [/高盛/i, "高盛亚洲"],
  [/瑞银|UBS/i, "瑞银集团"],
  [/德意志银行/i, "德意志银行"],
  [/花旗/i, "花旗环球"],
  [/美林|美银/i, "美银证券"],
  [/星展/i, "星展亚洲"],
  [/富瑞|Jefferies/i, "富瑞金融"],
];

function normalizeSponsorName(raw) {
  const s = String(raw || "").trim();
  if (!s || /待核|见历史|招股文件|招股书|暂缺|未知|不适用/.test(s) || /^(?:无|—|-|N\/A)$/i.test(s)) return "";
  for (const [re, canonical] of SPONSOR_CANONICAL_RULES) {
    if (re.test(s)) return canonical;
  }
  return s.replace(/（香港）|\(香港\)|融资有限公司|资本有限公司|亚洲有限公司|证券有限公司|国际有限公司|有限公司/g, "").trim().slice(0, 8);
}

function extractSponsors(item) {
  const rawList = Array.isArray(item && item.sponsorNames) && item.sponsorNames.length
    ? item.sponsorNames
    : (item && item.sponsor ? String(item.sponsor).split(/[、,，;；/]+/) : []);
  const seen = new Set();
  const out = [];
  for (const raw of rawList) {
    const clean = normalizeSponsorName(raw);
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out;
}

function broadIndustryBucket(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  if (/半导体|芯片|光刻|晶圆|PCB|电子|通讯/.test(s)) return "半导体电子";
  if (/人工智能|AI|机器人|科技|智造|软件|物联网|自动驾驶|企业服务/.test(s)) return "科技智造";
  if (/医药|医疗|生物/.test(s)) return "医药生物";
  if (/消费|食品|餐饮|零售/.test(s)) return "消费零售";
  if (/新能源|材料|化工|资源|黄金/.test(s)) return "材料资源";
  return s.slice(0, 6);
}

function buildIpoAuditAndSponsors(snapshot = null, selectedCode = "") {
  const history = Array.isArray(snapshot && snapshot.hk && snapshot.hk.history) ? snapshot.hk.history : [];
  const listings = Array.isArray(snapshot && snapshot.hk && snapshot.hk.listings) ? snapshot.hk.listings : [];

  const sponsorMap = new Map();
  const indExactMap = new Map();
  const indBroadMap = new Map();

  let settledTotal = 0;
  let settledWins = 0;

  for (const h of history) {
    const fc = Number(h && ((h.historicalReview && h.historicalReview.firstDayChange) ?? h.firstDayChange));
    if (!Number.isFinite(fc)) continue;
    settledTotal += 1;
    if (fc > 0) settledWins += 1;

    for (const sp of extractSponsors(h)) {
      if (!sponsorMap.has(sp)) sponsorMap.set(sp, { name: sp, n: 0, wins: 0, breaks: 0, sum: 0 });
      const st = sponsorMap.get(sp);
      st.n += 1;
      if (fc > 0) st.wins += 1;
      if (fc < 0) st.breaks += 1;
      st.sum += fc;
    }

    const indRaw = String((h && h.industry) || "").trim();
    if (indRaw) {
      if (!indExactMap.has(indRaw)) indExactMap.set(indRaw, { name: indRaw, n: 0, wins: 0, sum: 0 });
      const ie = indExactMap.get(indRaw);
      ie.n += 1;
      if (fc > 0) ie.wins += 1;
      ie.sum += fc;

      const broad = broadIndustryBucket(indRaw);
      if (broad) {
        if (!indBroadMap.has(broad)) indBroadMap.set(broad, { name: broad, n: 0, wins: 0, sum: 0 });
        const ib = indBroadMap.get(broad);
        ib.n += 1;
        if (fc > 0) ib.wins += 1;
        ib.sum += fc;
      }
    }
  }

  const allSponsors = [...sponsorMap.values()].map((s) => {
    const winRatePct = Math.round((s.wins / s.n) * 100);
    const breakRatePct = Math.round((s.breaks / s.n) * 100);
    const avgPct = Math.round((s.sum / s.n) * 10) / 10;
    return {
      name: s.name,
      sampleCount: s.n,
      winRatePct,
      breakRatePct,
      avgPct,
      winRateText: `${winRatePct}%`,
      breakRateText: `${breakRatePct}%`,
      avgText: `${avgPct >= 0 ? "+" : ""}${avgPct.toFixed(1)}%`,
      sampleText: `${s.n}只`,
    };
  });

  const qualified = allSponsors.filter((s) => s.sampleCount >= 3);
  const pool = qualified.length >= 8 ? qualified : allSponsors.filter((s) => s.sampleCount >= 2);

  const redList = [...pool]
    .sort((a, b) => b.winRatePct - a.winRatePct || b.avgPct - a.avgPct || b.sampleCount - a.sampleCount)
    .slice(0, 4);
  const redSet = new Set(redList.map((s) => s.name));
  const blackList = [...pool]
    .filter((s) => !redSet.has(s.name))
    .sort((a, b) => b.breakRatePct - a.breakRatePct || a.winRatePct - b.winRatePct || a.avgPct - b.avgPct)
    .slice(0, 4);

  // Pick target IPO for 30s audit card
  const targetPool = listings.length ? listings : history.slice(0, 6);
  const cleanSel = normalizeCode(selectedCode);
  const target = targetPool.find((x) => normalizeCode(x.code || x.rawCode || x.stockCode) === cleanSel) || targetPool[0] || null;

  let auditCard = null;
  if (target) {
    const tCode = normalizeCode(target.code || target.rawCode || target.stockCode);
    const tName = shortCnName(target.name, tCode, 8);
    const tSponsors = extractSponsors(target);
    const csPct = Number(target.cornerstonePercent);
    const csNames = Array.isArray(target.cornerstoneInvestors) ? target.cornerstoneInvestors.filter(Boolean) : [];
    const indRaw = String(target.industry || "").trim();
    const offerPx = parseOfferPriceNum(target.offerPrice || target.offerPriceValue);
    const pubShares = Number(target.publicOfferShares) || 0;
    const estPublicM = offerPx > 0 && pubShares > 0 ? Math.round((offerPx * pubShares) / 1e5) / 10 : null; // HK$ million
    const stabilizer = String(target.stabilizingManager || "").trim();

    // Light 1: 大机构锁仓(基石)
    let csLight = "amber";
    let csBadge = "未披露锁仓";
    let csDetail = "招股书未披露大机构锁仓比例，上市首日主要看散户认购热度";
    if (Number.isFinite(csPct) && csPct >= 30) {
      csLight = "green";
      csBadge = `锁仓 ${csPct.toFixed(1)}%`;
      csDetail = `大机构锁仓(基石) ≥30%${csNames.length ? `（${csNames.slice(0, 2).join("、")}等）` : ""}，筹码锁定度较好`;
    } else if ((Number.isFinite(csPct) && csPct > 0) || csNames.length > 0) {
      csLight = "amber";
      csBadge = Number.isFinite(csPct) && csPct > 0 ? `锁仓 ${csPct.toFixed(1)}%` : `${csNames.length}家大机构`;
      csDetail = csNames.length
        ? `锁仓大机构包括 ${csNames.slice(0, 2).join("、")}，锁仓力度居中`
        : "有一定大机构锁仓托底，仍需关注最终公开发售热度";
    }

    // Light 2: 保荐人历史胜率
    const matchedSpStats = tSponsors.map((name) => allSponsors.find((s) => s.name === name)).filter(Boolean);
    let spLight = "amber";
    let spBadge = tSponsors.length ? `${tSponsors[0]} 样本少` : "保荐人待核";
    let spDetail = tSponsors.length
      ? `保荐人 ${tSponsors.join(" / ")} 在近 ${settledTotal} 只样本中记录偏少`
      : "公开招股摘要暂未匹配保荐人历史记录";
    if (matchedSpStats.length) {
      const avgWin = Math.round(matchedSpStats.reduce((s, x) => s + x.winRatePct, 0) / matchedSpStats.length);
      const totalN = matchedSpStats.reduce((s, x) => s + x.sampleCount, 0);
      const avgRet = matchedSpStats.reduce((s, x) => s + x.avgPct, 0) / matchedSpStats.length;
      spLight = avgWin >= 70 ? "green" : (avgWin >= 45 ? "amber" : "red");
      spBadge = `胜率 ${avgWin}%`;
      spDetail = `${matchedSpStats.map((x) => `${x.name}(${x.sampleCount}只/${x.winRatePct}%)`).join(" · ")}，均值 ${avgRet >= 0 ? "+" : ""}${avgRet.toFixed(1)}%`;
      if (totalN < 2) spLight = "amber";
    }

    // Light 3: 所属行业胜率
    const indStat = (indExactMap.get(indRaw) && indExactMap.get(indRaw).n >= 3)
      ? indExactMap.get(indRaw)
      : indBroadMap.get(broadIndustryBucket(indRaw));
    let indLight = "amber";
    let indBadge = indRaw || "行业观察";
    let indDetail = `所属「${indRaw || "综合"}」历史同类样本较少，建议重点参考招股定价估值`;
    if (indStat && indStat.n >= 2) {
      const iWin = Math.round((indStat.wins / indStat.n) * 100);
      const iAvg = indStat.sum / indStat.n;
      indLight = iWin >= 65 ? "green" : (iWin >= 40 ? "amber" : "red");
      indBadge = `${indStat.name} ${iWin}%`;
      indDetail = `历史 ${indStat.n} 只同赛道新股首日胜率 ${iWin}%，均值 ${iAvg >= 0 ? "+" : ""}${iAvg.toFixed(1)}%`;
    }

    // Light 4: 护盘稳价 / 发行规模
    let scaleLight = "amber";
    let scaleBadge = "规模适中";
    let scaleDetail = "未披露独立护盘机构，留意上市前夜暗盘流动性与首日换手";
    const hasRealStabilizer = Boolean(stabilizer && !/见历史|无|null/.test(stabilizer));
    if (hasRealStabilizer && (estPublicM === null || estPublicM <= 150)) {
      scaleLight = "green";
      scaleBadge = `有护盘 · 约${estPublicM ? `${estPublicM}百万` : "中小盘"}`;
      scaleDetail = `配备护盘机构（绿鞋：${normalizeSponsorName(stabilizer) || stabilizer.slice(0, 8)}），首日承接机制较完备`;
    } else if (estPublicM !== null && estPublicM <= 60) {
      scaleLight = "green";
      scaleBadge = `发售约 ${estPublicM}百万`;
      scaleDetail = `公开发售盘子轻量（约 HK$${estPublicM}百万），资金撬动弹性较高`;
    } else if (estPublicM !== null && estPublicM > 150) {
      scaleLight = "amber";
      scaleBadge = `发售约 ${estPublicM}百万`;
      scaleDetail = `公开发售体量偏大（约 HK$${estPublicM}百万），需警惕承接不足风险`;
    } else if (estPublicM !== null) {
      scaleLight = "amber";
      scaleBadge = `发售约 ${estPublicM}百万`;
      scaleDetail = `公开发售规模约 HK$${estPublicM}百万，${hasRealStabilizer ? "含护盘稳价安排" : "暂未披露独立护盘机构(绿鞋)"}`;
    }

    const checks = [
      { id: "cornerstone", title: "大机构锁仓(基石)", light: csLight, badge: csBadge, detail: csDetail },
      { id: "sponsor", title: "保荐人胜率", light: spLight, badge: spBadge, detail: spDetail },
      { id: "industry", title: "行业赛道胜率", light: indLight, badge: indBadge, detail: indDetail },
      { id: "scale", title: "稳价与盘子", light: scaleLight, badge: scaleBadge, detail: scaleDetail },
    ];
    const greenCount = checks.filter((c) => c.light === "green").length;
    const redCount = checks.filter((c) => c.light === "red").length;
    const overallLabel = redCount >= 2 ? "破发警示偏高" : (greenCount >= 3 ? "多项绿灯占优" : "中性均衡观察");
    const overallTone = redCount >= 2 ? "red" : (greenCount >= 3 ? "green" : "amber");

    auditCard = {
      code: tCode,
      name: tName,
      offerPriceText: target.offerPrice ? String(target.offerPrice) : (offerPx > 0 ? `HK$${offerPx.toFixed(2)}` : "待定价"),
      listingDateText: target.listingDate ? `上市 ${String(target.listingDate).slice(5)}` : "招股跟踪",
      overallLabel,
      overallTone,
      greenCount,
      checks,
    };
  }

  return {
    sampleCount: settledTotal,
    overallWinRatePct: settledTotal > 0 ? Math.round((settledWins / settledTotal) * 100) : 0,
    auditCard,
    redList,
    blackList,
    note: `基于近 ${settledTotal} 只港股已上市历史公开样本客观统计（首日收涨计胜），历史统计不代表未来表现。`,
  };
}

/* ============================================================================
 * #18 港股通 20% vs 境外户 0–10% 红利税差 & CRS 183 天自查器
 * ============================================================================ */

const TAX_STOCK_TYPES = {
  hk_h: {
    id: "hk_h",
    label: "港股 H 股",
    highLabel: "港股通账户",
    highRatePct: 20,
    lowLabel: "境外持牌户直投",
    lowRatePct: 10,
    ruleSummary: "内地账户通过港股通买 H 股，分红统一扣 20% 红利税；境外持牌账户直投只扣 10%，每年少扣一半。",
  },
  hk_red: {
    id: "hk_red",
    label: "红筹/港本地",
    highLabel: "港股通账户",
    highRatePct: 20,
    lowLabel: "境外持牌户直投",
    lowRatePct: 0,
    ruleSummary: "汇丰、中电等香港本地股及部分红筹股，境外持牌账户直投分红 0% 扣税；港股通则要扣 20%（部分红筹叠加可达 28%）。",
  },
  us_w8: {
    id: "us_w8",
    label: "美股免多扣税(W-8BEN)",
    highLabel: "未填免多扣税表(W-8BEN)",
    highRatePct: 30,
    lowLabel: "已填免多扣税表(W-8BEN)",
    lowRatePct: 10,
    ruleSummary: "中国内地税务居民填好美股免多扣税表(W-8BEN)，股息只预扣 10%（未填默认扣 30%）；卖美股赚的价差免交美国联邦税。",
  },
};

const CRS_183_QUESTIONS = [
  { id: "q_cn_183", label: "本年度在中国内地累计居住满 183 天", tag: "内地线" },
  { id: "q_hk_183", label: "本年度在香港或单一境外地区居住满 183 天", tag: "境外线" },
  { id: "q_overseas_acct", label: "持有境外银行或持牌券商账户且有股息/利息", tag: "涉外" },
  { id: "q_tin_ready", label: "已备齐内地身份证号（即税务编号 TIN），用于跨境税务申报(CRS)", tag: "CRS" },
];

function calcDividendTaxDiff(options = {}) {
  const holdingWan = Math.max(10, Math.min(5000, Number(options.holdingWan) || 100));
  const yieldPct = Math.max(1, Math.min(15, Number(options.yieldPct) || 6));
  const stockType = TAX_STOCK_TYPES[options.stockType] ? options.stockType : "hk_h";
  const cfg = TAX_STOCK_TYPES[stockType];

  const annualGrossCny = Math.round(holdingWan * 10000 * (yieldPct / 100));
  const highTaxAnnualCny = Math.round(annualGrossCny * (cfg.highRatePct / 100));
  const lowTaxAnnualCny = Math.round(annualGrossCny * (cfg.lowRatePct / 100));
  const saved1yCny = Math.max(0, highTaxAnnualCny - lowTaxAnnualCny);
  const saved10yCny = saved1yCny * 10;

  const crsMap = (options.crsChecks && typeof options.crsChecks === "object") ? options.crsChecks : { q_cn_183: true, q_tin_ready: true };
  const crsItems = CRS_183_QUESTIONS.map((q) => ({
    ...q,
    checked: Boolean(crsMap[q.id]),
  }));
  const inCn183 = Boolean(crsMap.q_cn_183);
  const inHk183 = Boolean(crsMap.q_hk_183);
  const hasOverseas = Boolean(crsMap.q_overseas_acct);

  let crsHeadline = "内地税务居民常规口径";
  let crsTone = "navy";
  let crsSummary = "在内地住满 183 天通常属中国内地税务居民，境外账户金融信息会按跨境税务信息交换(CRS)规则同步，境外分红与收益须留意年度汇算合规要求。";
  if (inCn183 && inHk183) {
    crsHeadline = "两地均满 183 天 · 需看生活重心判定";
    crsTone = "warn";
    crsSummary = "两地均住满 183 天时，通常按永久住所、家庭及经济利益重心顺序判定税收居民归属，建议留存出入境记录并咨询持牌税务师。";
  } else if (!inCn183 && inHk183) {
    crsHeadline = "非内地 183 天 · 仍需核查住所标准";
    crsTone = "gold";
    crsSummary = "虽未在内地住满 183 天，但若内地仍有户籍或家庭主要经济联系，仍可能被认定为内地税务居民；具体以税务机关口径为准。";
  } else if (hasOverseas) {
    crsHeadline = "涉及境外账户 · 建议留存完税凭证";
    crsTone = "gold";
    crsSummary = "持有境外持牌券商/银行账户时，请如实填写跨境税务居民声明(CRS/TIN)，妥善保存券商年度股息税单作为抵免凭证。";
  }

  const copyText = [
    "【望岳投资 · 港美股红利省税测算单】",
    `持仓本金：¥${formatWan(holdingWan, 0)} · 静态息率 ${yieldPct}%（年税前股息 ¥${formatInt(annualGrossCny)}）`,
    `标的口径：${cfg.label}`,
    `- ${cfg.highLabel}（${cfg.highRatePct}%）：年扣税 ¥${formatInt(highTaxAnnualCny)}`,
    `- ${cfg.lowLabel}（${cfg.lowRatePct}%）：年扣税 ¥${formatInt(lowTaxAnnualCny)}`,
    `静态税差：1年差额 ¥${formatInt(saved1yCny)} · 10年累计差额 ¥${formatInt(saved10yCny)}`,
    `CRS 自查参考：${crsHeadline}`,
    "注：纯公开税法规则静态对照，不构成税务筹划或开户建议。",
  ].join("\n");

  return {
    holdingWan,
    holdingText: `¥${formatWan(holdingWan, 0)}`,
    yieldPct,
    yieldText: `${yieldPct}%`,
    stockType,
    stockLabel: cfg.label,
    highLabel: cfg.highLabel,
    highRatePct: cfg.highRatePct,
    lowLabel: cfg.lowLabel,
    lowRatePct: cfg.lowRatePct,
    annualGrossCny,
    annualGrossText: `¥${formatInt(annualGrossCny)}`,
    highTaxAnnualCny,
    highTaxAnnualText: `¥${formatInt(highTaxAnnualCny)}/年`,
    lowTaxAnnualCny,
    lowTaxAnnualText: `¥${formatInt(lowTaxAnnualCny)}/年`,
    saved1yCny,
    saved1yText: `¥${formatInt(saved1yCny)}`,
    saved10yCny,
    saved10yText: `¥${formatInt(saved10yCny)}`,
    highBarPct: 100,
    lowBarPct: cfg.lowRatePct === 0 ? 4 : Math.max(12, Math.round((cfg.lowRatePct / Math.max(1, cfg.highRatePct)) * 100)),
    ruleSummary: cfg.ruleSummary,
    crs: {
      headline: crsHeadline,
      tone: crsTone,
      summary: crsSummary,
      items: crsItems,
    },
    copyText,
  };
}

/* ============================================================================
 * #19 香港/新加坡开卡与跨境行前材料核对清单（纯公开准备事项）
 * ============================================================================ */

const PRETRIP_ITEMS = [
  { id: "pt_permit", tag: "证件", title: "港澳通行证与有效签注", detail: "核对证件与护照剩余有效期 ≥ 6 个月，签注次数充足" },
  { id: "pt_addr", tag: "地址", title: "近 3 个月住址证明", detail: "本人名下水电煤、宽带或信用卡账单（含姓名与完整住址）" },
  { id: "pt_income", tag: "流水", title: "近 3–6 个月工资与银行流水", detail: "反映合法收入来源的银行流水或完税证明，建议备中英文版" },
  { id: "pt_slip", tag: "入境", title: "妥善保管入境小白条", detail: "过关打印的入境标签切勿丢弃，部分网点现场需核验" },
  { id: "pt_fee", tag: "费用", title: "核对免低额账户管理费条件", detail: "提前在银行官网确认最低日均结余要求，避免闲置月费" },
  { id: "pt_tin", tag: "税务", title: "备妥税务编号（TIN）", detail: "中国内地税务居民通常直接填报 18 位身份证号码" },
  { id: "pt_roam", tag: "通讯", title: "开通手机号境外漫游接收短信", detail: "确认内地手机号在港/新可稳定接收银行验证码（通常免费收短信）" },
  { id: "pt_license", tag: "核验", title: "官网核验机构持牌资质", detail: "仅通过香港金管局(HKMA)/证监会(SFC)/新加坡金管局(MAS)名册核实" },
];

function buildPretripChecklist(checkedMap = {}) {
  const safeMap = (checkedMap && typeof checkedMap === "object") ? checkedMap : {};
  const items = PRETRIP_ITEMS.map((item) => ({
    ...item,
    checked: Boolean(safeMap[item.id]),
  }));
  const checkedCount = items.filter((x) => x.checked).length;
  const totalCount = items.length;
  const pct = Math.round((checkedCount / totalCount) * 100);
  const copyText = [
    `【望岳投资 · 香港/新加坡行前材料核对清单（已备 ${checkedCount}/${totalCount} 项）】`,
    ...items.map((x) => `[${x.checked ? "✓" : " "}] ${x.title} — ${x.detail}`),
    "注：以上均为公开基础材料常识核对，具体以各持牌机构官网最新公告为准。",
  ].join("\n");
  return {
    items,
    checkedCount,
    totalCount,
    pct,
    progressText: `已备 ${checkedCount}/${totalCount} 项`,
    copyText,
  };
}

/* ============================================================================
 * #7 15 家大佬季报变动「一页抄作业对比单」
 * ============================================================================ */

const QUARTERLY_CANONICAL = [
  [/^(GOOG|GOOGL|ALPHABET(\s+INC)?)$/i, "GOOGL", "谷歌", "us"],
  [/^(NVDA|NVIDIA(\s+CORP(ORATION)?)?)$/i, "NVDA", "英伟达", "us"],
  [/^(AAPL|APPLE(\s+INC)?)$/i, "AAPL", "苹果", "us"],
  [/^(MSFT|MICROSOFT(\s+CORP(ORATION)?)?)$/i, "MSFT", "微软", "us"],
  [/^(AMZN|AMAZON(\s+COM)?(\s+INC)?)$/i, "AMZN", "亚马逊", "us"],
  [/^(META|META\s+PLATFORMS(\s+INC)?)$/i, "META", "Meta", "us"],
  [/^(TSLA|TESLA(\s+INC)?)$/i, "TSLA", "特斯拉", "us"],
  [/^(UBER|UBER\s+TECHNOLOGIES(\s+INC)?)$/i, "UBER", "优步", "us"],
  [/^(NFLX|NETFLIX(\s+INC)?)$/i, "NFLX", "奈飞", "us"],
  [/^(COIN|COINBASE(\s+GLOBAL)?(\s+INC)?)$/i, "COIN", "Coinbase", "us"],
  [/^(PLTR|PALANTIR(\s+TECHNOLOGIES)?(\s+INC)?)$/i, "PLTR", "Palantir", "us"],
  [/^(AVGO|BROADCOM(\s+INC)?)$/i, "AVGO", "博通", "us"],
  [/^(AMD|ADVANCED\s+MICRO\s+DEVICES(\s+INC)?)$/i, "AMD", "AMD", "us"],
  [/^(BRK\.?B|BERKSHIRE\s+HATHAWAY.*)$/i, "BRK.B", "伯克希尔", "us"],
  [/^(TSM|TSMC|TAIWAN\s+SEMICONDUCTOR.*|台积电)$/i, "TSM", "台积电", "us"],
  [/^(0?700|TENCENT.*|腾讯控股)$/i, "0700.HK", "腾讯控股", "hk"],
  [/^(9988|BABA|ALIBABA.*|阿里巴巴(-W)?)$/i, "BABA", "阿里巴巴", "hk"],
  [/^(PDD|PINDUODUO.*|PDD\s+HOLDINGS.*|拼多多)$/i, "PDD", "拼多多", "us"],
  [/^(9999|NTES|NETEASE.*|网易(-S)?)$/i, "9999.HK", "网易", "hk"],
  [/^(300750|CATL|宁德时代)$/i, "300750", "宁德时代", "a"],
  [/^(600519|贵州茅台)$/i, "600519", "贵州茅台", "a"],
  [/^(600036|3968|招商银行)$/i, "600036", "招商银行", "a"],
  [/^(MU|MICRON.*|美光(科技)?)$/i, "MU", "美光科技", "us"],
  [/^(UNH|UNITEDHEALTH.*)$/i, "UNH", "联合健康", "us"],
  [/^(BAC|BANK\s+OF\s+AMER.*)$/i, "BAC", "美国银行", "us"],
];

function cleanEnglishStockName(raw, maxLen = 16) {
  let s = String(raw || "")
    .replace(/\b(?:HOLDINGS?|HLDGS?|GROUP|CORPORATION|CORP|INCORPORATED|INC|LIMITED|LTD|COMPANY|CO|PLC|N\.?V\.?|S\.?A\.?|CLASS\s+[A-Z]|CL\s+[A-Z]|ADR|ADS|ORD|SHS|NEW|DEL)\b\.?/gi, " ")
    .replace(/[,./]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!s) s = String(raw || "").trim();
  const words = s.split(" ").filter(Boolean).map((w) => {
    if (/^[A-Z]{5,}$/.test(w)) return w[0] + w.slice(1).toLowerCase();
    return w;
  });
  let out = "";
  for (const w of words) {
    const next = out ? `${out} ${w}` : w;
    if (next.length > maxLen && out) break;
    out = next;
  }
  return out.length > maxLen ? out.slice(0, maxLen) : out;
}

function canonicalizeMoveStock(ticker, issuer, fallbackMarket = "us") {
  const raw = String(ticker || "").trim().replace(/\.(SH|SZ|US)$/i, "").replace(/[.,]+$/g, "");
  const cleanIssuer = String(issuer || "").trim().replace(/[.,]+$/g, "").replace(/\s+/g, " ");
  if (!raw || raw === "现金") return null;
  const fbMkt = ["a", "hk", "us"].includes(fallbackMarket) ? fallbackMarket : "us";

  for (const [re, code, zhName, market] of QUARTERLY_CANONICAL) {
    if (re.test(raw) || (cleanIssuer && re.test(cleanIssuer))) {
      return { code, name: zhName, market };
    }
  }
  const upper = raw.toUpperCase();
  if (/^[A-Z]{1,5}(\.[A-Z])?$/.test(upper)) {
    const displayName = cleanIssuer && cleanIssuer.toUpperCase() !== upper
      ? cleanEnglishStockName(cleanIssuer, 16)
      : upper;
    return { code: upper, name: displayName, market: "us" };
  }
  if (/^\d{6}$/.test(raw)) {
    const zh = cleanIssuer && /[\u4e00-\u9fa5]/.test(cleanIssuer) ? shortCnName(cleanIssuer, raw, 8) : raw;
    return { code: raw, name: zh, market: "a" };
  }
  if (/^\d{4,5}(\.HK)?$/i.test(raw)) {
    const hkCode = `${raw.replace(/\.HK$/i, "").padStart(4, "0")}.HK`;
    const zh = cleanIssuer && /[\u4e00-\u9fa5]/.test(cleanIssuer) ? shortCnName(cleanIssuer, hkCode, 8) : hkCode;
    return { code: hkCode, name: zh, market: "hk" };
  }
  if (/[\u4e00-\u9fa5]/.test(raw) || /[\u4e00-\u9fa5]/.test(cleanIssuer)) {
    const zhName = shortCnName(/[\u4e00-\u9fa5]/.test(raw) ? raw : cleanIssuer, raw, 8);
    const zhMarket = fbMkt === "hk" ? "hk" : "a";
    return { code: "", name: zhName, market: zhMarket };
  }
  const cleanEn = cleanEnglishStockName(cleanIssuer || raw, 16);
  return { code: "", name: cleanEn, market: fbMkt };
}

function classifyHoldingMove(h) {
  const ct = String((h && h.changeType) || "").toLowerCase();
  const lbl = String((h && h.changeLabel) || "");
  if (ct === "new" || /新进|新建/.test(lbl)) return "new";
  if (ct === "up" || /增持|加仓/.test(lbl)) return "add";
  if (ct === "down" || /减持/.test(lbl)) return "trim";
  if (ct === "exit" || /清仓|退出/.test(lbl)) return "exit";
  return "";
}

const QUADRANT_LABELS = {
  new: "新进",
  add: "加仓",
  trim: "减持",
  exit: "清仓",
};

function buildGuruQuarterlyBoard(snapshot = null, options = {}) {
  const quadrant = ["new", "add", "trim", "exit", "all"].includes(options.quadrant) ? options.quadrant : "new";
  const investors = Array.isArray(snapshot && snapshot.investors) ? snapshot.investors : [];
  const usStocks = (snapshot && snapshot.us && snapshot.us.stocks) || [];
  const aQuotes = (snapshot && snapshot.aShare && snapshot.aShare.quotes) || [];
  const usSet = new Set(usStocks.map((s) => String(s.symbol || "").toUpperCase()));
  const aSet = new Set(aQuotes.map((q) => normalizeCode(q.code)));
  const profileNameMap = new Map(SMART_MONEY_PROFILES.map((p) => [p.id, p.name]));
  const profileGroupMap = new Map(SMART_MONEY_PROFILES.map((p) => [p.id, p.group]));

  const quadrants = { new: [], add: [], trim: [], exit: [] };

  const resolveLink = (code, market) => {
    const upper = String(code || "").toUpperCase();
    const norm = normalizeCode(upper);
    if (upper && usSet.has(upper)) return { canOpenDetail: true, market: "us", detailId: upper };
    if (norm && aSet.has(norm)) return { canOpenDetail: true, market: "a", detailId: norm };
    if (code) {
      const gm = findGuruQuote(snapshot, code);
      if (gm && gm.quote) {
        const q = gm.quote;
        const m = ["hk", "us", "a"].includes(q.market) ? q.market : market;
        return { canOpenDetail: true, market: m, detailId: String(q.symbol || q.code || gm.key) };
      }
    }
    return { canOpenDetail: false, market, detailId: code || "" };
  };

  for (const inv of investors) {
    if (!inv) continue;
    const invId = String(inv.id || "");
    const guruName = GURU_SHORT_LABELS[invId] || profileNameMap.get(invId) || inv.name || invId;
    const invMarket = profileGroupMap.get(invId) || (/chinaamc|fullgoal|xq-herun/.test(invId) ? "a" : (/jpm-china|fidelity-china|value-partners/.test(invId) ? "hk" : "us"));
    const reportDate = String(inv.reportDate || "").slice(0, 10);

    for (const h of Array.isArray(inv.holdings) ? inv.holdings : []) {
      const qType = classifyHoldingMove(h);
      if (!qType || !quadrants[qType]) continue;
      const entity = canonicalizeMoveStock(h.ticker, h.issuer, invMarket);
      if (!entity) continue;
      const lookupCode = entity.code || entity.name;
      const link = resolveLink(lookupCode, entity.market);
      const wt = Number(h.weight);
      const putCallRaw = String(h.putCall || "").trim();
      const putCall = /put/i.test(putCallRaw) ? "Put" : (/call/i.test(putCallRaw) ? "Call" : "");
      quadrants[qType].push({
        key: `${qType}:${invId}:${lookupCode}:${putCall || "eq"}`,
        quadrant: qType,
        quadrantLabel: QUADRANT_LABELS[qType],
        guruId: invId,
        guruName,
        code: entity.code,
        name: entity.name,
        market: link.market,
        marketBadge: link.market === "hk" ? "港股" : (link.market === "a" ? "A股" : "美股"),
        detailId: link.detailId,
        canOpenDetail: link.canOpenDetail,
        weightNum: Number.isFinite(wt) && wt > 0 ? Math.round(wt * 10) / 10 : 0,
        weightText: Number.isFinite(wt) && wt > 0 ? `${wt.toFixed(1)}%` : "已披露",
        changeLabel: String(h.changeLabel || QUADRANT_LABELS[qType]).trim(),
        putCall,
        reportDate,
      });
    }

    for (const s of Array.isArray(inv.sold) ? inv.sold : []) {
      if (!s) continue;
      const entity = canonicalizeMoveStock(s.ticker, s.issuer, invMarket);
      if (!entity) continue;
      const lookupCode = entity.code || entity.name;
      const link = resolveLink(lookupCode, entity.market);
      const putCallRaw = String(s.putCall || "").trim();
      const putCall = /put/i.test(putCallRaw) ? "Put" : (/call/i.test(putCallRaw) ? "Call" : "");
      quadrants.exit.push({
        key: `exit:${invId}:${lookupCode}:${putCall || "eq"}`,
        quadrant: "exit",
        quadrantLabel: "清仓",
        guruId: invId,
        guruName,
        code: entity.code,
        name: entity.name,
        market: link.market,
        marketBadge: link.market === "hk" ? "港股" : (link.market === "a" ? "A股" : "美股"),
        detailId: link.detailId,
        canOpenDetail: link.canOpenDetail,
        weightNum: 0,
        weightText: "已清仓",
        changeLabel: putCall ? `清仓(${putCall === "Put" ? "看跌期权" : "看涨期权"})` : "本季清仓",
        putCall,
        reportDate,
      });
    }
  }

  // Sort each quadrant: non-option equity first, then by weight desc
  for (const qKey of ["new", "add", "trim", "exit"]) {
    const seen = new Set();
    quadrants[qKey] = quadrants[qKey]
      .filter((r) => {
        if (seen.has(r.key)) return false;
        seen.add(r.key);
        return true;
      })
      .sort((a, b) => (a.putCall ? 1 : 0) - (b.putCall ? 1 : 0) || b.weightNum - a.weightNum);
  }

  const counts = {
    new: quadrants.new.length,
    add: quadrants.add.length,
    trim: quadrants.trim.length,
    exit: quadrants.exit.length,
    total: quadrants.new.length + quadrants.add.length + quadrants.trim.length + quadrants.exit.length,
  };

  const activeRows = quadrant === "all"
    ? [...quadrants.new.slice(0, 8), ...quadrants.add.slice(0, 8), ...quadrants.trim.slice(0, 4), ...quadrants.exit.slice(0, 4)]
    : quadrants[quadrant];

  const fmtStock = (r) => `${r.name}${r.code && r.code !== r.name ? `(${r.code})` : ""}`;
  const copyLines = [
    `【望岳投资 · 15家顶级机构本季变动对比单（共 ${counts.total} 笔）】`,
    `新进 ${counts.new} · 加仓 ${counts.add} · 减持 ${counts.trim} · 清仓 ${counts.exit}`,
    "",
    "▶ 本季新进（Top 6）：",
    ...quadrants.new.slice(0, 6).map((r) => `  · ${r.guruName} 新进 ${fmtStock(r)} 仓位 ${r.weightText}${r.putCall ? ` [${r.putCall === "Put" ? "看跌期权" : "看涨期权"}]` : ""}`),
    "▶ 本季加仓（Top 6）：",
    ...quadrants.add.slice(0, 6).map((r) => `  · ${r.guruName} ${r.changeLabel} ${fmtStock(r)} 仓位 ${r.weightText}`),
    "▶ 本季减持/清仓（Top 6）：",
    ...[...quadrants.trim.slice(0, 3), ...quadrants.exit.slice(0, 3)].map((r) => `  · ${r.guruName} ${r.changeLabel} ${fmtStock(r)}`),
    "",
    "注：据公开机构持仓报告(13F)及公募季报整理，披露有滞后性，不构成跟随建议。",
  ].join("\n");

  return {
    quadrant,
    counts,
    quadrants,
    rows: activeRows,
    totalGurus: investors.length || SMART_MONEY_PROFILES.length,
    copyText: copyLines,
  };
}

module.exports = {
  FAMILY_DEFAULT_ALLOC,
  FAMILY_PROFILES,
  FAMILY_SLEEVE_META,
  GOLD_STRESS_TIERS,
  GOLD_CHANNEL_BUDGETS,
  GOLD_CHANNEL_HORIZONS,
  TAX_STOCK_TYPES,
  CRS_183_QUESTIONS,
  PRETRIP_ITEMS,
  calcFamilyLedger,
  calcGoldStressTest,
  calcGoldChannelCompare,
  buildFamilyOnePageDigest,
  calcDividendSnowball,
  buildSampleIpoLedger,
  calcIpoLedgerSummary,
  normalizeSponsorName,
  buildIpoAuditAndSponsors,
  calcDividendTaxDiff,
  buildPretripChecklist,
  buildGuruQuarterlyBoard,
};
