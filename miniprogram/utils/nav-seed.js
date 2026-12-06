"use strict";

/**
 * 页面间瞬时首屏种子传递（对标问岳 nav-seed）：
 * 从首页搜索、栏目页或列表页点击进入详情页前，将已知的 { market, id, title, code, heroFigure, heroDelta, heroTone, primaryJudgment }
 * 写入内存种子；详情页 onLoad 首帧 0ms 先把真实头部卡片渲染出来，彻底告别页面切换白屏等待。
 */
const MARKET_LABELS = {
  hk: "港股打新",
  us: "美股投资",
  a: "A股收息",
  gold: "黄金追踪",
  guru: "聪明钱跟踪",
};

let _seed = null;

function normKey(market, id) {
  const m = String(market || "").trim().toLowerCase();
  const cleanId = String(id || "")
    .trim()
    .toUpperCase()
    .replace(/\.HK$/i, "")
    .replace(/\.(SH|SZ)$/i, "");
  return `${m}:${cleanId}`;
}

function setDetailSeed(seed) {
  if (!seed || !seed.market || !seed.id || !seed.title) return;
  _seed = {
    key: normKey(seed.market, seed.id),
    market: String(seed.market),
    id: String(seed.id),
    marketLabel: MARKET_LABELS[seed.market] || "研究资料",
    title: String(seed.title),
    code: String(seed.code || ""),
    heroFigure: String(seed.heroFigure || ""),
    heroDelta: String(seed.heroDelta || ""),
    heroTone: String(seed.heroTone || "flat"),
    primaryJudgment: String(seed.primaryJudgment || ""),
    heroTags: Array.isArray(seed.heroTags) ? seed.heroTags.slice(0, 3) : [],
    at: Date.now(),
  };
}

function takeDetailSeed(market, id) {
  const s = _seed;
  _seed = null;
  if (!s) return null;
  if (Date.now() - s.at > 15000) return null;
  if (s.key !== normKey(market, id)) return null;
  return s;
}

module.exports = {
  setDetailSeed,
  takeDetailSeed,
};
