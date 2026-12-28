const { SMART_MONEY_PROFILES } = require("./smart-money");

const CANONICAL_OVERLAP = [
  [/^(0?700|TENCENT(\s+HOLDINGS?(\s+LTD)?)?|腾讯控股)$/i, "0700.HK", "腾讯控股"],
  [/^(9988|BABA|ALIBABA(\s+GROUP(\s+HOLDING\s+LTD)?)?|阿里巴巴(-W)?)$/i, "BABA", "阿里巴巴"],
  [/^(TSM|TSMC|TAIWAN\s+SEMICONDUCTOR(\s+MANUFACTURING(\s+CO\s+LTD)?)?|台积电)$/i, "TSM", "台积电"],
  [/^(PDD|PINDUODUO|PDD\s+HOLDINGS(\s+INC)?|拼多多)$/i, "PDD", "拼多多"],
  [/^(9999|NTES|NETEASE(\s+INC)?|网易(-S)?)$/i, "9999.HK", "网易"],
  [/^(2899|ZIJIN\s+MINING(\s+GROUP(\s+CO\s+LTD)?)?|紫金矿业)$/i, "2899.HK", "紫金矿业"],
  [/^(300750|CATL|CONTEMPORARY\s+AMPEREX(\s+TECHNOLOGY)?|宁德时代)$/i, "300750", "宁德时代"],
  [/^(2318|PING\s+AN\s+INSURANCE(\s+H)?|中国平安)$/i, "2318.HK", "中国平安"],
  [/^(600036|3968|CHINA\s+MERCHANTS\s+BANK|招商银行)$/i, "600036", "招商银行"],
  [/^(300308|ZHONGJI\s+INNOLIGHT|中际旭创)$/i, "300308", "中际旭创"],
  [/^(GOOG|GOOGL|ALPHABET(\s+INC)?)$/i, "GOOGL", "谷歌"],
  [/^(AMZN|AMAZON(\s+COM)?(\s+INC)?)$/i, "AMZN", "亚马逊"],
  [/^(AAPL|APPLE(\s+INC)?)$/i, "AAPL", "苹果"],
  [/^(NVDA|NVIDIA(\s+CORP(ORATION)?)?)$/i, "NVDA", "英伟达"],
  [/^(MSFT|MICROSOFT(\s+CORP(ORATION)?)?)$/i, "MSFT", "微软"],
  [/^(META|META\s+PLATFORMS(\s+INC)?)$/i, "META", "Meta"],
  [/^(TSLA|TESLA(\s+INC)?)$/i, "TSLA", "特斯拉"],
  [/^(BAC|BANK\s+OF\s+AMER(ICA)?(\s+CORP)?)$/i, "BAC", "美国银行"],
  [/^(AXP|AMERICAN\s+EXPRESS(\s+CO)?)$/i, "AXP", "美国运通"],
  [/^(KO|COCA[\s-]*COLA(\s+CO)?)$/i, "KO", "可口可乐"],
  [/^(CVX|CHEVRON(\s+CORP)?)$/i, "CVX", "雪佛龙"],
  [/^(OXY|OCCIDENTAL\s+PETE?(ROLEUM)?(\s+CORP)?)$/i, "OXY", "西方石油"],
  [/^(MCO|MOODYS(\s+CORP)?)$/i, "MCO", "穆迪"],
  [/^(CB|CHUBB(\s+LIMITED|\s+LTD)?)$/i, "CB", "安达保险"],
  [/^(AVGO|BROADCOM(\s+INC)?)$/i, "AVGO", "博通"],
  [/^(CRWD|CROWDSTRIKE(\s+HOLDINGS)?(\s+INC)?)$/i, "CRWD", "CrowdStrike"],
  [/^(PLTR|PALANTIR(\s+TECHNOLOGIES)?(\s+INC)?)$/i, "PLTR", "Palantir"],
  [/^(UBER|UBER\s+TECHNOLOGIES(\s+INC)?)$/i, "UBER", "优步"],
  [/^(SNOW|SNOWFLAKE(\s+INC)?)$/i, "SNOW", "Snowflake"],
  [/^(COIN|COINBASE(\s+GLOBAL)?(\s+INC)?)$/i, "COIN", "Coinbase"],
  [/^(JPM|JPMORGAN\s+CHASE(\s+&\s+CO)?)$/i, "JPM", "摩根大通"],
  [/^(LLY|ELI\s+LILLY(\s+&\s+CO)?)$/i, "LLY", "礼来"],
  [/^(V|VISA(\s+INC)?)$/i, "V", "Visa"],
  [/^(MA|MASTERCARD(\s+INC)?)$/i, "MA", "万事达"],
  [/^(COST|COSTCO(\s+WHOLESALE)?(\s+CORP)?)$/i, "COST", "开市客"],
  [/^(688041|HYGON|海光信息)$/i, "688041", "海光信息"],
];

function canonicalEntity(ticker, name) {
  const raw = String(ticker || "").trim().replace(/\.(HK|SH|SZ|US)$/i, "");
  if (!raw || raw === "现金") return null;
  const upper = raw.toUpperCase();
  const cleanName = String(name || "").trim().replace(/[.,]/g, "").replace(/\s+/g, " ");
  for (const [pattern, code, zhName] of CANONICAL_OVERLAP) {
    if (pattern.test(upper) || (cleanName && pattern.test(cleanName))) {
      return { key: code.replace(/\.HK$/i, ""), name: zhName };
    }
  }
  return { key: upper, name: name || upper };
}

function profileHoldings(profile, snapshot) {
  const live = (snapshot?.investors || []).find((item) => item.id === profile.id);
  if (live && Array.isArray(live.holdings) && live.holdings.length) {
    // 期权仓位不算「重叠持仓」：一家买正股、一家买这只票的看跌期权，方向可能
    // 完全相反，不能算作两家机构看法一致。重叠只统计正股持仓。
    return live.holdings
      .filter((holding) => !holding.putCall)
      .map((holding) => ({
        ticker: holding.ticker,
        name: holding.issuer || holding.ticker,
        weight: holding.weight,
      }));
  }
  return (profile.holdings || []).map(([ticker, name, weight]) => ({ ticker, name, weight }));
}

const DISCONTINUED_MAX_AGE_MS = 270 * 86400000;

function referenceReportMs(snapshot) {
  const dates = (snapshot?.investors || [])
    .map((inv) => Date.parse(inv && inv.reportDate))
    .filter(Number.isFinite);
  if (dates.length) return Math.max(...dates);
  const snapMs = Date.parse(snapshot?.updatedAt);
  return Number.isFinite(snapMs) ? snapMs : NaN;
}

function isDiscontinuedInvestor(profile, snapshot, refMs) {
  const live = (snapshot?.investors || []).find((item) => item && item.id === profile.id);
  if (!live) return false;
  if (live.discontinued || live.archived) return true;
  const repMs = Date.parse(live.reportDate);
  if (Number.isFinite(repMs) && Number.isFinite(refMs) && refMs - repMs > DISCONTINUED_MAX_AGE_MS) {
    return true;
  }
  return false;
}

function buildGuruOverlapRows(snapshot) {
  const buckets = new Map();
  const refMs = referenceReportMs(snapshot);
  for (const profile of SMART_MONEY_PROFILES) {
    if (isDiscontinuedInvestor(profile, snapshot, refMs)) continue;
    const seenInProfile = new Set();
    for (const holding of profileHoldings(profile, snapshot)) {
      const entity = canonicalEntity(holding.ticker, holding.name);
      if (!entity || !entity.key || seenInProfile.has(entity.key)) continue;
      seenInProfile.add(entity.key);
      if (!buckets.has(entity.key)) {
        buckets.set(entity.key, {
          symbol: entity.key,
          name: entity.name,
          holders: [],
        });
      }
      buckets.get(entity.key).holders.push({
        id: profile.id,
        name: profile.name,
        market: profile.marketLabel,
        // 这个字段是「占该机构组合的比例」，详情页一直是按 % 渲染的
        // （detail/index.js 的 formatNumber(holding.weight, "%")）。
        // 这里原来只 String() 一下，重合明细里就是一列没有单位的裸数字。
        weight: Number.isFinite(Number(holding.weight)) && holding.weight !== null && holding.weight !== ""
          ? `${Number(holding.weight)}%`
          : "—",
      });
    }
  }
  return [...buckets.values()]
    .filter((row) => row.holders.length >= 2)
    .sort((left, right) => (
      right.holders.length - left.holders.length
      || left.name.localeCompare(right.name, "zh-CN")
    ));
}

function guruOverlapItems(snapshot) {
  return buildGuruOverlapRows(snapshot).map((row, index) => ({
    id: `overlap-${row.symbol}`,
    market: "guru",
    group: "overlap",
    name: row.name,
    code: row.symbol,
    badge: `${row.holders.length} 家重叠`,
    score: null,
    rank: index + 1,
    scoreText: `${row.holders.length} 家共同出现`,
    rankText: `重叠第 ${index + 1}`,
    one: row.holders.map((holder) => `${holder.name} ${holder.weight}`).join(" · "),
    raw: { overlap: row },
  }));
}

module.exports = { buildGuruOverlapRows, guruOverlapItems };
