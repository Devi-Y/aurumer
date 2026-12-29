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
  // 走阿里云 ESA 大陆边缘直连静态切片（/mp/aurum/snapshot/{boot,hk,us,a,gold,guru,full}.json，
  // 命中 X-Site-Cache-Status: HIT + X-Swift-CacheTime: 300，~65–110ms；手动下拉强刷自动回源 /aurum/api/live-snapshot）。
  snapshotCdnUrl: "https://wenyue-sz.com/mp/aurum/snapshot",
  trackUrl: "https://wenyue-sz.com/api/track?app=wangyue",
  // 1:1 对标问岳（hkg1 香港节点 + 微信支付香港专线直连 + 官方 Native 扫码备份）：
  // 复用已在望岳小程序后台加白的同主体备案域名 wenyue-sz.com；网关未就绪时自动兼容回退云开发 cloudPay。
  paymentApiUrl: "https://wenyue-sz.com/aurum/api/community-pay",
  // 行情仅走免费国内直连 CDN + 随包分片（0 云函数流量费），同时完整保留「立即微信支付」收银台双通道能力。
  freeDataDirectOnly: true,
};
