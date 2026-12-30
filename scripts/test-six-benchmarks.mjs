import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const { findItem } = require("../miniprogram/utils/answers");
const snapshot = JSON.parse(readFileSync(new URL("../data/live-snapshot.json", import.meta.url), "utf8"));

function loadPageExports(relPath, names) {
  const url = new URL(`../${relPath}`, import.meta.url);
  const context = { require: createRequire(url), Page(def) { context.__page = def; }, console, wx: {}, getApp() { return {}; } };
  vm.runInNewContext(`${readFileSync(url, "utf8")}\nglobalThis.testApi = {${names.join(",")}};`, context);
  return { api: context.testApi, page: context.__page };
}

test("A-share Xiji benchmark: full 20-stock pool, 12-month calendar, cost-yield switcher, 1yr yield percentile & DRIP", () => {
  const { api: secApi } = loadPageExports("miniprogram/pages/section/index.js", [
    "buildAModule", "buildACashHero", "buildLifeSummaryLine", "formatCalendarRows",
  ]);
  const aMod = secApi.buildAModule(snapshot);
  assert.equal(aMod.allList.length, 20, "all-20 tab genuinely covers all 20 A-share dividend stocks");
  assert.match(aMod.answerBar, /^20 只收息股/, "answerBar reflects all 20 A-share stocks");
  assert.ok(aMod.bondYield10y && aMod.bondYield10y.yield10y > 0, "A-share section exposes China 10Y Treasury benchmark");
  const cashHero10 = secApi.buildACashHero(aMod.stableList, 10, aMod.bondYield10y);
  assert.match(cashHero10.bondSpreadText, /较10年国债.*息差.*\+.*年多领 ¥/, "A-share cash hero computes live equity-bond yield spread");
  assert.ok(cashHero10.bondVisual && cashHero10.bondVisual.equityPct === 100 && cashHero10.bondVisual.bondPct < 70, "A-share cash hero exposes dual horizontal yield comparison bar");
  assert.ok(aMod.stableList.some((r) => /^连派\d+年$/.test(r.stableTag)), "A-share rows compute unbroken consecutive dividend years");
  assert.ok(aMod.stableList.some((r) => /^\d+(?:\/\d+)?月派$/.test(r.payoutMonthsTag || "")), "A-share rows expose regular ex-dividend payout month tag");
  assert.ok(aMod.sectorDonut && aMod.sectorDonut.src.startsWith("data:image/svg+xml;base64,"), "A-share section exposes sector allocation donut SVG");
  assert.ok(aMod.sectorDonut.legend.every((s) => s.avgYieldText.startsWith("均息 ")), "A-share sector donut shows per-sector average dividend yield");
  assert.ok(aMod.fund && aMod.fund.hasKline && aMod.fund.dayKSrc.startsWith("data:image/svg+xml;base64,") && aMod.fund.weekKSrc.startsWith("data:image/svg+xml;base64,"), "515180.SH dividend ETF benchmark exposes interactive daily & weekly K-lines");
  const cal = aMod.calendar;
  assert.equal(cal.months.length, 12);
  assert.ok(cal.months.filter((m) => m.count > 0).length >= 6, "calendar covers multiple payout months");
  const julyRows = formatRowsHelper(secApi.formatCalendarRows, cal.byMonth.get(7) || [], 10);
  assert.ok(julyRows.length >= 2);
  assert.match(julyRows[0].cashNote, /投10万单次约领 ¥/);
  assert.match(secApi.buildLifeSummaryLine(aMod.stableList, 10), /投10万均领 ¥.*约抵/);

  const { api: detApi, page: detPage } = loadPageExports("miniprogram/pages/detail/index.js", ["detailView", "buildPeerNav"]);
  for (const code of ["600900.SH", "601398.SH"]) {
    const item = findItem(snapshot, "a", code);
    const view = detApi.detailView(item, snapshot);
    assert.ok(view.dividendCharts.some((c) => c.kind === "gauge" && /股息率.*(分位|表盘)/.test(c.title)), `${code} exposes 1-year yield percentile gauge`);
    assert.ok(view.dividendCharts.some((c) => c.kind === "donut" && /派息结构/.test(c.title)), `${code} exposes real payout-ratio donut`);
    assert.ok(view.evidenceCharts.some((c) => c.kind === "dualbars" && /近4财年营收与归母净利对比/.test(c.title)), `${code} exposes 4yr revenue & profit dual bars`);
    assert.ok(view.trendCharts.some((c) => c.kind === "dualline" && /对比红利ETF/.test(c.title)), `${code} exposes dual-line return chart vs 515180`);
    assert.ok(Array.isArray(view.recentDistributions) && view.recentDistributions.length >= 1, `${code} exposes real ex-dividend log`);
    const spotCalc = detPage.formatDividendCalc(view.dividendCalc, 1000, 10, "spot");
    const dipCalc = detPage.formatDividendCalc(view.dividendCalc, 1000, 10, "dip12");
    assert.ok(spotCalc.dripSharesText && spotCalc.yocText && spotCalc.lifeTag && spotCalc.dilutedCostText);
    assert.ok(parseFloat(dipCalc.entryYieldText) > parseFloat(spotCalc.entryYieldText), "lower buy cost increases cost-basis dividend yield");
    assert.match(dipCalc.costDiffText, /比现价少掏 ¥/);
    const peerNav = detApi.buildPeerNav(snapshot, item);
    assert.ok(peerNav && peerNav.indexText.endsWith("/20"), `${code} participates in 20-stock peer swipe queue`);
  }
});

function formatRowsHelper(fn, rows, wan) {
  return fn(rows, wan);
}

test("HK IPO Futu/Zhangle/TradeGo benchmark: cornerstone de-noising, sponsor win-rates, 4-way sort & IPO calculator", () => {
  const { api: secApi } = loadPageExports("miniprogram/pages/section/index.js", [
    "buildHkModule", "cleanCornerstoneNames", "sortHkHistoryRows",
  ]);
  const cleaned = Array.from(secApi.cleanCornerstoneNames(["广发基金", "禁售期", "国际财务报告准则", "汇添富基金", "补充协议"]));
  assert.deepEqual(cleaned, ["广发基金", "汇添富基金"]);

  const hkMod = secApi.buildHkModule(snapshot);
  assert.ok(hkMod.sponsorRows.length >= 3, "aggregates sponsor track records from 45 IPOs");
  assert.ok(hkMod.crowdBuckets.length >= 2, "aggregates oversubscription crowd buckets");
  assert.ok(hkMod.industryRows.length >= 3, "aggregates industry first-day win-rate leaderboard");
  assert.equal(hkMod.stageCompare.length, 4, "exposes grey/firstDay/fiveDay/fiveDayHigh 4-stage win-rate & avg-return chart");
  assert.ok(hkMod.returnDist && hkMod.returnDist.segments.length >= 2, "exposes first-day return distribution stacked graphic");
  assert.ok(hkMod.historyRowsAll.some((r) => r.sparkSrc && r.sparkSrc.startsWith("data:image/svg+xml;base64,")), "listed HK IPOs carry real post-listing sparklines");
  assert.ok(hkMod.pipeline && hkMod.pipeline.items.length >= 10 && hkMod.pipeline.totalActiveApplicants >= 100, "exposes official HKEX PHIP hearing-passed pipeline & active Main-Board queue");
  assert.ok(Array.isArray(hkMod.freshApplyList) && hkMod.freshApplyList.length <= hkMod.applyList.length, "separates fresh live IPOs from stale unarchived rows");
  assert.ok(hkMod.applyList.every((r) => !/股份有限$/.test(r.name)), "strips -B/-W legal tails cleanly");
  const topPnl = secApi.sortHkHistoryRows(hkMod.historyRowsAll, "pnl");
  assert.ok((topPnl[0].pnlNum ?? 0) >= (topPnl[1].pnlNum ?? 0));

  const { api: detApi, page: detPage } = loadPageExports("miniprogram/pages/detail/index.js", ["detailView"]);
  const activeHk = snapshot.hk.listings.find((l) => !l.withdrawn && l.entryFee > 0);
  assert.ok(activeHk);
  const hkView = detApi.detailView(findItem(snapshot, "hk", activeHk.rawCode || activeHk.id), snapshot);
  assert.ok(hkView.hkIpoCalc, "active HK IPO exposes fee & breakeven calculator");
  assert.doesNotMatch(JSON.stringify(hkView.facts), /国际财务报告准则|会计准则理事会/);
  const marginCalc = detPage.formatHkIpoCalc(hkView.hkIpoCalc, "margin10");
  assert.match(marginCalc.principalText, /^HK\$/);
  assert.match(marginCalc.breakevenText, /\+/);
  const listedHk = snapshot.hk.history.find((h) => Array.isArray(h.klines) && h.klines.length >= 15);
  assert.ok(listedHk, "snapshot enriches listed HK IPOs with post-listing OHLC klines");
  const listedHkView = detApi.detailView(findItem(snapshot, "hk", listedHk.id || listedHk.code), snapshot);
  assert.ok(listedHkView.hasHeroKline && listedHkView.hasHeroWeekKline && listedHkView.heroFigure.startsWith("HK$"), "listed HK stock detail hero renders interactive daily/weekly K-lines & live HK$ quote");
  assert.ok(listedHkView.heroSparkLegend.some((x) => x.text.includes("发行价")), "listed HK stock detail K-line plots IPO offer price reference line");
});

test("US Mag7 & Smart-Money Futu/Eastmoney/IBKR benchmark: FCF vs CapEx matrix, 4yr F10 pillar charts, search & bidirectional guru links", () => {
  const { api: secApi } = loadPageExports("miniprogram/pages/section/index.js", ["buildUsModule", "buildGuruModule", "buildGoldModule"]);
  const usMod = secApi.buildUsModule(snapshot);
  assert.ok(usMod.sevenCompare && usMod.sevenCompare.rows.length === 7);
  assert.ok(usMod.sevenCompare.rows.some((r) => r.fcfText && r.fcfText !== "—" && r.capexText !== "—"), "computes CapEx & Free Cash Flow across Mag7");
  assert.ok(usMod.sevenCompare.benchPills.length >= 3);
  assert.ok(usMod.sevenCompare.rows.every((r) => r.ma200ShortText !== "—" && r.ret1yText !== "—"), "computes 200-day moving average gap & 1Y return across Mag7");
  assert.ok(usMod.sevenCompare.dd52ChartSrc && usMod.sevenCompare.dd52ChartSrc.startsWith("data:image/svg+xml;base64,"), "exposes diverging 200-day MA gap column chart SVG across Mag7");
  assert.ok(usMod.sevenCompare.rows.some((r) => r.pegText.startsWith("PEG ")), "computes growth-adjusted PEG ratio on eligible Mag7 leaders");
  assert.equal(usMod.etfList.length, 6, "activates all 6 US sleeve benchmark ETFs with live Yahoo quotes");
  assert.ok(usMod.etfList.every((e) => e.sparkSrc && e.yieldText), "every US benchmark ETF carries 60d sparkline and TTM yield");
  assert.ok(usMod.sectorDonut && usMod.sectorDonut.src.startsWith("data:image/svg+xml;base64,"), "exposes 30-stock US sector donut SVG");
  assert.ok(usMod.sevenList.some((r) => r.guruChip.includes("大师重仓")));
  assert.ok(usMod.filingsFeed.length >= 5 && usMod.filingsFeed[0].formZh);

  const goldMod = secApi.buildGoldModule(snapshot);
  assert.ok(goldMod.perCurrency.usd.ladder && goldMod.perCurrency.usd.ladder.tiles.length === 3, "gold exposes 3-level historical observation ladder");
  assert.ok(goldMod.perCurrency.cny.hasKline && goldMod.perCurrency.usd.hasKline, "gold exposes real OHLC daily & weekly K-lines on both SGE Au99.99 and COMEX");
  assert.equal(goldMod.returnPills.length, 4, "gold exposes 5d/20d/60d/6m 4-window return strip");
  assert.ok(goldMod.macroItems.some((m) => m.key === "goldSilverRatio" && m.barPct > 0), "gold macro panel includes live COMEX Gold/Silver Ratio with visual meter");
  assert.match(goldMod.perCurrency.cny.actionCard.channelTip, /积存金.*黄金ETF/, "gold action card surfaces bank accumulation gold / ETF vs jewelry fee tip");

  const { api: detEtfApi } = loadPageExports("miniprogram/pages/detail/index.js", ["detailView", "buildDetailModules", "buildPeerNav"]);
  for (const sym of ["VOO", "QQQ", "SCHD"]) {
    const etfItem = findItem(snapshot, "us", sym);
    assert.ok(etfItem && etfItem.raw.assetType === "etf", `findItem resolves US benchmark ETF ${sym}`);
    const etfView = detEtfApi.buildDetailModules(detEtfApi.detailView(etfItem, snapshot), "us");
    assert.ok(etfView.hasHeroKline && etfView.hasHeroWeekKline, `${sym} ETF detail renders daily & weekly K-lines`);
    assert.equal(etfView.modules.length, 3, `${sym} ETF detail uses clean 3-tab layout without empty SEC filings tab`);
    const pNav = detEtfApi.buildPeerNav(snapshot, etfItem);
    assert.ok(pNav && pNav.indexText.endsWith("/6"), `${sym} participates in 6-ETF swipe queue`);
  }

  const guruMod = secApi.buildGuruModule(snapshot);
  assert.ok(Array.isArray(guruMod.actionBars) && guruMod.actionBars.length >= 2, "guru exposes quarterly 4-color action distribution bar");
  const topGuru = guruMod.holdingsByInstitution[guruMod.defaultId];
  assert.ok(topGuru && topGuru.concentration && topGuru.concentration.donutSrc && topGuru.concentration.donutSrc.startsWith("data:image/svg+xml;base64,"), "guru exposes private-bank concentration donut SVG on holdings hero");
  assert.ok(topGuru && topGuru.rows.some((r) => String(r.subMetaLine || "").includes("现价 $") && r.livePriceChip), "guru holdings link directly to live US pool price");
  assert.ok(topGuru.concentration && Array.isArray(topGuru.concentration.legend) && topGuru.concentration.legend.length >= 2, "guru computes top sector preference legend on private-bank hero");
  const burryEntry = guruMod.institutionList.find((x) => /伯里|Burry|Scion/i.test(`${x.id} ${x.name} ${x.org}`));
  assert.ok(burryEntry && /Scion.*2025Q3/.test(guruMod.holdingsByInstitution[burryEntry.id].filingNote), "transparently notes Scion final public 13F status");
  assert.ok(guruMod.holdingsByInstitution.druckenmiller.soldPills.length >= 1, "surfaces disclosed sold/exited positions on guru holding cards");
  assert.ok(guruMod.overlapRows.some((r) => r.linkMarket === "us" && r.linkId), "guru overlap rows link to in-pool US stocks");
  assert.ok(guruMod.overlapRows.every((r) => !/德鲁肯米$/.test(r.holdersText)), "does not chop Druckenmiller surname");

  const { api: detApi } = loadPageExports("miniprogram/pages/detail/index.js", ["detailView"]);
  const nvda = detApi.detailView(findItem(snapshot, "us", "NVDA"), snapshot);
  assert.ok(nvda.hasHeroKline && nvda.heroKlineDailySrc.startsWith("data:image/svg+xml;base64,") && nvda.heroKlineWeeklySrc.startsWith("data:image/svg+xml;base64,"), "detail hero exposes interactive daily & weekly OHLC candlestick K-lines");
  assert.ok(usMod.buildIndexBoard("spx", "3m", "dayK").hasKline && usMod.buildIndexBoard("VOO", "3m", "weekK").maLegend, "US index & ETF board supports daily and weekly K-line modes with MA5/MA20");
  assert.ok(nvda.dynamicsCharts.some((c) => c.kind === "dualbars" && c.title.includes("近4财年营收与净利润对比")));
  assert.ok(nvda.evidenceCharts.some((c) => c.kind === "compare" && c.title.includes("七巨头中位")));
  assert.ok(nvda.trendCharts.some((c) => c.kind === "gauge" && c.title.includes("价格分位表盘")));
  assert.ok(nvda.trendCharts.some((c) => c.kind === "dualline" && c.title.includes("对比标普500")));
  assert.ok(nvda.holdings.length >= 1 && nvda.holdings[0].investorId, "surfaces clickable institutional guru holdings on Mag7");

  const { api: homeApi } = loadPageExports("miniprogram/pages/index/index.js", ["buildSearchIndex"]);
  const searchIdx = homeApi.buildSearchIndex(snapshot);
  const changjiangHits = searchIdx.filter((r) => r.name === "长江电力");
  assert.equal(changjiangHits.length, 1, "deduplicates 600900 vs 600900.SH in home search");
  assert.ok(searchIdx.every((r) => !String(r.id).startsWith("overlap-")), "excludes non-detail overlap rows from search");
  assert.ok(searchIdx.some((r) => r.id === "600036" && r.haystack.includes("招行")), "supports colloquial bank aliases");
  assert.ok(searchIdx.some((r) => r.market === "guru" && r.haystack.includes("腾讯")), "indexes guru top holdings for reverse search");

  const storeApi = require("../miniprogram/data/store.js");
  const lazySnap = storeApi.createLazyBundledSnapshot();
  assert.ok(lazySnap && lazySnap.__isLazySharded, "creates lazy per-market sharded snapshot");
  assert.deepEqual(lazySnap.__loadedShardNames, [], "zero market shards loaded before first section tap");
  assert.equal(storeApi.isUsableSnapshot(lazySnap), true, "isUsableSnapshot checks meta shardCounts without loading market shards");
  storeApi.prepareSnapshot(lazySnap);
  assert.deepEqual(lazySnap.__loadedShardNames, [], "prepareSnapshot keeps all 5 market shards unparsed");
  assert.ok(lazySnap.gold && lazySnap.gold.quotes && lazySnap.gold.quotes.domestic, "accessing gold loads gold shard transparently");
  assert.deepEqual(lazySnap.__loadedShardNames, ["gold"], "tapping Gold section parses ONLY gold shard (21KB vs 599KB)");
  assert.ok(Array.isArray(lazySnap.hk.listings) && lazySnap.hk.listings.length >= 1, "accessing hk loads hk shard transparently");
  assert.deepEqual(lazySnap.__loadedShardNames, ["gold", "hk"], "other 3 shards (us, a, guru) remain completely unloaded");

  const prebakedSearch = require("../miniprogram/data/search-index.js");
  assert.equal(prebakedSearch.updatedAt, snapshot.updatedAt, "prebaked search-index.js matches snapshot updatedAt");
  for (const sym of ["VOO", "QQQ", "SCHD", "JEPQ", "O", "SGOV", "NVDA"]) {
    assert.ok(prebakedSearch.rows.some((r) => r.market === "us" && r.id === sym), `prebaked search-index includes ${sym}`);
  }
  assert.ok(prebakedSearch.rows.some((r) => r.id === "600036" && r.haystack.includes("招行")), "prebaked search-index supports aliases");
});
