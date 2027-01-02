const runtime = require("./config/runtime");
const { prefetchSnapshot } = require("./data/store");
const { getDisplayMode } = require("./utils/display-mode");
const { setLaunch, installPageHooks } = require("./utils/analytics");

// 已停服的旧云开发环境：冷启动跳过 wx.cloud.init，避免同步桥接与无效 SDK 初始化开销。
const DECOMMISSIONED_CLOUD_ENVS = new Set(["cloud1-d6gl8we7c8fa1d672"]);

function resolveActiveCloudEnv() {
  const env = String((runtime && runtime.cloudEnv) || "").trim();
  if (!env || DECOMMISSIONED_CLOUD_ENVS.has(env) || (runtime && runtime.freeDataDirectOnly)) {
    return "";
  }
  return env;
}

installPageHooks();

App({
  onLaunch(options) {
    setLaunch(options);
    this.globalData.displayMode = getDisplayMode();
    // 立即在下一微/宏任务异步校验轻量 boot 摘要（~586B），消除 1.2s 人为延迟且不阻塞首屏渲染。
    setTimeout(() => prefetchSnapshot({ bootOnly: true }), 0);
    const activeCloudEnv = resolveActiveCloudEnv();
    if (!activeCloudEnv || typeof wx === "undefined" || !wx || !wx.cloud) return;
    setTimeout(() => {
      try {
        wx.cloud.init({
          env: activeCloudEnv,
        });
      } catch (_) {}
    }, 0);
  },
  onShow(options) {
    setLaunch(options);
  },
  globalData: {
    dataMode: "cloud-live-with-bundled-fallback",
    memberBackendReady: Boolean(resolveActiveCloudEnv()),
    displayMode: "",
  },
});
