const MAX_PAGE_STACK = 10;
const TAB_PAGES = new Set();

function currentStack() {
  return typeof getCurrentPages === "function" ? getCurrentPages() || [] : [];
}

function routeOf(url) {
  return String(url || "").split("?")[0];
}

function openTab(url) {
  openPage(url);
}

function consumeTabQuery() {
  return null;
}

/**
 * 页面栈保护：目标页已在栈里（无新参数）就回退过去，接近 10 层上限时改用 redirectTo。
 */
function openPage(url) {
  const target = routeOf(url);
  if (target === "/pages/index/index") {
    goHome();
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
  wx.reLaunch({ url: "/pages/index/index" });
}

module.exports = { openPage, openTab, goHome, consumeTabQuery, TAB_PAGES };
