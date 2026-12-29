const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;

function pad2(value) {
  return String(value).padStart(2, "0");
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

// ISO 时间戳（含 T...Z / T...±HH:MM / T...）统一换算为北京时间（UTC+8）YYYY-MM-DD；
// 纯 "YYYY-MM-DD" 或 "M/D/YYYY" 保持原日期不变。
function toBeijingDay(value) {
  if (!value) return "";
  const raw = String(value).trim();
  if (/^\d{4}-\d{1,2}-\d{1,2}T\d{1,2}:\d{2}/i.test(raw)) {
    const hasZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw);
    const ms = Date.parse(hasZone ? raw : `${raw}Z`);
    if (Number.isFinite(ms)) {
      const bj = new Date(ms + BEIJING_OFFSET_MS);
      return `${bj.getUTCFullYear()}-${pad2(bj.getUTCMonth() + 1)}-${pad2(bj.getUTCDate())}`;
    }
  }
  return toDay(raw);
}

function dayText(value) {
  return toBeijingDay(value) || (value ? String(value) : "");
}

function asOfText(value, kind) {
  if (!value) return "整理日期待核验";
  const raw = String(value).trim();
  const probe = /^\d{4}-\d{1,2}-\d{1,2}T\d{1,2}:\d{2}/i.test(raw) && !/(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw)
    ? `${raw}Z`
    : raw;
  const date = new Date(probe);
  if (Number.isNaN(date.getTime())) return "整理日期待核验";
  const stamp = dayText(raw);
  return kind === "stale" ? `资料整理 ${stamp} · 待更新` : `资料整理 ${stamp}`;
}

module.exports = { pad2, toDay, toBeijingDay, dayText, asOfText };
