const runtime = require("../config/runtime");
let OFFERS = [];
try { OFFERS = require("../config/offers"); } catch (_) { OFFERS = []; }

const SESSION_KEY = "wangyue_pay_v3_session_v1";
const VISITOR_CODE_KEY = "wangyue_visitor_code_v1";
const REMOTE_OFFERS_KEY = "wangyue_remote_offers_v1";
const ANON_KEY = "aurum_anon_id_v1";
const CONFIRM_TRIES = 5;
const CONFIRM_GAP_MS = 1000;

let loginPromise = null;
let http404CooldownUntil = 0;
let remoteOffersMem = null;
let anonIdMem = "";

function hasHttpPayApi() {
  if (http404CooldownUntil > Date.now()) return false;
  return Boolean(
    runtime
      && typeof runtime.paymentApiUrl === "string"
      && /^https:\/\/[a-z0-9.-]+/i.test(runtime.paymentApiUrl.trim())
      && typeof wx !== "undefined"
      && wx
      && typeof wx.request === "function",
  );
}

function isIosPlatform() {
  try {
    if (typeof wx !== "undefined" && wx) {
      if (typeof wx.getDeviceInfo === "function") {
        const dev = wx.getDeviceInfo();
        if (dev && typeof dev.platform === "string") return dev.platform.toLowerCase() === "ios";
      }
      if (typeof wx.getSystemInfoSync === "function") {
        const sys = wx.getSystemInfoSync();
        if (sys && typeof sys.platform === "string") return sys.platform.toLowerCase() === "ios";
      }
    }
  } catch (_) {}
  return false;
}

function normalizeCodeHex(raw) {
  const clean = String(raw || "").trim().replace(/^#/, "").toUpperCase();
  if (!clean || /^WY-/i.test(clean)) return "";
  if (/^[0-9A-F]{6}$/.test(clean)) return clean;
  const alnum = clean.replace(/[^0-9A-Z]/g, "");
  return alnum.length >= 6 ? alnum.slice(-6) : "";
}

function formatVisitorCode(raw) {
  const hex = normalizeCodeHex(raw);
  return hex ? `#${hex}` : "";
}

function readPaySession() {
  try {
    if (typeof wx !== "undefined" && typeof wx.getStorageSync === "function") {
      return String(wx.getStorageSync(SESSION_KEY) || "");
    }
  } catch (_) {}
  return "";
}

function writePaySession(token) {
  try {
    if (typeof wx !== "undefined" && typeof wx.setStorageSync === "function") {
      if (token) wx.setStorageSync(SESSION_KEY, String(token));
      else if (typeof wx.removeStorageSync === "function") wx.removeStorageSync(SESSION_KEY);
    }
  } catch (_) {}
}

function getVisitorCode() {
  try {
    if (typeof wx !== "undefined" && typeof wx.getStorageSync === "function") {
      const saved = normalizeCodeHex(wx.getStorageSync(VISITOR_CODE_KEY));
      if (saved) return saved;
    }
  } catch (_) {}
  return "";
}

function getFormattedVisitorCode() {
  return formatVisitorCode(getVisitorCode());
}

function generateAnonFallbackId() {
  const randPart = Math.floor(Math.random() * 0x1000000).toString(16).padStart(6, "0");
  const timePart = (Date.now() & 0xffffff).toString(16).padStart(6, "0");
  const mixed = ((parseInt(randPart, 16) ^ parseInt(timePart, 16)) >>> 0).toString(16).padStart(6, "0");
  return mixed.slice(-6).toUpperCase();
}

function getAnonFallbackId() {
  const v = getVisitorCode();
  if (v) return v;
  try {
    if (typeof wx !== "undefined" && typeof wx.getStorageSync === "function") {
      const anon = String(wx.getStorageSync(ANON_KEY) || "").replace(/[^A-Za-z0-9]/g, "");
      if (anon.length >= 6) {
        anonIdMem = anon.slice(-6).toUpperCase();
        return anonIdMem;
      }
    }
  } catch (_) {}
  if (anonIdMem) return anonIdMem;
  const generated = generateAnonFallbackId();
  anonIdMem = generated;
  try {
    if (typeof wx !== "undefined" && typeof wx.setStorageSync === "function") {
      wx.setStorageSync(ANON_KEY, generated);
    }
  } catch (_) {}
  return generated;
}

function writeVisitorCode(code) {
  const hex = normalizeCodeHex(code);
  if (!hex) return;
  try {
    if (typeof wx !== "undefined" && typeof wx.setStorageSync === "function") {
      wx.setStorageSync(VISITOR_CODE_KEY, hex);
    }
  } catch (_) {}
}

function readCachedRemoteOffers() {
  if (remoteOffersMem && typeof remoteOffersMem === "object") return remoteOffersMem;
  try {
    if (typeof wx !== "undefined" && typeof wx.getStorageSync === "function") {
      const raw = wx.getStorageSync(REMOTE_OFFERS_KEY);
      if (raw && typeof raw === "object") {
        remoteOffersMem = raw;
        return remoteOffersMem;
      }
    }
  } catch (_) {}
  remoteOffersMem = {};
  return remoteOffersMem;
}

function applyRemoteOffers(payload) {
  if (!payload || typeof payload !== "object") return;
  const paymentEnabled = payload.paymentEnabled !== false;
  const incoming = payload.remoteOffers || payload.offerUrls || payload.externalOffers || null;
  const map = { ...readCachedRemoteOffers() };
  let changed = false;
  if (incoming && typeof incoming === "object") {
    for (const [k, v] of Object.entries(incoming)) {
      if (typeof v === "string" && v.trim()) {
        map[k] = v.trim();
        changed = true;
      }
    }
  }
  if (typeof payload.globalAccessUrl === "string" && payload.globalAccessUrl.trim()) {
    map["global-access"] = payload.globalAccessUrl.trim();
    changed = true;
  }
  if (changed) {
    remoteOffersMem = map;
    try {
      if (typeof wx !== "undefined" && typeof wx.setStorageSync === "function") {
        wx.setStorageSync(REMOTE_OFFERS_KEY, map);
      }
    } catch (_) {}
  }
  if (paymentEnabled && Array.isArray(OFFERS)) {
    for (const item of OFFERS) {
      if (item && item.id && typeof map[item.id] === "string" && map[item.id] && item.copy) {
        item.copy = map[item.id];
      }
    }
  }
}

function getRemoteOfferUrl(id) {
  if (!id) return "";
  const map = readCachedRemoteOffers();
  if (typeof map[id] === "string" && map[id].trim()) return map[id].trim();
  const fallback = Array.isArray(OFFERS) ? OFFERS.find((x) => x && x.id === id) : null;
  return (fallback && fallback.copy) || "";
}

function getWxLoginCode() {
  if (typeof wx === "undefined" || typeof wx.login !== "function") return Promise.resolve("");
  return new Promise((resolve) => {
    wx.login({
      timeout: 6000,
      success: (res) => resolve((res && res.code) ? String(res.code) : ""),
      fail: () => resolve(""),
    });
  });
}

function isChannelUnavailableError(err) {
  const raw = err ? `${err.errCode || ""} ${err.code || ""} ${err.errMsg || ""} ${err.message || ""}` : "";
  return /InsufficientBalance|Function is Unavailable|\b410\b|\b404\b|HTTP_404|HTTP_5\d\d|-5010\d\d|-5040\d\d|-6010\d\d|EXCEED_REQUEST_LIMIT|exceed request limit|overdue|PAY_NOT_CONFIGURED|PAYMENT_DISABLED|直连参数尚未配齐|正在开通中|暂未开放|会员群服务暂不可用|env not exists|resource exhausted/i.test(raw);
}

// 仅在未配置 HTTP 直连网关、或离线单测显式注入 mock cloudEnv（非已停服的 cloud1-d6gl8we7c8fa1d672）时允许回退云函数
function canUseCloudMember() {
  const env = runtime && typeof runtime.cloudEnv === "string" ? runtime.cloudEnv.trim() : "";
  if (!env || env === "cloud1-d6gl8we7c8fa1d672") return false;
  return Boolean(
    typeof wx !== "undefined"
      && wx
      && wx.cloud
      && typeof wx.cloud.callFunction === "function",
  );
}

async function callHttpPayOnce(action, data = {}, forceFreshLogin = false) {
  const url = String(runtime.paymentApiUrl || "").trim();
  if (!url || typeof wx === "undefined" || typeof wx.request !== "function") {
    const err = new Error("会员群服务暂不可用");
    err.channelUnavailable = true;
    throw err;
  }
  let sessionToken = forceFreshLogin ? "" : readPaySession();
  let wxCode = "";
  if (!sessionToken || action === "authLogin") {
    wxCode = await getWxLoginCode();
  }
  const headers = { "content-type": "application/json" };
  if (sessionToken) headers.Authorization = `Bearer ${sessionToken}`;
  const reqBody = { action, sessionToken, wxCode, ...data };
  if (!sessionToken && (action === "communityStatus" || action === "authLogin") && !reqBody.anonId) {
    reqBody.anonId = getAnonFallbackId();
  }
  const response = await new Promise((resolve, reject) => {
    wx.request({
      url,
      method: "POST",
      timeout: 10000,
      header: headers,
      data: reqBody,
      success: resolve,
      fail: reject,
    });
  });
  const statusCode = Number(response && response.statusCode) || 200;
  if (statusCode === 401) {
    const err = new Error("小程序登录已失效");
    err.statusCode = 401;
    err.code = "AUTH_REQUIRED";
    throw err;
  }
  if (statusCode >= 400) {
    if (statusCode === 404) http404CooldownUntil = Date.now() + 60_000;
    const err = new Error("支付通道同步中");
    err.code = `HTTP_${statusCode}`;
    err.channelUnavailable = true;
    throw err;
  }
  const result = response && response.data;
  if (!result || result.ok !== true) {
    const error = new Error((result && result.message) || "会员群服务暂不可用");
    error.code = result && result.code;
    if (isChannelUnavailableError(error)) error.channelUnavailable = true;
    throw error;
  }
  const payload = result.data || {};
  const isAnonNative = action === "prepareCommunityPurchase" && data && data.mode === "native" && !sessionToken && !wxCode;
  if (payload.sessionToken && !isAnonNative) {
    writePaySession(payload.sessionToken);
  }
  if (payload.visitorCode && (!isAnonNative || !getVisitorCode())) {
    writeVisitorCode(payload.visitorCode);
  }
  applyRemoteOffers(payload);
  return payload;
}

async function callHttpPay(action, data = {}) {
  try {
    return await callHttpPayOnce(action, data, false);
  } catch (err) {
    if (err && (err.statusCode === 401 || err.code === "AUTH_REQUIRED")) {
      writePaySession("");
      return callHttpPayOnce(action, data, true);
    }
    throw err;
  }
}

// 1:1 问岳静默预登录：进入页面时后台换取并缓存 365 天 token，同步带回 visitorCode (#XXXXXX) 与云端 Redis 个人档案
function ensureLogin(forceRefresh = false) {
  const existing = readPaySession();
  const cachedCode = getVisitorCode();
  if (!forceRefresh && existing && cachedCode) {
    return Promise.resolve({ sessionToken: existing, visitorCode: cachedCode, profile: null });
  }
  if (!hasHttpPayApi()) {
    return Promise.resolve({ sessionToken: existing, visitorCode: cachedCode, profile: null });
  }
  if (loginPromise) return loginPromise;
  loginPromise = callHttpPay("authLogin")
    .then((res) => {
      loginPromise = null;
      return {
        sessionToken: (res && res.sessionToken) || readPaySession(),
        visitorCode: normalizeCodeHex((res && res.visitorCode) || getVisitorCode()),
        profile: (res && res.profile) || null,
      };
    })
    .catch(() => {
      loginPromise = null;
      return { sessionToken: readPaySession(), visitorCode: getVisitorCode(), profile: null };
    });
  return loginPromise;
}

function callCloud(action, data = {}) {
  if (!canUseCloudMember()) {
    const err = new Error("会员群服务暂不可用");
    err.channelUnavailable = true;
    return Promise.reject(err);
  }
  return wx.cloud.callFunction({ name: runtime.memberFunction, data: { action, ...data } }).then((response) => {
    const result = response && response.result;
    if (!result || result.ok !== true) {
      const error = new Error((result && result.message) || "会员群服务暂不可用");
      error.code = result && result.code;
      if (isChannelUnavailableError(error)) error.channelUnavailable = true;
      throw error;
    }
    return result.data;
  }).catch((err) => {
    if (err && isChannelUnavailableError(err)) err.channelUnavailable = true;
    throw err;
  });
}

async function call(action, data = {}) {
  const isHttpAction = action === "communityStatus"
    || action === "prepareCommunityPurchase"
    || action === "orderStatus"
    || action === "authLogin"
    || action === "saveProfile";
  if (hasHttpPayApi() && isHttpAction) {
    try {
      const httpRes = await callHttpPay(action, data);
      if (action === "communityStatus" && httpRes && httpRes.checkoutReady === false && httpRes.paymentEnabled !== false && canUseCloudMember()) {
        try {
          return await callCloud(action, data);
        } catch (_) {
          return httpRes;
        }
      }
      return httpRes;
    } catch (httpErr) {
      if (canUseCloudMember() && isChannelUnavailableError(httpErr) && action !== "orderStatus" && action !== "saveProfile") {
        return callCloud(action, data);
      }
      throw httpErr;
    }
  }
  return callCloud(action, data);
}

function status() { return call("communityStatus"); }

async function getProfile() {
  if (!hasHttpPayApi()) return null;
  const res = await callHttpPay("authLogin");
  const p = (res && res.profile) || null;
  const vCode = normalizeCodeHex((res && res.visitorCode) || getVisitorCode());
  if (!p && !vCode) return null;
  return {
    connected: Boolean(p ? p.connected !== false : true),
    nick: String((p && (p.nick || p.wxNickname)) || "").trim(),
    contact: String((p && (p.contact || p.wxContact)) || "").trim(),
    avatarUrl: String((p && (p.avatar || p.avatarUrl)) || "").trim(),
    visitorCode: vCode ? `#${vCode}` : "",
  };
}

async function saveProfile(payload = {}) {
  if (!hasHttpPayApi()) return null;
  const connected = payload.connected !== false;
  const nick = connected ? String(payload.nick || payload.wxNickname || "").trim().slice(0, 24) : "";
  const contact = connected ? String(payload.contact || payload.wxContact || "").trim().slice(0, 32) : "";
  const rawAvatar = connected ? String(payload.avatar || payload.avatarUrl || "").trim() : "";
  const avatar = /^data:image\/[a-z0-9+.-]+;base64,/i.test(rawAvatar) && rawAvatar.length <= 24000 ? rawAvatar : "";
  const res = await callHttpPay("saveProfile", {
    connected,
    nick,
    wxNickname: nick,
    contact,
    wxContact: contact,
    avatar,
    avatarUrl: avatar,
    profile: { connected, nick, contact, avatar },
  });
  const vCode = normalizeCodeHex((res && res.visitorCode) || getVisitorCode());
  return {
    ...(res || {}),
    visitorCode: vCode ? `#${vCode}` : "",
  };
}

const syncProfile = saveProfile;

function openQrFallback(entry = "pay_fallback") {
  if (typeof wx !== "undefined" && wx && typeof wx.navigateTo === "function") {
    wx.navigateTo({
      url: `/pages/qr-pay/index?entry=${encodeURIComponent(entry)}`,
    });
  }
}

async function checkOrderStatus(orderId) {
  if (orderId && hasHttpPayApi()) {
    try {
      const res = await callHttpPay("orderStatus", { orderId });
      if (res && (res.isPaid || (res.order && res.order.paid))) return { paid: true, order: res.order };
    } catch (_) {}
  }
  const st = await status();
  const paid = Boolean(st && st.order && st.order.paid && !st.verificationPending);
  return { paid, order: st && st.order };
}

// 1:1 问岳付款后主动查单确认：拉起收银台支付成功后立即连续核验，1~2 秒内自动解锁权益
function confirmPaid(orderId) {
  if (!orderId) return Promise.resolve(false);
  let tries = 0;
  return new Promise((resolve) => {
    const retry = () => {
      if (tries >= CONFIRM_TRIES || typeof setTimeout !== "function") resolve(false);
      else setTimeout(once, CONFIRM_GAP_MS);
    };
    const once = () => {
      tries += 1;
      checkOrderStatus(orderId).then((res) => {
        if (res && res.paid) resolve(true);
        else retry();
      }, retry);
    };
    once();
  });
}

async function purchase(termsVersion, extra = {}) {
  const canLoad = typeof wx !== "undefined" && typeof wx.showLoading === "function";
  if (canLoad) wx.showLoading({ title: "正在打开微信支付", mask: true });
  let prepared;
  try {
    prepared = await call("prepareCommunityPurchase", {
      mode: "jsapi",
      entry: extra.entry || "direct",
      wxNickname: extra.wxNickname || "",
      wxContact: extra.wxContact || "",
      legalConsent: { accepted: true, adultConfirmed: true, termsVersion },
    });
  } finally {
    if (canLoad && typeof wx.hideLoading === "function") {
      try { wx.hideLoading(); } catch (_) {}
    }
  }
  if (prepared.alreadyPaid) return prepared.orderId;
  const payment = prepared.payment || {};
  if ((payment.kind && payment.kind !== "wechat-jsapi") || !payment.timeStamp || typeof wx.requestPayment !== "function") {
    throw new Error("微信支付暂不可用");
  }
  await new Promise((resolve, reject) => wx.requestPayment({
    timeStamp: String(payment.timeStamp),
    nonceStr: String(payment.nonceStr),
    package: String(payment.package),
    signType: String(payment.signType || "RSA"),
    paySign: String(payment.paySign),
    success: resolve,
    fail: reject,
  }));
  return prepared.orderId;
}

// 1:1 问岳 startMembershipPayment：直拉 wx.requestPayment → 主动查单确认 → 异常弹「换扫码支付 / 复制微信」双按钮弹窗（绝不强弹个人转账码）
async function startMembershipPayment(opts = {}) {
  const entry = opts.entry || "direct";
  const consultWechat = opts.consultWechat || "";
  try {
    const orderId = await purchase(opts.termsVersion, {
      entry,
      wxNickname: opts.wxNickname || "",
      wxContact: opts.wxContact || "",
    });
    const canLoad = typeof wx !== "undefined" && typeof wx.showLoading === "function";
    if (canLoad) wx.showLoading({ title: "正在确认开通", mask: true });
    const confirmed = await confirmPaid(orderId);
    if (canLoad && typeof wx.hideLoading === "function") {
      try { wx.hideLoading(); } catch (_) {}
    }
    if (typeof wx !== "undefined" && typeof wx.showToast === "function") {
      wx.showToast({
        title: confirmed ? "开通成功" : "已付款，正在同步开通",
        icon: confirmed ? "success" : "none",
        duration: confirmed ? 2000 : 3000,
      });
    }
    if (typeof opts.onSuccess === "function") {
      await opts.onSuccess(orderId, confirmed);
    }
    return { ok: true, orderId, confirmed };
  } catch (error) {
    const msg = String((error && (error.errMsg || error.message)) || "");
    const cancelled = /cancel/i.test(msg);
    const channelDown = !cancelled && isChannelUnavailableError(error);
    const iosBlocked = !cancelled && !channelDown && /banned|virtual|iOS|不可用/i.test(msg);
    if (cancelled) {
      if (typeof wx !== "undefined" && typeof wx.showToast === "function") {
        wx.showToast({ title: "已取消", icon: "none" });
      }
      return { ok: false, cancelled: true, message: msg };
    }
    if (typeof wx !== "undefined" && typeof wx.showModal === "function") {
      wx.showModal({
        title: iosBlocked ? "暂不支持直接支付" : "支付没能完成",
        content: channelDown
          ? "钱没有扣。直付收银台正在同步，点「换扫码支付」可使用微信官方付款码立即开通（也可复制微信号联系岳老师协助）。"
          : "钱没有扣。① 若收银台提示该卡不可用，请切换「零钱 / 储蓄卡」；② 点「换扫码支付」可保存微信官方付款码扫码开通（或加岳老师微信协助）。",
        confirmText: "换扫码支付",
        cancelText: consultWechat ? "复制微信" : "关闭",
        showCancel: true,
        success(r) {
          if (r && r.confirm) {
            openQrFallback(entry);
          } else if (r && r.cancel && consultWechat && typeof wx.setClipboardData === "function") {
            wx.setClipboardData({
              data: consultWechat,
              success() {
                if (typeof wx.showToast === "function") {
                  wx.showToast({ title: "微信号已复制", icon: "success" });
                }
              },
            });
          }
        },
      });
    }
    return { ok: false, cancelled: false, channelDown, iosBlocked, message: msg };
  }
}

async function createNativeOrder(opts = {}) {
  await ensureLogin();
  return callHttpPay("prepareCommunityPurchase", {
    mode: "native",
    anonId: getAnonFallbackId(),
    entry: opts.entry || "qr_pay",
    legalConsent: {
      accepted: true,
      adultConfirmed: true,
      termsVersion: opts.termsVersion || "2026-10-27",
    },
  });
}

async function redeemInviteCode(code) {
  await ensureLogin();
  return callHttpPay("redeemInviteCode", {
    code: String(code || "").trim(),
    anonId: getAnonFallbackId(),
  });
}

module.exports = {
  status,
  purchase,
  startMembershipPayment,
  confirmPaid,
  checkOrderStatus,
  createNativeOrder,
  redeemInviteCode,
  ensureLogin,
  getVisitorCode,
  getFormattedVisitorCode,
  formatVisitorCode,
  isIosPlatform,
  getRemoteOfferUrl,
  applyRemoteOffers,
  openQrFallback,
  getProfile,
  saveProfile,
  syncProfile,
  isChannelUnavailableError,
};
