"use strict";

const https = require("node:https");
const { sanitizeSnapshot } = require("./sanitize");
const { writeFactVersions } = require("./fact-versions");
const { degradeStaleActions, snapshotAgeMs, isActionFresh, weekdayAgeMs, compareSnapshotVersions } = require("./action-freshness");
const { alertOpsOnce } = require("./ops-alert");

/** 部署后可用 health 核对：必须与 Git 该文件一致。 */
const SOURCE_REVISION = "2026-12-22-wangyue-076-shards-cdn";
const SOURCE_URL = "https://devi-y.github.io/aurumer/data/live-snapshot.json";
// 五条官方回源通道：GitHub Pages 保底，其余四路直接拉取小程序专用瘦身包 live-snapshot-mini.json（体积直降 74%）。
// 撤除会出现数小时缓存滞后的 gcore 边缘别名，改用实时刷新的官方 fastly / cdn.jsdelivr 与 GitHub API/Raw。
const SOURCE_URLS = [
  SOURCE_URL,
  "https://raw.githubusercontent.com/Devi-Y/aurumer/main/data/live-snapshot-mini.json",
  "https://api.github.com/repos/Devi-Y/aurumer/contents/data/live-snapshot-mini.json?ref=main",
  "https://fastly.jsdelivr.net/gh/Devi-Y/aurumer@main/data/live-snapshot-mini.json",
  "https://cdn.jsdelivr.net/gh/Devi-Y/aurumer@main/data/live-snapshot-mini.json",
];
/** 10 分钟内视为新鲜；超过则后台回源，前台仍先读缓存。 */
const CACHE_TTL_MS = 10 * 60 * 1000;
/** 可读的陈旧缓存上限（按交易日计 36 小时，跨周末最长保留 96 小时自然时，避免周日晚/周一早误丢周五收盘缓存）。 */
const SERVE_STALE_MAX_MS = 36 * 60 * 60 * 1000;
const SERVE_STALE_WALL_MAX_MS = 96 * 60 * 60 * 1000;
/**
 * 平台默认超时常为 3 秒，CLI 不一定写入 config.json 的超时。
 * 前台读路径必须在该预算内结束；回源放后台。
 */
const PLATFORM_SAFE_MS = 2500;
// 留出数据库缓存与事实版本写入时间，同时给 2MB 完整一年期快照充足跨网下载窗口。
const WARM_REQUEST_TIMEOUT_MS = 10500;
const PERSISTENCE_BUDGET_MS = 5000;
const MAX_RESPONSE_BYTES = 3 * 1024 * 1024;

const CACHE_COLLECTION = "data_snapshot_cache";
const CACHE_DOC_ID = "live-snapshot";
const WARM_TRIGGER_NAME = "data-snapshot-warm";

let cachedResult = null;
let cachedAt = 0;
let pendingRefresh = null;
let database = null;
let cloudSdk = null;
let cdnMetaFileId = "";
let cdnSnapshotFileId = "";

function getCloud() {
  if (cloudSdk !== null) return cloudSdk;
  try {
    const cloud = require("wx-server-sdk");
    cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
    cloudSdk = cloud;
  } catch (error) {
    cloudSdk = false;
  }
  return cloudSdk;
}

function getDatabase() {
  if (database !== null) return database;
  try {
    const cloud = getCloud();
    database = cloud && typeof cloud.database === "function" ? cloud.database() : false;
  } catch (error) {
    console.warn("数据库缓存不可用，仅使用内存缓存", error && error.message);
    database = false;
  }
  return database;
}

function slimForMiniCloud(data) {
  if (!data || typeof data !== "object") return data;
  const next = { ...data };
  if (next.aShare && Array.isArray(next.aShare.quotes)) {
    next.aShare = {
      ...next.aShare,
      quotes: next.aShare.quotes.map((quote) => {
        if (!quote || typeof quote !== "object") return quote;
        const { quoteNote, actionPriceNote, sustainableDividendYield, annualDividendPer100k, ...rest } = quote;
        if (Array.isArray(rest.history) && rest.history.length && typeof rest.history[0] === "object") {
          const validRows = rest.history.filter((r) => r && Number.isFinite(Number(r.close)) && Number(r.close) > 0);
          if (validRows.length) {
            rest.historyRange = [String(validRows[0].date || ""), String(validRows[validRows.length - 1].date || "")];
            rest.history = validRows.map((r) => Number(r.close));
          }
        }
        return rest;
      }),
    };
  }
  if (next.aShare && Array.isArray(next.aShare.fundamentals)) {
    next.aShare = {
      ...next.aShare,
      fundamentals: next.aShare.fundamentals.map((fund) => {
        if (!fund || typeof fund !== "object" || !Array.isArray(fund.dividendHistory)) return fund;
        const trimmedHistory = fund.dividendHistory
          .filter((yr) => {
            const yNum = Number(yr && yr.year);
            return !Number.isFinite(yNum) || yNum >= 2014;
          })
          .map((yr) => ({
            year: yr.year,
            distributions: Array.isArray(yr.distributions)
              ? yr.distributions.map((d) => {
                  if (!d || typeof d !== "object") return d;
                  const slimDist = {
                    reportBasis: d.reportBasis,
                    exDividendDate: d.exDividendDate,
                    perTenSharesRmb: d.perTenSharesRmb,
                    plan: d.plan,
                  };
                  if (d.status) slimDist.status = d.status;
                  if (d.implementationStatus) slimDist.implementationStatus = d.implementationStatus;
                  if (d.dividendType) slimDist.dividendType = d.dividendType;
                  if (d.noticeDate) slimDist.noticeDate = d.noticeDate;
                  return slimDist;
                })
              : [],
          }));
        return { ...fund, dividendHistory: trimmedHistory };
      }),
    };
  }
  if (next.globalMarkets && typeof next.globalMarkets === "object") {
    let gm = next.globalMarkets;
    if (gm.calendar && typeof gm.calendar === "object") {
      gm = {
        ...gm,
        calendar: {
          upcomingDividends: Array.isArray(gm.calendar.upcomingDividends) ? gm.calendar.upcomingDividends.slice(0, 10) : [],
          macros: Array.isArray(gm.calendar.macros) ? gm.calendar.macros.slice(0, 6) : [],
        },
      };
    }
    if (gm.indices && typeof gm.indices === "object") {
      const keepChartKeys = new Set(["spx", "ixic", "dji"]);
      const slimIndices = {};
      for (const [k, idx] of Object.entries(gm.indices)) {
        if (!idx || typeof idx !== "object" || keepChartKeys.has(k)) {
          slimIndices[k] = idx;
        } else {
          const { series, klines, weekKlines, recentBars, ...scalarIdx } = idx;
          slimIndices[k] = scalarIdx;
        }
      }
      gm = { ...gm, indices: slimIndices };
    }
    next.globalMarkets = gm;
  }
  return next;
}

async function syncStaticCloudStorageCdn(data) {
  const cloud = getCloud();
  if (!cloud || typeof cloud.uploadFile !== "function" || !data || !data.updatedAt) return null;
  try {
    const metaPayload = {
      ok: true,
      status: data.status || "live",
      updatedAt: data.updatedAt,
      revisionAt: data.revisionAt || data.updatedAt,
      actionsFresh: data.actionsFresh !== false,
      revision: SOURCE_REVISION,
    };
    const [metaRes, snapRes] = await Promise.all([
      cloud.uploadFile({
        cloudPath: "aurum-cdn/meta.json",
        fileContent: Buffer.from(JSON.stringify(metaPayload), "utf8"),
      }),
      cloud.uploadFile({
        cloudPath: "aurum-cdn/live-snapshot-mini.json",
        fileContent: Buffer.from(JSON.stringify(data), "utf8"),
      }),
    ]);
    if (metaRes && metaRes.fileID) cdnMetaFileId = String(metaRes.fileID);
    if (snapRes && snapRes.fileID) cdnSnapshotFileId = String(snapRes.fileID);
    return { metaFileId: cdnMetaFileId, snapshotFileId: cdnSnapshotFileId };
  } catch (error) {
    console.warn("云存储静态 CDN 同步跳过", error && error.message);
    return null;
  }
}

function ageMs(storedAt) {
  const stamp = Number(storedAt || 0);
  if (!Number.isFinite(stamp) || stamp <= 0) return Number.POSITIVE_INFINITY;
  return Math.max(0, Date.now() - stamp);
}

function isServeCacheUsable(storedAt, updatedAt) {
  if (ageMs(storedAt) > SERVE_STALE_WALL_MAX_MS) return false;
  if (updatedAt) return weekdayAgeMs(updatedAt) <= SERVE_STALE_MAX_MS;
  return ageMs(storedAt) <= SERVE_STALE_MAX_MS;
}

async function readPersistedSnapshot() {
  const db = getDatabase();
  if (!db) return null;
  try {
    const result = await db.collection(CACHE_COLLECTION).doc(CACHE_DOC_ID).get();
    const record = result && result.data;
    if (!record || !record.payload) return null;
    const snapUpdatedAt = record.updatedAt || record.payload.updatedAt || record.payload.data?.updatedAt;
    if (!isServeCacheUsable(record.storedAt, snapUpdatedAt)) return null;
    return { ...record.payload,
      revisionAt: record.payload.revisionAt || record.payload.data?.revisionAt || record.revisionAt || record.payload.updatedAt,
      storedAt: record.storedAt };
  } catch (error) {
    return null;
  }
}

async function writePersistedSnapshot(payload) {
  const db = getDatabase();
  if (!db) return null;
  const record = { payload, storedAt: Date.now(), updatedAt: payload.updatedAt,
    revisionAt: payload.revisionAt || payload.updatedAt, revision: SOURCE_REVISION };
  const persist = async () => {
    // 原子比较版本，避免两个冷启动任务先后覆盖较新的快照。
    if (typeof db.runTransaction !== "function") throw new Error("缓存事务不可用，保留数据库原版本");
    return db.runTransaction(async (transaction) => {
      const doc = transaction.collection(CACHE_COLLECTION).doc(CACHE_DOC_ID);
      let previous;
      try { const result = await doc.get(); previous = Array.isArray(result.data) ? result.data[0] : result.data; }
      catch (error) {
        if (!/document.*not.*exist|DOCUMENT_NOT_EXIST|not found/i.test(String(error.message || error))) throw error;
      }
      const previousVersion = previous && {
        updatedAt: previous.payload?.updatedAt || previous.updatedAt,
        revisionAt: previous.payload?.revisionAt || previous.payload?.data?.revisionAt || previous.revisionAt,
      };
      if (previous && compareSnapshotVersions(previousVersion, record) > 0) {
        return { newer: { ...previous.payload,
          revisionAt: previousVersion.revisionAt || previousVersion.updatedAt } };
      }
      await doc.set({ data: record });
      return { written: true };
    });
  };
  try { return await persist(); }
  catch (error) {
    if (await ensureCollection(error)) {
      try { return await persist(); } catch (retryError) { console.warn("建集合后写入数据库缓存仍失败", retryError.message); return null; }
    }
    console.warn("写入数据库缓存失败", error.message);
    return null;
  }
}

async function ensureCollection(error) {
  const message = String((error && error.message) || "");
  if (!/collection not exists|not exist|DATABASE_COLLECTION_NOT_EXIST/i.test(message)) return false;
  const db = getDatabase();
  if (!db || typeof db.createCollection !== "function") return false;
  try {
    await db.createCollection(CACHE_COLLECTION);
    return true;
  } catch (createError) {
    return /already exist/i.test(String((createError && createError.message) || ""));
  }
}

function readJson(url, timeoutMs, cancellations = null) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let request;
    let response;
    // Socket inactivity timeouts do not bound DNS, a slow body, or redirects.
    // One timer covers the complete download and every redirected request.
    const timer = setTimeout(() => finish(new Error("公开快照请求超时")), timeoutMs);
    const cancel = () => finish(new Error("公开快照请求已取消"));
    const finish = (error, data) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cancellations?.delete(cancel);
      if (error) {
        request?.destroy();
        response?.destroy?.();
        reject(error);
      } else resolve(data);
    };
    cancellations?.add(cancel);

    const visit = (currentUrl, redirectsLeft) => {
      try {
        const nextRequest = https.get(currentUrl, {
          headers: {
            accept: new URL(currentUrl).hostname === "api.github.com" ? "application/vnd.github.raw+json" : "application/json",
            "cache-control": "no-cache",
            "user-agent": "Aurum-WeChat-MiniProgram/1.0",
          },
        }, (incoming) => {
          if (settled || request !== nextRequest) {
            incoming.destroy?.();
            return;
          }
          response = incoming;
          const fail = (error) => { if (response === incoming) finish(error); };
          incoming.on("error", fail);
          incoming.on("aborted", () => fail(new Error("公开快照下载中断")));
          if (incoming.statusCode >= 300 && incoming.statusCode < 400 && incoming.headers.location && redirectsLeft > 0) {
            let nextUrl;
            try { nextUrl = new URL(incoming.headers.location, currentUrl).toString(); }
            catch (error) { finish(error); return; }
            response = null;
            request = null;
            incoming.resume();
            incoming.destroy?.();
            nextRequest.destroy();
            visit(nextUrl, redirectsLeft - 1);
            return;
          }
          if (incoming.statusCode !== 200) {
            finish(new Error(`公开快照返回 HTTP ${incoming.statusCode}`));
            return;
          }
          const chunks = [];
          let size = 0;
          incoming.on("data", (chunk) => {
            if (settled) return;
            size += chunk.length;
            if (size > MAX_RESPONSE_BYTES) {
              finish(new Error("公开快照超过安全大小"));
              return;
            }
            chunks.push(chunk);
          });
          incoming.on("end", () => {
            if (settled) return;
            try {
              finish(null, JSON.parse(Buffer.concat(chunks).toString("utf8")));
            } catch (error) {
              finish(new Error("公开快照不是有效 JSON"));
            }
          });
        });
        request = nextRequest;
        nextRequest.on("error", (error) => {
          if (request === nextRequest) finish(error);
        });
      } catch (error) {
        finish(error);
      }
    };
    visit(url, 2);
  });
}

async function readLatestSnapshot(timeoutMs) {
  const cancellations = new Set();
  const attempts = SOURCE_URLS.map((url) => {
    const separator = url.includes("?") ? "&" : "?";
    return readJson(`${url}${separator}mini=${Date.now()}`, timeoutMs, cancellations)
      .then((data) => {
        // 每个来源单独过同一契约。快但损坏的 JSON 不能赢过有效备源。
        const sanitized = sanitizeSnapshot(data);
        if (!isActionFresh(data.updatedAt)) throw new Error("公开快照已过期");
        if (cachedResult && compareSnapshotVersions(data, cachedResult) < 0) throw new Error("来源落后于已验证缓存");
        return { data, sanitized, url };
      });
  });
  try {
    return await Promise.any(attempts);
  } catch (error) {
    const reasons = Array.isArray(error?.errors)
      ? error.errors.map((reason, index) => `${new URL(SOURCE_URLS[index]).hostname}: ${reason?.message || reason}`)
      : [error?.message || "unknown error"];
    throw new Error(`公开快照多源回源失败；${reasons.join(" | ")}`);
  } finally {
    // A usable winner ends the race; the other download must not consume the
    // cloud function's remaining time while the winner is being persisted.
    for (const cancel of cancellations) cancel();
  }
}

async function persistWarmSideEffects(payload) {
  const db = getDatabase();
  const dataObj = payload && (payload.data || payload);
  const persist = (async () => {
    const cdnPromise = syncStaticCloudStorageCdn(dataObj);
    if (!db) {
      const cdn = await cdnPromise;
      return [null, null, cdn];
    }
    const cache = await writePersistedSnapshot(payload);
    if (cache?.newer) {
      const cdn = await cdnPromise;
      return [cache, null, cdn];
    }
    const [facts, cdn] = await Promise.all([
      writeFactVersions(db, dataObj).catch((error) => {
        console.warn("事实版本写入失败", error.message); return null;
      }),
      cdnPromise,
    ]);
    return [cache, facts, cdn];
  })();
  let timer;
  const budget = new Promise((resolve) => { timer = setTimeout(() => resolve(null), PERSISTENCE_BUDGET_MS); });
  const result = await Promise.race([persist, budget]);
  clearTimeout(timer);
  if (!result) console.warn(`数据库副作用超过 ${PERSISTENCE_BUDGET_MS}ms，已让出 warm 主路径`);
  return result;
}

async function refreshSnapshot(timeoutMs = WARM_REQUEST_TIMEOUT_MS) {
  const persisted = await readPersistedSnapshot();
  if (persisted && (!cachedResult || compareSnapshotVersions(persisted, cachedResult) > 0)) {
    cachedResult = persisted;
    cachedAt = Number(persisted.storedAt || Date.now());
  }
  const result = await readLatestSnapshot(timeoutMs);
  const raw = result.data;
  const data = slimForMiniCloud(result.sanitized || sanitizeSnapshot(raw));
  const fetchedAt = new Date().toISOString();
  cachedResult = {
    ok: true,
    data,
    source: "望岳最新公开数据",
    sourceUrl: result.url,
    updatedAt: data.updatedAt,
    revisionAt: data.revisionAt || data.updatedAt,
    fetchedAt,
    revision: SOURCE_REVISION,
  };
  cachedAt = Date.now();
  const sideEffects = await persistWarmSideEffects(cachedResult);
  if (sideEffects?.[0]?.newer) cachedResult = sideEffects[0].newer;
  if (sideEffects && sideEffects[1]) cachedResult.factStats = sideEffects[1];
  if (sideEffects && sideEffects[2]) cachedResult.cdnFiles = sideEffects[2];
  return cachedResult;
}

function scheduleBackgroundRefresh() {
  if (pendingRefresh) return pendingRefresh;
  pendingRefresh = refreshSnapshot(WARM_REQUEST_TIMEOUT_MS)
    .catch(async (error) => {
      console.warn("后台回源失败", error && error.message);
      await alertOpsOnce("background-refresh-failed", {
        error: error && error.message,
        revision: SOURCE_REVISION,
      });
      return null;
    })
    .finally(() => {
      pendingRefresh = null;
    });
  return pendingRefresh;
}

function applyServeFreshness(result) {
  if (!result || !result.data) return result;
  const data = degradeStaleActions(result.data);
  const contentAge = snapshotAgeMs(data.updatedAt);
  const next = {
    ...result,
    data,
    actionsFresh: data.actionsFresh !== false,
    contentAgeMs: contentAge,
  };
  if (!isActionFresh(data.updatedAt)) {
    next.warning = next.warning || "SNAPSHOT_CONTENT_STALE";
    next.actionDegradeReason = data.actionDegradeReason || "数据过期，暂不提供动作";
  }
  return next;
}

function withCacheMeta(result, cache, extra = {}, event = {}) {
  const fresh = applyServeFreshness(result);
  const response = {
    ...fresh,
    cache,
    revision: SOURCE_REVISION,
    ...extra,
  };
  // 客户端版本协商：非强制刷新且客户端已持有同批次快照时，只返回百字节校验包，
  // 省去每次 10 分钟 TTL 到期后重复传输 ~300KB JSON 的网络开销。
  if (
    !event.force
    && event.clientUpdatedAt
    && response.ok
    && response.data
    && response.updatedAt === event.clientUpdatedAt
    && (response.revisionAt || response.updatedAt) === (event.clientRevisionAt || event.clientUpdatedAt)
  ) {
    return {
      ok: true,
      unchanged: true,
      updatedAt: response.updatedAt,
      revisionAt: response.revisionAt || response.updatedAt,
      actionsFresh: response.actionsFresh,
      contentAgeMs: response.contentAgeMs,
      source: response.source,
      cache: response.cache,
      revision: response.revision,
      ...(response.warning ? { warning: response.warning } : {}),
      ...(response.actionDegradeReason ? { actionDegradeReason: response.actionDegradeReason } : {}),
    };
  }
  return response;
}

function isWarmTimer(event) {
  return Boolean(
    event
    && (event.Type === "Timer" || event.triggerType === "timer")
    && (event.TriggerName === WARM_TRIGGER_NAME || event.triggerName === WARM_TRIGGER_NAME),
  );
}

exports.main = async (event = {}) => {
  const action = event.action || (isWarmTimer(event) ? "warm" : "getSnapshot");

  if (action === "health") {
    const persisted = await readPersistedSnapshot();
    return {
      ok: true,
      revision: SOURCE_REVISION,
      memoryUpdatedAt: cachedResult && cachedResult.updatedAt || null,
      memoryRevisionAt: cachedResult && (cachedResult.revisionAt || cachedResult.updatedAt) || null,
      databaseUpdatedAt: persisted && persisted.updatedAt || null,
      databaseRevisionAt: persisted && (persisted.revisionAt || persisted.updatedAt) || null,
      cache: cachedResult ? "memory" : (persisted ? "database" : "empty"),
      platformSafeMs: PLATFORM_SAFE_MS,
      transactionalCache: Boolean(getDatabase() && typeof getDatabase().runTransaction === "function"),
      cdnMetaFileId: cdnMetaFileId || null,
      cdnSnapshotFileId: cdnSnapshotFileId || null,
    };
  }

  if (action === "warm") {
    try {
      const result = await refreshSnapshot(WARM_REQUEST_TIMEOUT_MS);
      const contentAge = snapshotAgeMs(result.updatedAt);
      if (!isActionFresh(result.updatedAt)) {
        await alertOpsOnce("warm-content-stale", {
          error: `公开快照内容已过期 ${(contentAge / 3_600_000).toFixed(1)} 小时`,
          updatedAt: result.updatedAt,
          revision: SOURCE_REVISION,
        });
      }
      return withCacheMeta({
        ok: true,
        warmed: true,
        updatedAt: result.updatedAt,
        revisionAt: result.revisionAt || result.updatedAt,
        ...(result.cdnFiles ? { cdnFiles: result.cdnFiles } : {}),
      }, "refreshed");
    } catch (error) {
      console.error("aurum-data warm failed", error && error.message);
      await alertOpsOnce("warm-failed", {
        error: error && error.message,
        revision: SOURCE_REVISION,
      });
      const persisted = await readPersistedSnapshot();
      if (persisted) {
        cachedResult = persisted;
        cachedAt = Number(persisted.storedAt || Date.now());
        return withCacheMeta({
          ok: true,
          warmed: false,
          sourceError: String(error && error.message || "").slice(0, 500),
          warning: "UPSTREAM_TEMPORARILY_UNAVAILABLE",
          updatedAt: persisted.updatedAt,
          revisionAt: persisted.revisionAt || persisted.updatedAt,
        }, "stale-database");
      }
      return { ok: false, error: "DATA_TEMPORARILY_UNAVAILABLE", revision: SOURCE_REVISION };
    }
  }

  if (action !== "getSnapshot") {
    return { ok: false, error: "UNSUPPORTED_ACTION", revision: SOURCE_REVISION };
  }

  // 前台：内存 → 数据库缓存立刻返回；过期则后台回源，不阻塞。
  if (!event.force) {
    if (cachedResult && ageMs(cachedAt) < CACHE_TTL_MS) {
      return withCacheMeta(cachedResult, "memory", {}, event);
    }
    if (cachedResult && isServeCacheUsable(cachedAt, cachedResult.updatedAt)) {
      scheduleBackgroundRefresh();
      return withCacheMeta(cachedResult, "stale-memory", {
        warning: ageMs(cachedAt) > CACHE_TTL_MS ? "CACHE_REFRESHING" : undefined,
      }, event);
    }

    const persisted = await readPersistedSnapshot();
    if (persisted) {
      cachedResult = persisted;
      cachedAt = Number(persisted.storedAt || Date.now());
      if (ageMs(cachedAt) >= CACHE_TTL_MS) scheduleBackgroundRefresh();
      return withCacheMeta(persisted, ageMs(cachedAt) < CACHE_TTL_MS ? "database" : "stale-database", {
        warning: ageMs(cachedAt) >= CACHE_TTL_MS ? "CACHE_REFRESHING" : undefined,
      }, event);
    }
  }

  // 无缓存或强制刷新：短超时回源；仍失败再兜底。
  try {
    const result = await refreshSnapshot(event.force ? WARM_REQUEST_TIMEOUT_MS : Math.min(PLATFORM_SAFE_MS, 2000));
    return withCacheMeta(result, "refreshed", {}, event);
  } catch (error) {
    console.error("aurum-data refresh failed", error && error.message);
    await alertOpsOnce("refresh-failed", {
      error: error && error.message,
      revision: SOURCE_REVISION,
    });
    if (cachedResult) {
      return withCacheMeta({
        ...cachedResult,
        warning: "UPSTREAM_TEMPORARILY_UNAVAILABLE",
      }, "stale-memory", {}, event);
    }
    const persisted = await readPersistedSnapshot();
    if (persisted) {
      cachedResult = persisted;
      cachedAt = Number(persisted.storedAt || Date.now());
      return withCacheMeta({
        ...persisted,
        warning: "UPSTREAM_TEMPORARILY_UNAVAILABLE",
      }, "stale-database", {}, event);
    }
    return { ok: false, error: "DATA_TEMPORARILY_UNAVAILABLE", revision: SOURCE_REVISION };
  }
};

module.exports.SOURCE_REVISION = SOURCE_REVISION;
