const { warmMarketShard } = require("../data/store");

let prewarmHandler = null;

function registerSectionPrewarm(fn) {
  if (typeof fn === "function") prewarmHandler = fn;
}

function prewarmSectionMarket(snapshot, market, versionKey) {
  if (!market) return false;
  let warmed = false;
  try {
    warmed = Boolean(warmMarketShard(market));
  } catch (_) {}
  if (typeof prewarmHandler === "function" && snapshot && versionKey) {
    try {
      warmed = Boolean(prewarmHandler(snapshot, market, versionKey)) || warmed;
    } catch (_) {}
  }
  return warmed;
}

module.exports = {
  registerSectionPrewarm,
  prewarmSectionMarket,
};
