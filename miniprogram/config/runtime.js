/**
 * 这里只放可以进入小程序包的公开运行配置。
 * 商户密钥和证书由云开发 cloudPay 代管；商品价格只在云函数白名单中维护。
 * snapshotCdnUrl（方案 A）：配置已 ICP 备案的国内自有域名静态快照地址
 * （如 "https://aurum.wenyue-sz.com/data/live-snapshot.json" 并在微信后台加入 request 合法域名）
 * 即可开启 20~50ms CDN 零冷启动直连；留空时自动走 aurum-data 云函数，零影响。
 */
module.exports = {
  cloudEnv: "cloud1-d6gl8we7c8fa1d672",
  memberFunction: "aurum-member",
  snapshotCdnUrl: "https://wenyue-sz.com/aurum/live-snapshot.json",
  // 零月租（0元/月）微信支付 v3 直连网关（部署在免费 Vercel + 同主体备案子域，如 "https://aurum.wenyue-sz.com/api/community-pay"）；
  // 填入并配置小程序 AppSecret 与商户私钥后即自动开启小程序内一键微信收银台付款；留空时自动走 0 手续费群主二维码直连兜底。
  paymentApiUrl: "",
  // 纯免费运行方案（0元/月）：不调用收费微信云函数，行情走方案A国内免费直连+随包分片，
  // 登录走微信原生头像/昵称本机永久保存，未配直连网关时会员入群走一键弹出群主微信二维码+复制微信号（0手续费）。
  freeMode: true,
};
