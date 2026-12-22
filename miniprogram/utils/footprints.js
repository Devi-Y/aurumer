"use strict";

const FOOTPRINT_KEY = "aurum_recent_footprints_v1";
const SEARCH_HIST_KEY = "aurum_search_history_v1";
const PROFILE_KEY = "aurum_wx_quick_profile_v1";

function safeGet(key, fallback) {
  try {
    if (typeof wx === "undefined" || typeof wx.getStorageSync !== "function") return fallback;
    const raw = wx.getStorageSync(key);
    if (!raw) return fallback;
    if (typeof raw === "string") return JSON.parse(raw);
    return raw;
  } catch (err) {
    return fallback;
  }
}

function safeSet(key, value) {
  try {
    if (typeof wx !== "undefined" && typeof wx.setStorageSync === "function") {
      wx.setStorageSync(key, value);
    }
  } catch (err) {
    // 忽略存储异常
  }
}

function listFootprints() {
  const arr = safeGet(FOOTPRINT_KEY, []);
  return Array.isArray(arr) ? arr.filter((x) => x && x.market && x.id && x.name) : [];
}

function recordFootprint({ market, id, name, code = "" } = {}) {
  if (!market || !id || !name) return;
  const key = `${market}:${id}`;
  const prev = listFootprints().filter((x) => `${x.market}:${x.id}` !== key);
  const next = [{
    key,
    market: String(market),
    id: String(id),
    name: String(name).slice(0, 16),
    code: String(code || "").slice(0, 16),
    at: Date.now(),
  }, ...prev].slice(0, 8);
  safeSet(FOOTPRINT_KEY, next);
}

function clearFootprints() {
  safeSet(FOOTPRINT_KEY, []);
}

function listSearchHistory() {
  const arr = safeGet(SEARCH_HIST_KEY, []);
  return Array.isArray(arr) ? arr.filter((x) => x && x.name) : [];
}

function recordSearchHistory({ name, market = "", id = "" } = {}) {
  const clean = String(name || "").trim().slice(0, 16);
  if (!clean) return;
  const prev = listSearchHistory().filter((x) => x.name !== clean);
  safeSet(SEARCH_HIST_KEY, [{ name: clean, market, id }, ...prev].slice(0, 8));
}

function clearSearchHistory() {
  safeSet(SEARCH_HIST_KEY, []);
}

function readQuickProfile() {
  const raw = safeGet(PROFILE_KEY, null);
  if (raw && typeof raw === "object") {
    return {
      connected: Boolean(raw.connected),
      nick: String(raw.nick || "").trim(),
      contact: String(raw.contact || "").trim(),
      avatarUrl: String(raw.avatarUrl || "").trim(),
      uidCode: String(raw.uidCode || "").trim(),
    };
  }
  return { connected: false, nick: "", contact: "", avatarUrl: "", uidCode: "" };
}

function generateLocalUidCode() {
  const hex = Math.floor((Date.now() % 0xffffff) ^ (Math.random() * 0xffffff))
    .toString(16)
    .toUpperCase()
    .padStart(6, "0")
    .slice(-6);
  return `WY-${hex}`;
}

function writeQuickProfile({ connected = true, nick = "", contact = "", avatarUrl = "", uidCode = "" } = {}) {
  const prev = readQuickProfile();
  const boolConn = Boolean(connected);
  let resolvedUid = uidCode ? String(uidCode).trim() : (boolConn ? prev.uidCode : "");
  if (boolConn && !resolvedUid) {
    resolvedUid = generateLocalUidCode();
  }
  const next = {
    connected: boolConn,
    nick: String(nick || "").trim().slice(0, 24),
    contact: String(contact || "").trim().slice(0, 32),
    avatarUrl: avatarUrl !== undefined ? String(avatarUrl || "").trim() : prev.avatarUrl,
    uidCode: resolvedUid,
    updatedAt: Date.now(),
  };
  safeSet(PROFILE_KEY, next);
  return next;
}

module.exports = {
  listFootprints,
  recordFootprint,
  clearFootprints,
  listSearchHistory,
  recordSearchHistory,
  clearSearchHistory,
  readQuickProfile,
  writeQuickProfile,
};
