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
        title: "海外身份公开政策对照",
        rows: [
          ["香港高才通", "年薪≥250万港元或百强本科"],
          ["香港优才计划", "综合计分制 · 无需先获聘"],
          ["新加坡EP准证", "看重薪资学历与本地实质运营"],
          ["家庭配置底线", "先厘清税务居民与续签维护成本"],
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
        title: "A股红利税对照",
        rows: [
          ["持股 ≤1月", "红利税 20%"],
          ["1月 – 1年", "红利税 10%"],
          ["持股 >1年", "免征红利税（0%）"],
          ["红利 ETF", "免印花税 · 分红免税"],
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
