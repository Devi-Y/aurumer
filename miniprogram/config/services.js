// 九宫格后四项服务：围绕港美股指引、A股指引、海外指引、会员沟通四条清晰路径。
module.exports = [
  { id: "overseas-accounts", title: "港美股指引", sub: "合规渠道对比", icon: "/assets/home/account.svg", offerIds: ["hk-open-account", "open-account"], url: "/pages/guide/index?topic=accounts" },
  { id: "a-open-account", title: "A股指引", sub: "低佣红利税说明", icon: "/assets/home/a-account.svg", offerIds: ["a-open-account"], url: "/pages/guide/index?topic=a-open" },
  { id: "global-access", title: "海外指引", sub: "海外身份与资讯", icon: "/assets/home/globe.svg", offerIds: ["global-access"], url: "/pages/guide/index?topic=info" },
  { id: "paid-group", title: "会员沟通", sub: "全年陪伴交流", icon: "/assets/home/group.svg", offerIds: ["paid-group"], url: "/pages/community/index" },
];
