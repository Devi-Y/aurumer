"use strict";

const community = require("../../services/community");
const COMMUNITY = require("../../config/community");
const OFFERS = require("../../config/offers");
let RUNTIME = {};
try { RUNTIME = require("../../config/runtime"); } catch (_) { RUNTIME = {}; }
let getDisplayMode = () => "standard";
try { ({ getDisplayMode } = require("../../utils/display-mode")); } catch (_) {}
const { readQuickProfile, writeQuickProfile } = require("../../utils/footprints");
const { displayBeijing } = require("../../utils/community-admin");
const { openPage, goHome } = require("../../utils/nav");
const { track } = require("../../utils/analytics");
const { meUiIcons, toDataUri } = require("../../utils/svg-charts");

const ICONS = meUiIcons();
// 仅向页面 data 注入实际渲染的 6 个图标（裁剪 11 个共 8.0 KB 死图标，含 3.36 KB 首页头图）
const VIP_ICONS = {
  crownEmblem: ICONS.crownEmblem,
  wheatLeft: ICONS.wheatLeft,
  wheatRight: ICONS.wheatRight,
  trustPay: ICONS.trustPay,
  trustRefund: ICONS.trustRefund,
  trustData: ICONS.trustData,
};
const LADDER_CACHE_KEY = "wangchao_community_ladder_v1";
const VIP_CACHE_KEY = "wangchao_community_vip_v1";
const COLD_START_THRESHOLD = 20;

const HERO_MOUNTAINS_SVG = toDataUri(
  '<svg xmlns="http://www.w3.org/2000/svg" width="750" height="400" viewBox="0 0 750 400" preserveAspectRatio="none">'
  + '<defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#102B48"/><stop offset="58%" stop-color="#173A63"/><stop offset="100%" stop-color="#102B48"/></linearGradient>'
  + '<linearGradient id="m" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#284E80" stop-opacity="0.52"/><stop offset="100%" stop-color="#112542" stop-opacity="0.95"/></linearGradient></defs>'
  + '<rect width="750" height="400" fill="url(#s)"/>'
  + '<path d="M0 282L150 176l112 72 158-108 145 96 185-80v244H0z" fill="url(#m)"/>'
  + '<path d="M0 322L210 214l140 68 185-92 215 98v112H0z" fill="#102B48" fill-opacity="0.9"/>'
  + '</svg>',
);

const PERK_LEDGER_SVG = toDataUri(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="48" height="48" fill="none">'
  + '<rect x="11" y="9" width="26" height="30" rx="4" fill="#FDE6B6" stroke="#C68B2C" stroke-width="2.8" stroke-linejoin="round"/>'
  + '<path d="M17 18h14M17 25h14M17 32h9" stroke="#B4781E" stroke-width="2.8" stroke-linecap="round"/>'
  + '</svg>',
);

const VIP_PERKS = Array.isArray(COMMUNITY.mePerks) && COMMUNITY.mePerks.length
  ? COMMUNITY.mePerks
  : [
    {
      id: "overview",
      iconKey: "perkShield",
      highlight: true,
      kind: "tool",
      title: "家庭总账与买金比价",
      sub: "股债金总账 · 买金比价与内参",
      url: "/pages/workspace/index?tab=overview",
    },
    {
      id: "cashflow",
      iconKey: "perkRank",
      kind: "tool",
      title: "现金流与10年复利",
      sub: "12月收息柱图 · 红利滚雪球",
      url: "/pages/workspace/index?tab=today",
    },
    {
      id: "ipo",
      iconKey: "perkLedger",
      kind: "tool",
      title: "打新算账与避雷红黑榜",
      sub: "打新保本测算 · 账本与保荐榜",
      url: "/pages/workspace/index?tab=ipo",
    },
    {
      id: "overseas",
      iconKey: "perkGlobe",
      kind: "tool",
      title: "高才成本与红利省税",
      sub: "7年账 · 红利省税与行前清单",
      url: "/pages/workspace/index?tab=overseas",
    },
    {
      id: "watch",
      iconKey: "perkCompare",
      kind: "tool",
      title: "大佬季报单与雷达",
      sub: "15家季报变动 · 低估交叉池",
      url: "/pages/workspace/index?tab=watch",
    },
    {
      id: "club",
      iconKey: "perkClub",
      kind: "club",
      title: "进群交流与线下见面",
      sub: "添加岳老师微信·同频圈与线下聚会",
      url: "/pages/community/index",
    },
  ];

function stepPriceCny(paidCount = 0) {
  const base = Number(COMMUNITY.priceCny) || 298;
  const step = Number(COMMUNITY.stepPriceCny) || 100;
  const cap = Number(COMMUNITY.originalPriceCny) || 29800;
  const n = Number.isInteger(paidCount) && paidCount > 0 ? paidCount : 0;
  return Math.min(cap, base + n * step);
}

function formatCodeText(raw) {
  if (community.formatVisitorCode) return community.formatVisitorCode(raw);
  const clean = String(raw || "").trim().replace(/^#/, "").toUpperCase();
  if (!clean || /^WY-/i.test(clean)) return "";
  return `#${clean.slice(-6)}`;
}

function computeExpiryProgress(fulfillment) {
  const endsMs = fulfillment && fulfillment.endsAt ? Date.parse(fulfillment.endsAt) : NaN;
  if (!Number.isFinite(endsMs)) {
    return { remainingDays: null, expiryProgressPct: 100 };
  }
  const termDays = Math.max(1, Number(COMMUNITY.termDays) || 365);
  const startsMs = fulfillment && fulfillment.startsAt ? Date.parse(fulfillment.startsAt) : NaN;
  const totalDays = Number.isFinite(startsMs) && endsMs > startsMs
    ? Math.max(1, Math.round((endsMs - startsMs) / 86400000))
    : termDays;
  const remainingDays = Math.max(0, Math.ceil((endsMs - Date.now()) / 86400000));
  const expiryProgressPct = Math.max(4, Math.min(100, Math.round((remainingDays / totalDays) * 100)));
  return { remainingDays, expiryProgressPct };
}

function buildLadderState(paidCount) {
  const hasCount = Number.isInteger(paidCount) && paidCount >= 0;
  const n = hasCount ? paidCount : 0;
  const step = Number(COMMUNITY.stepPriceCny) || 100;
  const priceCny = stepPriceCny(n);
  const nextPriceCny = stepPriceCny(n + 1);
  const seatNumber = n + 1;
  const coverage = COMMUNITY.dataCoverageText || "覆盖 108只港股 · 60+美A核心 · 15家顶级机构";

  let ladderSteps;
  if (n === 0) {
    ladderSteps = [
      { seat: "第1席", price: `¥${stepPriceCny(0)}`, state: "now" },
      { seat: "第2席", price: `¥${stepPriceCny(1)}`, state: "next" },
      { seat: "第3席", price: `¥${stepPriceCny(2)}`, state: "next" },
    ];
  } else if (n === 1) {
    ladderSteps = [
      { seat: "第1席", price: `¥${stepPriceCny(0)}✓`, state: "sold" },
      { seat: "第2席", price: `¥${priceCny}`, state: "now" },
      { seat: "第3席", price: `¥${nextPriceCny}`, state: "next" },
    ];
  } else {
    ladderSteps = [
      { seat: `前${n}席`, price: "已定✓", state: "sold" },
      { seat: `第${seatNumber}席`, price: `¥${priceCny}`, state: "now" },
      { seat: `第${seatNumber + 1}席`, price: `¥${nextPriceCny}`, state: "next" },
    ];
  }

  const seatTagText = !hasCount
    ? "席位核对中…"
    : (n >= COLD_START_THRESHOLD
      ? `已有 ${n} 个家庭加入 · 当前第 ${seatNumber} 席`
      : `当前第 ${seatNumber} 席创始名额 · 下一席立涨 ¥${step}`);
  const seatSubText = !hasCount || n < COLD_START_THRESHOLD
    ? coverage
    : `每增1人 +¥${step} · 365天不自动续费`;
  const seatPillText = !hasCount
    ? "同步中"
    : (n >= COLD_START_THRESHOLD ? `已有${n}个家庭加入` : `第${seatNumber}席创始名额`);

  return {
    seatReady: hasCount,
    joinedCount: hasCount ? n : null,
    seatNumber,
    priceCny,
    nextPriceCny,
    perDayText: (priceCny / 365).toFixed(2),
    seatTagText,
    seatSubText,
    seatPillText,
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

function peekCachedVip() {
  try {
    if (typeof wx !== "undefined" && typeof wx.getStorageSync === "function") {
      const cached = wx.getStorageSync(VIP_CACHE_KEY);
      if (cached && typeof cached.paid === "boolean") return cached;
    }
  } catch (_) {}
  return null;
}

function formatPromoCountdown(endIso) {
  const now = Date.now();
  let endMs = Date.parse(endIso || COMMUNITY.promotionEndsAt || "2027-12-31T23:59:59+08:00");
  if (!Number.isFinite(endMs) || endMs <= now) {
    const bjtYear = new Date(now + 8 * 3600000).getUTCFullYear();
    endMs = Date.parse(`${bjtYear}-12-31T23:59:59+08:00`);
  }
  const diff = endMs - now;
  if (!Number.isFinite(diff) || diff <= 0) return "";
  const days = Math.floor(diff / 86400000);
  const hours = Math.floor((diff % 86400000) / 3600000);
  const mins = Math.floor((diff % 3600000) / 60000);
  if (days > 180) return "创始席位开放中";
  if (days > 0) return `窗口剩 ${days}天${String(hours).padStart(2, "0")}小时`;
  return `窗口剩 ${String(hours).padStart(2, "0")}小时${String(mins).padStart(2, "0")}分`;
}

const initIos = Boolean(community.isIosPlatform && community.isIosPlatform());
const initLadder = buildLadderState(null);

Page({
  data: {
    displayMode: getDisplayMode(),
    heroMountainsSrc: HERO_MOUNTAINS_SVG,
    vipIcons: VIP_ICONS,
    navIcons: {
      homeOff: ICONS.navHomeOff,
      meOn: ICONS.navMeOn,
    },
    perks: VIP_PERKS.map((p) => ({
      ...p,
      icon: ICONS[p.iconKey] || (p.iconKey === "perkLedger" ? PERK_LEDGER_SVG : ICONS.perkShield),
    })),
    isIos: initIos,
    paymentEnabled: true,
    // 仅由云端紧急开关 paymentEnabled === false 触发，全平台统一走正常微信支付
    consultOnlyMode: false,
    quickLogged: false,
    quickLogging: false,
    profileSheetShow: false,
    nickFocus: false,
    contactFocus: false,
    inputActive: false,
    wxNick: "",
    wxContact: "",
    avatarUrl: "",
    visitorCodeText: "",
    nickInitial: "岳",
    originalPriceCny: COMMUNITY.originalPriceCny || 29800,
    originalPriceText: COMMUNITY.originalPriceText || "¥29,800",
    originalPriceLabel: COMMUNITY.originalPriceLabel || `工具费原价 ${COMMUNITY.originalPriceText || "¥29,800"}/人/${COMMUNITY.termLabel || "年"}`,
    priceLadderRuleText: COMMUNITY.priceLadderRuleText || "创始打折 ¥298 起 · 每下单1人立涨 ¥100 · 不自动续费",
    fullProcessTier: COMMUNITY.fullProcessTier || null,
    termLabel: COMMUNITY.termLabel || "年",
    ...initLadder,
    countdownText: formatPromoCountdown(),
    checkoutReady: false,
    jsapiReady: true,
    nativeQrReady: false,
    canPayConfig: Boolean(COMMUNITY.checkoutEnabled && COMMUNITY.wechatQrImage),
    paying: false,
    checking: false,
    joinedGroup: false,
    joinedExpiry: "",
    remainingDays: null,
    expiryProgressPct: 100,
    orderId: "",
    qrReady: Boolean(COMMUNITY.wechatQrImage),
    qrImage: COMMUNITY.wechatQrImage || "",
    showQr: false,
    showConsultQr: false,
    consultQrRemark: "望岳交流",
    consultQrHint: "备注「望岳交流」，添加即可进群交流与预约线下见面",
    hasDirectPay: Boolean(RUNTIME && typeof RUNTIME.paymentApiUrl === "string" && /^https:\/\/[a-z0-9.-]+/i.test(RUNTIME.paymentApiUrl.trim())),
    consultWechat: "",
    copiedWechat: false,
  },

  onLoad() {
    const offer = OFFERS.find((x) => x && x.id === "paid-group");
    const memStatus = community.peekCachedStatus ? community.peekCachedStatus() : null;
    const memJoined = memStatus && Number.isInteger(Number(memStatus.joinedCount)) && Number(memStatus.joinedCount) >= 0
      ? Number(memStatus.joinedCount)
      : null;
    const cachedCount = memJoined !== null ? memJoined : peekCachedJoinedCount();
    const cachedVip = peekCachedVip();
    const isIos = Boolean(community.isIosPlatform && community.isIosPlatform());
    const vText = formatCodeText(
      (memStatus && memStatus.visitorCode)
        || (community.getVisitorCode ? community.getVisitorCode() : ""),
    );
    const initPatch = {
      displayMode: getDisplayMode(),
      isIos,
      consultOnlyMode: memStatus ? memStatus.paymentEnabled === false : !this.data.paymentEnabled,
      consultWechat: (offer && offer.copy) || "",
      visitorCodeText: vText,
      ...buildLadderState(cachedCount),
      countdownText: formatPromoCountdown(),
    };
    const memPaid = Boolean(memStatus && memStatus.order && memStatus.order.paid && !memStatus.verificationPending);
    if (memPaid) {
      initPatch.joinedGroup = true;
      if (memStatus.order.orderId) initPatch.orderId = memStatus.order.orderId;
    } else if (cachedVip && cachedVip.paid) {
      initPatch.joinedGroup = true;
      if (cachedVip.orderId) initPatch.orderId = cachedVip.orderId;
    }
    this.setData(initPatch);
  },

  onShow() {
    if (typeof wx !== "undefined" && typeof wx.hideHomeButton === "function") {
      try { wx.hideHomeButton(); } catch (_) {}
    }
    if (typeof this.getTabBar === "function" && this.getTabBar()) {
      const bar = this.getTabBar();
      if (typeof bar.setData === "function") bar.setData({ selected: 1 });
    }
    const qp = readQuickProfile();
    const cachedCount = peekCachedJoinedCount();
    const cachedVip = peekCachedVip();
    const vText = formatCodeText((community.getVisitorCode && community.getVisitorCode()) || qp.uidCode);
    const patch = {
      displayMode: getDisplayMode(),
      quickLogged: qp.connected,
      wxNick: qp.nick,
      wxContact: qp.contact,
      avatarUrl: qp.avatarUrl || "",
      visitorCodeText: vText,
      nickInitial: qp.nick ? qp.nick.slice(0, 1) : (qp.connected ? "微" : "岳"),
      countdownText: formatPromoCountdown(),
    };
    // Bug-3: 无条件同步本地最新阶梯价与 VIP 状态缓存，并在 VIP 状态变化时绕过 20s 节流立刻强刷云端
    if (cachedCount !== null) {
      Object.assign(patch, buildLadderState(cachedCount));
    }
    let vipChanged = false;
    if (cachedVip && typeof cachedVip.paid === "boolean") {
      if (cachedVip.paid !== this.data.joinedGroup) {
        vipChanged = true;
        patch.joinedGroup = cachedVip.paid;
        if (cachedVip.orderId) patch.orderId = cachedVip.orderId;
      } else if (cachedVip.at && this._lastCloudSyncAt && cachedVip.at > this._lastCloudSyncAt) {
        vipChanged = true;
      }
    }
    this.setData(patch);

    if (this.data.hasDirectPay) {
      const nowMs = Date.now();
      if (!this._lastCloudSyncAt || vipChanged || nowMs - this._lastCloudSyncAt > 20000) {
        this._lastCloudSyncAt = nowMs;
        this.syncIdentityAndStatus();
      }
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

  // 消除串行 ensureLogin -> 丢弃 -> communityStatus 双 RTT，单次请求同时回传身份、资料与实时席位
  syncIdentityAndStatus() {
    return this.refreshGroupState(false);
  },

  applyRemoteProfile(remoteProfile, rawVisitorCode) {
    const vText = formatCodeText(rawVisitorCode || (community.getVisitorCode && community.getVisitorCode())) || this.data.visitorCodeText;
    const cur = readQuickProfile();
    if (!remoteProfile || typeof remoteProfile !== "object") {
      if (vText && vText !== this.data.visitorCodeText) {
        if (cur.connected) {
          writeQuickProfile({
            connected: true,
            nick: cur.nick,
            contact: cur.contact,
            avatarUrl: cur.avatarUrl,
            uidCode: vText,
          });
        }
        this.setData({ visitorCodeText: vText });
      }
      return;
    }
    const rNick = String(remoteProfile.nick || remoteProfile.wxNickname || "").trim();
    const rContact = String(remoteProfile.contact || remoteProfile.wxContact || "").trim();
    const rAvatar = String(remoteProfile.avatar || remoteProfile.avatarUrl || "").trim();
    const hasRemoteData = Boolean(rNick || rContact || rAvatar || remoteProfile.connected);
    if (!hasRemoteData && !cur.connected) {
      if (vText) this.setData({ visitorCodeText: vText });
      return;
    }
    const mergedConnected = Boolean(cur.connected || hasRemoteData);
    const saved = writeQuickProfile({
      connected: mergedConnected,
      nick: cur.nick || rNick,
      contact: cur.contact || rContact,
      avatarUrl: (cur.avatarUrl && cur.avatarUrl.startsWith("data:image/")) ? cur.avatarUrl : (rAvatar || cur.avatarUrl || ""),
      uidCode: vText || "#000000",
    });
    this.setData({
      quickLogged: mergedConnected,
      wxNick: saved.nick,
      wxContact: saved.contact,
      avatarUrl: saved.avatarUrl || "",
      visitorCodeText: vText,
      nickInitial: saved.nick ? saved.nick.slice(0, 1) : (mergedConnected ? "微" : "岳"),
    });
  },

  pushCloudProfile(connected = true) {
    if (!community.saveProfile) return Promise.resolve(null);
    return community.saveProfile({
      connected,
      nick: connected ? this.data.wxNick : "",
      contact: connected ? this.data.wxContact : "",
      avatarUrl: connected ? this.data.avatarUrl : "",
    }).then((res) => {
      const vText = formatCodeText(res && res.visitorCode) || this.data.visitorCodeText;
      if (vText) {
        if (connected) {
          writeQuickProfile({
            connected: true,
            nick: this.data.wxNick,
            contact: this.data.wxContact,
            avatarUrl: this.data.avatarUrl,
            uidCode: vText,
          });
        }
        if (vText !== this.data.visitorCodeText) {
          this.setData({ visitorCodeText: vText });
        }
      }
      return res;
    }).catch(() => null);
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

  refreshGroupState(openAfterPaid = false, attempt = 0) {
    this.setData({ checking: true });
    const req = community.status().then((state) => {
      if (!state) return;
      this._statusResolved = true;
      const paymentEnabled = state.paymentEnabled !== false;
      const consultOnlyMode = !paymentEnabled;
      const jsapiReady = typeof state.jsapiReady === "boolean" ? state.jsapiReady : true;
      const nativeQrReady = Boolean(state.nativeQrReady);
      const joinedRaw = Number(state.joinedCount);
      const validJoined = state.joinedCount !== null && state.joinedCount !== undefined && Number.isInteger(joinedRaw) && joinedRaw >= 0
        ? joinedRaw
        : this.data.joinedCount;
      if (validJoined !== null) saveCachedJoinedCount(validJoined);
      const ladderPatch = buildLadderState(validJoined);
      const rawOrder = state.order || null;
      const isPaid = Boolean(rawOrder && rawOrder.paid && !state.verificationPending);
      try {
        if (typeof wx !== "undefined" && typeof wx.setStorageSync === "function") {
          wx.setStorageSync(VIP_CACHE_KEY, {
            paid: isPaid,
            orderId: isPaid && rawOrder && rawOrder.orderId ? rawOrder.orderId : "",
            at: Date.now(),
          });
        }
      } catch (_) {}
      const expiry = isPaid && rawOrder.fulfillment && rawOrder.fulfillment.endsAt
        ? displayBeijing(rawOrder.fulfillment.endsAt)
        : "";
      const expProg = isPaid
        ? computeExpiryProgress(rawOrder && rawOrder.fulfillment)
        : { remainingDays: null, expiryProgressPct: 100 };
      const checkoutReady = Boolean(
        !consultOnlyMode
          && COMMUNITY.checkoutEnabled
          && COMMUNITY.wechatQrImage
          && (state.checkoutReady || state.jsapiReady || state.nativeQrReady),
      );
      if (state.profile || state.visitorCode) {
        this.applyRemoteProfile(state.profile || null, state.visitorCode);
      }
      this.setData({
        ...ladderPatch,
        paymentEnabled,
        consultOnlyMode,
        checkoutReady,
        jsapiReady,
        nativeQrReady,
        checking: false,
        joinedGroup: isPaid,
        joinedExpiry: expiry,
        remainingDays: expProg.remainingDays,
        expiryProgressPct: expProg.expiryProgressPct,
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

  openProfileSheet() {
    const vText = this.data.visitorCodeText || formatCodeText(community.getVisitorCode && community.getVisitorCode());
    this.setData({
      profileSheetShow: true,
      quickLogging: !this.data.quickLogged,
      visitorCodeText: vText,
      nickFocus: !this.data.wxNick,
      contactFocus: false,
    });
    track("wx_quick_login", { page: "me" });
    if (community.ensureLogin) {
      community.ensureLogin().then((res) => {
        const nextCode = formatCodeText((res && res.visitorCode) || (community.getVisitorCode && community.getVisitorCode())) || this.data.visitorCodeText;
        if (res && res.profile) this.applyRemoteProfile(res.profile, nextCode);
        const saved = writeQuickProfile({
          connected: true,
          nick: this.data.wxNick,
          contact: this.data.wxContact,
          avatarUrl: this.data.avatarUrl,
          uidCode: nextCode || "#000000",
        });
        this.setData({
          quickLogging: false,
          quickLogged: true,
          visitorCodeText: nextCode,
          nickInitial: saved.nick ? saved.nick.slice(0, 1) : "微",
        });
      }).catch(() => {
        this.setData({ quickLogging: false, quickLogged: true });
      });
    } else {
      this.setData({ quickLogging: false, quickLogged: true });
    }
  },

  onQuickWxLogin() {
    this.openProfileSheet();
  },

  closeProfileSheet() {
    this.setData({
      profileSheetShow: false,
      nickFocus: false,
      contactFocus: false,
      inputActive: false,
    });
  },

  // 1:1 问岳头像压缩同步：wx.compressImage(quality:50, compressedWidth:96) -> <=22KB data:image/jpeg;base64,... -> Upstash Redis
  onChooseAvatar(e) {
    const url = (e && e.detail && e.detail.avatarUrl) || "";
    if (!url) return;
    const finishAvatar = (finalAvatar) => {
      const vText = this.data.visitorCodeText || formatCodeText(community.getVisitorCode && community.getVisitorCode());
      const saved = writeQuickProfile({
        connected: true,
        nick: this.data.wxNick,
        contact: this.data.wxContact,
        avatarUrl: finalAvatar,
        uidCode: vText || "#000000",
      });
      this.setData({
        quickLogged: true,
        avatarUrl: saved.avatarUrl,
        profileSheetShow: this.data.profileSheetShow || !saved.nick,
        nickFocus: !saved.nick,
        nickInitial: saved.nick ? saved.nick.slice(0, 1) : "微",
      });
      this.pushCloudProfile(true);
      if (typeof wx !== "undefined" && typeof wx.showToast === "function") {
        wx.showToast({ title: saved.nick ? "微信头像已同步" : "请继续点选微信昵称", icon: "none" });
      }
    };

    if (
      typeof wx !== "undefined"
      && wx
      && typeof wx.compressImage === "function"
      && typeof wx.getFileSystemManager === "function"
      && url.indexOf("data:image/") !== 0
    ) {
      wx.compressImage({
        src: url,
        quality: 50,
        compressedWidth: 96,
        success: (res) => {
          try {
            const b64 = wx.getFileSystemManager().readFileSync((res && res.tempFilePath) || url, "base64");
            if (b64 && b64.length <= 22000) {
              finishAvatar(`data:image/jpeg;base64,${b64}`);
              return;
            }
          } catch (_) {}
          finishAvatar(url);
        },
        fail: () => finishAvatar(url),
      });
      return;
    }
    finishAvatar(url);
  },

  onNickInput(e) {
    const val = (e && e.detail && e.detail.value) || "";
    this.setData({ wxNick: val });
  },

  onNickChange(e) {
    const val = String((e && e.detail && e.detail.value) || "").trim();
    if (!val) return;
    const vText = this.data.visitorCodeText || formatCodeText(community.getVisitorCode && community.getVisitorCode());
    const saved = writeQuickProfile({
      connected: true,
      nick: val,
      contact: this.data.wxContact,
      avatarUrl: this.data.avatarUrl,
      uidCode: vText || "#000000",
    });
    this.setData({
      quickLogged: true,
      wxNick: saved.nick,
      nickInitial: saved.nick.slice(0, 1),
      nickFocus: false,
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

  onContactInput(e) {
    const val = (e && e.detail && e.detail.value) || "";
    this.setData({ wxContact: val });
  },

  onContactBlur(e) {
    const val = e && e.detail && typeof e.detail.value === "string" ? e.detail.value.trim() : this.data.wxContact;
    this.setData({ inputActive: false, contactFocus: false });
    if (val !== undefined) {
      const vText = this.data.visitorCodeText || formatCodeText(community.getVisitorCode && community.getVisitorCode());
      writeQuickProfile({
        connected: true,
        nick: this.data.wxNick,
        contact: val,
        avatarUrl: this.data.avatarUrl,
        uidCode: vText || "#000000",
      });
    }
  },

  saveProfileSheet() {
    if (this._savingProfile) return;
    this._savingProfile = true;
    const vText = this.data.visitorCodeText || formatCodeText(community.getVisitorCode && community.getVisitorCode());
    const saved = writeQuickProfile({
      connected: true,
      nick: this.data.wxNick,
      contact: this.data.wxContact,
      avatarUrl: this.data.avatarUrl,
      uidCode: vText || "#000000",
    });
    this.setData({
      quickLogged: true,
      wxNick: saved.nick,
      wxContact: saved.contact,
      nickInitial: saved.nick ? saved.nick.slice(0, 1) : "微",
      profileSheetShow: false,
      nickFocus: false,
      contactFocus: false,
      inputActive: false,
    });
    Promise.resolve(this.pushCloudProfile(true)).finally(() => {
      this._savingProfile = false;
    });
    if (typeof wx !== "undefined" && typeof wx.showToast === "function") {
      wx.showToast({ title: "资料已同步", icon: "success" });
    }
  },

  logoutProfile() {
    writeQuickProfile({ connected: false, nick: "", contact: "", avatarUrl: "", uidCode: "" });
    this.pushCloudProfile(false);
    this.setData({
      quickLogged: false,
      profileSheetShow: false,
      nickFocus: false,
      contactFocus: false,
      inputActive: false,
      wxNick: "",
      wxContact: "",
      avatarUrl: "",
      nickInitial: "岳",
    });
    if (typeof wx !== "undefined" && typeof wx.showToast === "function") {
      wx.showToast({ title: "已退出登录", icon: "none" });
    }
  },

  async confirmSeatIfChanged(hadSeatBefore, priceBefore) {
    if (hadSeatBefore && this.data.priceCny === priceBefore) return true;
    if (typeof wx === "undefined" || typeof wx.showModal !== "function") return true;
    return new Promise((resolve) => {
      wx.showModal({
        title: "确认当前席位年费",
        content: `实时核对当前为第 ${this.data.seatNumber} 位创始席位，实付年费 ¥${this.data.priceCny}/年（下一席立涨至 ¥${this.data.nextPriceCny}），确认继续微信支付？`,
        confirmText: "确认支付",
        cancelText: "暂不支付",
        success: (res) => resolve(Boolean(res && res.confirm)),
        fail: () => resolve(false),
      });
    });
  },

  async buyDirect() {
    if (this._payLock || this.data.paying) return;
    if (this.data.joinedGroup) {
      this.openPaidQr();
      return;
    }
    if (this.data.consultOnlyMode) {
      this.openConsultQrModal();
      return;
    }
    this._payLock = true;
    try {
      const hadSeatBefore = Boolean(this.data.seatReady && this.data.joinedCount !== null);
      const priceBefore = this.data.priceCny;
      if (!this._statusResolved || !hadSeatBefore || this.data.checking) {
        const canLoad = typeof wx !== "undefined" && typeof wx.showLoading === "function";
        if (canLoad) wx.showLoading({ title: "正在核对实时席位", mask: true });
        try {
          await (this._statusPromise || this.refreshGroupState(false));
        } finally {
          if (canLoad && typeof wx.hideLoading === "function") {
            try { wx.hideLoading(); } catch (_) {}
          }
        }
      }
      if (this.data.joinedGroup) {
        this.openPaidQr();
        return;
      }
      if (this.data.consultOnlyMode) {
        this.openConsultQrModal();
        return;
      }
      if (!this.data.seatReady || this.data.joinedCount === null) {
        if (typeof wx !== "undefined" && typeof wx.showToast === "function") {
          wx.showToast({ title: "网络同步中，请稍后再试", icon: "none" });
        }
        return;
      }
      const confirmedSeat = await this.confirmSeatIfChanged(hadSeatBefore, priceBefore);
      if (!confirmedSeat) return;

      track("pay_click", {
        page: "me",
        price: this.data.priceCny,
        seat: this.data.seatNumber,
      });

      // Bug-1: JSAPI 暂不可用但官方扫码直付就绪时，直接静默跳转官方扫码页，杜绝报错弹窗
      if (!this.data.jsapiReady && this.data.nativeQrReady) {
        openPage("/pages/qr-pay/index?entry=me_annual");
        return;
      }

      this.setData({ paying: true });
      try {
        const res = await community.startMembershipPayment({
          entry: "me_annual",
          termsVersion: COMMUNITY.termsVersion,
          wxNickname: this.data.wxNick,
          wxContact: this.data.wxContact,
          consultWechat: this.data.consultWechat,
          onSuccess: async (orderId, confirmed) => {
            if (confirmed) {
              this.setData({ joinedGroup: true, orderId: orderId || this.data.orderId, showQr: true });
            }
            await this.refreshGroupState(!confirmed);
          },
        });
        if (!res || !res.ok) {
          track("pay_cancel", {
            reason: res && res.cancelled ? "user_cancel" : (res && res.channelDown ? "channel_unavailable" : (res && res.iosBlocked ? "ios_blocked" : "pay_error")),
            ios: Boolean(res && res.iosBlocked),
            message: String((res && res.message) || "").slice(0, 80),
          });
        }
      } finally {
        this.setData({ paying: false });
      }
    } finally {
      this._payLock = false;
    }
  },

  openQrPay() {
    openPage("/pages/qr-pay/index?entry=me_alt");
  },

  openRedeemOnly() {
    openPage("/pages/qr-pay/index?entry=me_redeem&mode=redeem");
  },

  openPaidQr() {
    if (!this.data.joinedGroup || !this.data.qrReady) return;
    this.setData({ showQr: true });
  },

  closePaidQr() {
    this.setData({ showQr: false, showConsultQr: false });
  },

  openConsultQrModal() {
    if (this.data.qrReady) {
      this.setData({
        showConsultQr: true,
        consultQrRemark: "望岳交流",
        consultQrHint: "进群交流 · 1v1 答疑 · 深圳线下见面",
      });
      track("offer_qr_open", { id: "paid-group", from: "me_free" });
      return;
    }
    this.copyConsultWechat(false);
  },

  openFullProcessQrModal() {
    const fp = this.data.fullProcessTier || COMMUNITY.fullProcessTier || {};
    const remark = fp.consultRemark || "望岳全流程";
    if (this.data.qrReady) {
      this.setData({
        showConsultQr: true,
        consultQrRemark: remark,
        consultQrHint: "预约家族全流程 1v1 陪跑 · 深圳线下见面",
      });
      track("offer_qr_open", { id: "paid-group", from: "me_full_process" });
      return;
    }
    this.copyConsultWechat(false, `已复制微信号，添加请备注「${remark}」`);
  },

  keepPaidQrOpen() {},

  copyConsultWechat(fromModal = false, customToast = "") {
    const silentFallback = fromModal === true;
    const toastTitle = typeof customToast === "string" && customToast ? customToast : "已复制岳老师微信号";
    if (!this.data.consultWechat || typeof wx === "undefined" || typeof wx.setClipboardData !== "function") {
      if (!silentFallback) openPage("/pages/community/index");
      return;
    }
    wx.setClipboardData({
      data: this.data.consultWechat,
      success: () => {
        this.setData({ copiedWechat: true });
        track("service_copy", { id: "paid-group", from: "me" });
        if (typeof wx.showToast === "function") {
          wx.showToast({ title: toastTitle, icon: "none" });
        }
      },
    });
  },

  openTerms() {
    openPage("/pages/community-terms/index");
  },

  openCommunityDetail() {
    openPage("/pages/community/index");
  },

  openFullProcessDetail() {
    openPage("/pages/community/index?tier=full");
  },

  openPerkEntry(e) {
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {};
    if (ds.kind === "club" && this.data.joinedGroup && this.data.qrReady) {
      this.openPaidQr();
      return;
    }
    if (ds.url) openPage(ds.url);
  },

  openLegal() {
    openPage("/pages/legal/index");
  },

  goHomeTab() {
    goHome();
  },

  onShareAppMessage() {
    return { title: "望岳投资｜个人中心 · 进群交流与线下见面", path: "/pages/index/index" };
  },
});
