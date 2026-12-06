const { loadSnapshot } = require("../../data/store");
const community = require("../../services/community");
const COMMUNITY = require("../../config/community");
const OFFERS = require("../../config/offers");
const { allItems, allAShareStockItems, usPoolItems } = require("../../utils/answers");
const { getHistoricalDividendYield } = require("../../utils/historical-dividend-yield");
const { listQuickStars, toggleQuickStar, mergeQuickStars } = require("../../utils/quick-stars");
const { listFootprints, clearFootprints, readQuickProfile, writeQuickProfile } = require("../../utils/footprints");
const { displayBeijing } = require("../../utils/community-admin");
const { openPage, goHome } = require("../../utils/nav");
const { track } = require("../../utils/analytics");
const { meUiIcons } = require("../../utils/svg-charts");

const ICONS = meUiIcons();
const LADDER_CACHE_KEY = "wangchao_community_ladder_v1";

const HERO_MOUNTAINS_SVG = "data:image/svg+xml;utf8," + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 750 400" preserveAspectRatio="none">'
  + '<defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#10233E"/><stop offset="58%" stop-color="#17365E"/><stop offset="100%" stop-color="#10233E"/></linearGradient>'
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
    title: "港股打新 · 招股日程与首日胜率",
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
    id: "guru",
    iconKey: "perkClub",
    title: "名人持仓 · 15家顶级机构季度调仓",
    sub: "巴菲特等大佬重仓环图、跨市场撞车股与加减仓",
    url: "/pages/section/index?market=guru",
  },
];

function stepPriceCny(paidCount = 0) {
  const base = Number(COMMUNITY.priceCny) || 298;
  const step = Number(COMMUNITY.stepPriceCny) || 100;
  const cap = Number(COMMUNITY.originalPriceCny) || 29800;
  const n = Number.isInteger(paidCount) && paidCount > 0 ? paidCount : 0;
  return Math.min(cap, base + n * step);
}

function buildLadderState(paidCount) {
  const hasCount = Number.isInteger(paidCount) && paidCount >= 0;
  const n = hasCount ? paidCount : 0;
  const priceCny = stepPriceCny(n);
  const nextPriceCny = stepPriceCny(n + 1);
  const seatNumber = n + 1;
  const capText = COMMUNITY.originalPriceText || "¥29,800";
  let ladderSteps;
  if (n === 0) {
    ladderSteps = [
      { seat: "第1位", price: `¥${stepPriceCny(0)}`, state: "now" },
      { seat: "第2位", price: `¥${stepPriceCny(1)}`, state: "next" },
      { seat: "第3位", price: `¥${stepPriceCny(2)}`, state: "next" },
      { seat: "原价", price: capText, state: "cap" },
    ];
  } else if (n === 1) {
    ladderSteps = [
      { seat: "第1位", price: `¥${stepPriceCny(0)}✓`, state: "sold" },
      { seat: "第2位", price: `¥${priceCny}`, state: "now" },
      { seat: "第3位", price: `¥${nextPriceCny}`, state: "next" },
      { seat: "原价", price: capText, state: "cap" },
    ];
  } else {
    ladderSteps = [
      { seat: `前${n}位`, price: "已售✓", state: "sold" },
      { seat: `第${seatNumber}位`, price: `¥${priceCny}`, state: "now" },
      { seat: `第${seatNumber + 1}位`, price: `¥${nextPriceCny}`, state: "next" },
      { seat: "原价", price: capText, state: "cap" },
    ];
  }
  return {
    joinedCount: hasCount ? n : null,
    seatNumber,
    priceCny,
    nextPriceCny,
    perDayText: (priceCny / 365).toFixed(2),
    seatTagText: n === 0 ? "第1位0.1折创始地板价" : `第${seatNumber}位专享 · 下单后涨至¥${nextPriceCny}`,
    ladderSteps,
  };
}

function peekCachedJoinedCount() {
  try {
    if (typeof wx !== "undefined" && typeof wx.getStorageSync === "function") {
      const cached = wx.getStorageSync(LADDER_CACHE_KEY);
      if (cached && Number.isInteger(cached.joinedCount) && cached.joinedCount >= 0) return cached.joinedCount;
    }
  } catch (_) {}
  return null;
}

function saveCachedJoinedCount(joinedCount) {
  try {
    if (Number.isInteger(joinedCount) && joinedCount >= 0 && typeof wx !== "undefined" && typeof wx.setStorageSync === "function") {
      wx.setStorageSync(LADDER_CACHE_KEY, { joinedCount, at: Date.now() });
    }
  } catch (_) {}
}

function formatPromoCountdown(endIso) {
  const endMs = Date.parse(endIso || COMMUNITY.promotionEndsAt || "2026-12-31T23:59:59+08:00");
  if (!Number.isFinite(endMs)) return "";
  const diff = endMs - Date.now();
  if (diff <= 0) return "";
  const days = Math.floor(diff / 86400000);
  const hours = Math.floor((diff % 86400000) / 3600000);
  const mins = Math.floor((diff % 3600000) / 60000);
  if (days > 0) return `${days}天${String(hours).padStart(2, "0")}小时`;
  return `${String(hours).padStart(2, "0")}小时${String(mins).padStart(2, "0")}分`;
}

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

const initLadder = buildLadderState(null);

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
    nickFocus: false,
    contactFocus: false,
    inputActive: false,
    wxNick: "",
    wxContact: "",
    avatarUrl: "",
    uidCode: "",
    nickInitial: "岳",
    ...initLadder,
    originalPriceText: COMMUNITY.originalPriceText || "¥29,800",
    countdownText: formatPromoCountdown(),
    checkoutReady: false,
    canPayConfig: Boolean(COMMUNITY.checkoutEnabled && COMMUNITY.wechatQrImage),
    paying: false,
    checking: false,
    joinedGroup: false,
    joinedExpiry: "",
    orderId: "",
    qrReady: Boolean(COMMUNITY.wechatQrImage),
    qrImage: COMMUNITY.wechatQrImage || "",
    showQr: false,
    consultWechat: "",
    copiedWechat: false,
    favTotal: 0,
    favItems: [],
    favCompareMarket: "",
    favShowAll: false,
    footprintItems: [],
  },
  onLoad() {
    this._snapshot = null;
    const offer = OFFERS.find((x) => x && x.id === "paid-group");
    const cachedCount = peekCachedJoinedCount();
    this.setData({
      consultWechat: (offer && offer.copy) || "",
      ...buildLadderState(cachedCount),
      countdownText: formatPromoCountdown(),
    });
    loadSnapshot((snap) => {
      this._snapshot = snap;
      this.syncLocalLists();
    });
  },
  onShow() {
    if (typeof wx !== "undefined" && typeof wx.hideHomeButton === "function") {
      try { wx.hideHomeButton(); } catch (_) {}
    }
    const qp = readQuickProfile();
    const cachedCount = peekCachedJoinedCount();
    const patch = {
      quickLogged: qp.connected,
      wxNick: qp.nick,
      wxContact: qp.contact,
      avatarUrl: qp.avatarUrl || "",
      uidCode: qp.uidCode || "",
      nickInitial: qp.nick ? qp.nick.slice(0, 1) : (qp.connected ? "微" : "岳"),
      countdownText: formatPromoCountdown(),
    };
    if (cachedCount !== null && this.data.joinedCount === null) {
      Object.assign(patch, buildLadderState(cachedCount));
    }
    this.setData(patch);
    this.syncLocalLists();
    if (typeof wx !== "undefined" && wx.cloud) {
      this.refreshGroupState(false);
      if (qp.connected) this.pullCloudProfile();
    }
    this.startCountdownTimer();
  },
  onHide() {
    this.stopCountdownTimer();
  },
  onUnload() {
    this.stopCountdownTimer();
    if (this._payPollTimer) clearTimeout(this._payPollTimer);
  },
  startCountdownTimer() {
    this.stopCountdownTimer();
    this._cdTimer = setInterval(() => {
      const next = formatPromoCountdown();
      if (next !== this.data.countdownText) this.setData({ countdownText: next });
    }, 30000);
  },
  stopCountdownTimer() {
    if (this._cdTimer) {
      clearInterval(this._cdTimer);
      this._cdTimer = null;
    }
  },
  syncLocalLists() {
    const stars = listQuickStars();
    const footprints = listFootprints();
    const usCnt = stars.filter((s) => s.market === "us").length;
    const aCnt = stars.filter((s) => s.market === "a").length;
    const favCompareMarket = usCnt >= 2 ? "us" : (aCnt >= 2 ? "a" : "");
    this.setData({
      favTotal: stars.length,
      favItems: enrichFavorites(stars, this._snapshot),
      favCompareMarket,
      footprintItems: footprints,
    });
  },
  pullCloudProfile() {
    if (!community.getProfile) return;
    community.getProfile().then((remote) => {
      if (!remote || !remote.connected) return;
      if (Array.isArray(remote.stars) && remote.stars.length) {
        mergeQuickStars(remote.stars);
      }
      const cur = readQuickProfile();
      const saved = writeQuickProfile({
        connected: true,
        nick: cur.nick || remote.nick || "",
        contact: cur.contact || remote.contact || "",
        avatarUrl: cur.avatarUrl || remote.avatarUrl || "",
        uidCode: remote.uidCode || cur.uidCode || "",
      });
      this.setData({
        wxNick: saved.nick,
        wxContact: saved.contact,
        avatarUrl: saved.avatarUrl || "",
        uidCode: saved.uidCode,
        nickInitial: saved.nick ? saved.nick.slice(0, 1) : "微",
      });
      this.syncLocalLists();
    }).catch(() => {});
  },
  pushCloudProfile(connected = true) {
    if (!community.syncProfile || typeof wx === "undefined" || !wx.cloud) return Promise.resolve(null);
    return community.syncProfile({
      connected,
      nick: this.data.wxNick,
      contact: this.data.wxContact,
      avatarUrl: this.data.avatarUrl,
    }).then((res) => {
      if (res && res.uidCode) {
        writeQuickProfile({
          connected,
          nick: this.data.wxNick,
          contact: this.data.wxContact,
          avatarUrl: this.data.avatarUrl,
          uidCode: res.uidCode,
        });
        this.setData({ uidCode: res.uidCode });
      }
      return res;
    }).catch(() => null);
  },
  refreshGroupState(openAfterPaid = false, attempt = 0) {
    this.setData({ checking: true });
    const req = community.status().then((state) => {
      if (!state) return;
      const joinedRaw = Number(state.joinedCount);
      const validJoined = state.joinedCount !== null && state.joinedCount !== undefined && Number.isInteger(joinedRaw) && joinedRaw >= 0
        ? joinedRaw
        : this.data.joinedCount;
      if (validJoined !== null) saveCachedJoinedCount(validJoined);
      const ladderPatch = buildLadderState(validJoined);
      const rawOrder = state.order || null;
      const isPaid = Boolean(rawOrder && rawOrder.paid && !state.verificationPending);
      const expiry = isPaid && rawOrder.fulfillment && rawOrder.fulfillment.endsAt
        ? displayBeijing(rawOrder.fulfillment.endsAt)
        : "";
      const checkoutReady = Boolean(COMMUNITY.checkoutEnabled && COMMUNITY.wechatQrImage && state.checkoutReady);
      this.setData({
        ...ladderPatch,
        checkoutReady,
        checking: false,
        joinedGroup: isPaid,
        joinedExpiry: expiry,
        orderId: (rawOrder && rawOrder.orderId) || "",
      });
      if (isPaid && openAfterPaid) {
        this.setData({ showQr: true });
      } else if (openAfterPaid && attempt < 5) {
        this._payPollTimer = setTimeout(() => this.refreshGroupState(true, attempt + 1), [800, 1600, 2600, 4000, 6000][attempt]);
      }
    }).catch(() => {
      this.setData({ checking: false });
    });
    this._statusPromise = req;
    return req;
  },
  noop() {},
  onQuickWxLogin() {
    if (this.data.quickLogging) return;
    this.setData({ quickLogging: true });
    const finishLogin = () => {
      const saved = writeQuickProfile({
        connected: true,
        nick: this.data.wxNick,
        contact: this.data.wxContact,
        avatarUrl: this.data.avatarUrl,
        uidCode: this.data.uidCode,
      });
      const needNick = !saved.nick;
      const needContact = !saved.contact;
      this.setData({
        quickLogging: false,
        quickLogged: true,
        profileEditing: needNick || needContact,
        nickFocus: needNick,
        contactFocus: !needNick && needContact,
        nickInitial: saved.nick ? saved.nick.slice(0, 1) : "微",
      });
      track("wx_quick_login", { page: "me" });
      this.pushCloudProfile(true).then(() => this.pullCloudProfile());
      if (typeof wx !== "undefined" && wx.cloud) this.refreshGroupState(false);
      if (typeof wx !== "undefined" && typeof wx.showToast === "function") {
        wx.showToast({ title: needNick ? "点键盘上方填入微信名" : "已连接微信身份", icon: "none" });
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
  onChooseAvatar(e) {
    const url = (e && e.detail && e.detail.avatarUrl) || "";
    if (!url) return;
    const applyAvatar = (finalUrl) => {
      const saved = writeQuickProfile({
        connected: true,
        nick: this.data.wxNick,
        contact: this.data.wxContact,
        avatarUrl: finalUrl,
        uidCode: this.data.uidCode,
      });
      const needNick = !saved.nick;
      this.setData({
        quickLogged: true,
        avatarUrl: saved.avatarUrl,
        profileEditing: needNick || !saved.contact,
        nickFocus: needNick,
        nickInitial: saved.nick ? saved.nick.slice(0, 1) : "微",
      });
      this.pushCloudProfile(true);
    };
    applyAvatar(url);
    if (/^(wxfile|http:\/\/tmp)\b/i.test(url) && typeof wx !== "undefined" && wx.cloud && typeof wx.cloud.uploadFile === "function") {
      const cloudPath = `user-avatars/${this.data.uidCode || Date.now()}-${Math.floor(Math.random() * 1000)}.jpg`;
      wx.cloud.uploadFile({
        cloudPath,
        filePath: url,
        success: (up) => {
          if (up && up.fileID) applyAvatar(up.fileID);
        },
      });
    }
    if (typeof wx !== "undefined" && typeof wx.showToast === "function") {
      wx.showToast({ title: this.data.wxNick ? "头像已同步" : "请继续点选微信昵称", icon: "none" });
    }
  },
  toggleProfileEdit() {
    const next = !this.data.profileEditing;
    this.setData({
      profileEditing: next,
      nickFocus: next && !this.data.wxNick,
      contactFocus: next && Boolean(this.data.wxNick) && !this.data.wxContact,
    });
  },
  onNickInput(e) {
    const val = (e && e.detail && e.detail.value) || "";
    this.setData({ wxNick: val });
  },
  onNickChange(e) {
    const val = String((e && e.detail && e.detail.value) || "").trim();
    if (!val) return;
    const saved = writeQuickProfile({
      connected: true,
      nick: val,
      contact: this.data.wxContact,
      avatarUrl: this.data.avatarUrl,
      uidCode: this.data.uidCode,
    });
    this.setData({
      wxNick: saved.nick,
      nickInitial: saved.nick.slice(0, 1),
      nickFocus: false,
      contactFocus: !saved.contact,
    });
    this.pushCloudProfile(true);
  },
  onInputFocus() {
    this.setData({ inputActive: true });
  },
  onNickBlur(e) {
    const val = e && e.detail && typeof e.detail.value === "string" ? e.detail.value.trim() : this.data.wxNick;
    this.setData({ inputActive: false, nickFocus: false });
    if (val && val !== this.data.wxNick) {
      this.onNickChange({ detail: { value: val } });
    }
  },
  onContactBlur() {
    this.setData({ inputActive: false, contactFocus: false });
  },
  onGetPhoneNumber(e) {
    const cloudID = e && e.detail && e.detail.cloudID;
    if (!cloudID || !community.bindPhone) {
      this.setData({ contactFocus: true });
      if (typeof wx !== "undefined" && typeof wx.showToast === "function") {
        wx.showToast({ title: "请在左侧直接输入微信号", icon: "none" });
      }
      return;
    }
    community.bindPhone(cloudID).then((res) => {
      const phone = (res && res.contact) || "";
      if (!phone) throw new Error("empty");
      const saved = writeQuickProfile({
        connected: true,
        nick: this.data.wxNick,
        contact: phone,
        avatarUrl: this.data.avatarUrl,
        uidCode: (res && res.uidCode) || this.data.uidCode,
      });
      this.setData({
        wxContact: saved.contact,
        uidCode: saved.uidCode,
        contactFocus: false,
        profileEditing: !saved.nick,
      });
      if (typeof wx !== "undefined" && typeof wx.showToast === "function") {
        wx.showToast({ title: "已带出绑定手机号", icon: "success" });
      }
    }).catch(() => {
      this.setData({ contactFocus: true });
      if (typeof wx !== "undefined" && typeof wx.showToast === "function") {
        wx.showToast({ title: "请直接输入微信号或手机号", icon: "none" });
      }
    });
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
      avatarUrl: this.data.avatarUrl,
      uidCode: this.data.uidCode,
    });
    this.setData({
      quickLogged: true,
      wxNick: saved.nick,
      wxContact: saved.contact,
      nickInitial: saved.nick ? saved.nick.slice(0, 1) : "微",
      profileEditing: false,
    });
    this.pushCloudProfile(true);
    if (typeof wx !== "undefined" && typeof wx.showToast === "function") {
      wx.showToast({ title: "已保存档案", icon: "success" });
    }
  },
  logoutProfile() {
    writeQuickProfile({ connected: false, nick: "", contact: "", avatarUrl: "", uidCode: "" });
    this.pushCloudProfile(false);
    this.setData({
      quickLogged: false,
      profileEditing: false,
      wxNick: "",
      wxContact: "",
      avatarUrl: "",
      uidCode: "",
      nickInitial: "岳",
    });
    if (typeof wx !== "undefined" && typeof wx.showToast === "function") {
      wx.showToast({ title: "已退出登录", icon: "none" });
    }
  },
  async buyDirect() {
    if (this.data.paying) return;
    if (this.data.joinedGroup) {
      this.openPaidQr();
      return;
    }
    if (!this.data.checkoutReady) {
      if (this._statusPromise && this.data.checking) {
        try { await this._statusPromise; } catch (_) {}
      } else if (typeof wx !== "undefined" && wx.cloud) {
        await this.refreshGroupState(false);
      }
      if (!this.data.checkoutReady) {
        openPage("/pages/community/index");
        return;
      }
    }
    this.setData({ paying: true });
    track("pay_click", {
      page: "me",
      price: this.data.priceCny,
      seat: this.data.seatNumber,
    });
    try {
      await community.purchase(COMMUNITY.termsVersion);
      await this.refreshGroupState(true);
    } catch (error) {
      const msg = String((error && (error.errMsg || error.message)) || "");
      const cancelled = /cancel/i.test(msg);
      const iosBlocked = !cancelled && /banned|virtual|iOS|不可用/i.test(msg);
      track("pay_cancel", {
        reason: cancelled ? "user_cancel" : (iosBlocked ? "ios_blocked" : "pay_error"),
        ios: Boolean(iosBlocked),
        message: msg.slice(0, 80),
      });
      if (!cancelled) {
        wx.showToast({ title: msg.slice(0, 18) || "支付未完成", icon: "none" });
      }
    } finally {
      this.setData({ paying: false });
    }
  },
  openPaidQr() {
    if (!this.data.joinedGroup || !this.data.qrReady) return;
    this.setData({ showQr: true });
  },
  closePaidQr() {
    this.setData({ showQr: false });
  },
  keepPaidQrOpen() {},
  copyConsultWechat() {
    if (!this.data.consultWechat || typeof wx === "undefined" || typeof wx.setClipboardData !== "function") {
      openPage("/pages/community/index");
      return;
    }
    wx.setClipboardData({
      data: this.data.consultWechat,
      success: () => {
        this.setData({ copiedWechat: true });
        wx.showToast({ title: "已复制群主微信号", icon: "none" });
      },
    });
  },
  openTerms() {
    openPage("/pages/community-terms/index");
  },
  openCommunityDetail() {
    openPage("/pages/community/index");
  },
  toggleFavShowAll() {
    this.setData({ favShowAll: !this.data.favShowAll });
  },
  compareFavs() {
    const mkt = this.data.favCompareMarket || "us";
    wx.navigateTo({ url: `/pages/section/index?market=${encodeURIComponent(mkt)}` });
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
    if (this.data.quickLogged) this.pushCloudProfile(true);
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
      wx.showToast({ title: "已清空足迹", icon: "none" });
    }
  },
  openPerkEntry(e) {
    const url = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.url;
    if (url) openPage(url);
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
