const OFFERS = require("../../config/offers");
const COMMUNITY = require("../../config/community");
const { track } = require("../../utils/analytics");
const { goHome, openPage } = require("../../utils/nav");
const { FOOTER_DISCLAIMER } = require("../../utils/disclaimer");
const communityService = require("../../services/community");
const communityAdmin = require("../../services/community-admin");
const { displayBeijing } = require("../../utils/community-admin");

const OFFER_ID = "paid-group";

const SHORT_PERKS = [
  { no: "01", title: "港股打新提醒" },
  { no: "02", title: "美股财报拆解" },
  { no: "03", title: "A股收息跟踪" },
  { no: "04", title: "黄金波段对照" },
  { no: "05", title: "大佬调仓清单" },
  { no: "06", title: "主理人1对1" },
];

function calcCountdown(endIso) {
  const endMs = Date.parse(endIso);
  const diff = Math.max(0, endMs - Date.now());
  if (!Number.isFinite(endMs) || diff <= 0) return null;
  const totalSec = Math.floor(diff / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = String(Math.floor((totalSec % 86400) / 3600)).padStart(2, "0");
  const mins = String(Math.floor((totalSec % 3600) / 60)).padStart(2, "0");
  const secs = String(totalSec % 60).padStart(2, "0");
  return { days, hours, mins, secs };
}

function priceNow() {
  return Date.now() > Date.parse(COMMUNITY.promotionEndsAt) ? COMMUNITY.nextPriceCny : COMMUNITY.priceCny;
}

Page({
  data: {
    perks: SHORT_PERKS,
    join: null,
    priceCny: priceNow(),
    nextPriceCny: COMMUNITY.nextPriceCny,
    joinedCount: null,
    dailyCostText: COMMUNITY.dailyCostText || "每天仅 ¥0.82",
    termLabel: COMMUNITY.termLabel,
    canPayConfig: Boolean(COMMUNITY.checkoutEnabled && COMMUNITY.wechatQrImage),
    priceLabel: `${priceNow()} 元 / ${COMMUNITY.termLabel}`,
    purchaseNote: COMMUNITY.checkoutEnabled ? "正在核对支付状态…" : "暂未开放付款，可先咨询。",
    promotionNote: COMMUNITY.promotionNote,
    countdown: calcCountdown(COMMUNITY.promotionEndsAt),
    footerDisclaimer: FOOTER_DISCLAIMER,
    checkoutReady: false,
    paying: false,
    checking: false,
    order: null,
    verificationPending: false,
    qrReady: Boolean(COMMUNITY.wechatQrImage),
    qrImage: COMMUNITY.wechatQrImage || "",
    showQr: false,
    copiedWechatSuccess: false,
    adminAllowed: false,
  },
  onLoad(options = {}) {
    const offer = OFFERS.find((item) => item && item.id === OFFER_ID);
    const join = offer && offer.copy ? { label: offer.label || "复制微信号", disclosure: offer.disclosure || "" } : null;
    this.setData({
      join,
      countdown: calcCountdown(COMMUNITY.promotionEndsAt),
      priceCny: priceNow(),
      priceLabel: `${priceNow()} 元 / ${COMMUNITY.termLabel}`,
    });
    this.startCountdown();
    track("community_open", { from: String(options.from || "direct") });
    if (wx.cloud) this.refreshStatus(false);
    if (wx.cloud && typeof wx.cloud.callFunction === "function") this.checkAdminAccess();
  },
  onShow() {
    this.startCountdown();
    if (this.hasShown && wx.cloud && !this.data.paying) this.refreshStatus(false);
    this.hasShown = true;
  },
  onHide() {
    this.stopCountdown();
  },
  onUnload() {
    this.stopCountdown();
    if (this.refreshTimer) clearTimeout(this.refreshTimer);
  },
  startCountdown() {
    this.stopCountdown();
    if (typeof setInterval !== "function") return;
    this._cdTimer = setInterval(() => {
      const next = calcCountdown(COMMUNITY.promotionEndsAt);
      this.setData({
        countdown: next,
        ...(next ? {} : { priceCny: priceNow(), priceLabel: `${priceNow()} 元 / ${COMMUNITY.termLabel}` }),
      });
      if (!next) this.stopCountdown();
    }, 1000);
  },
  stopCountdown() {
    if (this._cdTimer) {
      clearInterval(this._cdTimer);
      this._cdTimer = null;
    }
  },
  refreshStatus(openAfterPaid = false, attempt = 0) {
    this.setData({ checking: true });
    const req = communityService.status().then((state) => {
      const rawOrder = state.order || null;
      const order = rawOrder && rawOrder.paid && !state.verificationPending && rawOrder.fulfillment
        ? { ...rawOrder, endsText: displayBeijing(rawOrder.fulfillment.endsAt) } : rawOrder;
      const checkoutReady = Boolean(COMMUNITY.checkoutEnabled && COMMUNITY.wechatQrImage && state.checkoutReady);
      const nextNote = checkoutReady ? "" : (COMMUNITY.checkoutEnabled ? "当前暂未开放付款，可先了解服务约定或添加微信咨询。" : "暂未开放付款，可先了解服务与退款约定。");
      const joinedRaw = Number(state.joinedCount);
      const joinedCount = Number.isInteger(joinedRaw) && joinedRaw >= (COMMUNITY.joinedCountShowFrom || 10) ? joinedRaw : null;
      this.setData({ joinedCount, checkoutReady, order, verificationPending: Boolean(state.verificationPending), checking: false, purchaseNote: nextNote,
        ...(!order || !order.paid || state.verificationPending ? { showQr: false } : {}) });
      if (order && order.paid && !state.verificationPending && openAfterPaid) {
        this.openPaidQr();
      } else if (openAfterPaid && attempt < 5 && (!order || ["creating", "prepared", "pending"].includes(order.status) || state.verificationPending)) {
        this.refreshTimer = setTimeout(() => this.refreshStatus(true, attempt + 1), [800, 1600, 2600, 4000, 6000][attempt]);
      } else if (openAfterPaid && (!order || !order.paid)) {
        wx.showToast({ title: "支付结果待核对，请刷新订单", icon: "none" });
      }
    }).catch((error) => {
      const notDeployed = !COMMUNITY.checkoutEnabled && error && error.code === "UNKNOWN_ACTION";
      this.setData({ checkoutReady: false, checking: false, verificationPending: !notDeployed, showQr: false });
      if (openAfterPaid) wx.showToast({ title: "暂无法核对，请刷新订单", icon: "none" });
    });
    this._statusPromise = req;
    return req;
  },
  async buy() {
    if (this.data.paying) return;
    if (this.data.verificationPending) {
      await this.refreshStatus(false);
    }
    if (!this.data.checkoutReady) {
      if (this.data.checking && this._statusPromise) {
        if (typeof wx.showLoading === "function") wx.showLoading({ title: "正在打开微信支付", mask: true });
        try {
          await this._statusPromise;
        } finally {
          if (typeof wx.hideLoading === "function") {
            try { wx.hideLoading(); } catch (e) {}
          }
        }
      } else {
        await this.refreshStatus(false);
      }
      if (!this.data.checkoutReady || (this.data.order && this.data.order.paid) || this.data.verificationPending) {
        if (typeof wx.showToast === "function") {
          wx.showToast({ title: this.data.purchaseNote || "支付状态核对中，请稍后重试", icon: "none" });
        }
        return;
      }
    }
    this.setData({ paying: true });
    communityService.purchase(COMMUNITY.termsVersion).then(() => this.refreshStatus(true)).catch((error) => {
      const msg = String((error && (error.errMsg || error.message)) || "");
      const cancelled = /cancel/i.test(msg);
      if (cancelled) {
        if (typeof wx.showToast === "function") wx.showToast({ title: "已取消支付", icon: "none" });
      } else if (typeof wx.showModal === "function") {
        const iosBlocked = /banned|virtual|iOS|不可用/i.test(msg);
        wx.showModal({
          title: iosBlocked ? "苹果端暂不支持直付" : "微信支付未完成",
          content: iosBlocked
            ? "受微信苹果端规范限制，钱未扣除，可点下方复制微信号由群主协助开通。"
            : (msg ? `${msg}（钱未扣除，也可点下方复制微信号咨询群主）` : "钱未扣除，请稍后重试；如已付款请点刷新状态。"),
          showCancel: false,
        });
      }
      this.refreshStatus(false);
    }).finally(() => this.setData({ paying: false }));
  },
  openPaidQr() {
    if (!this.data.order || !this.data.order.paid || this.data.verificationPending || !COMMUNITY.wechatQrImage) return;
    this.setData({ showQr: true });
  },
  closePaidQr() { this.setData({ showQr: false }); },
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
    return { title: "年度会员群｜望潮", path: "/pages/community/index" };
  },
  onShareTimeline() {
    return { title: "年度会员群｜望潮" };
  },
  onAddToFavorites() {
    return { title: "年度会员群｜望潮" };
  },
});
