// Generated from miniprogram/utils/action-freshness.js.
(function () {
/**
 * 小程序运行时动作新鲜度：与云端 action-freshness 对齐。
 * T+1 日更：超过 36 个交易工作小时不展示动作；自动剔除周末与 2026–2028 港/美/A 公共法定休市日。
 */
const ACTION_MAX_AGE_MS = 36 * 60 * 60 * 1000;
const STALE_ACTION = "数据过期，暂不提供动作";
const STALE_ACTION_WEEKEND = "周末或节假日休市，动作待下一交易日更新";

// 2026–2028 港/美/A 公共法定休市日（仅列工作日；周末由逻辑自动剔除；约 0.8 KB）
const MARKET_HOLIDAYS = {
  a: new Set([
    "2026-01-01", "2026-01-02", "2026-02-16", "2026-02-17", "2026-02-18", "2026-02-19", "2026-02-20", "2026-02-23",
    "2026-04-06", "2026-05-01", "2026-05-04", "2026-05-05", "2026-06-19", "2026-09-25",
    "2026-10-01", "2026-10-02", "2026-10-05", "2026-10-06", "2026-10-07",
    "2027-01-01", "2027-02-05", "2027-02-08", "2027-02-09", "2027-02-10", "2027-02-11", "2027-02-12",
    "2027-04-05", "2027-05-03", "2027-05-04", "2027-05-05", "2027-06-09", "2027-09-15",
    "2027-10-01", "2027-10-04", "2027-10-05", "2027-10-06", "2027-10-07",
    "2028-01-03", "2028-01-25", "2028-01-26", "2028-01-27", "2028-01-28", "2028-01-31", "2028-02-01",
    "2028-04-03", "2028-04-04", "2028-05-01", "2028-05-02", "2028-05-03", "2028-05-29",
    "2028-10-02", "2028-10-03", "2028-10-04", "2028-10-05", "2028-10-06",
  ]),
  hk: new Set([
    "2026-01-01", "2026-02-17", "2026-02-18", "2026-02-19", "2026-04-03", "2026-04-06", "2026-04-07",
    "2026-05-01", "2026-05-25", "2026-06-19", "2026-07-01", "2026-10-01", "2026-10-19", "2026-12-25",
    "2027-01-01", "2027-02-08", "2027-02-09", "2027-03-26", "2027-03-29", "2027-04-05",
    "2027-05-13", "2027-06-09", "2027-07-01", "2027-09-16", "2027-10-01", "2027-10-08", "2027-12-27",
    "2028-01-26", "2028-01-27", "2028-01-28", "2028-04-04", "2028-04-14", "2028-04-17",
    "2028-05-01", "2028-05-02", "2028-05-29", "2028-10-02", "2028-10-04", "2028-10-26",
    "2028-12-25", "2028-12-26",
  ]),
  us: new Set([
    "2026-01-01", "2026-01-19", "2026-02-16", "2026-04-03", "2026-05-25", "2026-06-19",
    "2026-07-03", "2026-09-07", "2026-11-26", "2026-12-25",
    "2027-01-01", "2027-01-18", "2027-02-15", "2027-03-26", "2027-05-31", "2027-06-18",
    "2027-07-05", "2027-09-06", "2027-11-25", "2027-12-24",
    "2028-01-17", "2028-02-21", "2028-04-14", "2028-05-29", "2028-06-19", "2028-07-04",
    "2028-09-04", "2028-11-23", "2028-12-25",
  ]),
  common: new Set([
    "2026-01-01", "2026-04-03", "2026-06-19", "2026-12-25",
    "2027-01-01", "2027-03-26", "2027-12-24",
    "2028-04-14", "2028-05-29", "2028-12-25",
  ]),
};

function normalizeHolidayMarket(market) {
  const m = String(market || "").trim().toLowerCase();
  if (m === "a" || m === "cn" || m === "ashare") return "a";
  if (m === "hk") return "hk";
  if (m === "us" || m === "guru" || m === "guru-stock") return "us";
  if (m === "gold") return "common";
  return "common";
}

function formatUtcDay(date) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function isUsDst(utcMs) {
  const d = new Date(utcMs);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth() + 1;
  if (month < 3 || month > 11) return false;
  if (month > 3 && month < 11) return true;
  if (month === 3) {
    const mar1Dow = new Date(Date.UTC(year, 2, 1)).getUTCDay();
    const secondSun = 1 + ((7 - mar1Dow) % 7) + 7;
    return utcMs >= Date.UTC(year, 2, secondSun, 7, 0, 0);
  }
  const nov1Dow = new Date(Date.UTC(year, 10, 1)).getUTCDay();
  const firstSun = 1 + ((7 - nov1Dow) % 7);
  return utcMs < Date.UTC(year, 10, firstSun, 6, 0, 0);
}

function marketOffsetMs(market, utcMs = Date.now()) {
  const m = normalizeHolidayMarket(market);
  if (m === "us") {
    return (isUsDst(utcMs) ? -4 : -5) * 3600000;
  }
  return 8 * 3600000;
}

function marketLocalDate(market, now = Date.now()) {
  return new Date(now + marketOffsetMs(market, now));
}

function isHolidayUtcDay(isoDay, market = "") {
  const key = normalizeHolidayMarket(market);
  const set = MARKET_HOLIDAYS[key] || MARKET_HOLIDAYS.common;
  return set.has(isoDay);
}

function marketClosureInfo(market = "", now = Date.now()) {
  const local = marketLocalDate(market, now);
  const dow = local.getUTCDay();
  const isoDay = formatUtcDay(local);
  const isWeekend = dow === 0 || dow === 6;
  const isHoliday = isHolidayUtcDay(isoDay, market);
  // 若周六/周日紧邻周五法定假日（如 2027-01-01 元旦后的周六），口径统称「节假日休市」
  let adjacentHoliday = false;
  if (isWeekend && !isHoliday) {
    const backDays = dow === 6 ? 1 : 2;
    const fri = new Date(local.getTime() - backDays * 86400000);
    const mon = new Date(local.getTime() + (dow === 6 ? 2 : 1) * 86400000);
    adjacentHoliday = isHolidayUtcDay(formatUtcDay(fri), market) || isHolidayUtcDay(formatUtcDay(mon), market);
  }
  const closed = isWeekend || isHoliday;
  const label = !closed ? "" : ((isHoliday || adjacentHoliday) ? "节假日休市" : "周末休市");
  return { closed, isHoliday: isHoliday || adjacentHoliday, isWeekend, localDay: isoDay, label };
}

function isMarketHolidayOrWeekend(market = "", now = Date.now()) {
  return marketClosureInfo(market, now).closed;
}

function lastTradingDateStr(market = "", now = Date.now()) {
  let cursor = marketLocalDate(market, now).getTime();
  for (let i = 0; i < 16; i += 1) {
    const d = new Date(cursor);
    const dow = d.getUTCDay();
    const isoDay = formatUtcDay(d);
    if (dow !== 0 && dow !== 6 && !isHolidayUtcDay(isoDay, market)) {
      return isoDay;
    }
    cursor -= 86400000;
  }
  return formatUtcDay(marketLocalDate(market, now));
}

function isTradingDayStr(isoDay, market = "") {
  const s = String(isoDay || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  if (!Number.isFinite(d.getTime()) || formatUtcDay(d) !== s) return false;
  const dow = d.getUTCDay();
  return dow !== 0 && dow !== 6 && !isHolidayUtcDay(s, market);
}

// 把任意展示用收盘日期钳位到真实交易日：既不晚于当前最近交易日，也绝不把周末或法定假日打印成收盘日。
function clampTradingDateStr(isoDay, market = "", now = Date.now()) {
  const maxTrading = lastTradingDateStr(market, now);
  const raw = String(isoDay || "").trim();
  let target = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : maxTrading;
  if (maxTrading && target > maxTrading) target = maxTrading;
  if (isTradingDayStr(target, market)) return target;
  const baseMs = Date.parse(`${target}T00:00:00Z`);
  if (!Number.isFinite(baseMs)) return maxTrading;
  for (let i = 1; i <= 16; i += 1) {
    const candidate = formatUtcDay(new Date(baseMs - i * 86400000));
    if (isTradingDayStr(candidate, market)) return candidate;
  }
  return maxTrading;
}

// 返回严格早于给定日期的前一个真实交易日（如由港股上市日反推前夜暗盘日）。
function prevTradingDateStr(isoDay, market = "") {
  const raw = String(isoDay || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return "";
  const baseMs = Date.parse(`${raw}T00:00:00Z`);
  if (!Number.isFinite(baseMs)) return "";
  for (let i = 1; i <= 16; i += 1) {
    const candidate = formatUtcDay(new Date(baseMs - i * 86400000));
    if (isTradingDayStr(candidate, market)) return candidate;
  }
  return "";
}

// 解析时间戳：对纯 YYYY-MM-DD 收盘日（无时分秒），按对应市场正常收盘时刻理解
// （A 股/SGE 15:00 BJT = 07:00Z，港股 16:00 HKT = 08:00Z，美股 16:00 ET = 20:00/21:00Z），
// 消除 00:00Z 带来的 +7h 虚假老化；若收盘日就是今天且尚未到收盘点，则钳位到 now（不误判为未来）。
function parseQuoteStampMs(value, market = "", now = Date.now()) {
  if (!value) return NaN;
  const raw = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const dayStart = Date.parse(`${raw}T00:00:00Z`);
    if (!Number.isFinite(dayStart)) return NaN;
    if (dayStart > now) return dayStart; // 明确未来日期，留给调用方拒绝
    const m = normalizeHolidayMarket(market);
    const closeHourUtc = m === "us" ? (isUsDst(dayStart + 12 * 3600000) ? 20 : 21) : (m === "hk" ? 8 : 7);
    const closeMs = dayStart + closeHourUtc * 3600000;
    return closeMs > now ? now : closeMs;
  }
  return Date.parse(raw);
}

// 交易日口径累计年龄：按市场本地日历剔除周末与对应市场 2026–2028 法定休市日；
// 休市期间不累计过期时长，也不剥离买卖参考区间。
function tradingAgeMs(updatedAt, market = "", now = Date.now()) {
  const stamp = parseQuoteStampMs(updatedAt, market, now);
  if (!updatedAt || !Number.isFinite(stamp) || stamp > now) return Infinity;
  const dayMs = 86400000;
  // 跨度超过 40 天时跳过逐日细算直接按快速估算兜底
  if (now - stamp > 40 * dayMs) {
    const weeks = Math.floor((now - stamp) / (7 * dayMs));
    return weeks * 5 * dayMs;
  }
  let age = 0;
  let cursor = stamp;
  while (cursor < now) {
    const offset = marketOffsetMs(market, cursor);
    const local = new Date(cursor + offset);
    const nextLocalMidnightUtc = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + 1) - offset;
    const end = Math.min(now, nextLocalMidnightUtc > cursor ? nextLocalMidnightUtc : cursor + dayMs);
    const dow = local.getUTCDay();
    if (dow !== 0 && dow !== 6 && !isHolidayUtcDay(formatUtcDay(local), market)) {
      age += end - cursor;
    }
    cursor = end;
  }
  return age;
}

function weekdayAgeMs(updatedAt, now = Date.now(), market = "") {
  return tradingAgeMs(updatedAt, market, now);
}

function isActionFresh(updatedAt, now = Date.now(), market = "") {
  return tradingAgeMs(updatedAt, market, now) <= ACTION_MAX_AGE_MS;
}

// revisionAt dates a content correction, never a newer market quote. Quote
// freshness continues to use updatedAt/asOf; revision only orders equal facts.
function compareSnapshotVersions(left, right) {
  const version = (snapshot) => {
    const updated = Date.parse(snapshot && snapshot.updatedAt);
    const revised = Date.parse(snapshot && (snapshot.revisionAt || snapshot.updatedAt));
    return [Number.isFinite(updated) ? updated : -Infinity,
      Number.isFinite(revised) ? revised : (Number.isFinite(updated) ? updated : -Infinity)];
  };
  const l = version(left);
  const r = version(right);
  for (let index = 0; index < l.length; index += 1) {
    if (l[index] > r[index]) return 1;
    if (l[index] < r[index]) return -1;
  }
  return 0;
}

/**
 * 只用于挑选过期提示文案，不改变 isActionFresh 的过期判定阈值——
 * 阈值放宽会让真实的工作日抓取失败也被当成"只是周末"蒙混过去。
 * 用 UTC 星期近似交易日历（周六/周日不开盘），在午夜 UTC 附近对本地
 * 时区（北京/香港/纽约）会有几小时误差，这是已知的精度局限，不是
 * 判定动作是否展示的依据，只影响这行文案怎么写。超过 4 天的过期不再
 * 按"周末"解释，避免把真正的长期抓取失败说成周末。与
 * cloudfunctions/aurum-data/action-freshness.js 保持一致。
 */
function isLikelyWeekendGap(updatedAt, now = Date.now(), market = "") {
  const stamp = parseQuoteStampMs(updatedAt, market, now);
  if (!updatedAt || Number.isNaN(stamp)) return false;
  const ageMs = now - stamp;
  if (ageMs <= 0 || ageMs > 4 * 24 * 60 * 60 * 1000) return false;
  const updatedLocal = marketLocalDate(market, stamp);
  const nowLocal = marketLocalDate(market, now);
  const updatedDay = updatedLocal.getUTCDay();
  const nowDay = nowLocal.getUTCDay();
  if (updatedDay === 5 && (nowDay === 6 || nowDay === 0 || nowDay === 1)) return true;
  // 跨法定假日+周末的休市窗口（如周四收盘 + 周五元旦 + 周六）
  const dayMs = 86400000;
  for (let t = stamp + dayMs; t <= now; t += dayMs) {
    const d = marketLocalDate(market, t);
    const dow = d.getUTCDay();
    if (dow === 0 || dow === 6 || isHolidayUtcDay(formatUtcDay(d), market)) {
      return true;
    }
  }
  return false;
}

function describeStaleReason(updatedAt, now = Date.now(), market = "") {
  return isLikelyWeekendGap(updatedAt, now, market) ? STALE_ACTION_WEEKEND : STALE_ACTION;
}

function emptyPricePlan(status = "unavailable") {
  return {
    status,
    internationalWatch: null,
    internationalUpper: null,
    internationalRisk: null,
    domesticWatch: null,
    domesticUpper: null,
    domesticRisk: null,
  };
}

function resolveQuoteTimestamp(raw) {
  if (!raw || typeof raw !== "object") return "";
  const p = raw.priceAsOf ? String(raw.priceAsOf).trim() : "";
  const a = raw.asOf ? String(raw.asOf).trim() : "";
  // 若 priceAsOf 是纯日期 YYYY-MM-DD，而 asOf 是同日完整 ISO 时间戳（如 2026-12-31T07:15:00Z），
  // 优先用完整 asOf，消除 +7h 虚假老化。
  if (p && /^\d{4}-\d{2}-\d{2}$/.test(p) && a && a.startsWith(p) && a.length > 10) {
    return a;
  }
  return p || a;
}

function isActionDataFresh(raw, now = Date.now(), market = "") {
  if (!raw || raw.actionsFresh === false || /数据过期|周末没有新收盘|周末或节假日休市/.test(raw.actionNote || "")) return false;
  const quoteTs = resolveQuoteTimestamp(raw);
  const times = [raw.snapshotUpdatedAt, quoteTs].filter(Boolean);
  return times.length > 0 && times.every((time) => isActionFresh(time, now, market));
}

function marketActionsFresh(snapshot, market, now = Date.now()) {
  if (!snapshot) return false;
  const m = String(market || "").trim().toLowerCase();
  if (m === "gold") {
    const gold = snapshot.gold;
    const snapOk = isActionFresh(snapshot.updatedAt, now, "us") || isActionFresh(snapshot.updatedAt, now, "a");
    return Boolean(snapOk && gold && gold.status !== "partial" && gold.actionsFresh !== false
      && gold.quotes?.international && isActionDataFresh(gold.quotes.international, now, "us")
      && gold.quotes?.domestic && isActionDataFresh(gold.quotes.domestic, now, "a"));
  }
  if (!isActionFresh(snapshot.updatedAt, now, m)) return false;
  const rows = m === "us" ? snapshot.us?.stocks : m === "a" ? snapshot.aShare?.quotes : null;
  if (rows) return rows.length > 0 && rows.every((raw) => isActionDataFresh(raw, now, m));
  if (m === "hk") {
    const listings = snapshot.hk?.listings;
    return !listings || listings.every((raw) => !raw || raw.actionsFresh !== false);
  }
  return snapshot.actionsFresh !== false;
}

const DEGRADE_CACHE = typeof WeakMap === "function" ? new WeakMap() : null;

function degradeStaleActions(snapshot, now = Date.now()) {
  if (!snapshot || typeof snapshot !== "object") return snapshot;
  const useCache = DEGRADE_CACHE && arguments.length < 2;
  const minute = useCache ? Math.floor(now / 60000) : -1;
  if (useCache) {
    const hit = DEGRADE_CACHE.get(snapshot);
    if (
      hit
      && hit.minute === minute
      && hit.updatedAt === snapshot.updatedAt
      && hit.revisionAt === snapshot.revisionAt
      && hit.actionsFresh === snapshot.actionsFresh
      && hit.usStocks === (snapshot.us && snapshot.us.stocks)
      && hit.aQuotes === (snapshot.aShare && snapshot.aShare.quotes)
      && hit.goldHistory === (snapshot.gold && snapshot.gold.history)
      && hit.usEventFacts === (snapshot.us && snapshot.us.eventFacts)
      && hit.usFilings === (snapshot.us && snapshot.us.filings)
    ) {
      return hit.result;
    }
  }
  // 每个市场严格按自身交易日历（A/HK/US 各自法定假日表）独立判定新鲜度，
  // 杜绝某一市场休市或外层 common 标记导致二次降级连坐其他市场。
  const explicitGlobalKill = snapshot.actionsFresh === false
    && snapshot.actionFreshness !== "stale"
    && !snapshot.actionDegradeReason;
  const commonFresh = !explicitGlobalKill && isActionFresh(snapshot.updatedAt, now, "");
  const hkFresh = !explicitGlobalKill && isActionFresh(snapshot.updatedAt, now, "hk");
  const usFresh = !explicitGlobalKill && isActionFresh(snapshot.updatedAt, now, "us");
  const aFresh = !explicitGlobalKill && isActionFresh(snapshot.updatedAt, now, "a");
  const reason = snapshot.actionDegradeReason || describeStaleReason(snapshot.updatedAt, now);

  const next = {
    ...snapshot,
  };

  if (next.hk) {
    const hkReason = snapshot.actionDegradeReason || describeStaleReason(snapshot.updatedAt, now, "hk");
    const degradeListing = (item) => {
      if (!item || typeof item !== "object") return item;
      if (hkFresh && item.actionsFresh !== false) return { ...item, actionsFresh: true, snapshotUpdatedAt: snapshot.updatedAt };
      const publicAnswer = item.publicAnswer && typeof item.publicAnswer === "object"
        ? {
          ...item.publicAnswer,
          action: hkReason,
          verdict: item.publicAnswer.verdict === "已结束" || item.historical
            ? item.publicAnswer.verdict
            : hkReason,
        }
        : { verdict: hkReason, action: hkReason };
      return { ...item, publicAnswer, actionsFresh: false, snapshotUpdatedAt: snapshot.updatedAt };
    };
    next.hk = {
      ...next.hk,
      listings: Array.isArray(next.hk.listings) ? next.hk.listings.map(degradeListing) : next.hk.listings,
      history: Array.isArray(next.hk.history) ? next.hk.history.map(degradeListing) : next.hk.history,
    };
  }

  if (next.us && Array.isArray(next.us.stocks)) {
    const usReason = snapshot.actionDegradeReason || describeStaleReason(snapshot.updatedAt, now, "us");
    next.us = {
      ...next.us,
      stocks: next.us.stocks.map((stock) => {
        if (!stock || typeof stock !== "object") return stock;
        if (usFresh && isActionDataFresh(stock, now, "us")) return { ...stock, actionsFresh: true, snapshotUpdatedAt: snapshot.updatedAt };
        const {
          technicalPlan,
          buy,
          stop,
          tp,
          pricePlan,
          ...rest
        } = stock;
        return {
          ...rest,
          actionsFresh: false,
          snapshotUpdatedAt: snapshot.updatedAt,
          actionNote: usReason,
        };
      }),
    };
  }

  if (next.aShare && Array.isArray(next.aShare.quotes)) {
    const aReason = snapshot.actionDegradeReason || describeStaleReason(snapshot.updatedAt, now, "a");
    const degradeQuote = (quote) => {
      if (!quote || typeof quote !== "object") return quote;
      if (aFresh && isActionDataFresh(quote, now, "a")) return { ...quote, actionsFresh: true, snapshotUpdatedAt: snapshot.updatedAt };
      const {
        currentAdvice,
        suggested_action,
        recommendPrice,
        buyPrice,
        safeMarginPrice,
        buy_zone_low,
        buy_zone_high,
        summary,
        ...rest
      } = quote;
      return {
        ...rest,
        actionsFresh: false,
        snapshotUpdatedAt: snapshot.updatedAt,
        actionNote: aReason,
        summary: aReason,
      };
    };
    next.aShare = {
      ...next.aShare,
      quotes: next.aShare.quotes.map(degradeQuote),
      funds: Array.isArray(next.aShare.funds) ? next.aShare.funds.map(degradeQuote) : next.aShare.funds,
    };
  }

  let goldFresh = false;
  if (next.gold && next.gold.answer) {
    goldFresh = !explicitGlobalKill && marketActionsFresh(next, "gold", now);
    if (goldFresh) {
      next.gold = { ...next.gold, actionsFresh: true, snapshotUpdatedAt: snapshot.updatedAt };
    } else {
      const goldSnapFresh = usFresh || aFresh || commonFresh;
      const answer = { ...next.gold.answer };
      next.gold = {
        ...next.gold,
        actionsFresh: false,
        snapshotUpdatedAt: snapshot.updatedAt,
        actionNote: goldSnapFresh ? "部分黄金数据暂缺，暂不提供当前判断" : reason,
        answer: {
          ...answer,
          action: goldSnapFresh ? "部分黄金数据暂缺，暂不提供当前判断" : reason,
          conclusion: goldSnapFresh ? "部分黄金数据暂缺，暂不提供当前判断" : reason,
          researchLabel: goldSnapFresh ? "部分黄金数据暂缺" : reason,
          researchConclusion: goldSnapFresh ? "部分黄金数据暂缺，暂不提供当前判断" : reason,
          pricePlan: emptyPricePlan("stale"),
        },
      };
    }
  }

  const hasAnyMarket = Boolean(next.hk || next.us || next.aShare || (next.gold && next.gold.answer));
  const anyMarketFresh = hasAnyMarket
    ? Boolean(
      (next.hk && hkFresh)
      || (next.us && usFresh)
      || (next.aShare && aFresh)
      || (next.gold && next.gold.answer && goldFresh),
    )
    : commonFresh;
  next.actionsFresh = anyMarketFresh;
  next.actionFreshness = anyMarketFresh ? "fresh" : "stale";
  if (!anyMarketFresh) {
    next.actionDegradeReason = reason;
  } else {
    delete next.actionDegradeReason;
  }

  if (useCache) {
    DEGRADE_CACHE.set(snapshot, {
      minute,
      updatedAt: snapshot.updatedAt,
      revisionAt: snapshot.revisionAt,
      actionsFresh: snapshot.actionsFresh,
      usStocks: snapshot.us && snapshot.us.stocks,
      aQuotes: snapshot.aShare && snapshot.aShare.quotes,
      goldHistory: snapshot.gold && snapshot.gold.history,
      usEventFacts: snapshot.us && snapshot.us.eventFacts,
      usFilings: snapshot.us && snapshot.us.filings,
      result: next,
    });
    DEGRADE_CACHE.set(next, {
      minute,
      updatedAt: next.updatedAt,
      revisionAt: next.revisionAt,
      actionsFresh: next.actionsFresh,
      usStocks: next.us && next.us.stocks,
      aQuotes: next.aShare && next.aShare.quotes,
      goldHistory: next.gold && next.gold.history,
      usEventFacts: next.us && next.us.eventFacts,
      usFilings: next.us && next.us.filings,
      result: next,
    });
  }
  return next;
}

globalThis.AurumFreshness = {
  ACTION_MAX_AGE_MS,
  MARKET_HOLIDAYS,
  weekdayAgeMs,
  tradingAgeMs,
  isMarketHolidayOrWeekend,
  marketClosureInfo,
  lastTradingDateStr,
  isTradingDayStr,
  clampTradingDateStr,
  prevTradingDateStr,
  STALE_ACTION,
  STALE_ACTION_WEEKEND,
  isActionFresh,
  compareSnapshotVersions,
  isActionDataFresh,
  marketActionsFresh,
  isLikelyWeekendGap,
  describeStaleReason,
  degradeStaleActions,
};

})();
