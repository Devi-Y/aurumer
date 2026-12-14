/**
 * 美联储 FOMC 议息决议日程（唯一口径）。
 * date = 决议公布日（美东时间第二天 14:00，北京时间次日凌晨 2–3 点）。
 * 来源：federalreserve.gov/monetarypolicy/fomccalendars.htm，2026-12-14 核对。
 * 2027 全年及 2028 年 1 月为美联储官网公布的暂定议息日程（2027 年 10 月为货币政策框架研讨会、无利率决议，12 月未安排例会）。
 * 注意：aurum-engine/lib/fomc-calendar.mjs 与 aurumer/scripts/fomc-calendar.mjs 内容必须完全一致。
 */
export const FOMC_SCHEDULE = [
  { date: "2026-01-28", title: "美联储 1 月议息决议" },
  { date: "2026-03-18", title: "美联储 3 月议息决议（含点阵图）" },
  { date: "2026-04-29", title: "美联储 4 月议息决议" },
  { date: "2026-06-17", title: "美联储 6 月议息决议（含点阵图）" },
  { date: "2026-07-29", title: "美联储 7 月议息决议" },
  { date: "2026-09-16", title: "美联储 9 月议息决议（含点阵图）" },
  { date: "2026-10-28", title: "美联储 10 月议息决议" },
  { date: "2026-12-09", title: "美联储 12 月议息决议（含点阵图）" },
  { date: "2027-01-27", title: "美联储 2027年1月议息决议（暂定）" },
  { date: "2027-03-17", title: "美联储 2027年3月议息决议（暂定）" },
  { date: "2027-04-28", title: "美联储 2027年4月议息决议（暂定）" },
  { date: "2027-06-09", title: "美联储 2027年6月议息决议（暂定）" },
  { date: "2027-07-28", title: "美联储 2027年7月议息决议（暂定）" },
  { date: "2027-09-15", title: "美联储 2027年9月议息决议（暂定）" },
  { date: "2027-11-17", title: "美联储 2027年11月议息决议（暂定）" },
  { date: "2028-01-26", title: "美联储 2028年1月议息决议（暂定）" },
];

export function upcomingFomc(todayIso, limit = 3) {
  return FOMC_SCHEDULE
    .filter((item) => item.date >= todayIso)
    .slice(0, limit)
    .map((item) => ({ date: item.date, title: item.title, impact: "美股指数 · 黄金" }));
}
