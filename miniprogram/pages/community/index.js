const OFFERS = require("../../config/offers");
const COMMUNITY = require("../../config/community");
let RUNTIME = {};
try { RUNTIME = require("../../config/runtime"); } catch (_) { RUNTIME = {}; }
let getDisplayMode = () => "standard";
try { ({ getDisplayMode } = require("../../utils/display-mode")); } catch (_) {}
const { track } = require("../../utils/analytics");
const { goHome, openPage } = require("../../utils/nav");
const { FOOTER_DISCLAIMER } = require("../../utils/disclaimer");
const communityService = require("../../services/community");
const communityAdmin = require("../../services/community-admin");
const { displayBeijing } = require("../../utils/community-admin");

const OFFER_ID = "paid-group";
const VIP_CACHE_KEY = "wangchao_community_vip_v1";

const DEFAULT_PILLARS = [
  { no: "01", tag: "股票与打新", title: "投好港美股票", desc: "新股申购/暗盘节点 · 美股财报与15家大佬调仓清单" },
  { no: "02", tag: "身份与合规", title: "配好海外身份", desc: "香港高才/优才申请续签成本核算 · 跨境合规账户实操互助" },
  { no: "03", tag: "稳健收息", title: "守好家庭现金流", desc: "美元短债+A股高息+黄金沙盘测算 · 主理人365天1v1答疑" },
];

const DEFAULT_COMPARE = [
  { label: "五大市场看板", free: "免费查阅", vip: "免费查阅 ✓" },
  { label: "现金流沙盘盯盘", free: "1档预览 / 3自选", vip: "全档沙盘 / 无限 ✓" },
  { label: "港股打新群提醒", free: "自助看表", vip: "招股 / 暗盘提醒 ✓" },
  { label: "海外身份避坑", free: "基础政策表", vip: "续签核验清单 ✓" },
  { label: "合规渠道互助", free: "公开指引", vip: "群友实测避坑 ✓" },
  { label: "主理人1v1直连", free: "—", vip: "全年365天答疑 ✓" },
];

const LADDER_CACHE_KEY = "wangchao_community_ladder_v1";

function stepPriceCny(paidCount = 0) {
  const base = Number(COMMUNITY.priceCny) || 298;
  const step = Number(COMMUNITY.stepPriceCny) || 100;
  const cap = Number(COMMUNITY.originalPriceCny) || 29800;
  const n = Number.isInteger(paidCount) && paidCount > 0 ? paidCount : 0;
  return Math.min(cap, base + n * step);
}

function buildLadderView(paidCount) {
  const hasCount = Number.isInteger(paidCount) && paidCount >= 0;
  const n = hasCount ? paidCount : 0;
  const priceCny = stepPriceCny(n);
  const nextPriceCny = stepPriceCny(n + 1);
  const seatNumber = n + 1;
  const seatBadge = n === 0
    ? (COMMUNITY.founderTagText || "第1位入群享0.1折创始地板价")
    : (priceCny >= (COMMUNITY.originalPriceCny || 29800)
      ? "已恢复标准年费"
      : `当前第${seatNumber}位创始席位 · 下一席立涨至 ¥${nextPriceCny}`);
  const displaySeatBadge = hasCount
    ? `当前第${seatNumber}位创始席位 ¥${priceCny}/年 · 下一席立涨至 ¥${nextPriceCny}`
    : "正在同步实时席位…";
  let ladderSteps;
  if (n === 0) {
    ladderSteps = [
      { seat: "第1位", price: `¥${stepPriceCny(0)}`, state: "now" },
      { seat: "第2位", price: `¥${stepPriceCny(1)}`, state: "next" },
      { seat: "第3位", price: `¥${stepPriceCny(2)}`, state: "next" },
    ];
  } else if (n === 1) {
    ladderSteps = [
      { seat: "第1位", price: `¥${stepPriceCny(0)}✓`, state: "sold" },
      { seat: "第2位", price: `¥${priceCny}`, state: "now" },
      { seat: "第3位", price: `¥${nextPriceCny}`, state: "next" },
    ];
  } else {
    ladderSteps = [
      { seat: `前${n}位`, price: "已售✓", state: "sold" },
      { seat: `第${seatNumber}位`, price: `¥${priceCny}`, state: "now" },
      { seat: `第${seatNumber + 1}位`, price: `¥${nextPriceCny}`, state: "next" },
    ];
  }
  return {
    seatReady: hasCount,
    joinedCount: hasCount ? n : null,
    seatNumber,
    priceCny,
    nextPriceCny,
    priceLabel: `${priceCny} 元 / ${COMMUNITY.termLabel}`,
    dailyCostText: n === 0 ? (COMMUNITY.dailyCostText || "每天仅 ¥0.82") : `每天约 ¥${(priceCny / 365).toFixed(2)}`,
    seatBadge,
    displaySeatBadge,
    ladderSteps,
  };
}

function peekCachedJoinedCount() {
  try {
    if (typeof wx !== "undefined" && typeof wx.getStorageSync === "function") {
      const cached = wx.getStorageSync(LADDER_CACHE_KEY);
      if (cached && Number.isInteger(cached.joinedCount) && cached.joinedCount >= 0) return cached.joinedCount;
    }
  } catch (_) {}
  return null;
}

function saveCachedJoinedCount(joinedCount) {
  try {
    if (Number.isInteger(joinedCount) && joinedCount >= 0 && typeof wx !== "undefined" && typeof wx.setStorageSync === "function") {
      wx.setStorageSync(LADDER_CACHE_KEY, { joinedCount, at: Date.now() });
    }
  } catch (_) {}
}

function hasDirectPayGateway() {
  return Boolean(
    RUNTIME
      && typeof RUNTIME.paymentApiUrl === "string"
      && /^https:\/\/[a-z0-9.-]+/i.test(RUNTIME.paymentApiUrl.trim())
      && typeof wx !== "undefined"
      && wx
      && typeof wx.request === "function",
  );
}

const initIos = Boolean(communityService.isIosPlatform && communityService.isIosPlatform());
const initialLadder = buildLadderView(null);

Page({
  data: {
    displayMode: getDisplayMode(),
    isIos: initIos,
    paymentEnabled: true,
    consultOnlyMode: initIos,
    heroTitle: COMMUNITY.title || "望岳 · 全球资产与家庭现金流会员",
    heroSubtitle: COMMUNITY.subtitle || "港美股打新与宽基 · 海外身份避坑 · 主理人全年1v1陪伴",
    pillars: Array.isArray(COMMUNITY.pillars) && COMMUNITY.pillars.length ? COMMUNITY.pillars : DEFAULT_PILLARS,
    compareRows: Array.isArray(COMMUNITY.compareRows) && COMMUNITY.compareRows.length ? COMMUNITY.compareRows : DEFAULT_COMPARE,
    join: null,
    originalPriceCny: COMMUNITY.originalPriceCny || 29800,
    originalPriceText: COMMUNITY.originalPriceText || "¥29,800",
    stepPriceCny: COMMUNITY.stepPriceCny || 100,
    ...initialLadder,
    termLabel: COMMUNITY.termLabel,
    canPayConfig: Boolean(COMMUNITY.checkoutEnabled && COMMUNITY.wechatQrImage),
    purchaseNote: COMMUNITY.checkoutEnabled ? "正在核对支付状态…" : "暂未开放付款，可先咨询。",
    promotionNote: COMMUNITY.promotionNote,
    footerDisclaimer: FOOTER_DISCLAIMER,
    checkoutReady: false,
    channelFallbackPay: false,
    paying: false,
    checking: false,
    order: null,
    verificationPending: false,
    qrReady: Boolean(COMMUNITY.wechatQrImage),
    qrImage: COMMUNITY.wechatQrImage || "",
    showQr: false,
    showConsultQr: false,
    copiedWechatSuccess: false,
    adminAllowed: false,
  },
  onLoad(options = {}) {
    const offer = OFFERS.find((item) => item && item.id === OFFER_ID);
    const join = offer && offer.copy ? { label: offer.label || "复制微信号", disclosure: offer.disclosure || "" } : null;
    const cachedCount = peekCachedJoinedCount();
    const isIos = Boolean(communityService.isIosPlatform && communityService.isIosPlatform());
    this.setData({
      displayMode: getDisplayMode(),
      isIos,
      consultOnlyMode: isIos || !this.data.paymentEnabled,
      join,
      ...buildLadderView(cachedCount),
    });
    track("community_open", { from: String(options.from || "direct") });
    if (communityService.ensureLogin && typeof setTimeout === "function") {
      setTimeout(() => communityService.ensureLogin(), 16);
    }
    if (hasDirectPayGateway() || (typeof wx !== "undefined" && wx.cloud)) this.refreshStatus(false);
  },
  onShow() {
    const mode = getDisplayMode();
    if (mode !== this.data.displayMode) this.setData({ displayMode: mode });
    if (this.hasShown && (hasDirectPayGateway() || (typeof wx !== "undefined" && wx.cloud)) && !this.data.paying) this.refreshStatus(false);
    this.hasShown = true;
  },
  onHide() {},
  onUnload() {
    if (this.refreshTimer) clearTimeout(this.refreshTimer);
  },
  refreshStatus(openAfterPaid = false, attempt = 0) {
    this.setData({ checking: true });
    const req = communityService.status().then((state) => {
      this._statusResolved = true;
      const paymentEnabled = !state || state.paymentEnabled !== false;
      const consultOnlyMode = Boolean(this.data.isIos || !paymentEnabled);
      const rawOrder = (state && state.order) || null;
      const order = rawOrder && rawOrder.paid && !(state && state.verificationPending) && rawOrder.fulfillment
        ? { ...rawOrder, endsText: displayBeijing(rawOrder.fulfillment.endsAt) } : rawOrder;
      const checkoutReady = Boolean(!consultOnlyMode && COMMUNITY.checkoutEnabled && COMMUNITY.wechatQrImage && state && state.checkoutReady);
      const nextNote = checkoutReady ? "" : (COMMUNITY.checkoutEnabled ? "当前暂未开放付款，可先了解服务约定或添加微信咨询。" : "暂未开放付款，可先了解服务与退款约定。");
      const joinedRaw = Number(state && state.joinedCount);
      const validJoined = state && state.joinedCount !== null && state.joinedCount !== undefined && Number.isInteger(joinedRaw) && joinedRaw >= 0
        ? joinedRaw
        : this.data.joinedCount;
      if (validJoined !== null) saveCachedJoinedCount(validJoined);
      const ladderPatch = buildLadderView(validJoined);
      const isPaidVerified = Boolean(order && order.paid && !(state && state.verificationPending));
      try {
        if (typeof wx !== "undefined" && typeof wx.setStorageSync === "function") {
          wx.setStorageSync(VIP_CACHE_KEY, { paid: isPaidVerified, at: Date.now() });
        }
      } catch (_) {}
      const ordStatus = String((order && order.status) || "");
      const ordId = order && typeof order.orderId === "string" && /^AC[A-Z0-9]{16,30}$/.test(order.orderId) ? order.orderId : "";
      if (validJoined !== null || ordId) {
        const syncSig = `${validJoined ?? "x"}:${ladderPatch.priceCny}:${isPaidVerified ? 1 : 0}:${ordId}:${ordStatus}`;
        if (this._lastLadderSig !== syncSig) {
          this._lastLadderSig = syncSig;
          track("ladder_status_sync", {
            ...(validJoined !== null ? { joined: validJoined } : {}),
            price: Math.round((Number(order && order.amountFen) || ladderPatch.priceCny * 100) / 100),
            seat: ladderPatch.seatNumber,
            paid: isPaidVerified,
            ...(ordId ? { order: ordId, status: ordStatus } : {}),
          });
        }
      }
      this.setData({
        ...ladderPatch,
        paymentEnabled,
        consultOnlyMode,
        checkoutReady,
        channelFallbackPay: false,
        order,
        verificationPending: Boolean(state && state.verificationPending),
        checking: false,
        purchaseNote: nextNote,
        ...(!order || !order.paid || (state && state.verificationPending) ? { showQr: false } : {}),
      });
      if (!this._checkedAdmin && typeof wx !== "undefined" && wx.cloud && typeof wx.cloud.callFunction === "function") {
        this._checkedAdmin = true;
        this.checkAdminAccess();
      }
      if (order && order.paid && !(state && state.verificationPending) && openAfterPaid) {
        track("pay_ok", {
          price: Math.round((Number(order.amountFen) || ladderPatch.priceCny * 100) / 100),
          seat: ladderPatch.seatNumber,
          order: String(order.orderId || ""),
        });
        this.openPaidQr();
      } else if (openAfterPaid && attempt < 5 && (!order || ["creating", "prepared", "pending"].includes(order.status) || (state && state.verificationPending))) {
        this.refreshTimer = setTimeout(() => this.refreshStatus(true, attempt + 1), [800, 1600, 2600, 4000, 6000][attempt]);
      } else if (openAfterPaid && (!order || !order.paid)) {
        wx.showToast({ title: "支付结果待核对，请刷新订单", icon: "none" });
      }
    }).catch((error) => {
      const isRealMini = typeof wx !== "undefined" && wx && typeof wx.canIUse === "function";
      const channelDown = Boolean(
        !this.data.consultOnlyMode
          && isRealMini
          && COMMUNITY.checkoutEnabled
          && COMMUNITY.wechatQrImage
          && ((error && error.channelUnavailable)
            || (communityService.isChannelUnavailableError && communityService.isChannelUnavailableError(error))),
      );
      if (channelDown) {
        this.setData({
          checkoutReady: false,
          channelFallbackPay: true,
          checking: false,
          verificationPending: false,
          purchaseNote: "",
          showQr: false,
        });
        return;
      }
      const notDeployed = !COMMUNITY.checkoutEnabled && error && error.code === "UNKNOWN_ACTION";
      this.setData({ checkoutReady: false, channelFallbackPay: false, checking: false, verificationPending: !notDeployed, showQr: false });
      if (openAfterPaid) wx.showToast({ title: "暂无法核对，请刷新订单", icon: "none" });
    });
    this._statusPromise = req;
    return req;
  },
  async confirmSeatIfChanged(hadSeatBefore, priceBefore) {
    if (hadSeatBefore && this.data.priceCny === priceBefore) return true;
    if (typeof wx === "undefined" || typeof wx.showModal !== "function") return true;
    return new Promise((resolve) => {
      wx.showModal({
        title: "确认当前席位年费",
        content: `实时核对当前为第 ${this.data.seatNumber} 位创始席位，实付年费 ¥${this.data.priceCny}/年（下一席立涨至 ¥${this.data.nextPriceCny}），确认继续微信支付？`,
        confirmText: "确认支付",
        cancelText: "暂不支付",
        success: (res) => resolve(Boolean(res && res.confirm)),
        fail: () => resolve(false),
      });
    });
  },
  async buy() {
    if (this.data.paying) return;
    if (this.data.consultOnlyMode) {
      this.copyWechat();
      return;
    }
    const hadSeatBefore = Boolean(this.data.seatReady && this.data.joinedCount !== null);
    const priceBefore = this.data.priceCny;
    if (this.data.verificationPending) {
      await this.refreshStatus(false);
    }
    if (!this._statusResolved || !hadSeatBefore || this.data.checking || (!this.data.checkoutReady && !this.data.channelFallbackPay)) {
      if (typeof wx !== "undefined" && typeof wx.showLoading === "function") wx.showLoading({ title: "正在核对实时席位", mask: true });
      try {
        await (this._statusPromise || this.refreshStatus(false));
      } finally {
        if (typeof wx !== "undefined" && typeof wx.hideLoading === "function") {
          try { wx.hideLoading(); } catch (_) {}
        }
      }
      if (this.data.consultOnlyMode) {
        this.copyWechat();
        return;
      }
      if ((!this.data.checkoutReady && !this.data.channelFallbackPay) || (this.data.order && this.data.order.paid) || this.data.verificationPending || !this.data.seatReady) {
        if (typeof wx !== "undefined" && typeof wx.showToast === "function") {
          wx.showToast({ title: this.data.purchaseNote || "席位价格核对中，请稍后重试", icon: "none" });
        }
        return;
      }
    }
    const confirmedSeat = await this.confirmSeatIfChanged(hadSeatBefore, priceBefore);
    if (!confirmedSeat) return;

    track("pay_click", {
      price: Number(this.data.priceCny) || 298,
      seat: Number(this.data.seatNumber) || 1,
    });
    this.setData({ paying: true });
    if (typeof communityService.startMembershipPayment === "function") {
      const offer = OFFERS.find((item) => item && item.id === OFFER_ID);
      try {
        const res = await communityService.startMembershipPayment({
          entry: "community_page",
          termsVersion: COMMUNITY.termsVersion,
          consultWechat: (offer && offer.copy) || "",
          onSuccess: async () => {
            await this.refreshStatus(true);
          },
        });
        if (!res || !res.ok) {
          track("pay_cancel", {
            reason: res && res.cancelled ? "user_cancel" : (res && res.channelDown ? "channel_unavailable" : (res && res.iosBlocked ? "ios_blocked" : "pay_error")),
            ios: Boolean(res && res.iosBlocked),
            message: String((res && res.message) || "").slice(0, 80),
          });
          if (!res || !res.channelDown) this.refreshStatus(false);
        }
      } finally {
        this.setData({ paying: false });
      }
      return;
    }
    communityService.purchase(COMMUNITY.termsVersion).then(() => this.refreshStatus(true)).catch((error) => {
      const msg = String((error && (error.errMsg || error.message)) || "");
      const cancelled = /cancel/i.test(msg);
      const channelDown = !cancelled && Boolean(
        (error && error.channelUnavailable)
          || (communityService.isChannelUnavailableError && communityService.isChannelUnavailableError(error)),
      );
      const iosBlocked = !cancelled && !channelDown && /banned|virtual|iOS|不可用/i.test(msg);
      track("pay_cancel", {
        reason: cancelled ? "user_cancel" : (channelDown ? "channel_unavailable" : (iosBlocked ? "ios_blocked" : "pay_error")),
        ios: Boolean(iosBlocked),
        message: msg.slice(0, 80),
      });
      if (cancelled) {
        if (typeof wx.showToast === "function") wx.showToast({ title: "已取消支付", icon: "none" });
      } else if (channelDown) {
        this.openConsultQr();
        if (typeof wx.showToast === "function") {
          wx.showToast({ title: "收银通道升级中，可添加主理人微信", icon: "none", duration: 2600 });
        }
      } else if (typeof wx.showModal === "function") {
        wx.showModal({
          title: iosBlocked ? "当前端暂不支持直付" : "微信支付未完成",
          content: iosBlocked
            ? "钱未扣除，可点下方复制微信号由主理人协助处理。"
            : (msg ? `${msg}（钱未扣除，也可点下方复制微信号咨询主理人）` : "钱未扣除，请稍后重试；如已付款请点刷新状态。"),
          showCancel: false,
        });
      }
      if (!channelDown) this.refreshStatus(false);
    }).finally(() => this.setData({ paying: false }));
  },
  openPaidQr() {
    if (!this.data.order || !this.data.order.paid || this.data.verificationPending || !COMMUNITY.wechatQrImage) return;
    this.setData({ showQr: true });
  },
  closePaidQr() { this.setData({ showQr: false, showConsultQr: false }); },
  openConsultQr() {
    if (this.data.qrReady) {
      this.setData({ showConsultQr: true });
    }
    this.copyWechat();
  },
  keepPaidQrOpen() {},
  refreshOrder() { return this.refreshStatus(false); },
  checkAdminAccess() {
    return communityAdmin.access().then((result) => this.setData({ adminAllowed: Boolean(result && result.allowed === true) }))
      .catch(() => this.setData({ adminAllowed: false }));
  },
  openAdmin() {
    if (this.data.adminAllowed) openPage("/pages/community-admin/index");
  },
  copyOrderId() {
    const orderId = this.data.order && this.data.order.orderId;
    if (typeof orderId !== "string" || !/^AC[A-Z0-9]{16,30}$/.test(orderId)) return;
    wx.setClipboardData({ data: orderId,
      success: () => wx.showToast({ title: "订单号已复制", icon: "none" }),
      fail: () => wx.showToast({ title: "复制失败", icon: "none" }),
    });
  },
  copyWechat() {
    const offer = OFFERS.find((item) => item && item.id === OFFER_ID);
    if (!offer || !offer.copy) return;
    wx.setClipboardData({
      data: offer.copy,
      success: () => {
        this.setData({ copiedWechatSuccess: true });
        track("service_copy", { id: offer.id, from: "community" });
        wx.showToast({ title: offer.toast || "已复制", icon: "none" });
      },
      fail: () => wx.showToast({ title: "复制失败", icon: "none" }),
    });
  },
  openTerms() {
    openPage("/pages/community-terms/index");
  },
  openPreview(e) {
    const url = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.url;
    if (url) openPage(url);
  },
  openQrPay() {
    openPage("/pages/qr-pay/index?entry=community_alt");
  },
  openRedeemOnly() {
    openPage("/pages/qr-pay/index?entry=community_redeem&mode=redeem");
  },
  openLegal() {
    openPage("/pages/legal/index");
  },
  goBack() {
    wx.navigateBack({ fail: () => goHome() });
  },
  goHome() {
    goHome();
  },
  onShareAppMessage() {
    track("share_tap", { page: "community" });
    return { title: "年度会员群｜望岳", path: "/pages/community/index" };
  },
  onShareTimeline() {
    return { title: "年度会员群｜望岳" };
  },
  onAddToFavorites() {
    return { title: "年度会员群｜望岳" };
  },
});
