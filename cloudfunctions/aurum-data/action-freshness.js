"use strict";

/**
 * 统一动作新鲜度与法定休市日历（源仓 / 云函数 / 小程序三端同源口径）。
 * T+1 日更：超过 36 个交易工作小时不提供动作；自动剔除周末与 2026–2028 港/美/A 公共法定休市日。
 */
const ACTION_MAX_AGE_MS = Number(process.env.AURUM_ACTION_MAX_AGE_MS || 36 * 60 * 60 * 1000);
const STALE_ACTION = "数据过期，暂不提供动作";
const STALE_ACTION_WEEKEND = "周末或节假日休市，动作待下一交易日更新";

// 2026–2028 港/美/A 公共法定休市日（仅列工作日；周末由逻辑自动剔除）
// 港股严格遵循香港《公众假期条例》（Cap. 149）：仅周日假日顺延周一，周六假日不补假（已剔除 2027-05-03、2028-01-03、2028-07-03）。
// common 仅保留全球跨市场公共休市日（已剔除 COMEX 与 SGE 均正常开市的 2027-12-27 及美港开市的 2028-01-03）。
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

// 美国夏令时：3 月第 2 个周日 02:00 EST (07:00 UTC) 至 11 月第 1 个周日 02:00 EDT (06:00 UTC)
function isUsDstUtc(nowMs) {
  const d = new Date(nowMs);
  const year = d.getUTCFullYear();
  const mar1Dow = new Date(Date.UTC(year, 2, 1)).getUTCDay();
  const secondSunMar = 1 + ((7 - mar1Dow) % 7) + 7;
  const dstStart = Date.UTC(year, 2, secondSunMar, 7, 0, 0);
  const nov1Dow = new Date(Date.UTC(year, 10, 1)).getUTCDay();
  const firstSunNov = 1 + ((7 - nov1Dow) % 7);
  const dstEnd = Date.UTC(year, 10, firstSunNov, 6, 0, 0);
  return nowMs >= dstStart && nowMs < dstEnd;
}

function marketLocalDate(market, now = Date.now()) {
  const m = normalizeHolidayMarket(market);
  let offsetHours = 8;
  if (m === "us") {
    offsetHours = isUsDstUtc(now) ? -4 : -5;
  }
  return new Date(now + offsetHours * 3600000);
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

function snapshotAgeMs(updatedAt) {
  const stamp = Date.parse(updatedAt);
  if (!updatedAt || Number.isNaN(stamp)) return Number.POSITIVE_INFINITY;
  return Math.max(0, Date.now() - stamp);
}

function parseFreshnessStamp(value, market = "", now = Date.now()) {
  if (!value) return NaN;
  const s = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const m = normalizeHolidayMarket(market);
    const closeHour = m === "us" ? "21" : "07";
    const closeMs = Date.parse(`${s}T${closeHour}:00:00.000Z`);
    const midnightMs = Date.parse(`${s}T00:00:00.000Z`);
    if (Number.isFinite(closeMs) && closeMs <= now) return closeMs;
    return midnightMs;
  }
  return Date.parse(s);
}

// 交易日口径累计年龄：同时剔除周末与对应市场 2026–2028 法定休市日；
// 明确传入市场时按该市场本地交易日边界切分（A/HK=UTC+8、US=美东夏/冬令时），避免午夜 UTC 错切；未传市场保持 UTC 口径。
function tradingAgeMs(updatedAt, market = "", now = Date.now()) {
  const stamp = parseFreshnessStamp(updatedAt, market, now);
  if (!updatedAt || !Number.isFinite(stamp) || !Number.isFinite(now) || stamp > now) return Infinity;
  const dayMs = 86400000;
  if (now - stamp > 40 * dayMs) {
    const weeks = Math.floor((now - stamp) / (7 * dayMs));
    return weeks * 5 * dayMs;
  }
  const normM = market ? normalizeHolidayMarket(market) : "";
  const useLocalTz = normM === "a" || normM === "hk" || normM === "us";
  let age = 0;
  let cursor = stamp;
  while (cursor < now) {
    const tzOff = !useLocalTz
      ? 0
      : (normM === "us" ? (isUsDstUtc(cursor) ? -4 : -5) * 3600000 : 8 * 3600000);
    const localMs = cursor + tzOff;
    const localDayStart = Math.floor(localMs / dayMs) * dayMs;
    let nextUtc = localDayStart + dayMs - tzOff;
    if (nextUtc <= cursor) nextUtc = cursor + 3600000;
    const end = Math.min(now, nextUtc);
    const localDayDate = new Date(localDayStart);
    const dow = localDayDate.getUTCDay();
    if (dow !== 0 && dow !== 6 && !isHolidayUtcDay(formatUtcDay(localDayDate), market)) {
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

function isLikelyWeekendGap(updatedAt, now = Date.now(), market = "") {
  const stamp = parseFreshnessStamp(updatedAt, market, now);
  if (!updatedAt || Number.isNaN(stamp)) return false;
  const ageMs = now - stamp;
  if (ageMs <= 0 || ageMs > 10 * 24 * 60 * 60 * 1000) return false;
  const closure = marketClosureInfo(market, now);
  if (closure.closed) return true;
  if (ageMs <= 4 * 24 * 60 * 60 * 1000) {
    const updatedDay = new Date(stamp).getUTCDay();
    const nowDay = new Date(now).getUTCDay();
    if (updatedDay === 5 && (nowDay === 6 || nowDay === 0 || nowDay === 1)) return true;
    const nextDayIso = formatUtcDay(new Date(stamp + 86400000));
    if (isHolidayUtcDay(nextDayIso, market)) return true;
  }
  for (let t = stamp; t <= now; t += 86400000) {
    if (isHolidayUtcDay(formatUtcDay(new Date(t)), market)) {
      return tradingAgeMs(updatedAt, market, now) <= ACTION_MAX_AGE_MS + 24 * 60 * 60 * 1000;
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

function resolveQuoteFreshnessTime(raw) {
  if (!raw || typeof raw !== "object") return "";
  const p = String(raw.priceAsOf || "").trim();
  const a = String(raw.asOf || "").trim();
  if (p && /^\d{4}-\d{2}-\d{2}$/.test(p) && a.length > 10 && a.slice(0, 10) === p) {
    return a;
  }
  return p || a;
}

function isActionDataFresh(raw, now = Date.now(), market = "") {
  if (!raw || raw.actionsFresh === false || /数据过期|周末没有新收盘|周末或节假日休市/.test(raw.actionNote || "")) return false;
  const quoteTime = resolveQuoteFreshnessTime(raw);
  const times = [raw.snapshotUpdatedAt, quoteTime].filter(Boolean);
  return times.length > 0 && times.every((time) => isActionFresh(time, now, market));
}

function marketActionsFresh(snapshot, market, now = Date.now()) {
  if (!snapshot) return false;
  const hardGlobalStale = snapshot.actionsFresh === false && !snapshot.marketActionsFresh;
  if (hardGlobalStale) return false;
  const mFlags = snapshot.marketActionsFresh || null;
  if (market === "gold") {
    const gold = snapshot.gold;
    if (!gold || gold.status === "partial" || gold.actionsFresh === false) return false;
    if (mFlags && mFlags.gold === false) return false;
    return Boolean(
      isActionFresh(snapshot.updatedAt, now, "us")
      && isActionFresh(snapshot.updatedAt, now, "a")
      && gold.quotes?.international && isActionDataFresh(gold.quotes.international, now, "us")
      && gold.quotes?.domestic && isActionDataFresh(gold.quotes.domestic, now, "a"),
    );
  }
  const mKey = normalizeHolidayMarket(market);
  if (mFlags && Object.prototype.hasOwnProperty.call(mFlags, mKey) && mFlags[mKey] === false) return false;
  if (!isActionFresh(snapshot.updatedAt, now, market)) return false;
  const rows = market === "us" ? snapshot.us?.stocks : market === "a" ? snapshot.aShare?.quotes : null;
  return !rows || (rows.length > 0 && rows.every((raw) => isActionDataFresh(raw, now, market)));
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
  // 防止云函数 -> 小程序二次过滤时用 common 口径误杀处于各自法定长假内的单一市场（如 A 股春节/国庆）。
  const hardGlobalStale = snapshot.actionsFresh === false && !snapshot.marketActionsFresh;
  const mFlags = snapshot.marketActionsFresh || null;
  const hkFresh = !hardGlobalStale && !(mFlags && mFlags.hk === false) && isActionFresh(snapshot.updatedAt, now, "hk");
  const usFresh = !hardGlobalStale && !(mFlags && mFlags.us === false) && isActionFresh(snapshot.updatedAt, now, "us");
  const aFresh = !hardGlobalStale && !(mFlags && mFlags.a === false) && isActionFresh(snapshot.updatedAt, now, "a");
  const commonFresh = !hardGlobalStale && isActionFresh(snapshot.updatedAt, now, "common");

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

  const goldBothMarketsFresh = usFresh && aFresh;
  const goldFresh = Boolean(
    next.gold
    && next.gold.status !== "partial"
    && next.gold.actionsFresh !== false
    && !(mFlags && mFlags.gold === false)
    && goldBothMarketsFresh
    && next.gold.quotes?.international && isActionDataFresh(next.gold.quotes.international, now, "us")
    && next.gold.quotes?.domestic && isActionDataFresh(next.gold.quotes.domestic, now, "a"),
  );
  if (next.gold && next.gold.answer && goldFresh) {
    next.gold = { ...next.gold, actionsFresh: true, snapshotUpdatedAt: snapshot.updatedAt };
  }
  if (next.gold && next.gold.answer && !goldFresh) {
    const goldReason = snapshot.actionDegradeReason || describeStaleReason(snapshot.updatedAt, now, "gold");
    const answer = { ...next.gold.answer };
    const partialMsg = goldBothMarketsFresh ? "部分黄金数据暂缺，暂不提供当前判断" : goldReason;
    next.gold = {
      ...next.gold,
      actionsFresh: false,
      snapshotUpdatedAt: snapshot.updatedAt,
      actionNote: partialMsg,
      answer: {
        ...answer,
        action: partialMsg,
        conclusion: partialMsg,
        researchLabel: goldBothMarketsFresh ? "部分黄金数据暂缺" : goldReason,
        researchConclusion: partialMsg,
        pricePlan: emptyPricePlan("stale"),
      },
    };
  }

  const presentMarkets = [];
  if (next.hk) presentMarkets.push(hkFresh);
  if (next.us && Array.isArray(next.us.stocks)) presentMarkets.push(usFresh);
  if (next.aShare && Array.isArray(next.aShare.quotes)) presentMarkets.push(aFresh);
  if (next.gold) presentMarkets.push(goldFresh);
  const topFresh = presentMarkets.length ? presentMarkets.some(Boolean) : commonFresh;
  const topReason = snapshot.actionDegradeReason || describeStaleReason(snapshot.updatedAt, now, "common");

  next.actionsFresh = topFresh;
  next.actionFreshness = topFresh ? "fresh" : "stale";
  next.marketActionsFresh = { hk: hkFresh, us: usFresh, a: aFresh, gold: goldFresh };
  if (!topFresh) next.actionDegradeReason = topReason;
  else delete next.actionDegradeReason;

  if (useCache) {
    const entry = {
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
    };
    DEGRADE_CACHE.set(snapshot, entry);
    DEGRADE_CACHE.set(next, {
      ...entry,
      updatedAt: next.updatedAt,
      revisionAt: next.revisionAt,
      actionsFresh: next.actionsFresh,
      usStocks: next.us && next.us.stocks,
      aQuotes: next.aShare && next.aShare.quotes,
      goldHistory: next.gold && next.gold.history,
      usEventFacts: next.us && next.us.eventFacts,
      usFilings: next.us && next.us.filings,
    });
  }
  return next;
}

module.exports = {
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
  snapshotAgeMs,
  isActionFresh,
  compareSnapshotVersions,
  isActionDataFresh,
  marketActionsFresh,
  isLikelyWeekendGap,
  describeStaleReason,
  degradeStaleActions,
  emptyPricePlan,
};
