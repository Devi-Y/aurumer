const runtime = require("../config/runtime");

function canUseLegacyAdminCloud() {
  const env = runtime && typeof runtime.cloudEnv === "string" ? runtime.cloudEnv.trim() : "";
  if (!env || env === "cloud1-d6gl8we7c8fa1d672") return false;
  return Boolean(typeof wx !== "undefined" && wx && wx.cloud && typeof wx.cloud.callFunction === "function");
}

function call(action, data = {}) {
  if (!canUseLegacyAdminCloud()) {
    if (action === "communityAdminAccess") return Promise.resolve({ allowed: false });
    return Promise.reject(new Error("请使用群主 CLI 工具（wangyue-orders-cli.mjs）核验直连订单与签发开通码"));
  }
  return wx.cloud.callFunction({ name: runtime.memberFunction, data: { action, ...data } }).then((response) => {
    const result = response && response.result;
    if (!result || result.ok !== true) {
      const error = new Error((result && result.message) || "会员群管理暂不可用");
      error.code = result && result.code;
      throw error;
    }
    return result.data;
  });
}
const access = () => call("communityAdminAccess");
const lookup = (orderId) => call("communityAdminLookup", { orderId });
const recordJoin = (orderId, joinedAt) => call("communityAdminRecordJoin", { orderId, joinedAt });
module.exports = { access, lookup, recordJoin };
