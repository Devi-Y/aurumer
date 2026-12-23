let _bundledSnapshot = null;
let _homeBoot = null;
try { _homeBoot = require("./home-boot"); } catch (error) { _homeBoot = null; }

const { degradeStaleActions, compareSnapshotVersions, weekdayAgeMs, isActionFresh, describeStaleReason } = require("../utils/action-freshness");

function createLazyBundledSnapshot() {
  let meta;
  try { meta = require("./shards/meta"); } catch (error) { return null; }
  if (!meta || typeof meta !== "object" || !meta.updatedAt) return null;

  const shardCache = {};
  const loadShard = (name) => {
    if (!Object.prototype.hasOwnProperty.call(shardCache, name)) {
      if (name === "hk") shardCache[name] = require("./shards/hk");
      else if (name === "us") shardCache[name] = require("./shards/us");
      else if (name === "a") shardCache[name] = require("./shards/a");
      else if (name === "gold") shardCache[name] = require("./shards/gold");
      else if (name === "guru") shardCache[name] = require("./shards/guru");
    }
    return shardCache[name] || {};
  };

  let degradedMinute = -1;
  let degradedShards = {};
  const getPreparedField = (shardName, fieldName) => {
    const now = Date.now();
    const minute = Math.floor(now / 60000);
    if (minute !== degradedMinute) {
      degradedMinute = minute;
      degradedShards = {};
    }
    const cacheKey = `${shardName}:${fieldName}`;
    if (!Object.prototype.hasOwnProperty.call(degradedShards, cacheKey)) {
      const rawShard = loadShard(shardName);
      if (fieldName === "investors" || fieldName === "globalMarkets") {
        degradedShards[cacheKey] = rawShard[fieldName];
      } else {
        const partial = degradeStaleActions({
          status: meta.status,
          updatedAt: meta.updatedAt,
          revisionAt: meta.revisionAt,
          actionsFresh: meta.actionsFresh,
          ...(meta.actionDegradeReason ? { actionDegradeReason: meta.actionDegradeReason } : {}),
          [fieldName]: rawShard[fieldName],
        }, now);
        degradedShards[cacheKey] = partial[fieldName];
      }
    }
    return degradedShards[cacheKey];
  };

  const fresh = meta.actionsFresh !== false && isActionFresh(meta.updatedAt);
  const base = {
    status: meta.status,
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
    __loadedShardNames: { get: () => Object.keys(shardCache), enumerable: false },
    hk: { enumerable: true, configurable: true, get: () => getPreparedField("hk", "hk") },
    us: { enumerable: true, configurable: true, get: () => getPreparedField("us", "us") },
    globalMarkets: { enumerable: true, configurable: true, get: () => getPreparedField("us", "globalMarkets") },
    aShare: { enumerable: true, configurable: true, get: () => getPreparedField("a", "aShare") },
    gold: { enumerable: true, configurable: true, get: () => getPreparedField("gold", "gold") },
    investors: { enumerable: true, configurable: true, get: () => getPreparedField("guru", "investors") },
  });
  return base;
}

function isRealMiniRuntime() {
  return typeof wx !== "undefined" && wx && typeof wx.canIUse === "function";
}

function getBundledSnapshot() {
  if (!_bundledSnapshot) {
    if (isRealMiniRuntime()) {
      _bundledSnapshot = createLazyBundledSnapshot();
    }
    if (!_bundledSnapshot) {
      try {
        _bundledSnapshot = require("./live-snapshot");
      } catch (error) {
        _bundledSnapshot = createLazyBundledSnapshot() || {};
      }
    }
  }
  return _bundledSnapshot;
}
let runtimeConfig = {};
let cdnTransport = null;
try { runtimeConfig = require("../config/runtime"); } catch (error) { runtimeConfig = {}; }
try { cdnTransport = require("./cdn-transport"); } catch (error) { cdnTransport = null; }

const REMOTE_TTL_MS = 10 * 60 * 1000;
// 云端本轮结论不完整时的重试间隔。这种情况多半是云函数冷启动先读到旧的
// 数据库缓存，几十秒后后台回源就好了，不该被 10 分钟 TTL 钉住。
const DEGRADED_TTL_MS = 60 * 1000;
// 云函数只会回三种 warning，含义完全不同，之前被同一条正则一网打尽：
//   UPSTREAM_TEMPORARILY_UNAVAILABLE —— 真的取不到数，该报「数据源暂时不可用」
//   CACHE_REFRESHING              —— 后台正在回源，数据照常可用，属于正常态
//   SNAPSHOT_CONTENT_STALE        —— 内容本身超过 36 小时，交给下面的时效判断
// 只有第一种是故障；另外两种以前也会把全站七个页面刷成橙色告警条。
const UPSTREAM_DOWN_RE = /UPSTREAM_TEMPORARILY_UNAVAILABLE|上游暂不可用/i;
// 公开快照工作日约两趟（09:30 / 16:30），周末空窗更长。
// 在云函数仍可服务的 36 小时窗口内，「自动更新」就是当前已发布结论，不要误报成故障。
const CURRENT_PUBLISH_MAX_AGE_MS = 36 * 60 * 60 * 1000;
const STALE_MAX_AGE_MS = 36 * 60 * 60 * 1000;

const STORAGE_CACHE_KEY = "aurum_snapshot_cache_v2";
const STORAGE_META_KEY = "aurum_snapshot_meta_v2";

let memorySnapshot = null;
let memorySource = "离线备用数据";
let memoryWarning = "";
let fetchedAt = 0;
let fetchTtlMs = REMOTE_TTL_MS;
let refreshPromise = null;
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

function prepareSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== "object") return snapshot;
  const minute = Math.floor(Date.now() / 60000);
  if (snapshot === preparedRef && minute === preparedMinute && preparedValue) {
    return preparedValue;
  }
  if (snapshot.__isLazySharded) {
    const fresh = snapshot.actionsFresh !== false && isActionFresh(snapshot.updatedAt);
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
  if (next && next.us && Array.isArray(next.us.stocks)) {
    const bundledMap = new Map(
      ((bundledSnapshot && bundledSnapshot.us && bundledSnapshot.us.stocks) || [])
        .filter((b) => b && b.symbol)
        .map((b) => [b.symbol, b]),
    );
    next.us = {
      ...next.us,
      stocks: next.us.stocks.map((s) => {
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
          }
        }
        if ((!Array.isArray(patched.klines) || !patched.klines.length) && b && Array.isArray(b.klines) && b.klines.length) {
          patched = { ...patched, klines: alignBackfilledKlines(b.klines, patched.price) };
        }
        return patched;
      }),
    };
  }
  if (
    next
    && next.us
    && (!Array.isArray(next.us.sleeveQuotes) || !next.us.sleeveQuotes.length)
    && Array.isArray(bundledSnapshot?.us?.sleeveQuotes)
    && bundledSnapshot.us.sleeveQuotes.length
  ) {
    next.us = { ...next.us, sleeveQuotes: bundledSnapshot.us.sleeveQuotes };
  } else if (
    next
    && next.us
    && Array.isArray(next.us.sleeveQuotes)
    && next.us.sleeveQuotes.some((q) => q && (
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
    && Array.isArray(bundledSnapshot?.us?.sleeveQuotes)
  ) {
    const bSleeveMap = new Map(bundledSnapshot.us.sleeveQuotes.filter((q) => q && q.symbol).map((q) => [q.symbol, q]));
    next.us = {
      ...next.us,
      sleeveQuotes: next.us.sleeveQuotes.map((q) => {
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
  if (next && !next.globalMarkets && bundledSnapshot?.globalMarkets) {
    next.globalMarkets = bundledSnapshot.globalMarkets;
  } else if (
    next
    && next.globalMarkets
    && next.globalMarkets.indices
    && typeof next.globalMarkets.indices === "object"
    && bundledSnapshot?.globalMarkets?.indices
    && typeof bundledSnapshot.globalMarkets.indices === "object"
  ) {
    const srcIdx = next.globalMarkets.indices;
    const bIdx = bundledSnapshot.globalMarkets.indices;
    const needsFill = Object.keys(srcIdx).some((k) => {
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
      next.globalMarkets = { ...next.globalMarkets, indices: patchedIndices };
    }
  }
  if (
    next
    && next.hk
    && Array.isArray(bundledSnapshot?.hk?.history)
    && bundledSnapshot.hk.history.length > 0
  ) {
    const bHkMap = new Map(
      bundledSnapshot.hk.history
        .filter((x) => x && (x.code || x.stockCode || x.id))
        .map((x) => [String(x.code || x.stockCode || x.id).toUpperCase(), x]),
    );
    const needMergeLen = bundledSnapshot.hk.history.length > (Array.isArray(next.hk.history) ? next.hk.history.length : 0);
    const needKlineFill = Array.isArray(next.hk.history) && next.hk.history.some((item) => {
      if (!item || (Array.isArray(item.klines) && item.klines.length)) return false;
      const b = bHkMap.get(String(item.code || item.stockCode || item.id || "").toUpperCase());
      return Boolean(b && Array.isArray(b.klines) && b.klines.length);
    });
    if (needMergeLen || needKlineFill) {
      const mergedByCode = new Map();
      for (const item of next.hk.history || []) {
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
      for (const item of bundledSnapshot.hk.history) {
        const key = String(item?.code || item?.stockCode || item?.id || "").toUpperCase();
        if (key && !mergedByCode.has(key)) mergedByCode.set(key, item);
      }
      next.hk = {
        ...next.hk,
        history: [...mergedByCode.values()].sort((a, b) =>
          String(b?.listingDate || "").localeCompare(String(a?.listingDate || "")),
        ),
      };
    }
  }
  if (next && next.hk && !next.hk.pipeline && bundledSnapshot?.hk?.pipeline) {
    next.hk = { ...next.hk, pipeline: bundledSnapshot.hk.pipeline };
  }
  if (next && next.aShare && !next.aShare.bondYield10y && bundledSnapshot?.aShare?.bondYield10y) {
    next.aShare = { ...next.aShare, bondYield10y: bundledSnapshot.aShare.bondYield10y };
  }
  if (
    next
    && next.aShare
    && Array.isArray(next.aShare.quotes)
    && next.aShare.quotes.some((q) => q && (!Array.isArray(q.klines) || !q.klines.length))
    && Array.isArray(bundledSnapshot?.aShare?.quotes)
  ) {
    const bAMap = new Map(bundledSnapshot.aShare.quotes.filter((q) => q && q.code).map((q) => [q.code, q]));
    next.aShare = {
      ...next.aShare,
      quotes: next.aShare.quotes.map((q) => {
        if (!q || (Array.isArray(q.klines) && q.klines.length)) return q;
        const b = bAMap.get(q.code);
        return b && Array.isArray(b.klines) && b.klines.length
          ? { ...q, klines: alignBackfilledKlines(b.klines, q.currentPrice) }
          : q;
      }),
    };
  }
  if (
    next
    && next.aShare
    && Array.isArray(next.aShare.funds)
    && next.aShare.funds.some((f) => f && (!Array.isArray(f.klines) || !f.klines.length))
    && Array.isArray(bundledSnapshot?.aShare?.funds)
  ) {
    const bFMap = new Map(bundledSnapshot.aShare.funds.filter((f) => f && f.code).map((f) => [f.code, f]));
    next.aShare = {
      ...next.aShare,
      funds: next.aShare.funds.map((f) => {
        if (!f || (Array.isArray(f.klines) && f.klines.length)) return f;
        const b = bFMap.get(f.code);
        return b && Array.isArray(b.klines) && b.klines.length
          ? { ...f, klines: alignBackfilledKlines(b.klines, f.currentPrice) }
          : f;
      }),
    };
  }
  if (next && next.gold && next.gold.quotes && !next.gold.quotes.silver && bundledSnapshot?.gold?.quotes?.silver) {
    next.gold = {
      ...next.gold,
      quotes: { ...next.gold.quotes, silver: bundledSnapshot.gold.quotes.silver },
      indicators: Array.isArray(next.gold.indicators) && next.gold.indicators.some((x) => x && x.id === "goldSilverRatio")
        ? next.gold.indicators
        : (bundledSnapshot.gold.indicators || next.gold.indicators),
    };
  }
  if (next && next.gold && !next.gold.klines && bundledSnapshot?.gold?.klines) {
    next.gold = { ...next.gold, klines: bundledSnapshot.gold.klines };
  }
  preparedRef = snapshot;
  preparedMinute = minute;
  preparedValue = next;
  return next;
}

function hydrateFromStorage() {
  if (storageChecked) return;
  storageChecked = true;
  const bundled = getBundledSnapshot();
  memorySnapshot = prepareSnapshot(bundled);
  if (typeof wx === "undefined" || !wx || typeof wx.getStorageSync !== "function") return;
  try {
    // 先读百字节级元信息，若本地缓存不比随包快照更新，直接跳过数百 KB 大 JSON 同步反序列化。
    const meta = wx.getStorageSync(STORAGE_META_KEY);
    if (meta && meta.updatedAt && compareSnapshotVersions(meta, memorySnapshot) <= 0) {
      return;
    }
    const cached = wx.getStorageSync(STORAGE_CACHE_KEY);
    if (cached && isUsableSnapshot(cached.snapshot)) {
      if (compareSnapshotVersions(cached.snapshot, memorySnapshot) > 0) {
        memorySnapshot = prepareSnapshot(cached.snapshot);
        memorySource = cached.source || "自动更新";
        memoryWarning = cached.warning || "";
      } else if (typeof wx.setStorage === "function") {
        wx.setStorage({
          key: STORAGE_META_KEY,
          data: { updatedAt: cached.snapshot.updatedAt || "", revisionAt: cached.snapshot.revisionAt || "" },
        });
      }
    }
  } catch (error) {
    // 忽略本地缓存异常，回退随包数据
  }
}

function persistToStorage(snapshot, source, warning) {
  if (typeof wx === "undefined" || !wx || typeof wx.setStorage !== "function") return;
  if (!isUsableSnapshot(snapshot)) return;
  try {
    wx.setStorage({
      key: STORAGE_META_KEY,
      data: { updatedAt: snapshot.updatedAt || "", revisionAt: snapshot.revisionAt || "" },
    });
    wx.setStorage({
      key: STORAGE_CACHE_KEY,
      data: { snapshot, source, warning: warning || "", savedAt: Date.now() },
    });
  } catch (error) {
    // 存储空间不足或受限时静默降级
  }
}

function snapshotVersionKey(snapshot, kind = "") {
  if (!snapshot) return `empty|${kind}`;
  return [
    snapshot.updatedAt || "",
    snapshot.revisionAt || "",
    snapshot.status || "",
    snapshot.actionsFresh === false ? "0" : "1",
    kind || "",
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
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return "更新时间待核验";
  const pad = (part) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function snapshotAgeMs(snapshot) {
  const time = Date.parse(snapshot && snapshot.updatedAt);
  if (Number.isNaN(time)) return Number.POSITIVE_INFINITY;
  return Math.max(0, Date.now() - time);
}

function freshnessKind(snapshot, baseSource, warning) {
  const age = weekdayAgeMs(snapshot && snapshot.updatedAt);
  const warnText = String(warning || "");
  // 仅上游不可用 / 明确缓存回退才算异常；后台回源中、内容偏旧都不是故障。
  if (baseSource === "缓存回退" || UPSTREAM_DOWN_RE.test(warnText)) {
    return "cached";
  }
  if (age > STALE_MAX_AGE_MS) {
    return baseSource === "离线备用数据" ? "offline" : "stale";
  }
  if (snapshot.status === "partial") return "partial";
  // 随包/已发布快照仍在服务窗口内：这是当前可用结论，不是故障。
  // 冷启动先读随包时也不要闪「未连云端」橙条，等云端失败且数据已陈旧再提示。
  if (baseSource === "离线备用数据" || baseSource === "自动更新") {
    return "fresh";
  }
  if (age > CURRENT_PUBLISH_MAX_AGE_MS) return "aging";
  return "fresh";
}

function sourceLabel(snapshot, baseSource, warning) {
  const stamp = formatSnapshotDate(snapshot && snapshot.updatedAt);
  const kind = freshnessKind(snapshot, baseSource, warning);
  // 「自动更新」「离线备用数据」字面必须保留给审计；仅在真异常时改前缀。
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

function mergeCdnQuoteDelta(baseSnapshot, delta) {
  const base = isUsableSnapshot(baseSnapshot) ? baseSnapshot : getBundledSnapshot();
  if (!base || !isCompactQuoteDelta(delta)) return null;
  const stamp = delta.updatedAt;
  const dUsMap = new Map((delta.us.stocks || []).filter((s) => s && s.symbol).map((s) => [s.symbol, s]));
  const mergedUsStocks = ((base.us && base.us.stocks) || []).map((s) => {
    const d = s && dUsMap.get(s.symbol);
    if (!d) return s;
    const nextPrice = Number.isFinite(Number(d.price)) && Number(d.price) > 0 ? Number(d.price) : s.price;
    const nextHist = Array.isArray(s.history) && s.history.length
      ? [...s.history.slice(0, -1), nextPrice]
      : s.history;
    return {
      ...s,
      ...d,
      price: nextPrice,
      asOf: d.asOf || stamp,
      ...(nextHist ? { history: nextHist } : {}),
      ...(Array.isArray(s.klines) && s.klines.length ? { klines: alignBackfilledKlines(s.klines, nextPrice) } : {}),
    };
  });

  const normCode = (c) => String(c || "").replace(/\.(SH|SZ)$/i, "").toUpperCase();
  const dAMap = new Map((delta.aShare.quotes || []).filter((q) => q && q.code).map((q) => [normCode(q.code), q]));
  const mergedAQuotes = ((base.aShare && base.aShare.quotes) || []).map((q) => {
    const d = q && dAMap.get(normCode(q.code));
    if (!d) return q;
    const nextPrice = Number.isFinite(Number(d.currentPrice)) && Number(d.currentPrice) > 0 ? Number(d.currentPrice) : q.currentPrice;
    const nextHist = Array.isArray(q.history) && q.history.length && typeof q.history[0] === "number"
      ? [...q.history.slice(0, -1), nextPrice]
      : q.history;
    return {
      ...q,
      ...(Number.isFinite(nextPrice) ? { currentPrice: nextPrice } : {}),
      ...(Number.isFinite(Number(d.changePercent)) ? { changePercent: Number(d.changePercent) } : {}),
      ...(Number.isFinite(Number(d.currentDividendYield)) ? { currentDividendYield: Number(d.currentDividendYield) } : {}),
      asOf: d.asOf || d.priceAsOf || stamp,
      ...(q.priceAsOf ? { priceAsOf: d.priceAsOf || d.asOf || stamp } : {}),
      ...(nextHist ? { history: nextHist } : {}),
      ...(Array.isArray(q.klines) && q.klines.length ? { klines: alignBackfilledKlines(q.klines, nextPrice) } : {}),
    };
  });

  let mergedHk = base.hk;
  if (base.hk && Array.isArray(delta.hk && delta.hk.listings) && delta.hk.listings.length) {
    const bHkLiveMap = new Map(
      (base.hk.listings || [])
        .filter((l) => l && (l.code || l.rawCode))
        .map((l) => [String(l.code || l.rawCode).replace(/\.HK$/i, "").toUpperCase(), l]),
    );
    const mergedListings = delta.hk.listings.map((dl) => {
      const k = String((dl && (dl.code || dl.rawCode)) || "").replace(/\.HK$/i, "").toUpperCase();
      const bl = bHkLiveMap.get(k);
      return bl ? { ...bl, ...dl } : dl;
    });
    mergedHk = { ...base.hk, listings: mergedListings };
  }

  const bGold = base.gold || {};
  const bGoldQ = bGold.quotes || {};
  const dGoldQ = (delta.gold && delta.gold.quotes) || {};
  const mergedGold = {
    ...bGold,
    updatedAt: stamp,
    quotes: {
      ...bGoldQ,
      international: { ...(bGoldQ.international || {}), ...(dGoldQ.international || {}), asOf: (dGoldQ.international && dGoldQ.international.asOf) || stamp },
      domestic: { ...(bGoldQ.domestic || {}), ...(dGoldQ.domestic || {}), asOf: (dGoldQ.domestic && dGoldQ.domestic.asOf) || stamp },
    },
  };

  return {
    status: delta.status || base.status || "live",
    sources: base.sources || [],
    updatedAt: stamp,
    revisionAt: delta.revisionAt || stamp,
    us: { ...(base.us || {}), stocks: mergedUsStocks },
    aShare: { ...(base.aShare || {}), quotes: mergedAQuotes },
    hk: mergedHk,
    gold: mergedGold,
    investors: base.investors,
    ...(base.globalMarkets ? { globalMarkets: base.globalMarkets } : {}),
  };
}

function normalizeCdnPayload(cdnResult, currentSnapshot) {
  if (!cdnResult || !cdnResult.ok) return null;
  if (cdnResult.unchanged) return cdnResult;
  if (isUsableSnapshot(cdnResult.data)) return cdnResult;
  if (isCompactQuoteDelta(cdnResult.data)) {
    // 若本地/随包快照已比轻量直连摘要更新（或同批次），绝不拿旧摘要回盖本地新版；
    // 仅当直连摘要确实更新时才合并行情增量。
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

// 每日自动更新在工作日早上跑一次；超过 30 个工作小时说明直连文件没跟上，改问云函数。
const CDN_ACCEPT_MAX_AGE_MS = 30 * 60 * 60 * 1000;
function isCdnCurrent(snapshot) {
  const updatedAt = snapshot && snapshot.updatedAt;
  return Number.isFinite(Date.parse(updatedAt)) && weekdayAgeMs(updatedAt) <= CDN_ACCEPT_MAX_AGE_MS;
}

function fetchLatest(force) {
  hydrateFromStorage();
  const now = Date.now();
  if (!force && fetchedAt && now - fetchedAt < fetchTtlMs) {
    return Promise.resolve({
      snapshot: memorySnapshot,
      source: memorySource,
      warning: memoryWarning,
      reused: true,
    });
  }
  if (refreshPromise) return refreshPromise;
  const cdnUrl = runtimeConfig && runtimeConfig.snapshotCdnUrl;
  const metaCloudFileId = runtimeConfig && runtimeConfig.metaCloudFileId;
  const snapshotCloudFileId = runtimeConfig && runtimeConfig.snapshotCloudFileId;
  const canUseHttpCdn = Boolean(cdnTransport && cdnTransport.isValidCdnUrl(cdnUrl));
  const canUseCloudStorageCdn = Boolean(
    cdnTransport
      && typeof cdnTransport.isValidCloudFileId === "function"
      && typeof cdnTransport.fetchSnapshotFromCloudStorage === "function"
      && cdnTransport.isValidCloudFileId(snapshotCloudFileId),
  );
  const canUseCdn = canUseHttpCdn || canUseCloudStorageCdn;
  const freeDirectOnly = Boolean(runtimeConfig && (runtimeConfig.freeDataDirectOnly || runtimeConfig.freeMode) && isRealMiniRuntime());
  const canUseCloud = Boolean(!freeDirectOnly && typeof wx !== "undefined" && wx && wx.cloud && typeof wx.cloud.callFunction === "function");
  if (!canUseCdn && !canUseCloud) {
    return Promise.resolve(null);
  }
  const payload = { action: "getSnapshot", force: Boolean(force) };
  if (!force && isUsableSnapshot(memorySnapshot) && memorySnapshot.updatedAt) {
    payload.clientUpdatedAt = memorySnapshot.updatedAt;
    payload.clientRevisionAt = memorySnapshot.revisionAt || memorySnapshot.updatedAt;
  }
  const requestRemote = async () => {
    // 方案 A（国内静态云存储 CDN / 自有备案 CDN）+ 512MB 热态云函数 180ms 对冲竞速：
    // 国内静态 CDN 命中时 0 云函数冷启动极速返回；超过 180ms 或版本落后时并发拉起 aurum-data。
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
      let hedgeTimer = null;
      const cdnFetchOpts = {
        force: Boolean(force),
        clientUpdatedAt: payload.clientUpdatedAt || "",
        clientRevisionAt: payload.clientRevisionAt || "",
      };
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
        if (cdnResult.unchanged && isUsableSnapshot(memorySnapshot) && isCdnCurrent(memorySnapshot)) {
          if (cdnResult.cache === "cdn-already-newer" && canUseCloud) {
            cdnFallback = cdnResult;
          } else {
            return cdnResult;
          }
        } else if (!cdnResult.unchanged && isUsableSnapshot(cdnResult.data)) {
          if (isCdnCurrent(cdnResult.data) && isRemoteNewerOrEqual(cdnResult.data, memorySnapshot)) return cdnResult;
          cdnFallback = cdnResult;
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
  refreshPromise = requestRemote().then((result) => {
    fetchedAt = Date.now();
    if (!result || !result.ok) throw new Error("云端快照暂不可用");
    const warning = result.warning || "";
    if (result.unchanged && isUsableSnapshot(memorySnapshot)) {
      memorySnapshot = prepareSnapshot(memorySnapshot);
      memorySource = UPSTREAM_DOWN_RE.test(warning) ? "缓存回退" : "自动更新";
      memoryWarning = warning;
      fetchTtlMs = REMOTE_TTL_MS;
      return {
        snapshot: memorySnapshot,
        source: memorySource,
        warning: memoryWarning,
        unchanged: true,
      };
    }
    if (!isUsableSnapshot(result.data)) throw new Error("云端快照暂不可用");
    const remoteSnapshot = prepareSnapshot(result.data);
    // 资料暂缺也是有效的新状态；不能因为黄金区间暂停，就拒收其他市场的新行情。
    if (isRemoteNewerOrEqual(remoteSnapshot, memorySnapshot)) {
      memorySnapshot = remoteSnapshot;
      // CACHE_REFRESHING（后台回源中）以前也被算成「缓存回退」，等于每次云端
      // 顺手刷新都在七个页面顶上挂一条橙色告警。只有取不到数才是回退。
      memorySource = UPSTREAM_DOWN_RE.test(warning) ? "缓存回退" : "自动更新";
      memoryWarning = warning;
      persistToStorage(remoteSnapshot, memorySource, memoryWarning);
    }
    fetchTtlMs = REMOTE_TTL_MS;
    return {
      snapshot: memorySnapshot,
      source: memorySource,
      warning: memoryWarning,
    };
  }).catch(() => {
    fetchedAt = Date.now();
    fetchTtlMs = DEGRADED_TTL_MS;
    memoryWarning = "UPSTREAM_TEMPORARILY_UNAVAILABLE";
    memorySource = "缓存回退";
    return { snapshot: prepareSnapshot(memorySnapshot), source: memorySource, warning: memoryWarning };
  }).finally(() => {
    refreshPromise = null;
  });
  return refreshPromise;
}

function prefetchSnapshot() {
  hydrateFromStorage();
  return fetchLatest(false).catch(() => null);
}

function loadSnapshot(onUpdate, onComplete, options = {}) {
  hydrateFromStorage();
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
    const initialKind = freshnessKind(initialSnapshot, initialSource, initialWarning);
    deliveredKey = snapshotVersionKey(initialSnapshot, initialKind);
    onUpdate(
      initialSnapshot,
      sourceLabel(initialSnapshot, initialSource, initialWarning),
      { warning: initialWarning, kind: initialKind, versionKey: deliveredKey },
    );
  }
  const force = Boolean(options.force);
  if (!force && deliveredKey && fetchedAt && Date.now() - fetchedAt < fetchTtlMs) {
    if (typeof onComplete === "function") onComplete();
    return;
  }
  const runRemote = () => {
    fetchLatest(force)
      .then((latest) => {
        if (!latest || latest.reused || !isUsableSnapshot(latest.snapshot)) return;
        const nextKind = freshnessKind(latest.snapshot, latest.source, latest.warning);
        const nextKey = snapshotVersionKey(latest.snapshot, nextKind);
        if (latest.unchanged && nextKey === deliveredKey && !force) return;
        onUpdate(
          latest.snapshot,
          sourceLabel(latest.snapshot, latest.source, latest.warning),
          { warning: latest.warning || "", kind: nextKind, versionKey: nextKey },
        );
      })
      .finally(() => {
        if (typeof onComplete === "function") onComplete();
      });
  };
  if (!force && deliveredKey && typeof wx !== "undefined" && wx && typeof wx.canIUse === "function" && typeof setTimeout === "function") {
    setTimeout(runRemote, 48);
  } else {
    runRemote();
  }
}

function peekBundledUpdatedAt() {
  if (_bundledSnapshot && _bundledSnapshot.updatedAt) return _bundledSnapshot.updatedAt;
  if (_homeBoot && _homeBoot.updatedAt) return _homeBoot.updatedAt;
  const bundled = getBundledSnapshot();
  return (bundled && bundled.updatedAt) || "";
}

function warmSnapshotCache() {
  hydrateFromStorage();
}

const storeExports = {
  getBundledSnapshot,
  createLazyBundledSnapshot,
  peekBundledUpdatedAt,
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
