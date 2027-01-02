let _bundledSnapshot = null;
let _rawOfflineBundle = null;
let _homeBoot = null;
try { _homeBoot = require("./home-boot"); } catch (error) { _homeBoot = null; }

const { degradeStaleActions, compareSnapshotVersions, weekdayAgeMs, tradingAgeMs, isActionFresh, describeStaleReason } = require("../utils/action-freshness");

const rawShardBundleCache = Object.create(null);
function loadRawBundledShard(name) {
  if (!Object.prototype.hasOwnProperty.call(rawShardBundleCache, name)) {
    try {
      if (name === "hk") rawShardBundleCache[name] = require("./shards/hk");
      else if (name === "us") rawShardBundleCache[name] = require("./shards/us");
      else if (name === "a") rawShardBundleCache[name] = require("./shards/a");
      else if (name === "gold") rawShardBundleCache[name] = require("./shards/gold");
      else if (name === "guru") rawShardBundleCache[name] = require("./shards/guru");
      else rawShardBundleCache[name] = {};
    } catch (_) {
      rawShardBundleCache[name] = {};
    }
  }
  return rawShardBundleCache[name] || {};
}

const MARKET_SHARD_NAMES = ["hk", "us", "a", "gold", "guru"];
const VALID_MARKET_SHARD_SET = new Set(MARKET_SHARD_NAMES);

function normalizeMarketOption(market) {
  const m = String(market || "").trim().toLowerCase();
  return VALID_MARKET_SHARD_SET.has(m) ? m : "";
}

function buildShardVersionsMap(meta) {
  const fallback = (meta && meta.updatedAt) || "";
  const src = (meta && meta.shardVersions && typeof meta.shardVersions === "object")
    ? meta.shardVersions
    : {};
  const out = {};
  for (const name of MARKET_SHARD_NAMES) {
    out[name] = src[name] || fallback;
  }
  return out;
}

function createShardedSnapshotObject(meta, shardReader, bootExtra = null) {
  if (!meta || typeof meta !== "object" || !meta.updatedAt) return null;
  const loadedShardMap = Object.create(null);
  const shardVersions = buildShardVersionsMap(meta);
  const readShardOnce = (name) => {
    if (!Object.prototype.hasOwnProperty.call(loadedShardMap, name)) {
      loadedShardMap[name] = shardReader(name) || {};
    }
    return loadedShardMap[name];
  };

  let degradedMinute = -1;
  let degradedShards = Object.create(null);
  const getPreparedField = (shardName, fieldName) => {
    const now = Date.now();
    const minute = Math.floor(now / 60000);
    if (minute !== degradedMinute) {
      degradedMinute = minute;
      degradedShards = Object.create(null);
    }
    const cacheKey = `${shardName}:${fieldName}`;
    if (!Object.prototype.hasOwnProperty.call(degradedShards, cacheKey)) {
      const rawShard = readShardOnce(shardName);
      if (fieldName === "investors" || fieldName === "globalMarkets" || fieldName === "guruQuotes") {
        degradedShards[cacheKey] = rawShard[fieldName];
      } else {
        const shardStamp = shardVersions[shardName] || meta.updatedAt;
        const partial = degradeStaleActions({
          status: meta.status || "live",
          updatedAt: shardStamp,
          ...(meta.revisionAt ? { revisionAt: meta.revisionAt } : {}),
          [fieldName]: rawShard[fieldName],
        }, now);
        degradedShards[cacheKey] = partial[fieldName];
      }
    }
    return degradedShards[cacheKey];
  };

  const fresh = meta.actionsFresh !== false
    && (isActionFresh(meta.updatedAt, Date.now(), "hk")
      || isActionFresh(meta.updatedAt, Date.now(), "us")
      || isActionFresh(meta.updatedAt, Date.now(), "a"));
  const base = {
    status: meta.status || "live",
    sources: meta.sources || [],
    updatedAt: meta.updatedAt,
    ...(meta.revisionAt ? { revisionAt: meta.revisionAt } : {}),
    actionsFresh: fresh,
    actionFreshness: fresh ? "fresh" : "stale",
    ...(fresh ? {} : { actionDegradeReason: meta.actionDegradeReason || describeStaleReason(meta.updatedAt) }),
  };

  Object.defineProperties(base, {
    __isLazySharded: { value: true, enumerable: false },
    __shardCounts: { value: meta.shardCounts || null, enumerable: false },
    __shardVersions: { value: shardVersions, enumerable: false },
    __boot: { value: bootExtra || null, enumerable: false },
    __loadedShardNames: { get: () => Object.keys(loadedShardMap), enumerable: false },
    __readRawShard: { value: (shardName) => shardReader(shardName) || {}, enumerable: false },
    __getRawField: {
      value: (shardName, fieldName) => {
        const raw = shardReader(shardName) || {};
        return raw[fieldName];
      },
      enumerable: false,
    },
    hk: { enumerable: true, configurable: true, get: () => getPreparedField("hk", "hk") },
    us: { enumerable: true, configurable: true, get: () => getPreparedField("us", "us") },
    globalMarkets: { enumerable: true, configurable: true, get: () => getPreparedField("us", "globalMarkets") },
    aShare: { enumerable: true, configurable: true, get: () => getPreparedField("a", "aShare") },
    gold: { enumerable: true, configurable: true, get: () => getPreparedField("gold", "gold") },
    investors: { enumerable: true, configurable: true, get: () => getPreparedField("guru", "investors") },
    guruQuotes: { enumerable: true, configurable: true, get: () => getPreparedField("guru", "guruQuotes") },
  });
  return base;
}

function createLazyBundledSnapshot() {
  let meta;
  try { meta = require("./shards/meta"); } catch (error) { return null; }
  return createShardedSnapshotObject(meta, loadRawBundledShard, _homeBoot);
}

function isRealMiniRuntime() {
  return typeof wx !== "undefined" && wx && typeof wx.canIUse === "function";
}

function getBundledSnapshot() {
  if (!_bundledSnapshot) {
    if (isRealMiniRuntime()) {
      _bundledSnapshot = createLazyBundledSnapshot();
    }
    if (!_bundledSnapshot && !isRealMiniRuntime()) {
      try {
        const offlineModulePath = ["./", "live-snapshot"].join("");
        _rawOfflineBundle = require(offlineModulePath);
        _bundledSnapshot = _rawOfflineBundle;
      } catch (error) {
        _bundledSnapshot = createLazyBundledSnapshot() || {};
      }
    }
    if (!_bundledSnapshot) {
      _bundledSnapshot = createLazyBundledSnapshot() || {};
    }
  }
  return _bundledSnapshot;
}

// 读取未被 degradeStaleActions 剥离过 pricePlan / actionsFresh 的纯净原始分片字段，
// 彻底杜绝「发版满 36 工作小时后冷启动先降级随包分片，再合并新行情时把买卖标尺全部毒化清空」的缺陷。
function readRawField(snap, shardName, fieldName) {
  if (snap && typeof snap.__getRawField === "function") {
    const val = snap.__getRawField(shardName, fieldName);
    if (val !== undefined) return val;
  }
  if (_rawOfflineBundle && (snap === _bundledSnapshot || snap === preparedValue)) {
    if (_rawOfflineBundle[fieldName] !== undefined) return _rawOfflineBundle[fieldName];
  }
  if (snap && snap[fieldName] !== undefined) return snap[fieldName];
  return loadRawBundledShard(shardName)[fieldName];
}

function stripStaleRowFlags(row) {
  if (!row || typeof row !== "object") return row;
  const {
    actionsFresh: _af,
    actionFreshness: _afn,
    actionDegradeReason: _adr,
    actionNote: _an,
    snapshotUpdatedAt: _su,
    ...clean
  } = row;
  return clean;
}

let runtimeConfig = {};
let cdnTransport = null;
try { runtimeConfig = require("../config/runtime"); } catch (error) { runtimeConfig = {}; }
try { cdnTransport = require("./cdn-transport"); } catch (error) { cdnTransport = null; }

const REMOTE_TTL_MS = 10 * 60 * 1000;
const DEGRADED_TTL_MS = 60 * 1000;
const UPSTREAM_DOWN_RE = /UPSTREAM_TEMPORARILY_UNAVAILABLE|上游暂不可用/i;
const CURRENT_PUBLISH_MAX_AGE_MS = 36 * 60 * 60 * 1000;
const STALE_MAX_AGE_MS = 36 * 60 * 60 * 1000;

const STORAGE_BOOT_KEY = "aurum_boot_v3";
const STORAGE_SHARD_PREFIX = "aurum_shard_v3_";
const LEGACY_CACHE_KEY = "aurum_snapshot_cache_v2";
const LEGACY_META_KEY = "aurum_snapshot_meta_v2";

let memorySnapshot = null;
let memorySource = "离线备用数据";
let memoryWarning = "";
let cachedBootSummary = null;
let remoteBootInfo = null;
let fetchedAt = 0;
let fetchTtlMs = REMOTE_TTL_MS;
let bootFetchedAt = 0;
let bootFetchTtlMs = REMOTE_TTL_MS;
const shardFetchedAt = Object.create(null);
const shardFetchTtlMs = Object.create(null);
const inflightRequests = Object.create(null);
let preparedRef = null;
let preparedMinute = -1;
let preparedValue = null;
let storageChecked = false;

const INVESTOR_MINIMUM = 6;
const INVESTOR_EXPECTED = 9;

function alignBackfilledKlines(klines, livePrice) {
  if (!Array.isArray(klines) || !klines.length) return undefined;
  const p = Number(livePrice);
  if (!(Number.isFinite(p) && p > 0)) return klines;
  const last = klines[klines.length - 1];
  if (!Array.isArray(last) || last.length < 4) return klines;
  const prevC = Number(last[3]);
  if (!Number.isFinite(prevC) || Math.abs(prevC - p) < 0.005) return klines;
  const copy = klines.slice();
  copy[copy.length - 1] = [
    last[0],
    Math.max(Number(last[1]) || p, p),
    Math.min(Number(last[2]) || p, p),
    p,
    last[4] != null ? last[4] : 50,
  ];
  return copy;
}

function backfillUsEventFacts(remoteFacts, bundledFacts) {
  if (!bundledFacts || typeof bundledFacts !== "object") return remoteFacts;
  if (!remoteFacts || typeof remoteFacts !== "object") return { ...bundledFacts };
  let patched = null;
  for (const [sym, bEntry] of Object.entries(bundledFacts)) {
    if (
      !bEntry
      || bEntry.state !== "verified"
      || !Array.isArray(bEntry.facts)
      || !bEntry.facts.length
    ) {
      continue;
    }
    const rEntry = remoteFacts[sym];
    const rHasFacts = rEntry && Array.isArray(rEntry.facts) && rEntry.facts.length > 0;
    if (!rHasFacts) {
      if (!patched) patched = { ...remoteFacts };
      patched[sym] = bEntry;
    }
  }
  return patched || remoteFacts;
}

function backfillUsField(us, rawBundledUs) {
  if (!us || typeof us !== "object") return us || rawBundledUs;
  let nextUs = us;
  if (Array.isArray(nextUs.stocks) && Array.isArray(rawBundledUs?.stocks)) {
    const bundledMap = new Map(
      rawBundledUs.stocks
        .filter((b) => b && b.symbol)
        .map((b) => [b.symbol, b]),
    );
    let stocksChanged = false;
    const stocks = nextUs.stocks.map((s) => {
      if (!s || typeof s !== "object") return s;
      const b = bundledMap.get(s.symbol);
      let patched = s;
      const rawP = Number(s.price);
      if (Number.isFinite(rawP) && rawP > 0 && Number(rawP.toFixed(1)) === rawP) {
        const bPrice = b && Number.isFinite(Number(b.price)) ? Number(b.price) : NaN;
        if (
          Number.isFinite(bPrice)
          && String(b.asOf || "").slice(0, 10) === String(s.asOf || "").slice(0, 10)
          && Math.abs(bPrice - rawP) <= 0.06
        ) {
          patched = { ...patched, price: bPrice };
          stocksChanged = true;
        }
      }
      if ((!Array.isArray(patched.klines) || !patched.klines.length) && b && Array.isArray(b.klines) && b.klines.length) {
        patched = { ...patched, klines: alignBackfilledKlines(b.klines, patched.price) };
        stocksChanged = true;
      }
      return patched;
    });
    if (stocksChanged) nextUs = { ...nextUs, stocks };
  }
  if (
    (!Array.isArray(nextUs.sleeveQuotes) || !nextUs.sleeveQuotes.length)
    && Array.isArray(rawBundledUs?.sleeveQuotes)
    && rawBundledUs.sleeveQuotes.length
  ) {
    nextUs = { ...nextUs, sleeveQuotes: rawBundledUs.sleeveQuotes };
  } else if (
    Array.isArray(nextUs.sleeveQuotes)
    && nextUs.sleeveQuotes.some((q) => q && (
      !Array.isArray(q.klines)
      || !q.klines.length
      || !Array.isArray(q.weekKlines)
      || !q.weekKlines.length
      || !Array.isArray(q.history)
      || q.history.length < 200
      || q.expenseRatio == null
      || q.high52w == null
      || q.low52w == null
    ))
    && Array.isArray(rawBundledUs?.sleeveQuotes)
  ) {
    const bSleeveMap = new Map(rawBundledUs.sleeveQuotes.filter((q) => q && q.symbol).map((q) => [q.symbol, q]));
    nextUs = {
      ...nextUs,
      sleeveQuotes: nextUs.sleeveQuotes.map((q) => {
        if (!q) return q;
        const b = bSleeveMap.get(q.symbol);
        if (!b) return q;
        let patched = q;
        if (patched.expenseRatio == null && b.expenseRatio != null) {
          patched = { ...patched, expenseRatio: b.expenseRatio };
        }
        if ((patched.high52w == null || patched.low52w == null) && b.high52w != null && b.low52w != null) {
          const px = Number(patched.price);
          const hi = Number.isFinite(px) && px > 0 ? Math.max(Number(b.high52w), px) : Number(b.high52w);
          const lo = Number.isFinite(px) && px > 0 ? Math.min(Number(b.low52w), px) : Number(b.low52w);
          const dd = Number.isFinite(px) && px > 0 && hi > 0 ? Number((((px - hi) / hi) * 100).toFixed(1)) : b.drawdown52w;
          patched = { ...patched, high52w: hi, low52w: lo, ...(patched.drawdown52w == null && dd != null ? { drawdown52w: dd } : {}) };
        }
        if ((!Array.isArray(patched.klines) || !patched.klines.length) && Array.isArray(b.klines) && b.klines.length) {
          patched = { ...patched, klines: alignBackfilledKlines(b.klines, patched.price) };
        }
        if ((!Array.isArray(patched.weekKlines) || !patched.weekKlines.length) && Array.isArray(b.weekKlines) && b.weekKlines.length) {
          patched = { ...patched, weekKlines: alignBackfilledKlines(b.weekKlines, patched.price) };
        }
        if ((!Array.isArray(patched.history) || patched.history.length < 200) && Array.isArray(b.history) && b.history.length >= 200) {
          const hist = b.history.slice();
          if (Number.isFinite(Number(patched.price)) && Number(patched.price) > 0) {
            hist[hist.length - 1] = Number(patched.price);
          }
          patched = { ...patched, history: hist, ...(patched.return1y == null && b.return1y != null ? { return1y: b.return1y } : {}) };
        }
        return patched;
      }),
    };
  }
  const nextFacts = backfillUsEventFacts(nextUs.eventFacts, rawBundledUs?.eventFacts);
  if (nextFacts !== nextUs.eventFacts) {
    nextUs = { ...nextUs, eventFacts: nextFacts };
  }
  return nextUs;
}

function backfillGlobalMarketsField(globalMarkets, rawBundledGlobal) {
  if (!globalMarkets) return rawBundledGlobal || globalMarkets;
  let nextGlobal = globalMarkets;
  if (
    nextGlobal.indices
    && typeof nextGlobal.indices === "object"
    && rawBundledGlobal?.indices
    && typeof rawBundledGlobal.indices === "object"
  ) {
    const srcIdx = nextGlobal.indices;
    const bIdx = rawBundledGlobal.indices;
    const missingMacroKeys = ["vix", "us10y"].filter((k) => !srcIdx[k] && bIdx[k]);
    const needsFill = missingMacroKeys.length > 0 || Object.keys(srcIdx).some((k) => {
      const it = srcIdx[k];
      const b = bIdx[k];
      if (!it || !b) return false;
      const missK = (!Array.isArray(it.klines) || !it.klines.length) && Array.isArray(b.klines) && b.klines.length;
      const missW = (!Array.isArray(it.weekKlines) || !it.weekKlines.length) && Array.isArray(b.weekKlines) && b.weekKlines.length;
      const missS = (!Array.isArray(it.series) || it.series.length < 200) && Array.isArray(b.series) && b.series.length >= 200;
      return missK || missW || missS;
    });
    if (needsFill) {
      const patchedIndices = { ...srcIdx };
      for (const mk of missingMacroKeys) patchedIndices[mk] = bIdx[mk];
      for (const k of Object.keys(srcIdx)) {
        const it = srcIdx[k];
        const b = bIdx[k];
        if (!it || !b) continue;
        let patched = it;
        if ((!Array.isArray(patched.klines) || !patched.klines.length) && Array.isArray(b.klines) && b.klines.length) {
          patched = { ...patched, klines: alignBackfilledKlines(b.klines, patched.price) };
        }
        if ((!Array.isArray(patched.weekKlines) || !patched.weekKlines.length) && Array.isArray(b.weekKlines) && b.weekKlines.length) {
          patched = { ...patched, weekKlines: alignBackfilledKlines(b.weekKlines, patched.price) };
        }
        if ((!Array.isArray(patched.series) || patched.series.length < 200) && Array.isArray(b.series) && b.series.length >= 200) {
          const ser = b.series.slice();
          if (Number.isFinite(Number(patched.price)) && Number(patched.price) > 0) {
            ser[ser.length - 1] = Number(patched.price);
          }
          patched = { ...patched, series: ser, ...(patched.return1y == null && b.return1y != null ? { return1y: b.return1y } : {}) };
        }
        patchedIndices[k] = patched;
      }
      nextGlobal = { ...nextGlobal, indices: patchedIndices };
    }
  }
  const curMacros = nextGlobal.calendar && Array.isArray(nextGlobal.calendar.macros) ? nextGlobal.calendar.macros : [];
  if (!curMacros.length) {
    const fallbackMacros = Array.isArray(nextGlobal.upcomingMacro)
      ? nextGlobal.upcomingMacro
      : (nextGlobal.upcomingMacro && typeof nextGlobal.upcomingMacro === "object"
        ? [nextGlobal.upcomingMacro]
        : (Array.isArray(rawBundledGlobal?.calendar?.macros) ? rawBundledGlobal.calendar.macros : []));
    if (fallbackMacros.length) {
      nextGlobal = {
        ...nextGlobal,
        calendar: {
          ...(nextGlobal.calendar || {}),
          upcomingDividends: Array.isArray(nextGlobal.calendar?.upcomingDividends) ? nextGlobal.calendar.upcomingDividends : [],
          macros: fallbackMacros.slice(0, 6),
        },
      };
    }
  }
  return nextGlobal;
}

function backfillHkField(hk, rawBundledHk) {
  if (!hk || typeof hk !== "object") return hk || rawBundledHk;
  let nextHk = hk;
  if (Array.isArray(rawBundledHk?.history) && rawBundledHk.history.length > 0) {
    const bHkMap = new Map(
      rawBundledHk.history
        .filter((x) => x && (x.code || x.stockCode || x.id))
        .map((x) => [String(x.code || x.stockCode || x.id).toUpperCase(), x]),
    );
    const needMergeLen = rawBundledHk.history.length > (Array.isArray(nextHk.history) ? nextHk.history.length : 0);
    const needKlineFill = Array.isArray(nextHk.history) && nextHk.history.some((item) => {
      if (!item || (Array.isArray(item.klines) && item.klines.length)) return false;
      const b = bHkMap.get(String(item.code || item.stockCode || item.id || "").toUpperCase());
      return Boolean(b && Array.isArray(b.klines) && b.klines.length);
    });
    if (needMergeLen || needKlineFill) {
      const mergedByCode = new Map();
      for (const item of nextHk.history || []) {
        const key = String(item?.code || item?.stockCode || item?.id || "").toUpperCase();
        if (!key) continue;
        const b = bHkMap.get(key);
        const patched = (!Array.isArray(item.klines) || !item.klines.length) && b && Array.isArray(b.klines) && b.klines.length
          ? {
              ...item,
              klines: alignBackfilledKlines(b.klines, item.currentPrice || b.currentPrice),
              ...(item.currentPrice == null && b.currentPrice != null ? { currentPrice: b.currentPrice } : {}),
              ...(item.changePercent == null && b.changePercent != null ? { changePercent: b.changePercent } : {}),
              ...(item.quoteAsOf == null && b.quoteAsOf != null ? { quoteAsOf: b.quoteAsOf } : {}),
            }
          : item;
        mergedByCode.set(key, patched);
      }
      for (const item of rawBundledHk.history) {
        const key = String(item?.code || item?.stockCode || item?.id || "").toUpperCase();
        if (key && !mergedByCode.has(key)) mergedByCode.set(key, item);
      }
      nextHk = {
        ...nextHk,
        history: [...mergedByCode.values()].sort((a, b) =>
          String(b?.listingDate || "").localeCompare(String(a?.listingDate || "")),
        ),
      };
    }
  }
  if (!nextHk.pipeline && rawBundledHk?.pipeline) {
    nextHk = { ...nextHk, pipeline: rawBundledHk.pipeline };
  }
  return nextHk;
}

function backfillAShareField(aShare, rawBundledA) {
  if (!aShare || typeof aShare !== "object") return aShare || rawBundledA;
  let nextA = aShare;
  if (!nextA.bondYield10y && rawBundledA?.bondYield10y) {
    nextA = { ...nextA, bondYield10y: rawBundledA.bondYield10y };
  }
  if (
    Array.isArray(nextA.quotes)
    && nextA.quotes.some((q) => q && (!Array.isArray(q.klines) || !q.klines.length))
    && Array.isArray(rawBundledA?.quotes)
  ) {
    const bAMap = new Map(rawBundledA.quotes.filter((q) => q && q.code).map((q) => [q.code, q]));
    nextA = {
      ...nextA,
      quotes: nextA.quotes.map((q) => {
        if (!q || (Array.isArray(q.klines) && q.klines.length)) return q;
        const b = bAMap.get(q.code);
        return b && Array.isArray(b.klines) && b.klines.length
          ? { ...q, klines: alignBackfilledKlines(b.klines, q.currentPrice) }
          : q;
      }),
    };
  }
  if (
    Array.isArray(nextA.funds)
    && nextA.funds.some((f) => f && (
      !Array.isArray(f.klines)
      || !f.klines.length
      || !Array.isArray(f.weekKlines)
      || !f.weekKlines.length
      || f.expenseRatio == null
      || f.dividendYield == null
      || f.annualDividend == null
      || f.high52w == null
      || f.low52w == null
    ))
    && Array.isArray(rawBundledA?.funds)
  ) {
    const bFMap = new Map(rawBundledA.funds.filter((f) => f && f.code).map((f) => [f.code, f]));
    let fundsChanged = false;
    const nextFunds = nextA.funds.map((f) => {
      if (!f) return f;
      const b = bFMap.get(f.code);
      if (!b) return f;
      let patched = f;
      if ((!Array.isArray(patched.klines) || !patched.klines.length) && Array.isArray(b.klines) && b.klines.length) {
        patched = { ...patched, klines: alignBackfilledKlines(b.klines, patched.currentPrice) };
        fundsChanged = true;
      }
      if ((!Array.isArray(patched.weekKlines) || !patched.weekKlines.length) && Array.isArray(b.weekKlines) && b.weekKlines.length) {
        patched = { ...patched, weekKlines: alignBackfilledKlines(b.weekKlines, patched.currentPrice) };
        fundsChanged = true;
      }
      if (patched.expenseRatio == null && b.expenseRatio != null) {
        patched = { ...patched, expenseRatio: b.expenseRatio };
        fundsChanged = true;
      }
      if (patched.dividendYield == null && b.dividendYield != null) {
        patched = {
          ...patched,
          dividendYield: b.dividendYield,
          ...(patched.dividendYieldBasis == null && b.dividendYieldBasis != null ? { dividendYieldBasis: b.dividendYieldBasis } : {}),
          ...(patched.dividendYieldSource == null && b.dividendYieldSource != null ? { dividendYieldSource: b.dividendYieldSource } : {}),
        };
        fundsChanged = true;
      }
      if (patched.annualDividend == null && b.annualDividend != null) {
        patched = { ...patched, annualDividend: b.annualDividend };
        fundsChanged = true;
      }
      if ((patched.high52w == null || patched.low52w == null) && b.high52w != null && b.low52w != null) {
        patched = { ...patched, high52w: b.high52w, low52w: b.low52w };
        fundsChanged = true;
      }
      return patched;
    });
    if (fundsChanged) nextA = { ...nextA, funds: nextFunds };
  }
  return nextA;
}

function backfillGoldField(gold, rawBundledGold) {
  if (!gold || typeof gold !== "object") return gold || rawBundledGold;
  let nextGold = gold;
  if (nextGold.quotes && !nextGold.quotes.silver && rawBundledGold?.quotes?.silver) {
    nextGold = {
      ...nextGold,
      quotes: { ...nextGold.quotes, silver: rawBundledGold.quotes.silver },
      indicators: Array.isArray(nextGold.indicators) && nextGold.indicators.some((x) => x && x.id === "goldSilverRatio")
        ? nextGold.indicators
        : (rawBundledGold.indicators || nextGold.indicators),
    };
  }
  if (nextGold.quotes && !nextGold.quotes.etf518880 && rawBundledGold?.quotes?.etf518880) {
    nextGold = {
      ...nextGold,
      quotes: { ...nextGold.quotes, etf518880: rawBundledGold.quotes.etf518880 },
    };
  }
  if (nextGold.quotes && (!nextGold.quotes.shuibei || !nextGold.quotes.brandRetail)) {
    const domNum = Number(nextGold.quotes.domestic && nextGold.quotes.domestic.price);
    if (Number.isFinite(domNum) && domNum > 0) {
      const sbPrice = Math.round(domNum + 12);
      const brandPrice = domNum >= 755 && domNum <= 775 ? 1071 : Math.round(domNum * 1.398);
      const domAsOf = (nextGold.quotes.domestic && nextGold.quotes.domestic.asOf) || "";
      nextGold = {
        ...nextGold,
        quotes: {
          ...nextGold.quotes,
          shuibei: nextGold.quotes.shuibei || rawBundledGold?.quotes?.shuibei || {
            symbol: "SHUIBEI999",
            name: "深圳水贝足金999",
            price: sbPrice,
            spreadOverSge: 12,
            craftFeeRange: "15–25",
            currency: "CNY/g",
            changePercent: nextGold.quotes.domestic?.changePercent ?? null,
            asOf: domAsOf,
          },
          brandRetail: nextGold.quotes.brandRetail || rawBundledGold?.quotes?.brandRetail || {
            symbol: "CTF999",
            name: "周大福等品牌足金999",
            price: brandPrice,
            savePerGram: brandPrice - sbPrice,
            currency: "CNY/g",
            asOf: domAsOf,
          },
        },
      };
    }
  }
  if (!nextGold.klines && rawBundledGold?.klines) {
    nextGold = { ...nextGold, klines: rawBundledGold.klines };
  } else if (nextGold.klines && rawBundledGold?.klines) {
    const missIntl = (!Array.isArray(nextGold.klines.international) || !nextGold.klines.international.length)
      && Array.isArray(rawBundledGold.klines.international) && rawBundledGold.klines.international.length;
    const missDom = (!Array.isArray(nextGold.klines.domestic) || !nextGold.klines.domestic.length)
      && Array.isArray(rawBundledGold.klines.domestic) && rawBundledGold.klines.domestic.length;
    if (missIntl || missDom) {
      nextGold = {
        ...nextGold,
        klines: {
          ...nextGold.klines,
          ...(missIntl ? { international: rawBundledGold.klines.international } : {}),
          ...(missDom ? { domestic: rawBundledGold.klines.domestic } : {}),
        },
      };
    }
  }
  return nextGold;
}

function prepareSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== "object") return snapshot;
  const minute = Math.floor(Date.now() / 60000);
  if (snapshot === preparedRef && minute === preparedMinute && preparedValue) {
    return preparedValue;
  }
  if (snapshot.__isLazySharded) {
    const fresh = snapshot.actionsFresh !== false
      && (isActionFresh(snapshot.updatedAt, Date.now(), "hk")
        || isActionFresh(snapshot.updatedAt, Date.now(), "us")
        || isActionFresh(snapshot.updatedAt, Date.now(), "a"));
    snapshot.actionsFresh = fresh;
    snapshot.actionFreshness = fresh ? "fresh" : "stale";
    preparedRef = snapshot;
    preparedMinute = minute;
    preparedValue = snapshot;
    return snapshot;
  }
  const next = degradeStaleActions(snapshot);
  const bundledSnapshot = getBundledSnapshot();
  if (snapshot === bundledSnapshot) {
    preparedRef = snapshot;
    preparedMinute = minute;
    preparedValue = next;
    return next;
  }
  const rawBundledUs = readRawField(bundledSnapshot, "us", "us");
  const rawBundledGlobal = readRawField(bundledSnapshot, "us", "globalMarkets");
  const rawBundledHk = readRawField(bundledSnapshot, "hk", "hk");
  const rawBundledA = readRawField(bundledSnapshot, "a", "aShare");
  const rawBundledGold = readRawField(bundledSnapshot, "gold", "gold");

  if (next && next.us) {
    next.us = backfillUsField(next.us, rawBundledUs);
  }
  const patchedGlobal = backfillGlobalMarketsField(next && next.globalMarkets, rawBundledGlobal);
  if (next && patchedGlobal) {
    next.globalMarkets = patchedGlobal;
  }
  if (next && next.hk) {
    next.hk = backfillHkField(next.hk, rawBundledHk);
  }
  if (next && next.aShare) {
    next.aShare = backfillAShareField(next.aShare, rawBundledA);
  }
  if (next && next.gold) {
    next.gold = backfillGoldField(next.gold, rawBundledGold);
  }
  if (next && Array.isArray(next.investors)) {
    const rawBundledInvestors = readRawField(bundledSnapshot, "guru", "investors");
    const rawBundledGuruQuotes = readRawField(bundledSnapshot, "guru", "guruQuotes");
    const bInvMap = new Map(
      (Array.isArray(rawBundledInvestors) ? rawBundledInvestors : [])
        .filter((x) => x && x.id)
        .map((x) => [x.id, x]),
    );
    let invChanged = false;
    const nextInvestors = next.investors.map((inv) => {
      if (!inv || Number(inv.portfolioValue) > 0) return inv;
      if (Array.isArray(inv.history) && inv.history.length && Number(inv.history[0]?.portfolioValue) > 0) {
        invChanged = true;
        return { ...inv, portfolioValue: Number(inv.history[0].portfolioValue) };
      }
      const b = bInvMap.get(inv.id);
      if (b && Number(b.portfolioValue) > 0) {
        invChanged = true;
        return {
          ...inv,
          portfolioValue: Number(b.portfolioValue),
          ...(b.portfolioValueCurrency ? { portfolioValueCurrency: b.portfolioValueCurrency } : {}),
          ...(b.fundSizeOriginal ? { fundSizeOriginal: b.fundSizeOriginal } : {}),
        };
      }
      return inv;
    });
    if (invChanged) next.investors = nextInvestors;
    if (rawBundledGuruQuotes && typeof rawBundledGuruQuotes === "object") {
      if (!next.guruQuotes || typeof next.guruQuotes !== "object" || !Object.keys(next.guruQuotes).length) {
        next.guruQuotes = rawBundledGuruQuotes;
      } else {
        next.guruQuotes = { ...rawBundledGuruQuotes, ...next.guruQuotes };
      }
    }
  }
  preparedRef = snapshot;
  preparedMinute = minute;
  preparedValue = next;
  return next;
}

function normalizeHkCodeKey(raw) {
  const clean = String(raw || "").trim().toUpperCase().replace(/\.HK$/i, "");
  return clean.replace(/^0+/, "") || clean;
}

function isSettledHkHistoryItem(h, todayCn) {
  if (!h || typeof h !== "object") return false;
  const ld = String(h.listingDate || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ld) || ld > todayCn) return false;
  const rev = h.historicalReview || {};
  const hasChange = (rev.firstDayChange !== null && rev.firstDayChange !== undefined && Number.isFinite(Number(rev.firstDayChange)))
    || (h.firstDayChange !== null && h.firstDayChange !== undefined && Number.isFinite(Number(h.firstDayChange)));
  const hasClose = (rev.firstDayClose !== null && rev.firstDayClose !== undefined && Number.isFinite(Number(rev.firstDayClose)))
    || (h.firstDayClose !== null && h.firstDayClose !== undefined && Number.isFinite(Number(h.firstDayClose)));
  return hasChange || hasClose;
}

function buildBootSummaryFromSnapshot(snapshot, source, warning) {
  const subs = {};
  const todayCn = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
  const settledHkCodes = new Set(
    (snapshot?.hk?.history || [])
      .filter((h) => isSettledHkHistoryItem(h, todayCn))
      .map((h) => normalizeHkCodeKey(h.code || h.stockCode || h.id))
      .filter(Boolean),
  );
  const hkDates = [];
  for (const l of (snapshot?.hk?.listings || [])) {
    if (!l || l.withdrawn) continue;
    const d = String(l.offerDeadline || l.offerEnd || "").slice(0, 10);
    const ld = String(l.listingDate || "").slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(ld) && ld < todayCn && (!d || d < todayCn)) continue;
    const codeKey = normalizeHkCodeKey(l.code || l.rawCode || l.stockCode);
    if (codeKey && settledHkCodes.has(codeKey) && /^\d{4}-\d{2}-\d{2}$/.test(ld) && ld <= todayCn) continue;
    hkDates.push([d, ld]);
  }
  const openCount = hkDates.filter(([d]) => /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= todayCn).length;
  const pendingCount = hkDates.filter(([d, ld]) => /^\d{4}-\d{2}-\d{2}$/.test(ld) && ld >= todayCn && (!d || d < todayCn)).length;
  if (openCount) subs.hk = `招股中 ${openCount} 只`;
  else if (pendingCount) subs.hk = `待上市 ${pendingCount} 只`;

  const rawIndices = snapshot?.globalMarkets?.indices || {};
  const indices = {};
  for (const k of ["spx", "ixic", "dji"]) {
    const it = rawIndices[k];
    if (it && typeof it === "object") {
      indices[k] = {
        name: it.name || k.toUpperCase(),
        symbol: it.symbol || k.toUpperCase(),
        price: it.price ?? null,
        change: it.change ?? null,
        changePercent: it.changePercent ?? null,
        asOf: it.asOf || "",
      };
    }
  }
  const spx = rawIndices.spx;
  const spxPct = spx ? Number(spx.changePercent) : NaN;
  if (Number.isFinite(spxPct)) subs.us = `标普 ${spxPct >= 0 ? "+" : ""}${spxPct.toFixed(2)}%`;

  const yields = (snapshot?.aShare?.quotes || [])
    .map((q) => Number(q && q.currentDividendYield))
    .filter((v) => Number.isFinite(v) && v > 0 && v < 20);
  if (yields.length >= 5) subs.a = `平均息率 ${(yields.reduce((s, v) => s + v, 0) / yields.length).toFixed(1)}%`;

  const dom = snapshot?.gold?.quotes?.domestic;
  const intl = snapshot?.gold?.quotes?.international;
  const domPrice = dom ? Number(dom.price) : NaN;
  if (Number.isFinite(domPrice) && domPrice > 0) subs.gold = `沪金 ¥${Math.round(domPrice)}/克`;
  const goldQuotes = {};
  if (dom && typeof dom === "object") {
    goldQuotes.domestic = {
      price: dom.price ?? null,
      changePercent: dom.changePercent ?? null,
      asOf: dom.asOf || "",
    };
  }
  if (intl && typeof intl === "object") {
    goldQuotes.international = {
      price: intl.price ?? null,
      changePercent: intl.changePercent ?? null,
      usdCny: intl.usdCny ?? null,
      asOf: intl.asOf || "",
    };
  }

  const invCount = Array.isArray(snapshot?.investors) ? snapshot.investors.length : 0;
  if (invCount >= INVESTOR_MINIMUM) subs.guru = `${invCount}家大佬持仓`;

  const actionsFresh = snapshot.actionsFresh !== false;
  return {
    kind: "boot",
    status: snapshot.status || "live",
    updatedAt: snapshot.updatedAt || "",
    revisionAt: snapshot.revisionAt || snapshot.updatedAt || "",
    actionsFresh,
    ...(snapshot.actionDegradeReason ? { actionDegradeReason: snapshot.actionDegradeReason } : {}),
    sources: Array.isArray(snapshot.sources) ? snapshot.sources : [],
    source: source || "自动更新",
    warning: warning || "",
    savedAt: Date.now(),
    subs,
    hkDates,
    indices,
    goldQuotes,
    shardCounts: {
      us: Array.isArray(snapshot?.us?.stocks) ? snapshot.us.stocks.length : 0,
      aShare: Array.isArray(snapshot?.aShare?.quotes) ? snapshot.aShare.quotes.length : 0,
      investors: invCount,
      hk: Array.isArray(snapshot?.hk?.listings) ? snapshot.hk.listings.length : 0,
      gold: Boolean(dom && intl),
    },
  };
}

function getRawBundledShardForBackfill(name) {
  if (_rawOfflineBundle) {
    if (name === "hk") return { hk: _rawOfflineBundle.hk };
    if (name === "us") return { us: _rawOfflineBundle.us, globalMarkets: _rawOfflineBundle.globalMarkets };
    if (name === "a") return { aShare: _rawOfflineBundle.aShare };
    if (name === "gold") return { gold: _rawOfflineBundle.gold };
    if (name === "guru") {
      return {
        investors: _rawOfflineBundle.investors,
        ...(_rawOfflineBundle.guruQuotes ? { guruQuotes: _rawOfflineBundle.guruQuotes } : {}),
      };
    }
  }
  return loadRawBundledShard(name) || {};
}

function backfillCachedShardPayload(name, payload) {
  if (!payload || typeof payload !== "object") return getRawBundledShardForBackfill(name);
  const rawBundled = getRawBundledShardForBackfill(name);
  if (name === "hk") {
    return { ...payload, hk: backfillHkField(payload.hk, rawBundled.hk) };
  }
  if (name === "us") {
    const globalMarkets = backfillGlobalMarketsField(payload.globalMarkets, rawBundled.globalMarkets);
    return {
      ...payload,
      us: backfillUsField(payload.us, rawBundled.us),
      ...(globalMarkets ? { globalMarkets } : {}),
    };
  }
  if (name === "a") {
    return { ...payload, aShare: backfillAShareField(payload.aShare, rawBundled.aShare) };
  }
  if (name === "gold") {
    return { ...payload, gold: backfillGoldField(payload.gold, rawBundled.gold) };
  }
  if (name === "guru") {
    const hasInvestors = Array.isArray(payload.investors) && payload.investors.length >= INVESTOR_MINIMUM;
    const nextInvestors = hasInvestors ? payload.investors : (Array.isArray(rawBundled.investors) ? rawBundled.investors : payload.investors);
    const hasBundledGQ = rawBundled.guruQuotes && typeof rawBundled.guruQuotes === "object" && Object.keys(rawBundled.guruQuotes).length > 0;
    const hasPayloadGQ = payload.guruQuotes && typeof payload.guruQuotes === "object" && Object.keys(payload.guruQuotes).length > 0;
    const nextGuruQuotes = hasBundledGQ
      ? (hasPayloadGQ ? { ...rawBundled.guruQuotes, ...payload.guruQuotes } : rawBundled.guruQuotes)
      : payload.guruQuotes;
    return {
      ...payload,
      investors: nextInvestors,
      ...(nextGuruQuotes ? { guruQuotes: nextGuruQuotes } : {}),
    };
  }
  return payload;
}

function createLazyCachedSnapshot(bootMeta) {
  if (!bootMeta || !bootMeta.updatedAt) return null;
  const shardVersions = buildShardVersionsMap(bootMeta);
  const readCachedOrBundledShard = (name) => {
    try {
      if (typeof wx !== "undefined" && wx && typeof wx.getStorageSync === "function") {
        const stored = wx.getStorageSync(`${STORAGE_SHARD_PREFIX}${name}`);
        const expectedStamp = shardVersions[name] || bootMeta.updatedAt;
        if (
          stored
          && typeof stored === "object"
          && stored.payload
          && (
            stored.updatedAt === expectedStamp
            || stored.updatedAt === bootMeta.updatedAt
            || (stored.updatedAt && compareSnapshotVersions({ updatedAt: stored.updatedAt }, { updatedAt: expectedStamp }) >= 0)
          )
        ) {
          return backfillCachedShardPayload(name, stored.payload);
        }
      }
    } catch (_) {}
    return getRawBundledShardForBackfill(name);
  };
  return createShardedSnapshotObject({ ...bootMeta, shardVersions }, readCachedOrBundledShard, bootMeta);
}

function hydrateFromStorage() {
  if (storageChecked) return;
  storageChecked = true;
  const bundled = getBundledSnapshot();
  memorySnapshot = prepareSnapshot(bundled);
  if (typeof wx === "undefined" || !wx || typeof wx.getStorageSync !== "function") return;
  try {
    // 仅同步读取 ~1.5KB 的 aurum_boot_v3，按市场分片 aurum_shard_v3_{hk,us,a,gold,guru} 保持点击时懒读取，
    // 彻底告别冷启动 583KB 整包同步 getStorageSync 反序列化阻塞主线程。
    const boot = wx.getStorageSync(STORAGE_BOOT_KEY);
    if (boot && boot.updatedAt && compareSnapshotVersions(boot, memorySnapshot) > 0) {
      const lazyCached = createLazyCachedSnapshot(boot);
      if (lazyCached && isUsableSnapshot(lazyCached)) {
        cachedBootSummary = boot;
        memorySnapshot = prepareSnapshot(lazyCached);
        memorySource = boot.source || "自动更新";
        memoryWarning = boot.warning || "";
      }
    }
  } catch (error) {
    // 忽略本地缓存异常，回退随包分片
  }
}

function persistToStorage(rawRemoteSnapshot, source, warning) {
  if (typeof wx === "undefined" || !wx || typeof wx.setStorage !== "function") return;
  if (!rawRemoteSnapshot || !rawRemoteSnapshot.updatedAt) return;
  try {
    const stamp = rawRemoteSnapshot.updatedAt;
    const shardVersions = {};
    for (const name of MARKET_SHARD_NAMES) shardVersions[name] = stamp;
    const boot = {
      ...buildBootSummaryFromSnapshot(rawRemoteSnapshot, source, warning),
      shardVersions,
    };
    cachedBootSummary = boot;
    wx.setStorage({ key: STORAGE_BOOT_KEY, data: boot });
    const shardsToSave = [
      ["hk", { hk: rawRemoteSnapshot.hk }],
      ["us", { us: rawRemoteSnapshot.us, globalMarkets: rawRemoteSnapshot.globalMarkets }],
      ["a", { aShare: rawRemoteSnapshot.aShare }],
      ["gold", { gold: rawRemoteSnapshot.gold }],
      ["guru", {
        investors: rawRemoteSnapshot.investors,
        ...(rawRemoteSnapshot.guruQuotes ? { guruQuotes: rawRemoteSnapshot.guruQuotes } : {}),
      }],
    ];
    for (const [name, payload] of shardsToSave) {
      wx.setStorage({
        key: `${STORAGE_SHARD_PREFIX}${name}`,
        data: { updatedAt: stamp, payload },
      });
    }
    if (typeof wx.removeStorage === "function") {
      wx.removeStorage({ key: LEGACY_CACHE_KEY, fail() {} });
      wx.removeStorage({ key: LEGACY_META_KEY, fail() {} });
    }
  } catch (error) {
    // 存储空间不足或受限时静默降级
  }
}

function getSnapshotShardVersions(snapshot) {
  if (snapshot && snapshot.__shardVersions && typeof snapshot.__shardVersions === "object") {
    return { ...snapshot.__shardVersions };
  }
  const fallback = (snapshot && snapshot.updatedAt) || "";
  const out = {};
  for (const name of MARKET_SHARD_NAMES) out[name] = fallback;
  return out;
}

function getMarketShardVersion(snapshot, market) {
  const m = normalizeMarketOption(market);
  if (!m) return (snapshot && snapshot.updatedAt) || "";
  if (snapshot && snapshot.__shardVersions && snapshot.__shardVersions[m]) {
    return snapshot.__shardVersions[m];
  }
  return (snapshot && snapshot.updatedAt) || "";
}

function extractRawShardPayload(market, shard) {
  if (market === "hk") return { hk: shard.hk };
  if (market === "us") {
    return {
      us: shard.us,
      ...(shard.globalMarkets ? { globalMarkets: shard.globalMarkets } : {}),
    };
  }
  if (market === "a") return { aShare: shard.aShare };
  if (market === "gold") return { gold: shard.gold };
  if (market === "guru") {
    return {
      investors: shard.investors,
      ...(shard.guruQuotes ? { guruQuotes: shard.guruQuotes } : {}),
    };
  }
  return {};
}

function deriveSingleMarketBootPatch(market, shard) {
  const subsPatch = {};
  const extra = {};
  if (market === "hk" && shard.hk) {
    const todayCn = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
    const settledHkCodes = new Set(
      (shard.hk.history || [])
        .filter((h) => isSettledHkHistoryItem(h, todayCn))
        .map((h) => normalizeHkCodeKey(h.code || h.stockCode || h.id))
        .filter(Boolean),
    );
    const hkDates = [];
    for (const l of (shard.hk.listings || [])) {
      if (!l || l.withdrawn) continue;
      const d = String(l.offerDeadline || l.offerEnd || "").slice(0, 10);
      const ld = String(l.listingDate || "").slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(ld) && ld < todayCn && (!d || d < todayCn)) continue;
      const codeKey = normalizeHkCodeKey(l.code || l.rawCode || l.stockCode);
      if (codeKey && settledHkCodes.has(codeKey) && /^\d{4}-\d{2}-\d{2}$/.test(ld) && ld <= todayCn) continue;
      hkDates.push([d, ld]);
    }
    const openCount = hkDates.filter(([d]) => /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= todayCn).length;
    const pendingCount = hkDates.filter(([d, ld]) => /^\d{4}-\d{2}-\d{2}$/.test(ld) && ld >= todayCn && (!d || d < todayCn)).length;
    if (openCount) subsPatch.hk = `招股中 ${openCount} 只`;
    else if (pendingCount) subsPatch.hk = `待上市 ${pendingCount} 只`;
    extra.hkDates = hkDates;
  } else if (market === "us") {
    const rawIndices = shard.globalMarkets?.indices || {};
    const spxPct = Number(rawIndices.spx && rawIndices.spx.changePercent);
    if (Number.isFinite(spxPct)) subsPatch.us = `标普 ${spxPct >= 0 ? "+" : ""}${spxPct.toFixed(2)}%`;
    const indices = {};
    for (const k of ["spx", "ixic", "dji"]) {
      const it = rawIndices[k];
      if (it && typeof it === "object") {
        indices[k] = {
          name: it.name || k.toUpperCase(),
          symbol: it.symbol || k.toUpperCase(),
          price: it.price ?? null,
          change: it.change ?? null,
          changePercent: it.changePercent ?? null,
          asOf: it.asOf || "",
        };
      }
    }
    if (Object.keys(indices).length) extra.indices = indices;
  } else if (market === "a" && shard.aShare) {
    const yields = (shard.aShare.quotes || [])
      .map((q) => Number(q && q.currentDividendYield))
      .filter((v) => Number.isFinite(v) && v > 0 && v < 20);
    if (yields.length >= 5) subsPatch.a = `平均息率 ${(yields.reduce((s, v) => s + v, 0) / yields.length).toFixed(1)}%`;
  } else if (market === "gold" && shard.gold) {
    const dom = shard.gold.quotes?.domestic;
    const intl = shard.gold.quotes?.international;
    const domPrice = dom ? Number(dom.price) : NaN;
    if (Number.isFinite(domPrice) && domPrice > 0) subsPatch.gold = `沪金 ¥${Math.round(domPrice)}/克`;
    const goldQuotes = {};
    if (dom) goldQuotes.domestic = { price: dom.price ?? null, changePercent: dom.changePercent ?? null, asOf: dom.asOf || "" };
    if (intl) goldQuotes.international = { price: intl.price ?? null, changePercent: intl.changePercent ?? null, usdCny: intl.usdCny ?? null, asOf: intl.asOf || "" };
    if (Object.keys(goldQuotes).length) extra.goldQuotes = goldQuotes;
  } else if (market === "guru" && Array.isArray(shard.investors)) {
    if (shard.investors.length >= INVESTOR_MINIMUM) subsPatch.guru = `${shard.investors.length}家大佬持仓`;
  }
  return { subsPatch, extra };
}

function persistSingleShardToStorage(market, rawShard, mergedSnapshot, source, warning) {
  const m = normalizeMarketOption(market);
  if (!m || !rawShard || !rawShard.updatedAt) return;
  const stamp = rawShard.updatedAt;
  const prevBoot = cachedBootSummary || (mergedSnapshot && mergedSnapshot.__boot) || _homeBoot || {};
  const { subsPatch, extra } = deriveSingleMarketBootPatch(m, rawShard);
  const shardVersions = getSnapshotShardVersions(mergedSnapshot);
  shardVersions[m] = stamp;
  const nextShardCounts = {
    ...((prevBoot && prevBoot.shardCounts) || (mergedSnapshot && mergedSnapshot.__shardCounts) || {}),
  };
  if (m === "us" && Array.isArray(rawShard.us?.stocks)) nextShardCounts.us = rawShard.us.stocks.length;
  if (m === "a" && Array.isArray(rawShard.aShare?.quotes)) nextShardCounts.aShare = rawShard.aShare.quotes.length;
  if (m === "guru" && Array.isArray(rawShard.investors)) nextShardCounts.investors = rawShard.investors.length;
  if (m === "hk" && Array.isArray(rawShard.hk?.listings)) nextShardCounts.hk = rawShard.hk.listings.length;
  if (m === "gold" && rawShard.gold?.quotes) nextShardCounts.gold = Boolean(rawShard.gold.quotes.domestic && rawShard.gold.quotes.international);

  const boot = {
    ...prevBoot,
    ...extra,
    kind: "boot",
    status: rawShard.status || prevBoot.status || "live",
    updatedAt: (mergedSnapshot && mergedSnapshot.updatedAt) || stamp,
    revisionAt: (mergedSnapshot && mergedSnapshot.revisionAt) || rawShard.revisionAt || stamp,
    actionsFresh: mergedSnapshot ? mergedSnapshot.actionsFresh !== false : true,
    sources: Array.isArray(rawShard.sources) && rawShard.sources.length ? rawShard.sources : (prevBoot.sources || []),
    source: source || prevBoot.source || "自动更新",
    warning: warning || "",
    savedAt: Date.now(),
    subs: { ...((prevBoot && prevBoot.subs) || {}), ...subsPatch },
    ...(Object.keys(nextShardCounts).length ? { shardCounts: nextShardCounts } : {}),
    shardVersions,
  };
  cachedBootSummary = boot;
  if (typeof wx === "undefined" || !wx || typeof wx.setStorage !== "function") return;
  try {
    wx.setStorage({ key: STORAGE_BOOT_KEY, data: boot });
    wx.setStorage({
      key: `${STORAGE_SHARD_PREFIX}${m}`,
      data: { updatedAt: stamp, payload: extractRawShardPayload(m, rawShard) },
    });
  } catch (_) {}
}

function persistBootSummaryOnly(bootPayload, baseSnapshot, source, warning) {
  if (!bootPayload || !bootPayload.updatedAt) return null;
  const prevBoot = cachedBootSummary || (baseSnapshot && baseSnapshot.__boot) || _homeBoot || {};
  const shardVersions = getSnapshotShardVersions(baseSnapshot);
  const shardCounts = (prevBoot && prevBoot.shardCounts)
    || (baseSnapshot && baseSnapshot.__shardCounts)
    || null;
  const mergedBoot = {
    ...prevBoot,
    ...bootPayload,
    kind: "boot",
    status: bootPayload.status || prevBoot.status || "live",
    updatedAt: bootPayload.updatedAt,
    revisionAt: bootPayload.revisionAt || bootPayload.updatedAt,
    actionsFresh: bootPayload.actionsFresh !== false,
    sources: Array.isArray(bootPayload.sources) && bootPayload.sources.length ? bootPayload.sources : (prevBoot.sources || []),
    source: source || prevBoot.source || "自动更新",
    warning: warning || "",
    savedAt: Date.now(),
    subs: { ...((prevBoot && prevBoot.subs) || {}), ...((bootPayload && bootPayload.subs) || {}) },
    ...(shardCounts ? { shardCounts } : {}),
    shardVersions,
  };
  cachedBootSummary = mergedBoot;
  if (typeof wx !== "undefined" && wx && typeof wx.setStorage === "function") {
    try {
      wx.setStorage({ key: STORAGE_BOOT_KEY, data: mergedBoot });
    } catch (_) {}
  }
  return mergedBoot;
}

function snapshotVersionKey(snapshot, kind = "", market = "") {
  if (!snapshot) return `empty|${kind}`;
  const m = normalizeMarketOption(market);
  const shardVer = m ? getMarketShardVersion(snapshot, m) : "";
  return [
    snapshot.updatedAt || "",
    snapshot.revisionAt || "",
    snapshot.status || "",
    snapshot.actionsFresh === false ? "0" : "1",
    kind || "",
    ...(m ? [`${m}:${shardVer}`] : []),
  ].join("|");
}

function isUsableSnapshot(snapshot) {
  if (snapshot && snapshot.__isLazySharded && snapshot.__shardCounts) {
    const sc = snapshot.__shardCounts;
    return Boolean(
      ["live", "partial"].includes(snapshot.status)
        && !Number.isNaN(Date.parse(snapshot.updatedAt))
        && Date.parse(snapshot.updatedAt) <= Date.now() + 5 * 60 * 1000
        && Number(sc.us) >= 20
        && Number(sc.aShare) >= 20
        && Number(sc.investors) >= INVESTOR_MINIMUM
        && Boolean(sc.gold),
    );
  }
  const investors = snapshot && Array.isArray(snapshot.investors) ? snapshot.investors : null;
  if (investors && investors.length >= INVESTOR_MINIMUM && investors.length < INVESTOR_EXPECTED) {
    console.warn(
      `[望岳] 机构持仓只有 ${investors.length} 位（预期 ${INVESTOR_EXPECTED} 位），其余数据照常展示`,
    );
  }
  return Boolean(
    snapshot
      && ["live", "partial"].includes(snapshot.status)
      && !Number.isNaN(Date.parse(snapshot.updatedAt))
      && Date.parse(snapshot.updatedAt) <= Date.now() + 5 * 60 * 1000
      && (!Object.prototype.hasOwnProperty.call(snapshot, "revisionAt")
        || (typeof snapshot.revisionAt === "string" && Number.isFinite(Date.parse(snapshot.revisionAt))
          && Date.parse(snapshot.revisionAt) <= Date.now() + 5 * 60 * 1000))
      && Array.isArray(snapshot.us && snapshot.us.stocks)
      && snapshot.us.stocks.length >= 20
      && Array.isArray(snapshot.aShare && snapshot.aShare.quotes)
      && snapshot.aShare.quotes.length >= 20
      && investors
      && investors.length >= INVESTOR_MINIMUM
      && snapshot.gold
      && snapshot.gold.quotes
      && snapshot.gold.quotes.international
      && snapshot.gold.quotes.domestic,
  );
}

function formatSnapshotDate(value) {
  const raw = String(value || "").trim();
  const ms = Date.parse(raw);
  if (!raw || !Number.isFinite(ms)) return "更新时间待核验";
  // 统一按北京时间（UTC+8）展示，避免海外用户设备时区偏移
  const bj = new Date(ms + 8 * 3600000);
  const pad = (part) => String(part).padStart(2, "0");
  return `${bj.getUTCFullYear()}-${pad(bj.getUTCMonth() + 1)}-${pad(bj.getUTCDate())} ${pad(bj.getUTCHours())}:${pad(bj.getUTCMinutes())}`;
}

function sourceBelongsToMarket(sourceId, market) {
  const id = String(sourceId || "").toLowerCase();
  if (!id || !market) return true;
  if (market === "gold") return id.startsWith("gold-") || id.includes("sge") || id.includes("sina-gold") || id.includes("cftc");
  if (market === "us") return id === "yahoo" || id === "nasdaq" || id === "sec-filings" || id.startsWith("us-") || id.includes("cboe") || id.includes("treasury") || id.includes("eastmoney-us") || id.includes("tencent-us");
  if (market === "hk") return id.startsWith("hkex") || id.startsWith("hk-") || id.includes("aastocks") || id.includes("xiatou");
  if (market === "a") return id.startsWith("tencent-a") || id.startsWith("eastmoney-a") || id.startsWith("a-") || id.includes("csindex");
  if (market === "guru") return id === "sec" || id.includes("guru") || id.includes("trustnet") || id.includes("value-partners") || id.includes("fidelity") || id.includes("jpm");
  return true;
}

function isMarketPartial(snapshot, market) {
  if (!snapshot || snapshot.status !== "partial") return false;
  const m = normalizeMarketOption(market);
  if (!m) return true;
  const sources = Array.isArray(snapshot.sources) ? snapshot.sources : [];
  const failedPrimary = sources.filter((s) => s && s.ok === false && !s.advisory);
  const failedAny = failedPrimary.length ? failedPrimary : sources.filter((s) => s && s.ok === false);
  if (failedAny.length) {
    return failedAny.some((s) => sourceBelongsToMarket(s.id, m));
  }
  if (!snapshot.__isLazySharded) {
    if (m === "gold" && snapshot.gold && snapshot.gold.status === "partial") return true;
    if (snapshot.gold && snapshot.gold.status === "partial") return m === "gold";
  } else if (m === "gold") {
    if (snapshot.gold && snapshot.gold.status === "partial") return true;
  }
  return true;
}

function freshnessKind(snapshot, baseSource, warning, market = "") {
  const m = normalizeMarketOption(market);
  const age = typeof tradingAgeMs === "function"
    ? tradingAgeMs(snapshot && snapshot.updatedAt, m)
    : weekdayAgeMs(snapshot && snapshot.updatedAt);
  const warnText = String(warning || "");
  if (baseSource === "缓存回退" || UPSTREAM_DOWN_RE.test(warnText)) {
    return "cached";
  }
  if (age > STALE_MAX_AGE_MS) {
    return baseSource === "离线备用数据" ? "offline" : "stale";
  }
  if (snapshot && snapshot.status === "partial" && isMarketPartial(snapshot, m)) return "partial";
  if (baseSource === "离线备用数据" || baseSource === "自动更新") {
    return "fresh";
  }
  if (age > CURRENT_PUBLISH_MAX_AGE_MS) return "aging";
  return "fresh";
}

function sourceLabel(snapshot, baseSource, warning, market = "") {
  const stamp = formatSnapshotDate(snapshot && snapshot.updatedAt);
  const kind = freshnessKind(snapshot, baseSource, warning, market);
  if (kind === "fresh") {
    return baseSource === "离线备用数据"
      ? `离线备用数据 · ${stamp}`
      : `自动更新 · ${stamp}`;
  }
  if (kind === "partial") return `部分数据暂缺 · ${stamp}`;
  if (kind === "offline") return `离线备用数据 · ${stamp}`;
  if (kind === "cached") return `缓存回退（上游暂不可用）· ${stamp}`;
  if (kind === "stale") return `数据已陈旧 · ${stamp}`;
  return `最近同步 · ${stamp}`;
}

function isCompactQuoteDelta(delta) {
  return Boolean(
    delta
      && typeof delta === "object"
      && ["live", "partial"].includes(delta.status)
      && !Number.isNaN(Date.parse(delta.updatedAt))
      && Date.parse(delta.updatedAt) <= Date.now() + 5 * 60 * 1000
      && !Array.isArray(delta.investors)
      && Array.isArray(delta.us && delta.us.stocks)
      && delta.us.stocks.length >= 20
      && Array.isArray(delta.aShare && delta.aShare.quotes)
      && delta.aShare.quotes.length >= 20
      && delta.gold
      && delta.gold.quotes
      && delta.gold.quotes.international
      && delta.gold.quotes.domestic,
  );
}

// 关键解毒合并：一律从 readRawField 读取未降级的原始分片数据并剥离旧 actionsFresh/actionNote 毒标记，
// 使合并后的新快照能按 delta.updatedAt 重新公正评估新鲜度，100% 保住有效买卖参考区间。
function mergeCdnQuoteDelta(baseSnapshot, delta) {
  const base = isUsableSnapshot(baseSnapshot) ? baseSnapshot : getBundledSnapshot();
  if (!base || !isCompactQuoteDelta(delta)) return null;
  const stamp = delta.updatedAt;
  const rawUs = readRawField(base, "us", "us") || {};
  const rawGlobal = delta.globalMarkets || readRawField(base, "us", "globalMarkets") || null;
  const rawA = readRawField(base, "a", "aShare") || {};
  const rawHk = readRawField(base, "hk", "hk") || {};
  const rawGold = readRawField(base, "gold", "gold") || {};
  const rawInvestors = readRawField(base, "guru", "investors") || [];
  const rawGuruQuotes = delta.guruQuotes || readRawField(base, "guru", "guruQuotes") || null;

  const dUsMap = new Map((delta.us.stocks || []).filter((s) => s && s.symbol).map((s) => [s.symbol, s]));
  const mergedUsStocks = ((rawUs && rawUs.stocks) || []).map((rawStock) => {
    if (!rawStock) return rawStock;
    const s = stripStaleRowFlags(rawStock);
    const d = dUsMap.get(s.symbol);
    if (!d) return s;
    const cleanD = stripStaleRowFlags(d);
    const nextPrice = Number.isFinite(Number(cleanD.price)) && Number(cleanD.price) > 0 ? Number(cleanD.price) : s.price;
    const nextHist = Array.isArray(s.history) && s.history.length
      ? [...s.history.slice(0, -1), nextPrice]
      : s.history;
    return {
      ...s,
      ...cleanD,
      price: nextPrice,
      asOf: cleanD.asOf || stamp,
      ...(nextHist ? { history: nextHist } : {}),
      ...(Array.isArray(s.klines) && s.klines.length ? { klines: alignBackfilledKlines(s.klines, nextPrice) } : {}),
    };
  });

  const normCode = (c) => String(c || "").replace(/\.(SH|SZ)$/i, "").toUpperCase();
  const dAMap = new Map((delta.aShare.quotes || []).filter((q) => q && q.code).map((q) => [normCode(q.code), q]));
  const mergedAQuotes = ((rawA && rawA.quotes) || []).map((rawQuote) => {
    if (!rawQuote) return rawQuote;
    const q = stripStaleRowFlags(rawQuote);
    const d = dAMap.get(normCode(q.code));
    if (!d) return q;
    const cleanD = stripStaleRowFlags(d);
    const nextPrice = Number.isFinite(Number(cleanD.currentPrice)) && Number(cleanD.currentPrice) > 0 ? Number(cleanD.currentPrice) : q.currentPrice;
    const nextHist = Array.isArray(q.history) && q.history.length && typeof q.history[0] === "number"
      ? [...q.history.slice(0, -1), nextPrice]
      : q.history;
    const freshAsOf = cleanD.asOf || cleanD.priceAsOf || stamp;
    return {
      ...q,
      ...(Number.isFinite(nextPrice) ? { currentPrice: nextPrice } : {}),
      ...(Number.isFinite(Number(cleanD.changePercent)) ? { changePercent: Number(cleanD.changePercent) } : {}),
      ...(Number.isFinite(Number(cleanD.currentDividendYield)) ? { currentDividendYield: Number(cleanD.currentDividendYield) } : {}),
      asOf: freshAsOf,
      priceAsOf: cleanD.priceAsOf || cleanD.asOf || stamp,
      ...(nextHist ? { history: nextHist } : {}),
      ...(Array.isArray(q.klines) && q.klines.length ? { klines: alignBackfilledKlines(q.klines, nextPrice) } : {}),
    };
  });

  const mergedAFunds = Array.isArray(delta.aShare && delta.aShare.funds) && delta.aShare.funds.length
    ? delta.aShare.funds.map(stripStaleRowFlags)
    : ((rawA && rawA.funds) || []).map((f) => (f ? { ...stripStaleRowFlags(f), asOf: f.asOf || stamp, priceAsOf: f.priceAsOf || stamp } : f));

  let mergedHk = {
    ...rawHk,
    listings: Array.isArray(rawHk.listings) ? rawHk.listings.map(stripStaleRowFlags) : [],
  };
  if (Array.isArray(delta.hk && delta.hk.listings) && delta.hk.listings.length) {
    const bHkLiveMap = new Map(
      (rawHk.listings || [])
        .filter((l) => l && (l.code || l.rawCode))
        .map((l) => [String(l.code || l.rawCode).replace(/\.HK$/i, "").toUpperCase(), stripStaleRowFlags(l)]),
    );
    const mergedListings = delta.hk.listings.map((rawDl) => {
      const dl = stripStaleRowFlags(rawDl);
      const k = String((dl && (dl.code || dl.rawCode)) || "").replace(/\.HK$/i, "").toUpperCase();
      const bl = bHkLiveMap.get(k);
      if (!bl) return dl;
      const keepAnswer = (!dl.publicAnswer || /数据过期|周末没有新收盘/.test(dl.publicAnswer.verdict || ""))
        ? bl.publicAnswer
        : dl.publicAnswer;
      return { ...bl, ...dl, ...(keepAnswer ? { publicAnswer: keepAnswer } : {}) };
    });
    mergedHk = { ...rawHk, listings: mergedListings };
  }

  const cleanBaseGold = stripStaleRowFlags(rawGold);
  const bGoldQ = cleanBaseGold.quotes || {};
  const dGoldQ = (delta.gold && delta.gold.quotes) || {};
  const mergedGold = {
    ...cleanBaseGold,
    status: (delta.gold && delta.gold.status) || cleanBaseGold.status || "live",
    updatedAt: stamp,
    quotes: {
      ...bGoldQ,
      international: {
        ...stripStaleRowFlags(bGoldQ.international || {}),
        ...stripStaleRowFlags(dGoldQ.international || {}),
        asOf: (dGoldQ.international && dGoldQ.international.asOf) || stamp,
      },
      domestic: {
        ...stripStaleRowFlags(bGoldQ.domestic || {}),
        ...stripStaleRowFlags(dGoldQ.domestic || {}),
        asOf: (dGoldQ.domestic && dGoldQ.domestic.asOf) || stamp,
      },
    },
  };

  return {
    status: delta.status || base.status || "live",
    sources: base.sources || [],
    updatedAt: stamp,
    revisionAt: delta.revisionAt || stamp,
    us: { ...rawUs, ...(delta.us?.sleeveQuotes ? { sleeveQuotes: delta.us.sleeveQuotes } : {}), stocks: mergedUsStocks },
    aShare: { ...rawA, quotes: mergedAQuotes, ...(mergedAFunds.length ? { funds: mergedAFunds } : {}) },
    hk: mergedHk,
    gold: mergedGold,
    investors: rawInvestors,
    ...(rawGuruQuotes ? { guruQuotes: rawGuruQuotes } : {}),
    ...(rawGlobal ? { globalMarkets: rawGlobal } : {}),
  };
}

function isSingleMarketShard(payload) {
  if (
    !payload
    || typeof payload !== "object"
    || payload.kind !== "shard"
    || !["live", "partial"].includes(payload.status)
    || Number.isNaN(Date.parse(payload.updatedAt))
    || Date.parse(payload.updatedAt) > Date.now() + 5 * 60 * 1000
  ) {
    return false;
  }
  const m = payload.market;
  if (m === "hk") return Boolean(payload.hk && typeof payload.hk === "object");
  if (m === "us") return Boolean(Array.isArray(payload.us && payload.us.stocks) && payload.us.stocks.length >= 20);
  if (m === "a") return Boolean(Array.isArray(payload.aShare && payload.aShare.quotes) && payload.aShare.quotes.length >= 20);
  if (m === "gold") {
    return Boolean(
      payload.gold
      && payload.gold.quotes
      && payload.gold.quotes.international
      && payload.gold.quotes.domestic,
    );
  }
  if (m === "guru") return Boolean(Array.isArray(payload.investors) && payload.investors.length >= INVESTOR_MINIMUM);
  return false;
}

function readRawShardLazy(base, name) {
  if (base && typeof base.__readRawShard === "function") {
    return base.__readRawShard(name);
  }
  if (base && typeof base === "object") {
    if (name === "hk" && base.hk !== undefined) return { hk: base.hk };
    if (name === "us" && (base.us !== undefined || base.globalMarkets !== undefined)) {
      return { us: base.us, ...(base.globalMarkets ? { globalMarkets: base.globalMarkets } : {}) };
    }
    if (name === "a" && base.aShare !== undefined) return { aShare: base.aShare };
    if (name === "gold" && base.gold !== undefined) return { gold: base.gold };
    if (name === "guru" && base.investors !== undefined) {
      return {
        investors: base.investors,
        ...(base.guruQuotes ? { guruQuotes: base.guruQuotes } : {}),
      };
    }
  }
  return getRawBundledShardForBackfill(name);
}

function inferShardCountsWithoutLoading(base) {
  if (!base || typeof base !== "object") return null;
  if (base.__shardCounts) return { ...base.__shardCounts };
  if (base.__isLazySharded) return null;
  return {
    us: Array.isArray(base.us && base.us.stocks) ? base.us.stocks.length : 0,
    aShare: Array.isArray(base.aShare && base.aShare.quotes) ? base.aShare.quotes.length : 0,
    investors: Array.isArray(base.investors) ? base.investors.length : 0,
    hk: Array.isArray(base.hk && base.hk.listings) ? base.hk.listings.length : 0,
    gold: Boolean(base.gold && base.gold.quotes && base.gold.quotes.international && base.gold.quotes.domestic),
  };
}

function createBootUpdatedSnapshot(baseSnapshot, mergedBoot) {
  const base = isUsableSnapshot(baseSnapshot) ? baseSnapshot : getBundledSnapshot();
  if (!base || !mergedBoot || !mergedBoot.updatedAt) return base;
  const shardCounts = mergedBoot.shardCounts || inferShardCountsWithoutLoading(base);
  const shardVersions = getSnapshotShardVersions(base);
  const meta = {
    status: mergedBoot.status || base.status || "live",
    sources: (Array.isArray(mergedBoot.sources) && mergedBoot.sources.length) ? mergedBoot.sources : (base.sources || []),
    updatedAt: mergedBoot.updatedAt,
    revisionAt: mergedBoot.revisionAt || mergedBoot.updatedAt,
    actionsFresh: mergedBoot.actionsFresh !== false,
    ...(shardCounts ? { shardCounts } : {}),
    shardVersions,
  };
  return createShardedSnapshotObject(meta, (name) => readRawShardLazy(base, name), mergedBoot);
}

function mergeSingleMarketShard(baseSnapshot, shard) {
  if (!isSingleMarketShard(shard)) return null;
  const base = isUsableSnapshot(baseSnapshot) ? baseSnapshot : getBundledSnapshot();
  if (!base) return null;
  const m = shard.market;
  const shardNewer = !base.updatedAt || compareSnapshotVersions(shard, base) >= 0;
  const stamp = shardNewer ? shard.updatedAt : base.updatedAt;
  const rev = shardNewer
    ? (shard.revisionAt || shard.updatedAt)
    : (base.revisionAt || base.updatedAt || stamp);
  const shardVersions = getSnapshotShardVersions(base);
  shardVersions[m] = shard.updatedAt;

  const baseCounts = inferShardCountsWithoutLoading(base);
  const nextCounts = baseCounts ? { ...baseCounts } : null;
  if (nextCounts) {
    if (m === "hk") nextCounts.hk = Array.isArray(shard.hk?.listings) ? shard.hk.listings.length : nextCounts.hk;
    if (m === "us") nextCounts.us = Array.isArray(shard.us?.stocks) ? shard.us.stocks.length : nextCounts.us;
    if (m === "a") nextCounts.aShare = Array.isArray(shard.aShare?.quotes) ? shard.aShare.quotes.length : nextCounts.aShare;
    if (m === "gold") nextCounts.gold = Boolean(shard.gold?.quotes?.international && shard.gold?.quotes?.domestic);
    if (m === "guru") nextCounts.investors = Array.isArray(shard.investors) ? shard.investors.length : nextCounts.investors;
  }

  let backfilledFreshShard = null;
  const freshRaw = extractRawShardPayload(m, shard);
  const readMergedShard = (name) => {
    if (name === m) {
      if (!backfilledFreshShard) {
        backfilledFreshShard = backfillCachedShardPayload(m, freshRaw);
      }
      return backfilledFreshShard;
    }
    return readRawShardLazy(base, name);
  };

  const prevBoot = (base && base.__boot) || cachedBootSummary || _homeBoot || null;
  const { subsPatch, extra } = deriveSingleMarketBootPatch(m, shard);
  const nextBoot = prevBoot
    ? {
        ...prevBoot,
        ...extra,
        updatedAt: stamp,
        revisionAt: rev,
        subs: { ...((prevBoot && prevBoot.subs) || {}), ...subsPatch },
        shardVersions,
      }
    : null;

  return createShardedSnapshotObject(
    {
      status: shard.status || base.status || "live",
      sources: Array.isArray(shard.sources) && shard.sources.length ? shard.sources : (base.sources || []),
      updatedAt: stamp,
      revisionAt: rev,
      actionsFresh: shard.actionsFresh !== false,
      ...(nextCounts ? { shardCounts: nextCounts } : {}),
      shardVersions,
    },
    readMergedShard,
    nextBoot,
  );
}

function normalizeCdnPayload(cdnResult, currentSnapshot) {
  if (!cdnResult || !cdnResult.ok) return null;
  if (cdnResult.unchanged) return cdnResult;
  if (isUsableSnapshot(cdnResult.data)) return cdnResult;
  if (isSingleMarketShard(cdnResult.data)) {
    const rawShard = cdnResult.data;
    const merged = mergeSingleMarketShard(currentSnapshot, rawShard);
    if (merged && isUsableSnapshot(merged)) {
      return {
        ...cdnResult,
        data: merged,
        rawShard,
        shardMarket: rawShard.market,
        updatedAt: merged.updatedAt,
        revisionAt: merged.revisionAt || merged.updatedAt,
        cache: `cdn-shard-${rawShard.market}`,
      };
    }
  }
  if (isCompactQuoteDelta(cdnResult.data)) {
    if (isUsableSnapshot(currentSnapshot) && compareSnapshotVersions(cdnResult.data, currentSnapshot) <= 0) {
      if (isCdnCurrent(currentSnapshot)) {
        return {
          ok: true,
          unchanged: true,
          updatedAt: currentSnapshot.updatedAt,
          revisionAt: currentSnapshot.revisionAt || currentSnapshot.updatedAt,
          cache: "cdn-already-newer",
        };
      }
      return null;
    }
    const merged = mergeCdnQuoteDelta(currentSnapshot, cdnResult.data);
    if (merged && isUsableSnapshot(merged)) {
      return {
        ...cdnResult,
        data: merged,
        updatedAt: merged.updatedAt,
        revisionAt: merged.revisionAt || merged.updatedAt,
        cache: "cdn-delta",
      };
    }
  }
  return null;
}

function isRemoteNewerOrEqual(next, current) {
  return Number.isFinite(Date.parse(next && next.updatedAt)) && compareSnapshotVersions(next, current) >= 0;
}

const CDN_ACCEPT_MAX_AGE_MS = 30 * 60 * 60 * 1000;
function isCdnCurrent(snapshot, market = "") {
  const updatedAt = snapshot && snapshot.updatedAt;
  if (!Number.isFinite(Date.parse(updatedAt))) return false;
  const age = typeof tradingAgeMs === "function"
    ? tradingAgeMs(updatedAt, normalizeMarketOption(market))
    : weekdayAgeMs(updatedAt);
  return age <= CDN_ACCEPT_MAX_AGE_MS;
}

function isMarketShardFreshInMemory(market, now) {
  const m = normalizeMarketOption(market);
  if (!m) return false;
  const lastFetched = shardFetchedAt[m] || 0;
  const ttl = shardFetchTtlMs[m] || REMOTE_TTL_MS;
  if (!lastFetched || now - lastFetched >= ttl) return false;
  if (remoteBootInfo && remoteBootInfo.updatedAt) {
    const curVer = getMarketShardVersion(memorySnapshot, m);
    if (!curVer || compareSnapshotVersions(remoteBootInfo, { updatedAt: curVer }) > 0) {
      return false;
    }
  }
  return true;
}

function fetchLatest(force, options = {}) {
  hydrateFromStorage();
  const opts = options && typeof options === "object" ? options : {};
  const bootOnly = Boolean(opts.bootOnly);
  const market = bootOnly ? "" : normalizeMarketOption(opts.market);
  const now = Date.now();

  if (!force) {
    if (bootOnly) {
      if (bootFetchedAt && now - bootFetchedAt < bootFetchTtlMs) {
        return Promise.resolve({
          snapshot: memorySnapshot,
          source: memorySource,
          warning: memoryWarning,
          reused: true,
          bootOnly: true,
        });
      }
    } else if (market) {
      if (isMarketShardFreshInMemory(market, now)) {
        return Promise.resolve({
          snapshot: memorySnapshot,
          source: memorySource,
          warning: memoryWarning,
          reused: true,
          market,
        });
      }
    } else if (fetchedAt && now - fetchedAt < fetchTtlMs) {
      return Promise.resolve({
        snapshot: memorySnapshot,
        source: memorySource,
        warning: memoryWarning,
        reused: true,
      });
    }
  }

  const reqKey = bootOnly ? "boot" : (market ? `market:${market}` : "full");
  if (inflightRequests[reqKey]) return inflightRequests[reqKey];

  const cdnUrl = runtimeConfig && runtimeConfig.snapshotCdnUrl;
  const metaCloudFileId = runtimeConfig && runtimeConfig.metaCloudFileId;
  const snapshotCloudFileId = runtimeConfig && runtimeConfig.snapshotCloudFileId;
  const canUseHttpCdn = Boolean(cdnTransport && cdnTransport.isValidCdnUrl(cdnUrl));
  const supportsShardedHttpCdn = Boolean(
    canUseHttpCdn
      && typeof cdnTransport.fetchBootFromCdn === "function"
      && (typeof cdnTransport.isShardedCdnUrl === "function"
        ? cdnTransport.isShardedCdnUrl(cdnUrl)
        : !/\.json(\?|$)/i.test(String(cdnUrl))),
  );
  const canUseCloudStorageCdn = Boolean(
    cdnTransport
      && typeof cdnTransport.isValidCloudFileId === "function"
      && typeof cdnTransport.fetchSnapshotFromCloudStorage === "function"
      && cdnTransport.isValidCloudFileId(snapshotCloudFileId),
  );
  const canUseCdn = canUseHttpCdn || canUseCloudStorageCdn;
  const freeDirectOnly = Boolean(runtimeConfig && (runtimeConfig.freeDataDirectOnly || runtimeConfig.freeMode) && isRealMiniRuntime());
  const canUseCloud = Boolean(!freeDirectOnly && typeof wx !== "undefined" && wx && wx.cloud && typeof wx.cloud.callFunction === "function");

  if (bootOnly) {
    if (!supportsShardedHttpCdn) {
      return Promise.resolve({
        snapshot: memorySnapshot,
        source: memorySource,
        warning: memoryWarning,
        unchanged: true,
        bootOnly: true,
      });
    }
    const clientStamp = (cachedBootSummary && cachedBootSummary.updatedAt) || (memorySnapshot && memorySnapshot.updatedAt) || "";
    const clientRev = (cachedBootSummary && cachedBootSummary.revisionAt) || (memorySnapshot && memorySnapshot.revisionAt) || clientStamp;
    const bootTask = Promise.resolve()
      .then(() => cdnTransport.fetchBootFromCdn(cdnUrl, {
        force: Boolean(force),
        clientUpdatedAt: clientStamp,
        clientRevisionAt: clientRev,
      }))
      .then((bootRes) => {
        bootFetchedAt = Date.now();
        if (!bootRes || !bootRes.ok) {
          bootFetchTtlMs = DEGRADED_TTL_MS;
          return {
            snapshot: memorySnapshot,
            source: memorySource,
            warning: memoryWarning,
            unchanged: true,
            bootOnly: true,
          };
        }
        bootFetchTtlMs = REMOTE_TTL_MS;
        if (bootRes.unchanged) {
          return {
            snapshot: memorySnapshot,
            source: isCdnCurrent(memorySnapshot) ? "自动更新" : memorySource,
            warning: "",
            unchanged: true,
            bootOnly: true,
          };
        }
        const bData = bootRes.data;
        if (!bData || !bData.updatedAt) {
          return {
            snapshot: memorySnapshot,
            source: memorySource,
            warning: memoryWarning,
            unchanged: true,
            bootOnly: true,
          };
        }
        remoteBootInfo = {
          updatedAt: bData.updatedAt,
          revisionAt: bData.revisionAt || bData.updatedAt,
          checkedAt: Date.now(),
        };
        const isNewer = !memorySnapshot || compareSnapshotVersions(bData, memorySnapshot) > 0;
        const mergedBoot = isNewer ? persistBootSummaryOnly(bData, memorySnapshot, "自动更新", "") : null;
        if (isNewer && mergedBoot) {
          const updatedSnap = createBootUpdatedSnapshot(memorySnapshot, mergedBoot);
          if (updatedSnap && isUsableSnapshot(updatedSnap)) {
            memorySnapshot = prepareSnapshot(updatedSnap);
            memorySource = "自动更新";
            memoryWarning = "";
          }
        }
        return {
          snapshot: memorySnapshot,
          source: memorySource,
          warning: memoryWarning,
          unchanged: !isNewer,
          bootOnly: true,
        };
      })
      .catch(() => {
        bootFetchedAt = Date.now();
        bootFetchTtlMs = DEGRADED_TTL_MS;
        return {
          snapshot: memorySnapshot,
          source: memorySource,
          warning: memoryWarning,
          unchanged: true,
          bootOnly: true,
        };
      })
      .finally(() => {
        delete inflightRequests[reqKey];
      });
    inflightRequests[reqKey] = bootTask;
    return bootTask;
  }

  if (!canUseCdn && !canUseCloud) {
    return Promise.resolve(null);
  }
  const payload = { action: "getSnapshot", force: Boolean(force) };
  if (!force && isUsableSnapshot(memorySnapshot) && memorySnapshot.updatedAt) {
    payload.clientUpdatedAt = market ? getMarketShardVersion(memorySnapshot, market) : memorySnapshot.updatedAt;
    payload.clientRevisionAt = market ? payload.clientUpdatedAt : (memorySnapshot.revisionAt || memorySnapshot.updatedAt);
  }
  const requestRemote = async () => {
    let cdnFallback = null;
    let cloudTask = null;
    const startCloud = () => {
      if (!canUseCloud) return Promise.resolve(null);
      if (!cloudTask) {
        cloudTask = Promise.resolve()
          .then(() => wx.cloud.callFunction({ name: "aurum-data", data: payload }))
          .then((res) => (res && res.result) || null);
      }
      return cloudTask;
    };

    if (canUseCdn) {
      const cdnFetchOpts = {
        force: Boolean(force),
        clientUpdatedAt: payload.clientUpdatedAt || "",
        clientRevisionAt: payload.clientRevisionAt || "",
        ...(market && supportsShardedHttpCdn ? { market } : {}),
      };

      // 按需单市场分片路径：先用 ~515B ?market=boot（或复用 10 分钟内已知 remoteBootInfo）判断该市场分片是否已有更新；
      // 未变化则 0 流量秒回 unchanged；有更新则只拉取 ?market=<m>（7–64KB gz），彻底告别 629KB 全量拉取！
      if (market && supportsShardedHttpCdn) {
        const localMarketVer = getMarketShardVersion(memorySnapshot, market);
        let needFetchMarketShard = Boolean(force);
        if (!needFetchMarketShard) {
          const hasRecentBoot = remoteBootInfo && bootFetchedAt && (Date.now() - bootFetchedAt < bootFetchTtlMs);
          if (hasRecentBoot) {
            needFetchMarketShard = !localMarketVer
              || compareSnapshotVersions(remoteBootInfo, { updatedAt: localMarketVer }) > 0;
          } else {
            const bootRes = await cdnTransport.fetchBootFromCdn(cdnUrl, {
              force: false,
              clientUpdatedAt: localMarketVer || "",
              clientRevisionAt: localMarketVer || "",
            });
            bootFetchedAt = Date.now();
            if (bootRes && bootRes.ok) {
              bootFetchTtlMs = REMOTE_TTL_MS;
              if (bootRes.unchanged && localMarketVer && isCdnCurrent({ updatedAt: localMarketVer }, market)) {
                return bootRes;
              }
              const bData = bootRes.data;
              if (bData && bData.updatedAt) {
                remoteBootInfo = {
                  updatedAt: bData.updatedAt,
                  revisionAt: bData.revisionAt || bData.updatedAt,
                  checkedAt: Date.now(),
                };
                if (bData.subs && (!memorySnapshot || compareSnapshotVersions(bData, memorySnapshot) > 0)) {
                  persistBootSummaryOnly(bData, memorySnapshot, "自动更新", "");
                }
                needFetchMarketShard = !localMarketVer
                  || compareSnapshotVersions(bData, { updatedAt: localMarketVer }) > 0;
                if (!needFetchMarketShard && isCdnCurrent({ updatedAt: localMarketVer }, market)) {
                  return {
                    ok: true,
                    unchanged: true,
                    updatedAt: localMarketVer,
                    revisionAt: localMarketVer,
                    cache: `cdn-boot-unchanged-${market}`,
                  };
                }
              } else {
                needFetchMarketShard = true;
              }
            } else {
              bootFetchTtlMs = DEGRADED_TTL_MS;
              needFetchMarketShard = true;
            }
          }
          if (!needFetchMarketShard && localMarketVer && isCdnCurrent({ updatedAt: localMarketVer }, market)) {
            return {
              ok: true,
              unchanged: true,
              updatedAt: localMarketVer,
              revisionAt: localMarketVer,
              cache: `cdn-boot-cached-unchanged-${market}`,
            };
          }
        }
        const rawShardRes = await cdnTransport.fetchSnapshotFromCdn(cdnUrl, cdnFetchOpts);
        const shardNormalized = normalizeCdnPayload(rawShardRes, memorySnapshot);
        if (shardNormalized && shardNormalized.ok) {
          if (shardNormalized.unchanged && isUsableSnapshot(memorySnapshot)) {
            if (isCdnCurrent({ updatedAt: localMarketVer }, market)) {
              return shardNormalized;
            }
            // 健康 HTTP 304 绝不当作网络故障抛错：作为有效 cdnFallback 保留现有快照并冷静评估新鲜度
            cdnFallback = shardNormalized;
          } else if (!shardNormalized.unchanged && isUsableSnapshot(shardNormalized.data)) {
            if (isCdnCurrent(shardNormalized.data, market) && isRemoteNewerOrEqual(shardNormalized.data, { updatedAt: localMarketVer })) {
              return shardNormalized;
            }
            cdnFallback = shardNormalized;
          }
        }
        if (!canUseCloud) {
          if (cdnFallback) return cdnFallback;
          throw new Error("云端分片暂不可用");
        }
      } else {
        // 全量路径（workspace 或无 market 参数的通用/测试调用）：
        // 若接入 /aurum/api/live-snapshot 边缘代理且非强制刷新，先发 ~515B ?market=boot 校验版本；
        // 版本未变时 0 流量秒回 unchanged，免拉 629KB 全量包！
        if (
          supportsShardedHttpCdn
          && !force
          && payload.clientUpdatedAt
        ) {
          const bootRes = await cdnTransport.fetchBootFromCdn(cdnUrl, cdnFetchOpts);
          if (bootRes && bootRes.ok) {
            bootFetchedAt = Date.now();
            bootFetchTtlMs = REMOTE_TTL_MS;
            if (bootRes.unchanged && isCdnCurrent(memorySnapshot)) {
              return bootRes;
            }
            const bData = bootRes.data;
            if (bData && bData.updatedAt) {
              remoteBootInfo = {
                updatedAt: bData.updatedAt,
                revisionAt: bData.revisionAt || bData.updatedAt,
                checkedAt: Date.now(),
              };
              if (bData.subs) cachedBootSummary = { ...(cachedBootSummary || {}), ...bData };
              const sameVer = compareSnapshotVersions(bData, memorySnapshot) <= 0;
              if (sameVer && isCdnCurrent(memorySnapshot)) {
                return {
                  ok: true,
                  unchanged: true,
                  updatedAt: memorySnapshot.updatedAt,
                  revisionAt: memorySnapshot.revisionAt || memorySnapshot.updatedAt,
                  cache: "cdn-boot-unchanged",
                };
              }
            }
          }
        }

        let hedgeTimer = null;
        const cdnPromise = (canUseHttpCdn
          ? cdnTransport.fetchSnapshotFromCdn(cdnUrl, cdnFetchOpts)
          : cdnTransport.fetchSnapshotFromCloudStorage({
              ...cdnFetchOpts,
              metaCloudFileId: metaCloudFileId || "",
              snapshotCloudFileId: snapshotCloudFileId || "",
            })
        ).then((res) => ({ via: "cdn", res }));

        const hedgedCloudPromise = new Promise((resolve) => {
          if (!canUseCloud || typeof setTimeout !== "function") return;
          hedgeTimer = setTimeout(() => {
            hedgeTimer = null;
            startCloud()
              .then((res) => {
                if (res && res.ok && (res.unchanged || (isUsableSnapshot(res.data) && isRemoteNewerOrEqual(res.data, memorySnapshot)))) {
                  resolve({ via: "cloud", res });
                }
              })
              .catch(() => {});
          }, 180);
        });

        const raceWinner = await Promise.race([cdnPromise, hedgedCloudPromise]);
        if (hedgeTimer && typeof clearTimeout === "function") {
          clearTimeout(hedgeTimer);
          hedgeTimer = null;
        }
        if (raceWinner && raceWinner.via === "cloud") {
          return raceWinner.res;
        }
        const rawCdnResult = raceWinner ? raceWinner.res : null;
        const cdnResult = normalizeCdnPayload(rawCdnResult, memorySnapshot);
        if (cdnResult && cdnResult.ok) {
          if (cdnResult.unchanged && isUsableSnapshot(memorySnapshot)) {
            if (isCdnCurrent(memorySnapshot)) {
              if (cdnResult.cache === "cdn-already-newer" && canUseCloud) {
                cdnFallback = cdnResult;
              } else {
                return cdnResult;
              }
            } else {
              // 健康 HTTP 304 绝不误判为上游故障：设为 cdnFallback 保留现有快照
              cdnFallback = cdnResult;
            }
          } else if (!cdnResult.unchanged && isUsableSnapshot(cdnResult.data)) {
            if (isCdnCurrent(cdnResult.data) && isRemoteNewerOrEqual(cdnResult.data, memorySnapshot)) return cdnResult;
            cdnFallback = cdnResult;
          }
        }
      }
    }
    if (!canUseCloud) {
      if (cdnFallback) return cdnFallback;
      throw new Error("云端快照暂不可用");
    }
    try {
      const result = await startCloud();
      if ((!result || !result.ok) && cdnFallback) return cdnFallback;
      return result;
    } catch (error) {
      if (cdnFallback) return cdnFallback;
      throw error;
    }
  };
  const task = requestRemote().then((result) => {
    const doneNow = Date.now();
    if (!result || !result.ok) throw new Error("云端快照暂不可用");
    const warning = result.warning || "";
    const isSingleShardResult = Boolean(result.shardMarket && result.rawShard);
    if (result.unchanged && isUsableSnapshot(memorySnapshot)) {
      memorySnapshot = prepareSnapshot(memorySnapshot);
      memorySource = UPSTREAM_DOWN_RE.test(warning) ? "缓存回退" : "自动更新";
      memoryWarning = warning;
      if (market) {
        shardFetchedAt[market] = doneNow;
        shardFetchTtlMs[market] = REMOTE_TTL_MS;
      } else {
        fetchedAt = doneNow;
        fetchTtlMs = REMOTE_TTL_MS;
      }
      return {
        snapshot: memorySnapshot,
        source: memorySource,
        warning: memoryWarning,
        unchanged: true,
        ...(market ? { market } : {}),
      };
    }
    if (!isUsableSnapshot(result.data)) throw new Error("云端快照暂不可用");
    const rawRemote = result.data;
    const remoteSnapshot = prepareSnapshot(rawRemote);
    if (isSingleShardResult) {
      const curShardVer = getMarketShardVersion(memorySnapshot, result.shardMarket);
      if (!curShardVer || compareSnapshotVersions(result.rawShard, { updatedAt: curShardVer }) >= 0) {
        memorySnapshot = remoteSnapshot;
        memorySource = UPSTREAM_DOWN_RE.test(warning) ? "缓存回退" : "自动更新";
        memoryWarning = warning;
        persistSingleShardToStorage(result.shardMarket, result.rawShard, memorySnapshot, memorySource, memoryWarning);
      }
      shardFetchedAt[result.shardMarket] = doneNow;
      shardFetchTtlMs[result.shardMarket] = REMOTE_TTL_MS;
      return {
        snapshot: memorySnapshot,
        source: memorySource,
        warning: memoryWarning,
        market: result.shardMarket,
      };
    }
    if (isRemoteNewerOrEqual(remoteSnapshot, memorySnapshot)) {
      memorySnapshot = remoteSnapshot;
      memorySource = UPSTREAM_DOWN_RE.test(warning) ? "缓存回退" : "自动更新";
      memoryWarning = warning;
      // 持久化未降级的纯净原始分片数据至 aurum_boot_v3 + aurum_shard_v3_*
      persistToStorage(rawRemote, memorySource, memoryWarning);
    }
    fetchedAt = doneNow;
    fetchTtlMs = REMOTE_TTL_MS;
    bootFetchedAt = doneNow;
    bootFetchTtlMs = REMOTE_TTL_MS;
    for (const mName of MARKET_SHARD_NAMES) {
      shardFetchedAt[mName] = doneNow;
      shardFetchTtlMs[mName] = REMOTE_TTL_MS;
    }
    return {
      snapshot: memorySnapshot,
      source: memorySource,
      warning: memoryWarning,
    };
  }).catch(() => {
    const failNow = Date.now();
    if (market) {
      shardFetchedAt[market] = failNow;
      shardFetchTtlMs[market] = DEGRADED_TTL_MS;
    } else {
      fetchedAt = failNow;
      fetchTtlMs = DEGRADED_TTL_MS;
    }
    memoryWarning = "UPSTREAM_TEMPORARILY_UNAVAILABLE";
    memorySource = "缓存回退";
    return { snapshot: prepareSnapshot(memorySnapshot), source: memorySource, warning: memoryWarning };
  }).finally(() => {
    delete inflightRequests[reqKey];
  });
  inflightRequests[reqKey] = task;
  return task;
}

function prefetchSnapshot(options = {}) {
  hydrateFromStorage();
  const opts = options && typeof options === "object" ? options : {};
  const bootOnly = opts.bootOnly !== undefined ? Boolean(opts.bootOnly) : !normalizeMarketOption(opts.market);
  return fetchLatest(false, { ...opts, bootOnly }).catch(() => null);
}

function loadSnapshot(onUpdate, onComplete, options = {}) {
  hydrateFromStorage();
  const opts = options && typeof options === "object" ? options : {};
  const bootOnly = Boolean(opts.bootOnly);
  const market = bootOnly ? "" : normalizeMarketOption(opts.market);
  let initialSnapshot = prepareSnapshot(memorySnapshot);
  let initialSource = memorySource;
  let initialWarning = memoryWarning;
  if (!isUsableSnapshot(initialSnapshot)) {
    const bundled = getBundledSnapshot();
    if (isUsableSnapshot(bundled)) {
      initialSnapshot = prepareSnapshot(bundled);
      initialSource = "离线备用数据";
      initialWarning = "";
    }
  }
  memorySnapshot = initialSnapshot;
  let deliveredKey = "";
  if (isUsableSnapshot(initialSnapshot)) {
    const initialKind = freshnessKind(initialSnapshot, initialSource, initialWarning, market);
    deliveredKey = snapshotVersionKey(initialSnapshot, initialKind, market);
    onUpdate(
      initialSnapshot,
      sourceLabel(initialSnapshot, initialSource, initialWarning, market),
      { warning: initialWarning, kind: initialKind, versionKey: deliveredKey, market },
    );
  }
  const force = Boolean(opts.force);
  const now = Date.now();
  const isFreshSkip = !force && deliveredKey && (
    bootOnly
      ? (bootFetchedAt && now - bootFetchedAt < bootFetchTtlMs)
      : (market
        ? isMarketShardFreshInMemory(market, now)
        : (fetchedAt && now - fetchedAt < fetchTtlMs))
  );
  if (isFreshSkip) {
    if (typeof onComplete === "function") onComplete();
    return;
  }
  const runRemote = () => {
    fetchLatest(force, { bootOnly, market })
      .then((latest) => {
        if (!latest || latest.reused || !isUsableSnapshot(latest.snapshot)) return;
        const nextKind = freshnessKind(latest.snapshot, latest.source, latest.warning, market);
        const nextKey = snapshotVersionKey(latest.snapshot, nextKind, market);
        if (latest.unchanged && nextKey === deliveredKey && !force) return;
        onUpdate(
          latest.snapshot,
          sourceLabel(latest.snapshot, latest.source, latest.warning, market),
          { warning: latest.warning || "", kind: nextKind, versionKey: nextKey, market },
        );
      })
      .finally(() => {
        if (typeof onComplete === "function") onComplete();
      });
  };
  if (!force && deliveredKey && typeof wx !== "undefined" && wx && typeof wx.canIUse === "function" && typeof setTimeout === "function") {
    setTimeout(runRemote, 0);
  } else {
    runRemote();
  }
}

function peekBootSummary() {
  if (cachedBootSummary && cachedBootSummary.updatedAt) return cachedBootSummary;
  try {
    if (typeof wx !== "undefined" && wx && typeof wx.getStorageSync === "function") {
      const boot = wx.getStorageSync(STORAGE_BOOT_KEY);
      if (boot && boot.updatedAt && (!_homeBoot || compareSnapshotVersions(boot, _homeBoot) >= 0)) {
        cachedBootSummary = boot;
        return boot;
      }
    }
  } catch (_) {}
  return _homeBoot;
}

function peekBundledUpdatedAt() {
  const boot = peekBootSummary();
  if (boot && boot.updatedAt) return boot.updatedAt;
  if (_bundledSnapshot && _bundledSnapshot.updatedAt) return _bundledSnapshot.updatedAt;
  const bundled = getBundledSnapshot();
  return (bundled && bundled.updatedAt) || "";
}

function warmMarketShard(market) {
  hydrateFromStorage();
  if (!memorySnapshot || !market) return false;
  try {
    if (market === "hk") void memorySnapshot.hk;
    else if (market === "us") void memorySnapshot.us;
    else if (market === "a") void memorySnapshot.aShare;
    else if (market === "gold") void memorySnapshot.gold;
    else if (market === "guru") void memorySnapshot.investors;
    return true;
  } catch (_) {
    return false;
  }
}

function warmSnapshotCache() {
  hydrateFromStorage();
}

const storeExports = {
  getBundledSnapshot,
  createLazyBundledSnapshot,
  createLazyCachedSnapshot,
  buildBootSummaryFromSnapshot,
  isSingleMarketShard,
  mergeSingleMarketShard,
  normalizeCdnPayload,
  mergeCdnQuoteDelta,
  peekBootSummary,
  peekBundledUpdatedAt,
  warmMarketShard,
  warmSnapshotCache,
  isUsableSnapshot,
  loadSnapshot,
  prefetchSnapshot,
  snapshotVersionKey,
  sourceLabel,
  freshnessKind,
  prepareSnapshot,
};
Object.defineProperty(storeExports, "bundledSnapshot", {
  enumerable: true,
  get: getBundledSnapshot,
});
module.exports = storeExports;
