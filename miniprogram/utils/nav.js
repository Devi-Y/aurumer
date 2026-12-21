const MAX_PAGE_STACK = 10;
const TAB_PAGES = new Set(["/pages/index/index", "/pages/me/index"]);

function currentStack() {
  return typeof getCurrentPages === "function" ? getCurrentPages() || [] : [];
}

function routeOf(url) {
  return String(url || "").split("?")[0];
}

function openTab(url) {
  const target = routeOf(url);
  if (TAB_PAGES.has(target)) {
    const stack = currentStack();
    if (stack.length && `/${stack[stack.length - 1].route}` === target) {
      return;
    }
    const idx = stack.findIndex((page) => `/${page.route}` === target);
    if (idx >= 0 && idx < stack.length - 1) {
      wx.navigateBack({ delta: stack.length - 1 - idx });
      return;
    }
    const homeIdx = stack.findIndex((page) => `/${page.route}` === "/pages/index/index");
    if (target === "/pages/me/index" && homeIdx >= 0 && stack.length < MAX_PAGE_STACK - 1) {
      wx.navigateTo({ url, fail: () => wx.redirectTo({ url }) });
      return;
    }
    if (stack.length <= 1) {
      wx.redirectTo({ url, fail: () => wx.reLaunch({ url }) });
      return;
    }
    wx.reLaunch({ url });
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
  const homeIdx = stack.findIndex((page) => `/${page.route}` === "/pages/index/index");
  if (homeIdx >= 0 && homeIdx < stack.length - 1) {
    wx.navigateBack({ delta: stack.length - 1 - homeIdx });
    return;
  }
  if (stack.length === 1 && `/${stack[0].route}` === "/pages/me/index") {
    wx.redirectTo({ url: "/pages/index/index", fail: () => wx.reLaunch({ url: "/pages/index/index" }) });
    return;
  }
  wx.reLaunch({ url: "/pages/index/index" });
}

module.exports = { openPage, openTab, goHome, consumeTabQuery, TAB_PAGES };
