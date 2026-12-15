// 极简三步路线图速查卡：只留最核心数字标签与官方查验，砍半文字一屏直达。
module.exports = {
  accounts: {
    title: "港美股指引",
    sections: [
      {
        title: "开户前备齐两样",
        rows: [
          ["身份证件", "身份证 + 护照或通行证"],
          ["同名账户", "香港卡或境外同名银行卡"],
        ],
      },
      {
        title: "免税与打新省钱点",
        rows: [
          ["免差价税", "填 W-8BEN 免美股利得税"],
          ["港股打新", "现金多0息 · 中签费约1%"],
        ],
      },
      {
        title: "官方牌照查验",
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
        title: "7年续签两址两单",
        rows: [
          ["两址证明", "香港住址 + 办公地址"],
          ["两单记录", "薪俸税单 + 强积金记录"],
        ],
      },
      {
        title: "永居、税务与子女升学",
        rows: [
          ["永居与税", "满7年永居 · 内地183天线"],
          ["香港DSE", "永居+回乡证可报内地高校"],
        ],
      },
      {
        title: "香港入境处与披露易官网",
        links: ["hk-immd", "hkexnews"],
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
        title: "交易时段与门槛",
        rows: [
          ["开盘时间", "夏令21:30 · 冬令22:30"],
          ["买卖规则", "1股起买 · 当天可买卖"],
        ],
      },
      {
        title: "免税与账户保障",
        rows: [
          ["税务减免", "填 W-8BEN 免差价税"],
          ["SIPC赔付", "最高赔 50 万美元"],
        ],
      },
      {
        title: "美国监管官网查验",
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
        title: "打新资金与时段",
        rows: [
          ["资金锁定", "约1–2日 · 现金多0息"],
          ["暗盘交易", "上市前夜 16:15–18:30"],
        ],
      },
      {
        title: "提签技巧与保障",
        rows: [
          ["一手优先", "红鞋机制 · 多户1手胜率高"],
          ["ICC赔付", "最高赔 50 万港元"],
        ],
      },
      {
        title: "香港证监会官网查验",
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
        title: "每领 ¥10,000 分红实到手",
        rows: [
          ["满 1 年", "实得 ¥10,000（免税）"],
          ["≤ 1 个月", "实得 ¥8,000（卖时补扣）"],
        ],
      },
      {
        title: "收息省税两条捷径",
        rows: [
          ["长期攒股", "除息前买入 · 拿满1年0税"],
          ["红利ETF", "免印花税 · 分红免红利税"],
        ],
      },
      {
        title: "证监会持牌券商名录",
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
