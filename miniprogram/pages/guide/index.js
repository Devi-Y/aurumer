const GUIDES = require("../../config/guides");
const OFFERS = require("../../config/offers");
const COMMUNITY = require("../../config/community");
const { OFFICIAL_SOURCES } = require("../../utils/sources");

const VIP_CACHE_KEY = "wangchao_community_vip_v1";

function readCachedVip() {
  try {
    if (typeof wx !== "undefined" && wx && typeof wx.getStorageSync === "function") {
      const cached = wx.getStorageSync(VIP_CACHE_KEY);
      if (cached && typeof cached.paid === "boolean") return cached.paid;
    }
  } catch (_) {}
  return false;
}

const YUE_REMARK_BY_TOPIC = {
  accounts: "港美股实操",
  "hk-open": "港美股实操",
  "us-start": "港美股实操",
  "a-open": "A股开户",
  info: "海外身份规划",
};

function resolveYueContact() {
  const paidGroup = Array.isArray(OFFERS) ? OFFERS.find((item) => item && item.id === "paid-group") : null;
  return {
    wechat: paidGroup && paidGroup.copy ? String(paidGroup.copy) : "",
    qrImage: COMMUNITY && COMMUNITY.wechatQrImage ? String(COMMUNITY.wechatQrImage) : "",
  };
}
const { track } = require("../../utils/analytics");
const { goHome, openPage } = require("../../utils/nav");
const { FOOTER_DISCLAIMER } = require("../../utils/disclaimer");
const { getDisplayMode } = require("../../utils/display-mode");
const { saveQrToAlbum } = require("../../utils/save-qr");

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
  "us-start": ["① 查美国监管牌照(FINRA)", "② 备齐境外卡", "③ 官网自主核验"],
  info: ["① 对比政策门槛", "② 核算税务续签", "③ 查阅官方原文"],
};

function buildGuideVisual(topic) {
  if (topic === "a-open") {
    return {
      mode: "tax",
      kicker: "红利税到手比例（10万领 ¥5,000 分红）",
      sub: "条越满到手越多 · 满1年与红利ETF均 100% 到手",
      bars: [
        { key: "t1", label: "≤ 1个月", rateText: "扣20% · 到手 ¥4,000 (80%)", widthPct: 80, tone: "high", note: "" },
        { key: "t2", label: "1月–1年", rateText: "扣10% · 到手 ¥4,500 (90%)", widthPct: 90, tone: "mid", note: "" },
        { key: "t3", label: "满1年 / 红利ETF", rateText: "0% 免税 · 到手 ¥5,000 (100%)", widthPct: 100, tone: "zero", note: "" },
      ],
      matrixHead: ["对比", "高息个股", "红利ETF"],
      matrixRows: [
        { key: "m1", cols: ["印花税", "卖出 0.05%", "0 免征"] },
        { key: "m2", cols: ["红利税", "满1年免", "直接免"] },
        { key: "m3", cols: ["门槛", "¥500–5,000", "约 ¥140/手"] },
      ],
      footTag: "",
    };
  }
  if (topic === "info") {
    return {
      mode: "identity",
      kicker: "四大家庭海外身份门槛",
      sub: "香港满7年转永居 · 新加坡低税枢纽",
      isQuad: true,
      cards: [
        { key: "ttps", badge: "香港高才通", main: "年薪≥250万港元", barPct: 86, desc: "或百强本科 · 1–2月批" },
        { key: "qmas", badge: "香港优才", main: "12项达6项", barPct: 68, desc: "免先获聘 · 首签3年" },
        { key: "cies", badge: "香港投资入境", main: "净资产≥3,000万", barPct: 100, desc: "获许资产配置" },
        { key: "sgep", badge: "新加坡工作准证(EP)", main: "月薪≥5,600新元", barPct: 76, desc: "打分(COMPASS)≥40分" },
      ],
      footTag: "续签看「两址两单」 · 内地税居看 183 天线",
    };
  }
  return {
    mode: "market",
    kicker: "美股 · 港股 · A股 规则速览",
    sub: "持牌独立托管 · 法定赔付保障",
    cards: [
      { key: "m1", badge: "回转", main: "港美 T+0", barPct: 100, desc: "A股 T+1" },
      { key: "m2", badge: "法定赔付", main: "50万美/港", barPct: 86, desc: "美股(SIPC)/港股(ICC)" },
      { key: "m3", badge: "门槛", main: "美股 1 股起", barPct: 40, desc: "港1手 · A100股" },
    ],
    matrixHead: ["规则", "美股", "港股", "A股"],
    matrixRows: [
      { key: "r1", cols: ["涨跌幅", "无限制", "无限制", "±10%/20%"] },
      { key: "r2", cols: ["差价税", "签表 0%", "0%", "0%"] },
      { key: "r3", cols: ["分红税", "10%", "0%/H10%", "满1年0%"] },
      { key: "r4", cols: ["交收", "T+1", "T+2", "T+1"] },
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
    fromGold: false,
    goldContextHint: "",
    aOpenTagNote: "",
    choicesDisclosure: "",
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
    isVip: false,
    yueAvailable: false,
    yueBarAsk: "会员付费通道",
    yueBarMain: "开通会员 · 进群加岳老师微信",
    showYueQr: false,
    yueQrImage: "",
    yueWechat: "",
    yueRemark: "",
    yueCopied: false,
    sharePath: "",
    footerDisclaimer: FOOTER_DISCLAIMER,
  },
  onLoad(options = {}) {
    const rawTopic = options.topic || options.type || "";
    const topic = GUIDES[rawTopic] ? rawTopic : "info";
    const fromRaw = String(options.from || "direct");
    const fromGold = Boolean(topic === "a-open" && fromRaw.toLowerCase() === "gold");
    const guide = GUIDES[topic];
    const offer = buildOffer(guide);
    const choices = buildChoices(guide);
    const isVip = readCachedVip();
    const yueContact = resolveYueContact();
    const choicesDisclosure = choices.length
      ? "仅作公开持牌机构信息索引，不构成跨境证券开户招揽；中国大陆居民不适用任何推荐计划，仅限符合当地监管资格人士自主核验。"
      : "";
    const yueBarAsk = isVip ? "会员专属通道" : "会员付费通道";
    const yueBarMain = isVip
      ? "岳老师微信 · 1v1 答疑与线下见面"
      : "开通会员 · 进群加岳老师微信";
    const yueRemark = fromGold ? "水贝买金" : (YUE_REMARK_BY_TOPIC[topic] || "港美股实操");
    wx.setNavigationBarTitle({ title: guide.title });
    this.setData({
      displayMode: getDisplayMode(),
      detailsOpen: false,
      topic,
      fromGold,
      goldContextHint: fromGold ? "开好 A 股账户后，场内直接搜 518880 买黄金ETF，免金店工费" : "",
      aOpenTagNote: topic === "a-open" && !fromGold ? "一户通用：可买红利ETF(515180/512890) 与黄金ETF(518880)，均免印花税" : "",
      choicesDisclosure,
      title: guide.title,
      lead: guide.lead || "",
      guidePills: GUIDE_PILLS[topic] || [],
      guideVisual: buildGuideVisual(topic),
      sections: buildSections(guide),
      choices,
      offer,
      copiedSuccess: false,
      copiedChoiceId: "",
      isVip,
      yueAvailable: Boolean(yueContact.wechat && yueContact.qrImage),
      yueBarAsk,
      yueBarMain,
      showYueQr: false,
      yueQrImage: "",
      yueWechat: "",
      yueRemark,
      yueCopied: false,
      sharePath: `/pages/guide/index?topic=${topic}`,
    });
    track("guide_open", { topic, from: fromRaw });
  },
  onShow() {
    const mode = getDisplayMode();
    const isVip = readCachedVip();
    const patch = {};
    if (mode !== this.data.displayMode) patch.displayMode = mode;
    if (isVip !== this.data.isVip) {
      patch.isVip = isVip;
      patch.yueBarAsk = isVip ? "会员专属通道" : "会员付费通道";
      patch.yueBarMain = isVip ? "岳老师微信 · 1v1 答疑与线下见面" : "开通会员 · 进群加岳老师微信";
      if (!isVip && this.data.showYueQr) patch.showYueQr = false;
    }
    if (Object.keys(patch).length) this.setData(patch);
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
  previewOfferQr() {
    const img = this.data.offer && this.data.offer.image;
    if (!img || typeof wx === "undefined" || typeof wx.previewImage !== "function") return;
    wx.previewImage({ urls: [img], current: img });
  },
  async saveOfferQr() {
    if (this._savingOfferQr) return;
    const img = this.data.offer && this.data.offer.image;
    if (!img || typeof wx === "undefined") return;
    this._savingOfferQr = true;
    try {
      await saveQrToAlbum(img, {
        successToast: "开户二维码已保存到相册",
        denyContent: "开启相册写入权限后即可一键保存开户二维码，方便微信扫一扫添加。",
      });
    } finally {
      this._savingOfferQr = false;
    }
  },
  noop() {},
  handleYueBarTap() {
    if (!this.data.isVip) {
      track("community_open", { from: `guide_${this.data.topic || "direct"}` });
      openPage("/pages/community/index?from=guide");
      return;
    }
    this.openYueQr();
  },
  openYueQr() {
    if (!this.data.isVip) {
      track("community_open", { from: `guide_${this.data.topic || "direct"}` });
      openPage("/pages/community/index?from=guide");
      return;
    }
    const contact = resolveYueContact();
    if (!contact.wechat && !contact.qrImage) return;
    const remark = this.data.yueRemark || YUE_REMARK_BY_TOPIC[this.data.topic] || "港美股实操";
    this.setData({
      showYueQr: true,
      yueQrImage: contact.qrImage,
      yueWechat: contact.wechat,
      yueRemark: remark,
      yueCopied: false,
    });
    track("offer_qr_open", { id: "paid-group", from: `guide_${this.data.topic}` });
  },
  copyYueWechat() {
    const wechat = this.data.yueWechat || resolveYueContact().wechat;
    if (!wechat) return;
    wx.setClipboardData({
      data: wechat,
      success: () => {
        this.setData({ yueCopied: true });
        track("service_copy", { id: "paid-group", from: `guide_${this.data.topic}` });
        wx.showToast({ title: `已复制微信号，请备注「${this.data.yueRemark || "港美股实操"}」`, icon: "none" });
      },
      fail: () => wx.showToast({ title: "复制失败", icon: "none" }),
    });
  },
  closeYueQr() {
    if (this.data.showYueQr) this.setData({ showYueQr: false });
  },
  goBack() {
    wx.navigateBack({ fail: () => goHome() });
  },
  goHome() {
    goHome();
  },
  openOverseasTool() {
    track("path_open", { path: "workspace_overseas", from: `guide_${this.data.topic}` });
    openPage("/pages/workspace/index?tab=overseas");
  },
  openGoldCompare() {
    track("path_open", { path: "workspace_goldchan", from: `guide_${this.data.topic}` });
    openPage("/pages/workspace/index?tab=overview&sub=goldchan");
  },
  openLegal() {
    openPage("/pages/legal/index");
  },
  onShareAppMessage() {
    track("share_tap", { page: "guide", topic: this.data.topic });
    return { title: `望岳投资｜${this.data.title}`, path: this.data.sharePath };
  },
  onShareTimeline() {
    return { title: `望岳投资｜${this.data.title}`, query: `topic=${this.data.topic}` };
  },
  onAddToFavorites() {
    return { title: `望岳投资｜${this.data.title}`, query: `topic=${this.data.topic}` };
  },
});
