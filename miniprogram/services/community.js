const runtime = require("../config/runtime");

const SESSION_KEY = "wangyue_pay_v3_session_v1";
const VISITOR_CODE_KEY = "wangyue_visitor_code_v1";
const ANON_KEY = "aurum_anon_id_v1";
const CONFIRM_TRIES = 5;
const CONFIRM_GAP_MS = 1000;

let loginPromise = null;
let http404CooldownUntil = 0;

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
      const saved = String(wx.getStorageSync(VISITOR_CODE_KEY) || "").trim();
      if (saved) return saved;
      const anon = String(wx.getStorageSync(ANON_KEY) || "").replace(/[^A-Za-z0-9]/g, "");
      if (anon) return anon.slice(-6).toUpperCase();
    }
  } catch (_) {}
  return "";
}

function writeVisitorCode(code) {
  try {
    if (code && typeof wx !== "undefined" && typeof wx.setStorageSync === "function") {
      wx.setStorageSync(VISITOR_CODE_KEY, String(code).trim().toUpperCase());
    }
  } catch (_) {}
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
  return /InsufficientBalance|Function is Unavailable|\b410\b|\b404\b|HTTP_404|HTTP_5\d\d|-5010\d\d|-5040\d\d|-6010\d\d|EXCEED_REQUEST_LIMIT|exceed request limit|overdue|PAY_NOT_CONFIGURED|直连参数尚未配齐|正在开通中|会员群服务暂不可用|env not exists|resource exhausted/i.test(raw);
}

function canUseCloudMember() {
  return Boolean(
    runtime
      && runtime.cloudEnv
      && typeof wx !== "undefined"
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
  const response = await new Promise((resolve, reject) => {
    wx.request({
      url,
      method: "POST",
      timeout: 10000,
      header: headers,
      data: { action, sessionToken, wxCode, ...data },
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
  if (result.data && result.data.sessionToken) {
    writePaySession(result.data.sessionToken);
  }
  if (result.data && result.data.visitorCode) {
    writeVisitorCode(result.data.visitorCode);
  }
  return result.data;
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

// 1:1 问岳静默预登录：进入页面时后台换取并缓存 365 天 token，点付款按钮时 0ms 直发订单请求，无需再等 wx.login
function ensureLogin() {
  const existing = readPaySession();
  if (existing) {
    return Promise.resolve({ sessionToken: existing, visitorCode: getVisitorCode() });
  }
  if (!hasHttpPayApi()) {
    return Promise.resolve({ sessionToken: "", visitorCode: getVisitorCode() });
  }
  if (loginPromise) return loginPromise;
  loginPromise = callHttpPay("authLogin")
    .then((res) => {
      loginPromise = null;
      return {
        sessionToken: (res && res.sessionToken) || readPaySession(),
        visitorCode: (res && res.visitorCode) || getVisitorCode(),
      };
    })
    .catch(() => {
      loginPromise = null;
      return { sessionToken: "", visitorCode: getVisitorCode() };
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
  const isPayAction = action === "communityStatus" || action === "prepareCommunityPurchase" || action === "orderStatus";
  if (hasHttpPayApi() && isPayAction) {
    try {
      const httpRes = await callHttpPay(action, data);
      if (action === "communityStatus" && httpRes && httpRes.checkoutReady === false && canUseCloudMember()) {
        try {
          return await callCloud(action, data);
        } catch (_) {
          return httpRes;
        }
      }
      return httpRes;
    } catch (httpErr) {
      if (canUseCloudMember() && isChannelUnavailableError(httpErr) && action !== "orderStatus") {
        return callCloud(action, data);
      }
      throw httpErr;
    }
  }
  return callCloud(action, data);
}

function status() { return call("communityStatus"); }
function getProfile() { return call("getUserProfile"); }
function syncProfile(payload = {}) { return call("syncUserProfile", payload); }
function bindPhone(cloudID) {
  if (!cloudID || typeof wx === "undefined" || !wx.cloud || typeof wx.cloud.CloudID !== "function") {
    return Promise.reject(new Error("当前环境不支持微信手机号直取"));
  }
  return call("bindWechatPhone", { phoneData: wx.cloud.CloudID(cloudID) });
}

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
          ? "钱没有扣。直付收银台正在同步，点「换扫码支付」可使用官方扫码或输入开通码立即激活（也可复制微信号由群主协助秒开）。"
          : "钱没有扣。① 若收银台提示该卡不可用，请切换「零钱 / 储蓄卡」；② 点「换扫码支付」可保存官方付款码扫码秒开（或加群主微信协助）。",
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
  return callHttpPay("prepareCommunityPurchase", {
    mode: "native",
    anonId: getVisitorCode(),
    entry: opts.entry || "qr_pay",
    legalConsent: {
      accepted: true,
      adultConfirmed: true,
      termsVersion: opts.termsVersion || "2026-10-27",
    },
  });
}

async function redeemInviteCode(code) {
  return callHttpPay("redeemInviteCode", {
    code: String(code || "").trim(),
    anonId: getVisitorCode(),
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
  openQrFallback,
  ensureLogin,
  getVisitorCode,
  getProfile,
  syncProfile,
  bindPhone,
  isChannelUnavailableError,
};
