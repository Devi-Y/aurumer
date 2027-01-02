"use strict";

const { saveQrToAlbum, copyText } = require("../../utils/save-qr");
let OFFERS = [];
try { OFFERS = require("../../config/offers"); } catch (_) { OFFERS = []; }
let COMMUNITY = {};
try { COMMUNITY = require("../../config/community"); } catch (_) { COMMUNITY = {}; }

const PAID_GROUP_OFFER = Array.isArray(OFFERS) ? OFFERS.find((x) => x && x.id === "paid-group") : null;
const DEFAULT_QR_SRC = (COMMUNITY && COMMUNITY.wechatQrImage) || "/assets/offers/community-wechat.jpg";
const DEFAULT_WECHAT_ID = (PAID_GROUP_OFFER && PAID_GROUP_OFFER.copy) ? String(PAID_GROUP_OFFER.copy) : "";

function normalizeQrSrc(src) {
  const clean = String(src || "").trim();
  if (!clean || clean === "/assets/offers/yue-wechat-qr.jpg") {
    return DEFAULT_QR_SRC;
  }
  return clean;
}

function normalizeWechatId(val) {
  const clean = String(val || "").trim();
  return clean || DEFAULT_WECHAT_ID;
}

Component({
  options: {
    addGlobalClass: true,
  },
  properties: {
    visible: { type: Boolean, value: false },
    remark: { type: String, value: "" },
    title: { type: String, value: "添加岳老师微信" },
    subtitle: { type: String, value: "进群交流 · 1v1 答疑 · 深圳线下见面" },
    qrSrc: { type: String, value: DEFAULT_QR_SRC },
    wechatId: { type: String, value: "" },
    paidOrderId: { type: String, value: "" },
    disclosure: { type: String, value: "" },
    customQr: { type: Boolean, value: false },
  },
  data: {
    effectiveQrSrc: DEFAULT_QR_SRC,
    effectiveWechatId: DEFAULT_WECHAT_ID,
    saving: false,
    savedOk: false,
    copiedWechat: false,
    copiedRemark: false,
    copiedOrder: false,
  },
  observers: {
    qrSrc(nextSrc) {
      const normalized = normalizeQrSrc(nextSrc);
      if (normalized !== this.data.effectiveQrSrc) {
        this.setData({ effectiveQrSrc: normalized });
      }
    },
    wechatId(nextId) {
      const normalized = normalizeWechatId(nextId);
      if (normalized !== this.data.effectiveWechatId) {
        this.setData({ effectiveWechatId: normalized });
      }
    },
    visible(isOpen) {
      if (isOpen) {
        this.setData({
          effectiveQrSrc: normalizeQrSrc(this.properties.qrSrc),
          effectiveWechatId: normalizeWechatId(this.properties.wechatId),
          saving: false,
          savedOk: false,
          copiedWechat: false,
          copiedRemark: false,
          copiedOrder: false,
        });
      }
    },
  },
  methods: {
    noop() {},
    onClose() {
      this.triggerEvent("close");
    },
    onQrError() {
      if (this.data.effectiveQrSrc !== DEFAULT_QR_SRC) {
        this.setData({ effectiveQrSrc: DEFAULT_QR_SRC });
      }
    },
    previewQr() {
      const src = this.data.effectiveQrSrc || DEFAULT_QR_SRC;
      if (typeof wx !== "undefined" && wx && typeof wx.previewImage === "function") {
        wx.previewImage({ urls: [src], current: src });
      }
    },
    async onSaveAlbum() {
      if (this.data.saving) return;
      const src = this.data.effectiveQrSrc || DEFAULT_QR_SRC;
      this.setData({ saving: true });
      try {
        const res = await saveQrToAlbum(src, { successToast: "二维码已保存到相册" });
        if (res && res.ok) this.setData({ savedOk: true });
      } finally {
        this.setData({ saving: false });
      }
    },
    async onCopyWechat() {
      const wxId = normalizeWechatId(this.properties.wechatId);
      if (!wxId) return;
      const remark = String(this.properties.remark || "").trim();
      const tip = remark ? `已复制微信号 ${wxId}，备注「${remark}」` : `已复制微信号 ${wxId}`;
      const ok = await copyText(wxId, tip);
      if (ok) this.setData({ copiedWechat: true });
    },
    async onCopyRemark() {
      const remark = String(this.properties.remark || "").trim();
      if (!remark) return;
      const ok = await copyText(remark, `已复制备注「${remark}」`);
      if (ok) this.setData({ copiedRemark: true });
    },
    async onCopyOrderId() {
      const oid = String(this.properties.paidOrderId || "").trim();
      if (!oid) return;
      const ok = await copyText(oid, "订单号已复制");
      if (ok) this.setData({ copiedOrder: true });
    },
  },
});
