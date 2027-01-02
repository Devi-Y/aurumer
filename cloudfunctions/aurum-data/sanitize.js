"use strict";
const { sanitizeEventFacts } = require("./us-event-facts");

function hasNumber(value) {
  return value !== null
    && value !== undefined
    && value !== ""
    && Number.isFinite(Number(value));
}

function hkResearchView(item = {}) {
  // 发行人已公告取消的项目不能再按"资料是否齐全"来评价：它根本不能申购，
  // 必须单独标注，否则会和正常在售新股混在一起展示。
  if (item.withdrawn) {
    return {
      state: "withdrawn",
      label: "发行已取消",
      score: null,
      note: "发行人已公告本次全球发售及上市不予进行，申请款项按公告安排退回，无法再申购。",
    };
  }
  const present = [
    item.prospectusUrl,
    item.offerStart,
    item.offerDeadline,
    item.listingDate,
    item.offerPrice || (item.priceLow && item.priceHigh),
    item.boardLot,
    item.sponsor || (item.sponsorNames && item.sponsorNames.length),
  ].filter(Boolean).length;
  const state = present >= 6 ? "complete" : present >= 3 ? "review" : "limited";
  // 完整度只给后端排序用；前端展示以 publicAnswer / 人话结论为准。
  const labels = { complete: "资料齐备", review: "资料待补", limited: "资料偏少" };
  const notes = {
    complete: "关键招股字段已齐，可结合研究结论判断是否申购。",
    review: "部分关键字段仍缺，结论仅供参考，建议先补齐再下决定。",
    limited: "关键招股字段不足，暂不宜下申购结论。",
  };
  return { state, label: labels[state], score: null, note: notes[state] };
}

function sanitizePublicAnswer(answer) {
  if (!answer || typeof answer !== "object") return null;
  return {
    verdict: answer.verdict || null,
    action: answer.action || null,
    score: hasNumber(answer.score) ? Number(answer.score) : null,
  };
}

function sanitizeHKListing(item = {}) {
  const {
    publishedEstimate,
    strategyAssessment,
    modelEstimate,
    modelValidation,
    ...rest
  } = item;
  return {
    ...rest,
    publicAnswer: sanitizePublicAnswer(item.publicAnswer),
    researchView: hkResearchView(item),
  };
}

function sanitizeHKHistory(item = {}) {
  const {
    publishedEstimate,
    strategyAssessment,
    modelEstimate,
    modelValidation,
    offerStart,
    offerDeadline,
    underwriterNames,
    cornerstoneInvestors,
    approxSubscriptionAmount,
    reviewNote,
    groupAApplicants,
    groupBApplicants,
    placementMultiple,
    snapshotUpdatedAt,
    ...rest
  } = item;
  if (rest.stabilizingManager === "见历史招股文件") delete rest.stabilizingManager;
  return {
    ...rest,
    publicAnswer: sanitizePublicAnswer(item.publicAnswer),
    historicalReview: item.historicalReview
      ? {
          verdict: item.historicalReview.verdict || null,
          greyMarketChange: item.historicalReview.greyMarketChange,
          firstDayChange: item.historicalReview.firstDayChange,
          fiveDayChange: item.historicalReview.fiveDayChange,
          fiveDayHighChange: item.historicalReview.fiveDayHighChange,
        }
      : null,
  };
}

function sanitizeHKPipeline(pipeline) {
  if (!pipeline || typeof pipeline !== "object" || !Array.isArray(pipeline.items)) return null;
  const items = pipeline.items
    .filter((it) => it && it.name && it.phipDate)
    .slice(0, 25)
    .map((it) => ({
      id: String(it.id || ""),
      name: String(it.name || ""),
      fullName: String(it.fullName || it.name || ""),
      industry: String(it.industry || "综合企业"),
      phipDate: String(it.phipDate || ""),
      applyDate: it.applyDate ? String(it.applyDate) : null,
      hasOc: Boolean(it.hasOc),
      phipPdfUrl: /^https:\/\/www1\.hkexnews\.hk\//.test(String(it.phipPdfUrl || "")) ? String(it.phipPdfUrl) : "",
    }));
  if (!items.length) return null;
  return {
    updatedAt: String(pipeline.updatedAt || ""),
    totalActiveApplicants: hasNumber(pipeline.totalActiveApplicants) ? Number(pipeline.totalActiveApplicants) : items.length,
    hearingPassedCount: hasNumber(pipeline.hearingPassedCount) ? Number(pipeline.hearingPassedCount) : items.length,
    items,
  };
}

// 美股参考价：2026-09-29 负责人看过审核与资质风险后决定放回（原来 0.2.16 起整块剥掉）。
// 引擎的 technicalPlan 本身仍不透传，只挑出买入/离场/卖出三档和日均波动，
// 改名 pricePlan；快照过期时 action-freshness 会把 pricePlan 整块剥掉。
// 三档顺序不对（离场价不低于买入价、卖出价不高于买入价）就整块不给，不在这里修数。
function usPricePlan(plan) {
  if (!plan || typeof plan !== "object") return null;
  const buy = Number(plan.buy);
  const stop = Number(plan.stop);
  const sell = (Array.isArray(plan.tp) ? plan.tp : []).map(Number).filter((value) => Number.isFinite(value) && value > 0);
  if (!(buy > 0) || !(stop > 0) || !sell.length || !(stop < buy) || !(sell[0] > buy)) return null;
  return {
    buy,
    stop,
    sell,
    dailyMove: Number(plan.atr) > 0 ? Number(plan.atr) : null,
  };
}

function sanitizeUSStock(stock = {}) {
  const { technicalPlan, strategyAssessment, modelEstimate, modelValidation, ...rest } = stock;
  const pricePlan = usPricePlan(technicalPlan);
  return pricePlan ? { ...rest, pricePlan } : rest;
}

/**
 * Nasdaq / 公开财报金额常以「千美元」入库。统一转为基础美元，并标注 amountUnit，
 * 展示层不得再按数量级猜测乘数。
 */
function scaleUsdThousands(value) {
  if (!hasNumber(value)) return null;
  return Number(value) * 1000;
}

function scaleHistoryThousands(values) {
  if (!Array.isArray(values)) return values || [];
  return values.map((value) => (hasNumber(value) ? Number(value) * 1000 : value));
}

const US_NO_GROSS_MARGIN = new Set([
  "JPM", "BAC", "WFC", "USB", "EWBC", "SLM", "BRK.B",
  "COIN", "MA", "V", "AXP", "CB", "ICE", "SPGI", "MCO", "HOOD",
]);
const US_BANK_SYMBOLS = new Set(["JPM", "BAC", "WFC", "USB", "EWBC", "SLM"]);
const A_BANK_CODES = new Set(["601398", "601939", "601288", "601988", "601328", "600036", "601166", "600000"]);

function isABankItem(code, financials = {}) {
  const clean = String(code || financials.symbol || financials.code || "").trim().toUpperCase().replace(/\.(SH|SZ)$/i, "");
  return A_BANK_CODES.has(clean) || /银行/u.test(String(financials.industry || ""));
}

function cleanUsGrossMargin(symbol, value) {
  if (!hasNumber(value)) return null;
  const gm = Number(value);
  const sym = String(symbol || "").trim().toUpperCase();
  if (US_NO_GROSS_MARGIN.has(sym)) return null;
  if (gm < -200 || gm > 100) return null;
  return gm;
}

function sanitizeUSFundamental(item = {}) {
  const {
    targetPrice,
    targetUpside,
    growthScore,
    profitScore,
    valueScore,
    finalScore,
    qualityEligible,
    strategyAssessment,
    modelEstimate,
    modelValidation,
    ...rest
  } = item;
  const symUpper = String(item.symbol || "").trim().toUpperCase();
  const isBank = US_BANK_SYMBOLS.has(symUpper);
  const grossMargin = cleanUsGrossMargin(item.symbol, item.grossMargin);
  const qualityView = typeof item.qualityEligible === "boolean"
    ? { state: item.qualityEligible ? "passed" : "failed", reportPeriod: item.period || null }
    : item.qualityView || { state: "unknown", reportPeriod: item.period || null };
  if (item.amountUnit === "USD") {
    return {
      ...rest,
      grossMargin,
      operatingCashFlow: isBank ? null : item.operatingCashFlow,
      capitalExpenditures: isBank ? null : item.capitalExpenditures,
      qualityView,
      amountUnit: "USD",
      currency: item.currency || "USD",
    };
  }
  return {
    ...rest,
    grossMargin,
    qualityView,
    operatingCashFlow: isBank ? null : scaleUsdThousands(item.operatingCashFlow),
    capitalExpenditures: isBank ? null : scaleUsdThousands(item.capitalExpenditures),
    cashAndEquivalents: scaleUsdThousands(item.cashAndEquivalents),
    shortTermInvestments: scaleUsdThousands(item.shortTermInvestments),
    liquidAssets: scaleUsdThousands(item.liquidAssets),
    netIncome: scaleUsdThousands(item.netIncome),
    revenueHistory: scaleHistoryThousands(item.revenueHistory),
    netIncomeHistory: scaleHistoryThousands(item.netIncomeHistory),
    amountUnit: "USD",
    currency: "USD",
    unitMultiplier: 1,
  };
}

// SEC 公告本身就是公开备案，没有需要剥的私有字段，但也不能整块原样透传：
// 只放页面真正会渲染的那几项，并且死守「链接必须是 sec.gov 官方域」——
// 这一栏的全部价值就是用户点进去能自己核对，指向别处就不如不写。
function sanitizeUsFiling(item = {}) {
  const url = String(item.sourceUrl || "");
  return {
    symbol: String(item.symbol || "").toUpperCase(),
    form: String(item.form || ""),
    filingDate: String(item.filingDate || ""),
    labels: (Array.isArray(item.labels) ? item.labels : [])
      .map((label) => String(label))
      .filter(Boolean)
      .slice(0, 3),
    sourceUrl: /^https:\/\/(www\.)?sec\.gov\//.test(url) ? url : "",
  };
}

function sanitizeUsFilings(list) {
  return (Array.isArray(list) ? list : [])
    .map(sanitizeUsFiling)
    .filter((item) => item.symbol && item.filingDate && item.labels.length);
}

function aShareResearchView(item = {}, financials = {}) {
  const hasPriceAndYield = hasNumber(item.currentPrice) && hasNumber(item.currentDividendYield);
  const isBank = isABankItem(item.code, financials);
  const hasCashFlow = isBank
    ? (hasNumber(financials.roe) || hasNumber(financials.netProfit))
    : (hasNumber(financials.operatingCashFlow) && hasNumber(financials.freeCashFlow));
  const state = hasPriceAndYield && hasCashFlow ? "complete" : hasPriceAndYield ? "review" : "limited";
  const labels = { complete: "收息资料齐", review: "现金流待核", limited: "资料偏少" };
  const notes = {
    complete: isBank ? "价格、分红与盈利回报字段较完整（商业银行不适用工业自由现金流口径）。" : "价格、分红与现金流字段较完整。",
    review: "价格和分红已更新，现金流字段仍需核对最新财报。",
    limited: "关键公开资料尚不完整。",
  };
  return { state, label: labels[state], note: notes[state] };
}

function sanitizeAShareQuote(item = {}, financials = {}) {
  const {
    rating,
    buy_zone_low,
    buy_zone_high,
    score,
    strategyAssessment,
    modelEstimate,
    modelValidation,
    currentAdvice,
    recommendPrice,
    buyPrice,
    safeMarginPrice,
    summary,
    fallbackReason,
    ...rest
  } = item;
  const keepFallbackReason = item.dataStatus && item.dataStatus !== "live" && fallbackReason
    ? { fallbackReason }
    : {};
  // 保留经过校验的近 250 个交易日（约 1 年）真实日线收盘序列，四舍五入至两位小数并拒绝无效点。
  const cleanHistory = Array.isArray(item.history)
    ? item.history
      .map((row) => ({
        date: String(row?.date || ""),
        close: hasNumber(row?.close) ? Math.round(Number(row.close) * 100) / 100 : NaN,
      }))
      .filter((row) => /^\d{4}-\d{2}-\d{2}$/.test(row.date) && Number.isFinite(row.close) && row.close > 0)
      .slice(-250)
    : undefined;
  // 买入/推荐/安全边际价来自静态 HTML，不是公告驱动自动化；公开链路一律剥离。
  return {
    ...rest,
    ...keepFallbackReason,
    ...(cleanHistory && cleanHistory.length >= 2 ? { history: cleanHistory } : {}),
    researchView: aShareResearchView(item, financials),
  };
}

function sanitizeAShareFundamental(item = {}) {
  const {
    dividendScore,
    buyZoneLow,
    buyZoneHigh,
    strategyAssessment,
    modelEstimate,
    modelValidation,
    ...rest
  } = item;
  if (isABankItem(item.code, item)) {
    return {
      ...rest,
      operatingCashFlow: null,
      capitalExpenditure: null,
      freeCashFlow: null,
      freeCashFlowMargin: null,
      cashConversion: null,
    };
  }
  return rest;
}

function sanitizePriceRange(range) {
  if (!range || typeof range !== "object") return null;
  if (!hasNumber(range.low) && !hasNumber(range.high)) return null;
  return {
    low: hasNumber(range.low) ? Number(range.low) : null,
    high: hasNumber(range.high) ? Number(range.high) : null,
    currency: range.currency || null,
  };
}

function alignDomesticGoldMeta(goldRest = {}) {
  const domRows = goldRest.history && Array.isArray(goldRest.history.domestic) ? goldRest.history.domestic : null;
  const domMeta = goldRest.historyMeta && goldRest.historyMeta.domestic ? goldRest.historyMeta.domestic : null;
  if (!domRows || domRows.length < 2 || !domMeta || domMeta.symbol !== "Au99.99") return goldRest;
  const valid = domRows.every((row, idx) => (
    row
    && typeof row.date === "string"
    && /^\d{4}-\d{2}-\d{2}$/.test(row.date)
    && hasNumber(row.close)
    && Number(row.close) > 0
    && (idx === 0 || row.date > domRows[idx - 1].date)
  ));
  if (!valid) return goldRest;
  const firstDate = domRows[0].date;
  const lastDate = domRows[domRows.length - 1].date;
  const reqStart = domMeta.requestedStart && domMeta.requestedStart <= firstDate ? domMeta.requestedStart : firstDate;
  const reqEnd = domMeta.requestedEnd && domMeta.requestedEnd >= lastDate ? domMeta.requestedEnd : lastDate;
  return {
    ...goldRest,
    historyMeta: {
      ...(goldRest.historyMeta || {}),
      domestic: {
        ...domMeta,
        sessions: domRows.length,
        firstDate,
        lastDate,
        requestedStart: reqStart,
        requestedEnd: reqEnd,
      },
    },
  };
}

function sanitizeGold(gold = {}) {
  const {
    internalAssessment,
    strategyAssessment,
    modelEstimate,
    modelValidation,
    ...rawGoldRest
  } = gold;
  const goldRest = alignDomesticGoldMeta(rawGoldRest);
  const answer = gold.answer || {};
  const {
    strategyAssessment: _answerStrategy,
    modelEstimate: _answerModel,
    ...answerRest
  } = answer;
  const pricePlan = answer.pricePlan || {};
  const action = String(answer.action || "").trim();
  const conclusion = String(answer.conclusion || "").trim();
  return {
    ...goldRest,
    answer: {
      ...answerRest,
      score: hasNumber(answer.score) ? Number(answer.score) : null,
      grade: answer.grade || null,
      action: action || null,
      conclusion: conclusion || null,
      // 保留 research* 字段兼容旧页面；动作版以 action / pricePlan 为准。
      researchLabel: action || "追踪结论",
      researchConclusion: conclusion || action || "先看价格位置与买卖观察区。",
      reasons: Array.isArray(answer.reasons) ? answer.reasons.slice(0, 3) : [],
      risks: Array.isArray(answer.risks) ? answer.risks.slice(0, 3) : [],
      macroAvailable: answer.macroAvailable !== false,
      pricePlan: {
        status: pricePlan.status || (sanitizePriceRange(pricePlan.internationalWatch) ? "research" : "unavailable"),
        internationalWatch: sanitizePriceRange(pricePlan.internationalWatch),
        internationalUpper: sanitizePriceRange(pricePlan.internationalUpper),
        internationalRisk: sanitizePriceRange(pricePlan.internationalRisk),
        domesticWatch: sanitizePriceRange(pricePlan.domesticWatch),
        domesticUpper: sanitizePriceRange(pricePlan.domesticUpper),
        domesticRisk: sanitizePriceRange(pricePlan.domesticRisk),
      },
    },
  };
}

function sanitizeInvestor(item = {}) {
  const {
    trackingScore,
    trackingSummary,
    strategyAssessment,
    modelEstimate,
    modelValidation,
    ...rest
  } = item;
  // trackingScore/trackingSummary 是望潮对披露质量的公开评分，要展示给用户；
  // 后三个字段是内部模型评估，不对外暴露。
  return { ...rest, trackingScore, trackingSummary };
}

function assertSourceSnapshot(snapshot) {
  const updatedAt = Date.parse(snapshot && snapshot.updatedAt);
  if (!snapshot || !["live", "partial"].includes(snapshot.status) || Number.isNaN(updatedAt) || updatedAt > Date.now() + 5 * 60 * 1000) {
    throw new Error("公开快照状态或更新时间无效");
  }
  if (snapshot.revisionAt != null) {
    const revisionAt = Date.parse(snapshot.revisionAt);
    if (!Number.isFinite(revisionAt) || revisionAt < updatedAt || revisionAt > Date.now() + 5 * 60 * 1000) throw new Error("公开快照内容修订时间无效");
  }
  // 机构持仓阈值留出余量：13F 是季度披露，个别机构延迟很常见，
  // 不该因为少一位就把整份行情（美股、A股、港股、黄金）一起判为不可用。
  // A 股公开契约已统一为 20 只；云端 soft-serve 仍允许短窗缺数，但 ingest 按 20 验收。
  const checks = [
    [snapshot.us && snapshot.us.stocks, 20, "美股行情"],
    [snapshot.us && snapshot.us.fundamentals, 20, "美股财务"],
    [snapshot.aShare && snapshot.aShare.quotes, 20, "A 股行情"],
    [snapshot.aShare && snapshot.aShare.fundamentals, 20, "A 股财务"],
    [snapshot.investors, 6, "机构持仓"],
  ];
  for (const [items, minimum, label] of checks) {
    if (!Array.isArray(items) || items.length < minimum) {
      throw new Error(`${label}数量不足`);
    }
  }
  const hkCount = (snapshot.hk && snapshot.hk.listings ? snapshot.hk.listings.length : 0)
    + (snapshot.hk && snapshot.hk.history ? snapshot.hk.history.length : 0);
  if (hkCount < 5) throw new Error("港股资料数量不足");
  if (!snapshot.gold || !snapshot.gold.quotes || !snapshot.gold.quotes.international || !snapshot.gold.quotes.domestic) {
    throw new Error("黄金双市场资料不完整");
  }
}

function sanitizeGuruQuotes(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const out = {};
  for (const [key, item] of Object.entries(raw)) {
    if (!item || typeof item !== "object") continue;
    const sym = String(item.symbol || key || "").trim().toUpperCase();
    const price = Number(item.price);
    if (!sym || !Number.isFinite(price) || price <= 0) continue;
    const klines = Array.isArray(item.klines)
      ? item.klines
          .filter((bar) => Array.isArray(bar) && bar.length >= 4 && bar.slice(0, 4).every((n) => Number.isFinite(Number(n)) && Number(n) > 0))
          .slice(-45)
      : [];
    const history = Array.isArray(item.history) && item.history.length
      ? item.history.map(Number).filter((v) => Number.isFinite(v) && v > 0).slice(-45)
      : klines.map((bar) => Number(bar[3]));
    const chg = Number(item.changePercent);
    const prev = Number(item.previousClose);
    const hi52 = Number(item.high52w);
    const lo52 = Number(item.low52w);
    out[sym] = {
      symbol: sym,
      name: String(item.name || sym),
      market: String(item.market || "us"),
      currency: String(item.currency || "USD"),
      price,
      ...(Number.isFinite(chg) ? { changePercent: chg } : {}),
      ...(Number.isFinite(prev) && prev > 0 ? { previousClose: prev } : {}),
      ...(Number.isFinite(hi52) && hi52 > 0 ? { high52w: hi52 } : {}),
      ...(Number.isFinite(lo52) && lo52 > 0 ? { low52w: lo52 } : {}),
      asOf: String(item.asOf || ""),
      klines,
      history,
    };
  }
  return Object.keys(out).length ? out : null;
}

function sanitizeSnapshot(snapshot, now = Date.now()) {
  assertSourceSnapshot(snapshot);
  const { degradeStaleActions } = require("./action-freshness");
  const aShareFundamentals = (snapshot.aShare && snapshot.aShare.fundamentals || [])
    .map(sanitizeAShareFundamental);
  const fundamentalsByCode = new Map(aShareFundamentals.map((item) => [item.code, item]));
  const cleanGuruQuotes = sanitizeGuruQuotes(snapshot.guruQuotes);
  const sanitized = {
    status: snapshot.status,
    sources: Array.isArray(snapshot.sources) ? snapshot.sources.map(({ id, name, url, ok, advisory, error }) => ({ id, name, url, ok, advisory, error })) : [],
    ...(snapshot.actionsFresh === false ? { actionsFresh: false, actionDegradeReason: snapshot.actionDegradeReason } : {}),
    updatedAt: snapshot.updatedAt,
    ...(snapshot.revisionAt ? { revisionAt: snapshot.revisionAt } : {}),
    us: {
      stocks: (snapshot.us && snapshot.us.stocks || []).map(sanitizeUSStock),
      fundamentals: (snapshot.us && snapshot.us.fundamentals || []).map(sanitizeUSFundamental),
      filings: sanitizeUsFilings(snapshot.us && snapshot.us.filings),
      eventFacts: sanitizeEventFacts(snapshot.us?.eventFacts),
      filingCoverage: snapshot.us?.filingCoverage && typeof snapshot.us.filingCoverage === "object" ? snapshot.us.filingCoverage : {},
      ...(Array.isArray(snapshot.us?.sleeveQuotes) ? { sleeveQuotes: snapshot.us.sleeveQuotes } : {}),
    },
    hk: {
      listings: (snapshot.hk && snapshot.hk.listings || []).map(sanitizeHKListing),
      history: (snapshot.hk && snapshot.hk.history || []).slice(0, 120).map(sanitizeHKHistory),
      ...(sanitizeHKPipeline(snapshot.hk && snapshot.hk.pipeline) ? { pipeline: sanitizeHKPipeline(snapshot.hk.pipeline) } : {}),
    },
    aShare: {
      ...(snapshot.aShare || {}),
      quotes: (snapshot.aShare && snapshot.aShare.quotes || [])
        .map((item) => sanitizeAShareQuote(item, fundamentalsByCode.get(item.code))),
      fundamentals: aShareFundamentals,
    },
    gold: sanitizeGold(snapshot.gold),
    investors: (snapshot.investors || []).map(sanitizeInvestor),
    ...(cleanGuruQuotes ? { guruQuotes: cleanGuruQuotes } : {}),
    ...(snapshot.globalMarkets && typeof snapshot.globalMarkets === "object" ? { globalMarkets: snapshot.globalMarkets } : {}),
  };
  return degradeStaleActions(sanitized, now);
}

module.exports = { assertSourceSnapshot, sanitizeSnapshot, sanitizeGuruQuotes, isABankItem, cleanUsGrossMargin, alignDomesticGoldMeta };
