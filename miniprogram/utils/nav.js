const MAX_PAGE_STACK = 10;
const TAB_PAGES = new Set(["/pages/index/index", "/pages/me/index"]);

function currentStack() {
  return typeof getCurrentPages === "function" ? getCurrentPages() || [] : [];
}

function routeOf(url) {
  return String(url || "").split("?")[0];
}

function fallbackSwitchTab(target) {
  const stack = currentStack();
  const idx = stack.findIndex((page) => `/${page.route}` === target);
  if (idx >= 0 && idx < stack.length - 1 && typeof wx !== "undefined" && typeof wx.navigateBack === "function") {
    wx.navigateBack({ delta: stack.length - 1 - idx });
    return;
  }
  if (typeof wx !== "undefined" && typeof wx.reLaunch === "function") {
    wx.reLaunch({ url: target });
  } else if (typeof wx !== "undefined" && typeof wx.redirectTo === "function") {
    wx.redirectTo({ url: target });
  }
}

function openTab(url) {
  const target = routeOf(url);
  if (TAB_PAGES.has(target)) {
    const stack = currentStack();
    if (stack.length && `/${stack[stack.length - 1].route}` === target) {
      return;
    }
    if (typeof wx !== "undefined" && wx && typeof wx.switchTab === "function") {
      wx.switchTab({
        url: target,
        fail: () => fallbackSwitchTab(target),
      });
      return;
    }
    fallbackSwitchTab(target);
    return;
  }
  openPage(url);
}

function consumeTabQuery() {
  return null;
}

function openPage(url) {
  const target = routeOf(url);
  if (target === "/pages/index/index") {
    goHome();
    return;
  }
  if (target === "/pages/me/index") {
    openTab(url);
    return;
  }
  const hasQuery = String(url).includes("?");
  const stack = currentStack();
  const index = stack.findIndex((page) => `/${page.route}` === target);

  if (!hasQuery && index >= 0 && index < stack.length - 1) {
    wx.navigateBack({ delta: stack.length - 1 - index });
    return;
  }
  if (stack.length >= MAX_PAGE_STACK - 1) {
    wx.redirectTo({ url });
    return;
  }
  wx.navigateTo({
    url,
    fail: () => wx.redirectTo({ url }),
  });
}

function goHome() {
  const stack = currentStack();
  if (stack.length && `/${stack[stack.length - 1].route}` === "/pages/index/index") {
    return;
  }
  if (typeof wx !== "undefined" && wx && typeof wx.switchTab === "function") {
    wx.switchTab({
      url: "/pages/index/index",
      fail: () => fallbackSwitchTab("/pages/index/index"),
    });
    return;
  }
  fallbackSwitchTab("/pages/index/index");
}

module.exports = { openPage, openTab, goHome, consumeTabQuery, TAB_PAGES };
