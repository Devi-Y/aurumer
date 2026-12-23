const runtime = require("../config/runtime");

const SESSION_KEY = "wangyue_pay_v3_session_v1";

function hasHttpPayApi() {
  return Boolean(
    runtime
      && typeof runtime.paymentApiUrl === "string"
      && /^https:\/\/[a-z0-9.-]+/i.test(runtime.paymentApiUrl.trim()),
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
    if (token && typeof wx !== "undefined" && typeof wx.setStorageSync === "function") {
      wx.setStorageSync(SESSION_KEY, String(token));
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

async function callHttpPay(action, data = {}) {
  const url = String(runtime.paymentApiUrl || "").trim();
  if (!url || typeof wx === "undefined" || typeof wx.request !== "function") {
    throw new Error("会员群服务暂不可用");
  }
  let sessionToken = readPaySession();
  let wxCode = "";
  if (!sessionToken || action === "prepareCommunityPurchase") {
    wxCode = await getWxLoginCode();
  }
  const response = await new Promise((resolve, reject) => {
    wx.request({
      url,
      method: "POST",
      timeout: 8000,
      header: { "content-type": "application/json" },
      data: { action, sessionToken, wxCode, ...data },
      success: resolve,
      fail: reject,
    });
  });
  const result = response && response.data;
  if (!result || result.ok !== true) {
    const error = new Error((result && result.message) || "会员群服务暂不可用");
    error.code = result && result.code;
    throw error;
  }
  if (result.data && result.data.sessionToken) {
    writePaySession(result.data.sessionToken);
  }
  return result.data;
}

function call(action, data = {}) {
  if (hasHttpPayApi() && (action === "communityStatus" || action === "prepareCommunityPurchase")) {
    return callHttpPay(action, data);
  }
  if (!runtime.cloudEnv || !wx.cloud) return Promise.reject(new Error("会员群服务暂不可用"));
  return wx.cloud.callFunction({ name: runtime.memberFunction, data: { action, ...data } }).then((response) => {
    const result = response && response.result;
    if (!result || result.ok !== true) {
      const error = new Error((result && result.message) || "会员群服务暂不可用");
      error.code = result && result.code;
      throw error;
    }
    return result.data;
  });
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
async function purchase(termsVersion) {
  const canLoad = typeof wx !== "undefined" && typeof wx.showLoading === "function";
  if (canLoad) wx.showLoading({ title: "正在打开微信支付", mask: true });
  let prepared;
  try {
    prepared = await call("prepareCommunityPurchase", { legalConsent: { accepted: true, adultConfirmed: true, termsVersion } });
  } finally {
    if (canLoad && typeof wx.hideLoading === "function") {
      try { wx.hideLoading(); } catch (e) {}
    }
  }
  if (prepared.alreadyPaid) return prepared.orderId;
  const payment = prepared.payment || {};
  if (payment.kind !== "wechat-jsapi" || typeof wx.requestPayment !== "function") throw new Error("微信支付暂不可用");
  await new Promise((resolve, reject) => wx.requestPayment({ timeStamp: payment.timeStamp, nonceStr: payment.nonceStr,
    package: payment.package, signType: payment.signType, paySign: payment.paySign, success: resolve, fail: reject }));
  return prepared.orderId;
}
module.exports = { status, purchase, getProfile, syncProfile, bindPhone };
