const { DISPLAY_MODES, getDisplayMode, setDisplayMode } = require("../../utils/display-mode");
const { track } = require("../../utils/analytics");
const { goHome } = require("../../utils/nav");

function buildMountainArtUri() {
  const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 750 260" width="750" height="260" preserveAspectRatio="none">`
    + `<path d="M0 156C128 112 246 144 378 122C504 100 622 64 750 86V260H0Z" fill="#AFC4D8" fill-opacity="0.42"/>`
    + `<path d="M0 184C144 152 292 198 446 164C578 134 668 118 750 132V260H0Z" fill="#6F94B8" fill-opacity="0.48"/>`
    + `<path d="M0 214C168 188 334 226 512 196C626 178 696 184 750 192V260H0Z" fill="#2A5783" fill-opacity="0.62"/>`
    + `</svg>`;
  let out = "";
  for (let i = 0; i < svg.length; i += 3) {
    const n = (svg.charCodeAt(i) << 16) | ((svg.charCodeAt(i + 1) || 0) << 8) | (svg.charCodeAt(i + 2) || 0);
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63]
      + (i + 1 < svg.length ? B64[(n >> 6) & 63] : "=")
      + (i + 2 < svg.length ? B64[n & 63] : "=");
  }
  return `data:image/svg+xml;base64,${out}`;
}

Page({
  data: {
    modes: DISPLAY_MODES,
    activeMode: "simple",
    mountainSrc: buildMountainArtUri(),
  },
  onShow() {
    this.setData({ activeMode: getDisplayMode() });
  },
  chooseMode(event) {
    const id = event.currentTarget.dataset.id;
    if (!id) return;
    const saved = setDisplayMode(id);
    track("mode_switch", { mode: saved });
    this.setData({ activeMode: saved });
    wx.showToast({
      title: `已切换为${DISPLAY_MODES.find((m) => m.id === saved)?.title || "新模式"}`,
      icon: "none",
    });
  },
  goBack() {
    wx.navigateBack({ fail: () => goHome() });
  },
});
