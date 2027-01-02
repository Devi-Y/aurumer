const { loadSnapshot, snapshotVersionKey, peekBundledUpdatedAt, peekBootSummary } = require("../../data/store");
let homeBoot = null;
try { homeBoot = require("../../data/home-boot"); } catch (_) { homeBoot = null; }
const { getDisplayMode, toggleLargeMode } = require("../../utils/display-mode");
const { track, trackHomeVisit } = require("../../utils/analytics");
const { FOOTER_DISCLAIMER } = require("../../utils/disclaimer");
const { allItems, usPoolItems, usSleeveItems } = require("../../utils/answers");
const { prewarmSectionMarket } = require("../../utils/section-prewarm");
const OFFERS = require("../../config/offers");
const SERVICE_LINKS = require("../../config/services");
const { asOfText } = require("../../utils/dates");
const { openPage } = require("../../utils/nav");
const { setDetailSeed } = require("../../utils/nav-seed");
const { setDataIfChanged } = require("../../utils/set-data");
const { listSearchHistory, recordSearchHistory, clearSearchHistory } = require("../../utils/footprints");
const { sampleSeries } = require("../../utils/sparkline");
const { searchIconSvg, cleanSparkSvg, ipoTrackSvg, brandCrestSvg, meUiIcons } = require("../../utils/svg-charts");

const SERVICES = SERVICE_LINKS.filter((entry) => OFFERS.some((offer) =>
  entry.offerIds.includes(offer.id) && (offer.copy || offer.image || offer.pending)));

const MARKET_TAG = {
  hk: "港股",
  us: "美股",
  a: "A股",
  gold: "黄金",
  guru: "名人",
  "guru-stock": "重仓",
};

const GURU_STOCK_SEARCH_ENTRIES = [
  { id: "0700.HK", name: "腾讯控股", code: "0700.HK", market: "hk", alias: "腾讯 00700 tencent tx txkg" },
  { id: "BABA", name: "阿里巴巴", code: "BABA", market: "us", alias: "阿里 alibaba ali albb" },
  { id: "9988.HK", name: "阿里巴巴-W", code: "9988.HK", market: "hk", alias: "阿里 阿里港股 09988 alibaba ali" },
  { id: "PDD", name: "拼多多", code: "PDD", market: "us", alias: "拼多多 pinduoduo pdd" },
  { id: "MU", name: "美光科技", code: "MU", market: "us", alias: "美光 micron mgkj" },
  { id: "BAC", name: "美国银行", code: "BAC", market: "us", alias: "美银 bank of america mgyh" },
  { id: "300750.SZ", name: "宁德时代", code: "300750.SZ", market: "a", alias: "宁王 宁德 300750 catl ndsd" },
  { id: "2318.HK", name: "中国平安", code: "2318.HK", market: "hk", alias: "平安 平安港股 02318 zgpa pingan" },
  { id: "AXP", name: "美国运通", code: "AXP", market: "us", alias: "运通 amex american express mgyt" },
  { id: "KO", name: "可口可乐", code: "KO", market: "us", alias: "可乐 coca cola kkkl" },
  { id: "600519.SH", name: "贵州茅台", code: "600519.SH", market: "a", alias: "茅台 600519 gzmt maotai" },
  { id: "0981.HK", name: "中芯国际", code: "0981.HK", market: "hk", alias: "中芯 00981 smic zxgj" },
  { id: "3690.HK", name: "美团-W", code: "3690.HK", market: "hk", alias: "美团 03690 meituan mt" },
];

const CORE_ENTRIES = [
  {
    id: "hk",
    market: "hk",
    action: "section",
    icon: "/assets/home/hk.svg",
    title: "港股打新",
    sub: "新股与战绩",
    help: "招股资料和上市首日涨跌",
  },
  {
    id: "us",
    market: "us",
    action: "section",
    icon: "/assets/home/us.svg",
    title: "美股指数",
    sub: "标普纳指七雄",
    help: "宽基指数ETF与核心龙头",
  },
  {
    id: "a",
    market: "a",
    action: "section",
    icon: "/assets/home/a.svg",
    title: "A股收息",
    sub: "稳分红高息",
    help: "分红稳定性和历史股息率",
  },
  {
    id: "gold",
    market: "gold",
    action: "section",
    icon: "/assets/home/gold.svg",
    title: "黄金投资",
    sub: "沪金与国际金",
    help: "金价·历史走势·折算价差",
  },
  {
    id: "guru",
    market: "guru",
    action: "section",
    icon: "/assets/home/guru.svg",
    title: "名人持仓",
    sub: "15家大佬重仓",
    help: "持仓·动向·长期策略",
  },
];

const UNIFIED_ICON_BG = "linear-gradient(145deg, #f2f5fa 0%, #faf8f3 100%)";
const ICON_BG_MAP = {
  hk: UNIFIED_ICON_BG,
  us: UNIFIED_ICON_BG,
  a: UNIFIED_ICON_BG,
  gold: UNIFIED_ICON_BG,
  guru: UNIFIED_ICON_BG,
  "global-accounts": UNIFIED_ICON_BG,
  "a-open": UNIFIED_ICON_BG,
  "global-access": UNIFIED_ICON_BG,
  "paid-group": "linear-gradient(145deg, #fbf3e3 0%, #f5e6ca 100%)",
};

const GRID_ENTRIES = [
  ...CORE_ENTRIES.map((item) => ({ ...item, iconBg: ICON_BG_MAP[item.id] || ICON_BG_MAP.hk })),
  ...SERVICES.map((item) => ({ ...item, action: "page", iconBg: ICON_BG_MAP[item.id] || ICON_BG_MAP["global-accounts"] })),
];

const DEFAULT_HOT_CHIPS = [
  { name: "英伟达", q: "NVDA", market: "us", id: "NVDA" },
  { name: "长江电力", q: "600900", market: "a", id: "600900" },
  { name: "巴菲特", q: "巴菲特", market: "guru", id: "buffett" },
  { name: "苹果", q: "AAPL", market: "us", id: "AAPL" },
  { name: "招商银行", q: "600036", market: "a", id: "600036" },
  { name: "上海金", q: "上海金", market: "gold", id: "track" },
];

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
  "515180": "红利etf 中证红利 易方达红利 etf hletf",
  "512890": "红利低波 红利低波etf 低波红利 华泰柏瑞红利低波 etf hldb",
  "510880": "上证红利 上证红利etf 红利etf 华泰柏瑞红利 etf szhl",
  "06800": "晶存 晶存科技 存储 jckj jingcun",
  "02437": "坦博尔 羽绒服 tbe tanboer",
  "07682": "保济 保济元和 bjyh baoji",
  "00977": "酷芯微 合肥酷芯 kxw",
  "03364": "袁记 袁记云饺 yjsp yuanji",
  "03707": "贝斯特 bst",
  "03275": "微亿智造 wyzz",
  SPX: "spx 标普500 标普 标普500指数 美股大盘 s&p500 bp500",
  IXIC: "ixic 纳斯达克 纳指 纳斯达克综合 纳斯达克100 ndx nz",
  DJI: "dji 道琼斯 道指 道琼斯工业 djia dz",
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
  ackman: "阿克曼 潘兴广场 akm",
  dalio: "达利欧 桥水 dlo qs",
  druckenmiller: "德鲁肯米勒 dlkml",
  wood: "木头姐 方舟 ark mtj",
  burry: "大空头 伯里 scion dkt",
  leopold: "利奥波德 阿申布伦纳 situational",
  "value-partners-classic": "value-partners 惠理 惠理价值 hl",
  "fidelity-china-special": "fidelity 富达 富达中国 fd",
  "jpm-china-growth": "jpm 摩根 摩根中国 mg",
  "chinaamc-largecap": "华夏大盘 华夏 王亚伟 hx",
  "fullgoal-tianhui": "富国天惠 富国 朱少醒 fg",
  "xq-herun": "兴全合润 兴全 谢治宇 xq",
  "0700.HK": "腾讯 00700 tencent tx txkg",
  BABA: "阿里 alibaba ali albb",
  "9988.HK": "阿里 阿里港股 09988 alibaba ali",
  PDD: "拼多多 pinduoduo pdd",
  MU: "美光 micron mgkj",
  BAC: "美银 bank of america mgyh",
  "300750.SZ": "宁王 宁德 300750 catl ndsd",
  "2318.HK": "平安 平安港股 02318 zgpa pingan",
  AXP: "运通 amex american express mgyt",
  KO: "可乐 coca cola kkkl",
  "600519.SH": "茅台 600519 gzmt maotai",
  "0981.HK": "中芯 00981 smic zxgj",
  "3690.HK": "美团 03690 meituan mt",
  track: "黄金 沪金 上海金 国际金 au9999 comex hj shj",
};

// 保留纯函数供跨市场走势抽样回归校验（test-historical-reference）
function buildHotPicks(snapshot) {
  const picks = [
    ["us", usPoolItems(snapshot)[0]],
    ["a", allItems(snapshot, "a").find((it) => (it.raw && it.raw.assetType) !== "fund")],
    ["hk", allItems(snapshot, "hk")[0]],
  ].filter(([, it]) => Boolean(it));
  return picks.map(([market, item]) => {
    const raw = item.raw || {};
    const figure = market === "us" && Number.isFinite(Number(raw.price)) ? `$${Number(raw.price).toFixed(2)}`
      : (market === "a" && Number.isFinite(Number(raw.currentPrice)) ? `¥${Number(raw.currentPrice).toFixed(2)}`
        : (market === "hk" && raw.offerPrice ? `HK$${String(raw.offerPrice).replace(/[^\d.-]/g, "")}` : ""));
    const closes = (Array.isArray(raw.history) ? raw.history : []).map((e) => Number(e?.close ?? e)).filter((v) => v > 0).slice(-30);
    const sparkSrc = market === "hk"
      ? ipoTrackSvg({ stepIndex: 0, lockPercent: Number(raw.cornerstonePercent) || 32, width: 180, height: 48 })
      : (closes.length >= 6 ? cleanSparkSvg(sampleSeries(closes, 24), { width: 180, height: 48 }) : "");
    return { key: `${market}:${item.id}`, market, id: item.id, label: item.name, figure, sparkSrc };
  });
}

function normalizeHkCodeForMatch(raw) {
  return String(raw || "")
    .trim()
    .replace(/^hk-(?:history-)?/i, "")
    .replace(/\.HK$/i, "")
    .replace(/^0+/, "")
    .toUpperCase();
}

// 首页五个研究格子的实时小字：只用快照里已有的真实数字，缺数就保留默认文案，不编。
function buildLiveSubs(snapshot) {
  const subs = {};
  if (!snapshot || typeof snapshot !== "object") return subs;
  const nowBj = new Date(Date.now() + 8 * 3600000);
  const todayCn = nowBj.toISOString().slice(0, 10);
  const bjHour = nowBj.getUTCHours();
  const settledHkCodes = new Set();
  for (const h of (snapshot.hk && snapshot.hk.history) || []) {
    if (!h) continue;
    const fd = h.firstDayChange ?? (h.historicalReview && h.historicalReview.firstDayChange);
    if (fd !== null && fd !== undefined && fd !== "" && Number.isFinite(Number(fd))) {
      const codeKey = normalizeHkCodeForMatch(h.stockCode || h.code || h.id);
      if (codeKey) settledHkCodes.add(codeKey);
    }
  }
  const listings = (snapshot.hk && snapshot.hk.listings) || [];
  const openCount = listings.filter((l) => {
    const d = String((l && (l.offerDeadline || l.offerEnd)) || "").slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= todayCn && !(l && l.withdrawn);
  }).length;
  const pendingCount = listings.filter((l) => {
    if (!l || l.withdrawn) return false;
    const codeKey = normalizeHkCodeForMatch(l.rawCode || l.code || l.id);
    if (codeKey && settledHkCodes.has(codeKey)) return false;
    const d = String((l.offerDeadline || l.offerEnd) || "").slice(0, 10);
    const ld = String(l.listingDate || "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ld)) return false;
    const stillPendingDate = ld > todayCn || (ld === todayCn && bjHour < 16);
    return stillPendingDate && (!d || d < todayCn);
  }).length;
  if (openCount) subs.hk = `招股中 ${openCount} 只`;
  else if (pendingCount) subs.hk = `待上市 ${pendingCount} 只`;
  const spx = snapshot.globalMarkets && snapshot.globalMarkets.indices && snapshot.globalMarkets.indices.spx;
  const spxPct = spx ? Number(spx.changePercent) : NaN;
  if (Number.isFinite(spxPct)) subs.us = `标普 ${spxPct >= 0 ? "+" : ""}${spxPct.toFixed(2)}%`;
  const yields = ((snapshot.aShare && snapshot.aShare.quotes) || [])
    .map((q) => Number(q && q.currentDividendYield))
    .filter((v) => Number.isFinite(v) && v > 0 && v < 20);
  if (yields.length >= 5) subs.a = `平均息率 ${(yields.reduce((s, v) => s + v, 0) / yields.length).toFixed(1)}%`;
  const dom = snapshot.gold && snapshot.gold.quotes && snapshot.gold.quotes.domestic;
  const domPrice = dom ? Number(dom.price) : NaN;
  if (Number.isFinite(domPrice) && domPrice > 0) subs.gold = `沪金 ¥${Math.round(domPrice)}/克`;
  const invCount = Array.isArray(snapshot.investors) ? snapshot.investors.length : 0;
  if (invCount >= 6) subs.guru = `${invCount}家大佬持仓`;
  return subs;
}

function entriesWithLiveSubs(snapshot) {
  const subs = buildLiveSubs(snapshot);
  return GRID_ENTRIES.map((entry) => (subs[entry.id] ? { ...entry, sub: subs[entry.id] } : entry));
}

function entriesFromHomeBoot(boot) {
  if (!boot || typeof boot !== "object") return GRID_ENTRIES;
  const subs = { ...(boot.subs || {}) };
  if (Array.isArray(boot.hkDates)) {
    const nowBj = new Date(Date.now() + 8 * 3600000);
    const todayCn = nowBj.toISOString().slice(0, 10);
    const bjHour = nowBj.getUTCHours();
    const openCount = boot.hkDates.filter((pair) => Array.isArray(pair) && /^\d{4}-\d{2}-\d{2}$/.test(pair[0]) && pair[0] >= todayCn).length;
    const pendingCount = boot.hkDates.filter((pair) => {
      if (!Array.isArray(pair) || pair[2]) return false;
      const ld = String(pair[1] || "");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(ld)) return false;
      const stillPendingDate = ld > todayCn || (ld === todayCn && bjHour < 16);
      return stillPendingDate && (!pair[0] || pair[0] < todayCn);
    }).length;
    if (openCount) subs.hk = `招股中 ${openCount} 只`;
    else if (pendingCount) subs.hk = `待上市 ${pendingCount} 只`;
    else delete subs.hk;
  }
  return GRID_ENTRIES.map((entry) => (subs[entry.id] ? { ...entry, sub: subs[entry.id] } : entry));
}

function buildSearchIndex(snapshot) {
  const rows = [];
  const seen = new Set();
  const pushItem = (market, item) => {
    if (!item || !item.id) return;
    if (market === "guru" && item.group === "overlap") return;
    const normId = market === "a"
      ? String(item.id || "").replace(/\.(SH|SZ)$/i, "").toUpperCase()
      : (market === "hk" ? String(item.id || "").replace(/\.HK$/i, "").toUpperCase() : String(item.id || ""));
    const key = `${market}:${normId}`;
    if (seen.has(key)) return;
    seen.add(key);
    const raw = item.raw || {};
    const name = String(item.name || "");
    let code = String(item.code || "");
    if (market === "a" && code && !/\.(SH|SZ)$/i.test(code)) {
      code = /^6|^5/.test(code) ? `${code}.SH` : `${code}.SZ`;
    } else if (market === "guru" && !code && raw.profile && raw.profile.org) {
      code = String(raw.profile.org);
    }
    let figure = "";
    if (market === "us" && Number.isFinite(Number(raw.price))) {
      figure = raw.assetType === "index"
        ? Number(raw.price).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
        : `$${Number(raw.price).toFixed(2)}`;
    } else if (market === "a" && Number.isFinite(Number(raw.currentPrice))) {
      figure = raw.assetType === "fund" ? `¥${Number(raw.currentPrice).toFixed(3)}` : `¥${Number(raw.currentPrice).toFixed(2)}`;
    } else if (market === "hk" && item.badge) figure = String(item.badge);
    else if (market === "guru" && raw.reportDate) figure = String(raw.reportDate).slice(0, 10);
    else if (market === "guru-stock" && Number.isFinite(Number(raw.price))) {
      const pfx = raw.currencyPrefix || (raw.currency === "HKD" || raw.market === "hk" ? "HK$" : (raw.currency === "CNY" || raw.market === "a" ? "¥" : "$"));
      figure = `${pfx}${Number(raw.price).toFixed(2)}`;
    }
    const alias = SEARCH_ALIASES[normId]
      || SEARCH_ALIASES[normId.toLowerCase()]
      || SEARCH_ALIASES[normId.toUpperCase()]
      || "";
    const holdingNames = market === "guru" && Array.isArray(raw.holdings)
      ? raw.holdings.slice(0, 10).map((h) => ({
          short: String(h.shortName || h.ticker || "").trim(),
          hay: `${h.shortName || ""} ${h.ticker || ""} ${h.name || ""}`.toLowerCase(),
        })).filter((h) => h.short)
      : [];
    const holdingHay = holdingNames.map((h) => h.hay).join(" ");
    rows.push({
      key,
      market,
      marketTag: MARKET_TAG[market] || "资料",
      id: market === "a" ? normId : item.id,
      name,
      code,
      figure,
      holdingNames,
      primaryHay: `${name} ${code} ${alias}`.toLowerCase(),
      haystack: `${name} ${code} ${alias} ${holdingHay} ${MARKET_TAG[market] || ""}`.toLowerCase(),
    });
  };
  for (const item of usPoolItems(snapshot)) pushItem("us", item);
  for (const item of usSleeveItems(snapshot)) pushItem("us", item);
  const gmIndices = (snapshot && snapshot.globalMarkets && snapshot.globalMarkets.indices) || {};
  for (const [idxKey, idxName] of [["spx", "标普500指数"], ["ixic", "纳斯达克综合指数"], ["dji", "道琼斯工业指数"]]) {
    const idxObj = gmIndices[idxKey];
    if (idxObj && Number.isFinite(Number(idxObj.price))) {
      const upper = idxKey.toUpperCase();
      pushItem("us", { id: upper, name: idxName, code: upper, raw: { ...idxObj, assetType: "index" } });
    }
  }
  for (const market of ["a", "hk", "guru", "gold"]) {
    for (const item of allItems(snapshot, market)) pushItem(market, item);
  }
  for (const fund of (snapshot && snapshot.aShare && snapshot.aShare.funds) || []) {
    if (fund && fund.code) {
      const cleanCode = String(fund.code).replace(/\.(SH|SZ)$/i, "");
      pushItem("a", {
        id: cleanCode,
        name: fund.name || fund.shortName || "红利ETF",
        code: fund.code,
        raw: { ...fund, assetType: "fund" },
      });
    }
  }
  for (const quote of (snapshot && snapshot.aShare && snapshot.aShare.quotes) || []) {
    if (quote && quote.code && quote.name) {
      pushItem("a", { id: quote.code, name: quote.name, code: quote.code, raw: quote });
    }
  }
  const gqMap = (snapshot && snapshot.guruQuotes) || {};
  for (const [sym, q] of Object.entries(gqMap)) {
    if (!q || !sym) continue;
    const gId = String(q.symbol || sym).trim().toUpperCase();
    pushItem("guru-stock", {
      id: gId,
      name: q.name || q.shortName || gId,
      code: gId,
      raw: q,
    });
  }
  return rows;
}

function enrichPrebakedSearchRows(prebakedRows, snapshot) {
  const seen = new Set();
  const out = [];
  const isLazy = Boolean(snapshot && snapshot.__isLazySharded);
  const loadedShards = Array.isArray(snapshot && snapshot.__loadedShardNames) ? snapshot.__loadedShardNames : [];
  const canReadUs = Boolean(snapshot && (!isLazy || loadedShards.includes("us")));
  const canReadGuru = Boolean(snapshot && (!isLazy || loadedShards.includes("guru")));
  for (const row of prebakedRows || []) {
    if (!row || !row.key) continue;
    seen.add(row.key);
    const rawId = String(row.id || "");
    const alias = SEARCH_ALIASES[rawId]
      || SEARCH_ALIASES[rawId.toLowerCase()]
      || SEARCH_ALIASES[rawId.toUpperCase()]
      || "";
    if (alias && !String(row.haystack || "").includes(alias.toLowerCase())) {
      const extra = alias.toLowerCase();
      out.push({
        ...row,
        ...(row.primaryHay ? { primaryHay: `${row.primaryHay} ${extra}`.trim() } : {}),
        haystack: `${row.haystack || ""} ${extra}`.trim(),
      });
    } else {
      out.push(row);
    }
  }
  const addExtra = (market, id, name, code, figure, extraAlias = "") => {
    const normId = market === "a" ? String(id).replace(/\.(SH|SZ)$/i, "").toUpperCase() : String(id);
    const key = `${market}:${normId}`;
    if (seen.has(key)) return;
    seen.add(key);
    const alias = [
      SEARCH_ALIASES[normId] || SEARCH_ALIASES[normId.toLowerCase()] || SEARCH_ALIASES[normId.toUpperCase()] || "",
      extraAlias,
    ].filter(Boolean).join(" ");
    const primaryHay = `${name} ${code} ${alias}`.toLowerCase();
    out.push({
      key,
      market,
      marketTag: MARKET_TAG[market] || "资料",
      id: normId,
      name,
      code,
      figure,
      holdingNames: [],
      primaryHay,
      haystack: `${primaryHay} ${MARKET_TAG[market] || ""}`.toLowerCase(),
    });
  };
  for (const [sym, nm] of [["SPX", "标普500指数"], ["IXIC", "纳斯达克综合指数"], ["DJI", "道琼斯工业指数"]]) {
    const idx = canReadUs ? snapshot?.globalMarkets?.indices?.[sym.toLowerCase()] : null;
    const fig = idx && Number.isFinite(Number(idx.price))
      ? Number(idx.price).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      : "";
    addExtra("us", sym, nm, sym, fig);
  }
  for (const [code, nm] of [["515180.SH", "易方达中证红利ETF"], ["512890.SH", "华泰柏瑞中证红利低波ETF"], ["510880.SH", "华泰柏瑞上证红利ETF"]]) {
    addExtra("a", code.slice(0, 6), nm, code, "");
  }
  const liveGq = canReadGuru ? ((snapshot && snapshot.guruQuotes) || {}) : {};
  for (const entry of GURU_STOCK_SEARCH_ENTRIES) {
    const q = liveGq[entry.id];
    const fig = q && Number.isFinite(Number(q.price))
      ? `${q.currency === "HKD" || entry.market === "hk" ? "HK$" : (q.currency === "CNY" || entry.market === "a" ? "¥" : "$")}${Number(q.price).toFixed(2)}`
      : "";
    addExtra("guru-stock", entry.id, (q && q.name) || entry.name, entry.code, fig, entry.alias);
  }
  for (const [sym, q] of Object.entries(liveGq)) {
    if (!q || !sym) continue;
    const gId = String(q.symbol || sym).trim().toUpperCase();
    const fig = Number.isFinite(Number(q.price))
      ? `${q.currency === "HKD" || q.market === "hk" ? "HK$" : (q.currency === "CNY" || q.market === "a" ? "¥" : "$")}${Number(q.price).toFixed(2)}`
      : "";
    addExtra("guru-stock", gId, q.name || q.shortName || gId, gId, fig);
  }
  return out;
}

const ICONS = meUiIcons();

Page({
  data: {
    displayMode: "simple",
    entries: entriesFromHomeBoot((typeof peekBootSummary === "function" && peekBootSummary()) || homeBoot),
    navTopPx: 48,
    navHeightPx: 32,
    navRightPadPx: 98,
    brandCrestSrc: brandCrestSvg(),
    homePeaksHeroSrc: ICONS.homePeaksHero,
    searchIconSrc: searchIconSvg("#133A63"),
    peaksWatermarkSrc: ICONS.peaksWatermark,
    navIcons: {
      homeOn: ICONS.navHomeOn,
      meOff: ICONS.navMeOff,
    },
    favCount: 0,
    searchFocused: false,
    quickChips: DEFAULT_HOT_CHIPS,
    chipsFromHistory: false,
    searchQuery: "",
    searchResults: [],
    dataAsOf: "",
    footerDisclaimer: FOOTER_DISCLAIMER.replace(/。$/, ""),
  },
  onLoad() {
    trackHomeVisit();
    this._snapshot = null;
    this._searchIndex = null;
    this._dataKey = "";
    this._skipFirstShow = true;
    const hist = listSearchHistory();
    const bootSummary = (typeof peekBootSummary === "function" && peekBootSummary()) || homeBoot;
    const bundledUpdated = peekBundledUpdatedAt();
    const initPatch = {
      displayMode: getDisplayMode(),
      chipsFromHistory: hist.length > 0,
      quickChips: hist.length > 0 ? hist : DEFAULT_HOT_CHIPS,
    };
    if (bootSummary && bootSummary !== homeBoot) {
      initPatch.entries = entriesFromHomeBoot(bootSummary);
    }
    if (bundledUpdated) {
      initPatch.dataAsOf = asOfText(bundledUpdated, "aging");
    }
    try {
      if (typeof wx !== "undefined" && typeof wx.getMenuButtonBoundingClientRect === "function") {
        const rect = wx.getMenuButtonBoundingClientRect();
        const win = wx.getWindowInfo ? wx.getWindowInfo() : (wx.getSystemInfoSync ? wx.getSystemInfoSync() : null);
        if (rect && rect.top > 0) {
          const winW = (win && win.windowWidth) || 375;
          initPatch.navTopPx = Math.round(rect.top);
          initPatch.navHeightPx = Math.max(30, Math.round(rect.height || 32));
          initPatch.navRightPadPx = Math.max(94, Math.round(winW - rect.left + 12));
        }
      }
    } catch (_) {}
    setDataIfChanged(this, initPatch);
    if (typeof wx !== "undefined" && wx && typeof wx.canIUse === "function" && typeof setTimeout === "function") {
      setTimeout(() => {
        this.refreshAnswers(undefined, false, true);
      }, 350);
    } else {
      this.refreshAnswers(undefined, false, true);
    }
  },
  onUnload() {
    if (this._searchDebounceTimer && typeof clearTimeout === "function") {
      clearTimeout(this._searchDebounceTimer);
      this._searchDebounceTimer = null;
    }
    if (this._missTimer && typeof clearTimeout === "function") {
      clearTimeout(this._missTimer);
      this._missTimer = null;
    }
  },
  onShow() {
    if (this._skipFirstShow) {
      this._skipFirstShow = false;
      return;
    }
    this.syncQuickState();
  },
  syncQuickState() {
    const hist = listSearchHistory();
    setDataIfChanged(this, {
      displayMode: getDisplayMode(),
      chipsFromHistory: hist.length > 0,
      quickChips: hist.length > 0 ? hist : DEFAULT_HOT_CHIPS,
    });
  },
  toggleFontMode() {
    const nextMode = toggleLargeMode();
    this.setData({ displayMode: nextMode });
    track("mode_switch", { mode: nextMode, from: "home_bar" });
    if (typeof wx !== "undefined" && wx && typeof wx.showToast === "function") {
      wx.showToast({ title: nextMode === "large" ? "已开启长辈大字" : "已恢复标准字号", icon: "none" });
    }
  },
  onPullDownRefresh() {
    this.refreshAnswers(() => wx.stopPullDownRefresh(), true, false);
  },
  refreshAnswers(done, force = false, bootOnly = false) {
    loadSnapshot(
      (data, source, meta = {}) => {
        const kind = meta.kind || "aging";
        const dataKey = snapshotVersionKey(data, "");
        const nextAsOf = asOfText(data.updatedAt, kind);
        this._snapshot = data;
        const patch = {};
        if (nextAsOf !== this.data.dataAsOf) patch.dataAsOf = nextAsOf;
        // 若当前是随包懒分片快照且 homeBoot 已精确给出五市场副标题，避免在首页强行触发五市场分片解析；
        // 仅当云端返回了比 homeBoot 更新的完整快照（或缺少 homeBoot）时才重算九宫格副标题。
        const activeBoot = (data && data.__boot) || homeBoot;
        const sameAsBoot = Boolean(data.__isLazySharded && activeBoot && activeBoot.updatedAt === data.updatedAt);
        if (sameAsBoot && data.__boot && data.__boot !== homeBoot) {
          patch.entries = entriesFromHomeBoot(data.__boot);
        } else if (!sameAsBoot) {
          patch.entries = entriesWithLiveSubs(data);
        }
        if (force || !this._dataKey || dataKey !== this._dataKey) {
          this._dataKey = dataKey;
          this._searchIndex = null;
        }
        if (Object.keys(patch).length) setDataIfChanged(this, patch);
      },
      done,
      { force, bootOnly: Boolean(bootOnly && !force) },
    );
  },
  ensureSearchIndex() {
    if (this._searchIndex) return this._searchIndex;
    if (this._snapshot && !this._snapshot.__isLazySharded) {
      this._searchIndex = buildSearchIndex(this._snapshot);
      return this._searchIndex;
    }
    try {
      const prebaked = require("../../data/search-index");
      if (prebaked && Array.isArray(prebaked.rows) && prebaked.rows.length > 0) {
        // 懒分片快照下即使 boot.json 刷新了 updatedAt，也直接复用预烘焙索引并增量补齐，
        // 绝不因时间戳不同步而在首次聚焦搜索框时同步引爆全部 5 个懒分片（724KB）。
        this._searchIndex = enrichPrebakedSearchRows(prebaked.rows, this._snapshot);
        return this._searchIndex;
      }
    } catch (_) {}
    if (!this._snapshot) {
      loadSnapshot((data) => { this._snapshot = data; });
    }
    if (this._snapshot) {
      this._searchIndex = buildSearchIndex(this._snapshot);
    }
    return this._searchIndex || [];
  },
  onSearchFocus() {
    this.setData({ searchFocused: true });
    if (!this._searchIndex && typeof setTimeout === "function") {
      setTimeout(() => this.ensureSearchIndex(), 16);
    }
  },
  dismissSearchPanel() {
    this.setData({ searchFocused: false });
  },
  runSearch(rawQuery) {
    if (this._missTimer && typeof clearTimeout === "function") {
      clearTimeout(this._missTimer);
      this._missTimer = null;
    }
    const query = String(rawQuery || "").trim();
    if (!query) {
      setDataIfChanged(this, { searchQuery: "", searchResults: [] });
      return [];
    }
    const indexRows = this.ensureSearchIndex();
    const q = query.toLowerCase();
    const matches = indexRows
      .filter((row) => row.haystack.includes(q))
      .sort((a, b) => Number((b.primaryHay || b.haystack).includes(q)) - Number((a.primaryHay || a.haystack).includes(q)))
      .slice(0, 8)
      .map((row) => {
        let figure = row.figure || "";
        if (row.market === "guru" && !(row.primaryHay || row.haystack).includes(q) && Array.isArray(row.holdingNames) && row.holdingNames.length) {
          const hit = row.holdingNames.find((h) => h.hay.includes(q));
          if (hit) figure = `重仓 ${hit.short}`;
        }
        return {
          key: row.key,
          market: row.market,
          marketTag: row.marketTag,
          id: row.id,
          name: row.name,
          code: row.code || "",
          figure,
        };
      });
    setDataIfChanged(this, { searchQuery: query, searchResults: matches, searchFocused: true });
    if (
      matches.length === 0 &&
      query.length >= 2 &&
      this._searchIndex &&
      this._searchIndex.length > 0 &&
      typeof setTimeout === "function"
    ) {
      this._missTimer = setTimeout(() => {
        this._missTimer = null;
        if (this.data.searchQuery === query && this.data.searchResults.length === 0) {
          track("search_miss", { q: query });
        }
      }, 900);
    }
    return matches;
  },
  onSearchInput(event) {
    const val = (event.detail && event.detail.value) || "";
    this._pendingSearchQuery = val;
    if (this._searchDebounceTimer && typeof clearTimeout === "function") {
      clearTimeout(this._searchDebounceTimer);
      this._searchDebounceTimer = null;
    }
    if (!String(val).trim()) {
      this.runSearch("");
      return;
    }
    if (typeof setTimeout === "function") {
      this._searchDebounceTimer = setTimeout(() => {
        this._searchDebounceTimer = null;
        this.runSearch(this._pendingSearchQuery);
      }, 80);
    } else {
      this.runSearch(val);
    }
  },
  onSearchSubmit() {
    if (this._searchDebounceTimer && typeof clearTimeout === "function") {
      clearTimeout(this._searchDebounceTimer);
      this._searchDebounceTimer = null;
    }
    const q = String(this._pendingSearchQuery != null ? this._pendingSearchQuery : this.data.searchQuery || "").trim();
    this._pendingSearchQuery = null;
    if (!q) {
      this.setData({ searchFocused: true });
      return;
    }
    const matches = (q === this.data.searchQuery && this.data.searchResults.length)
      ? this.data.searchResults
      : this.runSearch(q);
    if (matches.length) {
      const top = matches[0];
      recordSearchHistory({ name: top.name, market: top.market, id: top.id });
      track("search_submit", { q: String(q), market: String(top.market), id: String(top.id), title: String(top.name || "") });
      setDetailSeed({ market: top.market, id: top.id, title: top.name, code: top.code, heroFigure: top.figure });
      this.setData({ searchQuery: "", searchResults: [], searchFocused: false });
      openPage(`/pages/detail/index?market=${encodeURIComponent(top.market)}&id=${encodeURIComponent(top.id)}`);
    } else if (String(q).trim().length >= 2) {
      track("search_miss", { q: String(q).trim() });
    }
  },
  tapQuickChip(event) {
    const { market, id, name, q } = event.currentTarget.dataset;
    if (market && id) {
      recordSearchHistory({ name: name || id, market, id });
      track("search_submit", { q: String(name || q || id), market: String(market), id: String(id), title: String(name || "") });
      setDetailSeed({ market, id, title: name || id, code: market === "us" ? id : "" });
      this.setData({ searchFocused: false });
      openPage(`/pages/detail/index?market=${encodeURIComponent(market)}&id=${encodeURIComponent(id)}`);
      return;
    }
    this.runSearch(q || name || "");
  },
  clearHistoryChips() {
    clearSearchHistory();
    this.syncQuickState();
  },
  clearSearch() {
    this._pendingSearchQuery = "";
    if (this._searchDebounceTimer && typeof clearTimeout === "function") {
      clearTimeout(this._searchDebounceTimer);
      this._searchDebounceTimer = null;
    }
    setDataIfChanged(this, { searchQuery: "", searchResults: [], searchFocused: true });
  },
  openSearchResult(event) {
    const { market, id, name } = event.currentTarget.dataset;
    if (!market || !id) return;
    const rawQ = String(this.data.searchQuery || name || id).trim();
    const hit = (this.data.searchResults || []).find((r) => r.market === market && String(r.id) === String(id));
    recordSearchHistory({ name: name || id, market, id });
    if (rawQ) {
      track("search_submit", { q: rawQ, market: String(market), id: String(id), title: String(name || "") });
    }
    track("detail_open", { market: String(market), id: String(id), title: String(name || ""), from: "home_search" });
    setDetailSeed({
      market,
      id,
      title: (hit && hit.name) || name || id,
      code: (hit && hit.code) || "",
      heroFigure: (hit && hit.figure) || "",
    });
    this.setData({ searchQuery: "", searchResults: [], searchFocused: false });
    openPage(`/pages/detail/index?market=${encodeURIComponent(market)}&id=${encodeURIComponent(id)}`);
  },
  onGridTouchStart(event) {
    const market = event && event.currentTarget && event.currentTarget.dataset && event.currentTarget.dataset.market;
    if (market) {
      prewarmSectionMarket(this._snapshot, market, this._dataKey);
    }
  },
  openGridEntry(event) {
    const id = event.currentTarget.dataset.id;
    const entry = this.data.entries.find((item) => item.id === id);
    if (!entry) return;
    if (entry.action === "page") {
      track("path_open", { path: String(entry.id), from: "grid" });
      openPage(entry.url);
      return;
    }
    if (entry.action === "section") {
      track("section_open", { market: String(entry.id), from: "grid" });
      openPage(`/pages/section/index?market=${entry.id}`);
    }
  },
  openMe() {
    track("path_open", { path: "me", from: "home_dock" });
    openPage("/pages/me/index");
  },
  noop() {},
  onShareAppMessage() {
    track("share_tap", { page: "home" });
    return {
      title: "望岳投资｜投好香港美国的股票 · 配好合适的海外身份 · 守好家庭的现金流",
      path: "/pages/index/index",
    };
  },
  onShareTimeline() {
    return { title: "望岳投资｜投好香港美国的股票 · 配好合适的海外身份 · 守好家庭的现金流" };
  },
});
