let prewarmHandler = null;

function registerSectionPrewarm(fn) {
  if (typeof fn === "function") prewarmHandler = fn;
}

function prewarmSectionMarket(snapshot, market, versionKey) {
  if (typeof prewarmHandler === "function") {
    try {
      return Boolean(prewarmHandler(snapshot, market, versionKey));
    } catch (_) {
      return false;
    }
  }
  return false;
}

module.exports = {
  registerSectionPrewarm,
  prewarmSectionMarket,
};
