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
  "section_tab",
  "section_answer",
  "section_hk_exit_select",
  "section_guru_institution_select",
  "detail_module_switch",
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
  "search_submit",
  "search_miss",
  "ladder_status_sync",
  "page_enter",
  "page_dwell",
  "ad_load",
  "ad_error",
  "au_perf",
]);

const VISIT_KEY = "aurum_last_home_visit_day";
const ANON_KEY = "aurum_anon_id_v1";
const PROFILE_KEY = "aurum_wx_quick_profile_v1";
const STAR_KEY = "aurum_quick_stars_v1";
const JOURNEY_KEY = "aurum_journey_v1";

let cachedAnonId = "";
let sessionId = "";
let cachedOs = "";
let journeyCache = null;
let cachedProfileMeta = null;
let cachedProfileMetaAt = 0;
let cachedLastVisitDay = "";
const PROFILE_META_TTL_MS = 30 * 1000;
let launchContext = { scene: 0, ch: "", refFrom: "" };
let currentRoute = "pages/index/index";
let lastManualViewAt = 0;
let autoEnterTimer = null;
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

function persistStorageAsync(key, data) {
  try {
    if (typeof wx === "undefined" || !wx) return;
    if (typeof wx.setStorage === "function") {
      wx.setStorage({ key, data, fail() {} });
    } else if (typeof wx.setStorageSync === "function") {
      wx.setStorageSync(key, data);
    }
  } catch (_) {}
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
      persistStorageAsync(ANON_KEY, created);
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

function readJourney(now = Date.now()) {
  if (!journeyCache) {
    try {
      const raw = hasWxStorage() ? wx.getStorageSync(JOURNEY_KEY) : null;
      const parsed = typeof raw === "string" && raw ? JSON.parse(raw) : raw;
      if (parsed && typeof parsed === "object") {
        journeyCache = {
          lastMod: String(parsed.lastMod || ""),
          lastAsset: String(parsed.lastAsset || ""),
          lastTitle: String(parsed.lastTitle || ""),
          v: parsed.v && typeof parsed.v === "object" ? { ...parsed.v } : {},
        };
      }
    } catch (_) {}
    if (!journeyCache) {
      journeyCache = { lastMod: "", lastAsset: "", lastTitle: "", v: {} };
    }
  }
  let changed = false;
  Object.keys(journeyCache.v || {}).forEach((k) => {
    if (!(journeyCache.v[k] > 0) || now - journeyCache.v[k] > 7 * 86400 * 1000) {
      delete journeyCache.v[k];
      changed = true;
    }
  });
  if (changed && hasWxStorage()) {
    persistStorageAsync(JOURNEY_KEY, journeyCache);
  }
  return journeyCache;
}

function inferResearchMod(name, page, safe) {
  const m = String((safe && safe.market) || "");
  const p = String(page || "");
  const topic = String((safe && safe.topic) || "");
  if (name === "section_open" || name.startsWith("section_") || name === "list_open" || p.includes("pages/section")) {
    const mk = m || ((p.match(/market=([a-z]+)/) || [])[1] || "");
    if (mk === "hk" || mk === "us" || mk === "a" || mk === "gold" || mk === "guru") return `sec_${mk}`;
  }
  if (name === "detail_open" || p.includes("pages/detail")) {
    if (m === "hk" || m === "us" || m === "a" || m === "gold" || m === "guru") return `sec_${m}`;
    return "detail";
  }
  if (name === "guide_open" || p.includes("pages/guide")) {
    const t = topic || ((p.match(/topic=([a-z-]+)/) || [])[1] || "");
    if (t === "hk-open") return "guide_hk";
    if (t === "us-start" || t === "accounts") return "guide_us";
    if (t === "a-open") return "guide_a";
    return "guide_info";
  }
  if (name === "workspace_open" || p.includes("pages/workspace")) return "me_workspace";
  return "";
}

function recordJourney(name, page, safe) {
  const now = Date.now();
  const mod = inferResearchMod(name, page, safe);
  const itemKey = safe && safe.market && safe.id ? `${safe.market}:${safe.id}` : "";
  const title = safe && safe.title ? String(safe.title).trim().slice(0, 24) : "";
  if (!mod && !itemKey) return;
  const j = readJourney(now);
  let changed = false;
  if (mod) {
    const prevAt = Number(j.v[mod]) || 0;
    if (j.lastMod !== mod || now - prevAt > 60_000) changed = true;
    j.lastMod = mod;
    j.v[mod] = now;
  }
  if (itemKey && j.lastAsset !== itemKey) {
    j.lastAsset = itemKey;
    changed = true;
  }
  if (title && j.lastTitle !== title) {
    j.lastTitle = title;
    changed = true;
  }
  if (changed && hasWxStorage()) {
    persistStorageAsync(JOURNEY_KEY, j);
  }
}

function invalidateProfileMetaCache() {
  cachedProfileMeta = null;
  cachedProfileMetaAt = 0;
}

function readLocalProfileMeta() {
  const now = Date.now();
  if (cachedProfileMeta && now - cachedProfileMetaAt < PROFILE_META_TTL_MS) {
    return cachedProfileMeta;
  }
  const out = {};
  try {
    if (!hasWxStorage()) return out;
    const rawProf = wx.getStorageSync(PROFILE_KEY);
    const prof = typeof rawProf === "string" && rawProf ? JSON.parse(rawProf) : rawProf;
    if (prof && prof.nick) out.nick = String(prof.nick).trim().slice(0, 16);
    if (prof && prof.contact) out.contact = String(prof.contact).trim().slice(0, 24);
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
  cachedProfileMeta = out;
  cachedProfileMetaAt = now;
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
    name === "page_enter" ||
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

function buildRouteWithOptions(route, options) {
  const clean = String(route || "pages/index/index").replace(/^\/+/, "");
  if (!options || typeof options !== "object") return clean;
  const pairs = [];
  ["market", "topic", "id", "group"].forEach((k) => {
    if (options[k]) pairs.push(`${k}=${encodeURIComponent(String(options[k]).slice(0, 24))}`);
  });
  return pairs.length > 0 ? `${clean}?${pairs.join("&")}` : clean;
}


let perfObsReady = false;
let appLaunchMs = 0;
let currentNetType = "";
const wxPerfByBaseRoute = {};
const CONTENT_READY_KEYS = [
  "heroPoints",
  "cards",
  "items",
  "rows",
  "detail",
  "goldCard",
  "list",
  "sections",
  "plans",
  "holdings",
  "digest",
  "institutions",
];

function cleanBaseRoute(p) {
  return String(p || "").replace(/^\/+/, "").split("?")[0];
}

function initPerfObserverOnce() {
  if (perfObsReady) return;
  perfObsReady = true;
  try {
    if (typeof wx !== "undefined" && wx && typeof wx.getPerformance === "function") {
      const pf = wx.getPerformance();
      if (pf && typeof pf.createObserver === "function") {
        pf.createObserver((entryList) => {
          const entries = (entryList && typeof entryList.getEntries === "function" && entryList.getEntries()) || [];
          for (let i = 0; i < entries.length; i += 1) {
            const e = entries[i];
            const d = Math.round(Number(e && e.duration) || 0);
            const k = cleanBaseRoute(e && e.path);
            if (e && e.name === "appLaunch" && d > 0) {
              appLaunchMs = d;
            } else if (k && e && (e.name === "route" || e.name === "firstRender") && d >= 0) {
              const slot = wxPerfByBaseRoute[k] || (wxPerfByBaseRoute[k] = {});
              slot[e.name === "route" ? "rt" : "fr"] = d;
            }
          }
        }).observe({ entryTypes: ["navigation", "render"] });
      }
    }
  } catch (_) {}
  try {
    if (typeof wx !== "undefined" && wx) {
      if (typeof wx.getNetworkType === "function") {
        wx.getNetworkType({
          success(res) {
            if (res && res.networkType) currentNetType = String(res.networkType);
          },
        });
      }
      if (typeof wx.onNetworkStatusChange === "function") {
        wx.onNetworkStatusChange((res) => {
          if (res && res.networkType) currentNetType = String(res.networkType);
        });
      }
    }
  } catch (_) {}
}

function checkPerfPatchReady(st, patch) {
  if (!patch || typeof patch !== "object") return 0;
  if (patch.loadError === true || patch.loadFailed === true) return 2;
  if (patch.loading === true) {
    st.waiting = true;
    return 0;
  }
  if (patch.loading === false && st.waiting) return 1;
  for (let i = 0; i < CONTENT_READY_KEYS.length; i += 1) {
    const v = patch[CONTENT_READY_KEYS[i]];
    if (v && typeof v === "object" && (Array.isArray(v) ? v.length > 0 : Object.keys(v).length > 0)) {
      return 1;
    }
  }
  return 0;
}

function flushPagePerfSample(st) {
  if (!st || st.sent || !st.fullRoute || st.r === null) return;
  st.sent = true;
  if (st.timer && typeof clearTimeout === "function") {
    clearTimeout(st.timer);
    st.timer = null;
  }
  if (!hasWxRequest()) return;
  const slot = wxPerfByBaseRoute[st.baseRoute] || {};
  delete wxPerfByBaseRoute[st.baseRoute];
  const meta = {
    app: "wangyue",
    event: "au_perf",
    r: st.r,
    os: getDeviceOs(),
  };
  if (st.left) meta.left = st.left;
  if (slot.rt) meta.rt = slot.rt;
  if (slot.fr) meta.fr = slot.fr;
  if (appLaunchMs > 0) {
    meta.launch = appLaunchMs;
    appLaunchMs = 0;
  }
  if (currentNetType) meta.net = currentNetType;
  enqueueRemoteEvent({
    type: "perf",
    page: st.fullRoute,
    timestamp: Date.now(),
    anonymousId: getAnonId(),
    sessionId: getSessionId(),
    meta,
  });
}

function installPageHooks() {
  if (pageHooksInstalled || typeof Page !== "function") return;
  pageHooksInstalled = true;
  const rawPage = Page;
  // eslint-disable-next-line no-global-assign
  Page = function wrappedAurumPage(config) {
    if (!config || typeof config !== "object") return rawPage(config);
    const origOnLoad = config.onLoad;
    const origOnReady = config.onReady;
    const origOnShow = config.onShow;
    const origOnHide = config.onHide;
    const origOnUnload = config.onUnload;
    const origShare = config.onShareAppMessage;

    config.onLoad = function hookedOnLoad(options) {
      initPerfObserverOnce();
      const baseRoute = this && this.route ? String(this.route).replace(/^\/+/, "") : "";
      const fullRoute = buildRouteWithOptions(baseRoute, options);
      if (this) {
        this.__auFullRoute = fullRoute;
        const perfSt = {
          t0: Date.now(),
          baseRoute: cleanBaseRoute(baseRoute),
          fullRoute: fullRoute || baseRoute || "pages/index/index",
          waiting: Boolean(this.data && this.data.loading === true),
          r: null,
          left: 0,
          sent: false,
          timer: null,
        };
        this.__auPerf = perfSt;
        const rawSetData = this.setData;
        if (typeof rawSetData === "function" && !this.__auPerfSetDataWrapped) {
          Object.defineProperty(this, "__auPerfSetDataWrapped", { value: true, enumerable: false });
          this.setData = function perfTrackedSetData(patch, cb) {
            if (perfSt.r === null) {
              const code = checkPerfPatchReady(perfSt, patch);
              if (code > 0) {
                perfSt.r = code === 1 ? Math.max(1, Date.now() - perfSt.t0) : -3;
                if (perfSt.timer && typeof clearTimeout === "function") clearTimeout(perfSt.timer);
                if (typeof setTimeout === "function") {
                  perfSt.timer = setTimeout(() => flushPagePerfSample(perfSt), 1200);
                } else {
                  flushPagePerfSample(perfSt);
                }
              }
            }
            return rawSetData.call(this, patch, cb);
          };
        }
        if (typeof setTimeout === "function") {
          perfSt.timer = setTimeout(() => {
            if (perfSt.r === null && perfSt.waiting) {
              perfSt.r = -1;
              flushPagePerfSample(perfSt);
            }
          }, 15000);
        }
      }
      if (fullRoute) currentRoute = fullRoute;
      if (options && (options.ch || options.f)) {
        setLaunch({ path: fullRoute, query: options });
      }
      if (typeof origOnLoad === "function") return origOnLoad.call(this, options);
      return undefined;
    };

    config.onReady = function hookedOnReady() {
      const perfSt = this && this.__auPerf;
      if (perfSt && perfSt.r === null && !perfSt.waiting) {
        perfSt.r = Math.max(1, Date.now() - perfSt.t0);
        if (perfSt.timer && typeof clearTimeout === "function") clearTimeout(perfSt.timer);
        if (typeof setTimeout === "function") {
          perfSt.timer = setTimeout(() => flushPagePerfSample(perfSt), 800);
        } else {
          flushPagePerfSample(perfSt);
        }
      }
      if (typeof origOnReady === "function") return origOnReady.call(this);
      return undefined;
    };

    config.onShow = function hookedOnShow() {
      const route = (this && (this.__auFullRoute || this.route) ? String(this.__auFullRoute || this.route) : currentRoute).replace(/^\/+/, "");
      if (route) currentRoute = route;
      this.__auEnterAt = Date.now();
      if (autoEnterTimer && typeof clearTimeout === "function") {
        clearTimeout(autoEnterTimer);
        autoEnterTimer = null;
      }
      if (route && typeof setTimeout === "function") {
        autoEnterTimer = setTimeout(() => {
          autoEnterTimer = null;
          if (Date.now() - lastManualViewAt < 180) return;
          recordJourney("page_enter", route, {});
          if (!hasWxRequest()) return;
          const profileMeta = readLocalProfileMeta();
          enqueueRemoteEvent({
            type: "view",
            page: route,
            timestamp: Date.now(),
            anonymousId: getAnonId(),
            sessionId: getSessionId(),
            meta: {
              app: "wangyue",
              event: "page_enter",
              os: getDeviceOs(),
              ...(launchContext.scene ? { scene: launchContext.scene } : {}),
              ...(launchContext.ch ? { ch: launchContext.ch } : {}),
              ...(launchContext.refFrom ? { refFrom: launchContext.refFrom } : {}),
              ...profileMeta,
            },
          });
        }, 65);
      }
      if (typeof origOnShow === "function") return origOnShow.call(this);
      return undefined;
    };

    const recordLeave = function recordPageLeave() {
      const perfSt = this && this.__auPerf;
      if (perfSt && !perfSt.sent) {
        if (perfSt.r === null && (perfSt.waiting || Date.now() - perfSt.t0 >= 400)) {
          perfSt.r = -2;
          perfSt.left = Date.now() - perfSt.t0;
        }
        if (perfSt.r !== null) flushPagePerfSample(perfSt);
      }
      if (autoEnterTimer && typeof clearTimeout === "function") {
        clearTimeout(autoEnterTimer);
        autoEnterTimer = null;
      }
      const enterAt = Number(this && this.__auEnterAt);
      if (this) this.__auEnterAt = 0;
      if (!enterAt || !hasWxRequest()) return;
      const durMs = Date.now() - enterAt;
      if (durMs >= 2000 && durMs <= 30 * 60 * 1000) {
        const route = (this && (this.__auFullRoute || this.route) ? String(this.__auFullRoute || this.route) : currentRoute).replace(/^\/+/, "");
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
    const previous = cachedLastVisitDay || String(wx.getStorageSync(VISIT_KEY) || "");
    if (previous && previous !== today) track("return_visit", { gap: "day" });
    cachedLastVisitDay = today;
    if (previous !== today) {
      persistStorageAsync(VISIT_KEY, today);
    }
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
    const tType = mapTrackType(name);
    if (tType === "view" && name !== "page_enter") {
      lastManualViewAt = Date.now();
      if (autoEnterTimer && typeof clearTimeout === "function") {
        clearTimeout(autoEnterTimer);
        autoEnterTimer = null;
      }
    }
    const page = inferPageFromEvent(name, safe);
    recordJourney(name, page, safe);
    if (!hasWxRequest()) return;

    if (name === "wx_quick_login" || name === "workspace_save") {
      invalidateProfileMetaCache();
    }
    const profileMeta = readLocalProfileMeta();
    const itemKey = safe.market && safe.id ? `${safe.market}:${safe.id}` : "";
    const isConversionFlow =
      name === "community_open" ||
      name === "ladder_status_sync" ||
      name === "pay_click" ||
      name === "pay_ok" ||
      name === "pay_cancel" ||
      name === "service_copy" ||
      name === "offer_qr_open";
    const journey = isConversionFlow ? readJourney(Date.now()) : null;
    const immediate =
      name === "pay_click" ||
      name === "pay_ok" ||
      name === "pay_cancel" ||
      name === "service_copy" ||
      name === "offer_qr_open" ||
      name === "ladder_status_sync";

    enqueueRemoteEvent(
      {
        type: tType,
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
          ...(journey && journey.lastMod ? { lastMod: journey.lastMod } : {}),
          ...(journey && journey.lastAsset ? { lastAsset: journey.lastAsset } : {}),
          ...(journey && journey.lastTitle ? { lastTitle: journey.lastTitle } : {}),
          ...(journey && Object.keys(journey.v || {}).length > 0
            ? { visited7d: Object.keys(journey.v) }
            : {}),
          ...profileMeta,
          ...safe,
        },
      },
      immediate,
    );
  } catch (_) {}
}

module.exports = { track, trackHomeVisit, setLaunch, installPageHooks, invalidateProfileMetaCache };
