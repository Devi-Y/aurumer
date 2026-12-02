const runtime = require("./config/runtime");
const { prefetchSnapshot } = require("./data/store");
const { getDisplayMode } = require("./utils/display-mode");
const { setLaunch, installPageHooks } = require("./utils/analytics");

installPageHooks();

App({
  onLaunch(options) {
    setLaunch(options);
    this.globalData.displayMode = getDisplayMode();
    if (!runtime.cloudEnv || !wx.cloud) return;
    wx.cloud.init({
      env: runtime.cloudEnv,
    });
    // 启动后异步预热云端快照，与首页随包首帧渲染并行，不阻塞打开速度。
    setTimeout(() => prefetchSnapshot(), 0);
  },
  onShow(options) {
    setLaunch(options);
  },
  globalData: {
    dataMode: "cloud-live-with-bundled-fallback",
    memberBackendReady: Boolean(runtime.cloudEnv),
    displayMode: "simple",
  },
});
