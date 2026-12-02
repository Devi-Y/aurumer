// 极简渠道与市场规则速查卡：只用结构化短标签对照，一屏看完零滚动。
module.exports = {
  accounts: {
    title: "港美股指引",
    sections: [
      {
        title: "港 · 美 · A 交易规则对比",
        rows: [
          ["交收机制", "A股 T+1 · 港美 T+0买卖"],
          ["涨跌限制", "A股 ±10% · 港美无涨跌幅"],
          ["最小单位", "A股100股 · 港1手 · 美1股"],
          ["股息税率", "A股满年免税 · 港10-20% · 美10%"],
        ],
      },
      {
        title: "监管牌照查验",
        links: ["sfc-register", "finra-brokercheck"],
      },
    ],
    choices: [
      { topic: "hk-open", title: "港股渠道" },
      { topic: "us-start", title: "美股渠道" },
    ],
  },
  info: {
    title: "海外指引",
    sections: [
      {
        title: "续签与税务实操要点",
        rows: [
          ["香港永居", "连续通常居住满7年 · 看工作生活联系"],
          ["高才续签", "需在港受雇、自雇开办或参股业务"],
          ["税务居民", "厘清内地183天与香港属地征税口径"],
          ["教育衔接", "华侨生联考与DSE对身份年限有硬要求"],
        ],
      },
      {
        title: "官方身份政策与全球财报库",
        links: ["hk-immd", "sec", "hkexnews", "gold-fred"],
      },
    ],
    offer: {
      id: "global-access",
      head: "外部网络通道",
      body: "复制网址 → 手机浏览器打开",
    },
  },
  "us-start": {
    title: "美股渠道指引",
    sections: [
      {
        title: "美股规则速览",
        rows: [
          ["夏令时段", "21:30 – 04:00（3–11月）"],
          ["冬令时段", "22:30 – 05:00（11–3月）"],
          ["交易门槛", "T+0 买卖 / T+1 交收 · 1股起"],
          ["税务规则", "免资本利得税 · 股息税 10%"],
        ],
      },
      {
        title: "官方核验",
        links: ["finra-brokercheck", "sec"],
      },
    ],
    offer: {
      id: "open-account",
      head: "盈透证券（IBKR）",
      body: "复制机构网址 → 手机浏览器打开",
    },
  },
  "hk-open": {
    title: "港股渠道指引",
    sections: [
      {
        title: "港股打新速览",
        rows: [
          ["FINI结算", "现金申购 1 手通常免息"],
          ["入场费率", "招股价上限 × 每手股数 × 1.01"],
          ["暗盘时段", "上市前一交易日 16:15 – 18:30"],
          ["甲乙分界", "≤500万港元甲组 · >500万乙组"],
        ],
      },
      {
        title: "官方核验",
        links: ["sfc-register", "hkexnews"],
      },
    ],
    offer: {
      id: "hk-open-account",
      head: "盈立证券（uSMART）",
      body: "复制机构网址 → 手机浏览器打开",
    },
  },
  "a-open": {
    title: "A股指引",
    sections: [
      {
        title: "A股收息扣税与账户实操",
        rows: [
          ["扣税时点", "派息日全额到账 · 卖出时按期补扣"],
          ["期限核算", "按先进先出法计算自然日持股时长"],
          ["除权机制", "除权日股价同步下调，重在填权能力"],
          ["账户权限", "场内直接买红利ETF无需额外门槛"],
        ],
      },
      {
        title: "官方名录",
        links: ["csrc-brokers"],
      },
    ],
    offer: {
      id: "a-open-account",
      head: "企业微信专属通道",
      body: "长按二维码添加企业微信，一对一开户",
    },
  },
};
