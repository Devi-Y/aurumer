const { openPage } = require("../../utils/nav");
const { getDisplayMode } = require("../../utils/display-mode");
const { track } = require("../../utils/analytics");
const { FOOTER_DISCLAIMER } = require("../../utils/disclaimer");
const { compoundIllusSvg } = require("../../utils/svg-charts");

const CORE_TOOLS = [
  {
    id: "valuation",
    title: "资产估值",
    sub: "看看值多少钱",
    icon: "/assets/home/valuation.svg",
    url: "/pages/tool-lab/index?tool=valuation",
  },
  {
    id: "dividend",
    title: "分红查询",
    sub: "收益有多少",
    icon: "/assets/home/dividend.svg",
    url: "/pages/section/index?market=a",
  },
  {
    id: "risk",
    title: "风险评估",
    sub: "了解风险等级",
    icon: "/assets/home/risk.svg",
    url: "/pages/tool-lab/index?tool=risk",
  },
  {
    id: "compare",
    title: "投资对比",
    sub: "多维度对比",
    icon: "/assets/home/compare.svg",
    url: "/pages/tool-lab/index?tool=compare",
  },
  {
    id: "guru",
    title: "名人持仓",
    sub: "跟随大佬",
    icon: "/assets/home/guru.svg",
    url: "/pages/section/index?market=guru",
  },
  {
    id: "gold",
    title: "黄金价格",
    sub: "实时行情",
    icon: "/assets/home/gold.svg",
    url: "/pages/section/index?market=gold",
  },
];

const EXTRA_MODULES = [
  { id: "calendar", title: "分红与打新日历", sub: "除权日·招股日提醒", icon: "/assets/home/calendar.svg", url: "/pages/calendar/index?tab=div" },
  { id: "knowledge", title: "财富知识", sub: "3分钟读懂核心逻辑", icon: "/assets/home/knowledge.svg", url: "/pages/knowledge/index" },
  { id: "hk-ipo", title: "港股打新专区", sub: "招股分析与首日胜率", icon: "/assets/home/hk.svg", url: "/pages/section/index?market=hk" },
  { id: "us-pool", title: "美股七巨头", sub: "核心池与财报快讯", icon: "/assets/home/us.svg", url: "/pages/section/index?market=us" },
  { id: "paid-group", title: "望潮会员群", sub: "全年研究陪伴社群", icon: "/assets/home/group.svg", url: "/pages/community/index" },
  { id: "accounts", title: "港美股指引", sub: "主流合规渠道对比", icon: "/assets/home/account.svg", url: "/pages/guide/index?topic=accounts" },
  { id: "a-open", title: "A股开户指引", sub: "低佣渠道费率说明", icon: "/assets/home/a-account.svg", url: "/pages/guide/index?topic=a-open" },
  { id: "global-info", title: "海外访问指引", sub: "海外财报公告查阅", icon: "/assets/home/globe.svg", url: "/pages/guide/index?topic=info" },
];

Page({
  data: {
    displayMode: "simple",
    coreTools: CORE_TOOLS,
    extraModules: EXTRA_MODULES,
    compoundIllusSrc: compoundIllusSvg(),
    footerDisclaimer: FOOTER_DISCLAIMER,
  },
  onShow() {
    this.setData({ displayMode: getDisplayMode() });
  },
  openTool(event) {
    const { url, id } = event.currentTarget.dataset;
    if (!url) return;
    track("tool_lab_open", { tool: String(id || "") });
    openPage(url);
  },
  openCompound() {
    track("tool_lab_open", { tool: "compound" });
    openPage("/pages/tool-lab/index?tool=compound");
  },
});
