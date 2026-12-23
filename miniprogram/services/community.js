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

function isChannelUnavailableError(err) {
  const raw = err ? `${err.errCode || ""} ${err.code || ""} ${err.errMsg || ""} ${err.message || ""}` : "";
  return /InsufficientBalance|Function is Unavailable|\b410\b|-5010\d\d|-5040\d\d|-6010\d\d|EXCEED_REQUEST_LIMIT|exceed request limit|overdue|PAY_NOT_CONFIGURED|直连参数尚未配齐|会员群服务暂不可用|env not exists|resource exhausted/i.test(raw);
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

async function callHttpPay(action, data = {}) {
  const url = String(runtime.paymentApiUrl || "").trim();
  if (!url || typeof wx === "undefined" || typeof wx.request !== "function") {
    const err = new Error("会员群服务暂不可用");
    err.channelUnavailable = true;
    throw err;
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
    if (isChannelUnavailableError(error)) error.channelUnavailable = true;
    throw error;
  }
  if (result.data && result.data.sessionToken) {
    writePaySession(result.data.sessionToken);
  }
  return result.data;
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
  const isPayAction = action === "communityStatus" || action === "prepareCommunityPurchase";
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
      if (canUseCloudMember() && isChannelUnavailableError(httpErr)) {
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
module.exports = { status, purchase, getProfile, syncProfile, bindPhone, isChannelUnavailableError };
