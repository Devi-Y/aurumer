"use strict";

const OFFERS = require("../../config/offers");
const COMMUNITY = require("../../config/community");
let RUNTIME = {};
try { RUNTIME = require("../../config/runtime"); } catch (_) { RUNTIME = {}; }
let getDisplayMode = () => "standard";
try { ({ getDisplayMode } = require("../../utils/display-mode")); } catch (_) {}
const { track } = require("../../utils/analytics");
const { goHome, openPage } = require("../../utils/nav");
const { FOOTER_DISCLAIMER } = require("../../utils/disclaimer");
const { meUiIcons } = require("../../utils/svg-charts");
const communityService = require("../../services/community");
const communityAdmin = require("../../services/community-admin");
const { displayBeijing } = require("../../utils/community-admin");

const OFFER_ID = "paid-group";
const VIP_CACHE_KEY = "wangchao_community_vip_v1";
const LADDER_CACHE_KEY = "wangchao_community_ladder_v1";
const COLD_START_THRESHOLD = 20;
const ICONS = meUiIcons();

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
  const step = Number(COMMUNITY.stepPriceCny) || 100;
  const priceCny = stepPriceCny(n);
  const nextPriceCny = stepPriceCny(n + 1);
  const seatNumber = n + 1;
  const seatBadge = n === 0
    ? (COMMUNITY.founderTagText || "第1位入群享0.1折创始地板价")
    : (priceCny >= (COMMUNITY.originalPriceCny || 29800)
      ? "已恢复标准年费"
      : `当前第${seatNumber}席创始名额 · 下一席立涨 ¥${step}`);
  const displaySeatBadge = hasCount
    ? (n >= COLD_START_THRESHOLD
      ? `已有 ${n} 个家庭加入 · 当前第 ${seatNumber} 席 ¥${priceCny}/年`
      : `当前第 ${seatNumber} 席创始名额 · 下一席立涨 ¥${step}`)
    : "正在同步实时席位…";
  const seatMainText = !hasCount
    ? "实时席位同步中"
    : (n >= COLD_START_THRESHOLD
      ? `已有 ${n} 个家庭加入 · 第 ${seatNumber} 席`
      : `当前第 ${seatNumber} 席创始名额 · 下一席立涨 ¥${step}`);
  const seatSubText = !hasCount || n < COLD_START_THRESHOLD
    ? (COMMUNITY.dataCoverageText || "覆盖 106只港股 · 50只美A核心 · 15家顶级机构")
    : `每增1人 +¥${step} · 365天不自动续费`;
  const seatPillText = !hasCount
    ? "同步中"
    : (n >= COLD_START_THRESHOLD ? `已有${n}个家庭加入` : `第${seatNumber}席创始名额`);
  const perDayText = (priceCny / 365).toFixed(2);
  const dailyCostLine = `折合 ¥${perDayText}/天 · 365天不自动续费 · 7天无理由全退`;

  let ladderSteps;
  if (n === 0) {
    ladderSteps = [
      { seat: "第1席", price: `¥${stepPriceCny(0)}`, state: "now" },
      { seat: "第2席", price: `¥${stepPriceCny(1)}`, state: "next" },
      { seat: "第3席", price: `¥${stepPriceCny(2)}`, state: "next" },
    ];
  } else if (n === 1) {
    ladderSteps = [
      { seat: "第1席", price: `¥${stepPriceCny(0)}✓`, state: "sold" },
      { seat: "第2席", price: `¥${priceCny}`, state: "now" },
      { seat: "第3席", price: `¥${nextPriceCny}`, state: "next" },
    ];
  } else {
    ladderSteps = [
      { seat: `前${n}席`, price: "已定✓", state: "sold" },
      { seat: `第${seatNumber}席`, price: `¥${priceCny}`, state: "now" },
      { seat: `第${seatNumber + 1}席`, price: `¥${nextPriceCny}`, state: "next" },
    ];
  }
  return {
    seatReady: hasCount,
    joinedCount: hasCount ? n : null,
    seatNumber,
    priceCny,
    nextPriceCny,
    priceLabel: `${priceCny} 元 / ${COMMUNITY.termLabel}`,
    dailyCostText: n === 0 ? (COMMUNITY.dailyCostText || "每天仅 ¥0.82") : `每天约 ¥${perDayText}`,
    perDayText,
    dailyCostLine,
    seatBadge,
    displaySeatBadge,
    seatPillText,
    seatMainText,
    seatSubText,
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
const trustItems = (COMMUNITY.trustItems || []).map((t) => ({
  ...t,
  icon: ICONS[t.iconKey] || "",
}));

Page({
  data: {
    displayMode: getDisplayMode(),
    isIos: initIos,
    paymentEnabled: true,
    consultOnlyMode: initIos,
    heroTitle: COMMUNITY.title || "望岳 · 全球资产与家庭现金流会员",
    heroSubtitle: COMMUNITY.subtitle || "6大决策工具 · 岳老师365天1v1答疑 · 进群交流与线下见面",
    dataCoverageText: COMMUNITY.dataCoverageText || "覆盖 106只港股 · 50只美A核心 · 15家顶级机构",
    toolPreviews: COMMUNITY.toolPreviews || [],
    roiRows: COMMUNITY.roiRows || [],
    roiFootnote: COMMUNITY.roiFootnote || "注：以上为公开税率、发行规费与中介报价对照，不含收益承诺。",
    pillars: COMMUNITY.pillars || [],
    compareRows: COMMUNITY.compareRows || [],
    trustItems,
    join: null,
    originalPriceCny: COMMUNITY.originalPriceCny || 29800,
    originalPriceText: COMMUNITY.originalPriceText || "¥29,800",
    originalPriceLabel: COMMUNITY.originalPriceLabel || `工具费原价 ${COMMUNITY.originalPriceText || "¥29,800"}/人/${COMMUNITY.termLabel || "年"}`,
    priceLadderRuleText: COMMUNITY.priceLadderRuleText || "第1位创始价 ¥298 起 · 每下单1人立涨 ¥100 · 封顶 ¥29,800/人/年",
    fullProcessTier: COMMUNITY.fullProcessTier || null,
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
    consultQrRemark: "望岳交流",
    consultQrHint: "备注「望岳交流」，添加即可进群交流与预约线下见面",
    copiedWechatSuccess: false,
    adminAllowed: false,
  },
  onLoad(options = {}) {
    const offer = OFFERS.find((item) => item && item.id === OFFER_ID);
    const join = offer && offer.copy
      ? { label: offer.label || "添加岳老师微信 · 进群交流与线下见面", wechat: offer.copy, disclosure: offer.disclosure || "" }
      : null;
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
      const nextNote = checkoutReady ? "" : (COMMUNITY.checkoutEnabled ? "当前暂未开放付款，可先了解服务约定或添加岳老师微信交流。" : "暂未开放付款，可先了解服务与退款约定。");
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
        content: `实时核对当前为第 ${this.data.seatNumber} 席创始名额，实付年费 ¥${this.data.priceCny}/年（下一席立涨至 ¥${this.data.nextPriceCny}），确认继续微信支付？`,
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
      this.openConsultQr();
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
        this.openConsultQr();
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
          wx.showToast({ title: "收银通道升级中，可添加岳老师微信", icon: "none", duration: 2600 });
        }
      } else if (typeof wx.showModal === "function") {
        wx.showModal({
          title: iosBlocked ? "当前端暂不支持直付" : "微信支付未完成",
          content: iosBlocked
            ? "钱未扣除，可点下方添加岳老师微信由岳老师协助处理。"
            : (msg ? `${msg}（钱未扣除，也可点下方添加岳老师微信交流）` : "钱未扣除，请稍后重试；如已付款请点刷新状态。"),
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
      this.setData({
        showConsultQr: true,
        consultQrRemark: "望岳交流",
        consultQrHint: "备注「望岳交流」，添加即可进群交流与预约线下见面",
      });
      track("offer_qr_open", { id: OFFER_ID, from: "community" });
    }
    this.copyWechat();
  },
  openFullProcessQr() {
    const fp = this.data.fullProcessTier || COMMUNITY.fullProcessTier || {};
    const remark = fp.consultRemark || "望岳全流程";
    if (this.data.qrReady) {
      this.setData({
        showConsultQr: true,
        consultQrRemark: remark,
        consultQrHint: `备注「${remark}」，添加岳老师预约家族全流程陪跑与深圳线下见面`,
      });
      track("offer_qr_open", { id: OFFER_ID, from: "community_full_process" });
    }
    this.copyWechat(`已复制微信号，添加请备注「${remark}」`);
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
  copyWechat(arg) {
    const offer = OFFERS.find((item) => item && item.id === OFFER_ID);
    if (!offer || !offer.copy) return;
    const customToast = typeof arg === "string" && arg ? arg : "";
    wx.setClipboardData({
      data: offer.copy,
      success: () => {
        this.setData({ copiedWechatSuccess: true });
        track("service_copy", { id: offer.id, from: "community" });
        wx.showToast({ title: customToast || offer.toast || "已复制岳老师微信号", icon: "none" });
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
    return { title: "望岳年度会员 · 进群交流与线下见面", path: "/pages/community/index" };
  },
  onShareTimeline() {
    return { title: "望岳年度会员 · 进群交流与线下见面" };
  },
  onAddToFavorites() {
    return { title: "望岳年度会员 · 进群交流与线下见面" };
  },
});
