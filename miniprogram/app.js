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
    setTimeout(() => {
      try {
        wx.cloud.init({
          env: runtime.cloudEnv,
        });
      } catch (_) {}
    }, 0);
    // 首屏与首次点击让出主线程与网络通道，1.2 秒后静默校验轻量 boot 摘要（515B，不拉取全量 629KB 包）。
    setTimeout(() => prefetchSnapshot({ bootOnly: true }), 1200);
  },
  onShow(options) {
    setLaunch(options);
  },
  globalData: {
    dataMode: "cloud-live-with-bundled-fallback",
    memberBackendReady: Boolean(runtime.cloudEnv),
    displayMode: "",
  },
});
