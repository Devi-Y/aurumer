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
const communityService = require("../../services/community");
const communityAdmin = require("../../services/community-admin");
const { displayBeijing } = require("../../utils/community-admin");

const OFFER_ID = "paid-group";
const VIP_CACHE_KEY = "wangchao_community_vip_v1";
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
  const step = Number(COMMUNITY.stepPriceCny) || 100;
  const cap = Number(COMMUNITY.originalPriceCny) || 29800;
  const priceCny = stepPriceCny(n);
  const nextPriceCny = stepPriceCny(n + 1);
  const seatNumber = n + 1;
  const seatBadge = n === 0
    ? (COMMUNITY.founderTagText || "第1位入群享0.1折创始地板价")
    : (priceCny >= cap
      ? "已恢复标准年费"
      : `当前第${seatNumber}席创始名额 · 下一席立涨 ¥${step}`);
  const heroSeatTag = !hasCount
    ? "席位同步中"
    : (priceCny >= cap ? "标准年费" : `第${seatNumber}席 · 每单涨¥${step}`);

  return {
    seatReady: hasCount,
    joinedCount: hasCount ? n : null,
    seatNumber,
    currentSeat: seatNumber,
    priceCny,
    nextPriceCny,
    priceLabel: `${priceCny} 元 / ${COMMUNITY.termLabel}`,
    seatBadge,
    heroSeatTag,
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

function peekCachedVip() {
  try {
    if (typeof wx !== "undefined" && typeof wx.getStorageSync === "function") {
      const cached = wx.getStorageSync(VIP_CACHE_KEY);
      if (cached && typeof cached.paid === "boolean") return cached;
    }
  } catch (_) {}
  return null;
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
const trustItems = COMMUNITY.trustItems || [];

Page({
  data: {
    displayMode: getDisplayMode(),
    isIos: initIos,
    paymentEnabled: true,
    // 仅由云端紧急开关 paymentEnabled === false 触发，全平台（含 iOS 与安卓）统一走正常微信支付
    consultOnlyMode: false,
    activeTier: "tools",
    heroSubtitle: COMMUNITY.subtitle || "6大板块 · 16项私行工具 · 岳老师进群交流与线下见面",
    heroCheckItems: COMMUNITY.heroCheckItems || [],
    toolsHubUrl: COMMUNITY.toolsHubUrl || "",
    toolPreviews: COMMUNITY.toolPreviews || [],
    pillars: COMMUNITY.pillars || [],
    compareRows: COMMUNITY.compareRows || [],
    trustItems,
    join: null,
    originalPriceCny: COMMUNITY.originalPriceCny || 29800,
    originalPriceText: COMMUNITY.originalPriceText || "¥29,800",
    originalPriceLabel: COMMUNITY.originalPriceLabel || `工具费原价 ${COMMUNITY.originalPriceText || "¥29,800"}/人/${COMMUNITY.termLabel || "年"}`,
    priceLadderRuleText: COMMUNITY.priceLadderRuleText || "创始打折 ¥298 起 · 每下单1人立涨 ¥100 · 不自动续费",
    fullProcessTier: COMMUNITY.fullProcessTier || null,
    stepPriceCny: COMMUNITY.stepPriceCny || 100,
    ...initialLadder,
    termLabel: COMMUNITY.termLabel,
    canPayConfig: Boolean(COMMUNITY.checkoutEnabled && COMMUNITY.wechatQrImage),
    purchaseNote: COMMUNITY.checkoutEnabled ? "正在核对支付状态…" : "暂未开放付款，可先咨询。",
    footerDisclaimer: FOOTER_DISCLAIMER,
    checkoutReady: false,
    jsapiReady: true,
    nativeQrReady: false,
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
    const memStatus = communityService.peekCachedStatus ? communityService.peekCachedStatus() : null;
    const memJoined = memStatus && Number.isInteger(Number(memStatus.joinedCount)) && Number(memStatus.joinedCount) >= 0
      ? Number(memStatus.joinedCount)
      : null;
    const cachedCount = memJoined !== null ? memJoined : peekCachedJoinedCount();
    const cachedVip = peekCachedVip();
    const isIos = Boolean(communityService.isIosPlatform && communityService.isIosPlatform());
    const initialTier = options && String(options.tier || "").toLowerCase() === "full" ? "full" : "tools";
    const initPatch = {
      displayMode: getDisplayMode(),
      isIos,
      consultOnlyMode: memStatus ? memStatus.paymentEnabled === false : !this.data.paymentEnabled,
      activeTier: initialTier,
      join,
      ...buildLadderView(cachedCount),
    };
    const memPaid = Boolean(memStatus && memStatus.order && memStatus.order.paid && !memStatus.verificationPending);
    if (memPaid && !this.data.order) {
      initPatch.order = { paid: true, orderId: memStatus.order.orderId || "" };
    } else if (cachedVip && cachedVip.paid && !this.data.order) {
      initPatch.order = { paid: true, orderId: cachedVip.orderId || "" };
    }
    this.setData(initPatch);
    track("community_open", { from: String(options.from || "direct") });
    // 消除并发双登录：refreshStatus 内部按需完成单次 wx.login() 与状态同步
    if (hasDirectPayGateway() || (typeof wx !== "undefined" && wx.cloud)) this.refreshStatus(false);
  },
  onShow() {
    const mode = getDisplayMode();
    const cachedCount = peekCachedJoinedCount();
    const cachedVip = peekCachedVip();
    const patch = {};
    if (mode !== this.data.displayMode) patch.displayMode = mode;
    if (cachedCount !== null && cachedCount !== this.data.joinedCount) {
      Object.assign(patch, buildLadderView(cachedCount));
    }
    if (cachedVip && cachedVip.paid && !(this.data.order && this.data.order.paid)) {
      patch.order = { paid: true, orderId: cachedVip.orderId || "" };
      patch.verificationPending = false;
    }
    if (Object.keys(patch).length) this.setData(patch);
    if (this.hasShown && (hasDirectPayGateway() || (typeof wx !== "undefined" && wx.cloud)) && !this.data.paying) this.refreshStatus(false);
    this.hasShown = true;
  },
  onHide() {},
  onUnload() {
    if (this.refreshTimer) clearTimeout(this.refreshTimer);
  },
  switchTier(e) {
    const next = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.tier;
    const tier = next === "full" ? "full" : "tools";
    if (tier === this.data.activeTier) return;
    this.setData({ activeTier: tier });
  },
  switchToFullTier() {
    if (this.data.activeTier !== "full") this.setData({ activeTier: "full" });
  },
  refreshStatus(openAfterPaid = false, attempt = 0) {
    this.setData({ checking: true });
    const req = communityService.status().then((state) => {
      this._statusResolved = true;
      const paymentEnabled = !state || state.paymentEnabled !== false;
      const consultOnlyMode = !paymentEnabled;
      const jsapiReady = state && typeof state.jsapiReady === "boolean" ? state.jsapiReady : true;
      const nativeQrReady = Boolean(state && state.nativeQrReady);
      const rawOrder = (state && state.order) || null;
      const order = rawOrder && rawOrder.paid && !(state && state.verificationPending) && rawOrder.fulfillment
        ? { ...rawOrder, endsText: displayBeijing(rawOrder.fulfillment.endsAt) } : rawOrder;
      const checkoutReady = Boolean(
        !consultOnlyMode
          && COMMUNITY.checkoutEnabled
          && COMMUNITY.wechatQrImage
          && state
          && (state.checkoutReady || state.jsapiReady || state.nativeQrReady),
      );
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
          wx.setStorageSync(VIP_CACHE_KEY, {
            paid: isPaidVerified,
            orderId: isPaidVerified && order && order.orderId ? order.orderId : "",
            at: Date.now(),
          });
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
        jsapiReady,
        nativeQrReady,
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
    if (this._payLock || this.data.paying) return;
    if (this.data.consultOnlyMode) {
      this.openConsultQr();
      return;
    }
    this._payLock = true;
    try {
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

      // Bug-1: JSAPI 暂不可用但官方扫码直付就绪时，直接静默跳转官方扫码页，杜绝报错弹窗
      if (!this.data.jsapiReady && this.data.nativeQrReady) {
        openPage("/pages/qr-pay/index?entry=community_page");
        return;
      }

      this.setData({ paying: true });
      if (typeof communityService.startMembershipPayment === "function") {
        const offer = OFFERS.find((item) => item && item.id === OFFER_ID);
        try {
          const res = await communityService.startMembershipPayment({
            entry: "community_page",
            termsVersion: COMMUNITY.termsVersion,
            consultWechat: (offer && offer.copy) || "",
            onSuccess: async (orderId, confirmed) => {
              if (confirmed) {
                this.setData({
                  order: { ...(this.data.order || {}), paid: true, orderId: orderId || (this.data.order && this.data.order.orderId) || "" },
                  verificationPending: false,
                  showQr: Boolean(COMMUNITY.wechatQrImage),
                });
              }
              await this.refreshStatus(!confirmed);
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
      await communityService.purchase(COMMUNITY.termsVersion).then(() => this.refreshStatus(true)).catch((error) => {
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
    } finally {
      this._payLock = false;
    }
  },
  openPaidQr() {
    if (!this.data.order || !this.data.order.paid || this.data.verificationPending || !COMMUNITY.wechatQrImage) return;
    this.setData({ showQr: true });
  },
  previewPaidQr() {
    const src = this.data.qrImage || COMMUNITY.wechatQrImage;
    if (src && typeof wx !== "undefined" && typeof wx.previewImage === "function") {
      wx.previewImage({ urls: [src], current: src });
    }
  },
  closePaidQr() { this.setData({ showQr: false, showConsultQr: false }); },
  openConsultQr() {
    if (this.data.qrReady) {
      this.setData({
        showConsultQr: true,
        consultQrRemark: "望岳交流",
        consultQrHint: "进群交流 · 1v1 答疑 · 深圳线下见面",
      });
      track("offer_qr_open", { id: OFFER_ID, from: "community" });
      return;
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
        consultQrHint: "预约家族全流程 1v1 陪跑 · 深圳线下见面",
      });
      track("offer_qr_open", { id: OFFER_ID, from: "community_full_process" });
      return;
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
    wx.setClipboardData({
      data: orderId,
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
  openToolsHub() {
    if (this.data.toolsHubUrl) openPage(this.data.toolsHubUrl);
  },
  openPreview(e) {
    const url = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.url;
    if (url) openPage(url);
  },
  openQrPay() {
    openPage("/pages/qr-pay/index?entry=community_alt");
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
    return { title: "望岳投资年度会员 · 进群交流与线下见面", path: "/pages/community/index" };
  },
  onShareTimeline() {
    return { title: "望岳投资年度会员 · 进群交流与线下见面" };
  },
  onAddToFavorites() {
    return { title: "望岳投资年度会员 · 进群交流与线下见面" };
  },
});
