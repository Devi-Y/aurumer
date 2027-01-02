const legalInfo = require("../../config/legal");
const { toDataUri } = require("../../utils/svg-charts");
let getDisplayMode = () => "standard";
try { ({ getDisplayMode } = require("../../utils/display-mode")); } catch (_) {}

const LEGAL_SHIELD_SVG = toDataUri(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="48" height="48" fill="none">'
  + '<path d="M24 5L9 11.2V22.5C9 32.1 15.4 40.2 24 43C32.6 40.2 39 32.1 39 22.5V11.2L24 5Z" fill="#133A63" stroke="#E5C17B" stroke-width="2.6" stroke-linejoin="round"/>'
  + '<path d="M17.5 24.2L22 28.6L31 19.6" stroke="#E5C17B" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>'
  + '</svg>',
);

const SECTIONS = [
  {
    title: "一、会员商品与价格",
    paragraphs: [
      "望岳投资年度会员以页面实时席位价为准（创始首席 298 元/人/年，每增 1 单递增 100 元，365 天有效且不自动续费），支持个人记录同步与导出；仅提供公开资料整理与工具答疑，不提供荐股或具体买卖建议。",
    ],
  },
  {
    title: "二、下单、交付与有效期",
    paragraphs: [
      "适用端通过普通小程序微信支付结算，核实实付后展示群主二维码，添加后 24 小时内安排入群；有效期自入群或激活起满 365 天。",
    ],
  },
  {
    title: "三、退款与售后",
    paragraphs: [
      "入群前或入群后 7 日内可无理由申请全额退款，第 8 日起按剩余天数占 365 天比例办理部分退款；售后请联系微信客服或主理人原路退回。",
    ],
  },
  {
    title: "四、处理的信息与用途",
    paragraphs: [
      "仅处理订单核验、社群履约与档案同步所需最小信息（6 位识别码及主动授权的微信头像、昵称与选填联系方式）；成年确认仅记录勾选状态，不要求填写生日或身份证。",
    ],
  },
  {
    title: "五、保存期限与删除",
    paragraphs: [
      "个人档案与本机记录可随时一键清空或删除；交易与售后凭证按法规保存 3 年后删除或匿名化。",
    ],
  },
  {
    title: "六、用户权利与退出",
    paragraphs: [
      "用户可随时查看、修改、复制导出或删除个人记录，到期后仍保留历史记录只读、导出与删除权限。",
    ],
  },
  {
    title: "七、安全、未成年人及变更",
    paragraphs: [
      "服务不面向未满 18 周岁未成年人；支付密钥与个人记录严格隔离保护。",
    ],
  },
];

function policyText() {
  const header = [
    "望岳投资会员服务协议与隐私说明",
    `版本：${legalInfo.termsVersion} / ${legalInfo.privacyVersion}`,
    `生效日期：${legalInfo.effectiveDate}`,
    `运营主体：${legalInfo.operatorName}`,
    "",
  ];
  return header.concat(SECTIONS.flatMap((section) => [section.title, ...section.paragraphs, ""])).join("\n");
}

Page({
  data: {
    displayMode: getDisplayMode(),
    heroShieldSrc: LEGAL_SHIELD_SVG,
    legalInfo,
    sections: SECTIONS.map((section) => ({ ...section, expanded: false })),
    draft: !legalInfo.operatorReady,
  },
  onShow() {
    const mode = getDisplayMode();
    if (mode !== this.data.displayMode) this.setData({ displayMode: mode });
  },
  toggleSection(event) {
    const index = Number(event.currentTarget.dataset.index);
    if (!Number.isInteger(index) || !this.data.sections[index]) return;
    this.setData({ [`sections[${index}].expanded`]: !this.data.sections[index].expanded });
  },
  copyPolicy() {
    wx.setClipboardData({
      data: policyText(),
      success: () => wx.showToast({ title: "已复制", icon: "none" }),
    });
  },
  openPlatformPrivacy() {
    const fallback = () => wx.showModal({
      title: "隐私指引",
      content: "请点右上角“…”进入更多资料查看《望岳投资用户隐私保护指引》。",
      showCancel: false,
    });
    if (typeof wx.openPrivacyContract !== "function") {
      fallback();
      return;
    }
    wx.openPrivacyContract({ fail: fallback });
  },
  // 历史旧版返回兜底曾为 /pages/member/index，现已统一回退至 /pages/me/index 个人中心
  openMember() {
    const goMeFallback = () => {
      if (typeof wx.switchTab === "function") {
        wx.switchTab({ url: "/pages/me/index", fail: () => wx.reLaunch({ url: "/pages/me/index" }) });
        return;
      }
      wx.reLaunch({ url: "/pages/me/index" });
    };
    wx.navigateBack({ fail: goMeFallback });
  },
  goHome() {
    if (typeof wx.switchTab === "function") {
      wx.switchTab({ url: "/pages/index/index", fail: () => wx.reLaunch({ url: "/pages/index/index" }) });
      return;
    }
    wx.reLaunch({ url: "/pages/index/index" });
  },
});
