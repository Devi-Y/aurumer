// 方案 A：国内极速静态/边缘直连通道（支持已备案 HTTPS 自有域名 ESA 边缘切片 /mp/aurum/snapshot、/aurum/snapshot，
// 兼容旧版动态代理 /aurum/api/live-snapshot 与腾讯云静态存储）。
// 支持 boot.json (~500B 极速摘要)、{hk,us,a,gold,guru}.json 按需分片与 full.json 全量快照 + ETag 304 协商缓存。
const CDN_TIMEOUT_MS = 8000;
const STATIC_SLICE_CACHE_VERSION = "094";
const etagByKey = Object.create(null);

const STATIC_SLICE_FILES = {
  boot: "boot.json",
  meta: "boot.json",
  hk: "hk.json",
  us: "us.json",
  a: "a.json",
  ashare: "a.json",
  gold: "gold.json",
  guru: "guru.json",
  investors: "guru.json",
  full: "full.json",
  all: "full.json",
};

function isValidCdnUrl(url) {
  return typeof url === "string" && /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}\//i.test(url.trim());
}

function isStaticSliceBaseUrl(url) {
  if (!isValidCdnUrl(url)) return false;
  const clean = url.trim().split("?")[0].replace(/\/+$/, "");
  return /\/aurum\/snapshot$/i.test(clean);
}

function isShardedCdnUrl(url) {
  return isValidCdnUrl(url) && !/\.json(\?|$)/i.test(url.trim());
}

function isValidCloudFileId(fileId) {
  return typeof fileId === "string" && /^cloud:\/\/[a-z0-9._-]+\/.+\.json$/i.test(fileId.trim());
}

function appendQuery(baseUrl, params) {
  const entries = Object.entries(params || {}).filter(([, v]) => v !== undefined && v !== null && v !== "");
  if (!entries.length) return baseUrl;
  const qs = entries.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`).join("&");
  return `${baseUrl}${baseUrl.includes("?") ? "&" : "?"}${qs}`;
}

function resolveCdnRequestUrl(url, { market = "", force = false } = {}) {
  const trimmed = String(url || "").trim();
  const normalizedMarket = String(market || "").trim().toLowerCase();
  if (isStaticSliceBaseUrl(trimmed)) {
    const qIdx = trimmed.indexOf("?");
    const cleanBase = (qIdx >= 0 ? trimmed.slice(0, qIdx) : trimmed).replace(/\/+$/, "");
    const existingQuery = qIdx >= 0 ? trimmed.slice(qIdx + 1) : "";
    if (force) {
      const forceApiUrl = cleanBase.replace(/\/(?:mp\/)?aurum\/snapshot$/i, "/aurum/api/live-snapshot");
      return appendQuery(forceApiUrl, {
        ...(normalizedMarket && normalizedMarket !== "full" && normalizedMarket !== "all" ? { market: normalizedMarket } : {}),
        t: Date.now(),
      });
    }
    const fileName = STATIC_SLICE_FILES[normalizedMarket || "full"] || "full.json";
    const fileUrl = `${cleanBase}/${fileName}${existingQuery ? `?${existingQuery}` : ""}`;
    if (/\/mp\/aurum\/snapshot$/i.test(cleanBase) && !/(?:^|&)v=/.test(existingQuery)) {
      return appendQuery(fileUrl, { v: STATIC_SLICE_CACHE_VERSION });
    }
    return fileUrl;
  }
  return appendQuery(trimmed, {
    ...(normalizedMarket ? { market: normalizedMarket } : {}),
    ...(force ? { t: Date.now() } : {}),
  });
}

function downloadCloudJson(fileId) {
  if (!isValidCloudFileId(fileId)) return Promise.resolve(null);
  if (
    typeof wx === "undefined"
    || !wx
    || !wx.cloud
    || typeof wx.cloud.downloadFile !== "function"
    || typeof wx.getFileSystemManager !== "function"
  ) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    let done = false;
    const finish = (val) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(val);
    };
    const timer = setTimeout(() => finish(null), CDN_TIMEOUT_MS);
    wx.cloud.downloadFile({
      fileID: fileId,
      success(res) {
        const tempPath = res && res.tempFilePath;
        if (!tempPath) {
          finish(null);
          return;
        }
        try {
          const fs = wx.getFileSystemManager();
          fs.readFile({
            filePath: tempPath,
            encoding: "utf8",
            success(readRes) {
              try {
                const parsed = JSON.parse(String((readRes && readRes.data) || ""));
                finish(parsed && typeof parsed === "object" ? parsed : null);
              } catch (_) {
                finish(null);
              }
              try { fs.unlink({ filePath: tempPath }); } catch (_) {}
            },
            fail() {
              finish(null);
            },
          });
        } catch (_) {
          finish(null);
        }
      },
      fail() {
        finish(null);
      },
    });
  });
}

async function fetchSnapshotFromCloudStorage({
  metaCloudFileId = "",
  snapshotCloudFileId = "",
  force = false,
  clientUpdatedAt = "",
  clientRevisionAt = "",
} = {}) {
  if (!isValidCloudFileId(snapshotCloudFileId)) return null;
  if (!force && clientUpdatedAt && isValidCloudFileId(metaCloudFileId)) {
    const meta = await downloadCloudJson(metaCloudFileId);
    if (meta && meta.updatedAt) {
      const sameUpdated = meta.updatedAt === clientUpdatedAt;
      const sameRev = (meta.revisionAt || meta.updatedAt) === (clientRevisionAt || clientUpdatedAt);
      if (sameUpdated && sameRev) {
        return {
          ok: true,
          unchanged: true,
          updatedAt: meta.updatedAt,
          revisionAt: meta.revisionAt || meta.updatedAt,
          cache: "cloud-cdn-304",
        };
      }
    }
  }
  const data = await downloadCloudJson(snapshotCloudFileId);
  if (data && typeof data === "object" && data.updatedAt) {
    return {
      ok: true,
      data,
      updatedAt: data.updatedAt,
      revisionAt: data.revisionAt || data.updatedAt,
      cache: "cloud-cdn",
    };
  }
  return null;
}

function fetchSnapshotFromCdn(url, { force = false, clientUpdatedAt = "", clientRevisionAt = "", market = "" } = {}) {
  if (!isValidCdnUrl(url)) return Promise.resolve(null);
  if (typeof wx === "undefined" || !wx || typeof wx.request !== "function") return Promise.resolve(null);
  return new Promise((resolve) => {
    const normalizedBase = String(url).trim().replace(/\/+$/, "");
    const normalizedMarket = String(market || "").trim().toLowerCase();
    const cacheSlot = `${normalizedBase}|${normalizedMarket || "full"}`;
    const header = { accept: "application/json" };
    if (!force && etagByKey[cacheSlot]) header["If-None-Match"] = etagByKey[cacheSlot];
    const targetUrl = resolveCdnRequestUrl(url, { market: normalizedMarket, force: Boolean(force) });
    wx.request({
      url: targetUrl,
      method: "GET",
      timeout: CDN_TIMEOUT_MS,
      header,
      dataType: "json",
      success(res) {
        const code = Number(res && res.statusCode);
        const resHeaders = (res && res.header) || {};
        const nextEtag = resHeaders.ETag || resHeaders.etag || "";
        if (nextEtag) etagByKey[cacheSlot] = String(nextEtag);
        if (code === 304) {
          resolve({
            ok: true,
            unchanged: true,
            updatedAt: clientUpdatedAt,
            revisionAt: clientRevisionAt || clientUpdatedAt,
            cache: "cdn-304",
          });
          return;
        }
        if (code === 200 && res.data && typeof res.data === "object") {
          resolve({
            ok: true,
            data: res.data,
            updatedAt: res.data.updatedAt,
            revisionAt: res.data.revisionAt || res.data.updatedAt,
            cache: market ? `cdn-${market}` : "cdn",
          });
          return;
        }
        resolve(null);
      },
      fail() {
        resolve(null);
      },
    });
  });
}

function fetchBootFromCdn(url, options = {}) {
  if (!isShardedCdnUrl(url)) return Promise.resolve(null);
  return fetchSnapshotFromCdn(url, { ...options, market: "boot" });
}

module.exports = {
  isValidCdnUrl,
  isStaticSliceBaseUrl,
  isShardedCdnUrl,
  resolveCdnRequestUrl,
  isValidCloudFileId,
  fetchSnapshotFromCdn,
  fetchBootFromCdn,
  fetchSnapshotFromCloudStorage,
};
