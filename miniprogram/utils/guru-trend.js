/**
 * 聪明人持仓：跨机构的方向汇总。
 *
 * 单家机构的季度变化在 guru-changes.js 里已经有了，这里回答的是另一个问题——
 * 这批人这一季整体在往哪边动、哪些标的是多家同时加或同时减、哪些出现分歧。
 * 所有结论都是把 13F 里已披露的 changeType 数出来，没有预测、没有加权模型：
 * 「未来趋势」在这里的口径就是「这批人最近一次申报里的方向」，不是我们的预测。
 */

// 13F 里 ticker 有时是代码（AAPL），有时直接是发行人全称（Insmed Inc）。
// 两种都保留原样展示，只在归并时统一大小写和空白。
function normalizeSymbol(value) {
  return String(value || "").trim().toUpperCase().replace(/\s+/gu, " ");
}

function displayName(symbol, issuer) {
  const code = String(symbol || "").trim();
  // 纯字母且不超过 5 位的当代码用，其余用发行人名（代码位上本来就是全称）。
  if (/^[A-Z]{1,5}$/u.test(code)) return code;
  const name = String(issuer || code).trim();
  return name.length > 14 ? `${name.slice(0, 14)}…` : name;
}

const ADD_TYPES = new Set(["up", "new"]);
const CUT_TYPES = new Set(["down"]);

// 9 家机构里，13F 的报告期并不总是同一个季度——有的还停在上一季甚至更早。
// 把不同季度的持仓混进同一句「这批人这一季」，就是拿三份不同时点的快照冒充
// 同一时点的共识。跨机构汇总前先按报告期取众数（并列取更新的一个），只留
// 同一期的机构，其余的仍然在各自的机构详情页里单独展示，不受影响。
function currentReportPeriod(investors) {
  const counts = new Map();
  for (const investor of investors) {
    const period = String(investor.reportDate || "").trim();
    if (!period) continue;
    counts.set(period, (counts.get(period) || 0) + 1);
  }
  let best = "";
  let bestCount = 0;
  for (const [period, count] of counts) {
    if (count > bestCount || (count === bestCount && period > best)) {
      best = period;
      bestCount = count;
    }
  }
  return best;
}

function isKnownStock(row) {
  return Boolean(row && Object.prototype.hasOwnProperty.call(row, "putCall") && !row.putCall);
}

function hasComparableChanges(investor) {
  return (investor.holdings || []).some((row) => isKnownStock(row) && ["up", "new", "down", "same"].includes(row.changeType))
    || (investor.sold || []).some(isKnownStock);
}

function buildGuruTrend(snapshot) {
  const allInvestors = Array.isArray(snapshot && snapshot.investors) ? snapshot.investors : [];
  const comparable = allInvestors.filter(hasComparableChanges);
  const period = currentReportPeriod(comparable);
  const investors = period
    ? comparable.filter((investor) => String(investor.reportDate || "").trim() === period)
    : comparable;
  let unverifiedExitCount = 0;
  const totals = { new: 0, up: 0, down: 0, exit: 0, same: 0 };
  const bucket = new Map();
  const touch = (symbol, issuer) => {
    const key = normalizeSymbol(symbol);
    if (!key) return null;
    if (!bucket.has(key)) {
      bucket.set(key, { symbol: key, name: displayName(key, issuer), issuer: String(issuer || ""), adders: [], cutters: [] });
    }
    return bucket.get(key);
  };

  for (const investor of investors) {
    const who = investor.name || investor.id || "机构";
    // 同一家机构对同一标的在快照里可能出现两行（例如同时有增持与新建两条），
    // 只按一次计，否则「几家在加」会把一家数成两家。
    const seen = new Set();
    for (const holding of investor.holdings || []) {
      const key = normalizeSymbol(holding.ticker);
      if (!key || seen.has(key)) continue;
      // 期权和正股是相反或对冲的仓位：看跌期权新进不是「加仓」，看涨期权
      // 减持也不是「减仓」。跨机构方向汇总只算正股，期权仓位不计入。
      if (!isKnownStock(holding)) continue;
      seen.add(key);
      const type = String(holding.changeType || "").toLowerCase();
      if (totals[type] != null) totals[type] += 1;
      const row = touch(holding.ticker, holding.issuer);
      if (!row) continue;
      if (ADD_TYPES.has(type)) row.adders.push({ id: investor.id, who, type, weight: Number(holding.weight) });
      else if (CUT_TYPES.has(type)) row.cutters.push({ id: investor.id, who, type, weight: Number(holding.weight) });
    }
    // 如果机构只是把正股换成了同标的看涨期权（如 Leopold 换仓 Call），仍持有做多敞口，不能误判成清仓看空。
    const activeLongUnderlying = new Set(
      (investor.holdings || [])
        .filter((h) => h && String(h.putCall || "").toLowerCase() !== "put")
        .map((h) => normalizeSymbol(h.ticker))
        .filter(Boolean),
    );
    for (const gone of investor.sold || []) {
      const key = normalizeSymbol(gone.ticker);
      if (!key || seen.has(key) || activeLongUnderlying.has(key)) continue;
      if (!Object.prototype.hasOwnProperty.call(gone, "putCall")) { unverifiedExitCount += 1; continue; }
      if (!isKnownStock(gone)) continue;
      seen.add(key);
      totals.exit += 1;
      const row = touch(gone.ticker, gone.issuer || gone.name);
      if (row) row.cutters.push({ id: investor.id, who, type: "exit", weight: null });
    }
  }

  const rows = [...bucket.values()];
  // 排序口径：先看几家在同一个方向上动，再看这些机构在这只上压了多少仓位。
  const byCount = (pick) => (left, right) => (
    pick(right).length - pick(left).length
    || sumWeight(pick(right)) - sumWeight(pick(left))
  );
  const adds = rows.filter((row) => row.adders.length && !row.cutters.length)
    .sort(byCount((row) => row.adders));
  const cuts = rows.filter((row) => row.cutters.length && !row.adders.length)
    .sort(byCount((row) => row.cutters));
  // 有人加有人减的，既不能算加也不能算减，单列出来才是诚实的说法。
  const split = rows.filter((row) => row.adders.length && row.cutters.length)
    .sort((left, right) => (
      (right.adders.length + right.cutters.length) - (left.adders.length + left.cutters.length)
    ));

  const consensusAdds = adds.filter((row) => row.adders.length >= 2);
  const consensusCuts = cuts.filter((row) => row.cutters.length >= 2);

  // 当多家严格同向调仓 < 4 条时，补充单家代表性大权重季度调仓，确保「共同加减」列表充实可读（5~8条）。
  const notableMoves = [];
  const seenNotable = new Set();
  const pushNotable = (row) => {
    if (!row || !row.symbol || seenNotable.has(row.symbol)) return;
    seenNotable.add(row.symbol);
    notableMoves.push(row);
  };
  for (const r of consensusAdds.slice(0, 3)) pushNotable(r);
  for (const r of split.slice(0, 3)) pushNotable(r);
  for (const r of consensusCuts.slice(0, 3)) pushNotable(r);
  if (notableMoves.length < 4 && investors.length > 0) {
    const isTickerCode = (r) => /^[A-Z]{1,5}(\.[A-Z])?$/.test(String(r.symbol || ""));
    const rankSingle = (list, pick) => [...list].sort((a, b) => (
      Number(isTickerCode(b)) - Number(isTickerCode(a))
      || sumWeight(pick(b)) - sumWeight(pick(a))
    ));
    const singleAdds = rankSingle(adds.filter((r) => r.adders.length === 1), (r) => r.adders);
    const singleCuts = rankSingle(cuts.filter((r) => r.cutters.length === 1), (r) => r.cutters);
    const maxLen = Math.max(singleAdds.length, singleCuts.length);
    for (let i = 0; i < maxLen && notableMoves.length < 7; i += 1) {
      if (singleAdds[i]) pushNotable(singleAdds[i]);
      if (notableMoves.length < 7 && singleCuts[i]) pushNotable(singleCuts[i]);
    }
  }

  return {
    totals,
    adds,
    cuts,
    split,
    notableMoves,
    investorCount: investors.length,
    excludedInvestorCount: allInvestors.length - investors.length,
    unverifiedExitCount,
    coverage: "disclosed-position-sample",
    reportPeriod: period,
    // 多家同向的那部分才算得上「这批人的方向」，一家一只不算趋势。
    consensusAdds,
    consensusCuts,
  };
}

function sumWeight(list) {
  return (list || []).reduce((total, row) => total + (Number.isFinite(row.weight) ? row.weight : 0), 0);
}

module.exports = { buildGuruTrend };
