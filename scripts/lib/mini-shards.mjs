// Deterministic builder for per-market Mini Program data shards and lightweight search index.
// Kept 1:1 identical between aurum-engine (api/cron-refresh.js) and aurumer (scripts/sync-miniprogram-data.mjs).

const US_ZH_NAMES = {
  NVDA: "英伟达", MSFT: "微软", AAPL: "苹果", GOOGL: "谷歌", AMZN: "亚马逊",
  META: "Meta", TSLA: "特斯拉", AMD: "超威半导体", AVGO: "博通", PLTR: "Palantir",
  SMCI: "超微电脑", ARM: "Arm", TSM: "台积电", ASML: "阿斯麦", COIN: "Coinbase",
  MSTR: "Strategy", CRWD: "CrowdStrike", NOW: "ServiceNow", V: "Visa", MA: "万事达",
  NFLX: "奈飞", ORCL: "甲骨文", CRM: "Salesforce", SNOW: "Snowflake", SHOP: "Shopify",
  UBER: "优步", JPM: "摩根大通", "BRK.B": "伯克希尔", LLY: "礼来", COST: "开市客",
  VOO: "标普500 ETF", QQQ: "纳指100 ETF", SCHD: "美股红利 ETF",
  JEPQ: "纳指高息 ETF", O: "月月收租股", SGOV: "美元短债 ETF",
};

const SEARCH_ALIASES = {
  "600036": "招行 zsyh zhaohang",
  "601398": "工行 宇宙行 gsyh gonghang",
  "601939": "建行 jsyh jianhang",
  "601288": "农行 nyyh nonghang",
  "601988": "中行 zgyh",
  "601328": "交行 jtyh jiaohang",
  "601166": "兴业 xyyh",
  "600000": "浦发 pfyh",
  "600900": "长电 水电 cjdl changjiangdianli",
  "601088": "神华 煤炭 zgsh shenhua",
  "600938": "海油 中海油 zghy haiyou",
  "600941": "移动 中移动 zgyd yidong",
  "601857": "中石油 石油 zgsy",
  "600028": "中石化 石化 zgshh",
  "000651": "格力 空调 gldq geli",
  "000333": "美的 家电 mdjt meidi",
  "600585": "海螺 水泥 hlsn hailuo",
  "600019": "宝钢 钢铁 bggf baogang",
  "600011": "华能 火电 hngj huaneng",
  "601006": "大秦 运煤 dqtl daqin",
  "600377": "宁沪 高速 nhgs ninghu",
  "515180": "红利etf 中证红利 etf hletf",
  "06800": "晶存 晶存科技 存储 jckj jingcun",
  "02437": "坦博尔 羽绒服 tbe tanboer",
  "07682": "保济 保济元和 bjyh baoji",
  "00977": "酷芯微 合肥酷芯 kxw",
  "03364": "袁记 袁记云饺 yjsp yuanji",
  "03707": "贝斯特 bst",
  "03275": "微亿智造 wyzz",
  VOO: "标普500 etf 标普 bp500",
  QQQ: "纳指100 纳斯达克 etf nz100",
  SCHD: "美股红利 高股息 etf mghl",
  JEPQ: "纳指高息 备兑 高息 月息 etf jepq",
  O: "月月收租 房产信托 收租 reits",
  SGOV: "短债 美债 现金管理 美元短债",
  GOOGL: "google 谷歌 alphabet gg guge",
  META: "facebook fb 脸书 ls",
  AAPL: "iphone 苹果 pg pingguo",
  MSFT: "microsoft 微软 wr weiruan",
  NVDA: "nvidia 英伟达 老黄 ywd ywda",
  AMZN: "amazon 亚马逊 ymx",
  TSLA: "tesla 特斯拉 马斯克 tsl",
  TSM: "tsmc 台积电 tjd",
  AVGO: "博通 bt broadcom",
  AMD: "超威 苏妈",
  ASML: "阿斯麦 光刻机 asm",
  NFLX: "奈飞 网飞 nf",
  "BRK.B": "伯克希尔 巴菲特 bkxe bft",
  JPM: "摩根大通 小摩 mgdt",
  LLY: "礼来 减肥药 ll",
  COST: "开市客 好市多 ksk",
  buffett: "巴菲特 股神 bft",
  munger: "芒格 mg",
  lilu: "李录 喜马拉雅 ll",
  ackman: "阿克曼 akm",
  dalio: "达利欧 桥水 dlo qs",
  druckenmiller: "德鲁肯米勒 dlkml",
  wood: "木头姐 方舟 ark mtj",
  burry: "大空头 伯里 dkt",
  track: "黄金 沪金 上海金 国际金 hj shj",
};

const MARKET_TAG = { hk: "港股", us: "美股", a: "A股", gold: "黄金", guru: "名人" };
const SERIES_FLOAT_KEYS = new Set(["klines", "weekKlines", "history", "series"]);
const ROUND3_SCALAR_KEYS = new Set(["weight", "freeCashFlow"]);
const KEEP_NULL_KEYS = new Set([
  "putCall",
  "pe",
  "grossMargin",
  "operatingCashFlow",
  "capitalExpenditure",
  "capitalExpenditures",
  "freeCashFlow",
  "freeCashFlowMargin",
  "cashConversion",
]);

export function cleanHkName(value) {
  if (typeof value !== "string") return value;
  return value
    .replace(/[\u00A0\u3000]/g, " ")
    .replace(/([（(])\s+/g, "$1")
    .replace(/\s+([）)])/g, "$1")
    .replace(/([\u4e00-\u9fff])\s+（/g, "$1（")
    .replace(/）\s+([\u4e00-\u9fff])/g, "）$1")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function round3(num) {
  if (typeof num !== "number" || !Number.isFinite(num) || Number.isInteger(num)) return num;
  return Math.round(num * 1000) / 1000;
}

export function optimizeShardPayload(value, { inSeries = false, keyName = "" } = {}) {
  if (typeof value === "number") {
    if (!Number.isFinite(value) || Number.isInteger(value)) return value;
    if (inSeries || ROUND3_SCALAR_KEYS.has(keyName)) return round3(value);
    const frac = String(value).split(".")[1];
    if (frac && frac.length >= 6) return round3(value);
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => optimizeShardPayload(item, { inSeries, keyName }));
  }
  if (value && typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (v === undefined) continue;
      if (v === null) {
        if (KEEP_NULL_KEYS.has(k)) out[k] = null;
        continue;
      }
      const nextInSeries = inSeries || SERIES_FLOAT_KEYS.has(k);
      out[k] = optimizeShardPayload(v, { inSeries: nextInSeries, keyName: k });
    }
    return out;
  }
  return value;
}

function cleanHkEntryNames(entry, { trimDateValidation = false, trimHistoryMeta = false } = {}) {
  if (!entry || typeof entry !== "object") return entry;
  const next = { ...entry };
  for (const field of ["name", "shortName", "fullName"]) {
    if (typeof next[field] === "string") {
      next[field] = cleanHkName(next[field]);
    }
  }
  if (trimDateValidation && next.dateValidation && typeof next.dateValidation === "object") {
    const { fields: _dropFields, ...slimDv } = next.dateValidation;
    next.dateValidation = slimDv;
  }
  if (trimHistoryMeta) {
    delete next.snapshotUpdatedAt;
    delete next.actionsFresh;
  }
  return next;
}

function cleanHkShard(rawHk) {
  const src = rawHk && typeof rawHk === "object" ? rawHk : { listings: [], history: [] };
  const next = { ...src };
  if (Array.isArray(src.listings)) {
    next.listings = src.listings.map((item) => cleanHkEntryNames(item, { trimDateValidation: true }));
  }
  if (Array.isArray(src.history)) {
    next.history = src.history.map((item) => cleanHkEntryNames(item, { trimHistoryMeta: true }));
  }
  if (src.pipeline && typeof src.pipeline === "object" && Array.isArray(src.pipeline.items)) {
    next.pipeline = {
      ...src.pipeline,
      items: src.pipeline.items.map((item) => cleanHkEntryNames(item)),
    };
  }
  return next;
}

function slimGoldShard(rawGold) {
  const src = rawGold && typeof rawGold === "object" ? rawGold : { quotes: {} };
  if (!src.historyMeta?.domestic || !("requests" in src.historyMeta.domestic)) return src;
  const { requests: _dropReq, ...slimDomMeta } = src.historyMeta.domestic;
  return {
    ...src,
    historyMeta: {
      ...src.historyMeta,
      domestic: slimDomMeta,
    },
  };
}

function asModule(payload) {
  return `// Generated by scripts/sync-miniprogram-data.mjs. Do not edit manually.\nmodule.exports = ${JSON.stringify(payload)};\n`;
}

export function buildMiniShards(sanitized) {
  const usStocks = Array.isArray(sanitized?.us?.stocks) ? sanitized.us.stocks : [];
  const aQuotes = Array.isArray(sanitized?.aShare?.quotes) ? sanitized.aShare.quotes : [];
  const investors = Array.isArray(sanitized?.investors) ? sanitized.investors : [];
  const hkListings = Array.isArray(sanitized?.hk?.listings) ? sanitized.hk.listings : [];
  const hasGold = Boolean(sanitized?.gold?.quotes?.international && sanitized?.gold?.quotes?.domestic);

  const meta = {
    status: sanitized?.status || "live",
    updatedAt: sanitized?.updatedAt || "",
    revisionAt: sanitized?.revisionAt || sanitized?.updatedAt || "",
    sources: sanitized?.sources || [],
    actionsFresh: sanitized?.actionsFresh !== false,
    ...(sanitized?.actionFreshness ? { actionFreshness: sanitized.actionFreshness } : {}),
    ...(sanitized?.actionDegradeReason ? { actionDegradeReason: sanitized.actionDegradeReason } : {}),
    shardCounts: {
      us: usStocks.length,
      aShare: aQuotes.length,
      investors: investors.length,
      hk: hkListings.length,
      gold: hasGold,
    },
  };
  const hk = optimizeShardPayload({ hk: cleanHkShard(sanitized?.hk) });
  const us = optimizeShardPayload({
    us: sanitized?.us || { stocks: [], fundamentals: [] },
    ...(sanitized?.globalMarkets ? { globalMarkets: sanitized.globalMarkets } : {}),
  });
  const a = optimizeShardPayload({ aShare: sanitized?.aShare || { quotes: [], fundamentals: [], funds: [] } });
  const gold = optimizeShardPayload({ gold: slimGoldShard(sanitized?.gold) });
  const guruRaw = {
    investors,
    ...(sanitized?.guruQuotes && Object.keys(sanitized.guruQuotes).length ? { guruQuotes: sanitized.guruQuotes } : {}),
  };
  const guru = optimizeShardPayload(guruRaw);

  const shards = { meta, hk, us, a, gold, guru };
  const shardJsFiles = {};
  for (const [name, obj] of Object.entries(shards)) {
    shardJsFiles[`miniprogram/data/shards/${name}.js`] = asModule(obj);
  }
  return { shards, shardJsFiles };
}

export function buildPrebakedSearchIndex(sanitized) {
  const rows = [];
  const seen = new Set();
  const pushRow = (market, id, name, code, figure, holdingNames = []) => {
    if (!id || !name) return;
    const normId = market === "a"
      ? String(id).replace(/\.(SH|SZ)$/i, "").toUpperCase()
      : (market === "hk" ? String(id).replace(/\.HK$/i, "").toUpperCase() : String(id));
    const key = `${market}:${normId}`;
    if (seen.has(key)) return;
    seen.add(key);
    const alias = SEARCH_ALIASES[normId.toUpperCase()] || SEARCH_ALIASES[normId] || "";
    const hasHoldings = Array.isArray(holdingNames) && holdingNames.length > 0;
    const holdingHay = hasHoldings ? holdingNames.map((h) => h.hay).join(" ") : "";
    const row = {
      key,
      market,
      marketTag: MARKET_TAG[market] || "资料",
      id: market === "a" || market === "hk" ? normId : String(id),
      name: String(name),
      code: String(code || ""),
      figure: String(figure || ""),
      haystack: `${name} ${code || ""} ${alias}${holdingHay ? ` ${holdingHay}` : ""} ${MARKET_TAG[market] || ""}`.replace(/\s+/g, " ").trim().toLowerCase(),
    };
    if (hasHoldings) {
      row.holdingNames = holdingNames;
      row.primaryHay = `${name} ${code || ""} ${alias}`.replace(/\s+/g, " ").trim().toLowerCase();
    }
    rows.push(row);
  };

  for (const s of (sanitized?.us?.stocks || [])) {
    if (!s || !s.symbol) continue;
    const zh = US_ZH_NAMES[s.symbol] || s.name || s.symbol;
    const fig = Number.isFinite(Number(s.price)) ? `$${Number(s.price).toFixed(2)}` : "";
    pushRow("us", s.symbol, zh, s.symbol, fig);
  }
  for (const q of (sanitized?.us?.sleeveQuotes || [])) {
    if (!q || !q.symbol) continue;
    const zh = US_ZH_NAMES[q.symbol] || q.name || q.symbol;
    const fig = Number.isFinite(Number(q.price)) ? `$${Number(q.price).toFixed(2)}` : "";
    pushRow("us", q.symbol, zh, q.symbol, fig);
  }
  for (const q of (sanitized?.aShare?.quotes || [])) {
    if (!q || !q.code) continue;
    const norm = String(q.code).replace(/\.(SH|SZ)$/i, "");
    const code = /\.(SH|SZ)$/i.test(q.code) ? q.code : (/^6|^5/.test(norm) ? `${norm}.SH` : `${norm}.SZ`);
    const fig = Number.isFinite(Number(q.currentPrice)) ? `¥${Number(q.currentPrice).toFixed(2)}` : "";
    pushRow("a", norm, q.name || norm, code, fig);
  }
  for (const f of (sanitized?.aShare?.funds || [])) {
    if (!f || !f.code) continue;
    const norm = String(f.code).replace(/\.(SH|SZ)$/i, "");
    const code = /\.(SH|SZ)$/i.test(f.code) ? f.code : `${norm}.SH`;
    const fig = Number.isFinite(Number(f.currentPrice)) ? `¥${Number(f.currentPrice).toFixed(3)}` : "";
    pushRow("a", norm, f.name || "中证红利ETF", code, fig);
  }
  for (const l of (sanitized?.hk?.listings || [])) {
    if (!l || l.withdrawn) continue;
    const rawId = String(l.rawCode || l.code || l.id || "").replace(/\.HK$/i, "");
    if (!rawId) continue;
    const code = /\.HK$/i.test(String(l.code || "")) ? l.code : `${rawId}.HK`;
    const badge = (l.publicAnswer && l.publicAnswer.verdict) || "招股资料";
    pushRow("hk", rawId, cleanHkName(l.name || rawId), code, badge);
  }
  for (const h of (sanitized?.hk?.history || [])) {
    if (!h) continue;
    const rawId = String(h.stockCode || h.code || h.id || "").replace(/\.HK$/i, "");
    if (!rawId) continue;
    const code = /\.HK$/i.test(String(h.code || "")) ? h.code : `${rawId}.HK`;
    const fd = Number(h.historicalReview?.firstDayChange);
    const badge = Number.isFinite(fd) ? `首日 ${fd >= 0 ? "+" : ""}${fd.toFixed(1)}%` : "已上市";
    pushRow("hk", rawId, cleanHkName(h.name || rawId), code, badge);
  }
  for (const inv of (sanitized?.investors || [])) {
    if (!inv || !inv.id) continue;
    const holdingNames = Array.isArray(inv.holdings)
      ? inv.holdings.slice(0, 10).map((hd) => ({
          short: String(hd.shortName || hd.ticker || "").trim(),
          hay: `${hd.shortName || ""} ${hd.ticker || ""} ${hd.name || ""}`.toLowerCase(),
        })).filter((hd) => hd.short)
      : [];
    const org = (inv.profile && inv.profile.org) || inv.institution || "";
    const fig = inv.reportDate ? String(inv.reportDate).slice(0, 10) : "";
    pushRow("guru", inv.id, inv.cnName || inv.name || inv.id, org, fig, holdingNames);
  }
  const domGold = Number(sanitized?.gold?.quotes?.domestic?.price);
  pushRow("gold", "track", "黄金历史走势", "黄金", Number.isFinite(domGold) ? `¥${domGold.toFixed(0)}/克` : "黄金");
  pushRow("gold", "plan", "历史区间对照", "观察区", "金价区间");

  const payload = { updatedAt: sanitized?.updatedAt || "", rows };
  return { payload, jsText: asModule(payload) };
}
