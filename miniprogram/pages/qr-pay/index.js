const COMMUNITY = require("../../config/community");
const OFFERS = require("../../config/offers");
const community = require("../../services/community");
const { track } = require("../../utils/analytics");
const { goHome } = require("../../utils/nav");

const LADDER_CACHE_KEY = "wangchao_community_ladder_v1";

function stepPriceCny(paidCount = 0) {
  const base = Number(COMMUNITY.priceCny) || 298;
  const step = Number(COMMUNITY.stepPriceCny) || 100;
  const cap = Number(COMMUNITY.originalPriceCny) || 29800;
  const n = Number.isInteger(paidCount) && paidCount > 0 ? paidCount : 0;
  return Math.min(cap, base + n * step);
}

function peekCachedJoinedCount() {
  try {
    if (typeof wx !== "undefined" && typeof wx.getStorageSync === "function") {
      const cached = wx.getStorageSync(LADDER_CACHE_KEY);
      if (cached && Number.isInteger(cached.joinedCount) && cached.joinedCount >= 0) return cached.joinedCount;
    }
  } catch (_) {}
  return 0;
}

function writeBase64Png(orderId, dataUrl) {
  if (!dataUrl || typeof dataUrl !== "string") return "";
  const prefix = "base64,";
  const idx = dataUrl.indexOf(prefix);
  if (idx < 0) return dataUrl;
  try {
    if (typeof wx !== "undefined" && wx && wx.env && wx.env.USER_DATA_PATH && typeof wx.getFileSystemManager === "function") {
      const cleanId = String(orderId || Date.now()).replace(/[^a-zA-Z0-9_-]/g, "");
      const file = `${wx.env.USER_DATA_PATH}/wy_pay_qr_${cleanId}.png`;
      wx.getFileSystemManager().writeFileSync(file, dataUrl.slice(idx + prefix.length), "base64");
      return file;
    }
  } catch (_) {}
  return dataUrl;
}

Page({
  data: {
    seatNumber: 1,
    priceCny: COMMUNITY.priceCny || 298,
    loading: true,
    checking: false,
    redeeming: false,
    errMsg: "",
    orderId: "",
    qrSrc: "",
    inviteCode: "",
    visitorCode: "",
    wxId: "",
    paidDone: false,
    qrReady: Boolean(COMMUNITY.wechatQrImage),
    groupQrImage: COMMUNITY.wechatQrImage || "",
  },

  onLoad(query = {}) {
    this._entry = String(query.entry || "qr_pay");
    const offer = OFFERS.find((item) => item && item.id === "paid-group");
    const joinedCount = peekCachedJoinedCount();
    const priceCny = stepPriceCny(joinedCount);
    const visitorCode = community.getVisitorCode ? community.getVisitorCode() : "";
    this.setData({
      seatNumber: joinedCount + 1,
      priceCny,
      visitorCode,
      wxId: (offer && offer.copy) || "",
    });
    this.createOrder();
  },

  onShow() {
    if (this._paused && this.data.orderId && !this.data.paidDone) {
      this._paused = false;
      this.pollOnce(false);
    }
  },

  onHide() {
    this._paused = true;
    this.clearPoll();
  },

  onUnload() {
    this._unloaded = true;
    this.clearPoll();
  },

  clearPoll() {
    if (this._pollTimer) {
      clearTimeout(this._pollTimer);
      this._pollTimer = null;
    }
  },

  reloadOrder() {
    this.createOrder();
  },

  createOrder() {
    this.clearPoll();
    this._pollTries = 0;
    const reqSeq = (this._reqSeq || 0) + 1;
    this._reqSeq = reqSeq;
    this.setData({ loading: true, errMsg: "", qrSrc: "", orderId: "" });
    community.createNativeOrder({
      entry: this._entry,
      termsVersion: COMMUNITY.termsVersion,
    }).then((res) => {
      if (this._unloaded || this._reqSeq !== reqSeq) return;
      if (res && res.alreadyPaid) {
        this.onPaidSuccess(res.orderId || "");
        return;
      }
      const checkout = (res && res.checkout) || {};
      const rawQr = checkout.qrDataUrl || "";
      const oid = (res && res.orderId) || "";
      if (!oid || !rawQr) {
        throw new Error("暂时未能生成官方付款码，可使用下方开通码激活或复制微信号由群主秒开");
      }
      const localSrc = writeBase64Png(oid, rawQr);
      const nextPrice = res.amountFen ? Math.round(Number(res.amountFen) / 100) : this.data.priceCny;
      this._localQrFile = localSrc.startsWith("data:") ? "" : localSrc;
      this.setData({
        loading: false,
        orderId: oid,
        qrSrc: localSrc,
        priceCny: nextPrice,
        visitorCode: (res && res.visitorCode) || this.data.visitorCode,
      });
      this.schedulePoll();
    }).catch((err) => {
      if (this._unloaded || this._reqSeq !== reqSeq) return;
      const channelDown = community.isChannelUnavailableError && community.isChannelUnavailableError(err);
      this.setData({
        loading: false,
        errMsg: channelDown
          ? "官方扫码收银台正在同步开通，你可直接在下方输入群主发放的开通码立即激活会员。"
          : ((err && err.message) || "生成官方付款码失败，请重试或使用下方开通码激活"),
      });
    });
  },

  schedulePoll() {
    this.clearPoll();
    if (this._unloaded || this.data.paidDone || !this.data.orderId) return;
    if ((this._pollTries || 0) >= 120) return;
    this._pollTimer = setTimeout(() => this.pollOnce(false), 2500);
  },

  pollOnce(manual = false) {
    const oid = this.data.orderId;
    if (!oid || this.data.paidDone) return;
    this._pollTries = (this._pollTries || 0) + 1;
    if (manual) this.setData({ checking: true });
    community.checkOrderStatus(oid).then((res) => {
      if (manual) this.setData({ checking: false });
      if (res && res.paid) {
        this.onPaidSuccess(oid);
        return;
      }
      if (manual && typeof wx !== "undefined" && typeof wx.showToast === "function") {
        wx.showToast({ title: "暂未查到入账，若刚付完请等2秒再点", icon: "none", duration: 2500 });
      }
      this.schedulePoll();
    }).catch(() => {
      if (manual) {
        this.setData({ checking: false });
        if (typeof wx !== "undefined" && typeof wx.showToast === "function") {
          wx.showToast({ title: "网络波动，请再点一次核对", icon: "none" });
        }
      }
      this.schedulePoll();
    });
  },

  checkPaidNow() {
    this.pollOnce(true);
  },

  onPaidSuccess(orderId) {
    if (this.data.paidDone) return;
    this.clearPoll();
    track("pay_ok", {
      price: Number(this.data.priceCny) || 298,
      seat: Number(this.data.seatNumber) || 1,
      order: String(orderId || ""),
    });
    this.setData({ paidDone: true, loading: false, checking: false });
    if (typeof wx !== "undefined" && typeof wx.showToast === "function") {
      wx.showToast({ title: "会员已自动开通", icon: "success" });
    }
  },

  previewQr() {
    if (!this.data.qrSrc || typeof wx === "undefined" || typeof wx.previewImage !== "function") return;
    wx.previewImage({ urls: [this.data.qrSrc], current: this.data.qrSrc });
  },

  saveQr() {
    const filePath = this._localQrFile || this.data.qrSrc;
    if (!filePath || typeof wx === "undefined" || typeof wx.saveImageToPhotosAlbum !== "function") return;
    wx.saveImageToPhotosAlbum({
      filePath,
      success: () => {
        if (typeof wx.showModal === "function") {
          wx.showModal({
            title: "付款码已保存到相册",
            content: "请回到微信右上角「+ → 扫一扫 → 右下角相册」选码完成支付，付完切回本页即自动开通。",
            showCancel: false,
          });
        }
      },
      fail: () => {
        this.previewQr();
      },
    });
  },

  onCodeInput(e) {
    this.setData({ inviteCode: String((e && e.detail && e.detail.value) || "").trim() });
  },

  redeemCode() {
    if (this.data.redeeming) return;
    const code = String(this.data.inviteCode || "").trim();
    if (!code) {
      if (typeof wx !== "undefined" && typeof wx.showToast === "function") {
        wx.showToast({ title: "请先输入开通码", icon: "none" });
      }
      return;
    }
    this.setData({ redeeming: true });
    community.redeemInviteCode(code).then((res) => {
      const ordId = (res && res.order && res.order.orderId) || "";
      this.onPaidSuccess(ordId);
    }).catch((err) => {
      if (typeof wx !== "undefined" && typeof wx.showModal === "function") {
        wx.showModal({
          title: "兑换未成功",
          content: (err && err.message) || "开通码无效或网络异常，请核对后重试",
          showCancel: false,
        });
      }
    }).finally(() => {
      this.setData({ redeeming: false });
    });
  },

  copyWx() {
    if (!this.data.wxId || typeof wx === "undefined" || typeof wx.setClipboardData !== "function") return;
    wx.setClipboardData({
      data: this.data.wxId,
      success: () => {
        track("service_copy", { id: "paid-group", from: "qr_pay" });
        if (typeof wx.showToast === "function") {
          wx.showToast({ title: "微信号已复制", icon: "success" });
        }
      },
    });
  },

  closeGroupQr() {
    this.goBack();
  },

  noop() {},

  goBack() {
    if (typeof wx !== "undefined" && typeof wx.navigateBack === "function") {
      wx.navigateBack({ fail: () => goHome() });
      return;
    }
    goHome();
  },

  goHome() {
    goHome();
  },
});
