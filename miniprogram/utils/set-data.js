"use strict";

function sameValue(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  const aArr = Array.isArray(a);
  if (aArr !== Array.isArray(b)) return false;
  if (aArr) {
    if (a.length !== b.length) return false;
    if (a.length === 0) return true;
    if (a.length > 16) return false;
  } else {
    const ka = Object.keys(a);
    const kb = Object.keys(b);
    if (ka.length !== kb.length || ka.length > 20) return false;
  }
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch (_) {
    return false;
  }
}

function setDataIfChanged(page, patch, callback) {
  if (!page || typeof page.setData !== "function") return false;
  const data = page.data || {};
  if (!page._sentViewData) {
    page._sentViewData = {};
  }
  const sent = page._sentViewData;
  const next = {};
  let changed = false;
  for (const key of Object.keys(patch || {})) {
    const val = patch[key];
    const prev = Object.prototype.hasOwnProperty.call(sent, key) ? sent[key] : data[key];
    if (!sameValue(prev, val)) {
      next[key] = val;
      sent[key] = val;
      changed = true;
    }
  }
  if (changed) {
    if (typeof callback === "function") page.setData(next, callback);
    else page.setData(next);
  } else if (typeof callback === "function") {
    callback();
  }
  return changed;
}

module.exports = { setDataIfChanged, sameValue };
