const { getDisplayMode } = require("../../utils/display-mode");
const { goHome, openPage } = require("../../utils/nav");

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function svgUri(svg) {
  let out = "";
  for (let i = 0; i < svg.length; i += 3) {
    const n = (svg.charCodeAt(i) << 16) | ((svg.charCodeAt(i + 1) || 0) << 8) | (svg.charCodeAt(i + 2) || 0);
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63]
      + (i + 1 < svg.length ? B64[(n >> 6) & 63] : "=")
      + (i + 2 < svg.length ? B64[n & 63] : "=");
  }
  return `data:image/svg+xml;base64,${out}`;
}

const THUMB_COMPOUND = svgUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 120"><rect width="160" height="120" rx="18" fill="#EBF2E8"/><ellipse cx="80" cy="96" rx="34" ry="8" fill="#B7C9AD"/><rect x="58" y="76" width="44" height="10" rx="4" fill="#C9964C"/><rect x="61" y="65" width="42" height="10" rx="4" fill="#D8AC63"/><rect x="57" y="54" width="44" height="10" rx="4" fill="#E4BE7B"/><path d="M80 54V28" stroke="#3F7A4D" stroke-width="4" stroke-linecap="round"/><path d="M80 38C66 38 60 26 68 20C76 16 80 28 80 38Z" fill="#529461"/><path d="M80 34C94 34 100 22 92 16C84 12 80 24 80 34Z" fill="#68AD76"/></svg>`);
const THUMB_VALUATION = svgUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 120"><rect width="160" height="120" rx="18" fill="#E6EFF8"/><rect x="28" y="74" width="16" height="26" rx="3" fill="#7EA6CE"/><rect x="54" y="60" width="16" height="40" rx="3" fill="#5488BC"/><rect x="80" y="46" width="16" height="54" rx="3" fill="#2E679E"/><rect x="106" y="28" width="16" height="72" rx="3" fill="#133A63"/><path d="M26 68L58 50L86 38L118 18" fill="none" stroke="#C89B5E" stroke-width="4" stroke-linecap="round"/></svg>`);
const THUMB_DIVIDEND = svgUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 120"><rect width="160" height="120" rx="18" fill="#FBF2E1"/><circle cx="64" cy="64" r="26" fill="#E2B264"/><circle cx="96" cy="56" r="26" fill="#164370"/><path d="M90 56h12M96 50v12" stroke="#F6DFB2" stroke-width="3.5" stroke-linecap="round"/></svg>`);
const THUMB_RISK = svgUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 120"><rect width="160" height="120" rx="18" fill="#EAF1F7"/><path d="M80 20l34 13v25c0 22-14 36-34 42-20-6-34-20-34-42V33l34-13z" fill="#194878"/><path d="M66 59l10 10 20-20" fill="none" stroke="#E8BF7C" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></svg>`);

const CATEGORIES = [
  { id: "all", label: "推荐" },
  { id: "invest", label: "投资" },
  { id: "dividend", label: "收息" },
  { id: "risk", label: "风控" },
];

const HERO_ARTICLE = {
  id: "long-term-core",
  title: "普通人如何实现长期稳健投资？",
  sub: "3分钟读懂核心逻辑 ›",
  readMin: "3 min",
  points: [
    "第一，先分清“短期生活钱”和“3年以上长钱”。只有不会被迫在低谷卖出的闲钱，才能真正拿到长期复利。",
    "第二，用“高股息现金流底仓 + 宽基指数/龙头”代替频繁追涨杀跌。底仓每年稳定派息提供安全垫，心理更拿得住。",
    "第三，只在合理或偏便宜区间分批买入，在情绪过热、估值极贵时舍得分批兑现，不赌单边行情。",
  ],
  actionLabel: "去试试复利计算器 ›",
  actionUrl: "/pages/tool-lab/index?tool=compound",
};

const ARTICLES = [
  {
    id: "what-is-compound",
    cat: "invest",
    title: "什么是复利？",
    desc: "让时间成为你的朋友",
    readMin: "3 min",
    thumb: THUMB_COMPOUND,
    points: [
      "复利的本质是“本金生息，利息再投入继续生息”。前5年看似平缓，第10到20年会迎来加速拐点。",
      "以年化 7% 计算：本金约 10 年翻一倍，20 年变成近 4 倍。如果把每年收到的股票分红继续买成股份，熊市还能攒下更多份额。",
      "复利最大的敌人不是收益率不够高，而是中途一次大幅亏损出局。少亏钱比短期暴赚更重要。",
    ],
    actionLabel: "打开复利计算器测算 ›",
    actionUrl: "/pages/tool-lab/index?tool=compound",
  },
  {
    id: "how-to-value",
    cat: "invest",
    title: "如何判断市场估值？",
    desc: "三大关键指标一眼看懂",
    readMin: "5 min",
    thumb: THUMB_VALUATION,
    points: [
      "1. 市盈率（PE）：代表按当前每年净利算，多少年能赚回市值。适合盈利稳定的消费、科技龙头对比历史高低位。",
      "2. 历史股息率：每年真金白银发到手里的现金分红除以股价。股息率越高，往往说明股价相对分红越便宜。",
      "3. 自由现金流：公司账面利润扣掉扩产投入后真正剩下来的净现金，是检验利润真伪的试金石。",
    ],
    actionLabel: "查看港美A资产估值扫描 ›",
    actionUrl: "/pages/tool-lab/index?tool=valuation",
  },
  {
    id: "dividend-trap",
    cat: "dividend",
    title: "收息怎么避开“高息陷阱”？",
    desc: "别只看一年高分红，先看持续性",
    readMin: "4 min",
    thumb: THUMB_DIVIDEND,
    points: [
      "有些强周期公司在行业景气最高点派发一次超高分红，次年利润腰斩、股价跌幅远超股息，这就叫“赚了股息亏了本金”。",
      "稳健收息要看三条硬标准：连续 5 年以上不间断派息、派息占净利润比例合理（不过度透支）、主业现金流稳定（如水电、通信、大行、红利ETF）。",
    ],
    actionLabel: "查看 A股收息稳定性榜单 ›",
    actionUrl: "/pages/section/index?market=a",
  },
  {
    id: "hk-ipo-rules",
    cat: "risk",
    title: "港股打新怎么看基石与保荐人？",
    desc: "学会看懂招股书里的胜率信号",
    readMin: "4 min",
    thumb: THUMB_RISK,
    points: [
      "基石投资者：承诺上市后锁定至少 6 个月不卖出的大型机构。基石锁仓比例高（如 30%–50%）且机构知名度高，首日抛压通常更轻。",
      "历史保荐人战绩：不同投行过往护盘能力和定价厚道程度差异明显，申购前先查保荐人历史首日胜率，宁缺毋滥。",
    ],
    actionLabel: "查看港股打新与保荐人胜率 ›",
    actionUrl: "/pages/section/index?market=hk",
  },
];

Page({
  data: {
    displayMode: "simple",
    categories: CATEGORIES,
    activeCat: "all",
    hero: HERO_ARTICLE,
    articles: ARTICLES,
    readingArticle: null,
  },
  onShow() {
    this.setData({ displayMode: getDisplayMode() });
  },
  switchCat(event) {
    const id = event.currentTarget.dataset.id;
    if (!id) return;
    const filtered = id === "all" ? ARTICLES : ARTICLES.filter((a) => a.cat === id);
    this.setData({ activeCat: id, articles: filtered });
  },
  openHeroArticle() {
    this.setData({ readingArticle: HERO_ARTICLE });
  },
  openArticle(event) {
    const id = event.currentTarget.dataset.id;
    const hit = ARTICLES.find((a) => a.id === id);
    if (hit) this.setData({ readingArticle: hit });
  },
  closeReader() {
    this.setData({ readingArticle: null });
  },
  openArticleAction() {
    const url = this.data.readingArticle && this.data.readingArticle.actionUrl;
    this.setData({ readingArticle: null });
    if (url) openPage(url);
  },
  noop() {},
  goBack() {
    wx.navigateBack({ fail: () => goHome() });
  },
  goHome() {
    goHome();
  },
});
