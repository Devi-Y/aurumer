import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { writeDailyDigest } from "./build-daily-digest.mjs";
import { buildMiniShards, buildPrebakedSearchIndex } from "./lib/mini-shards.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sourcePath = path.join(root, "data", "live-snapshot.json");
const outputPath = path.join(root, "miniprogram", "data", "live-snapshot.js");
const homeBootPath = path.join(root, "miniprogram", "data", "home-boot.js");
const snapshot = JSON.parse(await readFile(sourcePath, "utf8"));
const require = createRequire(import.meta.url);
const { sanitizeSnapshot } = require("../cloudfunctions/aurum-data/sanitize.js");
const round3Num = (n) => (typeof n === "number" && Number.isFinite(n) && !Number.isInteger(n) ? Math.round(n * 1000) / 1000 : n);

function sanitizeGuruQuotesPack(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const out = {};
  for (const [key, item] of Object.entries(raw)) {
    if (!item || typeof item !== "object") continue;
    const sym = String(item.symbol || key || "").trim().toUpperCase();
    const price = round3Num(Number(item.price));
    if (!sym || !Number.isFinite(price) || price <= 0) continue;
    const klines = Array.isArray(item.klines)
      ? item.klines
          .filter((bar) => Array.isArray(bar) && bar.length >= 4 && bar.slice(0, 4).every((n) => Number.isFinite(Number(n)) && Number(n) > 0))
          .slice(-45)
          .map((bar) => bar.map((v) => (typeof v === "number" ? round3Num(v) : v)))
      : [];
    const history = Array.isArray(item.history) && item.history.length
      ? item.history.map((v) => round3Num(Number(v))).filter((v) => Number.isFinite(v) && v > 0).slice(-45)
      : klines.map((bar) => round3Num(Number(bar[3])));
    const chg = round3Num(Number(item.changePercent));
    const prev = round3Num(Number(item.previousClose));
    const hi52 = round3Num(Number(item.high52w));
    const lo52 = round3Num(Number(item.low52w));
    out[sym] = {
      symbol: sym,
      name: String(item.name || sym),
      market: String(item.market || "us"),
      currency: String(item.currency || "USD"),
      price,
      ...(Number.isFinite(chg) ? { changePercent: chg } : {}),
      ...(Number.isFinite(prev) && prev > 0 ? { previousClose: prev } : {}),
      ...(Number.isFinite(hi52) && hi52 > 0 ? { high52w: hi52 } : {}),
      ...(Number.isFinite(lo52) && lo52 > 0 ? { low52w: lo52 } : {}),
      asOf: String(item.asOf || ""),
      klines,
      history,
    };
  }
  return Object.keys(out).length ? out : null;
}

const publicSnapshot = sanitizeSnapshot(snapshot);
const cleanGuruQuotes = sanitizeGuruQuotesPack(snapshot.guruQuotes);
if (cleanGuruQuotes) {
  publicSnapshot.guruQuotes = cleanGuruQuotes;
}

function slimForMiniProgram(data) {
  const next = structuredClone(data);
  // 保留全量交易日收盘点数（美股 60 日、A 股近 250 日、港股全量历史），不抽稀任何样本点；
  // 仅将 A 股日线 {date, close} 对象数组压为与美股一致的纯收盘价数值数组（首尾日期单存 historyRange），
  // 并裁去 2014 年以前的远古分红流水与小程序未读取的冗余文本字段，显著降低包体积与反序列化耗时。
  if (next.aShare && Array.isArray(next.aShare.quotes)) {
    next.aShare.quotes = next.aShare.quotes.map((quote) => {
      if (!quote || typeof quote !== "object") return quote;
      const {
        quoteNote,
        actionPriceNote,
        annualDividendPer100k,
        ...rest
      } = quote;
      if (Array.isArray(rest.history) && rest.history.length && typeof rest.history[0] === "object") {
        const validRows = rest.history.filter((r) => r && Number.isFinite(Number(r.close)) && Number(r.close) > 0);
        if (validRows.length) {
          rest.historyRange = [String(validRows[0].date || ""), String(validRows[validRows.length - 1].date || "")];
          rest.history = validRows.map((r) => Number(r.close));
        }
      }
      return rest;
    });
  }
  if (next.aShare && Array.isArray(next.aShare.funds)) {
    next.aShare.funds = next.aShare.funds.map((fund) => {
      if (!fund || typeof fund !== "object") return fund;
      const rest = { ...fund };
      if (Array.isArray(rest.history) && rest.history.length && typeof rest.history[0] === "object") {
        const validRows = rest.history.filter((r) => r && Number.isFinite(Number(r.close)) && Number(r.close) > 0);
        if (validRows.length) {
          rest.historyRange = [String(validRows[0].date || ""), String(validRows[validRows.length - 1].date || "")];
          rest.history = validRows.map((r) => Number(r.close));
        }
      }
      return rest;
    });
  }
  if (next.aShare && Array.isArray(next.aShare.fundamentals)) {
    next.aShare.fundamentals = next.aShare.fundamentals.map((fund) => {
      if (!fund || typeof fund !== "object" || !Array.isArray(fund.dividendHistory)) return fund;
      const trimmedHistory = fund.dividendHistory
        .filter((yr) => {
          const yNum = Number(yr && yr.year);
          return !Number.isFinite(yNum) || yNum >= 2014;
        })
        .map((yr) => ({
          year: yr.year,
          distributions: Array.isArray(yr.distributions)
            ? yr.distributions.map((d) => {
                if (!d || typeof d !== "object") return d;
                const slimDist = {
                  reportBasis: d.reportBasis,
                  exDividendDate: d.exDividendDate,
                  perTenSharesRmb: d.perTenSharesRmb,
                  plan: d.plan,
                };
                if (d.status) slimDist.status = d.status;
                if (d.implementationStatus) slimDist.implementationStatus = d.implementationStatus;
                if (d.dividendType) slimDist.dividendType = d.dividendType;
                if (d.noticeDate) slimDist.noticeDate = d.noticeDate;
                return slimDist;
              })
            : [],
        }));
      return { ...fund, dividendHistory: trimmedHistory };
    });
  }
  if (next.globalMarkets && typeof next.globalMarkets === "object") {
    const cal = (next.globalMarkets.calendar && typeof next.globalMarkets.calendar === "object")
      ? next.globalMarkets.calendar
      : null;
    const rawMacros = cal && Array.isArray(cal.macros) && cal.macros.length
      ? cal.macros
      : Array.isArray(next.globalMarkets.upcomingMacro)
        ? next.globalMarkets.upcomingMacro
        : (next.globalMarkets.upcomingMacro && typeof next.globalMarkets.upcomingMacro === "object"
          ? [next.globalMarkets.upcomingMacro]
          : []);
    if (cal || rawMacros.length) {
      next.globalMarkets = {
        ...next.globalMarkets,
        calendar: {
          upcomingDividends: cal && Array.isArray(cal.upcomingDividends) ? cal.upcomingDividends.slice(0, 10) : [],
          macros: rawMacros.slice(0, 6),
        },
      };
    }
    if (next.globalMarkets.indices && typeof next.globalMarkets.indices === "object") {
      const keepChartKeys = new Set(["spx", "ixic", "dji"]);
      const slimIndices = {};
      for (const [k, idx] of Object.entries(next.globalMarkets.indices)) {
        if (!idx || typeof idx !== "object" || keepChartKeys.has(k)) {
          slimIndices[k] = idx;
        } else {
          const { series, klines, weekKlines, recentBars, ...scalarIdx } = idx;
          slimIndices[k] = scalarIdx;
        }
      }
      next.globalMarkets = { ...next.globalMarkets, indices: slimIndices };
    }
  }
  if (next.guruQuotes && typeof next.guruQuotes === "object") {
    const cleanGQ = sanitizeGuruQuotesPack(next.guruQuotes);
    if (cleanGQ) next.guruQuotes = cleanGQ;
    else delete next.guruQuotes;
  }
  return next;
}

function normalizeHkCodeKey(raw) {
  const clean = String(raw || "").trim().toUpperCase().replace(/\.HK$/i, "");
  return clean.replace(/^0+/, "") || clean;
}

function isSettledHkHistoryItem(h, todayCn) {
  if (!h || typeof h !== "object") return false;
  const ld = String(h.listingDate || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ld) || ld > todayCn) return false;
  const rev = h.historicalReview || {};
  const hasChange = (rev.firstDayChange !== null && rev.firstDayChange !== undefined && Number.isFinite(Number(rev.firstDayChange)))
    || (h.firstDayChange !== null && h.firstDayChange !== undefined && Number.isFinite(Number(h.firstDayChange)));
  const hasClose = (rev.firstDayClose !== null && rev.firstDayClose !== undefined && Number.isFinite(Number(rev.firstDayClose)))
    || (h.firstDayClose !== null && h.firstDayClose !== undefined && Number.isFinite(Number(h.firstDayClose)));
  return hasChange || hasClose;
}

function buildHomeBootPayload(snap) {
  const subs = {};
  const todayCn = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
  const settledHkCodes = new Set(
    (snap?.hk?.history || [])
      .filter((h) => isSettledHkHistoryItem(h, todayCn))
      .map((h) => normalizeHkCodeKey(h.code || h.stockCode || h.id))
      .filter(Boolean),
  );
  const listings = (snap?.hk?.listings || []).filter((l) => {
    if (!l || l.withdrawn) return false;
    const d = String(l.offerDeadline || l.offerEnd || "").slice(0, 10);
    const ld = String(l.listingDate || "").slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(ld) && ld < todayCn && (!d || d < todayCn)) return false;
    const codeKey = normalizeHkCodeKey(l.code || l.rawCode || l.stockCode);
    if (codeKey && settledHkCodes.has(codeKey) && /^\d{4}-\d{2}-\d{2}$/.test(ld) && ld <= todayCn) return false;
    return true;
  });
  const hkDates = listings.map((l) => [
    String((l && (l.offerDeadline || l.offerEnd)) || "").slice(0, 10),
    String((l && l.listingDate) || "").slice(0, 10),
  ]);
  const openCount = hkDates.filter(([d]) => /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= todayCn).length;
  const pendingCount = hkDates.filter(([d, ld]) => /^\d{4}-\d{2}-\d{2}$/.test(ld) && ld >= todayCn && (!d || d < todayCn)).length;
  if (openCount) subs.hk = `招股中 ${openCount} 只`;
  else if (pendingCount) subs.hk = `待上市 ${pendingCount} 只`;
  const spxPct = Number(snap?.globalMarkets?.indices?.spx?.changePercent);
  if (Number.isFinite(spxPct)) subs.us = `标普 ${spxPct >= 0 ? "+" : ""}${spxPct.toFixed(2)}%`;
  const yields = (snap?.aShare?.quotes || [])
    .map((q) => Number(q && q.currentDividendYield))
    .filter((v) => Number.isFinite(v) && v > 0 && v < 20);
  if (yields.length >= 5) subs.a = `平均息率 ${(yields.reduce((s, v) => s + v, 0) / yields.length).toFixed(1)}%`;
  const domPrice = Number(snap?.gold?.quotes?.domestic?.price);
  if (Number.isFinite(domPrice) && domPrice > 0) subs.gold = `沪金 ¥${Math.round(domPrice)}/克`;
  const invCount = Array.isArray(snap?.investors) ? snap.investors.length : 0;
  if (invCount >= 6) subs.guru = `${invCount}家大佬持仓`;
  return {
    updatedAt: snap?.updatedAt || "",
    revisionAt: snap?.revisionAt || "",
    subs,
    hkDates,
  };
}

const slimSnapshot = slimForMiniProgram(publicSnapshot);

// 网页复用同一份时效规则，避免只更新生成时间就把旧行情重新变成当前动作。
const freshnessModule = await readFile(path.join(root, "miniprogram/utils/action-freshness.js"), "utf8");
await writeFile(path.join(root, "assets/action-freshness.js"),
  `// Generated from miniprogram/utils/action-freshness.js.\n(function () {\n${freshnessModule.replace("module.exports =", "globalThis.AurumFreshness =")}\n})();\n`);

const eventFactsModule = await readFile(path.join(root, "miniprogram/utils/us-event-facts.js"), "utf8");
await writeFile(path.join(root, "assets/us-event-facts.js"),
  `// Generated from miniprogram/utils/us-event-facts.js.\n(function () {\n${eventFactsModule.replace("module.exports =", "globalThis.AurumEventFacts =")}\n})();\n`);
await writeFile(path.join(root, "cloudfunctions/aurum-data/us-event-facts.js"), eventFactsModule);

const hkDatesModule = await readFile(path.join(root, "miniprogram/utils/hk-date-state.js"), "utf8");
await writeFile(path.join(root, "assets/hk-date-state.js"),
  `// Generated from miniprogram/utils/hk-date-state.js.\n(function () {\n${hkDatesModule.replace("module.exports =", "globalThis.AurumHKDates =")}\n})();\n`);

const EXTRA_SEARCH_ALIASES = {
  "515180": "红利etf 中证红利 易方达中证红利 etf hletf",
  "512890": "红利低波 红利低波etf 华泰柏瑞 中证红利低波 etf hldbetf",
  "510880": "上证红利 上证红利etf 红利etf 华泰柏瑞 etf szhletf",
  spx: "spx 标普 标普500 标普500指数 美股大盘 sp500",
  ixic: "ixic 纳指 纳斯达克 纳斯达克指数 纳斯达克综合 纳指100 nasdaq",
  dji: "dji 道指 道琼斯 道琼斯指数 道琼斯工业指数 dow",
  buffett: "巴菲特 股神 伯克希尔 bft",
  munger: "芒格 查理芒格 mg",
  lilu: "李录 喜马拉雅 ll",
  ackman: "阿克曼 潘兴广场 akm",
  dalio: "达利欧 桥水 桥水基金 dlo qs",
  druckenmiller: "德鲁肯米勒 杜肯 dlkml",
  wood: "木头姐 方舟 ark mtj",
  burry: "大空头 伯里 迈克尔伯里 dkt",
  leopold: "leopold 阿申布伦纳 situational awareness ai基金",
  "value-partners-classic": "惠理 惠理价值 惠理基金 value-partners valuepartners hl",
  "fidelity-china-special": "富达 富达中国 富达特殊情况 fidelity fd",
  "jpm-china-growth": "摩根 摩根中国 摩根基金 jpmorgan",
  "chinaamc-largecap": "华夏 华夏大盘 华夏基金 王亚伟",
  "fullgoal-tianhui": "富国 富国天惠 朱少醒",
  "xq-herun": "兴全 兴全合润 谢治宇",
  track: "黄金 沪金 上海金 国际金 伦敦金 金价 au9999 hj shj",
  plan: "黄金区间 金价区间 黄金对照 观察区",
  "0700.hk": "腾讯 腾讯控股 tencent tx 00700 700",
  baba: "阿里 阿里巴巴 alibaba ali",
  "9988.hk": "阿里 阿里巴巴 港股阿里 09988 9988",
  pdd: "拼多多 pinduoduo pdd",
  mu: "美光 美光科技 micron mg",
  bac: "美国银行 美银 bank of america",
  "300750.sz": "宁德 宁德时代 宁王 catl ndsd 300750",
  "2318.hk": "平安 中国平安 港股平安 02318 2318",
  axp: "美国运通 运通 amex",
  ko: "可口可乐 可乐 cocacola",
  "600519.sh": "茅台 贵州茅台 moutai mt 600519",
  "0981.hk": "中芯 中芯国际 smic zx 00981 981",
  "3690.hk": "美团 美团-W meituan mt 03690 3690",
};

function mergeHaystackTokens(existing, extra, suffix = "") {
  const parts = `${existing || ""} ${extra || ""} ${suffix || ""}`
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  return [...new Set(parts)].join(" ");
}

function buildEnhancedSearchIndexJs(sanitized) {
  const { payload } = buildPrebakedSearchIndex(sanitized);
  const rows = (payload?.rows || []).map((r) => ({ ...r }));
  const byKey = new Map(rows.map((r) => [r.key, r]));

  for (const f of (sanitized?.aShare?.funds || [])) {
    if (!f || !f.code) continue;
    const norm = String(f.code).replace(/\.(SH|SZ)$/i, "").toUpperCase();
    const key = `a:${norm}`;
    if (!byKey.has(key)) {
      const code = /\.(SH|SZ)$/i.test(f.code) ? f.code : `${norm}.SH`;
      const fig = Number.isFinite(Number(f.currentPrice)) ? `¥${Number(f.currentPrice).toFixed(3)}` : "";
      const name = f.name || f.shortName || norm;
      const row = {
        key,
        market: "a",
        marketTag: "A股",
        id: norm,
        name: String(name),
        code: String(code),
        figure: fig,
        haystack: `${name} ${code} a股`.toLowerCase(),
      };
      rows.push(row);
      byKey.set(key, row);
    }
  }

  const indexSpecs = [
    ["spx", "SPX", "标普500指数"],
    ["ixic", "IXIC", "纳斯达克指数"],
    ["dji", "DJI", "道琼斯指数"],
  ];
  for (const [idxKey, sym, fallbackName] of indexSpecs) {
    const idx = sanitized?.globalMarkets?.indices?.[idxKey];
    if (!idx || typeof idx !== "object") continue;
    const key = `us:${sym}`;
    if (!byKey.has(key)) {
      const priceNum = Number(idx.price);
      const fig = Number.isFinite(priceNum) ? priceNum.toFixed(2) : "";
      const rawName = String(idx.name || "").trim();
      const name = rawName ? (rawName.includes("指数") ? rawName : `${rawName}指数`) : fallbackName;
      const row = {
        key,
        market: "us",
        marketTag: "美股",
        id: sym,
        name,
        code: sym,
        figure: fig,
        haystack: `${name} ${sym} 美股`.toLowerCase(),
      };
      rows.push(row);
      byKey.set(key, row);
    }
  }

  for (const [symKey, gq] of Object.entries(sanitized?.guruQuotes || {})) {
    if (!gq || typeof gq !== "object") continue;
    const sym = String(gq.symbol || symKey || "").trim().toUpperCase();
    const px = Number(gq.price);
    if (!sym || !Number.isFinite(px) || px <= 0) continue;
    const key = `guru-stock:${sym}`;
    if (!byKey.has(key)) {
      const cur = String(gq.currency || "").toUpperCase();
      const prefix = cur === "HKD" ? "HK$" : (cur === "CNY" || cur === "RMB" ? "¥" : "$");
      const name = String(gq.name || sym);
      const row = {
        key,
        market: "guru-stock",
        marketTag: "机构重仓",
        id: sym,
        name,
        code: sym,
        figure: `${prefix}${px.toFixed(2)}`,
        haystack: `${name} ${sym} 机构重仓`.toLowerCase(),
      };
      rows.push(row);
      byKey.set(key, row);
    }
  }

  for (const row of rows) {
    const idStr = String(row.id || "");
    const extra = EXTRA_SEARCH_ALIASES[idStr.toLowerCase()] || EXTRA_SEARCH_ALIASES[idStr.toUpperCase()] || "";
    if (extra) {
      if (row.primaryHay) row.primaryHay = mergeHaystackTokens(row.primaryHay, extra);
      row.haystack = mergeHaystackTokens(row.haystack, extra, row.marketTag);
    }
  }

  const nextPayload = { updatedAt: sanitized?.updatedAt || "", rows };
  return `// Generated by scripts/sync-miniprogram-data.mjs. Do not edit manually.\nmodule.exports = ${JSON.stringify(nextPayload)};\n`;
}

function slimSleeveQuoteRow(q) {
  return {
    symbol: q.symbol,
    name: q.name,
    price: q.price,
    changePercent: q.changePercent,
    dividendYield: q.dividendYield,
    ...(q.expenseRatio != null ? { expenseRatio: q.expenseRatio } : {}),
    ...(q.return1y != null ? { return1y: q.return1y } : {}),
    ...(q.high52w != null ? { high52w: q.high52w } : {}),
    ...(q.low52w != null ? { low52w: q.low52w } : {}),
    ...(q.drawdown52w != null ? { drawdown52w: q.drawdown52w } : {}),
    asOf: q.asOf,
    history: Array.isArray(q.history)
      ? q.history.map((h) => Number(h?.close ?? h)).filter((v) => Number.isFinite(v) && v > 0)
      : [],
    ...(Array.isArray(q.klines) && q.klines.length ? { klines: q.klines } : {}),
    ...(Array.isArray(q.weekKlines) && q.weekKlines.length ? { weekKlines: q.weekKlines } : {}),
  };
}

try {
  // 打包只读已发布批次与已保存资料，不再临时抓取盘中行情；若快照内嵌的底仓 ETF 行情已比本地 sleeve-quotes.json 更新，则保留快照内嵌新批次。
  const existingSleeves = Array.isArray(slimSnapshot.us?.sleeveQuotes) ? slimSnapshot.us.sleeveQuotes : [];
  const existingAsOf = Date.parse(existingSleeves[0]?.asOf || "");
  const sleeve = JSON.parse(await readFile(path.join(root, "data/sleeve-quotes.json"), "utf8"));
  const fileAsOf = Date.parse(sleeve?.quotes?.[0]?.asOf || sleeve?.updatedAt || "");
  const chosenQuotes = (existingSleeves.length && Number.isFinite(existingAsOf) && (!Number.isFinite(fileAsOf) || existingAsOf >= fileAsOf))
    ? existingSleeves
    : (Array.isArray(sleeve?.quotes) ? sleeve.quotes : []);
  if (chosenQuotes.length) {
    const slimSleeves = chosenQuotes.map(slimSleeveQuoteRow);
    slimSnapshot.us = { ...slimSnapshot.us, sleeveQuotes: slimSleeves };
    console.log(`底仓 ETF 行情已并入小程序：${slimSleeves.map((item) => `${item.symbol} $${Number(item.price).toFixed(2)}`).join(" · ")}`);
  }
} catch (error) {
  if (Array.isArray(slimSnapshot.us?.sleeveQuotes) && slimSnapshot.us.sleeveQuotes.length) {
    slimSnapshot.us = { ...slimSnapshot.us, sleeveQuotes: slimSnapshot.us.sleeveQuotes.map(slimSleeveQuoteRow) };
  } else {
    console.warn(`底仓 ETF 行情未同步：${error.message}`);
  }
}

await mkdir(path.dirname(outputPath), { recursive: true });
await mkdir(path.join(root, "miniprogram", "data", "shards"), { recursive: true });
await writeFile(
  path.join(root, "data", "live-snapshot-mini.json"),
  `${JSON.stringify(slimSnapshot)}\n`,
);
await writeFile(
  outputPath,
  `// Generated by scripts/sync-miniprogram-data.mjs. Do not edit manually.\nmodule.exports = ${JSON.stringify(slimSnapshot)};\n`,
);
await writeFile(
  homeBootPath,
  `// Generated by scripts/sync-miniprogram-data.mjs. Do not edit manually.\nmodule.exports = ${JSON.stringify(buildHomeBootPayload(slimSnapshot))};\n`,
);
const { shardJsFiles } = buildMiniShards(slimSnapshot);
const shardSizes = [];
for (const [relPath, jsText] of Object.entries(shardJsFiles)) {
  await writeFile(path.join(root, relPath), jsText);
  shardSizes.push(`${path.basename(relPath, ".js")}:${(Buffer.byteLength(jsText, "utf8") / 1024).toFixed(1)}KB`);
}
const searchIndexJsText = buildEnhancedSearchIndexJs(slimSnapshot);
await writeFile(path.join(root, "miniprogram", "data", "search-index.js"), searchIndexJsText);

try {
  const evidencePath = path.join(root, "data", "strategy-evidence.json");
  const evidenceOut = path.join(root, "miniprogram", "data", "strategy-evidence.js");
  const evidence = JSON.parse(await readFile(evidencePath, "utf8"));
  let existingEvidence = null;
  try { existingEvidence = require(evidenceOut); } catch {}
  const existingTs = Date.parse(existingEvidence?.updatedAt || "");
  const fileTs = Date.parse(evidence?.updatedAt || "");
  if (!Number.isFinite(existingTs) || (Number.isFinite(fileTs) && fileTs >= existingTs)) {
    await writeFile(
      evidenceOut,
      `// Generated by scripts/sync-miniprogram-data.mjs from data/strategy-evidence.json.\nmodule.exports = ${JSON.stringify(evidence)};\n`,
    );
    console.log(`策略证据已同步到小程序：${evidence.updatedAt}`);
  } else {
    console.log(`策略证据保留更新版本：${existingEvidence.updatedAt}（跳过旧文件 ${evidence.updatedAt}）`);
  }
} catch (error) {
  console.warn(`策略证据未同步（可先 npm run build:evidence）：${error.message}`);
}

const digest = await writeDailyDigest(slimSnapshot);
const bytes = Buffer.byteLength(JSON.stringify(slimSnapshot), "utf8");
const aShareHistoryMin = Math.min(...(slimSnapshot.aShare?.quotes || []).map((q) => q.history?.length || 0));
const hkHistoryCount = slimSnapshot.hk?.history?.length || 0;
console.log(`小程序离线快照已同步：${slimSnapshot.updatedAt}（约 ${Math.round(bytes / 1024)} KB，A股日线≥${aShareHistoryMin}日、港股历史${hkHistoryCount}只，全量不抽稀）`);
console.log(`小程序分片体积：${shardSizes.join(" · ")}`);
console.log(`今日答案摘要已同步：港${digest.markets.hk.length} / 美${digest.markets.us.length} / A${digest.markets.a.length} / 金${digest.markets.gold.length} / 机构${digest.markets.guru.length} 问`);
