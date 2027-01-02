const { loadSnapshot } = require("../../data/store");
const { freshnessBanner } = require("../../utils/freshness-ui");
const { allItems, groupDefinitions, shortCompanyName, shortOrgName, matchesGroup, aShareDividendStability, tickerShortZh } = require("../../utils/answers");
const { goHome, openPage } = require("../../utils/nav");
const { setDetailSeed } = require("../../utils/nav-seed");
const { track } = require("../../utils/analytics");
const { RESEARCH_DISCLAIMER } = require("../../utils/disclaimer");
const { scoreForItem } = require("../../utils/strategy-score");
const { goldPlanView } = require("../../utils/market-lenses");
const { buildStrategySignal } = require("../../utils/strategy-signals");
const strategyEvidence = require("../../data/strategy-evidence");
const { buildHkHistoryStats, buildHkIndustryStats, buildHkSponsorStats } = require("../../utils/hk-history-stats");
const { donutSvg, toDataUri } = require("../../utils/svg-charts");
const { sampleSeries } = require("../../utils/sparkline");

function miniListSparkSvg(values, width = 136, height = 38) {
  const ptsRaw = sampleSeries((Array.isArray(values) ? values : []).map(Number).filter((v) => Number.isFinite(v) && v > 0), 16);
  if (ptsRaw.length < 2) return "";
  const lo = Math.min(...ptsRaw);
  const hi = Math.max(...ptsRaw);
  const span = Math.max(hi - lo, 1e-6);
  const padX = 4;
  const padY = 5;
  const plotW = width - padX * 2;
  const plotH = height - padY * 2;
  const stepX = plotW / (ptsRaw.length - 1);
  const coords = ptsRaw.map((v, i) => [
    Math.round(padX + i * stepX),
    Math.round((padY + (1 - (v - lo) / span) * plotH) * 2) / 2,
  ]);
  const d = coords.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x},${y}`).join("");
  const last = coords[coords.length - 1];
  const stroke = ptsRaw[ptsRaw.length - 1] >= ptsRaw[0] ? "#d84a3a" : "#1d8a5b";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">`
    + `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`
    + `<circle cx="${last[0]}" cy="${last[1]}" r="2.6" fill="${stroke}"/>`
    + `</svg>`;
  return toDataUri(svg);
}
const { marketSources } = require("../../utils/sources");
const { SMART_MONEY_PROFILES } = require("../../utils/smart-money");
const { marketReferenceAsOf } = require("../../utils/historical-reference");
// 页头那句「数据截至 …」和新闻资讯页共用同一个写法：同一份快照在两个页面上
// 说出来的时间必须是同一个。
const { asOfText } = require("../../utils/dates");
const { getDisplayMode } = require("../../utils/display-mode");

const MARKET_META = {
  hk: { label: "港股打新", icon: "/assets/home/hk.svg", tone: "hk" },
  us: { label: "美股指数", icon: "/assets/home/us.svg", tone: "us" },
  a: { label: "A股收息", icon: "/assets/home/a.svg", tone: "a" },
  gold: { label: "黄金投资", icon: "/assets/home/gold.svg", tone: "gold" },
  guru: { label: "名人持仓", icon: "/assets/home/guru.svg", tone: "guru" },
};

const HK_BADGE_SENTIMENT = { worth: "good", caution: "warn", avoid: "bad", settled: "muted", ended: "muted", cancelled: "muted" };
const A_BADGE_SENTIMENT = { prime: "good", watch: "warn" };

function badgeSentimentFor(market, group) {
  if (market === "hk") return HK_BADGE_SENTIMENT[group] || "";
  if (market === "a") return A_BADGE_SENTIMENT[group] || "";
  return "";
}

function hasNumber(value) {
  return value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value));
}

function performanceNumber(value) {
  return Number(String(value || "").match(/\d+(?:\.\d+)?/)?.[0] || 0);
}

// 取一段文案里出现的第一个数，用来判断两个标签是不是在说同一个数字。
function leadingNumber(text) {
  const hit = String(text || "").match(/\d+(?:\.\d+)?/);
  return hit ? Number(hit[0]) : null;
}

function comparisonMetric(item, market, group) {
  if (market === "us") {
    if ((item.group === "hot" || item.group === "hot10") && hasNumber(item.raw?.heatScore)) {
      return { value: Number(item.raw.heatScore), label: `热度 ${Number(item.raw.heatScore)}` };
    }
    if (item.group === "value" && hasNumber(item.score)) {
      return { value: Number(item.score), label: `性价比 ${Number(item.score)}` };
    }
    if (hasNumber(item.raw?.changePercent)) {
      const value = Number(item.raw.changePercent);
      return {
        value: Math.abs(value),
        label: `报价日 ${value >= 0 ? "+" : ""}${value.toFixed(1)}%`,
        tone: value < 0 ? "down" : "up",
      };
    }
  }
  if (market === "a") {
    if (group === "stable5") {
      const value = aShareDividendStability(item.raw);
      return value == null ? null : { value, label: `稳定性 ${value}分` };
    }
    const historical = item.raw?.historicalDividendYield;
    return historical ? { value: historical.yieldPercent, label: `历史股息率 ${historical.yieldPercent.toFixed(2)}%` } : null;
  }
  if (market === "gold") {
    const gold = item.raw || {};
    const answer = gold.answer || {};
    const international = gold.quotes?.international || {};
    if (item.id === "track") {
      if (hasNumber(answer.score)) {
        return { value: Number(answer.score), label: `观察分 ${Number(answer.score)}` };
      }
      if (hasNumber(international.percentile180)) {
        // percentile180 = 现价在近180日最低到最高之间的百分位；「半年位置 18%」读者不知道是什么的 18%。
        const pct = Number(international.percentile180);
        const where = pct >= 85 ? "贴近最高" : pct >= 65 ? "偏高" : pct <= 15 ? "贴近最低" : pct <= 35 ? "偏低" : "居中";
        return { value: pct, label: `近180日${where}` };
      }
    }
    if (item.id === "plan") {
      const plan = goldPlanView(answer.pricePlan);
      const buy = Number(plan.internationalWatch?.low || plan.internationalWatch?.high || 0);
      const sell = Number(plan.internationalUpper?.low || plan.internationalUpper?.high || 0);
      if (sell > 0) return { value: sell, label: `观察上沿 ${sell}` };
      if (buy > 0) return { value: buy, label: `观察低位 ${buy}` };
      if (hasNumber(international.price)) {
        return { value: Number(international.price), label: `国际金 ${Number(international.price).toFixed(0)}` };
      }
    }
  }
  if (market === "guru") {
    const value = performanceNumber(item.raw?.profile?.performanceValue);
    if (value > 0) {
      // performanceValue 本身就带「年化」二字（"13.2% 年化"、"约 7.6% 年化"），
      // 直接拼进 `表观年化 ${...}` 会读成"表观年化 13.2% 年化"。按解析出来的数
      // 重新写一遍，「约」这个不确定标记要留着，它是原文本来的意思。
      const approx = /约/.test(String(item.raw.profile.performanceValue)) ? "约 " : "";
      return { value, label: `公开年化 ${approx}${value.toFixed(1)}%` };
    }
    const perfAnn = Number(item.raw?.performance?.annualized);
    if (Number.isFinite(perfAnn) && perfAnn > 0) {
      return { value: perfAnn, label: `公开年化 ${perfAnn.toFixed(1)}%` };
    }
    const weight = Number(item.raw?.holdings?.[0]?.weight);
    if (Number.isFinite(weight) && weight > 0) {
      return { value: weight, label: `头号仓 ${weight.toFixed(1)}%` };
    }
    return null;
  }
  if (market === "hk" && hasNumber(item.outcomeValue)) {
    const value = Number(item.outcomeValue);
    return { value: Math.abs(value), label: item.scoreText, tone: value < 0 ? "down" : "up" };
  }
  if (hasNumber(item.score) && Number(item.score) > 0) {
    return { value: Number(item.score), label: `${Number(item.score)} 分` };
  }
  return null;
}

// 行里那一句事实，位置和新闻资讯页的 .news-row-body 一样，做的也是同一件事：
// 一句只属于这一条的话。
//
// item.one 是给首页那种「一行说完」的场景写的，把结论、关键数字全塞在一起。
// 搬进明细页的行里就重复了——徽章已经说过结论、右上角已经说过关键数字，再原样
// 铺一遍，同一个数字会在一行里出现两次，读的人以为是两个数。所以这里按"已经
// 显示过什么"把重复的段落摘掉，留下的才是这一行独有的事实。
//
// 注意这个函数只做减法：它不会拼出任何 one 里原本没有的内容。
function rowFact(item, market, shown) {
  if (market === "guru") {
    // 机构这一条的 one 是 `原因：<按36字硬切>｜学法：<按28字硬切>`，两半都切在
    // 词中间（"不要只因"、"复制前先剔"）。行里只放"原因"，用完整原文让它自然
    // 折行；"学法"在详情页有完整版，不该在这里露半句。
    return String(item.raw?.profile?.why || "").trim();
  }
  const parts = String(item.one || "").split(" · ").map((part) => part.trim()).filter(Boolean);
  return parts
    .filter((part) => {
      if (shown.badge && part === shown.badge) return false;
      if (part === "热度≠买入信号") return false;
      // 右上角写的是「今日 +3.2%」时，one 里那个 +3.21% 是同一件事的另一个小数位。
      if (shown.dropChange && /^[+-]\d/.test(part)) return false;
      // 右上角那句本身就原样出现在 one 里（港股已结束那条的「首日 -1.87%」
      // 两边一字不差），行里不该再抄一遍。
      if (shown.metricLabel && part === shown.metricLabel) return false;
      // 观察分已经作为独立的分数标签显示过。只掐掉一模一样的那个数，
      // 黄金的「国际金观察分 77」是另一个分，不能顺手带走。
      if (shown.score != null && (part === `观察分 ${shown.score}` || part === `${shown.score} 分`)) return false;
      // 光秃秃一个百分数（A股那条 one 开头的 "6.4%"）如果和右上角的对比数值
      // 是同一个值，只是小数位不同，也算说过了。
      if (shown.metricPercent != null && /^\d+(?:\.\d+)?%$/.test(part)) {
        if (Number(part.replace("%", "")).toFixed(1) === shown.metricPercent) return false;
      }
      return true;
    })
    .join(" · ");
}

function barScaleMax(comparable) {
  const values = comparable
    .map((item) => Number(item?.value || 0))
    .filter((value) => value > 0)
    .sort((left, right) => left - right);
  if (!values.length) return 0;
  const percentile = values[Math.min(values.length - 1, Math.floor(values.length * 0.75))];
  return Math.max(percentile, values[values.length - 1] / 3, 1);
}

Page({
  data: {
    displayMode: "simple",
    market: "hk",
    group: "worth",
    meta: MARKET_META.hk,
    title: "资料列表",
    groups: [],
    filters: [],
    items: [],
    itemsTotal: 0,
    itemsShown: [],
    showAllItems: false,
    sourcesOpen: false,
    source: "正在读取同步数据",
    freshness: freshnessBanner("正在读取同步数据", "fresh"),
    disclaimer: RESEARCH_DISCLAIMER,
    groupHelp: "",
    statsBanner: null,
    // 只有 hk 已结束分组会用到，其余分组恒为 null。
    hkStatsVisual: null,
    sourceLinks: [],
    dataAsOf: "",
    // 重合持仓的持有人明细。原来走 wx.showModal，但那个控件会把 content 里的
    // 换行当空格吞掉，五六家机构会连成一行——和栏目页的展开层同一套写法。
    holderSheet: null,
  },
  onLoad(options) {
    const market = MARKET_META[options.market] ? options.market : "hk";
    const defaultGroup = market === "a" ? "prime" : market === "gold" ? "track" : market === "us" ? "seven" : "worth";
    this.setData({
      displayMode: getDisplayMode(),
      market,
      group: options.group || defaultGroup,
      meta: MARKET_META[market],
    });
    this.refresh();
  },
  onShow() {
    const mode = getDisplayMode();
    if (mode !== this.data.displayMode) this.setData({ displayMode: mode });
  },
  onPullDownRefresh() { this.refresh(() => wx.stopPullDownRefresh(), true); },
  retryFreshness() { this.refresh(null, true); },
  refresh(done, force = false) {
    loadSnapshot((snapshot, source, meta = {}) => {
      const historical = require("../../config/product").dataMode === "historical-reference";
      const actionGroups = new Set(this.data.market === "a" ? ["add", "trim"] : this.data.market === "us" ? ["cheap7", "risk7"] : this.data.market === "gold" ? ["plan"] : []);
      const definitions = groupDefinitions(snapshot, this.data.market).filter((item) => item.count > 0
        && !(historical && actionGroups.has(item.id))
        && !(historical && this.data.market === "a" && !["stable5", "yield5", "sample"].includes(item.id)));
      const group = definitions.find((item) => item.id === this.data.group) || definitions[0];
      const activeGroup = group ? group.id : (historical && actionGroups.has(this.data.group) ? ({ a: "core", us: "seven", gold: "track" }[this.data.market]) : this.data.group);
      const rawItems = allItems(snapshot, this.data.market)
        .filter((item) => matchesGroup(item, activeGroup))
        // 分组自带名次时（A股两个「前五」榜）按名次排。行里那个 01–05 的序号
        // 是照顺序生成的，顺序不对序号就是假的。没名次的分组保持原顺序不动。
        .sort((left, right) => {
          const l = left.lensRank && left.lensRank[activeGroup];
          const r = right.lensRank && right.lensRank[activeGroup];
          if (l == null && r == null) return 0;
          if (l == null) return 1;
          if (r == null) return -1;
          return l - r;
        });
      const comparable = rawItems.map((item) => comparisonMetric(item, this.data.market, activeGroup));
      const maxValue = barScaleMax(comparable);
      const market = this.data.market;
      // 页头写着「七姐妹」、筛选条写着「七姐妹 7」，行里的徽章再写一遍「七姐妹」，
      // 同一个词在一屏上出现三次。只有一字不差的时候才收起来——徽章换个说法
      // （港股在「已结束」组里写的是「申购已结束」）就还是有信息，得留着。
      const groupTitle = group ? String(group.title || "").trim() : "";
      const items = rawItems.map((item, index) => {
        const visual = comparable[index];
        // A 股旧评级依赖未经核实的静态股息估算，不作为历史榜的判断。
        const scored = market === "a" ? { score: null } : scoreForItem(item);
        const strategy = market === "a" ? {} : buildStrategySignal(item, { evidence: strategyEvidence });
        // 0 分是"这条没打分"的占位，不是"研究下来给 0 分"。港股已结束的那些
        // 条目 publicAnswer.score 就是 0，照直写成「研究分 0」等于替它下了个
        // 根本没做过的结论。详情页早就是这么处理的（`item.score > 0` 才写分数），
        // 明细页跟上。
        const scoreLabel = scored.score != null && Number(scored.score) > 0
          ? `${scored.label} ${scored.score}`
          : "";
        const holdings = Array.isArray(item.raw?.holdings) ? item.raw.holdings.length : 0;

        // 机构持仓这一栏，徽章本身就是「13.2% 年化」。右上角再写一遍「表观年化
        // 13.2%」、底下再画一条同样按年化算长度的对比条，等于同一个数在一行里
        // 说三遍。这里只留徽章，右上角换成持仓只数，对比条不画——这一栏本来就是
        // 按年化排的序，位置本身已经把高低说清楚了。
        const metricLabel = market === "guru"
          ? (holdings > 0 ? `${holdings} 只持仓` : "")
          : (visual?.label || "");

        // 观察分和对比数值指着同一个数的情况（港股「研究分 77」对「77 分」、
        // 黄金「综合观察分 67」对「观察分 67」），只留带完整标签的那一个。
        const sameNumber = Boolean(
          scoreLabel
          && metricLabel
          && metricLabel.indexOf("分") >= 0
          && leadingNumber(scoreLabel) !== null
          && leadingNumber(scoreLabel) === leadingNumber(metricLabel),
        );
        const showMetric = Boolean(metricLabel) && !sameNumber;
        // 对比条画的是右上角那个数在本组里的相对高低。右上角要是没在写这个数，
        // 条就不画——一条没人解释的横杠只会让人猜。
        const showBar = Boolean(visual && maxValue > 0)
          && market !== "guru"
          && (showMetric || sameNumber);
        const metricPercent = /^[^\d+-]*[+-]?\d+(?:\.\d+)?%/.test(metricLabel)
          ? Number(metricLabel.match(/[+-]?\d+(?:\.\d+)?/)[0]).toFixed(1)
          : null;

        const rawBadge = market === "a" && item.raw?.assetType !== "fund"
          ? ""
          : (String(item.badge || "").trim() === groupTitle ? "" : item.badge);
        const dedupBadge = (rawBadge && showMetric && String(rawBadge).trim() === String(metricLabel).trim())
          || /^热度第\d+$/.test(String(rawBadge || "").trim())
          ? ""
          : rawBadge;
        const overlapZh = market === "guru" && item.group === "overlap"
          ? tickerShortZh(item.code, item.name)
          : "";

        const resolvedShortName = overlapZh || item.raw?.shortName || shortCompanyName(item.name, item.code || "标的", 8);
        const cleanCode = item.code && String(item.code).trim() !== String(resolvedShortName).trim()
          ? item.code
          : "";

        const rawHist = Array.isArray(item.raw?.history)
          ? item.raw.history.map((e) => Number(e?.close ?? e)).filter((v) => Number.isFinite(v) && v > 0)
          : (Array.isArray(item.raw?.klines)
            ? item.raw.klines.map((b) => Number(b && b[3])).filter((v) => Number.isFinite(v) && v > 0)
            : []);
        const minSparkPts = market === "hk" ? 3 : 10;
        const sparkSrc = (this.data.showAllItems || index < 5) && (market === "us" || market === "a" || market === "hk") && rawHist.length >= minSparkPts
          ? miniListSparkSvg(rawHist, 136, 38)
          : "";
        const _lazyHist = !sparkSrc && (market === "us" || market === "a" || market === "hk") && rawHist.length >= minSparkPts ? rawHist : null;

        return {
          id: item.id,
          name: item.name,
          shortName: resolvedShortName,
          code: cleanCode,
          sparkSrc,
          _lazyHist,
          badge: dedupBadge,
          badgeTone: market,
          badgeSentiment: badgeSentimentFor(market, item.group),
          position: index + 1,
          positionLabel: String(index + 1).padStart(2, "0"),
          researchScore: scored.score,
          researchScoreLabel: scoreLabel,
          metricLabel: showMetric ? metricLabel : "",
          metricTone: visual?.tone || "",
          showBar,
          barTone: visual?.tone || "",
          barWidth: showBar
            ? Math.min(100, Math.max(12, Math.round((visual.value / maxValue) * 100)))
            : 0,
          fact: market === "a" ? (activeGroup === "stable5" ? "" : (item.raw?.historicalDividendYield
            ? `${item.raw.historicalDividendYield.year}年分红 · ${item.raw.historicalDividendYield.priceAsOf}股价（税前）`
            : (item.raw?.assetType === "fund" ? "基金分红以公告为准" : "历史股息率资料待核"))) : rowFact(item, market, {
            badge: item.badge,
            score: scored.score,
            dropChange: metricLabel.indexOf("报价日") === 0,
            metricLabel,
            metricPercent,
          }),
          strategyLabel: strategy.label || "",
          strategyTone: strategy.tone || "",
          // 「交叉重叠」那几条点开是弹窗不是详情页，弹窗内容要用到这个字段。
          overlap: item.raw?.overlap || null,
        };
      });
      let groupHelp = group ? group.one : "";
      let statsBanner = null;
      let hkStatsVisual = null;
      if (this.data.market === "hk" && activeGroup === "ended") {
        const stats = buildHkHistoryStats(snapshot);
        const industries = buildHkIndustryStats(snapshot).slice(0, 2);
        const sponsors = buildHkSponsorStats(snapshot).slice(0, 1);
        const extra = [
          ...industries.map((item) => `${item.name} ${item.sampleCount}`),
          ...sponsors.map((item) => `${shortOrgName(item.name, 6)}保荐 ${item.sampleCount}`),
        ].join(" · ");
        // 样本数、首日上涨率、暗盘同向率下面的新股统计卡已经画出来，页头只留卡里没有的行业/保荐人。
        groupHelp = extra || groupHelp;
        // 参考长桥「新股统计」的可视化呈现（大数字 + 涨跌分布条），但数据
        // 只有 12 条样本，撑不起它那种年度榜单，这里只做同一批历史样本的
        // 统计概览，换成条形图代替纯文字，涨/平/跌三档都是真实计数。
        const total = stats.firstDaySampleTotal;
        hkStatsVisual = {
          sampleCount: stats.sampleCount,
          firstDayWinRate: stats.firstDayWinRate,
          greyToFirstDirection: stats.greyToFirstDirection,
          firstDayUpCount: stats.firstDayUpCount,
          firstDayFlatCount: stats.firstDayFlatCount,
          firstDayDownCount: stats.firstDayDownCount,
          donutSrc: donutSvg([
            { value: stats.firstDayUpCount, color: "#dc4c3e" },
            ...(stats.firstDayFlatCount > 0 ? [{ value: stats.firstDayFlatCount, color: "#94a3b8" }] : []),
            { value: stats.firstDayDownCount, color: "#159960" },
          ], { size: 148, strokeWidth: 18 }),
          upPercent: total ? Math.round((stats.firstDayUpCount / total) * 100) : 0,
          flatPercent: total ? Math.round((stats.firstDayFlatCount / total) * 100) : 0,
          downPercent: total ? Math.round((stats.firstDayDownCount / total) * 100) : 0,
          maxFirstDayLabel: stats.maxFirstDay ? stats.maxFirstDay.label : "—",
          maxFirstDayName: stats.maxFirstDay ? stats.maxFirstDay.name : "",
          minFirstDayLabel: stats.minFirstDay ? stats.minFirstDay.label : "—",
          minFirstDayName: stats.minFirstDay ? stats.minFirstDay.name : "",
        };
      }
      const showAll = Boolean(this.data.showAllItems);
      // 整组都是同一个策略标签（如“只做复盘”）时不再逐行重复。
      if (items.length > 3 && new Set(items.map((entry) => entry.strategyLabel)).size <= 1) {
        items.forEach((entry) => { entry.strategyLabel = ""; });
      }
      this._fullItems = items;
      this._sourceLinks = marketSources(snapshot, this.data.market);
      const shownClean = (showAll ? items : items.slice(0, 5)).map(({ _lazyHist: _lh, overlap: _ov, ...rest }) => rest);
      const compactItems = items.length <= 5
        ? items.map(({ sparkSrc: _spark, _lazyHist: _lh, overlap: _ov, ...rest }) => rest)
        : [];
      const rawDataAsOf = marketReferenceAsOf(snapshot, this.data.market, meta.kind) || asOfText(snapshot && snapshot.updatedAt, meta.kind);
      const freshness = freshnessBanner(source, meta.kind, {
        market: this.data.market,
        updatedAt: snapshot && snapshot.updatedAt,
        closeDate: rawDataAsOf,
      });
      const closeDateMatch = String(freshness.footerNote || "").match(/\d{4}-\d{2}-\d{2}/);
      const dataAsOf = (freshness.tone === "muted" && /^资料整理\s+\d{4}-\d{2}-\d{2}/.test(rawDataAsOf) && closeDateMatch)
        ? `最近收盘 ${closeDateMatch[0]}`
        : rawDataAsOf;
      this.setData({
        market: this.data.market,
        meta: this.data.meta,
        group: activeGroup,
        groups: definitions,
        filters: definitions.map((entry) => ({
          id: entry.id,
          label: String(entry.title).indexOf(String(entry.count)) >= 0
            ? entry.title
            : `${entry.title} ${entry.count}`,
        })),
        title: group ? group.title : "研究明细",
        groupHelp,
        statsBanner,
        hkStatsVisual,
        items: compactItems,
        itemsTotal: items.length,
        itemsShown: shownClean,
        source,
        freshness,
        sourceLinks: this.data.sourcesOpen ? this._sourceLinks : this._sourceLinks.map((s) => ({ name: s.name, url: s.url })),
        dataAsOf,
      });
      wx.setNavigationBarTitle({ title: group ? group.title : "研究明细" });
    }, done, { force, market: this.data.market });
  },
  // 分组切换。原来换一个分组得先退回上一页再点进来，现在和新闻资讯页的筛选条
  // 一样就地切换。切完把页面滚回顶部，否则会停在上一组的滚动位置上，
  // 看起来像是没换成。
  selectGroup(event) {
    const id = String(event.currentTarget.dataset.id || "");
    if (!id || id === this.data.group) return;
    track("list_group_switch", { market: String(this.data.market || ""), group: id });
    this.setData({
      group: id,
      showAllItems: false,
    });
    this.refresh();
    wx.pageScrollTo({ scrollTop: 0, duration: 150 });
  },
  toggleAllItems() {
    const next = !this.data.showAllItems;
    const all = (this._fullItems || this.data.items || []).map((row) => {
      if (next && !row.sparkSrc && row._lazyHist) {
        row.sparkSrc = miniListSparkSvg(row._lazyHist, 136, 38);
        row._lazyHist = null;
      }
      const { _lazyHist: _lh, overlap: _ov, ...clean } = row;
      return clean;
    });
    this.setData({
      showAllItems: next,
      itemsShown: next ? all : all.slice(0, 5),
    });
  },
  toggleSources() {
    this.setData({ sourcesOpen: !this.data.sourcesOpen });
  },
  openItem(event) {
    const id = event.currentTarget.dataset.id;
    const item = (this._fullItems || this.data.itemsShown || []).find((row) => row.id === id);
    if (String(id || "").startsWith("overlap-")) {
      const overlap = item?.overlap;
      if (overlap) {
        const zhTitle = tickerShortZh(overlap.symbol, overlap.name);
        this.setData({
          holderSheet: {
            title: overlap.symbol && overlap.symbol !== zhTitle ? `${zhTitle} · ${overlap.symbol}` : zhTitle,
            rows: overlap.holders.map((holder, index) => ({
              key: `holder-${index}`,
              name: holder.name,
              market: holder.market,
              weight: holder.weight,
            })),
          },
        });
        return;
      }
    }
    if (item) {
      setDetailSeed({
        market: this.data.market,
        id,
        title: item.shortName || item.name || "",
        code: item.code || "",
        heroFigure: item.metricLabel || "",
        primaryJudgment: item.badge || "",
      });
    }
    openPage(`/pages/detail/index?market=${this.data.market}&id=${encodeURIComponent(id)}`);
  },
  // 遮罩点空白处关，正文里点字不关：catchtap 得有个真方法接住冒泡。
  noop() {},
  closeHolderSheet() {
    this.setData({ holderSheet: null });
  },
  // 和新闻资讯页同一套交互：小程序打不开任意外链，来源只能复制出去自己核对。
  copySourceLink(event) {
    const url = String(event.currentTarget.dataset.url || "");
    if (!url) return;
    track("news_source_copy", { market: String(this.data.market || "") });
    wx.setClipboardData({
      data: url,
      success: () => wx.showToast({ title: "已复制来源链接", icon: "success" }),
      fail: () => wx.showToast({ title: "复制失败", icon: "none" }),
    });
  },
  goBack() { wx.navigateBack({ fail: () => goHome() }); },
  goHome() { goHome(); },
  onShareAppMessage() {
    track("share_tap", { page: "list" });
    return { title: `望岳投资｜${this.data.title}`, path: `/pages/list/index?market=${this.data.market}&group=${this.data.group}` };
  },
});
