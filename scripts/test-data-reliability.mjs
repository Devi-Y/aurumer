import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { test } from "node:test";
import { validUSActionReference } from "./public-quote-contract.mjs";
import { assertMiniPricePlans } from "./mini-price-plan-audit.mjs";

// Run with: node --test scripts/test-data-reliability.mjs
// No network, cloud writes, wx payments, snapshot writes, or fixed calendar dates.
// Real fixture structure and facts are retained; only clock-relative quote times,
// explicit action flags and small test price plans are replaced in memory.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const original = JSON.parse(readFileSync(path.join(root, "data/live-snapshot.json"), "utf8"));
const mini = require("../miniprogram/utils/action-freshness.js");
const cloud = require("../cloudfunctions/aurum-data/action-freshness.js");
const { allItems, findItem } = require("../miniprogram/utils/answers.js");
const { buildStrategySignal } = require("../miniprogram/utils/strategy-signals.js");
const { yieldImpliedPlan } = require("../miniprogram/utils/market-lenses.js");
const { usOrderState, aOrderState } = require("../miniprogram/utils/order-plan.js");
const { buildDailyAnswers } = require("../miniprogram/utils/daily-answers.js");
const { sanitizeSnapshot } = require("../cloudfunctions/aurum-data/sanitize.js");

const hour = 60 * 60 * 1000;
const iso = (offset = -hour) => new Date(Date.now() + offset).toISOString();
const clone = (value) => structuredClone(value);

test("publication accepts dated US fallback without reintroducing action prices", () => {
  const row = { symbol: "NVDA", price: 100, asOf: iso(-168 * hour), actionsFresh: false, actionNote: "本轮获取失败，保留原日期资料" };
  assert.equal(validUSActionReference(row), true);
  assert.equal(validUSActionReference({ ...row, pricePlan: { buy: 90 } }), false);
  assert.equal(validUSActionReference({ ...row, actionNote: "" }), false);
  assert.equal(validUSActionReference({ ...row, asOf: "" }), false);
});

test("missing current references cannot silently masquerade as a disabled fallback", () => {
  const row = { symbol: "NVDA", price: 100, asOf: iso(-hour) };
  assert.equal(validUSActionReference(row), false);
  assert.equal(validUSActionReference({ ...row, technicalPlan: { buy: 90, stop: 80, tp: [110, 120] } }), true);
});

function freshFixture(offset = -hour) {
  const data = clone(original);
  const stamp = iso(offset);
  data.status = "live";
  data.updatedAt = stamp;
  delete data.revisionAt; // Synthetic quote batches must not inherit a real correction timestamp.
  delete data.actionsFresh;
  delete data.actionFreshness;
  delete data.actionDegradeReason;
  const reset = (row) => {
    if (!row) return;
    delete row.actionsFresh;
    delete row.actionNote;
    delete row.snapshotUpdatedAt;
    row.asOf = stamp;
    if ("priceAsOf" in row) row.priceAsOf = stamp;
  };
  for (const stock of data.us.stocks) {
    reset(stock);
    const price = Number(stock.price);
    stock.pricePlan = { buy: price * 0.95, stop: price * 0.8, sell: [price * 1.1] };
  }
  for (const quote of data.aShare.quotes) reset(quote);
  for (const fund of data.aShare.funds || []) reset(fund);
  delete data.gold.actionsFresh;
  delete data.gold.snapshotUpdatedAt;
  delete data.gold.actionNote;
  data.gold.status = "live";
  data.gold.updatedAt = stamp;
  for (const quote of Object.values(data.gold.quotes || {})) reset(quote);
  const intl = Number(data.gold.quotes.international.price);
  const domestic = Number(data.gold.quotes.domestic.price);
  data.gold.answer.pricePlan = {
    status: "available",
    internationalWatch: { low: intl * 0.9, high: intl * 0.95, currency: "USD/oz" },
    internationalUpper: { low: intl * 1.1, high: intl * 1.2, currency: "USD/oz" },
    internationalRisk: { low: intl * 0.8, currency: "USD/oz" },
    domesticWatch: { low: domestic * 0.9, high: domestic * 0.95, currency: "CNY/g" },
    domesticUpper: { low: domestic * 1.1, high: domestic * 1.2, currency: "CNY/g" },
    domesticRisk: { low: domestic * 0.8, currency: "CNY/g" },
  };
  return data;
}

test("mini price audit compares fresh plans strictly and applies the same stale cutoff", () => {
  const source = freshFixture();
  const stock = source.us.stocks[0];
  stock.technicalPlan = { buy: 90, stop: 80, tp: [110, 120], atr: 3 };
  const freshNow = Date.now();
  const bundled = sanitizeSnapshot(source, freshNow);
  assert.ok(bundled.us.stocks[0].pricePlan);
  assert.doesNotThrow(() => assertMiniPricePlans(bundled, sanitizeSnapshot(source, freshNow), freshNow));

  const changed = clone(bundled);
  changed.us.stocks[0].pricePlan.buy += 1;
  assert.throws(() => assertMiniPricePlans(changed, sanitizeSnapshot(source, freshNow), freshNow), /pricePlan/);
  delete changed.us.stocks[0].pricePlan;
  assert.throws(() => assertMiniPricePlans(changed, sanitizeSnapshot(source, freshNow), freshNow), /pricePlan/);

  const staleNow = freshNow + 7 * 24 * hour;
  const staleSource = sanitizeSnapshot(source, staleNow);
  assert.equal(staleSource.us.stocks[0].pricePlan, undefined);
  assert.doesNotThrow(() => assertMiniPricePlans(bundled, staleSource, staleNow));
});

function partialGoldFixture() {
  const data = freshFixture();
  data.status = "partial";
  data.gold.status = "partial";
  data.gold.answer.pricePlan = { status: "unavailable" };
  return data;
}

function loadCjs(relative, mocks = {}, globals = {}) {
  const filename = path.join(root, relative);
  const localRequire = createRequire(filename);
  const module = { exports: {} };
  const context = vm.createContext({
    module,
    exports: module.exports,
    require: (name) => Object.hasOwn(mocks, name) ? mocks[name] : localRequire(name),
    process,
    Buffer,
    URL,
    setTimeout,
    clearTimeout,
    console: { log() {}, warn() {}, error() {} },
    ...globals,
  });
  new vm.Script(readFileSync(filename, "utf8"), { filename }).runInContext(context);
  return module.exports;
}

async function loadFromStore(bundle, remote) {
  const store = loadCjs("miniprogram/data/store.js", { "./live-snapshot": bundle }, {
    wx: { cloud: { callFunction: async () => ({ result: { ok: true, data: remote } }) } },
  });
  const updates = [];
  await new Promise((resolve) => store.loadSnapshot(
    (snapshot, source, meta) => updates.push({ snapshot, source, meta }),
    resolve,
    { force: true },
  ));
  return { store, updates, latest: updates.at(-1) };
}

function mockHttps(outcomes, requested) {
  return {
    get(url, options, callback) {
      requested.push(String(url));
      const request = new EventEmitter();
      request.destroy = (error) => request.emit("error", error);
      const outcome = outcomes[String(url).includes("raw.githubusercontent.com") ? "raw" : "pages"];
      setTimeout(() => {
        if (outcome.error) return request.emit("error", new Error(outcome.error));
        const response = new EventEmitter();
        response.statusCode = outcome.status ?? 200;
        response.headers = {};
        response.resume = () => {};
        callback(response);
        response.emit("data", Buffer.from(JSON.stringify(outcome.data)));
        response.emit("end");
      }, outcome.delay ?? 0);
      return request;
    },
  };
}

function cloudHandler(outcomes, requested = []) {
  return loadCjs("cloudfunctions/aurum-data/index.js", {
    "node:https": mockHttps(outcomes, requested),
    "./fact-versions": { writeFactVersions: async () => null },
    "./ops-alert": { alertOpsOnce: async () => null },
    "wx-server-sdk": { init() {}, database: () => null },
  });
}

test("fresh quotes retain plans through allItems → signal → order helpers", () => {
  const data = freshFixture();
  const us = allItems(data, "us").find((item) => item.group === "seven");
  const a = allItems(data, "a").find((item) => item.raw.assetType !== "fund");
  assert.ok(us && a, "real fixture must cover both stock markets");
  assert.notEqual(buildStrategySignal(us).label, "数据待更新");
  assert.ok(usOrderState(us.raw), "a verified fresh US plan must remain usable");
  assert.notEqual(buildStrategySignal(a).label, "数据待更新");
  assert.ok(yieldImpliedPlan(a.raw), "fresh A-share dividend prices must remain usable");
  assert.ok(aOrderState(a.raw));
});

test("old snapshots cannot regenerate signals or orders, even if a row has a recent quote", () => {
  const data = freshFixture();
  data.updatedAt = iso(-168 * hour);
  for (const item of allItems(data, "us")) {
    assert.equal(buildStrategySignal(item).label, "数据待更新");
    assert.equal(usOrderState(item.raw), null);
  }
  for (const item of allItems(data, "a")) {
    if (item.raw.assetType !== "fund") assert.equal(buildStrategySignal(item).label, "数据待更新");
    assert.equal(yieldImpliedPlan(item.raw), null);
    assert.equal(aOrderState(item.raw), null);
  }
});

test("A-share detail-only fallback inherits an expired snapshot gate", () => {
  const data = freshFixture();
  data.updatedAt = iso(-168 * hour);
  const represented = new Set(allItems(data, "a").map((item) => item.code));
  const outside = data.aShare.quotes.find((row) => !represented.has(row.code));
  assert.ok(outside, "fixture must include an A-share outside the 10-item visible sample");
  const fallback = findItem(data, "a", outside.code);
  assert.equal(buildStrategySignal(fallback).label, "数据待更新", "detail fallback must inherit the snapshot gate");
  assert.equal(aOrderState(fallback.raw), null);
});

test("individual quote age survives a newly fetched snapshot and a second degradation pass", () => {
  const data = freshFixture();
  data.us.stocks[0].asOf = iso(-168 * hour);
  data.aShare.quotes[0].priceAsOf = iso(-168 * hour);
  for (const helper of [mini, cloud]) {
    const once = helper.degradeStaleActions(data);
    const twice = helper.degradeStaleActions(once);
    assert.equal(twice.us.stocks[0].actionsFresh, false);
    assert.equal(twice.us.stocks[0].pricePlan, undefined);
    assert.equal(twice.aShare.quotes[0].actionsFresh, false);
    assert.equal(twice.us.stocks[0].asOf, data.us.stocks[0].asOf);
  }
});

test("missing quote time is never proof of action freshness", () => {
  for (const helper of [mini, cloud]) {
    assert.equal(helper.isActionDataFresh({ price: 100 }), false);
    const data = freshFixture();
    delete data.us.stocks[0].asOf;
    delete data.us.stocks[0].priceAsOf;
    const item = allItems(helper.degradeStaleActions(data), "us").find((row) => row.id === data.us.stocks[0].symbol);
    assert.equal(buildStrategySignal(item).label, "数据待更新");
    assert.equal(usOrderState(item.raw), null);
  }
});

test("T+1 accepts Friday close through Monday but rejects a missed weekday update", () => {
  for (const helper of [mini, cloud]) {
    assert.equal(helper.isActionFresh("2026-10-23T20:00:00Z", Date.parse("2026-10-26T13:00:00Z")), true);
    assert.equal(helper.isActionFresh("2026-10-23T07:00:00Z", Date.parse("2026-10-26T05:00:00Z")), true);
    assert.equal(helper.isActionFresh("2026-10-23T20:00:00Z", Date.parse("2026-10-27T13:00:00Z")), false);
    assert.equal(helper.isActionFresh("2026-10-23T07:00:00Z", Date.parse("2026-10-27T05:00:00Z")), false);
    assert.equal(helper.isActionFresh("2026-10-21T12:00:00Z", Date.parse("2026-10-23T01:00:00Z")), false);
    assert.equal(helper.isActionFresh("2026-10-16T20:00:00Z", Date.parse("2026-10-26T05:00:00Z")), false);
    assert.equal(helper.isActionFresh(null), false);
    assert.equal(helper.isActionFresh("invalid"), false);
  }
});

test("future snapshot and future quote times cannot issue actions", () => {
  for (const helper of [mini, cloud]) {
    assert.equal(helper.isActionFresh(iso(hour)), false);
    assert.equal(helper.isActionDataFresh({ price: 100, asOf: iso(hour) }), false);
    const future = freshFixture(hour);
    assert.equal(helper.degradeStaleActions(future).actionsFresh, false);
    assert.equal(usOrderState(allItems(future, "us")[0].raw), null);
  }
});

test("partial gold degrades gold actions while fresh US and A-share actions remain usable", () => {
  const data = partialGoldFixture();
  for (const helper of [mini, cloud]) {
    const next = helper.degradeStaleActions(data);
    assert.equal(next.actionsFresh, true);
    assert.equal(helper.marketActionsFresh(next, "us"), true);
    assert.equal(helper.marketActionsFresh(next, "a"), true);
    assert.equal(helper.marketActionsFresh(next, "gold"), false);
    assert.equal(next.gold.actionsFresh, false);
    assert.equal(next.gold.answer.pricePlan.internationalWatch, null);
    assert.ok(usOrderState(allItems(next, "us")[0].raw));
    assert.ok(aOrderState(allItems(next, "a").find((item) => item.raw.assetType !== "fund").raw));
  }
});

test("partial status does not bypass the required dual-gold-quote structure", () => {
  const data = partialGoldFixture();
  data.gold.quotes.domestic = null;
  assert.throws(() => sanitizeSnapshot(data), /黄金双市场资料不完整/);
});

test("store accepts a newer partial-gold snapshot over an older full gold plan", async () => {
  const bundled = freshFixture(-2 * hour);
  const remote = partialGoldFixture();
  remote.us.stocks[0].price += 1;
  const { latest } = await loadFromStore(bundled, remote);
  assert.equal(latest.snapshot.updatedAt, remote.updatedAt);
  assert.equal(latest.snapshot.us.stocks[0].price, remote.us.stocks[0].price);
  assert.equal(latest.snapshot.gold.actionsFresh, false);
  assert.equal(latest.snapshot.actionsFresh, true);
});

test("store rejects a future snapshot so it cannot block subsequent valid updates", async () => {
  const bundle = freshFixture(-2 * hour);
  const future = freshFixture(24 * hour);
  const { latest } = await loadFromStore(bundle, future);
  assert.equal(latest.snapshot.updatedAt, bundle.updatedAt);
});

test("partial gold does not delete the dated gold quote fact card", () => {
  const data = partialGoldFixture();
  const cards = buildDailyAnswers(data, "gold");
  const fact = cards.find((item) => item.id === "gold-price");
  assert.ok(fact, "gold price fact card must exist");
  const international = String(fact.answer).match(/国际金\s*([\d,.]+)/);
  const domestic = String(fact.answer).match(/人民币金\s*([\d,.]+)/);
  assert.ok(international && Math.abs(Number(international[1].replaceAll(",", "")) - data.gold.quotes.international.price) <= 0.5, "published international quote remains readable at whole-dollar or finer precision");
  assert.ok(domestic && Math.abs(Number(domestic[1].replaceAll(",", "")) - data.gold.quotes.domestic.price) <= 0.1, "domestic quote remains readable at 0.1 yuan or finer precision");
  assert.ok(cards.filter((item) => ["gold-buy", "gold-sell"].includes(item.id)).every((item) => item.state === "stale" || item.enabled === false));
});

test("partial gold does not erase fresh daily answers in other markets", () => {
  const data = partialGoldFixture();
  for (const market of ["us", "a"]) {
    const cards = buildDailyAnswers(data, market);
    assert.ok(cards.some((item) => item.enabled && item.state !== "stale"), `${market} keeps fresh cards`);
  }
});

test("US hot three can include a magnificent-seven stock from the actual pool", () => {
  const data = freshFixture();
  const pick = data.us.stocks.find((row) => row.symbol === "NVDA");
  assert.ok(pick);
  for (const row of data.us.stocks) row.heatScore = row === pick ? 1000 : 1;
  const hot = allItems(data, "us").filter((row) => row.group === "hot");
  assert.equal(hot.length, Math.min(3, data.us.stocks.length));
  assert.equal(hot[0].code, "NVDA");
});

test("missing heat data does not fabricate a hot-three ranking from fixture order", () => {
  const data = freshFixture();
  for (const row of data.us.stocks) delete row.heatScore;
  assert.equal(allItems(data, "us").filter((row) => row.group === "hot").length, 0);
});

test("client failure keeps bundled facts and retries after the degraded TTL", async () => {
  const bundle = freshFixture(-2 * hour);
  const remote = freshFixture();
  let clock = Date.now();
  let calls = 0;
  const store = loadCjs("miniprogram/data/store.js", { "./live-snapshot": bundle }, {
    Date: class extends Date { static now() { return clock; } },
    wx: { cloud: { callFunction: async () => {
      calls += 1;
      if (calls === 1) throw new Error("temporary test failure");
      return { result: { ok: true, data: remote } };
    } } },
  });
  const load = () => new Promise((resolve) => {
    const updates = [];
    store.loadSnapshot((snapshot, source, meta) => updates.push({ snapshot, source, meta }), () => resolve(updates));
  });
  const failed = await load();
  assert.equal(failed.at(-1).snapshot.updatedAt, bundle.updatedAt);
  assert.equal(failed.at(-1).meta.kind, "cached");
  clock += 30 * 1000;
  await load();
  assert.equal(calls, 1, "failure retries must still respect the short TTL");
  clock += 31 * 1000;
  const recovered = await load();
  assert.equal(calls, 2, "a failed response must not pin the client for 10 minutes");
  assert.equal(recovered.at(-1).snapshot.updatedAt, remote.updatedAt);
  assert.equal(recovered.at(-1).meta.kind, "fresh");
});

function cdnStore(bundle, cdnData, onCloud) {
  return loadCjs("miniprogram/data/store.js", {
    "./live-snapshot": bundle,
    "../config/runtime": { snapshotCdnUrl: "https://cdn.example.com/aurum/live-snapshot.json" },
    "./cdn-transport": {
      isValidCdnUrl: () => true,
      fetchSnapshotFromCdn: async () => ({ ok: true, data: cdnData, updatedAt: cdnData.updatedAt, cache: "cdn" }),
    },
  }, { wx: { cloud: { callFunction: onCloud } } });
}
const loadLatest = (store) => new Promise((resolve) => {
  const updates = [];
  store.loadSnapshot((snapshot, source, meta) => updates.push({ snapshot, source, meta }), () => resolve(updates));
});

test("a stale domestic CDN copy cannot pin clients when the cloud has newer data", async () => {
  const remote = freshFixture();
  let cloudCalls = 0;
  const store = cdnStore(freshFixture(-140 * hour), freshFixture(-120 * hour), async () => {
    cloudCalls += 1;
    return { result: { ok: true, data: remote } };
  });
  const updates = await loadLatest(store);
  assert.equal(cloudCalls, 1, "stale CDN must fall through to the cloud function");
  assert.equal(updates.at(-1).snapshot.updatedAt, remote.updatedAt);
});

test("a current CDN copy is used directly, and a stale one still serves when the cloud fails", async () => {
  const current = freshFixture(-hour);
  let cloudCalls = 0;
  const fast = cdnStore(freshFixture(-3 * hour), current, async () => { cloudCalls += 1; return { result: { ok: true, data: freshFixture() } }; });
  const direct = await loadLatest(fast);
  assert.equal(cloudCalls, 0);
  assert.equal(direct.at(-1).snapshot.updatedAt, current.updatedAt);

  const stale = freshFixture(-120 * hour);
  const fallback = cdnStore(freshFixture(-140 * hour), stale, async () => { throw new Error("cloud test failure"); });
  const served = await loadLatest(fallback);
  assert.equal(served.at(-1).snapshot.updatedAt, stale.updatedAt, "newer stale CDN beats the older bundle when the cloud is down");
});

test("compact 15KB domestic CDN quote delta merges fresh prices onto bundled shards even when cloud function is unavailable", async () => {
  const bundle = freshFixture(-4 * hour);
  const newer = freshFixture(-0.5 * hour);
  const compactDelta = {
    status: "live",
    updatedAt: newer.updatedAt,
    revisionAt: newer.updatedAt,
    gold: { quotes: newer.gold.quotes },
    us: { stocks: newer.us.stocks.map((s) => ({ symbol: s.symbol, price: Number(s.price) + 2.5, changePercent: 1.8 })) },
    hk: { listings: newer.hk.listings },
    aShare: { quotes: newer.aShare.quotes.map((q) => ({ code: q.code, currentPrice: Number(q.currentPrice) + 0.4, currentDividendYield: q.currentDividendYield })) },
  };
  let cloudCalls = 0;
  const store = cdnStore(bundle, compactDelta, async () => {
    cloudCalls += 1;
    throw new Error("InsufficientBalance");
  });
  const updates = await loadLatest(store);
  assert.equal(cloudCalls, 0, "fresh compact domestic CDN delta resolves in 0 cloud calls");
  assert.equal(updates.at(-1).snapshot.updatedAt, newer.updatedAt);
  assert.equal(updates.at(-1).meta.kind, "fresh");
  assert.ok(Array.isArray(updates.at(-1).snapshot.investors) && updates.at(-1).snapshot.investors.length >= 6, "preserves bundled investors & fundamentals");
});

test("two failed cloud sources return a bounded explicit unavailable response", async () => {
  const requested = [];
  const handler = cloudHandler({ pages: { error: "pages test failure" }, raw: { error: "raw test failure" } }, requested);
  const result = await handler.main({ action: "getSnapshot", force: true });
  assert.equal(result.ok, false);
  assert.equal(result.error, "DATA_TEMPORARILY_UNAVAILABLE");
  assert.equal(requested.length, 5);
});

test("a fast malformed source cannot beat the valid slower cloud fallback", async () => {
  const handler = cloudHandler({ pages: { data: {}, delay: 0 }, raw: { data: freshFixture(), delay: 10 } });
  const result = await handler.main({ action: "getSnapshot", force: true });
  assert.equal(result.ok, true, "fallback validation belongs inside each source race candidate");
  assert.ok(result.sourceUrl.includes("raw.githubusercontent.com"));
  assert.equal(result.data.actionsFresh, true);
});

test("a fast expired source cannot beat the valid slower fresh cloud fallback", async () => {
  const expired = freshFixture(-168 * hour);
  const current = freshFixture();
  const handler = cloudHandler({ pages: { data: expired, delay: 0 }, raw: { data: current, delay: 10 } });
  const result = await handler.main({ action: "getSnapshot", force: true });
  assert.equal(result.ok, true);
  assert.ok(result.sourceUrl.includes("raw.githubusercontent.com"));
  assert.equal(result.data.updatedAt, current.updatedAt);
  assert.equal(result.data.actionsFresh, true);
});

test("bundled shards >5 days old (144h) merged with fresh live snapshot preserve 100% of 5-market pricePlans and verdicts without stale poisoning", async () => {
  const staleBundle = freshFixture(-144 * hour);
  const freshRemote = freshFixture(-0.5 * hour);
  const compactDelta = {
    status: "live",
    updatedAt: freshRemote.updatedAt,
    revisionAt: freshRemote.updatedAt,
    gold: { quotes: freshRemote.gold.quotes },
    us: {
      stocks: freshRemote.us.stocks.map((s) => ({
        symbol: s.symbol,
        price: Number(s.price) + 1.25,
        changePercent: 1.4,
        asOf: freshRemote.updatedAt,
      })),
    },
    hk: { listings: freshRemote.hk.listings },
    aShare: {
      quotes: freshRemote.aShare.quotes.map((q) => ({
        code: q.code,
        currentPrice: Number(q.currentPrice) + 0.35,
        changePercent: 0.85,
        currentDividendYield: q.currentDividendYield,
        asOf: freshRemote.updatedAt,
      })),
    },
  };

  for (const remotePayload of [compactDelta, freshRemote]) {
    const storage = new Map();
    const store = loadCjs(
      "miniprogram/data/store.js",
      {
        "./shards/meta": {
          status: "live",
          updatedAt: staleBundle.updatedAt,
          sources: staleBundle.sources || [],
          actionsFresh: true,
        },
        "./shards/hk": { hk: clone(staleBundle.hk) },
        "./shards/us": { us: clone(staleBundle.us), globalMarkets: clone(staleBundle.globalMarkets) },
        "./shards/a": { aShare: clone(staleBundle.aShare) },
        "./shards/gold": { gold: clone(staleBundle.gold) },
        "./shards/guru": { investors: clone(staleBundle.investors) },
        "../config/runtime": {
          snapshotCdnUrl: "https://wenyue-sz.com/aurum/api/live-snapshot",
          freeDataDirectOnly: true,
        },
        "./cdn-transport": {
          isValidCdnUrl: () => true,
          fetchSnapshotFromCdn: async () => ({
            ok: true,
            data: clone(remotePayload),
            updatedAt: remotePayload.updatedAt,
            cache: "cdn",
          }),
        },
      },
      {
        wx: {
          canIUse: () => true,
          getStorageSync: (k) => storage.get(k) ?? null,
          setStorageSync: (k, v) => storage.set(k, v),
          setStorage: ({ key, data, success }) => {
            storage.set(key, data);
            if (typeof success === "function") success();
          },
          removeStorageSync: (k) => storage.delete(k),
        },
      },
    );

    // Simulate cold-boot frame 1 reading every 144h-old shard before network returns:
    const bootSnap = store.peekBundledSnapshot ? store.peekBundledSnapshot() : null;
    if (bootSnap) {
      void bootSnap.us;
      void bootSnap.aShare;
      void bootSnap.gold;
      void bootSnap.hk;
      void bootSnap.investors;
    }

    const updates = await loadLatest(store);
    const merged = updates.at(-1).snapshot;
    assert.equal(merged.updatedAt, freshRemote.updatedAt);
    assert.equal(merged.actionsFresh, true, "fresh CDN merge must clear 144h cold-boot stale flags");
    assert.equal(updates.at(-1).meta.kind, "fresh");

    // 1. US market pricePlans & order plans survive
    const nvda = merged.us.stocks.find((s) => s.symbol === "NVDA") || merged.us.stocks[0];
    assert.notEqual(nvda.actionsFresh, false, "US stock must not keep stale poison flag");
    assert.ok(nvda.pricePlan && Number(nvda.pricePlan.buy) > 0, "US stock pricePlan must survive 144h shard merge");
    const usItem = findItem(merged, "us", nvda.symbol);
    assert.notEqual(buildStrategySignal(usItem).label, "数据待更新", "US strategy signal must survive 144h shard merge");
    assert.ok(usOrderState(usItem.raw), "US orderPlan must remain active (non-null)");

    // 2. A-share dividend implied buy/sell zone survives
    const aSample = allItems(merged, "a").find((item) => item.raw?.assetType !== "fund" && yieldImpliedPlan(item.raw));
    assert.ok(aSample, "A-share yieldImpliedPlan must survive 144h shard merge");
    assert.notEqual(buildStrategySignal(aSample).label, "数据待更新", "A-share strategy signal must survive");
    assert.ok(aOrderState(aSample.raw), "A-share orderPlan must remain active (non-null)");

    // 3. Gold watch/upper/risk pricePlan & verdict survive
    assert.notEqual(merged.gold.actionsFresh, false, "Gold must not keep stale poison flag");
    assert.equal(merged.gold.answer?.pricePlan?.status, "available", "Gold pricePlan must remain available");
    assert.ok(Number(merged.gold.answer?.pricePlan?.domesticWatch?.low) > 0, "Gold domestic thermometer range must survive");
    assert.ok(!String(merged.gold.answer?.conclusion || "").includes("暂不提供"), "Gold conclusion must not collapse");

    // 4. HK IPO verdicts survive without stale collapse
    const hkItems = allItems(merged, "hk").filter((it) => it.group !== "ended");
    assert.ok(hkItems.length > 0, "HK current IPO items must be present");
    assert.ok(
      hkItems.every((it) => !String(it.badge || "").includes("数据过期")),
      "HK IPO badges must not collapse to stale after fresh merge",
    );

    // 5. Guru 15 institutions survive
    assert.equal((merged.investors || []).length, 15, "All 15 guru portfolios must remain intact");
  }
});

test("all 15 institutional portfolios have 0 numeric-dot garbled holdings and HK cornerstones have 0 accounting-term noise", () => {
  const garbleRe = /^[\d.\s+%()/-]+$/;
  const hkAccountingNoiseRe = /(?:预期信贷亏损|增值税|企业所得税|外商投资企业|中国结算|国际财务报告准则|国际会计准则理事会)/u;
  const shardsGuru = require("../miniprogram/data/shards/guru.js");
  const shardsHk = require("../miniprogram/data/shards/hk.js");

  assert.equal((shardsGuru.investors || []).length, 15, "shards/guru.js must contain 15 institutions");
  for (const inv of shardsGuru.investors || []) {
    assert.ok((inv.holdings || []).length >= 3, `${inv.id} must have >=3 holdings`);
    for (const h of inv.holdings || []) {
      const ticker = String(h.ticker || "").trim();
      const issuer = String(h.issuer || h.name || "").trim();
      assert.ok(ticker && !garbleRe.test(ticker), `${inv.id} holding ticker is numeric-dot garbled: ${ticker}`);
      if (issuer) {
        assert.ok(!garbleRe.test(issuer), `${inv.id} holding issuer is numeric-dot garbled: ${issuer}`);
      }
    }
  }
  const fidelity = shardsGuru.investors.find((i) => i.id === "fidelity-china-special");
  assert.ok(fidelity && fidelity.holdings.some((h) => /Tencent|Alibaba|腾讯|阿里/i.test(`${h.ticker} ${h.issuer || ""}`)));

  for (const row of [...(shardsHk.hk?.listings || []), ...(shardsHk.hk?.history || [])]) {
    for (const cs of row.cornerstoneInvestors || []) {
      assert.ok(!hkAccountingNoiseRe.test(String(cs)), `${row.code} cornerstone contains accounting/clearing noise: ${cs}`);
    }
  }
});

test("0.8.2 setDataIfChanged eliminates P0 in-place data mutation drop bug and tracks direct page.setData calls", () => {
  const { setDataIfChanged } = require("../miniprogram/utils/set-data.js");
  const sentToWebView = [];
  const page = {
    data: { market: "hk", sectionReady: false, activeTab: "apply" },
    setData(patch, cb) {
      sentToWebView.push({ ...patch });
      Object.assign(this.data, patch);
      if (typeof cb === "function") cb();
    },
  };

  // Simulate accidental in-place mutation before first setDataIfChanged
  page.data.market = "us";
  const changed1 = setDataIfChanged(page, { market: "us", sectionReady: true, activeTab: "apply", ignoredUndef: undefined });
  assert.equal(changed1, true);
  assert.equal(sentToWebView.length, 1);
  assert.equal(sentToWebView[0].market, "us", "untracked key must always be sent to WebView on first touch");
  assert.equal(sentToWebView[0].sectionReady, true);
  assert.equal(Object.hasOwn(sentToWebView[0], "ignoredUndef"), false, "undefined values must never be passed to page.setData");

  // Second identical setDataIfChanged is deduplicated
  assert.equal(setDataIfChanged(page, { market: "us", sectionReady: true }), false);
  assert.equal(sentToWebView.length, 1);

  // Direct page.setData updates _sentViewData so rolling back via setDataIfChanged works
  page.setData({ activeTab: "exit" });
  assert.equal(sentToWebView.length, 2);
  const changedBack = setDataIfChanged(page, { activeTab: "apply" });
  assert.equal(changedBack, true, "tracker must record direct page.setData so reverting back to 'apply' is not dropped");
  assert.equal(sentToWebView.at(-1).activeTab, "apply");
});

test("0.8.2 dates.js converts ISO UTC timestamps to Beijing Time (UTC+8) while preserving plain YYYY-MM-DD and toDay", () => {
  const { toDay, dayText, asOfText } = require("../miniprogram/utils/dates.js");
  assert.equal(dayText("2026-12-28T23:17:50.866Z"), "2026-12-29");
  assert.equal(asOfText("2026-12-28T23:17:50.866Z"), "资料整理 2026-12-29");
  assert.equal(asOfText("2026-12-28T23:17:50.866Z", "stale"), "资料整理 2026-12-29 · 待更新");
  assert.equal(dayText("2026-12-28T23:17:50"), "2026-12-29");
  assert.equal(dayText("2026-12-28T10:39:08.975Z"), "2026-12-28");
  assert.equal(dayText("2026-12-28"), "2026-12-28");
  assert.equal(asOfText("2026-12-28"), "资料整理 2026-12-28");
  assert.equal(toDay("2026-10-23T20:00:00Z"), "2026-10-23");
});

test("0.8.2 cdn-transport uses 8000ms timeout and store backfills cached shards on Load 2, verified eventFacts, boot summary, and single-market shards", async () => {
  let capturedTimeout = 0;
  const transport = loadCjs("miniprogram/data/cdn-transport.js", {}, {
    wx: {
      request(opts) {
        capturedTimeout = opts.timeout;
        opts.success({ statusCode: 200, data: { updatedAt: "2026-12-28T23:17:50.866Z" }, header: {} });
      },
    },
  });
  await transport.fetchSnapshotFromCdn("https://wenyue-sz.com/aurum/api/live-snapshot");
  assert.equal(capturedTimeout, 8000, "CDN_TIMEOUT_MS must be raised to 8000ms");

  const bundle = freshFixture(-3 * hour);
  bundle.us.stocks[0].klines = [["2026-12-24", 142, 138, 140, 50]];
  bundle.us.sleeveQuotes = [{
    symbol: "VOO",
    name: "标普500 ETF",
    price: 679.22,
    expenseRatio: 0.03,
    high52w: 690,
    low52w: 580,
    klines: [["2026-12-24", 682, 675, 679.22, 50]],
    weekKlines: [["2026-12-20", 685, 670, 679.22, 50]],
    history: Array.from({ length: 220 }, (_, i) => 600 + i * 0.3),
  }];
  bundle.us.eventFacts = {
    MSTR: {
      symbol: "MSTR",
      state: "verified",
      facts: [{ summary: "披露持有比特币核验记录" }],
    },
  };
  bundle.globalMarkets = {
    ...(bundle.globalMarkets || {}),
    indices: {
      ...(bundle.globalMarkets?.indices || {}),
      spx: {
        name: "标普500",
        symbol: "SPX",
        price: 7418.97,
        changePercent: -0.16,
        klines: [["2026-12-24", 7430, 7400, 7418.97, 50]],
        weekKlines: [["2026-12-20", 7450, 7350, 7418.97, 50]],
        series: Array.from({ length: 220 }, (_, i) => 7000 + i),
      },
    },
  };
  bundle.hk.pipeline = { updatedAt: bundle.updatedAt, totalActiveApplicants: 12, hearingPassedCount: 12, items: [{ id: "p1", name: "测试聆讯公司", phipDate: "2026-12-20" }] };
  if (Array.isArray(bundle.hk.history) && bundle.hk.history[0]) {
    bundle.hk.history[0].klines = [["2026-12-24", 12, 10, 11.5, 50]];
  }
  bundle.aShare.bondYield10y = { value: 1.55, asOf: "2026-12-28" };
  bundle.aShare.quotes[0].klines = [["2026-12-24", 31.5, 30.8, 31.12, 50]];
  if (Array.isArray(bundle.aShare.funds) && bundle.aShare.funds[0]) {
    bundle.aShare.funds[0].klines = [["2026-12-24", 1.41, 1.38, 1.392, 50]];
  }
  bundle.gold.quotes.silver = { price: 42.1, asOf: bundle.updatedAt };
  bundle.gold.klines = {
    international: [["2026-12-24", 3620, 3590, 3605.9, 50]],
    domestic: [["2026-12-24", 780, 772, 775.94, 50]],
  };

  // Remote omits static klines/pipeline/bondYield/silver and regresses MSTR eventFacts to empty
  const slimRemote = freshFixture(-0.5 * hour);
  for (const s of slimRemote.us.stocks) delete s.klines;
  slimRemote.us.sleeveQuotes = [{ symbol: "VOO", name: "标普500 ETF", price: 681.5 }];
  slimRemote.us.eventFacts = { MSTR: { symbol: "MSTR", state: "unknown", facts: [] } };
  slimRemote.globalMarkets = {
    indices: { spx: { name: "标普500", symbol: "SPX", price: 7425, changePercent: 0.12 } },
  };
  delete slimRemote.hk.pipeline;
  slimRemote.hk.history = (slimRemote.hk.history || []).slice(0, 5).map((h) => {
    const copy = { ...h };
    delete copy.klines;
    return copy;
  });
  delete slimRemote.aShare.bondYield10y;
  for (const q of slimRemote.aShare.quotes) delete q.klines;
  for (const f of (slimRemote.aShare.funds || [])) delete f.klines;
  delete slimRemote.gold.quotes.silver;
  delete slimRemote.gold.klines;

  const storage = new Map();
  const shardMocks = {
    "./shards/meta": { status: "live", updatedAt: bundle.updatedAt, sources: bundle.sources || [], actionsFresh: true },
    "./shards/hk": { hk: clone(bundle.hk) },
    "./shards/us": { us: clone(bundle.us), globalMarkets: clone(bundle.globalMarkets) },
    "./shards/a": { aShare: clone(bundle.aShare) },
    "./shards/gold": { gold: clone(bundle.gold) },
    "./shards/guru": { investors: clone(bundle.investors) },
  };
  const wxMock = {
    canIUse: () => true,
    getStorageSync: (k) => storage.get(k) ?? null,
    setStorageSync: (k, v) => storage.set(k, v),
    setStorage: ({ key, data, success }) => {
      storage.set(key, data);
      if (typeof success === "function") success();
    },
    removeStorage: ({ key }) => storage.delete(key),
  };

  // Load 1: remote arrives, persists to wx.Storage
  const store1 = loadCjs("miniprogram/data/store.js", {
    ...shardMocks,
    "../config/runtime": { snapshotCdnUrl: "https://wenyue-sz.com/aurum/api/live-snapshot", freeDataDirectOnly: true },
    "./cdn-transport": {
      isValidCdnUrl: () => true,
      fetchBootFromCdn: async () => ({ ok: true, data: { updatedAt: slimRemote.updatedAt } }),
      fetchSnapshotFromCdn: async () => ({ ok: true, data: clone(slimRemote), updatedAt: slimRemote.updatedAt, cache: "cdn" }),
    },
  }, { wx: wxMock });

  const updates1 = await loadLatest(store1);
  const snap1 = updates1.at(-1).snapshot;
  assert.equal(snap1.us.eventFacts.MSTR.state, "verified", "Load 1 must backfill bundled verified eventFacts when remote regresses to empty");
  assert.equal(snap1.us.eventFacts.MSTR.facts.length, 1);

  const savedBoot = storage.get("aurum_boot_v3");
  assert.ok(savedBoot && savedBoot.actionsFresh === true, "boot summary must persist actionsFresh");
  assert.ok(savedBoot.indices && savedBoot.indices.spx, "boot summary must persist indices");
  assert.ok(savedBoot.goldQuotes && savedBoot.goldQuotes.domestic && savedBoot.goldQuotes.international, "boot summary must persist goldQuotes");
  assert.ok(!savedBoot.hkDates.length || typeof savedBoot.subs.hk === "string" || savedBoot.hkDates.every(([, ld]) => ld < "2020-01-01"));

  // Load 2: cold restart from wx.Storage + boot 304 unchanged
  const store2 = loadCjs("miniprogram/data/store.js", {
    ...shardMocks,
    "../config/runtime": { snapshotCdnUrl: "https://wenyue-sz.com/aurum/api/live-snapshot", freeDataDirectOnly: true },
    "./cdn-transport": {
      isValidCdnUrl: () => true,
      fetchBootFromCdn: async () => ({ ok: true, unchanged: true, updatedAt: slimRemote.updatedAt, cache: "cdn-304" }),
      fetchSnapshotFromCdn: async () => { throw new Error("must not fetch full snapshot when boot is unchanged"); },
    },
  }, { wx: wxMock });

  const updates2 = await loadLatest(store2);
  const snap2 = updates2.at(-1).snapshot;
  assert.equal(snap2.updatedAt, slimRemote.updatedAt);
  assert.ok(Array.isArray(snap2.us.stocks[0].klines) && snap2.us.stocks[0].klines.length > 0, "Load 2 must backfill US stock klines");
  assert.ok(Array.isArray(snap2.us.sleeveQuotes[0].klines) && snap2.us.sleeveQuotes[0].history.length >= 200, "Load 2 must backfill sleeveQuotes klines & history");
  assert.equal(snap2.us.sleeveQuotes[0].expenseRatio, 0.03, "Load 2 must backfill sleeveQuotes expenseRatio");
  assert.ok(snap2.us.sleeveQuotes[0].high52w >= 681.5 && snap2.us.sleeveQuotes[0].low52w <= 580, "Load 2 must backfill sleeveQuotes 52w range");
  assert.equal(snap2.us.eventFacts.MSTR.facts.length, 1, "Load 2 must backfill verified US eventFacts");
  assert.ok(Array.isArray(snap2.globalMarkets.indices.spx.klines) && snap2.globalMarkets.indices.spx.series.length >= 200, "Load 2 must backfill SPX klines & series");
  assert.ok(snap2.hk.pipeline && snap2.hk.pipeline.items.length > 0, "Load 2 must backfill HK pipeline");
  assert.equal(snap2.hk.history.length, bundle.hk.history.length, "Load 2 must backfill full HK history length");
  assert.ok(snap2.aShare.bondYield10y, "Load 2 must backfill A-share 10y bond yield");
  assert.ok(Array.isArray(snap2.aShare.quotes[0].klines) && snap2.aShare.quotes[0].klines.length > 0, "Load 2 must backfill A-share quote klines");
  assert.ok(snap2.gold.quotes.silver && snap2.gold.klines.domestic.length > 0, "Load 2 must backfill silver quote and gold klines");

  // Single-market shard compatibility (?market=hk|us|a|gold|guru)
  const shardPayloads = [
    { kind: "shard", market: "hk", status: "live", updatedAt: slimRemote.updatedAt, hk: slimRemote.hk },
    { kind: "shard", market: "us", status: "live", updatedAt: slimRemote.updatedAt, us: slimRemote.us, globalMarkets: slimRemote.globalMarkets },
    { kind: "shard", market: "a", status: "live", updatedAt: slimRemote.updatedAt, aShare: slimRemote.aShare },
    { kind: "shard", market: "gold", status: "live", updatedAt: slimRemote.updatedAt, gold: slimRemote.gold },
    { kind: "shard", market: "guru", status: "live", updatedAt: slimRemote.updatedAt, investors: slimRemote.investors },
  ];
  for (const sp of shardPayloads) {
    const normalized = store2.normalizeCdnPayload({ ok: true, data: sp, updatedAt: sp.updatedAt }, snap2);
    assert.ok(normalized && normalized.ok && store2.isUsableSnapshot(normalized.data), `?market=${sp.market} single shard must normalize into usable snapshot`);
    assert.equal(normalized.cache, `cdn-shard-${sp.market}`);
  }
});

test("0.8.2 bundled shards and prebaked search-index have 30/30 US pricePlan, 0 bank FCF pollution, macros, 3 ETFs, indices, and lowercase aliases", () => {
  const usShard = require("../miniprogram/data/shards/us.js");
  const aShard = require("../miniprogram/data/shards/a.js");
  const searchIndex = require("../miniprogram/data/search-index.js");

  assert.equal(usShard.us.stocks.length, 30);
  assert.equal(usShard.us.stocks.filter((s) => s.pricePlan && s.pricePlan.buy > 0).length, 30, "all 30 bundled US stocks must carry fresh pricePlan");
  assert.ok(Array.isArray(usShard.globalMarkets?.calendar?.macros) && usShard.globalMarkets.calendar.macros.length >= 1, "globalMarkets.calendar.macros must be populated");

  const bankSet = new Set(["601398", "601939", "601288", "601988", "601328", "600036", "601166", "600000"]);
  for (const f of aShard.aShare.fundamentals) {
    const clean = String(f.code || "").replace(/\.(SH|SZ)$/i, "");
    if (bankSet.has(clean)) {
      assert.equal(f.freeCashFlowMargin, null, `bank ${f.code} freeCashFlowMargin must be null`);
      assert.equal(f.capitalExpenditure, null, `bank ${f.code} capitalExpenditure must be null`);
    }
  }

  const keys = new Set((searchIndex.rows || []).map((r) => r.key));
  for (const requiredKey of ["a:515180", "a:512890", "a:510880", "us:SPX", "us:IXIC", "us:DJI", "gold:track"]) {
    assert.ok(keys.has(requiredKey), `prebaked search-index must include ${requiredKey}`);
  }
  for (const kw of ["上海金", "木头姐", "桥水", "大空头", "红利低波", "上证红利", "标普500"]) {
    assert.ok(
      searchIndex.rows.some((r) => r.haystack.includes(kw.toLowerCase())),
      `prebaked search-index must match keyword ${kw}`,
    );
  }
});

test("0.8.6 cdn-transport resolves ESA edge-cacheable .json slice URLs, bypasses edge cache on force refresh, and keeps legacy API URL compatibility", async () => {
  const requestedUrls = [];
  const requestedHeaders = [];
  const transport = loadCjs("miniprogram/data/cdn-transport.js", {}, {
    wx: {
      request(opts) {
        requestedUrls.push(opts.url);
        requestedHeaders.push({ ...(opts.header || {}) });
        if (opts.header && opts.header["If-None-Match"] === 'W/"boot-v1"') {
          opts.success({ statusCode: 304, data: "", header: { ETag: 'W/"boot-v1"' } });
          return;
        }
        opts.success({
          statusCode: 200,
          data: { updatedAt: "2026-12-29T12:28:35.100Z", guruQuotes: { "00700.HK": { price: 510 } } },
          header: { ETag: /\/boot\.json(?:\?|$)/.test(opts.url) ? 'W/"boot-v1"' : 'W/"slice-v1"' },
        });
      },
    },
  });

  // 1. Both /mp/aurum/snapshot (?v=092 ESA cache key) and /aurum/snapshot are valid sharded static-slice base URLs
  for (const base of ["https://wenyue-sz.com/mp/aurum/snapshot", "https://wenyue-sz.com/aurum/snapshot"]) {
    const vSuffix = base.endsWith("/mp/aurum/snapshot") ? "?v=092" : "";
    assert.equal(transport.isValidCdnUrl(base), true);
    assert.equal(transport.isStaticSliceBaseUrl(base), true);
    assert.equal(transport.isShardedCdnUrl(base), true);
    assert.equal(transport.resolveCdnRequestUrl(base, { market: "boot" }), `${base}/boot.json${vSuffix}`);
    assert.equal(transport.resolveCdnRequestUrl(base, { market: "hk" }), `${base}/hk.json${vSuffix}`);
    assert.equal(transport.resolveCdnRequestUrl(base, { market: "us" }), `${base}/us.json${vSuffix}`);
    assert.equal(transport.resolveCdnRequestUrl(base, { market: "a" }), `${base}/a.json${vSuffix}`);
    assert.equal(transport.resolveCdnRequestUrl(base, { market: "gold" }), `${base}/gold.json${vSuffix}`);
    assert.equal(transport.resolveCdnRequestUrl(base, { market: "guru" }), `${base}/guru.json${vSuffix}`);
    assert.equal(transport.resolveCdnRequestUrl(base, {}), `${base}/full.json${vSuffix}`);
    const forceUrl = transport.resolveCdnRequestUrl(base, { market: "a", force: true });
    assert.match(forceUrl, /^https:\/\/wenyue-sz\.com\/aurum\/api\/live-snapshot\?market=a&t=\d+$/);
  }
  assert.equal(
    transport.resolveCdnRequestUrl("https://wenyue-sz.com/mp/aurum/snapshot?foo=1", { market: "boot" }),
    "https://wenyue-sz.com/mp/aurum/snapshot/boot.json?foo=1&v=092",
  );
  assert.equal(
    transport.resolveCdnRequestUrl("https://wenyue-sz.com/mp/aurum/snapshot?v=custom", { market: "boot" }),
    "https://wenyue-sz.com/mp/aurum/snapshot/boot.json?v=custom",
  );

  // 2. Legacy dynamic API URL and single .json URL remain 100% compatible
  assert.equal(transport.isShardedCdnUrl("https://wenyue-sz.com/aurum/api/live-snapshot"), true);
  assert.equal(transport.isStaticSliceBaseUrl("https://wenyue-sz.com/aurum/api/live-snapshot"), false);
  assert.equal(
    transport.resolveCdnRequestUrl("https://wenyue-sz.com/aurum/api/live-snapshot", { market: "boot" }),
    "https://wenyue-sz.com/aurum/api/live-snapshot?market=boot",
  );
  assert.equal(transport.isShardedCdnUrl("https://cdn.example.com/aurum/live-snapshot.json"), false);

  // 3. fetchBootFromCdn + ETag 304 + market slice + force refresh bypass
  const edgeBase = "https://wenyue-sz.com/mp/aurum/snapshot";
  const boot1 = await transport.fetchBootFromCdn(edgeBase);
  assert.equal(boot1.ok, true);
  assert.equal(requestedUrls.at(-1), `${edgeBase}/boot.json?v=092`);

  const boot2 = await transport.fetchBootFromCdn(edgeBase, { clientUpdatedAt: "2026-12-29T12:28:35.100Z" });
  assert.equal(boot2.ok, true);
  assert.equal(boot2.unchanged, true);
  assert.equal(boot2.cache, "cdn-304");
  assert.equal(requestedHeaders.at(-1)["If-None-Match"], 'W/"boot-v1"');

  const guruRes = await transport.fetchSnapshotFromCdn(edgeBase, { market: "guru" });
  assert.equal(guruRes.ok, true);
  assert.equal(requestedUrls.at(-1), `${edgeBase}/guru.json?v=092`);
  assert.equal(guruRes.data.guruQuotes["00700.HK"].price, 510);

  const forcedFull = await transport.fetchSnapshotFromCdn(edgeBase, { force: true });
  assert.equal(forcedFull.ok, true);
  assert.match(requestedUrls.at(-1), /^https:\/\/wenyue-sz\.com\/aurum\/api\/live-snapshot\?t=\d+$/);
  assert.equal(requestedHeaders.at(-1)["If-None-Match"], undefined);

  // 4. End-to-end store.js + real cdn-transport.js with static-slice base URL & guruQuotes propagation
  const bundle = freshFixture(-3 * hour);
  const newer = freshFixture(-0.5 * hour);
  const storeUrls = [];
  const storage = new Map();
  const realTransport = loadCjs("miniprogram/data/cdn-transport.js", {}, {
    wx: {
      request(opts) {
        storeUrls.push(opts.url);
        if (/\/boot\.json(?:\?|$)/.test(opts.url)) {
          opts.success({
            statusCode: 200,
            data: { kind: "boot", status: "live", updatedAt: newer.updatedAt, revisionAt: newer.updatedAt, subs: { guru: "15家大佬持仓" } },
            header: { ETag: 'W/"e2e-boot"' },
          });
          return;
        }
        if (/\/guru\.json(?:\?|$)/.test(opts.url)) {
          opts.success({
            statusCode: 200,
            data: {
              kind: "shard",
              market: "guru",
              status: "live",
              updatedAt: newer.updatedAt,
              revisionAt: newer.updatedAt,
              investors: clone(newer.investors),
              guruQuotes: { "00700.HK": { price: 525.5, changePercent: 1.9 } },
            },
            header: { ETag: 'W/"e2e-guru"' },
          });
          return;
        }
        opts.success({
          statusCode: 200,
          data: { kind: "shard", market: "a", status: "live", updatedAt: newer.updatedAt, aShare: clone(newer.aShare) },
          header: {},
        });
      },
    },
  });
  const e2eStore = loadCjs("miniprogram/data/store.js", {
    "./shards/meta": { status: "live", updatedAt: bundle.updatedAt, sources: bundle.sources || [], actionsFresh: true },
    "./shards/hk": { hk: clone(bundle.hk) },
    "./shards/us": { us: clone(bundle.us), globalMarkets: clone(bundle.globalMarkets) },
    "./shards/a": { aShare: clone(bundle.aShare) },
    "./shards/gold": { gold: clone(bundle.gold) },
    "./shards/guru": { investors: clone(bundle.investors) },
    "../config/runtime": { snapshotCdnUrl: edgeBase, freeDataDirectOnly: true },
    "./cdn-transport": realTransport,
  }, {
    wx: {
      canIUse: () => true,
      getStorageSync: (k) => storage.get(k) ?? null,
      setStorageSync: (k, v) => storage.set(k, v),
      setStorage: ({ key, data, success }) => { storage.set(key, data); if (typeof success === "function") success(); },
      removeStorage: ({ key }) => storage.delete(key),
    },
  });
  const guruUpdates = await new Promise((resolve) => {
    const out = [];
    e2eStore.loadSnapshot((s, src, m) => out.push({ snapshot: s, source: src, meta: m }), () => resolve(out), { market: "guru" });
  });
  assert.ok(storeUrls.includes(`${edgeBase}/boot.json?v=092`), "store must check static boot.json?v=092 first");
  assert.ok(storeUrls.includes(`${edgeBase}/guru.json?v=092`), "store must fetch static guru.json?v=092 slice");
  assert.equal(guruUpdates.at(-1).snapshot.guruQuotes["00700.HK"].price, 525.5, "guru.json guruQuotes must propagate through store");

  await new Promise((resolve) => {
    e2eStore.loadSnapshot(() => {}, resolve, { market: "a", force: true });
  });
  assert.match(storeUrls.at(-1), /^https:\/\/wenyue-sz\.com\/aurum\/api\/live-snapshot\?market=a&t=\d+$/, "force refresh must bypass static edge cache");
});
