const globalMarkets = require("../../data/global-markets");
const { openPage, goHome } = require("../../utils/nav");
const { getDisplayMode } = require("../../utils/display-mode");
const { track } = require("../../utils/analytics");

function uniqueMonths(events) {
  const set = new Set();
  for (const ev of events || []) {
    if (ev && ev.month) set.add(ev.month);
  }
  const sorted = [...set].sort();
  return sorted.length ? sorted : ["2026-12"];
}

function formatMonthZh(ym) {
  const [y, m] = String(ym || "2026-12").split("-");
  return `${y}年${Number(m)}月`;
}

function pickDefaultMonth(months) {
  const nowYm = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 7);
  if (months.includes(nowYm)) return nowYm;
  const pastOrNow = months.filter((m) => m <= nowYm);
  return pastOrNow.length ? pastOrNow[pastOrNow.length - 1] : months[months.length - 1];
}

Page({
  data: {
    displayMode: "simple",
    activeTab: "div",
    months: [],
    monthLabels: [],
    monthIndex: 0,
    currentMonthLabel: "2026年12月",
    rows: [],
    nearbyRows: [],
    reminderSet: false,
  },
  onLoad(options = {}) {
    const tab = options.tab === "ipo" ? "ipo" : "div";
    this.setData({ displayMode: getDisplayMode() });
    this.applyTab(tab);
  },
  onShow() {
    this.setData({ displayMode: getDisplayMode() });
  },
  applyTab(tab, preferredMonth = "") {
    const cal = (globalMarkets && globalMarkets.calendar) || {};
    const source = tab === "ipo" ? (cal.ipos || []) : (cal.dividends || []);
    const months = uniqueMonths(source);
    const chosen = preferredMonth && months.includes(preferredMonth) ? preferredMonth : pickDefaultMonth(months);
    const idx = Math.max(0, months.indexOf(chosen));
    const rows = source
      .filter((item) => item.month === months[idx])
      .sort((a, b) => a.date.localeCompare(b.date));
    const nearbyRows = rows.length < 4
      ? source
          .filter((item) => item.month !== months[idx])
          .slice(-Math.max(0, 4 - rows.length))
          .reverse()
          .map((item) => ({ ...item, monthDay: item.date.slice(5) }))
      : [];
    this.setData({
      activeTab: tab,
      months,
      monthLabels: months.map(formatMonthZh),
      monthIndex: idx,
      currentMonthLabel: formatMonthZh(months[idx]),
      rows,
      nearbyRows,
    });
  },
  switchTab(event) {
    const tab = event.currentTarget.dataset.tab;
    if (!tab || tab === this.data.activeTab) return;
    this.applyTab(tab);
  },
  prevMonth() {
    const nextIdx = Math.max(0, this.data.monthIndex - 1);
    if (nextIdx === this.data.monthIndex) return;
    this.applyTab(this.data.activeTab, this.data.months[nextIdx]);
  },
  nextMonth() {
    const nextIdx = Math.min(this.data.months.length - 1, this.data.monthIndex + 1);
    if (nextIdx === this.data.monthIndex) return;
    this.applyTab(this.data.activeTab, this.data.months[nextIdx]);
  },
  pickMonth(event) {
    const idx = Number(event.detail.value);
    if (!Number.isFinite(idx) || !this.data.months[idx]) return;
    this.applyTab(this.data.activeTab, this.data.months[idx]);
  },
  openEventTarget(event) {
    const { market, targetId } = event.currentTarget.dataset;
    if (market && targetId) {
      openPage(`/pages/detail/index?market=${encodeURIComponent(market)}&id=${encodeURIComponent(targetId)}`);
    } else if (this.data.activeTab === "ipo") {
      openPage("/pages/section/index?market=hk");
    } else {
      openPage("/pages/section/index?market=a");
    }
  },
  toggleReminder() {
    const next = !this.data.reminderSet;
    track("subscription_reminder_request", { page: "calendar" });
    this.setData({ reminderSet: next });
    wx.showToast({
      title: next ? "已开启重要节点标记" : "已取消本地提醒标记",
      icon: "none",
    });
  },
  goBack() {
    wx.navigateBack({ fail: () => goHome() });
  },
  goHome() {
    goHome();
  },
});
