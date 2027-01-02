const { getDividendStability } = require("./dividend-stability");
const { getHistoricalDividendYield } = require("./historical-dividend-yield");
const { degradeStaleActions, isActionFresh } = require("./action-freshness");
const { guardHKDates } = require("./hk-date-state");
const { guruOverlapItems } = require("./guru-overlap");
const { SMART_MONEY_PROFILES, annualRank } = require("./smart-money");
const { usScore } = require("./strategy-score");
const {
  MAGNIFICENT_SEVEN,
  isABankCode,
  qualityPass,
  cleanUsGrossMargin,
  mag7Context,
  mag7Lenses,
  hkLeverageEligible,
  aShareLenses,
  yieldImpliedPlan,
  industryWatchEligible,
  matchesGroup,
  goldPlanView,
  readableChangeLabel,
} = require("./market-lenses");

// 前台只保留 10 个收息研究样本：用户指定的 5 只股票 + 1 只 ETF，另 4 只由当前快照自动筛选。
const A_SHARE_FIXED_ORDER = [
  "600900.SH", // 长江电力
  "600036.SH", // 招商银行
  "600941.SH", // 中国移动
  "515180.SH", // 易方达中证红利 ETF
  "601088.SH", // 中国神华
  "000333.SZ", // 美的集团
];
const A_CANONICAL_NAMES = {
  "600900": "长江电力", "600941": "中国移动", "601398": "工商银行", "600036": "招商银行",
  "601939": "建设银行", "600377": "宁沪高速", "601088": "中国神华", "600938": "中国海油",
  "000651": "格力电器", "600585": "海螺水泥", "000333": "美的集团", "600011": "华能国际",
  "601288": "农业银行", "601328": "交通银行", "601166": "兴业银行", "600000": "浦发银行",
  "601006": "大秦铁路", "600028": "中国石化", "601857": "中国石油", "600019": "宝钢股份",
  "515180": "易方达中证红利ETF",
  "512890": "华泰柏瑞红利低波ETF",
  "510880": "华泰柏瑞上证红利ETF",
};

function cleanAShareName(code, rawName) {
  const digits = String(code || "").replace(/\D/g, "").slice(0, 6);
  if (A_CANONICAL_NAMES[digits]) return A_CANONICAL_NAMES[digits];
  return String(rawName || "").replace(/^(XD|XR|DR|N)\s*/i, "").trim() || rawName;
}

const A_SHARE_SAMPLE_COUNT = 10;

const US_NAMES = {
  NVDA: "英伟达", MSFT: "微软", AAPL: "苹果", GOOGL: "谷歌-A", AMZN: "亚马逊",
  META: "Meta", TSLA: "特斯拉", AMD: "超威半导体", AVGO: "博通", PLTR: "帕兰提尔",
  SMCI: "超微电脑", ARM: "安谋科技", TSM: "台积电", ASML: "阿斯麦", COIN: "加密基地",
  MSTR: "微策投资", CRWD: "众击安全", NOW: "优服软件", V: "维萨支付", MA: "万事达",
  NFLX: "奈飞", ORCL: "甲骨文", CRM: "赛富时", SLM: "萨利美", HRB: "H&R税务", SNOW: "雪花数据", SHOP: "独立站电商",
  UBER: "优步", JPM: "摩根大通", "BRK.B": "伯克希尔", LLY: "礼来", COST: "好市多",
  // 聪明钱持仓里出现的代码。只收有通行中文名的；没有公认译名的（NTRA、TEM 这类）
  // 保留代码，不自己起名。
  GOOG: "谷歌-C", AXP: "美国运通", KO: "可口可乐", BAC: "美国银行", CVX: "雪佛龙",
  OXY: "西方石油", CB: "安达保险", MCO: "穆迪", STZ: "星座品牌", BN: "布鲁克菲尔德",
  QSR: "餐饮品牌国际", HHH: "霍华德休斯", HTZ: "赫兹租车", HLT: "希尔顿", PFE: "辉瑞",
  HAL: "哈里伯顿", MOH: "莫利纳医疗", LULU: "露露乐蒙", UNH: "联合健康", REGN: "再生元",
  EL: "雅诗兰黛", SPCX: "SpaceX", HOOD: "Robinhood", ICE: "洲际交易所", PANW: "派拓网络",
  PDD: "拼多多", EWBC: "华美银行", CROX: "卡骆驰", TME: "腾讯音乐", SPGI: "标普全球",
  STM: "意法半导体", LSCC: "莱迪思半导体", LRCX: "泛林集团", CSCO: "思科", ASX: "日月光",
  CRWV: "CoreWeave", WFC: "富国银行", BABA: "阿里巴巴", USB: "美国合众银行", SNDK: "闪迪",
  MU: "美光科技", YPF: "阿根廷YPF",
  STX: "希捷科技", BE: "Bloom能源", NBIS: "Nebius算力", TEM: "Tempus医疗",
  NTRA: "Natera基因", INSM: "Insmed生物", CPNG: "Coupang", COUP: "Coupang",
  VST: "Vistra电力", CEG: "星座能源", TWST: "Twist生物", ROKU: "Roku",
  RBLX: "Roblox", TEVA: "梯瓦制药", MELI: "美客多", NU: "Nu数字银行",
  CORZ: "Core算力", IREN: "IREN算力", WMT: "沃尔玛",
  // 三只都跟踪标普500，同一家同时持有两只时（达利欧：SPY 增持、IVV 增持）只写「标普500ETF」会读成同一只，按发行商分开。
  SPY: "SPDR标普500ETF", IVV: "安硕标普500ETF", VOO: "先锋标普500ETF", RSP: "标普500等权ETF",
  IWM: "罗素2000ETF", IEMG: "新兴市场ETF", EWZ: "巴西ETF", EWY: "韩国ETF", SMH: "半导体ETF",
};

// 港股、A 股、台股基金的月报里没有代码，只有英文公司名（「Tencent Holdings Ltd」）。
// 按去掉公司后缀后的名字对中文名；对不上就原样显示。
const COMPANY_NAMES = {
  "tencent": "腾讯控股", "alibaba": "阿里巴巴", "alibaba group": "阿里巴巴",
  "pdd": "拼多多", "pinduoduo": "拼多多", "contemporary amperex technology": "宁德时代",
  "ping an insurance h": "中国平安", "ping an insurance": "中国平安", "netease": "网易", "zhongji innolight": "中际旭创",
  "tsmc": "台积电", "taiwan semiconductor": "台积电", "taiwan semiconductor manufacturing": "台积电",
  "china merchants bank": "招商银行", "kweichow moutai": "贵州茅台", "douyin": "抖音",
  "china res ld": "华润置地", "china resources land": "华润置地", "elite material": "台光电子", "zijin mining": "紫金矿业",
  "zijin mining group": "紫金矿业", "mediatek": "联发科", "taiwan union technology": "台燿科技",
  "wiwynn": "纬颖", "delta electronics": "台达电子", "honeywell international": "霍尼韦尔",
  "bruker": "布鲁克", "seagate technology": "希捷科技", "fox": "福克斯",
  "bloom energy": "Bloom能源", "nebius": "Nebius算力", "tempus ai": "Tempus医疗",
  "natera": "Natera基因", "twist bioscience": "Twist生物", "space exploration technologies": "SpaceX",
  "meituan": "美团", "xiaomi": "小米集团", "byd": "比亚迪", "jd": "京东集团", "trip com": "携程集团",
};

function companyZhName(name) {
  const key = String(name || "")
    .toLowerCase()
    .replace(/[.,]/g, " ")
    .replace(/\b(holdings?|hldngs?|group|co|corp|corporation|inc|ltd|limited|plc|pl|n\s*v|sa|ag)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return COMPANY_NAMES[key] || COMPANY_NAMES[key.replace(/ group$/, "")] || "";
}

// 裸代码对没炒过美股的读者不成句子（"TSM" "AMD"），括注中文名才是——
// 「TSM（台积电）」。只在代码正好对得上 US_NAMES 时补，查不到就原样返回，
// 不瞎猜公司名。调用方（section/index.js、daily-answers.js）已经在安全地
// require 这个文件，把括注逻辑放在这里，不要下沉到 guru-changes.js /
// guru-trend.js 这两个反过来被这个文件间接依赖的叶子模块，否则会绕出一个
// 真实的循环依赖（answers → market-lenses → strategy-signals → guru-changes）。
// 13F 发行人全称（「NATERA INC」「10X GENOMICS INC」）去掉公司后缀、全大写改首字母大写，
// 查不到中文名时给读者看公司名而不是裸代码——富途对没有通行中文名的小盘股也是这么写。
const ISSUER_SUFFIX_RE = /\b(holdings?|hldngs?|group|co|corp|corporation|inc|ltd|limited|plc|pl|n\.? ?v|ag|sa|new)\b\.?/giu;
const ISSUER_ABBR = { entmt: "entertainment", svcs: "services" };
function issuerShortName(issuer) {
  const raw = String(issuer || "");
  const isUpper = raw === raw.toUpperCase();
  const text = raw.replace(/,/g, " ").replace(ISSUER_SUFFIX_RE, " ")
    .replace(/\b(entmt|svcs)\b/giu, (word) => ISSUER_ABBR[word.toLowerCase()])
    .replace(/\s+/g, " ").trim();
  if (!text) return "";
  return isUpper ? text.toLowerCase().replace(/\b[a-z]/g, (ch) => ch.toUpperCase()) : text;
}

function tickerZhLabel(code, issuer) {
  const key = String(code || "").trim().toUpperCase();
  if (!/^[A-Z]{1,5}(\.[A-Z])?$/u.test(key)) return companyZhName(code) || code || "";
  if (US_NAMES[key]) return `${key}（${US_NAMES[key]}）`;
  const name = companyZhName(issuer) || issuerShortName(issuer);
  return name && name.toUpperCase() !== key ? `${key}（${name}）` : key;
}

// 图表柱下空间只够四五个字：有中文名只写中文名，没有就写公司名，再没有才写代码。
function tickerShortZh(code, issuer) {
  const key = String(code || "").trim().toUpperCase();
  return US_NAMES[key] || companyZhName(code) || companyZhName(issuer) || issuerShortName(issuer) || String(code || "");
}

const INVESTOR_NAMES = {
  buffett: "巴菲特 / 伯克希尔", munger: "查理·芒格（历史参考）", lilu: "李录 / 喜马拉雅",
  ackman: "比尔·阿克曼", wood: "凯茜·伍德", burry: "迈克尔·伯里",
  druckenmiller: "德鲁肯米勒", dalio: "雷·达利欧", leopold: "利奥波德·阿申布伦纳",
};

const HK_VERDICT_MAP = {
  值得打: { group: "worth", badge: "值得打", tone: "suggest" },
  谨慎打: { group: "caution", badge: "暂缓观察", tone: "wait" },
  不建议: { group: "avoid", badge: "暂不建议", tone: "skip" },
  申购已结束: { group: "ended", badge: "申购已结束", tone: "ended" },
  待核验: { group: "avoid", badge: "资料不够", tone: "skip" },
};

function number(value, fallback = 0) {
  if (value === null || value === undefined || value === "") return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function money(value, currency = "$") {
  return value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value))
    ? `${currency}${number(value).toFixed(2)}`
    : "暂缺";
}

function signedPercent(value, digits = 2) {
  const number = Number(value);
  if (!Number.isFinite(number)) return null;
  return `${number >= 0 ? "+" : ""}${number.toFixed(digits)}%`;
}

function formatRange(range, digits = 1) {
  if (!range) return null;
  const low = Number(range.low);
  const high = Number(range.high);
  const unit = range.currency || "";
  if (!Number.isFinite(low) && !Number.isFinite(high)) return null;
  if (Number.isFinite(low) && Number.isFinite(high) && low !== high) {
    return `${low.toFixed(digits)}–${high.toFixed(digits)}${unit ? ` ${unit}` : ""}`;
  }
  const value = Number.isFinite(low) ? low : high;
  return `${value.toFixed(digits)}${unit ? ` ${unit}` : ""}`;
}

/** 长公司名压成简称，方便老人/小白一眼看懂。 */
function shortCompanyName(value, fallback = "—", max = 8) {
  let name = String(value || "")
    .replace(/\s*-\s*(?:B|W|SW|S)$/iu, "")
    .replace(/股份有限公司$/u, "")
    .replace(/有限责任公司$/u, "")
    .replace(/集团控股有限公司$/u, "")
    .replace(/控股有限公司$/u, "")
    .replace(/集团有限公司$/u, "")
    .replace(/有限公司$/u, "")
    .replace(/集团公司$/u, "")
    .replace(/（[^）]*）/gu, "")
    .replace(/\([^)]*\)/g, "")
    // H 股全称常带省市注册地前缀（如「深圳市晶存科技」「合肥酷芯微电子」），后面至少跟 3 个汉字时去掉省市前缀，避免截断成「深圳市晶存」。
    .replace(/^(?:深圳市|深圳|上海市|上海|北京市|北京|广州市|广州|杭州市|杭州|苏州市|苏州|合肥市|合肥|成都市|成都|武汉市|武汉|南京市|南京|无锡市|无锡|宁波市|宁波|重庆市|重庆|广东省|广东|江苏省|江苏|浙江省|浙江|山东省|山东|安徽省|安徽|福建省|福建|湖北省|湖北|湖南省|湖南)(?=[\u4e00-\u9fa5]{3,})/u, "")
    .replace(/(?<=[\u4e00-\u9fa5]{3})(?:集团|控股)$/u, "")
    .replace(/(?<=[\u4e00-\u9fa5]{3})(?:科技|智能)$/u, "")
    // 原来是把空格全删掉，中文名没问题，英文名会粘成「BerkshireHathaway」。
    // 只删中文字之间的空格，拉丁文之间的保留成一个。
    .replace(/\s+/g, " ")
    .replace(/([\u2E80-\u9FFF]) ([\u2E80-\u9FFF])/gu, "$1$2")
    .replace(/([\u2E80-\u9FFF]) ([\u2E80-\u9FFF])/gu, "$1$2")
    .trim();
  if (!name) name = String(value || fallback || "—").replace(/\s+/g, "").trim() || fallback;
  // 首页四格等窄位：直接截短，不用省略号（避免「拿森智能…」难读）
  //
  // max 数的是字符不是宽度，中文名没问题，英文名会被砍得没法看：
  // Snowflake 在 max=6 下变成「Snowfl」，CrowdStrike 变成「CrowdS」。
  // 改成按显示宽度截（中日韩字符算 2、其余算 1），预算就是 max×2 —— 中文名
  // 每字宽 2，截出来和原来一模一样；英文名才拿得到它本来就该有的位置。
  const budget = max * 2;
  let width = 0;
  let cut = 0;
  for (const char of name) {
    const step = /[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFF60\uFFE0-\uFFE6]/u.test(char) ? 2 : 1;
    if (width + step > budget) break;
    width += step;
    cut += char.length;
  }
  if (cut >= name.length) return name;
  let short = name.slice(0, cut);
  // 拉丁文名截在词中间很难读（「ARK Investment Manag」）。有空格就退到最后一个词边界，
  // 退完还剩得下东西才用；中文名没有空格，这一步自然不生效。
  const lastSpace = short.lastIndexOf(" ");
  if (lastSpace > 0 && name.charAt(cut) !== " ") short = short.slice(0, lastSpace);
  return short.trim();
}

/** 保荐人/承销商等机构名缩短。 */
function shortOrgName(value, max = 8) {
  let name = String(value || "")
    .replace(/股份有限公司$/u, "")
    .replace(/有限责任公司$/u, "")
    .replace(/有限公司$/u, "")
    .replace(/资本$/u, "")
    .replace(/证券$/u, "")
    .replace(/（[^）]*）/gu, "")
    .replace(/\([^)]*\)/g, "")
    .trim();
  if (!name) return String(value || "暂缺");
  return name.length > max ? `${name.slice(0, max)}…` : name;
}

function shortOrgList(values, fallback = "暂缺", maxItems = 2) {
  if (!Array.isArray(values) || !values.length) return fallback;
  return values.slice(0, maxItems).map((item) => shortOrgName(item)).join("、")
    + (values.length > maxItems ? ` 等${values.length}家` : "");
}

function hkOutcome(item) {
  const review = item.historicalReview || {};
  const firstDay = Number(review.firstDayChange);
  const grey = Number(review.greyMarketChange);
  const fiveDay = Number(review.fiveDayChange);
  const headline = Number.isFinite(firstDay)
    ? { value: firstDay, label: `首日 ${signedPercent(firstDay)}` }
    : Number.isFinite(grey)
      ? { value: grey, label: `暗盘 ${signedPercent(grey)}` }
      : null;
  const parts = [
    Number.isFinite(grey) ? `暗盘 ${signedPercent(grey)}` : null,
    Number.isFinite(firstDay) ? `首日 ${signedPercent(firstDay)}` : null,
    Number.isFinite(fiveDay) ? `五日 ${signedPercent(fiveDay)}` : null,
  ].filter(Boolean);
  return { headline, summary: parts.join(" · ") };
}

function hkExtractionNote(item) {
  const failures = [item.announcementExtraction, item.prospectusExtraction]
    .filter((entry) => entry && entry.ok === false);
  if (!failures.length) return null;
  return failures.some((entry) => entry.engine === "missing-pdftotext")
    ? "招股文件解析组件缺失，字段暂时取不到；这是望岳的问题，不是公司未披露。"
    : "招股文件解析失败，字段暂时取不到；已记录待修复，不是公司未披露。";
}

// 上游快照里这句公开结论写着「可关注申购，但卖点与涨幅答案暂不发布。」：「卖点」
// 是产品已经退掉的词（打新没有卖出价这回事），而详情页下面那张「打中后观察分位」
// 就摆着历史涨幅分位，「暂不发布」当场被自己推翻。上游在 aurum-engine 里改不到，
// 这里只在命中这个词时按产品已有口径改口，不改变结论本身，也不新增任何数据。
function normalizeHkAction(text, fallback) {
  const line = String(text || "");
  if (!line) return fallback;
  if (!/卖点/.test(line)) return line;
  const positive = /可关注|可研究|值得/.test(line);
  return `${positive ? "可关注申购；" : ""}打中后的涨幅以历史样本分位为参考口径，不预测本股。`;
}

function hkActionFromItem(item) {
  if (item.withdrawn || item.researchView?.state === "withdrawn") {
    return { group: "cancelled", badge: "发行已取消", tone: "ended", action: "这次发行取消了，不用再申购。", score: null };
  }
  if (item.dateValidation?.status === "unverified") {
    return { group: "caution", badge: "日期待核", tone: "wait", action: "招股日期待核，暂不提供申购判断或倒计时。", score: null };
  }
  const answer = item.publicAnswer || {};
  const mapped = HK_VERDICT_MAP[answer.verdict];
  if (mapped) {
    return {
      ...mapped,
      action: normalizeHkAction(answer.action, mapped.badge),
      score: Number.isFinite(Number(answer.score)) ? Number(answer.score) : null,
    };
  }
  const state = item.researchView?.state;
  if (state === "complete") {
    return { group: "caution", badge: "暂缓观察", tone: "wait", action: "资料齐了，但研究结论尚未给出，先观察。", score: null };
  }
  if (state === "review") {
    return { group: "caution", badge: "暂缓观察", tone: "wait", action: "关键信息还缺一块，先别急着申购。", score: null };
  }
  return { group: "avoid", badge: "资料不够", tone: "skip", action: "公开资料不够，暂时没法判断能不能打。", score: null };
}

function hkItems(snapshot) {
  const todayCn = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
  const current = (snapshot.hk && snapshot.hk.listings ? snapshot.hk.listings : []).map((sourceItem) => {
    const item = guardHKDates(sourceItem);
    const extractionNote = hkExtractionNote(item);
    const action = hkActionFromItem(item);
    const deadlineIso = String(item.offerDeadline || item.offerEnd || "").slice(0, 10);
    const listingIso = String(item.listingDate || "").slice(0, 10);
    const pendingListing = !item.withdrawn
      && action.group !== "cancelled"
      && /^\d{4}-\d{2}-\d{2}$/.test(deadlineIso)
      && /^\d{4}-\d{2}-\d{2}$/.test(listingIso)
      && deadlineIso < todayCn
      && listingIso >= todayCn;
    const offerBits = [
      pendingListing ? "待上市/暗盘观察" : null,
      item.offerPrice ? `招股 ${item.offerPrice}` : null,
      item.entryFee ? `一手 ${Math.round(Number(item.entryFee))}` : null,
      item.offerDeadline || item.offerEnd || null,
    ].filter(Boolean);
    // 已出配发结果的仍留在 listings 里（还没被上游归档进 history），说明暗盘/
    // 首日还没走完——这不是「已结束」（那是 history 里真正的历史样本），是
    // 「中签后」独有的一档：申购确实关了，但要在这一档继续看得到，直到上游
    // 把它挪进 history。之前把这档也并进 group:"ended"，会跟 lenses 里的
    // "live" 判断（下面）连锁，导致这只股票同时从「近期申购」和「中签后」
    // 两个视图消失——申购关了就整只从两张单子上蒸发，配发结果反而白等了。
    const group = action.group === "cancelled"
      ? action.group
      : (action.group === "ended" || item.allotmentUrl)
        ? "settled"
        : action.group;
    return {
      id: String(item.rawCode || item.code || item.id).replace(/\.HK$/i, ""),
      market: "hk",
      group,
      pendingListing,
      stageLabel: pendingListing ? "待上市/暗盘观察" : "",
      name: item.name || "港股新股",
      code: item.code || item.rawCode,
      badge: group === "settled" ? (action.badge || "申购已结束") : action.badge,
      score: action.score,
      scoreText: pendingListing ? "待上市/暗盘观察" : action.badge,
      extractionNote,
      one: extractionNote
        || [action.badge, ...offerBits].filter(Boolean).join(" · "),
      lenses: [],
      raw: item,
    };
  });
  current.forEach((item) => {
    if (item.raw?.dateValidation?.status === "unverified") {
      item.lenses.push("date-pending");
      return;
    }
    if (item.pendingListing) {
      item.lenses.push("pending-listing");
    }
    if (!item.pendingListing && hkLeverageEligible(item)) item.lenses.push("leverage");
    // 栏目页顶上那格「在售 3」以前点开落在「值得打」，而值得打只有 1 只——
    // 格子上写 3、点进去是 1。在售本身横跨值得打 / 暂缓观察 / 暂不建议三档，
    // 没有哪一档装得下，于是这里补一个只用于跳转的合集：不改任何条目的分档，
    // 只是让那一格点开后看到的就是它自己数的那几只。「已配发」不算在售——
    // 申购窗口真的关了，不该出现在「近期申购」这一侧。
    if (item.group !== "ended" && item.group !== "cancelled" && item.group !== "settled") {
      item.lenses.push("live");
    }
  });
  const ended = (snapshot.hk && snapshot.hk.history ? snapshot.hk.history : []).map((item) => {
    const outcome = hkOutcome(item);
    const verdict = item.historicalReview?.verdict || item.publicAnswer?.verdict;
    return {
      id: String(item.stockCode || item.code || item.id).replace(/\.HK$/i, ""),
      market: "hk",
      group: "ended",
      name: item.name || "历史新股",
      code: item.code || item.stockCode,
      badge: verdict || "已结束",
      score: null,
      outcomeValue: outcome.headline ? outcome.headline.value : null,
      scoreText: outcome.headline ? outcome.headline.label : "上市表现待核验",
      rankText: outcome.summary || "上市表现待核验",
      one: [
        outcome.headline ? outcome.headline.label : null,
        verdict || null,
      ].filter(Boolean).join(" · ") || "发行已结束",
      raw: item,
    };
  });
  // pages/list 对没有 lensRank[group] 的分组用稳定排序原样保留数组顺序，
  // 所以「涨跌排行榜」要靠这里的数组顺序本身就是名次——不排序的话，
  // 行号（01/02/03…）对应的是原始快照顺序，不是真实涨跌名次。
  // 缺数据的排到最后，不参与排名但仍然要展示。
  ended.sort((left, right) => {
    const l = Number.isFinite(left.outcomeValue) ? left.outcomeValue : -Infinity;
    const r = Number.isFinite(right.outcomeValue) ? right.outcomeValue : -Infinity;
    return r - l;
  });
  const items = [...current, ...ended];
  const ranked = items
    .filter((item) => item.group === "ended" && Number.isFinite(item.outcomeValue))
    .sort((left, right) => right.outcomeValue - left.outcomeValue);
  ranked.forEach((item, index) => { item.rank = index + 1; });
  return items;
}

// 为什么火热：只用算得出来的驱动——量比、周涨幅、当日涨跌。
// 快照里 12 个数据源没有一个是新闻源，没有任何事件或公告字段，
// 写「因为发布了某某产品」这种叙事性归因就是凭空编，所以这里一句都不编。
// 放量下跌和放量上涨是两回事，热度高本身不代表方向，这条要能从文案里读出来。
function usHeatDriver(stock) {
  const readMetric = (value) => {
    if ((typeof value !== "number" && typeof value !== "string") || (typeof value === "string" && !value.trim())) return null;
    const result = Number(value);
    return Number.isFinite(result) ? result : null;
  };
  const ratio = readMetric(stock && stock.volumeRatio);
  const week = readMetric(stock && stock.weeklyChange);
  const day = readMetric(stock && stock.changePercent);
  const bits = [];
  if (Number.isFinite(ratio) && ratio > 0) {
    if (ratio >= 2) bits.push(`成交是平时的 ${ratio.toFixed(1)} 倍`);
    else if (ratio >= 1.5) bits.push(`成交放大到 ${ratio.toFixed(1)} 倍`);
    else if (ratio >= 1.2) bits.push(`成交略放大（平时 ${ratio.toFixed(1)} 倍）`);
    else bits.push(`成交平稳（平时 ${ratio.toFixed(1)} 倍）`);
  }
  if (Number.isFinite(week) && Math.abs(week) >= 5) {
    bits.push(`一周${week >= 0 ? "涨" : "跌"} ${Math.abs(week).toFixed(1)}%`);
  }
  if (Number.isFinite(day) && Math.abs(day) >= 3) {
    bits.push(`报价日${day >= 0 ? "涨" : "跌"} ${Math.abs(day).toFixed(1)}%`);
  }
  return bits.join("、");
}

// 是否建议关注：与行业观察（market-lenses.qualityPass）采用同一质量门禁口径，
// 避免 V / MA 等高净利率高 ROE 轻资产龙头在「热度前三」和「行业观察」自相矛盾。
function usQualityEligibility(stock) {
  const fund = stock?.fund || stock || {};
  const availableChecks = [fund.revenueGrowth, fund.profitMargin, fund.roe, fund.operatingCashFlow]
    .filter((v) => v !== null && v !== undefined && v !== "" && Number.isFinite(Number(v)));
  if (availableChecks.length >= 2) {
    return qualityPass({ raw: { fund } });
  }
  if (fund.qualityView?.state === "passed") return true;
  if (fund.qualityView?.state === "failed") return false;
  return typeof fund.qualityEligible === "boolean" ? fund.qualityEligible : null;
}

function usAttentionNote(stock) {
  const fund = (stock && stock.fund) || {};
  if (usQualityEligibility(stock) === true) {
    const score = Number(fund.finalScore);
    return Number.isFinite(score) ? `质量达标 · 综合 ${Math.round(score)} 分` : "质量达标";
  }
  if (usQualityEligibility(stock) === false) return "质量不达标，热度高也不代表值得关注";
  return "质量数据不足，暂不给关注结论";
}

function usStocks(snapshot) {
  snapshot = degradeStaleActions(snapshot);
  const fundamentals = new Map((snapshot.us && snapshot.us.fundamentals ? snapshot.us.fundamentals : []).map((item) => [item.symbol, item]));
  return (snapshot.us && snapshot.us.stocks ? snapshot.us.stocks : []).map((stock) => {
    const rawFund = fundamentals.get(stock.symbol) || {};
    const fund = rawFund.grossMargin !== undefined
      ? { ...rawFund, grossMargin: cleanUsGrossMargin(stock.symbol, rawFund.grossMargin) }
      : rawFund;
    return { ...stock, fund, id: stock.symbol };
  });
}

function usRow(stock, group, badge) {
  const heat = Number(stock.heatScore);
  const hasHeat = Number.isFinite(heat);
  return {
    id: stock.symbol,
    market: "us",
    group,
    name: US_NAMES[stock.symbol] || stock.symbol,
    code: stock.symbol,
    badge,
    score: null,
    rank: null,
    scoreText: group === "hot" && hasHeat ? `热度 ${Math.round(heat)}` : (group === "pool" ? badge : "七姐妹"),
    rankText: badge,
    one: [
      signedPercent(stock.changePercent) || "涨跌待更新",
      group === "hot" && hasHeat ? `热度 ${Math.round(heat)}` : null,
      Number.isFinite(Number(stock.price)) ? money(stock.price) : null,
    ].filter(Boolean).join(" · "),
    raw: stock,
  };
}

// 美股池全部标的各一行：栏目页「全部」按离参考买入价远近排，要能看到并点开每一只，
// 不只是七姐妹和各个榜单里挑出来的那些。
const POOL_ITEMS_CACHE = typeof WeakMap === "function" ? new WeakMap() : null;
const ALL_ITEMS_CACHE = typeof WeakMap === "function" ? new WeakMap() : null;

function answersCacheStamp(s) {
  if (!s || typeof s !== "object") return "";
  return [
    s.updatedAt || "",
    s.revisionAt || "",
    s.actionsFresh === false ? "0" : "1",
    (s.gold && s.gold.answer && s.gold.answer.action) || "",
    (s.us && s.us.stocks && s.us.stocks.length) || 0,
    (s.aShare && s.aShare.quotes && s.aShare.quotes.length) || 0,
    (s.hk && s.hk.listings && s.hk.listings.length) || 0,
    (s.hk && s.hk.history && s.hk.history.length) || 0,
    (s.investors && s.investors.length) || 0,
  ].join("|");
}

function usPoolItems(snapshot) {
  const degraded = degradeStaleActions(snapshot);
  if (POOL_ITEMS_CACHE && degraded && typeof degraded === "object") {
    const stamp = answersCacheStamp(degraded);
    const entry = POOL_ITEMS_CACHE.get(degraded);
    if (entry && entry.stamp === stamp && entry.usPool) return entry.usPool.slice();
    const built = usStocks(degraded).map((stock) => usRow(stock, "pool", "美股池"));
    POOL_ITEMS_CACHE.set(degraded, { ...(entry || {}), stamp, usPool: built });
    return built.slice();
  }
  return usStocks(degraded).map((stock) => usRow(stock, "pool", "美股池"));
}

function usItems(snapshot) {
  const stocks = usStocks(snapshot);
  const make = usRow;
  const bySymbol = new Map(stocks.map((item) => [item.symbol, item]));
  const seven = MAGNIFICENT_SEVEN.map((symbol) => bySymbol.get(symbol)).filter(Boolean).map((item) => make(item, "seven", "七姐妹"));
  const mag7 = mag7Context(seven);
  seven.forEach((item) => {
    item.lenses = mag7Lenses(item, mag7);
  });
  const heatPool = stocks.filter((stock) => stock.heatScore !== null && stock.heatScore !== undefined && stock.heatScore !== "" && Number.isFinite(Number(stock.heatScore)));
  const rankedHeat = [...heatPool]
    .sort((left, right) => number(right.heatScore) - number(left.heatScore));
  const hot = rankedHeat.slice(0, 3)
    .map((item) => {
      const row = make(item, "hot", "热度前三");
      const driver = usHeatDriver(item);
      // 原来这行只有「-4.37% · 热度 100 · $305.80」，回答不了「为什么火热」。
      row.heatDriver = driver;
      row.attentionNote = usAttentionNote(item);
      row.one = [
        Number.isFinite(Number(item.heatScore)) ? `热度 ${Math.round(Number(item.heatScore))}` : null,
        driver || null,
        row.attentionNote,
      ].filter(Boolean).join(" · ");
      return row;
    });
  // 热度前十 / 性价比观察：同一标的可出现在多个研究榜，列表按 group 过滤。
  const hot10 = [...heatPool]
    .sort((left, right) => number(right.heatScore) - number(left.heatScore))
    .slice(0, 10)
    .map((item, index) => {
      const row = make(item, "hot10", `热度第${index + 1}`);
      row.rank = index + 1;
      row.rankText = `热度观察第 ${index + 1}`;
      row.one = [
        signedPercent(item.changePercent) || "涨跌待更新",
        Number.isFinite(Number(item.heatScore)) ? `热度 ${Math.round(Number(item.heatScore))}` : null,
        Number.isFinite(Number(item.price)) ? money(item.price) : null,
        "热度≠买入信号",
      ].filter(Boolean).join(" · ");
      return row;
    });
  const value = [...stocks]
    .map((item) => {
      const draft = make(item, "value", "性价比观察");
      const scored = usScore(draft);
      return { item, draft, score: scored.score };
    })
    .filter((entry) => entry.score != null)
    .sort((left, right) => Number(right.score) - Number(left.score))
    .slice(0, 10)
    .map((entry, index) => {
      const row = entry.draft;
      row.group = "value";
      row.badge = `性价比 ${entry.score}`;
      row.score = entry.score;
      row.rank = index + 1;
      row.scoreText = `${entry.score} 分`;
      row.rankText = `性价比第 ${index + 1}`;
      row.one = [
        `${entry.score} 分`,
        signedPercent(entry.item.changePercent) || null,
        Number.isFinite(Number(entry.item.price)) ? money(entry.item.price) : null,
        "研究排序，非收益承诺",
      ].filter(Boolean).join(" · ");
      return row;
    });
  const industry = stocks
    .filter((item) => !MAGNIFICENT_SEVEN.includes(item.symbol))
    .map((item) => make(item, "industry", "行业观察"))
    .filter((item) => industryWatchEligible(item))
    .map((item) => ({ item, score: usScore(item).score }))
    .filter((entry) => entry.score != null)
    .sort((left, right) => Number(right.score) - Number(left.score))
    .slice(0, 5)
    .map((entry, index) => {
      const row = entry.item;
      row.rank = index + 1;
      row.score = entry.score;
      row.badge = `行业 ${entry.score}`;
      row.rankText = `行业观察第 ${index + 1}`;
      row.one = [
        `${entry.score} 分`,
        signedPercent(row.raw.changePercent) || null,
        Number.isFinite(Number(row.raw.price)) ? money(row.raw.price) : null,
        "行业观察，非买入信号",
      ].filter(Boolean).join(" · ");
      return row;
    });
  return [...seven, ...hot, ...hot10, ...value, ...industry];
}

function fallbackHoldingChangeLabel(live, profile) {
  const src = `${(live && live.source) || ""} ${(profile && profile.report) || ""} ${(profile && profile.sourceName) || ""}`;
  if (/月度|月报|Factsheet/i.test(src)) return "月报持有";
  if (/半年报/i.test(src)) return "半年报持有";
  if (/季报|定期报告/i.test(src)) return "季报持有";
  return live && live.isLive ? "变化待核验" : "公开持有";
}

function smartMoneyItems(snapshot) {
  const liveById = new Map((snapshot.investors || []).map((item) => [item.id, item]));
  return SMART_MONEY_PROFILES.map((profile) => {
    const live = liveById.get(profile.id);
    const defaultChange = fallbackHoldingChangeLabel(live, profile);
    const holdings = live && Array.isArray(live.holdings)
      ? live.holdings.slice(0, 10).map((holding) => ({
          ticker: holding.ticker,
          name: holding.issuer || holding.ticker,
          // 结论句里点名用的短名（NTRA → Natera、TSM → 台积电）；strategy-signals 不能 require 本文件。
          shortName: tickerShortZh(holding.ticker, holding.issuer),
          weight: holding.weight,
          value: holding.value,
          shares: holding.shares,
          changeLabel: readableChangeLabel(holding.changeLabel) || defaultChange,
          interpretation: "报告有滞后，只能当学习样本，不能当明天的买卖单。",
          putCall: holding.putCall || null,
        }))
      : (profile.holdings || []).map(([ticker, name, weight, changeLabel, interpretation]) => ({ ticker, name, shortName: tickerShortZh(ticker, name), weight, changeLabel, interpretation, putCall: null }));
    return {
      id: profile.id,
      market: "guru",
      group: profile.group,
      name: profile.name,
      code: "",
      badge: profile.performanceValue || profile.marketLabel,
      score: null,
      rank: profile.order,
      scoreText: `${holdings.length}只持仓`,
      rankText: annualRank(profile) ? `第 ${annualRank(profile).rank}/${annualRank(profile).count}` : "",
      one: `原因：${String(profile.why || "公开可核验").slice(0, 36)}｜学法：${String(profile.how || "学框架不照抄").slice(0, 28)}`,
      raw: {
        ...live,
        profile,
        holdings,
        sold: Array.isArray(live?.sold) ? live.sold : [],
        reportDate: live?.reportDate || profile.report || "以最新公开报告为准",
        filingDate: live?.filingDate || profile.report || "以原始文件为准",
        source: live?.source || profile.sourceName,
      },
    };
  });
}

function goldItems(snapshot) {
  const gold = snapshot.gold || {};
  const answer = gold.answer || {};
  const scores = answer.scores || {};
  const internationalScore = Number(scores.international?.score ?? answer.internationalScore);
  const domesticScore = Number(scores.domestic?.score ?? answer.domesticScore);
  const plan = goldPlanView(answer.pricePlan);
  const international = gold.quotes?.international;
  const domestic = gold.quotes?.domestic;
  const intlPrice = Number(international?.price);
  const domPrice = Number(domestic?.price);
  const quoteLine = Number.isFinite(intlPrice) && Number.isFinite(domPrice)
    ? `国际金 ${intlPrice.toFixed(0)} 美元/盎司 · 人民币金 ${domPrice.toFixed(0)} 元/克`
    : "国际金与人民币金资料待核验";
  const buyIntl = formatRange(plan.internationalWatch);
  const sellIntl = formatRange(plan.internationalUpper);
  const riskIntl = formatRange(plan.internationalRisk);
  const buyCny = formatRange(plan.domesticWatch, 1);
  const sellCny = formatRange(plan.domesticUpper, 1);
  const action = "历史走势参考";
  const rows = [
    [
      "track",
      "track",
      "黄金历史走势",
      action,
      [
        action,
        Number.isFinite(Number(international?.percentile180)) ? `半年位 ${Number(international.percentile180)}%` : null,
        Number.isFinite(Number(international?.price)) ? `国际金 ${Number(international.price).toFixed(0)}` : null,
        Number.isFinite(domPrice) ? `人民币金 ${domPrice.toFixed(0)}` : null,
        Number.isFinite(internationalScore) ? `国际金观察分 ${internationalScore}` : null,
        Number.isFinite(domesticScore) ? `人民币金观察分 ${domesticScore}` : null,
      ].filter(Boolean).join(" · "),
    ],
    [
      "plan",
      "plan",
      "历史区间对照",
      "历史样本",
      quoteLine,

    ],
  ];
  return rows.map(([id, group, name, badge, one]) => ({
    id,
    market: "gold",
    group,
    name,
    code: id === "plan" ? "观察区" : "黄金",
    badge,
    score: id === "track" ? (Number.isFinite(Number(answer.score)) ? Number(answer.score) : null) : null,
    rank: 1,
    one,
    raw: { ...gold, view: id },
  }));
}

function finiteOrNaN(value) {
  if (value === null || value === undefined || value === "") return NaN;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : NaN;
}

function effectiveAShareYields(raw = {}) {
  const verified = finiteOrNaN(raw.historicalDividendYield && raw.historicalDividendYield.yieldPercent);
  const rawCurrent = finiteOrNaN(raw.currentDividendYield);
  const rawSustain = finiteOrNaN(
    raw.sustainableDividendYield != null
      ? raw.sustainableDividendYield
      : raw.financials && raw.financials.sustainableDividendYield,
  );
  if (Number.isFinite(verified) && verified > 0) {
    const ratio = Number.isFinite(rawCurrent) && rawCurrent > 0 && Number.isFinite(rawSustain) && rawSustain > 0
      ? Math.min(1, Math.max(0.5, rawSustain / rawCurrent))
      : 0.9;
    return { yieldNow: verified, yieldSustain: verified * ratio };
  }
  return { yieldNow: rawCurrent, yieldSustain: rawSustain };
}

function aShareDetailFallback(snapshot, id) {
  const normalize = (value) => String(value || "")
    .toUpperCase()
    .replace(/\.(SH|SZ)$/i, "")
    .replace(/^A-/, "");
  const wanted = normalize(id);
  const fundHit = (snapshot.aShare?.funds || []).find((item) => normalize(item.code) === wanted);
  if (fundHit) {
    const raw = {
      ...fundHit,
      code: fundHit.code,
      name: fundHit.name || "红利ETF",
      shortName: fundHit.shortName || "红利ETF",
      assetType: "fund",
      fundType: fundHit.fundType || "ETF",
      trackingIndex: fundHit.trackingIndex || "红利指数",
      fundManager: fundHit.fundManager || "基金管理人",
      financials: fundHit.financials || {},
    };
    const priceText = Number.isFinite(Number(raw.currentPrice))
      ? `现价 ${Number(raw.currentPrice).toFixed(3)}`
      : "价格待更";
    return {
      id: String(raw.code).replace(/\.(SH|SZ)$/i, ""),
      market: "a",
      group: "steady",
      name: raw.name,
      code: raw.code,
      badge: "红利ETF",
      score: null,
      rank: null,
      scoreText: "红利ETF",
      rankText: "指数化收息",
      one: `${priceText} · 指数化收息 · 分红看公告`,
      lenses: ["core"],
      raw,
    };
  }
  const quote = (snapshot.aShare?.quotes || []).find((item) => normalize(item.code) === wanted);
  if (!quote) return null;
  const financials = (snapshot.aShare?.fundamentals || []).find((item) => item.code === quote.code) || {};
  const raw = { ...quote, financials };
  raw.historicalDividendYield = getHistoricalDividendYield(raw);
  const score = aShareObserveScore(raw);
  const { yieldNow, yieldSustain } = effectiveAShareYields(raw);
  const fcf = Number(financials.freeCashFlow);
  const cashOk = Number.isFinite(fcf) ? fcf > 0 : true;
  const coverOk = Number.isFinite(yieldNow) && Number.isFinite(yieldSustain)
    ? yieldSustain >= yieldNow * 0.75
    : Number.isFinite(yieldSustain);
  const badge = score != null && score >= 72 && cashOk && coverOk
    ? "优等收息"
    : Number.isFinite(yieldNow) && yieldNow >= 5 && (!coverOk || !cashOk || (score != null && score < 55))
      ? "高息待核"
      : "稳健收息";
  return {
    id: String(quote.code).replace(/\.(SH|SZ)$/i, ""),
    market: "a",
    group: "detail-only",
    name: cleanAShareName(quote.code, quote.name),
    code: quote.code,
    badge,
    score,
    rank: null,
    scoreText: score != null ? `观察分 ${score}` : badge,
    rankText: Number.isFinite(yieldNow) ? `${yieldNow.toFixed(1)}%` : "股息待更",
    one: [
      Number.isFinite(yieldNow) ? `${yieldNow.toFixed(1)}%` : "股息待更",
      Number.isFinite(yieldSustain) ? `可持续 ${yieldSustain.toFixed(1)}%` : null,
      score != null ? `观察分 ${score}` : null,
    ].filter(Boolean).join(" · "),
    raw,
  };
}

// 观察分里「分红能不能持续」那几项。抽出来是因为分红稳定性排序要用同一套口径，
// 不该另立一份权重；每项返回 { score, weight }，权重就是观察分里原本的那个。
function aShareCoverTerm(raw) {
  const { yieldNow, yieldSustain } = effectiveAShareYields(raw);
  if (!Number.isFinite(yieldNow) || !Number.isFinite(yieldSustain) || yieldNow <= 0) return null;
  return { score: Math.min(1.2, Math.max(0, yieldSustain / yieldNow)) * 85, weight: 0.14 };
}
function aShareCashTerm(financials) {
  const fcf = finiteOrNaN(financials.freeCashFlow);
  if (Number.isFinite(fcf)) return { score: fcf > 0 ? 82 : 18, weight: 0.18 };
  const ocf = finiteOrNaN(financials.operatingCashFlow);
  if (Number.isFinite(ocf)) return { score: ocf > 0 ? 70 : 25, weight: 0.12 };
  return null;
}
function aShareConversionTerm(financials) {
  const conversion = finiteOrNaN(financials.cashConversion);
  if (!Number.isFinite(conversion)) return null;
  return { score: Math.min(100, Math.max(15, conversion * 38)), weight: 0.14 };
}
function aShareRoeTerm(financials) {
  const roe = finiteOrNaN(financials.roe);
  if (!Number.isFinite(roe)) return null;
  return { score: Math.min(100, Math.max(20, roe * 4)), weight: 0.1 };
}
function aBankProfitTerm(financials) {
  const npg = finiteOrNaN(financials.netProfitGrowth);
  if (!Number.isFinite(npg)) return null;
  const score = npg >= 0 ? 82 : (npg >= -5 ? 60 : 30);
  return { score, weight: 0.18 };
}
function aBankPayoutTerm(financials, raw) {
  const payout = finiteOrNaN(financials.payoutRatio);
  if (Number.isFinite(payout) && payout > 0) {
    const score = payout <= 55 ? 84 : (payout <= 70 ? 68 : 38);
    return { score, weight: 0.14 };
  }
  const stab = aShareDividendStability(raw);
  if (stab != null) return { score: Math.min(100, Math.max(35, stab)), weight: 0.14 };
  return null;
}
function weightedScore(terms) {
  let total = 0;
  let weight = 0;
  terms.filter(Boolean).forEach((term) => {
    total += term.score * term.weight;
    weight += term.weight;
  });
  if (!weight) return null;
  return Math.max(0, Math.min(100, Math.round(total / weight)));
}

function aShareObserveScore(raw = {}) {
  const financials = raw.financials || {};
  const { yieldNow, yieldSustain } = effectiveAShareYields(raw);
  const isBank = isABankCode(raw);
  return weightedScore([
    Number.isFinite(yieldSustain) ? { score: Math.min(100, yieldSustain * 11), weight: 0.22 } : null,
    Number.isFinite(yieldNow) ? { score: Math.min(100, yieldNow * 10), weight: 0.16 } : null,
    aShareCoverTerm(raw),
    isBank ? aBankProfitTerm(financials) : aShareCashTerm(financials),
    isBank ? aBankPayoutTerm(financials, raw) : aShareConversionTerm(financials),
    aShareRoeTerm(financials),
  ]);
}

// 只比较最近五个完整所属年度的真实现金分配。缺年/无法比较时不评分，
// 不以现金流或ROE代替分红记录，也不把未来除息记录计入历史。
function aShareDividendStability(raw = {}) {
  return getDividendStability(raw).score;
}

function buildAShareStockPool(snapshot) {
  const fundamentals = new Map((snapshot.aShare && snapshot.aShare.fundamentals ? snapshot.aShare.fundamentals : []).map((item) => [item.code, item]));
  const quotes = snapshot.aShare && snapshot.aShare.quotes ? snapshot.aShare.quotes : [];

  return quotes.map((item) => {
    const financials = fundamentals.get(item.code) || {};
    const raw = { ...item, financials };
    raw.historicalDividendYield = getHistoricalDividendYield(raw);
    const score = aShareObserveScore(raw);
    const { yieldNow, yieldSustain } = effectiveAShareYields(raw);
    const fcf = finiteOrNaN(financials.freeCashFlow);
    const hasYield = Number.isFinite(yieldNow);
    const hasSustain = Number.isFinite(yieldSustain);
    const isBank = isABankCode(raw);
    const cashOk = isBank
      ? (!Number.isFinite(finiteOrNaN(financials.netProfitGrowth)) || Number(financials.netProfitGrowth) >= -5)
      : (Number.isFinite(fcf) ? fcf > 0 : true);
    const coverOk = hasYield && hasSustain ? yieldSustain >= yieldNow * 0.75 : hasSustain;

    let group = "steady";
    let badge = "稳健收息";
    if (score != null && score >= 72 && cashOk && coverOk) {
      group = "prime";
      badge = "优等收息";
    } else if (hasYield && yieldNow >= 5 && (!coverOk || !cashOk || (score != null && score < 55))) {
      group = "watch";
      badge = "高息待核";
    } else if (score != null && score < 45) {
      group = "watch";
      badge = "高息待核";
    }

    const historical = raw.historicalDividendYield;
    const yieldText = historical ? `历史股息率 ${historical.yieldPercent.toFixed(2)}%` : "历史股息率暂缺";
    const scoreText = score != null ? `观察分 ${score}` : null;
    const stability = aShareDividendStability(raw);
    const stabilityText = stability != null ? `分红稳定性 ${stability}` : null;

    const row = {
      id: String(item.code).replace(/\.(SH|SZ)$/i, ""),
      market: "a",
      group,
      name: cleanAShareName(item.code, item.name),
      code: item.code,
      badge,
      score,
      _stability: stability,
      rank: null,
      scoreText: scoreText || badge,
      rankText: yieldText,
      one: [yieldText, stabilityText].filter(Boolean).join(" · "),
      raw,
    };
    row.lenses = aShareLenses(row);
    return row;
  });
}

function allAShareStockItems(snapshot) {
  const degraded = degradeStaleActions(snapshot);
  if (POOL_ITEMS_CACHE && degraded && typeof degraded === "object") {
    const stamp = answersCacheStamp(degraded);
    const entry = POOL_ITEMS_CACHE.get(degraded);
    if (entry && entry.stamp === stamp && entry.aPool) return entry.aPool.slice();
    const built = buildAShareStockPool(degraded);
    POOL_ITEMS_CACHE.set(degraded, { ...(entry || {}), stamp, aPool: built });
    return built.slice();
  }
  return buildAShareStockPool(degraded);
}

function aShareItems(snapshot) {
  const stockItems = buildAShareStockPool(snapshot);

  const makeFundItem = (source = {}) => {
    const raw = {
      ...source,
      code: source.code || "515180.SH",
      name: source.name || "易方达中证红利ETF",
      shortName: source.shortName || "红利ETF",
      assetType: "fund",
      fundType: source.fundType || "ETF",
      trackingIndex: source.trackingIndex || "中证红利指数",
      fundManager: source.fundManager || "易方达基金",
      researchView: source.researchView || {
        state: "review",
        label: "ETF待核",
        note: "价格已接入，基金公告与分红记录仍需补齐。",
      },
      financials: source.financials || {},
    };
    const priceText = Number.isFinite(Number(raw.currentPrice))
      ? `现价 ${Number(raw.currentPrice).toFixed(3)}`
      : "价格待更";
    return {
      id: String(raw.code).replace(/\.(SH|SZ)$/i, ""),
      market: "a",
      group: "steady",
      name: raw.name,
      code: raw.code,
      badge: "红利ETF",
      score: null,
      rank: null,
      scoreText: "红利ETF",
      rankText: "指数化收息",
      one: `${priceText} · 指数化收息 · 分红看公告`,
      lenses: ["core"],
      raw,
    };
  };

  // 两榜分别按实际数据覆盖决定资格，缺数据不以旧估计值补齐。
  const markTop5 = (pool, score, lens) => [...pool]
    .sort((left, right) => score(right) - score(left) || String(left.code).localeCompare(String(right.code)))
    .slice(0, 5)
    .forEach((item, index) => {
      item.lenses = [...(item.lenses || []), lens];
      item.lensRank = { ...(item.lensRank || {}), [lens]: index + 1 };
    });
  markTop5(stockItems.filter((item) => item._stability !== null),
    (item) => item._stability, "stable5");
  markTop5(stockItems.filter((item) => item.raw.historicalDividendYield),
    (item) => item.raw.historicalDividendYield.yieldPercent, "yield5");
  const stockByCode = new Map(stockItems.map((item) => [item.code, item]));
  const fundSource = (snapshot.aShare && snapshot.aShare.funds || [])
    .find((item) => String(item.code || "").replace(/\.(SH|SZ)$/i, "") === "515180")
    || { code: "515180.SH" };
  const fixedItems = A_SHARE_FIXED_ORDER.map((code) => (
    code === "515180.SH" ? makeFundItem(fundSource) : stockByCode.get(code)
  )).filter(Boolean);
  // 上了榜的必须整组进样本，否则点开「分红稳定性 前五」只看到其中三只。
  const rankedItems = stockItems.filter((item) => (
    !A_SHARE_FIXED_ORDER.includes(item.code)
    && (item.lenses || []).some((lens) => lens === "stable5" || lens === "yield5")
  ));
  const selectedCodes = new Set([...A_SHARE_FIXED_ORDER, ...rankedItems.map((item) => item.code)]);
  const autoItems = stockItems
    .filter((item) => !selectedCodes.has(item.code))
    .sort((left, right) => {
      const leftFinancials = left.raw.financials || {};
      const rightFinancials = right.raw.financials || {};
      const leftCash = Number(leftFinancials.freeCashFlow) > 0 ? 1 : 0;
      const rightCash = Number(rightFinancials.freeCashFlow) > 0 ? 1 : 0;
      if (rightCash !== leftCash) return rightCash - leftCash;
      return number(right.score) - number(left.score);
    });
  // 样本量以 10 为准，但两个榜单占满之后不够放就跟着榜单走——名额让给排名，
  // 而不是让排名缺人。
  const mustHave = fixedItems.length + rankedItems.length;
  const sample = [
    ...fixedItems,
    ...rankedItems,
    ...autoItems.slice(0, Math.max(0, A_SHARE_SAMPLE_COUNT - mustHave)),
  ].slice(0, Math.max(A_SHARE_SAMPLE_COUNT, mustHave));
  // 同上：栏目页那格「收息样本 10」点开落在「优等收息」，而优等只有 1 只。
  // 前台真正在展示的就是这 10 只，补一个合集让格子和落地页对得上。
  sample.forEach((item) => {
    item.lenses = [...(item.lenses || []), "sample"];
  });
  return sample;
}

function allItems(snapshot, market) {
  snapshot = degradeStaleActions(snapshot);
  if (ALL_ITEMS_CACHE && snapshot && typeof snapshot === "object") {
    const stamp = answersCacheStamp(snapshot);
    let bucket = ALL_ITEMS_CACHE.get(snapshot);
    if (!bucket || bucket.stamp !== stamp) {
      bucket = { stamp, byMarket: Object.create(null) };
      ALL_ITEMS_CACHE.set(snapshot, bucket);
    }
    if (bucket.byMarket[market]) return bucket.byMarket[market].slice();
    let built = [];
    if (market === "hk") built = hkItems(snapshot);
    else if (market === "us") built = usItems(snapshot);
    else if (market === "a") built = aShareItems(snapshot);
    else if (market === "gold") built = goldItems(snapshot);
    else if (market === "guru") built = [...smartMoneyItems(snapshot), ...guruOverlapItems(snapshot)];
    bucket.byMarket[market] = built;
    return built.slice();
  }
  if (market === "hk") return hkItems(snapshot);
  if (market === "us") return usItems(snapshot);
  if (market === "a") return aShareItems(snapshot);
  if (market === "gold") return goldItems(snapshot);
  if (market === "guru") return [...smartMoneyItems(snapshot), ...guruOverlapItems(snapshot)];
  return [];
}

function groupDefinitions(snapshot, market) {
  const items = allItems(snapshot, market);
  let definitions;
  if (market === "hk") {
    definitions = [
      // catalog:false —— 只作为「在售 N」那一格的落地页，不在栏目页的分档卡里
      // 再占一张，免得和下面三档重复计数。
      ["live", "在售新股", "值得打 / 暂缓观察 / 暂不建议，全部在售", false],
      ["worth", "值得打", "先核一手与风险"],
      ["caution", "暂缓观察", "先看热度"],
      ["avoid", "暂不建议", "风险偏多"],
      ["leverage", "高杠杆观察", "值得打且拥挤度不高，默认仍是一手", false],
      // catalog:false —— 只作为「中签后」那一格的落地页，不再单占一张分档卡。
      ["settled", "已配发", "申购已结束，暗盘/首日观察中", false],
      ["cancelled", "发行已取消", "无法申购"],
      ["ended", "已结束", "历史样本对照：暗盘·首日·五日"],
    ];
  } else if (market === "us") {
    definitions = [
      ["seven", "七姐妹", "长期关注七巨头"],
      ["cheap7", "低估七姐妹", "质量过关且估值相对不贵", false],
      ["risk7", "风险七姐妹", "估值/位置/质量冲突", false],
      ["hold7", "长期观察", "质量达标，可作长期样本", false],
      ["hot", "热度前三", "近期热度最高"],
      ["hot10", "热度前十", "公开热度横向比较，热度≠买入信号"],
      ["value", "性价比观察", "质量·估值·热度综合排序，非收益承诺"],
      ["industry", "行业观察", "非七姐妹里质量与分数同时过关"],
    ];
  } else if (market === "a") {
    definitions = [
      ["stable5", "分红稳定性 前五", "近五个所属年度按未减息次数评分，同分按代码排列"],
      ["yield5", "分红收益性 前五", "年度税前分红除以历史股价，不代表未来收益"],
      ["sample", "收息样本", "前台在展示的全部收息研究样本", false],
      ["prime", "优等收息", "股息可持续+现金支撑"],
      ["steady", "稳健收息", "综合观察分中等"],
      ["watch", "高息待核", "高息但现金/可持续偏弱"],
      ["core", "底仓长期", "水电/银行/通信等现金流角色", false],
      ["cycle", "周期短持", "煤炭/油气/钢铁等景气角色", false],
      ["add", "加大观察", "股息回推价已到加大区", false],
      ["trim", "兑现观察", "股息被价格压缩后的兑现区", false],
    ];
  } else if (market === "gold") {
    definitions = [
      ["track", "现在怎么做", "偏买 / 观望 / 回避"],
      ["plan", "观察区参考", "观察低位 / 观察上沿 / 风险下沿"],
    ];
  } else {
    definitions = [
      ["hk", "港股 · 3 个", "公开长期年化排序"],
      ["us", "美股 · 9 个", "公开长期年化排序"],
      ["a", "A股 · 3 个", "公开长期年化排序"],
      ["overlap", "交叉重叠", "多机构共同持有"],
    ];
  }
  return definitions.map(([id, title, one, catalog]) => ({
    id,
    title,
    one,
    catalog: catalog !== false,
    count: items.filter((item) => matchesGroup(item, id)).length,
  }));
}

const US_SLEEVE_META = {
  VOO: {
    zhName: "标普500 ETF",
    shortName: "标普500 ETF",
    shortTag: "美股大盘底仓",
    defaultEr: 0.03,
    tracking: "标普500指数（500家全美龙头）",
    issuer: "Vanguard 先锋领航",
    freq: "按季派息",
    note: "一键买齐苹果、微软、英伟达等500家美国大盘龙头，年管理费低至0.03%，适合普通家庭长期免选股定投。",
  },
  QQQ: {
    zhName: "纳指100 ETF",
    shortName: "纳指100 ETF",
    shortTag: "科技龙头宽基",
    defaultEr: 0.20,
    tracking: "纳斯达克100指数（百强科技非金融）",
    issuer: "Invesco 景顺",
    freq: "按季派息",
    note: "集中持有纳斯达克前100家科技与创新龙头，弹性与波动均高于标普500，适合拉长周期分批定投。",
  },
  SCHD: {
    zhName: "美股红利 ETF",
    shortName: "美股红利 ETF",
    shortTag: "高息现金流",
    defaultEr: 0.06,
    tracking: "道琼斯美国红利100指数",
    issuer: "Charles Schwab 嘉信",
    freq: "按季派息",
    note: "严选连续10年以上稳定派息且盈利健康的100家美国成熟企业，兼顾季度美元股息与稳健慢牛。",
  },
  JEPQ: {
    zhName: "纳指备兑高息 ETF",
    shortName: "纳指高息 ETF",
    shortTag: "月度派息ETF",
    defaultEr: 0.35,
    tracking: "纳指100组合 + 备兑期权策略",
    issuer: "J.P. Morgan 摩根大通",
    freq: "按月派息",
    note: "持有纳指科技龙头并卖出看涨期权换取月度高现金派息；大牛市涨幅受限，适合侧重月度美元现金流。",
  },
  O: {
    zhName: "月月收租股 Realty Income",
    shortName: "月月收租股 O",
    shortTag: "商业地产月息",
    defaultEr: null,
    tracking: "美国零售与商业净租赁房产信托(REIT)",
    issuer: "Realty Income Corp",
    freq: "按月派息",
    note: "按月派发股息的美国商业地产信托龙头，租户以便利店、药房与超市为主，股价对美联储利率较敏感。",
  },
  SGOV: {
    zhName: "美元超短债 ETF",
    shortName: "美元短债 ETF",
    shortTag: "美元活钱管理",
    defaultEr: 0.09,
    tracking: "0–3个月美国短期国库券",
    issuer: "iShares 安硕(贝莱德)",
    freq: "按月派息",
    note: "底层为3个月内到期的美国短期国债，净值波动极小、按月派息，适合闲置美元备用金停泊。",
  },
};

function usSleeveItems(snapshot) {
  snapshot = degradeStaleActions(snapshot);
  const rawSleeves = Array.isArray(snapshot?.us?.sleeveQuotes) ? snapshot.us.sleeveQuotes : [];
  const snapFresh = !snapshot || snapshot.actionsFresh !== false;
  return rawSleeves
    .filter((q) => q && q.symbol && Number.isFinite(Number(q.price)) && Number(q.price) > 0)
    .map((q) => {
      const sym = String(q.symbol).trim().toUpperCase();
      const meta = US_SLEEVE_META[sym] || {
        zhName: q.name || sym,
        shortName: q.name || sym,
        shortTag: "美股基准ETF",
        tracking: q.name || sym,
        issuer: "美国公开挂牌基金",
        freq: "以基金公告为准",
        note: "一篮子美股资产分散配置工具，建议核对费率与跟踪标的。",
      };
      const itemFresh = snapFresh && Boolean(q.asOf && isActionFresh(q.asOf, Date.now(), "us"));
      return {
        id: sym,
        market: "us",
        group: "etf",
        lenses: ["etf"],
        code: sym,
        name: meta.zhName,
        badge: meta.shortTag,
        one: meta.note,
        raw: {
          ...q,
          symbol: sym,
          expenseRatio: q.expenseRatio != null ? q.expenseRatio : (meta.defaultEr ?? null),
          assetType: "etf",
          shortName: meta.shortName,
          etfMeta: meta,
          actionsFresh: itemFresh,
        },
      };
    });
}

const GURU_ID_ALIASES = {
  "VALUE-PARTNERS": "VALUE-PARTNERS-CLASSIC",
  "FIDELITY": "FIDELITY-CHINA-SPECIAL",
  "JPM-CHINA": "JPM-CHINA-GROWTH",
};

const US_INDEX_META = {
  SPX: {
    key: "spx",
    zhName: "标普500指数",
    shortName: "标普500指数",
    shortTag: "美股大盘基准",
    etfTicker: "VOO",
    etfHint: "对应宽基 VOO",
    tracking: "美国500家大盘龙头总市值加权",
    issuer: "标普道琼斯指数",
    freq: "指数点位",
    note: "衡量美股整体表现的核心基准，覆盖全美500家各行业龙头（可借道 VOO 低费率定投）。",
  },
  IXIC: {
    key: "ixic",
    zhName: "纳斯达克综合指数",
    shortName: "纳斯达克指数",
    shortTag: "科技成长基准",
    etfTicker: "QQQ",
    etfHint: "对应宽基 QQQ",
    tracking: "纳斯达克全部挂牌企业综合点位",
    issuer: "纳斯达克交易所",
    freq: "指数点位",
    note: "全球科技与创新龙头风向标，成长弹性与波动均高于标普500（可借道 QQQ 定投）。",
  },
  DJI: {
    key: "dji",
    zhName: "道琼斯工业指数",
    shortName: "道琼斯指数",
    shortTag: "蓝筹工业基准",
    etfTicker: "DIA / SCHD",
    etfHint: "30家超大型蓝筹",
    tracking: "美国30家盈利稳健的传统与科技蓝筹",
    issuer: "标普道琼斯指数",
    freq: "指数点位",
    note: "由30家历史悠久、现金流充沛的美国超大型蓝筹企业组成。",
  },
};

function usIndexItems(snapshot) {
  let gm = snapshot && snapshot.globalMarkets;
  if (!gm || !gm.indices) {
    try { gm = require("../data/shards/us").globalMarkets; } catch (_) {}
  }
  const indices = (gm && gm.indices) || {};
  const snapFresh = !snapshot || snapshot.actionsFresh !== false;
  return Object.entries(US_INDEX_META).map(([sym, meta]) => {
    const rawIdx = indices[meta.key];
    if (!rawIdx || !Number.isFinite(Number(rawIdx.price)) || !(Number(rawIdx.price) > 0)) return null;
    const series = Array.isArray(rawIdx.series) ? rawIdx.series : (Array.isArray(rawIdx.history) ? rawIdx.history : []);
    const closes = series
      .map((v) => (v && typeof v === "object" ? Number(v.close) : Number(v)))
      .filter((v) => Number.isFinite(v) && v > 0);
    const price = Number(rawIdx.price);
    const hi52 = Number.isFinite(Number(rawIdx.high52w)) ? Number(rawIdx.high52w) : (closes.length ? Math.max(...closes) : undefined);
    const lo52 = Number.isFinite(Number(rawIdx.low52w)) ? Number(rawIdx.low52w) : (closes.length ? Math.min(...closes) : undefined);
    const drawdown52w = (hi52 && price > 0) ? ((price - hi52) / hi52) * 100 : undefined;
    const itemFresh = snapFresh && Boolean(rawIdx.asOf ? isActionFresh(rawIdx.asOf, Date.now(), "us") || snapFresh : snapFresh);
    return {
      id: sym,
      market: "us",
      group: "index",
      lenses: ["index"],
      code: sym,
      name: meta.zhName,
      badge: meta.shortTag,
      one: meta.note,
      raw: {
        ...rawIdx,
        symbol: sym,
        price,
        history: series.length ? series : closes,
        klines: Array.isArray(rawIdx.klines) ? rawIdx.klines : [],
        weekKlines: Array.isArray(rawIdx.weekKlines) ? rawIdx.weekKlines : [],
        high52w: hi52,
        low52w: lo52,
        drawdown52w,
        assetType: "etf",
        isIndex: true,
        shortName: meta.shortName,
        etfMeta: meta,
        actionsFresh: itemFresh,
      },
    };
  }).filter(Boolean);
}

const GURU_QUOTE_ALIAS_RULES = [
  [/^(0?0?700(\.HK)?|TENCENT(\s+HOLDINGS?(\s+LTD)?)?|腾讯控股|腾讯)$/i, ["0700.HK", "0700"], "腾讯控股"],
  [/^(BABA|0?9988(\.HK)?|ALIBABA(\s+GROUP(\s+HOLDING\s+LTD)?)?|阿里巴巴(-W)?|阿里)$/i, ["BABA", "9988.HK"], "阿里巴巴"],
  [/^(PDD|PINDUODUO|PDD\s+HOLDINGS?(\s+INC)?|拼多多)$/i, ["PDD"], "拼多多"],
  [/^(MU|MICRON(\s+TECHNOLOGY(\s+INC)?)?|美光科技|美光)$/i, ["MU"], "美光科技"],
  [/^(BAC|BANK\s+OF\s+AMER(ICA)?(\s+CORP)?|美国银行|美银)$/i, ["BAC"], "美国银行"],
  [/^(300750(\.SZ)?|CATL|CONTEMPORARY\s+AMPEREX(\s+TECHNOLOGY)?|宁德时代)$/i, ["300750.SZ", "300750"], "宁德时代"],
  [/^(0?2318(\.HK)?|601318(\.SH)?|PING\s+AN(\s+INSURANCE(\s+H)?)?|中国平安)$/i, ["2318.HK", "2318"], "中国平安"],
  [/^(AXP|AMERICAN\s+EXPRESS(\s+CO)?|美国运通)$/i, ["AXP"], "美国运通"],
  [/^(KO|COCA[\s-]*COLA(\s+CO)?|可口可乐)$/i, ["KO"], "可口可乐"],
  [/^(600519(\.SH)?|KWEICHOW\s+MOUTAI|贵州茅台|茅台)$/i, ["600519.SH", "600519"], "贵州茅台"],
  [/^(0?0?981(\.HK)?|688981(\.SH)?|SMIC|SEMICONDUCTOR\s+MANUFACTURING|中芯国际)$/i, ["0981.HK", "0981"], "中芯国际"],
  [/^(0?3690(\.HK)?|MEITUAN|美团(-W)?)$/i, ["3690.HK", "3690"], "美团"],
];

function readGuruQuotesMap(snapshot) {
  let gq = snapshot && snapshot.guruQuotes;
  if (!gq || (typeof gq === "object" && !Array.isArray(gq) && !Object.keys(gq).length)) {
    try {
      const shard = require("../data/shards/guru");
      if (shard && shard.guruQuotes) gq = shard.guruQuotes;
    } catch (_) {}
  }
  if (!gq) return null;
  if (Array.isArray(gq)) {
    const map = Object.create(null);
    for (const entry of gq) {
      if (entry && (entry.symbol || entry.code)) {
        map[String(entry.symbol || entry.code).trim().toUpperCase()] = entry;
      }
    }
    return map;
  }
  return typeof gq === "object" ? gq : null;
}

function findGuruQuote(snapshot, rawTicker, rawName) {
  const quotes = readGuruQuotesMap(snapshot);
  if (!quotes) return null;
  const keys = Object.keys(quotes);
  if (!keys.length) return null;
  const upperMap = new Map();
  const strippedMap = new Map();
  const nameMap = new Map();
  for (const k of keys) {
    const q = quotes[k];
    if (!q || !Number.isFinite(Number(q.price)) || !(Number(q.price) > 0)) continue;
    const uKey = String(q.symbol || k).trim().toUpperCase();
    upperMap.set(uKey, { key: uKey, quote: q });
    upperMap.set(String(k).trim().toUpperCase(), { key: uKey, quote: q });
    const stripped = uKey.replace(/\.(HK|SH|SZ|US)$/i, "");
    if (stripped) {
      strippedMap.set(stripped, { key: uKey, quote: q });
      const noZero = stripped.replace(/^0+/, "");
      if (noZero && /^\d+$/.test(noZero)) strippedMap.set(noZero, { key: uKey, quote: q });
    }
    if (q.name) nameMap.set(String(q.name).trim().toUpperCase(), { key: uKey, quote: q });
  }
  const cleanTicker = String(rawTicker || "").trim().toUpperCase();
  const cleanName = String(rawName || "").replace(/（.*?）|\(.*?\)|看跌|看涨/g, "").trim();
  const tryLookup = (token) => {
    if (!token) return null;
    const u = String(token).trim().toUpperCase();
    if (upperMap.has(u)) return upperMap.get(u);
    const stripped = u.replace(/\.(HK|SH|SZ|US)$/i, "");
    if (strippedMap.has(stripped)) return strippedMap.get(stripped);
    const noZero = stripped.replace(/^0+/, "");
    if (noZero && /^\d+$/.test(noZero) && strippedMap.has(noZero)) return strippedMap.get(noZero);
    if (nameMap.has(u)) return nameMap.get(u);
    return null;
  };
  const direct = tryLookup(cleanTicker) || tryLookup(cleanName);
  if (direct) return direct;
  const cleanNameNorm = cleanName.replace(/[.,]/g, " ").replace(/\s+/g, " ").trim();
  for (const [pattern, candidates, zhLabel] of GURU_QUOTE_ALIAS_RULES) {
    if ((cleanTicker && pattern.test(cleanTicker)) || (cleanNameNorm && pattern.test(cleanNameNorm))) {
      for (const cand of candidates) {
        const hit = tryLookup(cand);
        if (hit) return { key: hit.key, quote: { ...hit.quote, name: hit.quote.name || zhLabel } };
      }
    }
  }
  return null;
}

function guruQuoteItem(snapshot, id, rawName) {
  const hit = findGuruQuote(snapshot, id, rawName);
  if (!hit || !hit.quote) return null;
  const q = hit.quote;
  const sym = hit.key;
  const inferredMarket = q.market
    || (/\.HK$/i.test(sym) ? "hk" : (/\.(SH|SZ)$/i.test(sym) ? "a" : "us"));
  const currency = q.currency
    || (inferredMarket === "hk" ? "HKD" : (inferredMarket === "a" ? "CNY" : "USD"));
  const prefix = currency === "HKD" ? "HK$" : (currency === "CNY" ? "¥" : "$");
  const marketTag = inferredMarket === "hk" ? "港股" : (inferredMarket === "a" ? "A股" : "美股");
  const price = Number(q.price);
  const priceText = Number.isFinite(price) && price > 0 ? `${prefix}${price.toFixed(2)}` : "";
  const chgText = signedPercent(q.changePercent) || "";
  const zhName = q.name || tickerShortZh(sym, rawName || sym) || sym;
  const klines = Array.isArray(q.klines) ? q.klines : [];
  const history = Array.isArray(q.history) && q.history.length
    ? q.history
    : klines.map((bar) => (Array.isArray(bar) ? Number(bar[3]) : Number(bar?.close ?? bar))).filter((v) => Number.isFinite(v) && v > 0);
  return {
    id: sym,
    market: "guru-stock",
    group: "guru-stock",
    name: zhName,
    code: sym,
    badge: `${marketTag} · 机构重仓`,
    score: null,
    rank: null,
    scoreText: "机构重仓",
    rankText: "",
    one: [priceText, chgText, "多机构公开披露重仓"].filter(Boolean).join(" · "),
    raw: {
      ...q,
      symbol: sym,
      code: sym,
      name: zhName,
      sourceMarket: inferredMarket,
      currency,
      currencyPrefix: prefix,
      price,
      klines,
      history,
      assetType: "guru-stock",
    },
  };
}

function findItem(snapshot, market, id) {
  snapshot = degradeStaleActions(snapshot);
  const rawNeedle = String(id || "").trim().toUpperCase();
  if (!rawNeedle) return null;
  if (market === "guru-stock") {
    const gqItem = guruQuoteItem(snapshot, id);
    if (gqItem) return gqItem;
    return findItem(snapshot, "us", id) || findItem(snapshot, "a", id) || findItem(snapshot, "hk", id) || null;
  }
  const needle = (market === "guru" && GURU_ID_ALIASES[rawNeedle]) ? GURU_ID_ALIASES[rawNeedle] : rawNeedle;
  const items = allItems(snapshot, market);
  const normalize = (value) => String(value || "")
    .toUpperCase()
    .replace(/\.(HK|SH|SZ|US)$/i, "")
    .replace(/^(HK|US|A)-/, "");
  const want = normalize(needle);
  const exact = items.find((item) => String(item.id).toUpperCase() === needle || normalize(item.id) === want);
  if (exact) return exact;
  const found = items.find((item) => {
    const candidates = [
      item.id,
      item.code,
      item.raw?.rawCode,
      item.raw?.code,
      item.raw?.symbol,
      item.raw?.stockCode,
      item.raw?.id,
    ].filter(Boolean).map(normalize);
    return candidates.includes(want);
  });
  if (found) return found;
  // A 股列表刻意只展示 10 个深度收息样本，但 20 个实时标的与全部 3 只红利 ETF 都必须能打开详情。
  if (market === "a") return aShareDetailFallback(snapshot, id) || guruQuoteItem(snapshot, id) || null;
  // 美股同理：全池股票、宽基/红利 ETF 及三大核心指数（SPX/IXIC/DJI）均支持直接打开详情。
  if (market === "us") {
    return usPoolItems(snapshot).find((item) => normalize(item.id) === want)
      || usSleeveItems(snapshot).find((item) => normalize(item.id) === want)
      || usIndexItems(snapshot).find((item) => normalize(item.id) === want)
      || guruQuoteItem(snapshot, id)
      || null;
  }
  if (market === "hk" || market === "guru") {
    return guruQuoteItem(snapshot, id) || null;
  }
  return null;
}

module.exports = {
  aShareDividendStability,
  usHeatDriver,
  usAttentionNote,
  usQualityEligibility,
  INVESTOR_NAMES,
  // 资讯流要给「没进任何分组、因而不在 allItems 里」的标的写中文名（公告涵盖
  // 的公司比分组多）。名字只能有一份，所以从这里导出，不要在别处再抄一张表。
  US_NAMES,
  tickerZhLabel,
  tickerShortZh,
  allItems,
  allAShareStockItems,
  findItem,
  findGuruQuote,
  guruQuoteItem,
  usPoolItems,
  usSleeveItems,
  usIndexItems,
  groupDefinitions,
  matchesGroup,
  money,
  formatRange,
  shortCompanyName,
  shortOrgName,
  shortOrgList,
  normalizeHkAction,
  HK_VERDICT_MAP,
};
