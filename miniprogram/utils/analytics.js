/**
 * 轻量漏斗埋点。优先走微信自定义分析 reportEvent，并异步批量同步匿名脱敏指标至经营看板；不可用时静默跳过。
 * 不上传完整备注、金额或其他敏感字段。
 */
const runtime = require("../config/runtime");

const ALLOWED = new Set([
  "home_open",
  "today_expand",
  "section_open",
  "detail_open",
  "pay_click",
  "pay_ok",
  "payment_submitted",
  "pay_cancel",
  "workspace_save",
  "workspace_open",
  "workspace_ack_changes",
  "workspace_event_mark",
  "workspace_settings",
  "workspace_export",
  "member_open",
  "list_open",
  "migrate_local",
  "share_tap",
  "change_center_open",
  "change_item_open",
  "change_acknowledge",
  "snapshot_preview",
  "snapshot_create",
  "snapshot_open",
  "snapshot_compare",
  "review_task_create",
  "review_task_complete",
  "review_task_snooze",
  "review_task_delete",
  "member_value_view",
  "member_purchase_from_snapshot",
  "member_purchase_from_change_center",
  "subscription_reminder_request",
  "subscription_reminder_authorized",
  "subscription_reminder_denied",
  "add_holding",
  "holding_detail_open",
  "holding_delete",
  "return_visit",
  "daily_card_copy",
  "wx_quick_login",
  "news_source_copy",
  "list_group_switch",
  "service_copy",
  // 栏目页和详情页里的切换动作：早就在页面里调用，但漏登记，一直被静默丢弃（2026-10 补上）。
  "section_tab",
  "section_answer",
  "section_hk_exit_select",
  "section_guru_institution_select",
  "detail_module_switch",
  // 2026-10 二级页与交流群页的使用埋点（首页服务格、研究页底部入口进了哪一页）。
  "path_open",
  "guide_open",
  "guide_link_copy",
  "offer_qr_open",
  "community_open",
  "market_tab_open",
  "tools_tab_open",
  "mine_tab_open",
  "calendar_open",
  "knowledge_open",
  "mode_switch",
  "tool_lab_open",
  "portfolio_edit",
  // 2026-12 经营看板匿名统计：热搜词、无结果缺口、阶梯席位同步、页面停留。
  "search_submit",
  "search_miss",
  "ladder_status_sync",
  "page_dwell",
  // 组件加载仅用于排错，不代表广告收入或最终结算。
  "ad_load",
  "ad_error",
]);

const VISIT_KEY = "aurum_last_home_visit_day";
const ANON_KEY = "aurum_anon_id_v1";
const PROFILE_KEY = "aurum_wx_quick_profile_v1";
const STAR_KEY = "aurum_quick_stars_v1";

let cachedAnonId = "";
let sessionId = "";
let cachedOs = "";
let launchContext = { scene: 0, ch: "", refFrom: "" };
let currentRoute = "pages/index/index";
let pendingQueue = [];
let flushTimer = null;
let pageHooksInstalled = false;

function hasWxStorage() {
  return typeof wx !== "undefined" && wx && typeof wx.getStorageSync === "function";
}

function getTrackUrl() {
  if (runtime && runtime.trackUrl) return String(runtime.trackUrl);
  if (runtime && runtime.snapshotCdnUrl) {
    return String(runtime.snapshotCdnUrl).replace(/\/aurum\/[^?]*$/, "/api/track?app=wangyue");
  }
  return "";
}

function hasWxRequest() {
  return Boolean(
    getTrackUrl() &&
    typeof wx !== "undefined" &&
    wx &&
    typeof wx.request === "function"
  );
}

function randomHex(len = 12) {
  let out = "";
  for (let i = 0; i < len; i += 1) {
    out += Math.floor(Math.random() * 16).toString(16);
  }
  return out;
}

function getAnonId() {
  if (cachedAnonId) return cachedAnonId;
  try {
    if (hasWxStorage()) {
      const saved = String(wx.getStorageSync(ANON_KEY) || "").trim();
      if (saved && saved.startsWith("au_")) {
        cachedAnonId = saved;
        return cachedAnonId;
      }
      const created = `au_${Date.now().toString(36)}_${randomHex(8)}`;
      if (typeof wx.setStorageSync === "function") {
        wx.setStorageSync(ANON_KEY, created);
      }
      cachedAnonId = created;
      return cachedAnonId;
    }
  } catch (_) {}
  cachedAnonId = `au_${Date.now().toString(36)}_${randomHex(8)}`;
  return cachedAnonId;
}

function getSessionId() {
  if (!sessionId) {
    sessionId = `aus_${Date.now().toString(36)}_${randomHex(6)}`;
  }
  return sessionId;
}

function getDeviceOs() {
  if (cachedOs) return cachedOs;
  try {
    if (typeof wx !== "undefined" && wx) {
      const info = typeof wx.getDeviceInfo === "function"
        ? wx.getDeviceInfo()
        : (typeof wx.getSystemInfoSync === "function" ? wx.getSystemInfoSync() : null);
      const raw = String((info && (info.platform || info.system)) || "").toLowerCase();
      if (raw.includes("ios") || raw.includes("iphone") || raw.includes("ipad")) cachedOs = "ios";
      else if (raw.includes("android")) cachedOs = "android";
      else if (raw.includes("mac") || raw.includes("win") || raw.includes("devtools")) cachedOs = "desktop";
      else cachedOs = "other";
    }
  } catch (_) {
    cachedOs = "other";
  }
  return cachedOs || "other";
}

function readLocalProfileMeta() {
  const out = {};
  try {
    if (!hasWxStorage()) return out;
    const rawProf = wx.getStorageSync(PROFILE_KEY);
    const prof = typeof rawProf === "string" && rawProf ? JSON.parse(rawProf) : rawProf;
    if (prof && prof.nick) out.nick = String(prof.nick).trim().slice(0, 16);
    const rawStars = wx.getStorageSync(STAR_KEY);
    const stars = typeof rawStars === "string" && rawStars ? JSON.parse(rawStars) : rawStars;
    if (Array.isArray(stars) && stars.length > 0) {
      out.favCount = stars.length;
      out.favNames = stars
        .slice(0, 5)
        .map((s) => String((s && (s.name || s.id)) || "").trim())
        .filter(Boolean)
        .join("、")
        .slice(0, 48);
    }
  } catch (_) {}
  return out;
}

function setLaunch(options = {}) {
  try {
    if (!options || typeof options !== "object") return;
    if (options.scene) launchContext.scene = Number(options.scene) || 0;
    if (options.path) currentRoute = String(options.path).replace(/^\/+/, "");
    const q = options.query || {};
    if (q.ch) launchContext.ch = String(q.ch).trim().slice(0, 36);
    if (q.f) {
      const f = String(q.f).trim().slice(0, 20);
      const myTail = getAnonId().slice(-8);
      if (f && f !== myTail) launchContext.refFrom = f;
    }
  } catch (_) {}
}

function decorateSharePath(rawPath) {
  const base = String(rawPath || "/pages/index/index");
  const tail = getAnonId().slice(-8);
  if (!tail || /[?&]f=/.test(base)) return base;
  return `${base}${base.includes("?") ? "&" : "?"}f=${encodeURIComponent(tail)}`;
}

function flushRemoteQueue() {
  if (flushTimer && typeof clearTimeout === "function") {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (!pendingQueue.length || !hasWxRequest()) {
    pendingQueue = [];
    return;
  }
  const batch = pendingQueue.splice(0, 20);
  const url = getTrackUrl();
  if (!url) return;
  try {
    wx.request({
      url,
      method: "POST",
      header: { "content-type": "application/json" },
      data: { events: batch },
      timeout: 4500,
      fail() {},
    });
  } catch (_) {}
}

function enqueueRemoteEvent(item, immediate = false) {
  if (!hasWxRequest()) return;
  pendingQueue.push(item);
  if (pendingQueue.length > 40) pendingQueue = pendingQueue.slice(-40);
  if (immediate || pendingQueue.length >= 8 || typeof setTimeout !== "function") {
    flushRemoteQueue();
    return;
  }
  if (!flushTimer) {
    flushTimer = setTimeout(() => {
      flushTimer = null;
      flushRemoteQueue();
    }, 600);
  }
}

function inferPageFromEvent(name, safe) {
  if (name === "home_open" || name === "return_visit") return "pages/index/index";
  if (name === "section_open" || name.startsWith("section_")) {
    return safe.market ? `pages/section/index?market=${safe.market}` : "pages/section/index";
  }
  if (name === "detail_open" || name === "detail_module_switch") {
    return safe.market ? `pages/detail/index?market=${safe.market}` : "pages/detail/index";
  }
  if (name === "guide_open" || name === "guide_link_copy") {
    return safe.topic ? `pages/guide/index?topic=${safe.topic}` : "pages/guide/index";
  }
  if (name === "community_open" || name === "ladder_status_sync" || name === "pay_click" || name === "pay_ok" || name === "pay_cancel") {
    return "pages/community/index";
  }
  if (name === "wx_quick_login") return "pages/me/index";
  return currentRoute || "pages/index/index";
}

function mapTrackType(name) {
  if (name === "pay_ok") return "convert";
  if (name === "pay_cancel") return "cancel";
  if (name === "page_dwell") return "dwell";
  if (name === "search_submit" || name === "search_miss") return "search";
  if (
    name === "home_open" ||
    name === "section_open" ||
    name === "detail_open" ||
    name === "guide_open" ||
    name === "community_open" ||
    name === "list_open" ||
    name === "member_open" ||
    name === "workspace_open"
  ) {
    return "view";
  }
  return "click";
}

function installPageHooks() {
  if (pageHooksInstalled || typeof Page !== "function") return;
  pageHooksInstalled = true;
  const rawPage = Page;
  // eslint-disable-next-line no-global-assign
  Page = function wrappedAurumPage(config) {
    if (!config || typeof config !== "object") return rawPage(config);
    const origOnLoad = config.onLoad;
    const origOnShow = config.onShow;
    const origOnHide = config.onHide;
    const origOnUnload = config.onUnload;
    const origShare = config.onShareAppMessage;

    config.onLoad = function hookedOnLoad(options) {
      if (this && this.route) currentRoute = String(this.route).replace(/^\/+/, "");
      if (options && (options.ch || options.f)) {
        setLaunch({ path: currentRoute, query: options });
      }
      if (typeof origOnLoad === "function") return origOnLoad.call(this, options);
      return undefined;
    };

    config.onShow = function hookedOnShow() {
      if (this && this.route) currentRoute = String(this.route).replace(/^\/+/, "");
      this.__auEnterAt = Date.now();
      if (typeof origOnShow === "function") return origOnShow.call(this);
      return undefined;
    };

    const recordLeave = function recordPageLeave() {
      const enterAt = Number(this && this.__auEnterAt);
      if (this) this.__auEnterAt = 0;
      if (!enterAt || !hasWxRequest()) return;
      const durMs = Date.now() - enterAt;
      if (durMs >= 2000 && durMs <= 30 * 60 * 1000) {
        const route = (this && this.route ? String(this.route) : currentRoute).replace(/^\/+/, "");
        enqueueRemoteEvent({
          type: "dwell",
          page: route || "pages/index/index",
          durationMs: durMs,
          timestamp: Date.now(),
          anonymousId: getAnonId(),
          sessionId: getSessionId(),
          meta: {
            app: "wangyue",
            event: "page_dwell",
            dwellSec: Math.round(durMs / 1000),
            os: getDeviceOs(),
          },
        });
      }
      flushRemoteQueue();
    };

    config.onHide = function hookedOnHide() {
      recordLeave.call(this);
      if (typeof origOnHide === "function") return origOnHide.call(this);
      return undefined;
    };

    config.onUnload = function hookedOnUnload() {
      recordLeave.call(this);
      if (typeof origOnUnload === "function") return origOnUnload.call(this);
      return undefined;
    };

    if (typeof origShare === "function") {
      config.onShareAppMessage = function hookedShare(opts) {
        const res = origShare.call(this, opts) || {};
        if (res && res.path) {
          res.path = decorateSharePath(res.path);
        }
        return res;
      };
    }

    return rawPage(config);
  };
}

function beijingDayKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const pick = (type) => parts.find((part) => part.type === type)?.value || "00";
  return `${pick("year")}-${pick("month")}-${pick("day")}`;
}

/** 记录首页打开；若相对上次打开跨了北京时间自然日，额外报次日回访。 */
function trackHomeVisit() {
  track("home_open");
  try {
    const today = beijingDayKey();
    const previous = String(wx.getStorageSync(VISIT_KEY) || "");
    if (previous && previous !== today) track("return_visit", { gap: "day" });
    wx.setStorageSync(VISIT_KEY, today);
  } catch (error) {
    // 回访埋点失败不影响主流程。
  }
}

function track(event, payload = {}) {
  const name = String(event || "");
  if (!ALLOWED.has(name)) return;
  const safe = {};
  Object.keys(payload || {}).forEach((key) => {
    if (/note|remark|amount|openid|password|token/i.test(key)) return;
    const value = payload[key];
    if (value == null) return;
    if (typeof value === "string") safe[key] = value.slice(0, 40);
    else if (typeof value === "number" || typeof value === "boolean") safe[key] = value;
  });
  try {
    if (typeof wx !== "undefined" && wx) {
      if (typeof wx.reportEvent === "function") {
        wx.reportEvent(name, safe);
      } else if (typeof wx.reportAnalytics === "function") {
        wx.reportAnalytics(name, safe);
      }
    }
  } catch (error) {
    // 埋点失败不影响主流程。
  }

  try {
    if (!hasWxRequest()) return;
    const profileMeta = readLocalProfileMeta();
    const page = inferPageFromEvent(name, safe);
    const itemKey = safe.market && safe.id ? `${safe.market}:${safe.id}` : "";
    const immediate =
      name === "pay_click" ||
      name === "pay_ok" ||
      name === "pay_cancel" ||
      name === "service_copy" ||
      name === "ladder_status_sync";

    enqueueRemoteEvent(
      {
        type: mapTrackType(name),
        page,
        ...(itemKey ? { communityId: itemKey } : {}),
        ...(safe.q ? { query: String(safe.q) } : {}),
        timestamp: Date.now(),
        anonymousId: getAnonId(),
        sessionId: getSessionId(),
        referrerSource: launchContext.refFrom
          ? "social"
          : launchContext.ch
            ? "external"
            : "direct",
        meta: {
          app: "wangyue",
          event: name,
          os: getDeviceOs(),
          ...(launchContext.scene ? { scene: launchContext.scene } : {}),
          ...(launchContext.ch ? { ch: launchContext.ch } : {}),
          ...(launchContext.refFrom ? { refFrom: launchContext.refFrom } : {}),
          ...profileMeta,
          ...safe,
        },
      },
      immediate,
    );
  } catch (_) {}
}

module.exports = { track, trackHomeVisit, setLaunch, installPageHooks };
