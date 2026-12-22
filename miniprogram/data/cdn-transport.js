// 方案 A：国内极速静态直连通道（支持腾讯云开发自带国内 COS 静态云存储 CDN cloud://... 与已备案 HTTPS 自有域名）。
// 未配置或网络异常时自动无缝回退 aurum-data 云函数与随包按市场分片快照，零单点风险。
const CDN_TIMEOUT_MS = 2500;
let cachedEtag = "";

function isValidCdnUrl(url) {
  return typeof url === "string" && /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}\//i.test(url.trim());
}

function isValidCloudFileId(fileId) {
  return typeof fileId === "string" && /^cloud:\/\/[a-z0-9._-]+\/.+\.json$/i.test(fileId.trim());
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

function fetchSnapshotFromCdn(url, { force = false, clientUpdatedAt = "", clientRevisionAt = "" } = {}) {
  if (!isValidCdnUrl(url)) return Promise.resolve(null);
  if (typeof wx === "undefined" || !wx || typeof wx.request !== "function") return Promise.resolve(null);
  return new Promise((resolve) => {
    const header = { accept: "application/json" };
    if (!force && cachedEtag) header["If-None-Match"] = cachedEtag;
    const targetUrl = force ? `${url}${url.includes("?") ? "&" : "?"}t=${Date.now()}` : url;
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
        if (nextEtag) cachedEtag = String(nextEtag);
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
            cache: "cdn",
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

module.exports = {
  isValidCdnUrl,
  isValidCloudFileId,
  fetchSnapshotFromCdn,
  fetchSnapshotFromCloudStorage,
};
