"use strict";

/** 与小程序端 action-freshness 对齐：超过 36 个交易工作小时不提供动作；自动剔除周末与 2026–2028 港/美/A 公共法定休市日。 */
const ACTION_MAX_AGE_MS = Number(process.env.AURUM_ACTION_MAX_AGE_MS || 36 * 60 * 60 * 1000);
const STALE_ACTION = "数据过期，暂不提供动作";
const STALE_ACTION_WEEKEND = "周末或节假日休市，动作待下一交易日更新";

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
    "2027-01-01", "2027-02-08", "2027-02-09", "2027-03-26", "2027-03-29", "2027-04-05", "2027-05-03",
    "2027-05-13", "2027-06-09", "2027-07-01", "2027-09-16", "2027-10-01", "2027-10-08", "2027-12-27",
    "2028-01-03", "2028-01-26", "2028-01-27", "2028-01-28", "2028-04-04", "2028-04-14", "2028-04-17",
    "2028-05-01", "2028-05-02", "2028-05-29", "2028-07-03", "2028-10-02", "2028-10-04", "2028-10-26",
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
    "2027-01-01", "2027-03-26", "2027-12-24", "2027-12-27",
    "2028-01-03", "2028-04-14", "2028-05-29", "2028-12-25",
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

function isHolidayUtcDay(isoDay, market = "") {
  const key = normalizeHolidayMarket(market);
  const set = MARKET_HOLIDAYS[key] || MARKET_HOLIDAYS.common;
  return set.has(isoDay);
}

function snapshotAgeMs(updatedAt) {
  const stamp = Date.parse(updatedAt);
  if (!updatedAt || Number.isNaN(stamp)) return Number.POSITIVE_INFINITY;
  return Math.max(0, Date.now() - stamp);
}

// 交易日口径累计年龄：同时剔除周末与对应市场 2026–2028 法定休市日；
// 休市期间不累计过期时长，也不剥离买卖参考区间。
function tradingAgeMs(updatedAt, market = "", now = Date.now()) {
  const stamp = Date.parse(updatedAt);
  if (!updatedAt || !Number.isFinite(stamp) || stamp > now) return Infinity;
  const dayMs = 86400000;
  if (now - stamp > 40 * dayMs) {
    const weeks = Math.floor((now - stamp) / (7 * dayMs));
    return weeks * 5 * dayMs;
  }
  let age = 0;
  let cursor = stamp;
  while (cursor < now) {
    const day = new Date(cursor);
    const end = Math.min(now, Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate() + 1));
    const dow = day.getUTCDay();
    if (dow !== 0 && dow !== 6 && !isHolidayUtcDay(formatUtcDay(day), market)) {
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

function isLikelyWeekendGap(updatedAt, now = Date.now()) {
  const stamp = Date.parse(updatedAt);
  if (!updatedAt || Number.isNaN(stamp)) return false;
  const ageMs = now - stamp;
  if (ageMs <= 0 || ageMs > 4 * 24 * 60 * 60 * 1000) return false;
  const updatedDay = new Date(stamp).getUTCDay();
  const nowDay = new Date(now).getUTCDay();
  return updatedDay === 5 && (nowDay === 6 || nowDay === 0 || nowDay === 1);
}

function describeStaleReason(updatedAt, now = Date.now()) {
  return isLikelyWeekendGap(updatedAt, now) ? STALE_ACTION_WEEKEND : STALE_ACTION;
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

/**
 * 快照过期时剥离可执行动作：申购结论动作、美股价区、A 股建议、黄金动作与价格计划。
 * 事实行情字段保留，只降级“下一步怎么做”。
 */
function isActionDataFresh(raw, now = Date.now(), market = "") {
  if (!raw || raw.actionsFresh === false || /数据过期|周末没有新收盘|周末或节假日休市/.test(raw.actionNote || "")) return false;
  const times = [raw.snapshotUpdatedAt, raw.priceAsOf || raw.asOf].filter(Boolean);
  return times.length > 0 && times.every((time) => isActionFresh(time, now, market));
}

function marketActionsFresh(snapshot, market, now = Date.now()) {
  if (!snapshot || snapshot.actionsFresh === false || !isActionFresh(snapshot.updatedAt, now, market)) return false;
  if (market === "gold") {
    const gold = snapshot.gold;
    return Boolean(gold && gold.status !== "partial" && gold.actionsFresh !== false
      && gold.quotes?.international && isActionDataFresh(gold.quotes.international, now, "us")
      && gold.quotes?.domestic && isActionDataFresh(gold.quotes.domestic, now, "a"));
  }
  const rows = market === "us" ? snapshot.us?.stocks : market === "a" ? snapshot.aShare?.quotes : null;
  return !rows || (rows.length > 0 && rows.every((raw) => isActionDataFresh(raw, now, market)));
}

function degradeStaleActions(snapshot, now = Date.now()) {
  if (!snapshot || typeof snapshot !== "object") return snapshot;
  const fresh = snapshot.actionsFresh !== false && isActionFresh(snapshot.updatedAt, now);
  const reason = snapshot.actionDegradeReason || describeStaleReason(snapshot.updatedAt, now);
  const next = {
    ...snapshot,
    actionsFresh: fresh,
    actionFreshness: fresh ? "fresh" : "stale",
    ...(fresh ? {} : { actionDegradeReason: reason }),
  };

  if (next.hk) {
    const degradeListing = (item) => {
      if (!item || typeof item !== "object") return item;
      if (fresh) return { ...item, actionsFresh: true, snapshotUpdatedAt: snapshot.updatedAt };
      const publicAnswer = item.publicAnswer && typeof item.publicAnswer === "object"
        ? {
          ...item.publicAnswer,
          action: reason,
          verdict: item.publicAnswer.verdict === "已结束" || item.historical
            ? item.publicAnswer.verdict
            : reason,
        }
        : { verdict: reason, action: reason };
      return { ...item, publicAnswer, actionsFresh: false, snapshotUpdatedAt: snapshot.updatedAt };
    };
    next.hk = {
      ...next.hk,
      listings: Array.isArray(next.hk.listings) ? next.hk.listings.map(degradeListing) : next.hk.listings,
      history: Array.isArray(next.hk.history) ? next.hk.history.map(degradeListing) : next.hk.history,
    };
  }

  if (next.us && Array.isArray(next.us.stocks)) {
    const usFresh = snapshot.actionsFresh !== false && isActionFresh(snapshot.updatedAt, now, "us");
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
          actionNote: reason,
        };
      }),
    };
  }

  if (next.aShare && Array.isArray(next.aShare.quotes)) {
    const aFresh = snapshot.actionsFresh !== false && isActionFresh(snapshot.updatedAt, now, "a");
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
        actionNote: reason,
        summary: reason,
      };
    };
    next.aShare = {
      ...next.aShare,
      quotes: next.aShare.quotes.map(degradeQuote),
      funds: Array.isArray(next.aShare.funds) ? next.aShare.funds.map(degradeQuote) : next.aShare.funds,
    };
  }

  if (next.gold && next.gold.answer && marketActionsFresh(next, "gold", now)) {
    next.gold = { ...next.gold, actionsFresh: true, snapshotUpdatedAt: snapshot.updatedAt };
  }
  if (next.gold && next.gold.answer && !marketActionsFresh(next, "gold", now)) {
    const answer = { ...next.gold.answer };
    next.gold = {
      ...next.gold,
      actionsFresh: false,
      snapshotUpdatedAt: snapshot.updatedAt,
      actionNote: fresh ? "部分黄金数据暂缺，暂不提供当前判断" : reason,
      answer: {
        ...answer,
        action: fresh ? "部分黄金数据暂缺，暂不提供当前判断" : reason,
        conclusion: fresh ? "部分黄金数据暂缺，暂不提供当前判断" : reason,
        researchLabel: fresh ? "部分黄金数据暂缺" : reason,
        researchConclusion: fresh ? "部分黄金数据暂缺，暂不提供当前判断" : reason,
        pricePlan: emptyPricePlan("stale"),
      },
    };
  }

  return next;
}

module.exports = {
  ACTION_MAX_AGE_MS,
  MARKET_HOLIDAYS,
  weekdayAgeMs,
  tradingAgeMs,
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
