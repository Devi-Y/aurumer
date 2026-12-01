const community = require("../../config/community");
const legal = require("../../config/legal");
const { goHome } = require("../../utils/nav");

Page({
  data: {
    priceLabel: `创始起售价 ${community.priceCny} 元/人/${community.termLabel}（原价 ${community.originalPriceText}/人/${community.termLabel}，每下单 1 人立涨 ${community.stepPriceCny || 100} 元）`,
    checkoutStatus: community.checkoutEnabled ? "支持小程序内微信支付一键开通，到期不自动续费。" : "当前尚未开放付款。",
    operator: legal.operatorName,
    version: community.termsVersion,
    services: community.serviceItems,
    scope: community.serviceTerms,
    delivery: community.deliveryTerms,
    refund: community.refundTerms,
    handling: community.refundHandling,
    promotion: community.promotionNote,
  },
  goBack() {
    wx.navigateBack({ fail: () => goHome() });
  },
});
