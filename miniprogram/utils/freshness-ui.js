const {
  isMarketHolidayOrWeekend,
  marketClosureInfo,
  lastTradingDateStr,
  clampTradingDateStr,
} = require("./action-freshness");

/**
 * 全站统一的数据新鲜度文案。
 * 正常工作日已发布快照不弹条；节假日/周末休市且数据新鲜至最近交易日时，展示安静浅灰副行（tone: "muted"）；
 * 仅真实缓存回退 / 离线且陈旧 / 超服务窗口时才显示黄色/红色提醒。
 */
function extractTradingDateStr(text, market, now) {
  const matches = String(text || "").match(/\d{4}-\d{2}-\d{2}/g);
  if (!matches || !matches.length) return "";
  const clamped = matches
    .map((d) => (typeof clampTradingDateStr === "function" ? clampTradingDateStr(d, market, now) : d))
    .filter(Boolean)
    .sort();
  return clamped.length ? clamped[clamped.length - 1] : "";
}

function freshnessBanner(source, kind, options = {}) {
  const safeKind = kind || "fresh";
  const label = source || "数据状态待核验";
  const opts = options && typeof options === "object" ? options : {};
  const market = opts.market || "";
  const now = Number.isFinite(Number(opts.now)) ? Number(opts.now) : Date.now();

  const isLoadingPlaceholder = /正在读取/.test(label) && !opts.updatedAt && !opts.closeDate;
  if ((safeKind === "fresh" || safeKind === "aging" || safeKind === "closed" || safeKind === "holiday") && !isLoadingPlaceholder) {
    const closure = typeof marketClosureInfo === "function"
      ? marketClosureInfo(market, now)
      : { closed: isMarketHolidayOrWeekend(market, now), label: "节假日休市" };
    if (safeKind === "closed" || safeKind === "holiday" || closure.closed) {
      const explicitClose = extractTradingDateStr(opts.closeDate, market, now);
      const fromUpdated = extractTradingDateStr(opts.updatedAt, market, now);
      const fromSource = extractTradingDateStr(label, market, now);
      const lastTrading = typeof lastTradingDateStr === "function" ? lastTradingDateStr(market, now) : "";
      const closeDate = explicitClose || fromUpdated || fromSource || lastTrading;
      const closureTitle = closure.label || "节假日休市";
      const datePart = closeDate ? ` · 最近收盘 ${closeDate}` : "";
      const footerNote = `${closureTitle}${datePart}（下个交易日自动更新）`;
      return {
        kind: safeKind,
        tone: "muted",
        label: footerNote,
        tip: "",
        showRetry: false,
        show: true,
        showTopBanner: false,
        footerNote,
        isClosed: true,
      };
    }
  }

  const tone = {
    fresh: "ok",
    partial: "warn",
    aging: "ok",
    stale: "bad",
    // 上游故障需要让用户知道，但不把“暂时回退”渲染成数据损坏。
    cached: "warn",
    offline: "warn",
  }[safeKind] || "warn";
  const tip = {
    fresh: "",
    partial: "部分来源暂缺，受影响的判断已暂停",
    aging: "",
    stale: "历史资料保留，尚无更新批次；不提供即时买卖判断",
    cached: "已保留上一版数据，后台自动重试；可下拉刷新",
    offline: "未连云端，使用随包历史资料",
  }[safeKind] || "";
  const show = tone !== "ok";
  return {
    kind: safeKind,
    tone,
    label: safeKind === "cached"
      ? label.replace("缓存回退（上游暂不可用）·", "数据源暂时不可用 ·")
        .replace("缓存回退（上游暂不可用）", "数据源暂时不可用")
      : label,
    tip,
    showRetry: ["cached", "offline", "stale", "partial"].includes(safeKind),
    // 正常自动更新不占版面；异常才显示橙/红条，避免被误认成「旧版」。
    show,
    showTopBanner: Boolean(show && tone !== "muted"),
    footerNote: "",
  };
}

module.exports = { freshnessBanner };
