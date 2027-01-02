"use strict";

/**
 * 二维码保存相册与文本复制工具（支持本地包内路径解析 + 相册拒权 openSetting 引导与自动重试）。
 */

function isAuthDenyError(err) {
  const msg = String((err && (err.errMsg || err.message)) || "");
  return /(?:auth\s*den|authorize\s*no\s*response|scope\.writePhotosAlbum)/i.test(msg);
}

function isCancelError(err) {
  const msg = String((err && (err.errMsg || err.message)) || "");
  return /cancel/i.test(msg) && !isAuthDenyError(err);
}

function resolveLocalImagePath(imagePath) {
  const src = String(imagePath || "").trim();
  if (!src) return Promise.resolve("");
  if (typeof wx === "undefined" || !wx) return Promise.resolve(src);
  // 已经是临时路径或用户文件目录路径时，仍优先尝试 getImageInfo，失败则回退原路径
  if (typeof wx.getImageInfo !== "function") return Promise.resolve(src);
  return new Promise((resolve) => {
    wx.getImageInfo({
      src,
      success(res) {
        resolve((res && res.path) || src);
      },
      fail() {
        resolve(src);
      },
    });
  });
}

function saveImageOnce(filePath) {
  return new Promise((resolve) => {
    if (typeof wx === "undefined" || !wx || typeof wx.saveImageToPhotosAlbum !== "function") {
      resolve({ ok: false, errMsg: "saveImageToPhotosAlbum unavailable" });
      return;
    }
    wx.saveImageToPhotosAlbum({
      filePath,
      success() {
        resolve({ ok: true });
      },
      fail(err) {
        resolve({ ok: false, err, errMsg: String((err && err.errMsg) || "") });
      },
    });
  });
}

function showAuthGuideAndOpenSetting(options = {}) {
  return new Promise((resolve) => {
    if (typeof wx === "undefined" || !wx || typeof wx.showModal !== "function") {
      resolve({ granted: false, cancelled: false });
      return;
    }
    wx.showModal({
      title: options.denyTitle || "需要相册写入权限",
      content: options.denyContent || "保存二维码需要开启「保存到相册」权限，开启后将自动为您保存。",
      confirmText: options.confirmText || "去开启",
      cancelText: options.cancelText || "暂不",
      success(modalRes) {
        if (!modalRes || !modalRes.confirm) {
          resolve({ granted: false, cancelled: true });
          return;
        }
        if (typeof wx.openSetting !== "function") {
          resolve({ granted: false, cancelled: false });
          return;
        }
        wx.openSetting({
          success(settingRes) {
            const auth = (settingRes && settingRes.authSetting) || {};
            resolve({ granted: Boolean(auth["scope.writePhotosAlbum"]), cancelled: false });
          },
          fail() {
            resolve({ granted: false, cancelled: false });
          },
        });
      },
      fail() {
        resolve({ granted: false, cancelled: true });
      },
    });
  });
}

function fallbackPreview(filePath, origPath) {
  try {
    if (typeof wx !== "undefined" && wx && typeof wx.previewImage === "function") {
      const target = filePath || origPath;
      if (target) {
        wx.previewImage({ current: target, urls: [target] });
        return true;
      }
    }
  } catch (_) {}
  return false;
}

/**
 * 保存本地/包内/临时图片（二维码）到系统相册。
 * @param {string} imagePath - 包内路径（如 "/assets/offers/community-wechat.jpg"）或本地文件路径
 * @param {object} [options]
 * @returns {Promise<{ok: boolean, cancelled?: boolean, denied?: boolean, fallbackPreview?: boolean, errMsg?: string}>}
 */
async function saveQrToAlbum(imagePath, options = {}) {
  const opts = options && typeof options === "object" ? options : {};
  const src = String(imagePath || "").trim();
  if (!src || typeof wx === "undefined" || !wx) {
    return { ok: false, errMsg: "invalid imagePath or wx unavailable" };
  }

  const filePath = await resolveLocalImagePath(src);
  if (!filePath) return { ok: false, errMsg: "failed to resolve image path" };

  const notifySuccess = () => {
    if (opts.silent) return;
    try {
      if (typeof wx.showToast === "function") {
        wx.showToast({
          title: opts.successToast || "已保存到相册",
          icon: "success",
          duration: 1800,
        });
      }
    } catch (_) {}
  };

  const first = await saveImageOnce(filePath);
  if (first.ok) {
    notifySuccess();
    return { ok: true };
  }

  if (isCancelError(first.err)) {
    return { ok: false, cancelled: true };
  }

  if (isAuthDenyError(first.err)) {
    const guide = await showAuthGuideAndOpenSetting(opts);
    if (guide.cancelled) {
      return { ok: false, cancelled: true, denied: true };
    }
    if (guide.granted) {
      const retry = await saveImageOnce(filePath);
      if (retry.ok) {
        notifySuccess();
        return { ok: true };
      }
      const previewed = opts.previewOnFail !== false ? fallbackPreview(filePath, src) : false;
      return { ok: false, fallbackPreview: previewed, errMsg: retry.errMsg };
    }
    return { ok: false, denied: true };
  }

  const previewed = opts.previewOnFail !== false ? fallbackPreview(filePath, src) : false;
  return { ok: false, fallbackPreview: previewed, errMsg: first.errMsg };
}

/**
 * 复制文本到剪贴板并给出轻量提示。
 * @param {string} text
 * @param {string} [toastTitle]
 * @returns {Promise<boolean>}
 */
function copyText(text, toastTitle) {
  const data = String(text == null ? "" : text).trim();
  if (!data || typeof wx === "undefined" || !wx || typeof wx.setClipboardData !== "function") {
    return Promise.resolve(false);
  }
  return new Promise((resolve) => {
    wx.setClipboardData({
      data,
      success() {
        if (toastTitle && typeof wx.showToast === "function") {
          try {
            wx.showToast({
              title: String(toastTitle),
              icon: "none",
              duration: 1800,
            });
          } catch (_) {}
        }
        resolve(true);
      },
      fail() {
        resolve(false);
      },
    });
  });
}

module.exports = {
  saveQrToAlbum,
  copyText,
};
