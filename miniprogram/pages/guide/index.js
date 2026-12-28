const GUIDES = require("../../config/guides");
const OFFERS = require("../../config/offers");
const { OFFICIAL_SOURCES } = require("../../utils/sources");
const { track } = require("../../utils/analytics");
const { goHome, openPage } = require("../../utils/nav");
const { FOOTER_DISCLAIMER } = require("../../utils/disclaimer");
const { getDisplayMode } = require("../../utils/display-mode");

function resolveOfferCopyUrl(offer) {
  if (!offer) return "";
  try {
    const comm = require("../../services/community");
    if (comm && typeof comm.getRemoteOfferUrl === "function") {
      const remote = comm.getRemoteOfferUrl(offer.id);
      if (remote) return String(remote);
    }
  } catch (_) {}
  return String(offer.copy || "");
}

const GUIDE_PILLS = {
  accounts: ["① 查监管牌照", "② 对照交收税费", "③ 官网自主核验"],
  "hk-open": ["① 查香港证监会牌照", "② 备齐香港卡", "③ 官网自主核验"],
  "us-start": ["① 查FINRA牌照", "② 备齐境外卡", "③ 官网自主核验"],
  info: ["① 对比政策门槛", "② 核算税务续签", "③ 查阅官方原文"],
};

function buildGuideVisual(topic) {
  if (topic === "a-open") {
    return {
      mode: "tax",
      kicker: "10万本金领 ¥5,000 分红实到手对比",
      sub: "分红时先全额到账，卖出时按持股时长补扣红利税",
      bars: [
        { key: "t1", label: "持股 ≤ 1个月", rateText: "扣20% · 实得 ¥4,000", widthPct: 100, tone: "high", note: "短线博分红扣税最重，不划算" },
        { key: "t2", label: "持股 1个月 – 1年", rateText: "扣10% · 实得 ¥4,500", widthPct: 52, tone: "mid", note: "中期持有减半征收（扣 ¥500）" },
        { key: "t3", label: "持股满 1 年", rateText: "0% 免税 · 实得 ¥5,000", widthPct: 14, tone: "zero", note: "长期收息零税负 · 场内红利ETF亦免红利税与印花税" },
      ],
      matrixHead: ["对比项", "高息个股", "场内红利ETF"],
      matrixRows: [
        { key: "m1", cols: ["卖出印花税", "收 0.05%", "0 免征"] },
        { key: "m2", cols: ["分红红利税", "满1年免税", "直接免税"] },
        { key: "m3", cols: ["起买门槛", "约 ¥500–5,000", "约 ¥140/手"] },
      ],
      footTag: "",
    };
  }
  if (topic === "info") {
    return {
      mode: "identity",
      kicker: "四大主流家庭海外身份门槛对照",
      sub: "香港满 7 年通常居住转永居 · 新加坡低税全球枢纽",
      isQuad: true,
      cards: [
        { key: "ttps", badge: "香港高才通", main: "年薪≥250万港元", barPct: 86, desc: "或百强本科 · 约1–2月批 · 首签2–3年" },
        { key: "qmas", badge: "香港优才", main: "12项评核达6项", barPct: 68, desc: "免先获聘 · 约6–9月批 · 首签3年" },
        { key: "cies", badge: "香港投资入境", main: "净资产≥3,000万", barPct: 100, desc: "投获许金融资产 · 纯资产通道" },
        { key: "sgep", badge: "新加坡 EP", main: "月薪≥5,600新元", barPct: 76, desc: "COMPASS达40分 · 约1–3月批" },
      ],
      footTag: "续签核心：香港看「两址两单」真实联系 · 内地税务看公历年 183 天线",
    };
  }
  return {
    mode: "market",
    kicker: "美股 · 港股 · A股 规则一眼看懂",
    sub: "持牌券商客户资产独立托管，受法定赔偿基金保障",
    cards: [
      { key: "m1", badge: "当天买卖", main: "港美 T+0", barPct: 100, desc: "A股 T+1 次日卖" },
      { key: "m2", badge: "法定赔付", main: "$50万/HK$50万", barPct: 86, desc: "美国SIPC / 香港ICC" },
      { key: "m3", badge: "起买门槛", main: "美股 1 股起", barPct: 40, desc: "港股1手 · A股100股" },
    ],
    matrixHead: ["规则项", "美股", "港股", "A股"],
    matrixRows: [
      { key: "r1", cols: ["涨跌幅", "无限制", "无限制", "±10%/20%"] },
      { key: "r2", cols: ["差价税", "签表 0%", "0% 免征", "0% 免征"] },
      { key: "r3", cols: ["分红税", "预扣10%", "0% / H股10%", "满1年 0%"] },
      { key: "r4", cols: ["交收期", "T+1交收", "T+2交收", "T+1交收"] },
    ],
    footTag: "",
  };
}

function buildSections(guide) {
  return (guide.sections || []).map((section, index) => ({
    key: `s${index}`,
    numText: `0${index + 1}`,
    title: section.title,
    rows: (section.rows || []).map(([label, value], row) => ({ key: `r${row}`, label, value })),
    points: (section.points || []).map((text, point) => ({ key: `p${point}`, text })),
    links: (section.links || [])
      .map((id) => (OFFICIAL_SOURCES[id] && OFFICIAL_SOURCES[id].url ? { id, name: OFFICIAL_SOURCES[id].name, url: OFFICIAL_SOURCES[id].url } : null))
      .filter(Boolean),
  }));
}

function pendingContact(offer) {
  if (!offer || !offer.pendingContact) return null;
  const contact = OFFERS.find((item) => item && item.id === offer.pendingContact);
  return contact && contact.copy ? contact : null;
}

function buildChoices(guide) {
  return (guide.choices || [])
    .filter((item) => GUIDES[item.topic])
    .map((item) => {
      const target = GUIDES[item.topic];
      const offerCfg = target && target.offer ? OFFERS.find((entry) => entry && entry.id === target.offer.id) : null;
      return {
        topic: item.topic,
        title: item.title,
        broker: target && target.offer ? target.offer.head : item.title,
        way: target && target.offer ? target.offer.body : "指引：复制机构网址 → 手机浏览器自主核验",
        offerId: offerCfg && offerCfg.copy ? offerCfg.id : "",
        actionLabel: (offerCfg && offerCfg.label) || `复制${item.title}网址`,
        disclosure: (offerCfg && offerCfg.disclosure) || "",
      };
    });
}

function buildOffer(guide) {
  if (!guide.offer) return null;
  const offer = OFFERS.find((item) => item && item.id === guide.offer.id);
  if (!offer) return null;
  const base = { id: offer.id, badge: guide.title || "", head: guide.offer.head, body: guide.offer.body };
  if (offer.copy) {
    return { ...base, mode: "copy", label: offer.label || "复制渠道网址", disclosure: offer.disclosure || "" };
  }
  if (offer.image) {
    return { ...base, mode: "image", image: offer.image, disclosure: offer.disclosure || "" };
  }
  if (offer.pending) {
    const contact = pendingContact(offer);
    return {
      ...base,
      mode: "pending",
      note: offer.pendingNote || "整理中。",
      canCopy: Boolean(contact),
      label: offer.pendingLabel || "复制微信号",
      disclosure: contact ? offer.pendingDisclosure || "" : "",
    };
  }
  return null;
}

Page({
  data: {
    displayMode: "simple",
    detailsOpen: false,
    topic: "",
    title: "",
    lead: "",
    guidePills: [],
    guideVisual: null,
    sections: [],
    choices: [],
    offer: null,
    offerImageError: false,
    copiedSuccess: false,
    copiedChoiceId: "",
    sharePath: "",
    footerDisclaimer: FOOTER_DISCLAIMER,
  },
  onLoad(options = {}) {
    const topic = GUIDES[options.topic] ? options.topic : "info";
    const guide = GUIDES[topic];
    const offer = buildOffer(guide);
    wx.setNavigationBarTitle({ title: guide.title });
    this.setData({
      displayMode: getDisplayMode(),
      detailsOpen: false,
      topic,
      title: guide.title,
      lead: guide.lead || "",
      guidePills: GUIDE_PILLS[topic] || [],
      guideVisual: buildGuideVisual(topic),
      sections: buildSections(guide),
      choices: buildChoices(guide),
      offer,
      copiedSuccess: false,
      copiedChoiceId: "",
      sharePath: `/pages/guide/index?topic=${topic}`,
    });
    track("guide_open", { topic, from: String(options.from || "direct") });
  },
  onShow() {
    const mode = getDisplayMode();
    if (mode !== this.data.displayMode) this.setData({ displayMode: mode });
  },
  toggleGuideDetails() {
    this.setData({ detailsOpen: !this.data.detailsOpen });
  },
  copyLink(event) {
    const url = String(event.currentTarget.dataset.url || "");
    if (!url) return;
    track("guide_link_copy", { topic: this.data.topic, id: String(event.currentTarget.dataset.id || "") });
    wx.setClipboardData({
      data: url,
      success: () => wx.showToast({ title: "已复制，去浏览器打开", icon: "none" }),
      fail: () => wx.showToast({ title: "复制失败", icon: "none" }),
    });
  },
  openChoice(event) {
    const choice = this.data.choices.find((item) => item.topic === event.currentTarget.dataset.topic);
    if (choice) openPage(`/pages/guide/index?topic=${choice.topic}`);
  },
  copyChoiceOffer(event) {
    const offerId = String(event.currentTarget.dataset.offerId || "");
    const source = offerId && OFFERS.find((item) => item && item.id === offerId);
    const copyTarget = resolveOfferCopyUrl(source);
    if (!source || !copyTarget) {
      this.openChoice(event);
      return;
    }
    wx.setClipboardData({
      data: copyTarget,
      success: () => {
        this.setData({ copiedChoiceId: source.id, copiedSuccess: true });
        track("service_copy", { id: source.id, from: `guide_${this.data.topic}` });
        wx.showToast({ title: source.toast || "已复制，去浏览器查看", icon: "none" });
      },
      fail: () => wx.showToast({ title: "复制失败", icon: "none" }),
    });
  },
  copyOffer() {
    const offer = this.data.offer;
    const source = offer && OFFERS.find((item) => item && item.id === offer.id);
    const copyTarget = resolveOfferCopyUrl(source);
    if (!source || !copyTarget) return;
    wx.setClipboardData({
      data: copyTarget,
      success: () => {
        this.setData({ copiedSuccess: true });
        track("service_copy", { id: source.id, from: `guide_${this.data.topic}` });
        wx.showToast({ title: source.toast || "已复制，去浏览器查看", icon: "none" });
      },
      fail: () => wx.showToast({ title: "复制失败", icon: "none" }),
    });
  },
  copyPendingContact() {
    const offer = this.data.offer;
    const source = offer && OFFERS.find((item) => item && item.id === offer.id);
    const contact = pendingContact(source);
    if (!source || !contact) return;
    wx.setClipboardData({
      data: contact.copy,
      success: () => {
        track("service_copy", { id: source.id, via: contact.id, from: `guide_${this.data.topic}` });
        wx.showToast({ title: source.pendingToast || "已复制", icon: "none" });
      },
      fail: () => wx.showToast({ title: "复制失败", icon: "none" }),
    });
  },
  onOfferImageLoad() {
    if (!this.data.offer || this.data.offer.mode !== "image") return;
    this.setData({ offerImageError: false });
    track("offer_qr_open", { id: this.data.offer.id, from: `guide_${this.data.topic}` });
  },
  onOfferImageError() {
    this.setData({ offerImageError: true });
  },
  goBack() {
    wx.navigateBack({ fail: () => goHome() });
  },
  goHome() {
    goHome();
  },
  openLegal() {
    openPage("/pages/legal/index");
  },
  onShareAppMessage() {
    track("share_tap", { page: "guide", topic: this.data.topic });
    return { title: `${this.data.title}｜望岳`, path: this.data.sharePath };
  },
  onShareTimeline() {
    return { title: `${this.data.title}｜望岳`, query: `topic=${this.data.topic}` };
  },
  onAddToFavorites() {
    return { title: `${this.data.title}｜望岳`, query: `topic=${this.data.topic}` };
  },
});
