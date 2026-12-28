"use strict";

const MODE_STORAGE_KEY = "aurum_display_mode_v1";

const DISPLAY_MODES = [
  {
    id: "simple",
    title: "简洁模式",
    desc: "标准字号，清爽紧凑",
  },
  {
    id: "pro",
    title: "专业模式",
    desc: "信息更全，专业分析",
  },
  {
    id: "large",
    title: "大字模式",
    desc: "字体放大，长辈轻松看",
  },
];

let hydrated = false;
let cachedMode = "";

function isValidMode(modeId) {
  return Boolean(modeId && DISPLAY_MODES.some((m) => m.id === modeId));
}

function getDisplayMode() {
  try {
    if (!hydrated && typeof wx !== "undefined" && wx && typeof wx.getStorageSync === "function") {
      hydrated = true;
      const saved = wx.getStorageSync(MODE_STORAGE_KEY);
      if (isValidMode(saved)) {
        cachedMode = saved;
        const app = typeof getApp === "function" ? getApp() : null;
        if (app && app.globalData) app.globalData.displayMode = saved;
        return saved;
      }
    }
    if (isValidMode(cachedMode)) return cachedMode;
    const app = typeof getApp === "function" ? getApp() : null;
    if (app && app.globalData && isValidMode(app.globalData.displayMode)) {
      cachedMode = app.globalData.displayMode;
      return cachedMode;
    }
  } catch (_) {
    // 忽略读取异常
  }
  cachedMode = "simple";
  return "simple";
}

function setDisplayMode(modeId) {
  const valid = isValidMode(modeId) ? modeId : "simple";
  hydrated = true;
  cachedMode = valid;
  try {
    if (typeof wx !== "undefined" && wx && typeof wx.setStorageSync === "function") {
      wx.setStorageSync(MODE_STORAGE_KEY, valid);
    }
    const app = typeof getApp === "function" ? getApp() : null;
    if (app && app.globalData) app.globalData.displayMode = valid;
  } catch (_) {
    // 忽略写入异常
  }
  return valid;
}

function toggleLargeMode() {
  return setDisplayMode(getDisplayMode() === "large" ? "simple" : "large");
}

function modeLabelOf(modeId) {
  const hit = DISPLAY_MODES.find((m) => m.id === modeId);
  return hit ? hit.title : "简洁模式";
}

module.exports = {
  DISPLAY_MODES,
  getDisplayMode,
  setDisplayMode,
  toggleLargeMode,
  modeLabelOf,
};
