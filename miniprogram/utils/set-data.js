"use strict";

function sameValue(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  const aArr = Array.isArray(a);
  if (aArr !== Array.isArray(b)) return false;
  if (aArr && a.length !== b.length) return false;
  if (!aArr) {
    const ka = Object.keys(a);
    const kb = Object.keys(b);
    if (ka.length !== kb.length) return false;
  }
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch (_) {
    return false;
  }
}

function setDataIfChanged(page, patch, callback) {
  const data = (page && page.data) || {};
  const next = {};
  let changed = false;
  for (const key of Object.keys(patch || {})) {
    if (!sameValue(data[key], patch[key])) {
      next[key] = patch[key];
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

module.exports = { setDataIfChanged };
