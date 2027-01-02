"use strict";

const MAX_DIFF_DEPTH = 12;
const MAX_ARRAY_DIFF_LEN = 500;
const MAX_OBJECT_DIFF_KEYS = 200;

function sameValue(a, b, depth = 0) {
  if (a === b) return true;
  if (typeof a === "number" && typeof b === "number" && Number.isNaN(a) && Number.isNaN(b)) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  if (depth >= MAX_DIFF_DEPTH) return false;
  const aArr = Array.isArray(a);
  if (aArr !== Array.isArray(b)) return false;
  if (aArr) {
    const len = a.length;
    if (len !== b.length) return false;
    if (len === 0) return true;
    if (len > MAX_ARRAY_DIFF_LEN) return false;
    for (let i = 0; i < len; i += 1) {
      if (!sameValue(a[i], b[i], depth + 1)) return false;
    }
    return true;
  }
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length || ka.length > MAX_OBJECT_DIFF_KEYS) return false;
  for (let i = 0; i < ka.length; i += 1) {
    const k = ka[i];
    if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
    if (!sameValue(a[k], b[k], depth + 1)) return false;
  }
  return true;
}

function recordSentPatch(sent, patch) {
  if (!sent || !patch || typeof patch !== "object") return;
  for (const key of Object.keys(patch)) {
    const val = patch[key];
    if (val === undefined) continue;
    if (key.includes(".") || key.includes("[")) {
      const rootKey = key.split(/[.[]/)[0];
      if (rootKey && Object.prototype.hasOwnProperty.call(sent, rootKey)) {
        delete sent[rootKey];
      }
      sent[key] = val;
    } else {
      for (const sk of Object.keys(sent)) {
        if (sk.startsWith(`${key}.`) || sk.startsWith(`${key}[`)) {
          delete sent[sk];
        }
      }
      sent[key] = val;
    }
  }
}

function attachSetDataTracker(page) {
  if (!page || typeof page.setData !== "function") return null;
  if (!page._sentViewData || typeof page._sentViewData !== "object") {
    page._sentViewData = {};
  }
  if (!page.__setDataTracked) {
    const nativeSetData = page.setData;
    const wrappedSetData = function trackedSetData(patch, callback) {
      if (!this._sentViewData || typeof this._sentViewData !== "object") {
        this._sentViewData = {};
      }
      recordSentPatch(this._sentViewData, patch);
      if (typeof callback === "function") return nativeSetData.call(this, patch, callback);
      return nativeSetData.call(this, patch);
    };
    Object.defineProperty(page, "__setDataTracked", {
      value: true,
      enumerable: false,
      configurable: true,
      writable: true,
    });
    page.setData = wrappedSetData;
  }
  return page._sentViewData;
}

function setDataIfChanged(page, patch, callback) {
  if (!page || typeof page.setData !== "function") return false;
  const sent = attachSetDataTracker(page);
  if (!sent) return false;
  const next = {};
  let changed = false;
  for (const key of Object.keys(patch || {})) {
    const val = patch[key];
    if (val === undefined) continue;
    const hasSent = Object.prototype.hasOwnProperty.call(sent, key);
    if (!hasSent || !sameValue(sent[key], val)) {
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

module.exports = { setDataIfChanged, sameValue, attachSetDataTracker };
