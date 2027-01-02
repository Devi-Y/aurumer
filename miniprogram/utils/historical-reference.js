const { toDay, toMarketDay, asOfText } = require("./dates");
const { isTradingDayStr, prevTradingDateStr } = require("./action-freshness");

function validDay(day) {
  if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return "";
  const date = new Date(`${day}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day ? day : "";
}

function clampNonTradingDay(day, market) {
  if (!day) return "";
  if (isTradingDayStr(day, market)) return day;
  return prevTradingDateStr(day, market) || day;
}

// Source dates and processing dates remain separate. A missing quote date must
// never be replaced with a new snapshot/revision timestamp.
function referenceDateText(values, label = "报价", market = "") {
  const days = [...new Set((values || []).map((val) => {
    const rawDay = validDay(market ? toMarketDay(val, market) : toDay(val));
    if (!rawDay) return "";
    return market ? clampNonTradingDay(rawDay, market) : rawDay;
  }).filter(Boolean))].sort();
  if (!days.length) return `${label}日期待核验`;
  return days[0] === days[days.length - 1]
    ? `${label} ${days[0]}`
    : `${label} ${days[0]}—${days[days.length - 1]}`;
}

function marketReferenceAsOf(snapshot, market, kind, item) {
  const raw = item && item.raw;
  if (raw && (market === "us" || market === "a")) {
    return referenceDateText([raw.priceAsOf || raw.asOf], "报价", market);
  }
  if (market === "gold") {
    // 黄金报价口径只取国际金与国内上海金两个真实金价会话，排除 usdCny 周末外汇 tick，
    // 并钳位非交易日，杜绝页脚出现「报价 2026-12-31—2027-01-02」。
    const quotes = snapshot?.gold?.quotes || {};
    const intlDay = quotes.international ? clampNonTradingDay(validDay(toMarketDay(quotes.international.priceAsOf || quotes.international.asOf, "us")), "us") : "";
    const domDay = quotes.domestic ? clampNonTradingDay(validDay(toMarketDay(quotes.domestic.priceAsOf || quotes.domestic.asOf, "a")), "a") : "";
    const vals = [intlDay, domDay].filter(Boolean);
    if (vals.length) return referenceDateText(vals, "报价");
    return referenceDateText([], "报价");
  }
  const rows = market === "us" ? snapshot?.us?.stocks
    : market === "a" ? [...(snapshot?.aShare?.quotes || []), ...(snapshot?.aShare?.funds || [])]
      : null;
  if (rows) return referenceDateText(rows.map((row) => row && (row.priceAsOf || row.asOf)), "报价", market);
  return asOfText(snapshot && snapshot.updatedAt, kind);
}

module.exports = { referenceDateText, marketReferenceAsOf };
