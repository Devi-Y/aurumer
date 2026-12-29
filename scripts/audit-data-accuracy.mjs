#!/usr/bin/env node
/**
 * 望岳公开镜像 — 永久数据准确性与跨页一致性自动化复核门禁
 * 任一项不达标即输出精确 [文件/字段] 诊断并以非零状态码退出。
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const miniDir = path.join(rootDir, "miniprogram");

const failures = [];
let checkCount = 0;

function check(condition, message) {
  checkCount += 1;
  if (!condition) {
    failures.push(message);
  }
  return Boolean(condition);
}

function checkEqual(actual, expected, message) {
  checkCount += 1;
  if (actual !== expected) {
    failures.push(`${message} (期望: ${JSON.stringify(expected)}, 实际: ${JSON.stringify(actual)})`);
    return false;
  }
  return true;
}

function checkNotEqual(actual, unexpected, message) {
  checkCount += 1;
  if (actual === unexpected) {
    failures.push(`${message} (不允许为: ${JSON.stringify(unexpected)})`);
    return false;
  }
  return true;
}

function loadFresh(absPath) {
  delete require.cache[require.resolve(absPath)];
  return require(absPath);
}

function normalizeHkCode(code) {
  const raw = String(code || "").trim().toUpperCase().replace(/^HK-HISTORY-/i, "").replace(/\.HK$/i, "");
  const digits = raw.replace(/\D/g, "");
  return digits ? digits.padStart(5, "0") : raw;
}

function normalizeACode(code) {
  return String(code || "").trim().toUpperCase().replace(/\.(SH|SZ|BJ)$/i, "");
}

function isSettledHkHistory(entry) {
  if (!entry || typeof entry !== "object") return false;
  if (entry.historicalReview && entry.historicalReview.firstDayChange != null && Number.isFinite(Number(entry.historicalReview.firstDayChange))) {
    return true;
  }
  if (entry.firstDayClose != null && Number.isFinite(Number(entry.firstDayClose))) return true;
  if (entry.firstDayClosePrice != null && Number.isFinite(Number(entry.firstDayClosePrice))) return true;
  if (entry.firstDayChange != null && Number.isFinite(Number(entry.firstDayChange))) return true;
  if (entry.listingStatus === "ended" && entry.historical === true) return true;
  return false;
}

function classifyGoldActionFamily(text) {
  const s = String(text || "").trim();
  if (!s) return null;
  if (/分批买|分批吸|低吸买|逢低买|建议买|可分批买|买入区|偏便宜/.test(s)) return "buy";
  if (/分批止盈|建议止盈|分批卖|偏贵|偏高|减仓|止盈区/.test(s)) return "sell";
  if (/等待更好价格|持有观察|小步观察|先看企稳|继续观察|暂缓|观望|价格适中|对照高低/.test(s)) return "wait";
  return null;
}

const snapshot = JSON.parse(fs.readFileSync(path.join(rootDir, "data", "live-snapshot.json"), "utf8"));
const bundledSnapshot = loadFresh(path.join(miniDir, "data", "live-snapshot.js"));
const homeBoot = loadFresh(path.join(miniDir, "data", "home-boot.js"));
const metaShard = loadFresh(path.join(miniDir, "data", "shards", "meta.js"));
const hkShard = loadFresh(path.join(miniDir, "data", "shards", "hk.js"));
const usShard = loadFresh(path.join(miniDir, "data", "shards", "us.js"));
const aShard = loadFresh(path.join(miniDir, "data", "shards", "a.js"));
const goldShard = loadFresh(path.join(miniDir, "data", "shards", "gold.js"));
const guruShard = loadFresh(path.join(miniDir, "data", "shards", "guru.js"));

const { sanitizeSnapshot } = loadFresh(path.join(rootDir, "cloudfunctions", "aurum-data", "sanitize.js"));
const { getHistoricalDividendYield } = loadFresh(path.join(miniDir, "utils", "historical-dividend-yield.js"));
const { yieldImpliedPlan, US_NO_GROSS_MARGIN, US_BANK_SYMBOLS, A_BANK_CODES, isABankCode, cleanUsGrossMargin } = loadFresh(
  path.join(miniDir, "utils", "market-lenses.js"),
);
const { allItems, findItem, usPoolItems, usSleeveItems } = loadFresh(path.join(miniDir, "utils", "answers.js"));
const { scoreForItem } = loadFresh(path.join(miniDir, "utils", "strategy-score.js"));
const { buildStrategySignal } = loadFresh(path.join(miniDir, "utils", "strategy-signals.js"));
const { domesticGoldClose, historicalGoldSeries } = loadFresh(path.join(miniDir, "utils", "gold-series.js"));
const { goldParity } = loadFresh(path.join(miniDir, "utils", "gold-parity.js"));
const { buildGuruOverlapRows } = loadFresh(path.join(miniDir, "utils", "guru-overlap.js"));
const { buildGuruTrend } = loadFresh(path.join(miniDir, "utils", "guru-trend.js"));
const { formatFilingLine } = loadFresh(path.join(miniDir, "utils", "us-filings.js"));

const POISON_RE = /(?:^|[^a-zA-Z])(undefined|NaN|Infinity)(?:$|[^a-zA-Z])/;
const DUP_DAY_RE = /(\b\d{2}-\d{2})、\1\b/;
const NUMERIC_DOT_GARBLE_RE = /^[\d.\s+%()/-]+$/;

function scanPoisonStrings(node, trail = "root") {
  if (node == null) return;
  if (typeof node === "string") {
    if (node.startsWith("data:image/")) return;
    check(!POISON_RE.test(node), `[poison] 渲染文本出现非法字面量 (${trail}): ${node}`);
    check(!/\bnull\b/.test(node), `[poison] 渲染文本出现裸 null (${trail}): ${node}`);
    check(!DUP_DAY_RE.test(node), `[poison] 渲染文本出现同日重复日期 (${trail}): ${node}`);
    return;
  }
  if (typeof node === "number") {
    check(Number.isFinite(node), `[poison] 渲染数值出现非有限数 (${trail}): ${node}`);
    return;
  }
  if (Array.isArray(node)) {
    node.forEach((child, idx) => scanPoisonStrings(child, `${trail}[${idx}]`));
    return;
  }
  if (typeof node === "object") {
    for (const [k, v] of Object.entries(node)) {
      if (k === "raw") continue;
      scanPoisonStrings(v, `${trail}.${k}`);
    }
  }
}

globalThis.wx = {
  getStorageSync: () => null,
  setStorageSync: () => {},
  removeStorageSync: () => {},
  getStorageInfoSync: () => ({ keys: [], currentSize: 0, limitSize: 10240 }),
  nextTick: (fn) => fn(),
  setNavigationBarTitle: () => {},
  stopPullDownRefresh: () => {},
  pageScrollTo: () => {},
  showToast: () => {},
  showModal: () => {},
  setClipboardData: () => {},
  navigateTo: () => {},
  redirectTo: () => {},
  switchTab: () => {},
  reLaunch: () => {},
  createSelectorQuery: () => ({
    in: () => ({ select: () => ({ fields: () => ({ exec: () => {} }), boundingClientRect: () => ({ exec: () => {} }) }) }),
  }),
  getWindowInfo: () => ({ pixelRatio: 2, windowWidth: 390, windowHeight: 844, screenWidth: 390, screenHeight: 844 }),
  getDeviceInfo: () => ({ platform: "devtools", system: "iOS 17.0" }),
  getAppBaseInfo: () => ({ SDKVersion: "3.7.0" }),
  getSystemInfoSync: () => ({ platform: "devtools", system: "iOS 17.0", windowWidth: 390, windowHeight: 844, pixelRatio: 2 }),
  env: { USER_DATA_PATH: "/tmp" },
};
globalThis.getApp = () => ({ globalData: {} });

function loadPageFactory(pageRelPath) {
  let capturedConfig = null;
  const prevPage = globalThis.Page;
  globalThis.Page = (cfg) => { capturedConfig = cfg; };
  try {
    const abs = path.join(miniDir, pageRelPath);
    delete require.cache[require.resolve(abs)];
    require(abs);
  } finally {
    globalThis.Page = prevPage;
  }
  check(Boolean(capturedConfig), `[${pageRelPath}] 未能加载页面配置`);
  return capturedConfig;
}

function instantiatePage(config) {
  const instance = Object.create(config);
  instance.data = JSON.parse(JSON.stringify(config.data || {}));
  instance.setData = function setData(patch, cb) {
    Object.assign(this.data, patch);
    if (typeof cb === "function") cb();
  };
  return instance;
}

// =========================================================================
// 1. Sanitize & bundled shard / home-boot structural consistency
// =========================================================================
const cleanSnap = sanitizeSnapshot(snapshot, Date.parse(snapshot.updatedAt) + 60_000);
checkEqual(
  bundledSnapshot.updatedAt,
  snapshot.updatedAt,
  "[miniprogram/data/live-snapshot.js] updatedAt 必须与 data/live-snapshot.json 同步",
);
checkEqual(
  metaShard.updatedAt,
  snapshot.updatedAt,
  "[miniprogram/data/shards/meta.js] updatedAt 必须与 data/live-snapshot.json 同步",
);
checkEqual(
  homeBoot.updatedAt,
  snapshot.updatedAt,
  "[miniprogram/data/home-boot.js] updatedAt 必须与 data/live-snapshot.json 同步",
);
check(Boolean(metaShard.status && metaShard.shardCounts), "[miniprogram/data/shards/meta.js] 缺少 status 或 shardCounts");
check(Boolean(homeBoot.subs && typeof homeBoot.subs === "object"), "[miniprogram/data/home-boot.js] 缺少 subs 摘要");

// =========================================================================
// 2. Bundled Shards Strict Gate (a, b, c, d)
// =========================================================================

// (a) All 3 A-share dividend ETFs (515180, 512890, 510880) in shards/a.js & cleanSnap
const REQUIRED_A_ETFS = ["515180", "512890", "510880"];
for (const [label, fundsList] of [
  ["miniprogram/data/shards/a.js", aShard?.aShare?.funds || []],
  ["sanitized-snapshot", cleanSnap?.aShare?.funds || []],
]) {
  for (const code of REQUIRED_A_ETFS) {
    const fund = fundsList.find((f) => normalizeACode(f.code || f.id) === code);
    check(Boolean(fund), `[${label}] aShare.funds 缺少红利ETF ${code}`);
    if (!fund) continue;
    check(
      Number.isFinite(Number(fund.dividendYield)) && Number(fund.dividendYield) > 0,
      `[${label}] aShare.funds[${code}].dividendYield 必须 > 0 (实际: ${JSON.stringify(fund.dividendYield)})`,
    );
    check(
      Number.isFinite(Number(fund.annualDividend)) && Number(fund.annualDividend) > 0,
      `[${label}] aShare.funds[${code}].annualDividend 必须 > 0 (实际: ${JSON.stringify(fund.annualDividend)})`,
    );
    check(
      Array.isArray(fund.klines) && fund.klines.length > 0,
      `[${label}] aShare.funds[${code}].klines 不得为空 (实际长度: ${Array.isArray(fund.klines) ? fund.klines.length : "非数组"})`,
    );
  }
}

// (b) All 30 US stocks have pricePlan, pe, drawdown52w; 0 bank stocks in aShare.fundamentals have non-null freeCashFlowMargin or capitalExpenditure
for (const [label, usObj] of [
  ["miniprogram/data/shards/us.js", usShard?.us || {}],
  ["sanitized-snapshot", cleanSnap?.us || {}],
]) {
  const stocks = usObj.stocks || [];
  const fundMap = new Map((usObj.fundamentals || []).map((f) => [f.symbol, f]));
  checkEqual(stocks.length, 30, `[${label}] us.stocks 必须完整包含 30 只美股标的`);
  for (const s of stocks) {
    const sym = s.symbol;
    const f = fundMap.get(sym);
    check(Boolean(s.pricePlan), `[${label}] us.stocks[${sym}].pricePlan 缺失`);
    if (s.pricePlan) {
      check(
        Number(s.pricePlan.stop) > 0 &&
          Number(s.pricePlan.stop) < Number(s.pricePlan.buy) &&
          Array.isArray(s.pricePlan.sell) &&
          Number(s.pricePlan.buy) < Number(s.pricePlan.sell[0]),
        `[${label}] us.stocks[${sym}].pricePlan 顺序非法 (stop=${s.pricePlan.stop}, buy=${s.pricePlan.buy}, sell[0]=${s.pricePlan.sell?.[0]})`,
      );
    }
    check(
      s.drawdown52w !== undefined && s.drawdown52w !== null && Number.isFinite(Number(s.drawdown52w)),
      `[${label}] us.stocks[${sym}].drawdown52w 缺失或非有限数 (实际: ${JSON.stringify(s.drawdown52w)})`,
    );
    const peRaw = s.pe !== undefined && s.pe !== null ? s.pe : f?.pe;
    const hasPeKey = ("pe" in s) || (Boolean(f) && ("pe" in f));
    const isProfitable = !f || f.netIncome == null || Number(f.netIncome) > 0;
    check(hasPeKey, `[${label}] us.stocks[${sym}] 及其 fundamentals 均缺少 pe 字段`);
    if (peRaw !== undefined && peRaw !== null) {
      check(
        Number.isFinite(Number(peRaw)),
        `[${label}] us.stocks[${sym}].pe 非有限数 (实际: ${JSON.stringify(peRaw)})`,
      );
    } else if (isProfitable) {
      check(false, `[${label}] us.stocks[${sym}] 盈利公司 pe 不得为空 (netIncome=${f?.netIncome}, pe=${JSON.stringify(peRaw)})`);
    }
  }
}

for (const [label, aFundamentals] of [
  ["miniprogram/data/shards/a.js", aShard?.aShare?.fundamentals || []],
  ["sanitized-snapshot", cleanSnap?.aShare?.fundamentals || []],
]) {
  for (const f of aFundamentals) {
    const code = f.code || f.symbol;
    if (!isABankCode(code)) continue;
    check(
      f.freeCashFlowMargin == null,
      `[${label}] 商业银行 aShare.fundamentals[${code}].freeCashFlowMargin 必须为 null (实际: ${JSON.stringify(f.freeCashFlowMargin)})`,
    );
    check(
      f.capitalExpenditure == null,
      `[${label}] 商业银行 aShare.fundamentals[${code}].capitalExpenditure 必须为 null (实际: ${JSON.stringify(f.capitalExpenditure)})`,
    );
    check(
      f.freeCashFlow == null && f.cashConversion == null && f.operatingCashFlow == null,
      `[${label}] 商业银行 aShare.fundamentals[${code}] 不得展示失真的工业自由现金流/现金利润比/经营现金流`,
    );
  }
}

// (c) globalMarkets.indices has spx, ixic, dji, vix, us10y; gold.quotes has domestic, international, silver, etf518880
const REQUIRED_GLOBAL_INDICES = ["spx", "ixic", "dji", "vix", "us10y"];
const usGlobalIndices = usShard?.globalMarkets?.indices || {};
for (const key of REQUIRED_GLOBAL_INDICES) {
  const entry = usGlobalIndices[key];
  const val = entry && (entry.price ?? entry.value ?? entry.close ?? entry.last);
  check(
    Boolean(entry) && val !== undefined && val !== null && Number.isFinite(Number(val)),
    `[miniprogram/data/shards/us.js] globalMarkets.indices.${key} 缺失或缺少有效数值 (实际: ${JSON.stringify(entry)})`,
  );
}

const REQUIRED_GOLD_QUOTES = ["domestic", "international", "silver", "etf518880"];
for (const [label, gQuotes] of [
  ["miniprogram/data/shards/gold.js", goldShard?.gold?.quotes || {}],
  ["sanitized-snapshot", cleanSnap?.gold?.quotes || {}],
]) {
  for (const key of REQUIRED_GOLD_QUOTES) {
    const q = gQuotes[key];
    const price = q && (q.price ?? q.close ?? q.last ?? q.value);
    check(
      Boolean(q) && Number.isFinite(Number(price)) && Number(price) > 0,
      `[${label}] gold.quotes.${key} 缺失或缺少有效正价格 (实际: ${JSON.stringify(q)})`,
    );
  }
}

// (d) 15/15 gurus have holdings.length >= 4, 0 pure numeric-dot tickers, and 3 A-share funds have portfolioValue > 0
const A_SHARE_GURU_IDS = ["chinaamc-largecap", "fullgoal-tianhui", "xq-herun"];
for (const [label, investors] of [
  ["miniprogram/data/shards/guru.js", guruShard?.investors || []],
  ["sanitized-snapshot", cleanSnap?.investors || []],
]) {
  checkEqual(investors.length, 15, `[${label}] investors 必须完整覆盖 15 家代表性机构`);
  for (const inv of investors) {
    const holdings = inv.holdings || [];
    check(
      Array.isArray(holdings) && holdings.length >= 4,
      `[${label}] investors[${inv.id}].holdings 长度必须 >= 4 (实际: ${holdings.length})`,
    );
    for (const h of holdings) {
      const ticker = String(h.ticker || "").trim();
      const issuer = String(h.issuer || h.name || "").trim();
      check(
        Boolean(ticker) && !NUMERIC_DOT_GARBLE_RE.test(ticker),
        `[${label}] investors[${inv.id}] 持仓 ticker 出现空值或纯数字点号乱码: ${JSON.stringify(h.ticker)}`,
      );
      if (issuer) {
        check(
          !NUMERIC_DOT_GARBLE_RE.test(issuer),
          `[${label}] investors[${inv.id}] 持仓名称出现纯数字点号乱码: ${JSON.stringify(issuer)}`,
        );
      }
    }
  }
  for (const aid of A_SHARE_GURU_IDS) {
    const inv = investors.find((x) => x.id === aid);
    check(Boolean(inv), `[${label}] investors 缺少 A股明星基金 ${aid}`);
    if (inv) {
      check(
        Number.isFinite(Number(inv.portfolioValue)) && Number(inv.portfolioValue) > 0,
        `[${label}] A股基金 investors[${aid}].portfolioValue 必须 > 0 (实际: ${JSON.stringify(inv.portfolioValue)})`,
      );
    }
  }
}

// (e) guruQuotes >= 10 live blue-chips & hk.history K-line coverage >= 90/106
for (const [label, gQuotes] of [
  ["data/live-snapshot.json", snapshot?.guruQuotes || {}],
  ["miniprogram/data/shards/guru.js", guruShard?.guruQuotes || {}],
]) {
  const entries = Object.entries(gQuotes || {});
  const liveEntries = entries.filter(([, q]) => q && Number.isFinite(Number(q.price)) && Number(q.price) > 0);
  check(
    liveEntries.length >= 10,
    `[${label}] guruQuotes 实时蓝筹行情必须 >= 10 只 (实际有效: ${liveEntries.length}/${entries.length})`,
  );
  for (const [sym, q] of liveEntries) {
    check(
      Array.isArray(q.klines) && q.klines.length > 0,
      `[${label}] guruQuotes[${sym}].klines 不得为空`,
    );
  }
}

for (const [label, hkHist] of [
  ["data/live-snapshot.json", snapshot?.hk?.history || []],
  ["miniprogram/data/shards/hk.js", hkShard?.hk?.history || []],
]) {
  const withKlines = hkHist.filter((h) => Array.isArray(h.klines) && h.klines.length > 0).length;
  check(
    hkHist.length >= 100 && withKlines >= 90,
    `[${label}] hk.history K 线覆盖率必须 >= 90/106 (实际: ${withKlines}/${hkHist.length})`,
  );
}

// =========================================================================
// 3. A-Share 20-stock accuracy & yieldImpliedPlan math
// =========================================================================
const aFundMap = new Map((snapshot.aShare?.fundamentals || []).map((f) => [f.code, f]));
checkEqual(snapshot.aShare.quotes.length, 20, "[data/live-snapshot.json] aShare.quotes 应完整包含 20 只股票");
for (const q of snapshot.aShare.quotes) {
  const f = aFundMap.get(q.code);
  check(Boolean(f), `[data/live-snapshot.json] A股 ${q.code} 缺少对应财务分红记录`);
  if (!f) continue;
  const hy = getHistoricalDividendYield({ ...q, financials: f });
  check(Boolean(hy && hy.dividendPerShare > 0 && hy.yieldPercent > 0), `[aShare:${q.code}] 无法算出已核验历史股息率`);
  if (hy) {
    check(
      Math.abs(Number(q.currentDividendYield) - hy.yieldPercent) <= 0.06,
      `[aShare:${q.code}] 快照股息率 (${q.currentDividendYield}%) 与真实分红折算 (${hy.yieldPercent.toFixed(2)}%) 偏离过大`,
    );
  }
  const freshRaw = {
    ...q,
    financials: f,
    historicalDividendYield: hy,
    priceAsOf: new Date().toISOString().slice(0, 10),
  };
  const plan = yieldImpliedPlan(freshRaw);
  check(Boolean(plan), `[aShare:${q.code}] 在新鲜行情下应生成有效分红回推区间`);
  if (plan && hy) {
    check(plan.addPrice > 0 && plan.trimPrice > plan.addPrice, `[aShare:${q.code}] 参考低位价 (${plan.addPrice}) 必须低于高位价 (${plan.trimPrice})`);
    check(Math.abs(plan.dps - hy.dividendPerShare) < 1e-6, `[aShare:${q.code}] 回推区间每股分红必须等于真实已实施分红`);
    const expectedZone = plan.price <= plan.addPrice ? "add" : (plan.price >= plan.trimPrice ? "trim" : "hold");
    checkEqual(plan.zone, expectedZone, `[aShare:${q.code}] 区间状态与现价位置不一致`);
  }
  const sig = buildStrategySignal({ market: "a", id: q.code, raw: freshRaw });
  scanPoisonStrings(sig, `aShareSignal(${q.code})`);
}
for (const fund of snapshot.aShare.funds || []) {
  if (fund.dataStatus === "live") {
    check(!fund.fallbackReason, `[aShare.funds:${fund.code}] 状态为 live 时不应残留旧 fallbackReason`);
  }
}

// =========================================================================
// 4. US financial gross-margin guard, sleeve benchmarks & filings dedup
// =========================================================================
for (const f of snapshot.us.fundamentals) {
  if (US_NO_GROSS_MARGIN.has(f.symbol)) {
    checkEqual(f.grossMargin, null, `[us.fundamentals:${f.symbol}] 金融/支付/保险标的不得展示失真或不可比毛利率`);
    checkEqual(cleanUsGrossMargin(f.symbol, 82.7), null, `cleanUsGrossMargin(${f.symbol}, 82.7) 必须返回 null`);
  }
  if (US_BANK_SYMBOLS.has(f.symbol)) {
    checkEqual(f.operatingCashFlow, null, `[us.fundamentals:${f.symbol}] 商业银行不得展示存贷款口径的经营现金流`);
  }
  if (f.symbol === "BRK.B") {
    check(f.targetPrice == null || Number(f.targetPrice) < 5000, "[us.fundamentals:BRK.B] 不得混入 BRK.A 的数十万美元目标价");
  }
}
const sleeveFile = JSON.parse(fs.readFileSync(path.join(rootDir, "data", "sleeve-quotes.json"), "utf8"));
checkEqual((sleeveFile.quotes || []).length, 6, "[data/sleeve-quotes.json] 美股核心指数与收息 ETF 基准应完整包含 6 只标的");
for (const sym of ["VOO", "QQQ", "SCHD", "JEPQ", "O", "SGOV"]) {
  const hit = (sleeveFile.quotes || []).find((x) => x.symbol === sym);
  check(Boolean(hit && Number(hit.price) > 0), `[data/sleeve-quotes.json] 美股基准 ETF ${sym} 价格缺失或无效`);
}
for (const s of cleanSnap.us.stocks) {
  check(Number(s.price) > 0, `[cleanSnap.us:${s.symbol}] 价格无效`);
}
const dupFilingText = formatFilingLine([
  { filingDate: "2026-11-25", form: "6-K", labels: ["境外发行人公告"] },
  { filingDate: "2026-11-25", form: "6-K", labels: ["境外发行人公告"] },
], 3);
checkEqual(dupFilingText, "11-25 境外发行人公告", "[utils/us-filings.js] 同日多份同类 SEC 公告日期必须去重");

// =========================================================================
// 5. HK IPO entryFee math, cornerstone noise guard & home-boot settled exclusion
// =========================================================================
const HK_NOISE_RE = /(?:^(?:禁售期|国际财务报告准则|国际会计准则理事会|补充协议|配发结果公告|历史财务资料|以公允价值计量.*)$|预期信贷亏损|增值税|企业所得税|外商投资企业|中国结算)/u;
for (const l of [...(snapshot.hk.listings || []), ...(snapshot.hk.history || [])]) {
  for (const cs of l.cornerstoneInvestors || []) {
    check(!HK_NOISE_RE.test(String(cs).trim()), `[hk:${l.code}] 基石投资者混入会计/结算/法律噪声词: ${cs}`);
  }
}
for (const l of snapshot.hk.listings || []) {
  const lotNum = Number(String(l.boardLot || "").replace(/,/g, "").trim());
  const hiPrice = Number(l.priceHigh || String(l.offerPrice || "").match(/(\d+(?:\.\d+)?)/)?.[1]);
  if (Number.isFinite(lotNum) && lotNum > 0 && Number.isFinite(hiPrice) && hiPrice > 0 && Number.isFinite(Number(l.entryFee))) {
    const expectedFee = hiPrice * lotNum * 1.010085;
    check(
      Math.abs(Number(l.entryFee) - expectedFee) <= 2.5,
      `[hk.listings:${l.code}] 一手入场费 (${l.entryFee}) 与公式复算 (${expectedFee.toFixed(2)}) 偏差过大`,
    );
  }
}

// Home home-boot.js pending HK IPO count MUST exclude settled IPOs already in hk.history with first-day close
{
  const hkHist = hkShard?.hk?.history || [];
  const hkListings = hkShard?.hk?.listings || [];
  const settledCodes = new Set(hkHist.filter(isSettledHkHistory).map((h) => normalizeHkCode(h.code || h.stockCode || h.id)));
  const unsettledListings = hkListings.filter((l) => !settledCodes.has(normalizeHkCode(l.code || l.rawCode || l.stockCode || l.id)));
  const settledOverlap = hkListings.filter((l) => settledCodes.has(normalizeHkCode(l.code || l.rawCode || l.stockCode || l.id)));

  if (Array.isArray(homeBoot.hkDates)) {
    check(
      homeBoot.hkDates.length <= unsettledListings.length,
      `[miniprogram/data/home-boot.js] hkDates 数量 (${homeBoot.hkDates.length}) 未剔除已在 hk.history 首日结算的新股 (未结算仅 ${unsettledListings.length} 只; 已结算重叠: ${settledOverlap.map((x) => x.code).join(",")})`,
    );
  }
  const hkSubStr = String(homeBoot?.subs?.hk || "");
  const countMatch = hkSubStr.match(/(\d+)\s*只/);
  if (countMatch) {
    const bootCount = Number(countMatch[1]);
    check(
      bootCount <= unsettledListings.length,
      `[miniprogram/data/home-boot.js] subs.hk ("${hkSubStr}") 计入了已在 hk.history 首日结算的港股新股 (未结算应 <= ${unsettledListings.length} 只; 已结算重叠: ${settledOverlap.map((x) => x.code).join(",")})`,
    );
  }
}

// =========================================================================
// 6. Gold domestic metadata sync, parity formula & score consistency
// =========================================================================
const domSeries = historicalGoldSeries(snapshot, "domestic");
checkEqual(
  domSeries.rows.length,
  snapshot.gold.history.domestic.length,
  "[utils/gold-series.js] 上金所国内金序列长度必须与 historyMeta.domestic 对齐",
);
const domClose = domesticGoldClose(snapshot);
check(
  Boolean(domClose && domClose.asOf === snapshot.gold.quotes.domestic.asOf),
  "[utils/gold-series.js] 黄金页国内金收盘日期必须与快照最新上金所日期一致",
);
const goldTrack = findItem(snapshot, "gold", "track");
if (goldTrack) {
  checkEqual(
    scoreForItem(goldTrack).score,
    Math.round(Number(snapshot.gold.answer.score)),
    "[utils/strategy-score.js] 黄金观察分不得重复叠加半年分位加减分",
  );
}
const parity = goldParity({ quotes: { ...snapshot.gold.quotes, domestic: domClose } });
check(
  Boolean(parity && Number.isFinite(parity.parity) && Math.abs(parity.premium) < 15),
  "[utils/gold-parity.js] 国内外金价折算克价与折溢价应在合理范围",
);

// =========================================================================
// 7. Smart Money cross-market overlap, report labels & option swap direction
// =========================================================================
const overlaps = buildGuruOverlapRows(snapshot);
const overlapNames = new Set(overlaps.map((r) => r.name));
for (const expectedName of ["腾讯控股", "阿里巴巴", "台积电", "谷歌"]) {
  check(overlapNames.has(expectedName), `[utils/guru-overlap.js] 跨市场机构共同重仓应正确识别并聚合「${expectedName}」`);
}
for (const row of overlaps) {
  const holderIds = row.holders.map((h) => h.id);
  checkEqual(new Set(holderIds).size, holderIds.length, `[utils/guru-overlap.js] 共同重仓标的 ${row.name} 不得将同一家机构重复计数`);
}
const trend = buildGuruTrend(snapshot);
for (const cutRow of [...trend.cuts, ...trend.split]) {
  for (const cutter of cutRow.cutters) {
    if (cutter.type === "exit") {
      const inv = snapshot.investors.find((i) => i.id === cutter.id);
      const stillLong = (inv?.holdings || []).some(
        (h) => String(h.ticker || "").trim().toUpperCase() === cutRow.symbol && String(h.putCall || "").toLowerCase() !== "put",
      );
      check(!stillLong, `[utils/guru-trend.js] 机构 ${cutter.id} 仍持有 ${cutRow.symbol} 正股或看涨期权，不得误标为清仓退出`);
    }
  }
}
for (const guruItem of allItems(snapshot, "guru")) {
  scanPoisonStrings(guruItem, `guruItem(${guruItem.id})`);
  if (guruItem.group !== "overlap" && !guruItem.raw?.isLive) {
    for (const h of guruItem.raw?.holdings || []) {
      checkNotEqual(h.changeLabel, "变化待核验", `[guru:${guruItem.id}] 非13F定期报告组合不应把正常披露显示为「变化待核验」`);
    }
    const repDate = String(guruItem.raw?.reportDate || "");
    const srcName = String(guruItem.raw?.profile?.sourceName || "");
    if (/-09-30$/.test(repDate)) {
      check(!srcName.includes("一季报"), `[guru:${guruItem.id}] 报告期为 ${repDate}，来源名称不得写死「一季报」`);
    }
  }
}

// =========================================================================
// 8. Cross-Page Rendering & Consistency Checks (Section + Detail + Answers)
// =========================================================================
const sectionConfig = loadPageFactory("pages/section/index.js");
const detailConfig = loadPageFactory("pages/detail/index.js");

// Pre-compute expensive US stocks matching guardrail: pe > 32 && drawdown52w > -8 && price > ma200
const usFundLookup = new Map((usShard?.us?.fundamentals || snapshot.us.fundamentals || []).map((f) => [f.symbol, f]));
const usExpensiveGuardSymbols = new Map();
for (const s of usShard?.us?.stocks || snapshot.us.stocks || []) {
  const f = usFundLookup.get(s.symbol) || {};
  const pe = Number(s.pe ?? f.pe);
  const dd = Number(s.drawdown52w);
  const price = Number(s.price);
  const ma200 = Number(s.ma200);
  if (Number.isFinite(pe) && Number.isFinite(dd) && Number.isFinite(price) && Number.isFinite(ma200)) {
    if (pe > 32 && dd > -8 && price > ma200) {
      usExpensiveGuardSymbols.set(s.symbol, { pe, dd, price, ma200 });
    }
  }
}

// Check answers.js pure logic against US expensive guardrail
for (const item of usPoolItems(snapshot)) {
  const guard = usExpensiveGuardSymbols.get(item.id);
  if (!guard) continue;
  const labelText = [item.badge, item.action, item.label].filter(Boolean).join(" ");
  check(
    !labelText.includes("偏便宜"),
    `[miniprogram/utils/answers.js] 高估高位美股 ${item.id} (PE=${guard.pe}, DD52w=${guard.dd}%, P=${guard.price}>MA200=${guard.ma200}) 不得标为「偏便宜」: ${labelText}`,
  );
}

let goldBoardSnapshot = null;

for (const market of ["hk", "us", "a", "gold", "guru"]) {
  const page = instantiatePage(sectionConfig);
  page.onLoad({ market });
  scanPoisonStrings(page.data, `section(${market})`);
  const textDump = JSON.stringify(page.data);
  check(!textDump.includes("伦敦现货") && !textDump.includes("伦敦金"), `[section:${market}] 不得将纽约期金误标为伦敦金`);
  check(!textDump.includes("回本年数") && !textDump.includes("回本约"), `[section:${market}] 不得将市盈率误标为回本年数`);

  if (market === "hk") {
    // Zero "中签价" in HK section UI across all tabs
    check(!textDump.includes("中签价"), "[pages/section/index.js] HK栏目默认页不得出现「中签价」");
    for (const subId of ["exit", "sponsors"]) {
      if (typeof page.switchHkSubTab === "function") {
        page.switchHkSubTab({ currentTarget: { dataset: { id: subId } } });
        const subDump = JSON.stringify(page.data);
        check(!subDump.includes("中签价"), `[pages/section/index.js] HK栏目 ${subId} 子页不得出现「中签价」`);
        scanPoisonStrings(page.data, `section(hk:${subId})`);
      }
    }
    if (typeof page.switchHkSubTab === "function") {
      page.switchHkSubTab({ currentTarget: { dataset: { id: "apply" } } });
    }
    const todayIso = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
    const renderedHkRows = page.data.hkApplyShown || page.data.hkApplyList || [];
    const realOpen = renderedHkRows.filter((r) => !r.closed && r.deadlineOffset != null && r.deadlineOffset >= 0);
    if (realOpen.length && String(page.data.sectionAnswerBar || "").includes("招股中")) {
      check(
        page.data.sectionAnswerBar.includes(`招股中 ${realOpen.length} 只`),
        `[section:hk] 结论条在招只数必须精确等于实际未截止只数 (${realOpen.length})，实际: ${page.data.sectionAnswerBar}`,
      );
    }
    for (const row of renderedHkRows) {
      const rawListing = (snapshot.hk.listings || []).find((l) => String(l.code || "").replace(/\.HK$/i, "") === String(row.id));
      if (rawListing?.listingDate && rawListing.listingDate < todayIso && row.scheduleLine) {
        check(!row.scheduleLine.includes("预计上市"), `[section:hk] 已过原定上市日的 ${row.code} 不得继续显示「预计上市」: ${row.scheduleLine}`);
      }
    }
  }

  if (market === "a") {
    if (typeof page.switchASubTab === "function") {
      page.switchASubTab({ currentTarget: { dataset: { id: "calendar" } } });
      scanPoisonStrings(page.data, "section(a:calendar)");
      for (const m of page.data.aCalendarMonths || []) {
        if (m.count > 0 && typeof page.selectACalendarMonth === "function") {
          page.selectACalendarMonth({ currentTarget: { dataset: { month: m.month } } });
          for (const r of page.data.aCalendarRows || []) {
            if (["601398", "601288", "601088"].includes(String(r.id))) {
              checkNotEqual(r.freqLabel, "一年3派", `[section:a:calendar] ${r.name} 不得因跨年窗口重复被误标为「一年3派」`);
            }
          }
        }
      }
    }
  }

  if (market === "us") {
    checkEqual((page.data.usEtfList || []).length, 6, "[section:us] 美股指数栏目必须加载 6 只宽基与收息 ETF 基准");
    check(
      Boolean(page.data.usIndexBoard && String(page.data.usIndexBoard.chartSrc || "").startsWith("data:image/svg+xml;base64,")),
      "[section:us] 美股指数栏目必须渲染核心指数曲线",
    );
    if (typeof page.switchUsSubTab === "function") {
      page.switchUsSubTab({ currentTarget: { dataset: { id: "all" } } });
    }
    if (page.data.usSectorDonut) {
      check(
        String(page.data.usSectorDonut.src || "").startsWith("data:image/svg+xml;base64,"),
        "[section:us] 美股行业分布环图 src 必须为有效 SVG",
      );
    }
    // US 偏便宜 guardrail across all rendered US lists
    const usListsNamed = [
      ["usSevenList", page.data.usSevenList || []],
      ["usAllList", page.data.usAllList || []],
      ["usAllShown", page.data.usAllShown || []],
      ["usHotList", page.data.usHotList || []],
    ];
    for (const [listName, rows] of usListsNamed) {
      for (const row of rows) {
        const sym = String(row.id || row.code || row.symbol || "").toUpperCase();
        const guard = usExpensiveGuardSymbols.get(sym);
        if (!guard) continue;
        const verdictJoined = [row.shortVerdict, row.verdictBadge].filter(Boolean).join(" / ");
        check(
          !verdictJoined.includes("偏便宜"),
          `[pages/section/index.js:${listName}] US 偏便宜护栏拦截失败: ${sym} (PE=${guard.pe}, DD52w=${guard.dd}%, P=${guard.price}>MA200=${guard.ma200}) 被误标为「${verdictJoined}」`,
        );
      }
    }
  }

  if (market === "gold") {
    const p180 = Number(snapshot.gold?.quotes?.international?.percentile180);
    if (Number.isFinite(p180) && p180 <= 25) {
      check(!String(page.data.sectionAnswerBar || "").includes("偏高"), `[section:gold] 国际金处于 ${p180}% 历史低分位时，结论条不得显示「偏高」`);
      check(!String(page.data.goldQuotes?.[0]?.verdictBadge || "").includes("偏高"), "[section:gold] 国际金低分位卡片不得误标为偏高区");
    }
    const cnyAction = page.data.goldActionCard ? { ...page.data.goldActionCard } : null;
    let usdAction = null;
    if (typeof page.switchGoldCurrency === "function") {
      page.switchGoldCurrency({ currentTarget: { dataset: { currency: "usd" } } });
      usdAction = page.data.goldActionCard ? { ...page.data.goldActionCard } : null;
    }
    goldBoardSnapshot = { cnyAction, usdAction };
  }
}

// Check HK source files for zero "中签价"
for (const rel of [
  "miniprogram/pages/section/index.wxml",
  "miniprogram/pages/section/index.js",
  "miniprogram/utils/hk-decision.js",
  "miniprogram/utils/hk-exit-plan.js",
]) {
  const full = path.join(rootDir, rel);
  if (fs.existsSync(full)) {
    const text = fs.readFileSync(full, "utf8");
    check(!text.includes("中签价"), `[${rel}] 港股打新相关代码/模板不得出现错误术语「中签价」`);
  }
}

// Full Detail page sweep + cross-page US guardrail & Gold action family alignment
const sampleTargets = [
  ...usPoolItems(snapshot).map((it) => ["us", it.id]),
  ...usSleeveItems(snapshot).map((it) => ["us", it.id]),
  ...(snapshot.aShare.quotes || []).map((q) => ["a", q.code.replace(/\.(SH|SZ)$/i, "")]),
  ...(snapshot.aShare.funds || [{ code: "515180.SH" }]).map((f) => ["a", String(f.code).replace(/\.(SH|SZ)$/i, "")]),
  ...(snapshot.hk.listings || []).slice(0, 5).map((l) => ["hk", String(l.code || l.rawCode).replace(/\.HK$/i, "")]),
  ["gold", "track"],
  ...allItems(snapshot, "guru").filter((g) => g.group !== "overlap").map((g) => ["guru", g.id]),
];

for (const [market, id] of sampleTargets) {
  const dPage = instantiatePage(detailConfig);
  dPage.onLoad({ market, id });
  check(Boolean(dPage.data.ready), `[detail:${market}:${id}] 详情页必须成功渲染`);
  scanPoisonStrings(dPage.data, `detail(${market}:${id})`);
  const dump = JSON.stringify(dPage.data.view || {});
  check(!dump.includes("伦敦金") && !dump.includes("伦敦现货"), `[detail:${market}:${id}] 不得将纽约期金误标为伦敦金`);
  check(!dump.includes("回本约") && !dump.includes("回本年数"), `[detail:${market}:${id}] 不得将市盈率误标为回本年数`);
  if (market === "hk") {
    check(!dump.includes("中签价"), `[detail:hk:${id}] 港股详情页不得出现「中签价」`);
  }
  if (market === "us" && US_NO_GROSS_MARGIN.has(id)) {
    check(!dump.includes("毛利率") && !dump.includes("毛利 "), `[detail:us:${id}] 不得展示不可比或失真的毛利率`);
  }
  const isUsPoolStock = market === "us" && usPoolItems(snapshot).some((it) => it.id === id);
  const isAShareStock = market === "a" && (snapshot.aShare.quotes || []).some((q) => q.code.replace(/\.(SH|SZ)$/i, "") === String(id));
  if (isUsPoolStock || isAShareStock) {
    const sf = dPage.data.view && dPage.data.view.snowflake;
    const sfDims = sf && Array.isArray(sf.dims) ? sf.dims : [];
    const sfScoresValid = sfDims.length === 5 && sfDims.every((x) => x && Number.isFinite(Number(x.score)) && Number(x.score) >= 0 && Number(x.score) <= 100);
    const sfSrcOk = Boolean(sf && typeof sf.src === "string" && sf.src.startsWith("data:image/svg+xml;base64,"));
    check(
      Boolean(sf && sf.kind === "snowflake" && Number.isFinite(Number(sf.avgScore)) && sfScoresValid && sfSrcOk),
      `[detail:${market}:${id}:#6] 五维体检雪花图必须产出有效 Base64 SVG 与 5 个 0–100 有限数值维度 (avg=${sf?.avgScore}, dims=${sfDims.length})`,
    );
  }
  if (market === "us" && usExpensiveGuardSymbols.has(String(id).toUpperCase())) {
    const guard = usExpensiveGuardSymbols.get(String(id).toUpperCase());
    const v = dPage.data.view || {};
    const detailVerdict = [
      v.primaryJudgment,
      v.heroVerdict,
      v.overview?.orderPlan?.verdictBadge,
    ].filter(Boolean).join(" / ");
    check(
      !detailVerdict.includes("偏便宜"),
      `[pages/detail/index.js] US 偏便宜护栏拦截失败: ${id} (PE=${guard.pe}, DD52w=${guard.dd}%, P=${guard.price}>MA200=${guard.ma200}) 详情页被误标为「${detailVerdict}」`,
    );
  }
  if (market === "a" && A_BANK_CODES.has(String(id).replace(/\.(SH|SZ)$/i, ""))) {
    check(!dump.includes("自由现金流") && !dump.includes("现金利润比"), `[detail:a:${id}] 商业银行详情页不得展示客户存款失真的自由现金流或现金利润比`);
  }
  if (market === "gold" && id === "track" && goldBoardSnapshot) {
    const v = dPage.data.view || {};
    const detailActionRaw = [
      v.primaryJudgment,
      v.heroVerdict,
      v.overview?.orderPlan?.verdictBadge,
      v.answer,
      goldShard?.gold?.answer?.action,
    ].filter(Boolean).join(" | ");
    const detailFamily =
      classifyGoldActionFamily(v.overview?.orderPlan?.verdictBadge) ||
      classifyGoldActionFamily(v.primaryJudgment) ||
      classifyGoldActionFamily(v.heroVerdict) ||
      classifyGoldActionFamily(goldShard?.gold?.answer?.action);

    for (const [curr, card] of [
      ["cny", goldBoardSnapshot.cnyAction],
      ["usd", goldBoardSnapshot.usdAction],
    ]) {
      if (!card) continue;
      const boardFamily =
        classifyGoldActionFamily(card.statusLabel) ||
        classifyGoldActionFamily(card.headline) ||
        (card.activeKey === "buy" ? "buy" : (card.activeKey === "sell" ? "sell" : "wait"));
      if (boardFamily && detailFamily) {
        checkEqual(
          boardFamily,
          detailFamily,
          `[cross-page:gold:${curr}] 黄金栏目结论家族与详情页冲突 (栏目="${card.statusLabel || card.headline}"[${boardFamily}] vs 详情="${detailActionRaw}"[${detailFamily}])`,
        );
      }
      // Explicit hard guard against classic 分批买入 vs 等待更好价格 contradiction
      const boardIsBuy = /分批买入/.test(`${card.statusLabel || ""} ${card.headline || ""}`);
      const detailIsWait = /等待更好价格/.test(detailActionRaw);
      check(
        !(boardIsBuy && detailIsWait),
        `[cross-page:gold:${curr}] 黄金栏目显示「分批买入」但详情页/answer显示「等待更好价格」，存在跨页矛盾`,
      );
    }
  }
}

// Pure calculator check (pages/workspace/vip-calculators.js)
const vipCalcPath = path.join(miniDir, "pages", "workspace", "vip-calculators.js");
if (fs.existsSync(vipCalcPath)) {
  try {
    const vipCalc = loadFresh(vipCalcPath);
    check(Boolean(vipCalc && typeof vipCalc === "object" && Object.keys(vipCalc).length > 0), "[miniprogram/pages/workspace/vip-calculators.js] 必须导出纯计算函数");
    if (typeof vipCalc.calcMonthlyCashflowPlan === "function") {
      for (const strategy of ["steady", "balanced", "smooth"]) {
        const cfRes = vipCalc.calcMonthlyCashflowPlan(snapshot, { targetMonthly: 5000, strategy, holdOverOneYear: true });
        check(
          Boolean(cfRes && Number.isFinite(cfRes.principalCny) && cfRes.principalCny > 0 && Array.isArray(cfRes.months) && cfRes.months.length === 12),
          `[vip-calculators.js] calcMonthlyCashflowPlan(${strategy}) 必须返回有效本金与 12 个月收息序列`,
        );
        scanPoisonStrings(cfRes, `vipCalc.cashflow(${strategy})`);
      }
    }
    if (typeof vipCalc.calcHkIpoBreakeven === "function") {
      const sampleListing = (snapshot.hk?.listings || [])[0] || {};
      const ipoRes = vipCalc.calcHkIpoBreakeven({
        code: sampleListing.code || "00000.HK",
        name: sampleListing.name || "测试新股",
        offerPrice: sampleListing.priceHigh || 18.8,
        boardLotShares: Number(String(sampleListing.boardLot || "500").replace(/,/g, "")) || 500,
        leverage: 10,
        lotsWon: 1,
        ratePct: 3.8,
        financingDays: 4,
      });
      check(
        Boolean(ipoRes && Number.isFinite(ipoRes.breakevenGainPct) && Array.isArray(ipoRes.scenarios) && ipoRes.scenarios.length >= 6),
        "[vip-calculators.js] calcHkIpoBreakeven 必须返回有限打和点与 >=6 档盈亏矩阵",
      );
      scanPoisonStrings(ipoRes, "vipCalc.hkIpoBreakeven");
    }
    if (typeof vipCalc.calcOverseasPlan === "function") {
      const ovRes = vipCalc.calcOverseasPlan({ route: "ttps_b", annualIncomeCny: 800000, familySize: 3 });
      check(Boolean(ovRes && ovRes.match && ovRes.fees && ovRes.tax), "[vip-calculators.js] calcOverseasPlan 必须返回完整资格/费用/税费测算");
      scanPoisonStrings(ovRes, "vipCalc.overseasPlan");
    }
    if (typeof vipCalc.calcPersonalCashflowPlan === "function") {
      const pcfRes = vipCalc.calcPersonalCashflowPlan(snapshot, [
        { market: "a", id: "600900", amountCny: 200000 },
        { market: "a", id: "512890", amountCny: 200000 },
      ], { holdOverOneYear: true });
      check(
        Boolean(pcfRes && Number.isFinite(pcfRes.annualNetCny) && Array.isArray(pcfRes.months) && pcfRes.months.length === 12),
        "[vip-calculators.js] calcPersonalCashflowPlan 必须返回有效年收息与 12 个月分布",
      );
      scanPoisonStrings(pcfRes, "vipCalc.personalCashflow");
    }
    if (typeof vipCalc.buildSmartMoneyRadar === "function") {
      const srRes = vipCalc.buildSmartMoneyRadar(snapshot);
      check(
        Boolean(srRes && Array.isArray(srRes.allItems) && srRes.allItems.length >= 10),
        `[vip-calculators.js] buildSmartMoneyRadar 必须产出 >=10 条机构交叉标的 (实际: ${srRes?.allItems?.length})`,
      );
      scanPoisonStrings(srRes, "vipCalc.smartMoneyRadar");
    }
  } catch (err) {
    check(false, `[miniprogram/pages/workspace/vip-calculators.js] 加载或执行失败: ${err.message}`);
  }
}

// Pure math engine check (pages/workspace/vip-ledger.js: #2, #3, #7, #10, #11, #15, #18, #19, #23)
const vipLedgerPath = path.join(miniDir, "pages", "workspace", "vip-ledger.js");
check(fs.existsSync(vipLedgerPath), "[miniprogram/pages/workspace/vip-ledger.js] 文件必须存在");
if (fs.existsSync(vipLedgerPath)) {
  try {
    const vipLedger = loadFresh(vipLedgerPath);
    check(Boolean(vipLedger && typeof vipLedger === "object" && Object.keys(vipLedger).length >= 10), "[vip-ledger.js] 必须完整导出 0.8.6 会员工具纯函数");

    // #11 家庭总账与再平衡
    for (const prof of ["defensive", "balanced", "growth"]) {
      const fl = vipLedger.calcFamilyLedger(vipLedger.FAMILY_DEFAULT_ALLOC, prof, snapshot);
      check(
        Boolean(fl && Number.isFinite(fl.totalWan) && fl.totalWan > 0 && Array.isArray(fl.sleeves) && fl.sleeves.length === 4 && Array.isArray(fl.donutSegments) && fl.donutSegments.length === 4),
        `[vip-ledger.js:#11] calcFamilyLedger(${prof}) 必须返回 4 大资产袖口与有限总额`,
      );
      scanPoisonStrings(fl, `vipLedger.familyLedger(${prof})`);
    }

    // #15 黄金回撤压测 (0% / 10% / 20%)
    for (const gPct of [0, 10, 20]) {
      const gs = vipLedger.calcGoldStressTest(gPct, 100, snapshot);
      check(
        Boolean(gs && gs.goldPct === gPct && gs.maxDrawdownText && Array.isArray(gs.tiers) && gs.tiers.length === 3 && Array.isArray(gs.episodes) && gs.episodes.length >= 2),
        `[vip-ledger.js:#15] calcGoldStressTest(${gPct}%) 必须返回完整压测档位与历史压力情境`,
      );
      scanPoisonStrings(gs, `vipLedger.goldStress(${gPct})`);
    }

    // #23 家庭资产一页内参
    const dig = vipLedger.buildFamilyOnePageDigest(snapshot);
    check(
      Boolean(dig && Array.isArray(dig.blocks) && dig.blocks.length >= 3 && Array.isArray(dig.macroCards) && dig.macroCards.length >= 4 && typeof dig.copyText === "string" && dig.copyText.length > 40),
      "[vip-ledger.js:#23] buildFamilyOnePageDigest 必须生成 >=3 个板块与 >=4 张宏观温度卡",
    );
    scanPoisonStrings(dig, "vipLedger.onePageDigest");

    // #10 红利再投 10-15 年复利滚雪球
    for (const principalWan of [50, 100, 300]) {
      const sb = vipLedger.calcDividendSnowball(snapshot, { principalWan, yieldPct: 4.5, annualAddWan: 5 });
      check(
        Boolean(sb && Number.isFinite(sb.year1MonthlyCny) && Number.isFinite(sb.year10MonthlyCny) && sb.year10MonthlyCny > sb.year1MonthlyCny && Array.isArray(sb.milestones) && sb.milestones.length >= 4),
        `[vip-ledger.js:#10] calcDividendSnowball(${principalWan}万) 必须返回递增的 10 年现金流与 >=4 个里程碑`,
      );
      scanPoisonStrings(sb, `vipLedger.snowball(${principalWan})`);
    }

    // #2 个人打新记账本汇总
    const sampleIpoRecs = vipLedger.buildSampleIpoLedger(snapshot);
    check(Array.isArray(sampleIpoRecs) && sampleIpoRecs.length >= 2, "[vip-ledger.js:#2] buildSampleIpoLedger 必须预置 >=2 笔示例记录");
    const ipoSum = vipLedger.calcIpoLedgerSummary(sampleIpoRecs, snapshot);
    check(
      Boolean(ipoSum && Number.isFinite(ipoSum.totalNetHkd) && Number.isFinite(ipoSum.winRatePct) && Array.isArray(ipoSum.entries) && ipoSum.entries.length >= 2),
      "[vip-ledger.js:#2] calcIpoLedgerSummary 必须产出有限净盈亏与胜率",
    );
    scanPoisonStrings(ipoSum, "vipLedger.ipoLedgerSummary");

    // #3 招股书 30 秒体检卡 & 保荐人红黑榜
    const ipoAudit = vipLedger.buildIpoAuditAndSponsors(snapshot);
    check(
      Boolean(
        ipoAudit
          && ipoAudit.sampleCount >= 90
          && Array.isArray(ipoAudit.redList) && ipoAudit.redList.length >= 4
          && Array.isArray(ipoAudit.blackList) && ipoAudit.blackList.length >= 4
          && ipoAudit.auditCard && Array.isArray(ipoAudit.auditCard.checks) && ipoAudit.auditCard.checks.length === 4,
      ),
      `[vip-ledger.js:#3] buildIpoAuditAndSponsors 必须产出红榜>=4、黑榜>=4、4项体检红绿灯 (实际样本=${ipoAudit?.sampleCount}, red=${ipoAudit?.redList?.length}, black=${ipoAudit?.blackList?.length})`,
    );
    scanPoisonStrings(ipoAudit, "vipLedger.ipoAuditAndSponsors");

    // #18 港股通 20% vs 境外户 0-10% 红利税差 & CRS 183 天自查
    for (const stockType of ["hk_h", "hk_red", "us_w8"]) {
      const td = vipLedger.calcDividendTaxDiff({ holdingWan: 100, yieldPct: 6, stockType });
      check(
        Boolean(td && Number.isFinite(td.saved1yCny) && td.saved1yCny > 0 && Number.isFinite(td.saved10yCny) && td.saved10yCny === td.saved1yCny * 10 && td.crs && Array.isArray(td.crs.items) && td.crs.items.length === 4),
        `[vip-ledger.js:#18] calcDividendTaxDiff(${stockType}) 必须算出正税差与 4 项 CRS 自查`,
      );
      scanPoisonStrings(td, `vipLedger.taxDiff(${stockType})`);
    }

    // #19 香港/新加坡跨境行前清单
    const pt0 = vipLedger.buildPretripChecklist({});
    const ptIds = (vipLedger.PRETRIP_ITEMS || []).slice(0, 2).map((x) => x.id);
    const ptCheckedMap = Object.fromEntries(ptIds.map((id) => [id, true]));
    const pt2 = vipLedger.buildPretripChecklist(ptCheckedMap);
    check(
      Boolean(pt0 && pt0.totalCount === 8 && pt0.checkedCount === 0 && pt2 && pt2.checkedCount === ptIds.length && Array.isArray(pt0.items) && pt0.items.length === 8),
      `[vip-ledger.js:#19] buildPretripChecklist 必须返回 8 项清单与准确勾选进度 (total=${pt0?.totalCount}, pt2=${pt2?.checkedCount})`,
    );
    scanPoisonStrings(pt0, "vipLedger.pretrip0");
    scanPoisonStrings(pt2, "vipLedger.pretrip2");

    // #7 15 家大佬季报四象限对比单
    for (const q of ["all", "new", "add", "trim", "exit"]) {
      const gb = vipLedger.buildGuruQuarterlyBoard(snapshot, { quadrant: q });
      check(
        Boolean(gb && gb.counts && gb.counts.total >= 10 && Array.isArray(gb.rows) && gb.rows.length > 0),
        `[vip-ledger.js:#7] buildGuruQuarterlyBoard(${q}) 必须返回有效四象限统计与非空列表 (total=${gb?.counts?.total}, rows=${gb?.rows?.length})`,
      );
      scanPoisonStrings(gb, `vipLedger.guruBoard(${q})`);
    }
  } catch (err) {
    check(false, `[miniprogram/pages/workspace/vip-ledger.js] 加载或执行失败: ${err.message}`);
  }
}

// =========================================================================
// 9. Consult / Guide / Legal pages & Full-App Compliance Redline Scan
// =========================================================================
const guideConfig = loadPageFactory("pages/guide/index.js");
for (const topic of ["accounts", "info", "us-start", "hk-open", "a-open"]) {
  const gPage = instantiatePage(guideConfig);
  gPage.onLoad({ topic });
  scanPoisonStrings(gPage.data, `guide(${topic})`);
  checkEqual(gPage.data.lead, "", `[guide:${topic}] lead 应保持精简为空`);
  check((gPage.data.sections || []).length >= 1, `[guide:${topic}] 不得为空白无规则说明页`);
}
const legalConfig = loadPageFactory("pages/legal/index.js");
const lPage = instantiatePage(legalConfig);
scanPoisonStrings(lPage.data, "legal");
checkEqual((lPage.data.sections || []).length, 7, "[legal] 协议页应保持精简的 7 节折叠结构");

const ILLEGAL_PROMISE_RE = /稳赚不赔|保本保息|保本高息|必涨牛股|包中签|保证翻倍|内幕消息|带你暴富/;
function walkSourceFiles(dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      if (ent.name === "data" || ent.name === "node_modules") continue;
      walkSourceFiles(full, out);
    } else if (/\.(js|wxml)$/.test(ent.name)) {
      out.push(full);
    }
  }
  return out;
}
for (const file of walkSourceFiles(miniDir)) {
  const content = fs.readFileSync(file, "utf8");
  check(!ILLEGAL_PROMISE_RE.test(content), `[${path.relative(rootDir, file)}] 含有违规承诺敏感词`);
}

// =========================================================================
// 10. Web index.html & assets/dashboard.js static accuracy contracts
// =========================================================================
const webHtml = fs.readFileSync(path.join(rootDir, "index.html"), "utf8");
check(webHtml.includes("String(row.code||row.symbol||'')"), "[index.html] 必须兼容 row.code 绑定 A股财务数据");
check(!webHtml.includes("<td>${x.recommendPrice}</td>"), "[index.html] 不得直接裸插可能为 null/undefined 的 recommendPrice");
check(!webHtml.includes("<td>${x.dividendStability}</td>"), "[index.html] 不得直接裸插可能为 undefined 的 dividendStability");
check(webHtml.includes("targetPrice:bogusTarget?null:rawData.targetPrice"), "[index.html] 必须拦截 BRK.B 混入的 BRK.A 异常目标价");

const dashboardJs = fs.readFileSync(path.join(rootDir, "assets", "dashboard.js"), "utf8");
check(!/market === 'GOLD'[\s\S]{0,900}分红对照/.test(dashboardJs), "[assets/dashboard.js] 黄金卡片不得误标「分红对照」");

if (failures.length > 0) {
  console.error(`\n❌ 数据准确性与跨页一致性复核失败：共 ${failures.length} 项失败（总检查 ${checkCount} 项）`);
  failures.forEach((msg, idx) => {
    console.error(`  ${String(idx + 1).padStart(2, "0")}. ${msg}`);
  });
  process.exit(1);
}

console.log(
  `✅ 全站数据准确性与跨页一致性自动化复核通过（${checkCount} 项全部通过）：` +
    `6 分片 + home-boot · 3只A股红利ETF · 30只美股 + 偏便宜护栏 · 20只A股 + 银行口径 · ` +
    `${snapshot.hk.listings.length}只在列港股 + ${snapshot.hk.history.length}只历史新股 · ` +
    `黄金4行情 + 跨页结论对齐 · 15家机构(>=4重仓 + 3A股基金规模) · ${sampleTargets.length}个详情视图`,
);
