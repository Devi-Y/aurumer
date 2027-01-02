const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;

function pad2(value) {
  return String(value).padStart(2, "0");
}

function isUsDstUtcMs(utcMs) {
  const d = new Date(utcMs);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth() + 1;
  if (month < 3 || month > 11) return false;
  if (month > 3 && month < 11) return true;
  if (month === 3) {
    // 美东夏令时：3月第2个周日 02:00 EST (= 07:00 UTC) 开始
    const mar1Dow = new Date(Date.UTC(year, 2, 1)).getUTCDay();
    const secondSun = 1 + ((7 - mar1Dow) % 7) + 7;
    return utcMs >= Date.UTC(year, 2, secondSun, 7, 0, 0);
  }
  // 美东冬令时：11月第1个周日 02:00 EDT (= 06:00 UTC) 结束
  const nov1Dow = new Date(Date.UTC(year, 10, 1)).getUTCDay();
  const firstSun = 1 + ((7 - nov1Dow) % 7);
  return utcMs < Date.UTC(year, 10, firstSun, 6, 0, 0);
}

function parseIsoUtcMs(raw) {
  if (!/^\d{4}-\d{1,2}-\d{1,2}T\d{1,2}:\d{2}/i.test(raw)) return NaN;
  const hasZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw);
  return Date.parse(hasZone ? raw : `${raw}Z`);
}

// 纯日历日期归一成 YYYY-MM-DD（供各市场自身交易日归并使用，不做跨时区换算）。
function toDay(value) {
  if (!value) return "";
  const raw = String(value).trim();
  const iso = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) return `${iso[1]}-${pad2(iso[2])}-${pad2(iso[3])}`;
  const us = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (us) return `${us[3]}-${pad2(us[1])}-${pad2(us[2])}`;
  return "";
}

// ISO 时间戳统一换算为北京时间（UTC+8）YYYY-MM-DD（用于快照资料整理时间、A/港/沪金）；
// 纯 "YYYY-MM-DD" 或 "M/D/YYYY" 保持原日期不变。
function toBeijingDay(value) {
  if (!value) return "";
  const raw = String(value).trim();
  const ms = parseIsoUtcMs(raw);
  if (Number.isFinite(ms)) {
    const bj = new Date(ms + BEIJING_OFFSET_MS);
    return `${bj.getUTCFullYear()}-${pad2(bj.getUTCMonth() + 1)}-${pad2(bj.getUTCDate())}`;
  }
  return toDay(raw);
}

// ISO 时间戳换算为美东纽约时间（America/New_York，含夏/冬令时）YYYY-MM-DD；
// 彻底避免美股/COMEX 收盘（20:00–22:00Z）被 +8h 推成次日/元旦/周六。
function toNewYorkDay(value) {
  if (!value) return "";
  const raw = String(value).trim();
  const ms = parseIsoUtcMs(raw);
  if (Number.isFinite(ms)) {
    const offsetMs = (isUsDstUtcMs(ms) ? -4 : -5) * 60 * 60 * 1000;
    const ny = new Date(ms + offsetMs);
    return `${ny.getUTCFullYear()}-${pad2(ny.getUTCMonth() + 1)}-${pad2(ny.getUTCDate())}`;
  }
  return toDay(raw);
}

function toMarketDay(value, market = "") {
  if (!value) return "";
  const m = String(market || "").trim().toLowerCase();
  if (m === "us" || m === "comex" || m === "gold" || m === "intl" || m === "international" || m === "guru") {
    return toNewYorkDay(value);
  }
  if (m === "a" || m === "hk" || m === "cn" || m === "ashare" || m === "sge" || m === "domestic") {
    return toBeijingDay(value);
  }
  return toDay(value);
}

function marketDayText(value, market = "") {
  return toMarketDay(value, market) || (value ? String(value) : "");
}

// 行情/财报日期格式化：传 market 时按该市场本地日历换算；未传 market 时，对美股/COMEX 收盘窗
// （UTC 19:00–22:59Z，即美东当日收盘）及通用报价日期保持市场/NY 日期，不把 2026-12-31T21:00Z 推成 2027-01-01，
// 而快照整理时间（asOfText）始终用 toBeijingDay。
function dayText(value, market) {
  if (market) return marketDayText(value, market);
  if (!value) return "";
  const raw = String(value).trim();
  const ms = parseIsoUtcMs(raw);
  if (Number.isFinite(ms)) {
    const utcHour = new Date(ms).getUTCHours();
    // 美股收盘 16:00 ET (20:00/21:00Z) 与 COMEX 结算 16:59–17:00 ET (20:59–22:00Z)
    // 落在 UTC 19:00–22:59 窗口内，按美东市场日归属，避免 +8h 跳到次日假日或周六。
    if (utcHour >= 19 && utcHour <= 22) {
      return toNewYorkDay(raw) || toDay(raw);
    }
    return toBeijingDay(raw);
  }
  return toDay(raw) || String(value);
}

function asOfText(value, kind) {
  if (!value) return "整理日期待核验";
  const raw = String(value).trim();
  const probe = /^\d{4}-\d{1,2}-\d{1,2}T\d{1,2}:\d{2}/i.test(raw) && !/(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw)
    ? `${raw}Z`
    : raw;
  const date = new Date(probe);
  if (Number.isNaN(date.getTime())) return "整理日期待核验";
  const stamp = toBeijingDay(raw) || toDay(raw) || raw;
  return kind === "stale" ? `资料整理 ${stamp} · 待更新` : `资料整理 ${stamp}`;
}

module.exports = {
  pad2,
  toDay,
  toBeijingDay,
  toNewYorkDay,
  toMarketDay,
  marketDayText,
  dayText,
  asOfText,
};
