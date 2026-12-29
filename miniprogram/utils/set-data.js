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
