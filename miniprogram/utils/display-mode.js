"use strict";

const MODE_STORAGE_KEY = "aurum_display_mode_v1";

const DISPLAY_MODES = [
  {
    id: "simple",
    title: "简洁模式",
    desc: "大字清晰，操作简单",
  },
  {
    id: "pro",
    title: "专业模式",
    desc: "信息更全，专业分析",
  },
  {
    id: "large",
    title: "大字模式",
    desc: "字体更大，阅读更轻松",
  },
];

function getDisplayMode() {
  try {
    const app = typeof getApp === "function" ? getApp() : null;
    if (app && app.globalData && app.globalData.displayMode) {
      return app.globalData.displayMode;
    }
    const saved = wx.getStorageSync(MODE_STORAGE_KEY);
    if (saved && DISPLAY_MODES.some((m) => m.id === saved)) {
      if (app && app.globalData) app.globalData.displayMode = saved;
      return saved;
    }
  } catch (_) {
    // 忽略读取异常
  }
  return "simple";
}

function setDisplayMode(modeId) {
  const valid = DISPLAY_MODES.some((m) => m.id === modeId) ? modeId : "simple";
  try {
    wx.setStorageSync(MODE_STORAGE_KEY, valid);
    const app = typeof getApp === "function" ? getApp() : null;
    if (app && app.globalData) app.globalData.displayMode = valid;
  } catch (_) {
    // 忽略写入异常
  }
  return valid;
}

function modeLabelOf(modeId) {
  const hit = DISPLAY_MODES.find((m) => m.id === modeId);
  return hit ? hit.title : "简洁模式";
}

module.exports = {
  DISPLAY_MODES,
  getDisplayMode,
  setDisplayMode,
  modeLabelOf,
};
