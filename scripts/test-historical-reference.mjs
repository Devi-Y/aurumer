import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const { marketReferenceAsOf, referenceDateText } = require("../miniprogram/utils/historical-reference");
const { freshnessBanner } = require("../miniprogram/utils/freshness-ui");
const { findItem } = require("../miniprogram/utils/answers");
const { allItems } = require("../miniprogram/utils/answers");
const { buildDailyAnswers } = require("../miniprogram/utils/daily-answers");

function pageFunctions(path, names, overrides = {}) {
  const url = new URL(`../${path}`, import.meta.url);
  const context = { require: createRequire(url), Page() {}, console, wx: {}, getApp() { return {}; }, ...overrides };
  vm.runInNewContext(`${readFileSync(url, "utf8")}\nglobalThis.testApi = {${names.join(",")}};`, context);
  return context.testApi;
}

test("historical quote dates never borrow a newer processing timestamp", () => {
  const snapshot = { updatedAt: "2026-10-27T01:00:00Z", us: { stocks: [{ asOf: "2026-10-23T20:00:00Z" }] } };
  assert.equal(marketReferenceAsOf(snapshot, "us"), "报价 2026-10-23");
  snapshot.us.stocks[0].asOf = null;
  assert.equal(marketReferenceAsOf(snapshot, "us"), "报价日期待核验");
  assert.equal(referenceDateText(["2026-13-03"]), "报价日期待核验");
  assert.equal(referenceDateText(["2026-10-22", "2026-10-23"]), "报价 2026-10-22—2026-10-23");
});

test("a newer independent gold quote cannot overwrite a historical close in gold module", () => {
  const history = Array.from({ length: 12 }, (_, index) => ({ date: `2026-10-${String(index + 1).padStart(2, "0")}`, close: 100 + index }));
  const snapshot = { gold: { history: { international: history }, quotes: { international: { price: 999, asOf: "2026-10-13" } } } };
  const original = JSON.stringify(snapshot);
  const { buildGoldModule } = pageFunctions("miniprogram/pages/section/index.js", ["buildGoldModule"]);
  const module = buildGoldModule(snapshot);
  assert.equal(module.perCurrency.usd.chartsByPeriod.all.latestLabel, "最新 $111");
  assert.equal(module.quotes[0].id, "cny", "Shanghai Gold comes first by default");
  const usdQuote = module.quotes.find((q) => q.id === "usd");
  assert.equal(usdQuote.priceText, "999", "independent quote remains intact and separately dated");
  assert.equal(usdQuote.asOfText, "报价 2026-10-13");
  assert.equal(JSON.stringify(snapshot), original);
});

test("home search index formats ETF price and opens the fund while the A-share tile opens the section", () => {
  const history = Array.from({ length: 10 }, (_, index) => ({
    date: `2026-${String(index + 1).padStart(2, "0")}-15`, close: 1 + index / 10,
  })).reverse();
  const fund = { code: "515180.SH", shortName: "红利ETF", currentPrice: 1.9, history };
  const snapshot = { aShare: { funds: [fund], quotes: [] } };
  let page;
  const targets = [];
  const prevWx = globalThis.wx;
  const mockWx = { navigateTo({ url }) { targets.push(url); } };
  globalThis.wx = mockWx;
  try {
    const { buildSearchIndex } = pageFunctions("miniprogram/pages/index/index.js", ["buildSearchIndex"], {
      Page(definition) { page = definition; page.setData = (patch) => Object.assign(page.data, patch); },
      wx: mockWx,
    });
    const row = buildSearchIndex(snapshot).find((item) => item.id === "515180");
    assert.ok(row);
    assert.equal(row.figure, "¥1.900");
    assert.equal(findItem(snapshot, "a", row.id).raw.assetType, "fund");
    page.openSearchResult({ currentTarget: { dataset: { market: row.market, id: row.id } } });
    page.openGridEntry({ currentTarget: { dataset: { id: "a" } } });
    assert.deepEqual(targets, ["/pages/detail/index?market=a&id=515180", "/pages/section/index?market=a"]);
  } finally {
    if (prevWx === undefined) delete globalThis.wx;
    else globalThis.wx = prevWx;
  }
});

test("home hot picks interleave US, A-share and HK items with sparklines", () => {
  const { buildHotPicks } = pageFunctions("miniprogram/pages/index/index.js", ["buildHotPicks"]);
  const snapshot = {
    us: { stocks: [{ symbol: "NVDA", name: "英伟达", price: 185.5, changePercent: 2.3, heatScore: 80, history: Array.from({ length: 12 }, (_, i) => 170 + i) }] },
    aShare: { quotes: [{ code: "600900.SH", name: "长江电力", currentPrice: 28.1, changePercent: 0.5, historicalDividendYield: { yieldPercent: 3.4 }, history: Array.from({ length: 12 }, (_, i) => 27 + i * 0.1) }] },
    hk: { listings: [{ code: "03364.HK", name: "袁记食品", offerPrice: "28.00", isLive: true, cornerstonePercent: 40 }] },
  };
  const picks = buildHotPicks(snapshot);
  assert.equal(picks.length, 3);
  assert.equal(picks.map((p) => p.market).join(","), "us,a,hk");
  assert.equal(picks[0].figure, "$185.50");
  assert.equal(picks[1].figure, "¥28.10");
  assert.ok(picks[0].sparkSrc.startsWith("data:image/svg+xml"));
});

test("fresh snapshots expose plain-language verdict badges and reference ranges while stale snapshots degrade cleanly", () => {
  const { sanitizeSnapshot } = require("../cloudfunctions/aurum-data/sanitize");
  const { degradeStaleActions } = require("../miniprogram/utils/action-freshness");
  const rawSnapshot = JSON.parse(readFileSync(new URL("../data/live-snapshot.json", import.meta.url), "utf8"));
  const nowIso = new Date().toISOString();
  rawSnapshot.updatedAt = nowIso;
  delete rawSnapshot.revisionAt;
  rawSnapshot.us.stocks.forEach((stock) => {
    stock.asOf = nowIso;
    delete stock.actionsFresh;
  });
  rawSnapshot.aShare.quotes.forEach((quote) => {
    quote.priceAsOf = nowIso.slice(0, 10);
    if (quote.historicalDividendYield) quote.historicalDividendYield.priceAsOf = nowIso.slice(0, 10);
    delete quote.actionsFresh;
  });
  const snapshot = sanitizeSnapshot(rawSnapshot, Date.parse(nowIso));

  const { buildUsModule, buildAModule } = pageFunctions("miniprogram/pages/section/index.js", ["buildUsModule", "buildAModule"]);
  const usMod = buildUsModule(snapshot);
  assert.ok(usMod.answerBar.length > 0);
  assert.equal(usMod.allList.some((row) => row.hasOrder && row.refRangeText.length > 0), true);
  assert.equal(usMod.sevenList.every((row) => row.verdictBadge && row.verdictBadge !== "数据待更新"), true);

  const aMod = buildAModule(snapshot);
  assert.ok(aMod.answerBar.length > 0);
  assert.equal(aMod.allList.some((row) => row.hasOrder && row.refRangeText.includes("参考区间")), true);

  const { detailView } = pageFunctions("miniprogram/pages/detail/index.js", ["detailView"]);
  const detail = detailView(findItem(snapshot, "us", snapshot.us.stocks[0].symbol), snapshot);
  assert.ok(detail.overview.orderPlan);
  assert.equal(detail.overview.orderPlan.stale, false);
  assert.equal(detail.overview.orderPlan.rows.length >= 2, true);
  assert.equal(detail.metrics.some((row) => /当前价格|今日涨跌/.test(row[0])), false);

  const staleNow = Date.parse(snapshot.updatedAt) + 7 * 24 * 60 * 60 * 1000;
  const staleSnap = degradeStaleActions(snapshot, staleNow);
  const staleUs = buildUsModule(staleSnap);
  assert.equal(staleUs.allList.some((row) => row.hasOrder || row.refRangeText), false);
  assert.equal(staleUs.sevenList.every((row) => row.verdictBadge === "数据待更新"), true);
  const staleA = buildAModule(staleSnap);
  assert.equal(staleA.allList.some((row) => row.hasOrder || row.refRangeText), false);
  const staleDetail = detailView(findItem(staleSnap, "us", staleSnap.us.stocks[0].symbol), staleSnap);
  assert.equal(staleDetail.overview.orderPlan.stale, true);
  assert.equal(staleDetail.overview.orderPlan.rows.length, 0);
});

test("historical presentation keeps upstream failure and missing-data warnings visible", () => {
  for (const kind of ["cached", "offline", "partial", "stale"]) {
    const banner = freshnessBanner("数据源暂时不可用", kind);
    assert.equal(banner.show, true);
    assert.equal(banner.showRetry, true);
    assert.ok(banner.tip);
  }
});

test("gold entry cards and deep links retain dated facts without buy/sell instructions", () => {
  const snapshot = JSON.parse(readFileSync(new URL("../data/live-snapshot.json", import.meta.url), "utf8"));
  snapshot.updatedAt = new Date().toISOString();
  snapshot.actionsFresh = true;
  snapshot.gold.actionsFresh = true;
  snapshot.gold.answer.action = "可分批加大";
  Object.values(snapshot.gold.quotes).forEach((quote) => { quote.asOf = snapshot.updatedAt; quote.actionsFresh = true; });
  const cards = buildDailyAnswers(snapshot, "gold");
  assert.equal(cards.some((card) => ["gold-buy", "gold-sell"].includes(card.id)), false);
  assert.equal(cards.find((card) => card.id === "gold-price").question, "历史报价");
  const entries = allItems(snapshot, "gold");
  assert.equal(entries.some((entry) => /现在怎么做|可分批加大/.test(`${entry.name} ${entry.badge} ${entry.one}`)), false);
  const { detailView } = pageFunctions("miniprogram/pages/detail/index.js", ["detailView"]);
  for (const entry of entries) assert.doesNotMatch(JSON.stringify(detailView(entry, snapshot)), /可分批加大/);
});

test("A-share detail removes model target-price intervals instead of relabeling them as history", () => {
  const snapshot = JSON.parse(readFileSync(new URL("../data/live-snapshot.json", import.meta.url), "utf8"));
  const { detailView } = pageFunctions("miniprogram/pages/detail/index.js", ["detailView"]);
  const view = detailView(findItem(snapshot, "a", snapshot.aShare.quotes[0].code), snapshot);
  assert.equal(view.overview.priceCard, null);
  assert.doesNotMatch(JSON.stringify(view.metrics), /参考买入|参考卖出/);
  assert.equal(view.trendCharts.some((chart) => chart.title === "参考买卖区间"), false);
});

test("historical US and A-share cards and old action-group links cannot expose model price targets", () => {
  const snapshot = JSON.parse(readFileSync(new URL("../data/live-snapshot.json", import.meta.url), "utf8"));
  for (const market of ["us", "a"]) {
    const cards = buildDailyAnswers(snapshot, market);
    assert.equal(cards.some((card) => ["us-risk", "us-cheap", "a-add", "a-trim"].includes(card.id)), false);
    if (market === "a") for (const card of cards) {
      assert.doesNotMatch(JSON.stringify(card), /参考买|参考卖|什么价可加大|什么价可兑现/);
    }
  }
  const filename = new URL("../miniprogram/pages/list/index.js", import.meta.url);
  const localRequire = createRequire(filename);
  for (const [market, group] of [["a", "add"], ["a", "trim"], ["us", "risk7"], ["us", "cheap7"], ["gold", "plan"]]) {
    let page;
    vm.runInNewContext(readFileSync(filename, "utf8"), {
      require: (id) => id === "../../data/store" ? { loadSnapshot: (callback) => callback(snapshot, "历史资料", { kind: "fresh" }) }
        : id === "../../utils/analytics" ? { track() {} } : localRequire(id),
      Page: (definition) => { page = definition; page.setData = (data, done) => { Object.assign(page.data, data); if (done) done(); }; },
      wx: { setNavigationBarTitle() {} }, console,
    });
    page.onLoad({ market, group });
    assert.notEqual(page.data.group, group, `${market}/${group} redirects to a fact group`);
    assert.equal(page.data.groups.some((item) => item.id === group), false);
  }
});
