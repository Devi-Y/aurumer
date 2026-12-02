const { loadSnapshot } = require("../../data/store");
const community = require("../../services/community");
const COMMUNITY_CFG = require("../../config/community");
const { allItems, allAShareStockItems, usPoolItems } = require("../../utils/answers");
const { getHistoricalDividendYield } = require("../../utils/historical-dividend-yield");
const { listQuickStars, toggleQuickStar } = require("../../utils/quick-stars");
const { listFootprints, clearFootprints, readQuickProfile, writeQuickProfile } = require("../../utils/footprints");
const { openPage, goHome } = require("../../utils/nav");
const { track } = require("../../utils/analytics");
const { meUiIcons } = require("../../utils/svg-charts");

const ICONS = meUiIcons();

const HERO_MOUNTAINS_SVG = "data:image/svg+xml;utf8," + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 750 400" preserveAspectRatio="none">'
  + '<defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#0C1E36"/><stop offset="58%" stop-color="#17365E"/><stop offset="100%" stop-color="#10233E"/></linearGradient>'
  + '<linearGradient id="m" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#284E80" stop-opacity="0.52"/><stop offset="100%" stop-color="#112542" stop-opacity="0.95"/></linearGradient></defs>'
  + '<rect width="750" height="400" fill="url(#s)"/>'
  + '<path d="M0 282L150 176l112 72 158-108 145 96 185-80v244H0z" fill="url(#m)"/>'
  + '<path d="M0 322L210 214l140 68 185-92 215 98v112H0z" fill="#10233E" fill-opacity="0.9"/>'
  + '</svg>',
);

const MARKET_LABEL = {
  hk: "港股",
  us: "美股",
  a: "A股",
  gold: "黄金",
  guru: "名人",
};

const VIP_PERKS = [
  {
    id: "hk",
    iconKey: "perkRank",
    title: "港股打新 · 招股日程与首日战绩",
    sub: "在招新股截止提醒、基石锁仓与保荐人历史胜率",
    url: "/pages/section/index?market=hk",
  },
  {
    id: "us",
    iconKey: "perkCompare",
    title: "美股指数 · 标普纳指宽基与七雄",
    sub: "三大核心指数走势、6只宽基/高息ETF与巨头横评",
    url: "/pages/section/index?market=us",
  },
  {
    id: "a",
    iconKey: "perkShield",
    title: "A股收息 · 稳分红试算与未来预案",
    sub: "20只高息龙头本金年领试算、派息月历与热力图",
    url: "/pages/section/index?market=a",
  },
  {
    id: "overseas",
    iconKey: "perkGlobe",
    title: "海外身份与港美A合规渠道指引",
    sub: "高才/优才政策对照、持牌机构查验与官方财报库",
    url: "/pages/guide/index?topic=info",
  },
  {
    id: "club",
    iconKey: "perkClub",
    title: "365天全年陪伴群 · 主理人1对1答疑",
    sub: "15家大佬每季调仓中文清单与纯净无广告交流圈",
    url: "/pages/community/index",
  },
];

function enrichFavorites(stars, snapshot) {
  if (!Array.isArray(stars) || !stars.length) return [];
  const usMap = new Map();
  const aMap = new Map();
  const hkMap = new Map();
  if (snapshot) {
    for (const it of usPoolItems(snapshot)) {
      usMap.set(String(it.id).toUpperCase(), it.raw || {});
    }
    for (const it of allAShareStockItems(snapshot)) {
      if (it && it.id) aMap.set(String(it.id).replace(/\.(SH|SZ)$/i, ""), it.raw || {});
    }
    for (const it of allItems(snapshot, "a")) {
      if (it && it.id) aMap.set(String(it.id).replace(/\.(SH|SZ)$/i, ""), it.raw || {});
    }
    for (const it of allItems(snapshot, "hk")) {
      hkMap.set(String(it.id).replace(/\.HK$/i, ""), it);
    }
  }
  return stars.map((st) => {
    const cleanId = String(st.id || "").replace(/\.(SH|SZ|HK)$/i, "");
    let meta = st.code || "";
    let tone = "flat";
    if (st.market === "us") {
      const raw = usMap.get(cleanId.toUpperCase());
      if (raw && Number.isFinite(Number(raw.price))) {
        const chg = Number(raw.changePercent) || 0;
        meta = `$${Number(raw.price).toFixed(2)} · ${chg >= 0 ? "+" : ""}${chg.toFixed(2)}%`;
        tone = chg > 0 ? "up" : (chg < 0 ? "down" : "flat");
      }
    } else if (st.market === "a") {
      const raw = aMap.get(cleanId);
      if (raw && Number.isFinite(Number(raw.currentPrice))) {
        const hy = getHistoricalDividendYield(raw);
        const dy = hy ? hy.yieldPercent : Number(raw.currentDividendYield);
        const dyOk = Number.isFinite(dy) && dy > 0;
        meta = `¥${Number(raw.currentPrice).toFixed(2)}${dyOk ? ` · 息${dy.toFixed(2)}%` : ""}`;
        tone = dyOk && dy >= 4 ? "up" : "flat";
      }
    } else if (st.market === "hk") {
      const item = hkMap.get(cleanId);
      if (item && item.badge) meta = item.badge;
    } else if (st.market === "gold" && snapshot?.gold?.quotes?.domestic?.price) {
      meta = `沪金 ¥${Number(snapshot.gold.quotes.domestic.price).toFixed(0)}/克`;
    }
    return {
      ...st,
      marketLabel: MARKET_LABEL[st.market] || "标的",
      meta,
      tone,
    };
  });
}

Page({
  data: {
    heroMountainsSrc: HERO_MOUNTAINS_SVG,
    vipIcons: ICONS,
    navIcons: {
      homeOff: ICONS.navHomeOff,
      meOn: ICONS.navMeOn,
    },
    perks: VIP_PERKS.map((p) => ({ ...p, icon: ICONS[p.iconKey] })),
    quickLogged: false,
    quickLogging: false,
    profileEditing: false,
    wxNick: "",
    wxContact: "",
    nickInitial: "岳",
    joinedGroup: false,
    joinedExpiry: "",
    joinedCount: null,
    priceYuan: Math.round((COMMUNITY_CFG.basePriceFen || 29800) / 100),
    originalYuan: Math.round((COMMUNITY_CFG.originalPriceFen || 2980000) / 100).toLocaleString("en-US"),
    perDayText: ((COMMUNITY_CFG.basePriceFen || 29800) / 100 / 365).toFixed(1),
    favTotal: 0,
    favItems: [],
    favShowAll: false,
    footprintItems: [],
  },
  onLoad() {
    this._snapshot = null;
    loadSnapshot((snap) => {
      this._snapshot = snap;
      this.syncLocalLists();
    });
  },
  onShow() {
    const qp = readQuickProfile();
    this.setData({
      quickLogged: qp.connected,
      wxNick: qp.nick,
      wxContact: qp.contact,
      nickInitial: qp.nick ? qp.nick.slice(0, 1) : (qp.connected ? "微" : "岳"),
    });
    this.syncLocalLists();
    this.refreshGroupState();
  },
  syncLocalLists() {
    const stars = listQuickStars();
    const footprints = listFootprints();
    this.setData({
      favTotal: stars.length,
      favItems: enrichFavorites(stars, this._snapshot),
      footprintItems: footprints,
    });
  },
  refreshGroupState() {
    community.status().then((res) => {
      if (!res) return;
      const yuan = Number.isFinite(Number(res.currentPriceFen))
        ? Math.round(Number(res.currentPriceFen) / 100)
        : Math.round((COMMUNITY_CFG.basePriceFen || 29800) / 100);
      const patch = {
        priceYuan: yuan,
        perDayText: (yuan / 365).toFixed(1),
      };
      if (Number.isFinite(Number(res.joinedCount))) {
        patch.joinedCount = Number(res.joinedCount);
      }
      if (res.entitlement && res.entitlement.active) {
        patch.joinedGroup = true;
        patch.joinedExpiry = String(res.entitlement.expiresAt || "").slice(0, 10);
      }
      this.setData(patch);
    }).catch(() => {
      // 离线或未连接云端时保留默认阶梯价展示
    });
  },
  onQuickWxLogin() {
    if (this.data.quickLogging) return;
    this.setData({ quickLogging: true });
    const finishLogin = () => {
      const saved = writeQuickProfile({
        connected: true,
        nick: this.data.wxNick,
        contact: this.data.wxContact,
      });
      this.setData({
        quickLogging: false,
        quickLogged: true,
        profileEditing: !saved.nick,
        nickInitial: saved.nick ? saved.nick.slice(0, 1) : "微",
      });
      track("wx_quick_login", { page: "me" });
      this.refreshGroupState();
      if (typeof wx !== "undefined" && typeof wx.showToast === "function") {
        wx.showToast({ title: "登录成功", icon: "success" });
      }
    };
    if (typeof wx !== "undefined" && typeof wx.login === "function") {
      wx.login({
        timeout: 6000,
        complete: () => finishLogin(),
      });
      return;
    }
    finishLogin();
  },
  toggleProfileEdit() {
    this.setData({ profileEditing: !this.data.profileEditing });
  },
  onNickInput(e) {
    const val = (e && e.detail && e.detail.value) || "";
    this.setData({ wxNick: val });
  },
  onNickBlur(e) {
    const val = e && e.detail && typeof e.detail.value === "string" ? e.detail.value : this.data.wxNick;
    if (val !== this.data.wxNick) this.setData({ wxNick: val });
  },
  onContactInput(e) {
    const val = (e && e.detail && e.detail.value) || "";
    this.setData({ wxContact: val });
  },
  saveQuickProfile() {
    const saved = writeQuickProfile({
      connected: true,
      nick: this.data.wxNick,
      contact: this.data.wxContact,
    });
    this.setData({
      quickLogged: true,
      wxNick: saved.nick,
      wxContact: saved.contact,
      nickInitial: saved.nick ? saved.nick.slice(0, 1) : "微",
      profileEditing: false,
    });
    if (typeof wx !== "undefined" && typeof wx.showToast === "function") {
      wx.showToast({ title: "已保存档案", icon: "success" });
    }
  },
  logoutProfile() {
    writeQuickProfile({ connected: false, nick: "", contact: "" });
    this.setData({
      quickLogged: false,
      profileEditing: false,
      wxNick: "",
      wxContact: "",
      nickInitial: "岳",
    });
    if (typeof wx !== "undefined" && typeof wx.showToast === "function") {
      wx.showToast({ title: "已退出登录", icon: "none" });
    }
  },
  toggleFavShowAll() {
    this.setData({ favShowAll: !this.data.favShowAll });
  },
  openFavItem(e) {
    const { market, id } = e.currentTarget.dataset || {};
    if (!market || !id) return;
    wx.navigateTo({ url: `/pages/detail/index?market=${encodeURIComponent(market)}&id=${encodeURIComponent(id)}` });
  },
  removeFavItem(e) {
    const { market, id, name } = e.currentTarget.dataset || {};
    if (!market || !id) return;
    toggleQuickStar({ market, id, name: name || id });
    this.syncLocalLists();
    if (typeof wx !== "undefined" && typeof wx.showToast === "function") {
      wx.showToast({ title: "已移除收藏", icon: "none" });
    }
  },
  openFootprint(e) {
    const { market, id } = e.currentTarget.dataset || {};
    if (!market || !id) return;
    wx.navigateTo({ url: `/pages/detail/index?market=${encodeURIComponent(market)}&id=${encodeURIComponent(id)}` });
  },
  clearAllFootprints() {
    clearFootprints();
    this.setData({ footprintItems: [] });
    if (typeof wx !== "undefined" && typeof wx.showToast === "function") {
      wx.showToast({ title: "已清空浏览足迹", icon: "none" });
    }
  },
  openPerkEntry(e) {
    const url = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.url;
    if (url) openPage(url);
  },
  openCommunityJoin() {
    track("path_open", { path: "paid-group", from: "me_cta" });
    openPage("/pages/community/index");
  },
  openLegal() {
    openPage("/pages/legal/index");
  },
  goHomeTab() {
    goHome();
  },
  onShareAppMessage() {
    return { title: "望岳｜个人中心与年度陪伴群", path: "/pages/index/index" };
  },
});
