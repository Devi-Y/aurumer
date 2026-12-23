/**
 * 这里只放可以进入小程序包的公开运行配置。
 * 支付支持双通道自动路由：
 * 1) 优先走 paymentApiUrl（0元/月 Vercel + GitHub 私有账本微信支付 JSAPI v3 直连收银台）；
 * 2) 未填或待配证书时自动回退微信云开发 aurum-member（cloudPay 免密收银台）。
 * 行情数据固定走 freeDataDirectOnly（国内备案静态 CDN + 随包分片），日常浏览 0 云函数消耗。
 */
module.exports = {
  cloudEnv: "cloud1-d6gl8we7c8fa1d672",
  memberFunction: "aurum-member",
  snapshotCdnUrl: "https://wenyue-sz.com/aurum/live-snapshot.json",
  // 零月租（0元/月）微信支付 v3 直连网关（如 "https://aurum.wenyue-sz.com/api/community-pay"）；
  // 运行 01_源仓 scripts/activate-free-wxpay.mjs 后会自动写入并立即开启 0 月租直连微信收银台。
  paymentApiUrl: "",
  // 行情仅走免费国内直连 CDN + 随包分片（0 云函数流量费），同时完整保留「立即微信支付」收银台双通道能力。
  freeDataDirectOnly: true,
};
