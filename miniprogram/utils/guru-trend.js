/**
 * 聪明人持仓：跨机构的方向汇总与四象限季报对比单。
 *
 * 单家机构的季度变化在 guru-changes.js 里已经有了，这里回答的是另一个问题——
 * 这批人这一季整体在往哪边动、哪些标的是多家同时加或同时减、哪些出现分歧，
 * 以及 15 家追踪机构在当前可比报告期内的「新进 / 增持 / 减持 / 清仓」四象限全貌。
 * 所有结论都是把 13F 等定期申报里已披露的 changeType 数出来，没有预测、没有加权模型。
 */

const GURU_SHORT_NAMES = {
  buffett: "巴菲特",
  ackman: "阿克曼",
  burry: "伯里",
  wood: "木头姐",
  lilu: "李录",
  druckenmiller: "德鲁肯米勒",
  dalio: "达利欧",
  munger: "芒格",
  leopold: "利奥波德",
  "jpm-china-growth": "摩根中国",
  "fidelity-china-special": "富达中国",
  "value-partners-classic": "惠理价值",
  "chinaamc-largecap": "华夏大盘",
  "fullgoal-tianhui": "富国天惠",
  "xq-herun": "兴全合润",
};

const KNOWN_STOCK_ZH = {
  NVDA: "英伟达",
  MSFT: "微软",
  AAPL: "苹果",
  GOOGL: "谷歌",
  GOOG: "谷歌",
  AMZN: "亚马逊",
  META: "Meta",
  TSLA: "特斯拉",
  PDD: "拼多多",
  BABA: "阿里巴巴",
  BAC: "美国银行",
  AXP: "美国运通",
  KO: "可口可乐",
  MU: "美光科技",
  NFLX: "奈飞",
  TME: "腾讯音乐",
  SPY: "标普500ETF",
  IVV: "标普500ETF",
  QQQ: "纳指100ETF",
  LRCX: "泛林集团",
  AMAT: "应用材料",
  AVGO: "博通",
  AMD: "超威半导体",
  TSM: "台积电",
  PLTR: "Palantir",
  COIN: "Coinbase",
  CRWD: "CrowdStrike",
  MSTR: "微策略",
  SNOW: "Snowflake",
  V: "Visa",
  MA: "万事达",
  JPM: "摩根大通",
  "BRK.B": "伯克希尔",
  COST: "好市多",
  WMT: "沃尔玛",
  LLY: "礼来",
  UNH: "联合健康",
  BN: "Brookfield",
  HTZ: "赫兹",
  UNP: "联合太平洋",
  SNDK: "闪迪",
  EWZ: "巴西ETF",
  INSM: "Insmed",
  TEM: "Tempus AI",
  TWST: "Twist生物",
  TXG: "10x Genomics",
  SPCX: "SpaceX概念",
  IREN: "Iris能源",
  BE: "Bloom能源",
  STX: "希捷科技",
  FOXA: "福克斯",
  FOX: "福克斯",
  HON: "霍尼韦尔",
  TEVA: "梯瓦制药",
  UAL: "美联航",
  PCAR: "帕卡",
  NTNX: "Nutanix",
  CLSK: "CleanSpark",
  BTDR: "比特小鹿",
  "0700.HK": "腾讯控股",
  "9988.HK": "阿里巴巴",
  "3690.HK": "美团",
  "2318.HK": "中国平安",
  "0981.HK": "中芯国际",
  "300750.SZ": "宁德时代",
  "600519.SH": "贵州茅台",
};

const ISSUER_TICKER_ALIAS = [
  [/NETFLIX/i, "NFLX", "奈飞"],
  [/ALPHABET/i, "GOOGL", "谷歌"],
  [/TESLA/i, "TSLA", "特斯拉"],
  [/AMAZON/i, "AMZN", "亚马逊"],
  [/MICROSOFT/i, "MSFT", "微软"],
  [/NVIDIA/i, "NVDA", "英伟达"],
  [/APPLE\s+INC/i, "AAPL", "苹果"],
  [/META\s+PLATFORMS/i, "META", "Meta"],
  [/APPLIED\s+MAT/i, "AMAT", "应用材料"],
  [/SEAGATE/i, "STX", "希捷科技"],
  [/FOX\s+CORP/i, "FOXA", "福克斯"],
  [/HONEYWELL/i, "HON", "霍尼韦尔"],
  [/TEVA\s+PHARM/i, "TEVA", "梯瓦制药"],
  [/UNITED\s+AIR/i, "UAL", "美联航"],
  [/PACCAR/i, "PCAR", "帕卡"],
  [/NUTANIX/i, "NTNX", "Nutanix"],
  [/CLEANSPARK/i, "CLSK", "CleanSpark"],
  [/BITDEER/i, "BTDR", "比特小鹿"],
  [/PERSHING\s+SQUARE/i, "", "潘兴广场控股"],
  [/SHARONAI/i, "", "SharonAI"],
  [/FERMI\s+INC/i, "", "Fermi"],
  [/STRATA\s+CRITICAL/i, "", "Strata医疗"],
  [/SANDISK/i, "SNDK", "闪迪"],
  [/HERTZ/i, "HTZ", "赫兹"],
  [/UNION\s+PAC/i, "UNP", "联合太平洋"],
  [/BANK\s+OF\s+AMER/i, "BAC", "美国银行"],
  [/PDD\s+HOLDINGS/i, "PDD", "拼多多"],
];

// 13F 里 ticker 有时是代码（AAPL），有时直接是发行人全称（Insmed Inc）。
// 两种都保留原样展示，只在归并时统一大小写和空白。
function normalizeSymbol(value) {
  return String(value || "").trim().toUpperCase().replace(/\s+/gu, " ");
}

function displayName(symbol, issuer) {
  const code = String(symbol || "").trim();
  // 纯字母且不超过 5 位的当代码用，其余用发行人名（代码位上本来就是全称）。
  if (/^[A-Z]{1,5}$/u.test(code)) return code;
  const name = String(issuer || code).trim();
  return name.length > 14 ? `${name.slice(0, 14)}…` : name;
}

function investorShortName(investor) {
  const id = String((investor && investor.id) || "").trim().toLowerCase();
  if (GURU_SHORT_NAMES[id]) return GURU_SHORT_NAMES[id];
  const raw = String((investor && investor.name) || id || "机构").trim();
  return raw.length > 8 ? `${raw.slice(0, 7)}…` : raw;
}

function cleanStockIdentity(rawTicker, rawIssuer, snapshot) {
  const sym = normalizeSymbol(rawTicker);
  const issuer = String(rawIssuer || "").trim();
  let code = /^[A-Z0-9]{1,5}(\.[A-Z]{1,2})?$/u.test(sym) ? sym : "";
  let stockName = (code && KNOWN_STOCK_ZH[code]) || KNOWN_STOCK_ZH[sym] || "";

  if (!stockName || !code) {
    const probe = `${sym} ${issuer}`;
    for (const [re, aliasCode, aliasName] of ISSUER_TICKER_ALIAS) {
      if (re.test(probe)) {
        if (!code && aliasCode) code = aliasCode;
        if (!stockName && aliasName) stockName = aliasName;
        break;
      }
    }
  }

  const gqMap = snapshot && snapshot.guruQuotes && typeof snapshot.guruQuotes === "object"
    ? snapshot.guruQuotes
    : null;
  if (!stockName && gqMap) {
    const hit = gqMap[sym] || gqMap[code];
    if (hit && hit.name) stockName = String(hit.name);
  }

  if (!stockName) {
    const raw = issuer || sym || "未知标的";
    const tidied = raw
      .replace(/\s+(INC\.?|CORP\.?|PLC\.?|LTD\.?|CO\.?|HLDGS?.*|HOLDINGS?.*|GROUP.*|TECHNOLOGIES.*)$/i, "")
      .trim() || raw;
    stockName = tidied.length > 12 ? `${tidied.slice(0, 12)}…` : tidied;
  }

  return { symbol: sym || code, code, stockName };
}

function parseChangePercent(holding, action) {
  if (action === "new") return { changePct: null, changeText: "新进" };
  if (action === "sell") return { changePct: -100, changeText: "清仓" };
  const rawPct = Number(holding && holding.changePct);
  let pct = Number.isFinite(rawPct) ? rawPct : null;
  if (pct == null) {
    const lbl = String((holding && holding.changeLabel) || "");
    const m = lbl.match(/([+-]?\d+(?:\.\d+)?)\s*%/);
    if (m) {
      pct = Number(m[1]);
      if (action === "trim" && pct > 0) pct = -pct;
    }
  }
  if (pct == null || !Number.isFinite(pct)) {
    return { changePct: null, changeText: action === "add" ? "增持" : "减持" };
  }
  const rounded = Math.round(pct);
  if (rounded >= 1000) {
    const mult = Math.max(2, Math.round(rounded / 100 + 1));
    return { changePct: rounded, changeText: `增至${mult}倍` };
  }
  return { changePct: rounded, changeText: `${rounded > 0 ? "+" : ""}${rounded}%` };
}

function buildSnapshotLinkResolver(snapshot) {
  const usSet = new Set();
  for (const s of (snapshot && snapshot.us && snapshot.us.stocks) || []) {
    if (s && s.symbol) usSet.add(String(s.symbol).trim().toUpperCase());
  }
  for (const s of (snapshot && snapshot.us && snapshot.us.sleeveQuotes) || []) {
    if (s && s.symbol) usSet.add(String(s.symbol).trim().toUpperCase());
  }
  const aCodeMap = new Map();
  const aNameMap = new Map();
  for (const q of (snapshot && snapshot.aShare && snapshot.aShare.quotes) || []) {
    if (!q || !q.code) continue;
    const clean = String(q.code).replace(/\.(SH|SZ)$/i, "").toUpperCase();
    aCodeMap.set(clean, clean);
    aCodeMap.set(String(q.code).toUpperCase(), clean);
    if (q.name) aNameMap.set(String(q.name).trim(), clean);
  }
  const gqEntries = [];
  const gqRaw = snapshot && snapshot.guruQuotes && typeof snapshot.guruQuotes === "object"
    ? snapshot.guruQuotes
    : null;
  if (gqRaw) {
    for (const [key, val] of Object.entries(gqRaw)) {
      if (!val || typeof val !== "object") continue;
      const upperKey = String(key).trim().toUpperCase();
      const baseKey = upperKey.replace(/\.(HK|SH|SZ|US)$/i, "");
      gqEntries.push({
        key,
        upperKey,
        baseKey,
        symbol: String(val.symbol || key).trim().toUpperCase(),
        name: String(val.name || "").trim(),
      });
    }
  }

  return (rawSym, code, stockName) => {
    const candidates = [code, rawSym].map((x) => normalizeSymbol(x)).filter(Boolean);
    for (const c of candidates) {
      const stripped = c.replace(/\.US$/i, "");
      if (usSet.has(stripped)) return { linkMarket: "us", linkId: stripped };
      if (aCodeMap.has(c)) return { linkMarket: "a", linkId: aCodeMap.get(c) };
      const strippedCN = c.replace(/\.(SH|SZ)$/i, "");
      if (aCodeMap.has(strippedCN)) return { linkMarket: "a", linkId: aCodeMap.get(strippedCN) };
    }
    if (stockName && aNameMap.has(stockName)) {
      return { linkMarket: "a", linkId: aNameMap.get(stockName) };
    }
    for (const entry of gqEntries) {
      for (const c of candidates) {
        const stripped = c.replace(/\.(HK|SH|SZ|US)$/i, "");
        if (c === entry.upperKey || c === entry.symbol || (stripped && stripped === entry.baseKey)) {
          return { linkMarket: "guru-stock", linkId: entry.key };
        }
      }
      if (stockName && entry.name && stockName === entry.name) {
        return { linkMarket: "guru-stock", linkId: entry.key };
      }
    }
    return { linkMarket: "", linkId: "" };
  };
}

const ADD_TYPES = new Set(["up", "new"]);
const CUT_TYPES = new Set(["down"]);

// 15 家机构里，13F 的报告期并不总是同一个季度——有的还停在上一季甚至更早。
// 把不同季度的持仓混进同一句「这批人这一季」，就是拿三份不同时点的快照冒充
// 同一时点的共识。跨机构汇总前先按报告期取众数（并列取更新的一个），只留
// 同一期的机构，其余的仍然在各自的机构详情页里单独展示，不受影响。
function currentReportPeriod(investors) {
  const counts = new Map();
  for (const investor of investors) {
    const period = String(investor.reportDate || "").trim();
    if (!period) continue;
    counts.set(period, (counts.get(period) || 0) + 1);
  }
  let best = "";
  let bestCount = 0;
  for (const [period, count] of counts) {
    if (count > bestCount || (count === bestCount && period > best)) {
      best = period;
      bestCount = count;
    }
  }
  return best;
}

function isKnownStock(row) {
  return Boolean(row && Object.prototype.hasOwnProperty.call(row, "putCall") && !row.putCall);
}

function hasComparableChanges(investor) {
  return (investor.holdings || []).some((row) => isKnownStock(row) && ["up", "new", "down", "same"].includes(row.changeType))
    || (investor.sold || []).some(isKnownStock);
}

function buildGuruTrend(input, maybeSnapshot = null) {
  const isArr = Array.isArray(input);
  const snap = isArr
    ? (maybeSnapshot && typeof maybeSnapshot === "object" ? maybeSnapshot : { investors: input })
    : (input && typeof input === "object" ? input : {});
  const allInvestors = isArr
    ? input
    : (Array.isArray(snap.investors) ? snap.investors : []);
  const comparable = allInvestors.filter(hasComparableChanges);
  const period = currentReportPeriod(comparable);
  const investors = period
    ? comparable.filter((investor) => String(investor.reportDate || "").trim() === period)
    : comparable;
  const resolveLink = buildSnapshotLinkResolver(snap);

  let unverifiedExitCount = 0;
  const totals = { new: 0, up: 0, down: 0, exit: 0, same: 0 };
  const bucket = new Map();
  const quadNewBuys = [];
  const quadAdds = [];
  const quadTrims = [];
  const quadSells = [];

  const touch = (symbol, issuer) => {
    const key = normalizeSymbol(symbol);
    if (!key) return null;
    if (!bucket.has(key)) {
      bucket.set(key, { symbol: key, name: displayName(key, issuer), issuer: String(issuer || ""), adders: [], cutters: [] });
    }
    return bucket.get(key);
  };

  for (const investor of investors) {
    const who = investor.name || investor.id || "机构";
    const invShort = investorShortName(investor);
    // 同一家机构对同一标的在快照里可能出现两行（例如同时有增持与新建两条），
    // 只按一次计，否则「几家在加」会把一家数成两家。
    const seen = new Set();
    for (const holding of investor.holdings || []) {
      const key = normalizeSymbol(holding.ticker);
      if (!key || seen.has(key)) continue;
      // 期权和正股是相反或对冲的仓位：看跌期权新进不是「加仓」，看涨期权
      // 减持也不是「减仓」。跨机构方向汇总只算正股，期权仓位不计入。
      if (!isKnownStock(holding)) continue;
      seen.add(key);
      const type = String(holding.changeType || "").toLowerCase();
      if (totals[type] != null) totals[type] += 1;
      const row = touch(holding.ticker, holding.issuer);
      if (!row) continue;
      const w = Number(holding.weight);
      const weight = Number.isFinite(w) && w > 0 ? Math.round(w * 10) / 10 : null;
      if (ADD_TYPES.has(type)) row.adders.push({ id: investor.id, who, type, weight: w });
      else if (CUT_TYPES.has(type)) row.cutters.push({ id: investor.id, who, type, weight: w });

      if (type === "new" || type === "up" || type === "down") {
        const action = type === "new" ? "new" : (type === "up" ? "add" : "trim");
        const quadrant = type === "new" ? "newBuys" : (type === "up" ? "adds" : "trims");
        const actionLabel = type === "new" ? "新进" : (type === "up" ? "增持" : "减持");
        const idInfo = cleanStockIdentity(holding.ticker, holding.issuer || holding.name, snap);
        const { changePct, changeText } = parseChangePercent(holding, action);
        const link = resolveLink(idInfo.symbol, idInfo.code, idInfo.stockName);
        const entry = {
          key: `${investor.id || who}:${action}:${key}`,
          action,
          quadrant,
          actionLabel,
          tone: action === "new" ? "new" : (action === "add" ? "add" : "trim"),
          investorId: String(investor.id || ""),
          investorShort: invShort,
          investorName: who,
          reportDate: String(investor.reportDate || period || ""),
          symbol: idInfo.symbol,
          code: idInfo.code,
          stockName: idInfo.stockName,
          weight,
          weightText: weight != null ? `${weight.toFixed(1)}%` : "—",
          changePct,
          changeText,
          linkMarket: link.linkMarket,
          linkId: link.linkId,
        };
        if (action === "new") quadNewBuys.push(entry);
        else if (action === "add") quadAdds.push(entry);
        else quadTrims.push(entry);
      }
    }
    // 如果机构只是把正股换成了同标的看涨期权（如 Leopold 换仓 Call），仍持有做多敞口，不能误判成清仓看空。
    const activeLongUnderlying = new Set(
      (investor.holdings || [])
        .filter((h) => h && String(h.putCall || "").toLowerCase() !== "put")
        .map((h) => normalizeSymbol(h.ticker))
        .filter(Boolean),
    );
    for (const gone of investor.sold || []) {
      const key = normalizeSymbol(gone.ticker);
      if (!key || seen.has(key) || activeLongUnderlying.has(key)) continue;
      if (!Object.prototype.hasOwnProperty.call(gone, "putCall")) { unverifiedExitCount += 1; continue; }
      if (!isKnownStock(gone)) continue;
      seen.add(key);
      totals.exit += 1;
      const row = touch(gone.ticker, gone.issuer || gone.name);
      if (row) row.cutters.push({ id: investor.id, who, type: "exit", weight: null });

      const idInfo = cleanStockIdentity(gone.ticker, gone.issuer || gone.name, snap);
      const link = resolveLink(idInfo.symbol, idInfo.code, idInfo.stockName);
      quadSells.push({
        key: `${investor.id || who}:sell:${key}`,
        action: "sell",
        quadrant: "sells",
        actionLabel: "清仓",
        tone: "sell",
        investorId: String(investor.id || ""),
        investorShort: invShort,
        investorName: who,
        reportDate: String(investor.reportDate || period || ""),
        symbol: idInfo.symbol,
        code: idInfo.code,
        stockName: idInfo.stockName,
        weight: null,
        weightText: "已清仓",
        changePct: -100,
        changeText: "清仓",
        linkMarket: link.linkMarket,
        linkId: link.linkId,
      });
    }
  }

  const sortWeighted = (a, b) => (
    (Number(b.weight) || 0) - (Number(a.weight) || 0)
    || Number(Boolean(b.linkId)) - Number(Boolean(a.linkId))
    || Number(Boolean(b.code)) - Number(Boolean(a.code))
  );
  const sortSells = (a, b) => (
    Number(Boolean(b.linkId)) - Number(Boolean(a.linkId))
    || Number(Boolean(b.code)) - Number(Boolean(a.code))
    || String(a.stockName).localeCompare(String(b.stockName))
  );
  quadNewBuys.sort(sortWeighted);
  quadAdds.sort(sortWeighted);
  quadTrims.sort(sortWeighted);
  quadSells.sort(sortSells);

  const totalBoardCount = quadNewBuys.length + quadAdds.length + quadTrims.length + quadSells.length;
  const quarterlyBoard = {
    period,
    investorCount: investors.length,
    trackedCount: allInvestors.length,
    totalCount: totalBoardCount,
    counts: {
      all: totalBoardCount,
      newBuys: quadNewBuys.length,
      adds: quadAdds.length,
      trims: quadTrims.length,
      sells: quadSells.length,
    },
    newBuys: quadNewBuys,
    adds: quadAdds,
    trims: quadTrims,
    sells: quadSells,
  };

  const rows = [...bucket.values()];
  // 排序口径：先看几家在同一个方向上动，再看这些机构在这只上压了多少仓位。
  const byCount = (pick) => (left, right) => (
    pick(right).length - pick(left).length
    || sumWeight(pick(right)) - sumWeight(pick(left))
  );
  const adds = rows.filter((row) => row.adders.length && !row.cutters.length)
    .sort(byCount((row) => row.adders));
  const cuts = rows.filter((row) => row.cutters.length && !row.adders.length)
    .sort(byCount((row) => row.cutters));
  // 有人加有人减的，既不能算加也不能算减，单列出来才是诚实的说法。
  const split = rows.filter((row) => row.adders.length && row.cutters.length)
    .sort((left, right) => (
      (right.adders.length + right.cutters.length) - (left.adders.length + left.cutters.length)
    ));

  const consensusAdds = adds.filter((row) => row.adders.length >= 2);
  const consensusCuts = cuts.filter((row) => row.cutters.length >= 2);

  // 当多家严格同向调仓 < 4 条时，补充单家代表性大权重季度调仓，确保「共同加减」列表充实可读（5~8条）。
  const notableMoves = [];
  const seenNotable = new Set();
  const pushNotable = (row) => {
    if (!row || !row.symbol || seenNotable.has(row.symbol)) return;
    seenNotable.add(row.symbol);
    notableMoves.push(row);
  };
  for (const r of consensusAdds.slice(0, 3)) pushNotable(r);
  for (const r of split.slice(0, 3)) pushNotable(r);
  for (const r of consensusCuts.slice(0, 3)) pushNotable(r);
  if (notableMoves.length < 4 && investors.length > 0) {
    const isTickerCode = (r) => /^[A-Z]{1,5}(\.[A-Z])?$/.test(String(r.symbol || ""));
    const rankSingle = (list, pick) => [...list].sort((a, b) => (
      Number(isTickerCode(b)) - Number(isTickerCode(a))
      || sumWeight(pick(b)) - sumWeight(pick(a))
    ));
    const singleAdds = rankSingle(adds.filter((r) => r.adders.length === 1), (r) => r.adders);
    const singleCuts = rankSingle(cuts.filter((r) => r.cutters.length === 1), (r) => r.cutters);
    const maxLen = Math.max(singleAdds.length, singleCuts.length);
    for (let i = 0; i < maxLen && notableMoves.length < 7; i += 1) {
      if (singleAdds[i]) pushNotable(singleAdds[i]);
      if (notableMoves.length < 7 && singleCuts[i]) pushNotable(singleCuts[i]);
    }
  }

  return {
    totals,
    adds,
    cuts,
    split,
    notableMoves,
    quarterlyBoard,
    investorCount: investors.length,
    excludedInvestorCount: allInvestors.length - investors.length,
    unverifiedExitCount,
    coverage: "disclosed-position-sample",
    reportPeriod: period,
    // 多家同向的那部分才算得上「这批人的方向」，一家一只不算趋势。
    consensusAdds,
    consensusCuts,
  };
}

function sumWeight(list) {
  return (list || []).reduce((total, row) => total + (Number.isFinite(row.weight) ? row.weight : 0), 0);
}

module.exports = { buildGuruTrend, GURU_SHORT_NAMES };
