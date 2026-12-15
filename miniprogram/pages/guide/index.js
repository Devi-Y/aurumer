const GUIDES = require("../../config/guides");
const OFFERS = require("../../config/offers");
const { OFFICIAL_SOURCES } = require("../../utils/sources");
const { track } = require("../../utils/analytics");
const { goHome, openPage } = require("../../utils/nav");
const { FOOTER_DISCLAIMER } = require("../../utils/disclaimer");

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
      kicker: "A股现金分红税率阶梯图",
      sub: "持有时间越长，红利税越低；满 1 年全额免征",
      bars: [
        { key: "t1", label: "持股 ≤1个月", rateText: "20%", widthPct: 100, tone: "high", note: "短线卖出补缴全额红利税" },
        { key: "t2", label: "1个月 – 1年", rateText: "10%", widthPct: 50, tone: "mid", note: "中期持有减半征收" },
        { key: "t3", label: "持股 >1年", rateText: "0% 免税", widthPct: 14, tone: "zero", note: "长期收息到账不扣税" },
      ],
      footTag: "红利 ETF 特例：买卖免征印花税 · 分红免缴红利税",
    };
  }
  if (topic === "info") {
    return {
      mode: "identity",
      kicker: "海外身份核心门槛图谱",
      sub: "配好合适的海外身份 · 7年续签与税务底线",
      cards: [
        { key: "ttps", badge: "香港高才A", main: "≥250万港元", barPct: 88, desc: "首签3年 · 审批快" },
        { key: "qmas", badge: "香港优才", main: "12项满足6项", barPct: 68, desc: "免先获聘 · 两址两单" },
        { key: "cies", badge: "投资入境", main: "3,000万港元", barPct: 100, desc: "纯资产达标 · 满7年" },
      ],
      footTag: "续签核心：两址（住址/办公）+ 两单（税单/强积金）",
    };
  }
  return {
    mode: "market",
    kicker: "港 · 美 · A 核心机制图谱",
    sub: "投好香港美国的股票 · 牌照与赔付底线",
    cards: [
      { key: "m1", badge: "交收效率", main: "港美 T+0", barPct: 100, desc: "A股为 T+1" },
      { key: "m2", badge: "赔付保障", main: "$50万/HK$50万", barPct: 86, desc: "SIPC / 香港ICC" },
      { key: "m3", badge: "起买门槛", main: "美股 1 股起", barPct: 40, desc: "港1手 · A股100股" },
    ],
    footTag: "牌照核验：香港 SFC 公众纪录册 · 美国 FINRA",
  };
}

function buildSections(guide) {
  return (guide.sections || []).map((section, index) => ({
    key: `s${index}`,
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
    if (!source || !source.copy) {
      this.openChoice(event);
      return;
    }
    wx.setClipboardData({
      data: source.copy,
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
    if (!source || !source.copy) return;
    wx.setClipboardData({
      data: source.copy,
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
