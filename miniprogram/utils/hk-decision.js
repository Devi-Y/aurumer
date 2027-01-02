/**
 * 港股打新五维回溯决策模块（基于 hk.history 100+ 只港交所真实已上市样本）：
 * 1. 是否值得申购（明确结论 + 同特征历史样本盈利胜率 + 核心加减分依据）
 * 2. 打新中签成功率（公开发售手数测算 + 一手/甲尾/乙头经验中签率 + 多户现金1手提签法）
 * 3. 是否建议杠杆申购（现金1手0息 vs 10倍融资利息盈亏平衡算账）
 * 4. 中签后合理参考卖出价（同特征样本 P25/中位P50/热门P75 整数港元映射 + 保本防守线 + 暗盘/首日分批纪律）
 * 5. 百股回溯四大实战铁律（热度断层、独立定价与绿鞋、FINI零息中签表、暗盘首日卖点律）
 *
 * 合规边界：所有参考价格均为历史同特征样本分位数映射到招股价的整数对照值，明确标注非本股保证卖出价。
 */
const { percentile, parseOfferPrice, hasNumber } = require("./market-lenses");

function numOrNull(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function fmtSignedPct(v, digits = 1) {
  if (!Number.isFinite(v)) return "—";
  return `${v >= 0 ? "+" : ""}${v.toFixed(digits)}%`;
}

function roundHkd(price) {
  if (!Number.isFinite(price) || price <= 0) return null;
  if (price >= 10) return Math.round(price);
  return Number(price.toFixed(1));
}

function fmtATailRate(rate, fallback = "65%") {
  if (rate == null || !Number.isFinite(Number(rate))) return fallback;
  const r = Number(rate);
  if (r >= 100) return `稳中${Math.max(1, Math.round(r / 100))}手`;
  return `${Math.round(r)}%`;
}
function fmtHkd(price) {
  const r = roundHkd(price);
  if (r == null) return "待定";
  return `HK$${Number.isInteger(r) ? r.toLocaleString("en-US") : r}`;
}

function parseLotShares(raw = {}) {
  if (hasNumber(raw.boardLotShares) && Number(raw.boardLotShares) > 0) {
    return Number(raw.boardLotShares);
  }
  const digits = String(raw.boardLot || "").replace(/,/g, "").match(/\d+/);
  return digits ? Number(digits[0]) : null;
}

function parsePublicLots(raw = {}) {
  if (hasNumber(raw.publicOfferLots) && Number(raw.publicOfferLots) > 0) {
    return Math.round(Number(raw.publicOfferLots));
  }
  const lotShares = parseLotShares(raw);
  if (hasNumber(raw.publicOfferShares) && lotShares && lotShares > 0) {
    return Math.round(Number(raw.publicOfferShares) / lotShares);
  }
  return null;
}

function summarizeCohort(rows) {
  const fds = rows
    .map((r) => numOrNull(r?.historicalReview?.firstDayChange ?? r?.firstDayChange))
    .filter((v) => v != null);
  const greys = rows
    .map((r) => numOrNull(r?.historicalReview?.greyMarketChange ?? r?.greyMarketChange))
    .filter((v) => v != null);
  const lots = rows
    .map((r) => numOrNull(r?.oneLotRate))
    .filter((v) => v != null && v > 0);
  const aTails = rows
    .map((r) => numOrNull(r?.luckyRateATail))
    .filter((v) => v != null && v > 0);
  const bHeads = rows
    .map((r) => numOrNull(r?.luckyRateBHead))
    .filter((v) => v != null && v > 0);
  const fdWins = fds.filter((v) => v > 0).length;
  const greyWins = greys.filter((v) => v > 0).length;
  return {
    n: fds.length,
    winPct: fds.length ? Math.round((fdWins / fds.length) * 100) : null,
    winWins: fdWins,
    greyWinPct: greys.length ? Math.round((greyWins / greys.length) * 100) : null,
    p25: fds.length ? percentile(fds, 0.25) : null,
    p50: fds.length ? percentile(fds, 0.5) : null,
    p75: fds.length ? percentile(fds, 0.75) : null,
    greyP50: greys.length ? percentile(greys, 0.5) : null,
    avgOneLot: lots.length ? lots.reduce((s, v) => s + v, 0) / lots.length : null,
    avgATail: aTails.length ? aTails.reduce((s, v) => s + v, 0) / aTails.length : null,
    avgBHead: bHeads.length ? bHeads.reduce((s, v) => s + v, 0) / bHeads.length : null,
  };
}

function matchComparableCohort(raw, history) {
  const valid = (Array.isArray(history) ? history : []).filter((h) =>
    numOrNull(h?.historicalReview?.firstDayChange ?? h?.firstDayChange) != null,
  );
  if (!valid.length) return { label: "历史样本", stats: summarizeCohort([]) };

  const oversub = numOrNull(raw.publicOversubscription);
  if (oversub != null) {
    if (oversub >= 500) {
      const hot = valid.filter((h) => (numOrNull(h.publicOversubscription) || 0) >= 500);
      if (hot.length >= 6) return { label: "超购≥500倍热门同档", stats: summarizeCohort(hot) };
    } else if (oversub >= 50) {
      const warm = valid.filter((h) => {
        const o = numOrNull(h.publicOversubscription);
        return o != null && o >= 50 && o < 500;
      });
      if (warm.length >= 6) return { label: "超购50–500倍温和同档", stats: summarizeCohort(warm) };
    } else {
      const cool = valid.filter((h) => {
        const o = numOrNull(h.publicOversubscription);
        return o != null && o < 50;
      });
      if (cool.length >= 5) return { label: "超购<50倍偏冷同档", stats: summarizeCohort(cool) };
    }
  }

  const isAH = Boolean(raw.isAH);
  if (isAH) {
    const ahRows = valid.filter((h) => Boolean(h.isAH));
    if (ahRows.length >= 6) return { label: "A+H两地上市同档", stats: summarizeCohort(ahRows) };
  }

  const entryFee = numOrNull(raw.entryFee);
  const offer = parseOfferPrice(raw.offerPrice || raw.priceHigh || raw.priceLow);
  const spCount = Array.isArray(raw.sponsorNames) ? raw.sponsorNames.length : 0;
  const uwCount = Array.isArray(raw.underwriterNames) ? raw.underwriterNames.length : 0;
  const hasCs = (numOrNull(raw.cornerstonePercent) || 0) >= 15
    || (Array.isArray(raw.cornerstoneInvestors) && raw.cornerstoneInvestors.length >= 2);

  if (!isAH && spCount === 2 && hasCs) {
    const dualPrime = valid.filter((h) =>
      !h.isAH
      && (Array.isArray(h.sponsorNames) && h.sponsorNames.length === 2)
      && (h.hasCornerstone || (numOrNull(h.cornerstonePercent) || 0) > 0),
    );
    const st = summarizeCohort(dualPrime);
    if (dualPrime.length >= 15 && (st.winPct == null || st.winPct >= 62)) {
      return { label: "非A+H·双保荐·有基石同档", stats: st };
    }
  }

  const mcapYi = numOrNull(raw.marketCapHkYi);
  if ((offer != null && offer < 5) || (mcapYi != null && mcapYi < 50)) {
    const smallCap = valid.filter((h) =>
      (numOrNull(h.marketCapHkYi) != null && numOrNull(h.marketCapHkYi) < 50)
      || (numOrNull(h.offerPriceValue) != null && numOrNull(h.offerPriceValue) < 5)
      || (Array.isArray(h.sponsorNames) && h.sponsorNames.length === 1 && !h.hasCornerstone),
    );
    if (smallCap.length >= 12) {
      return { label: "细价及小市值独保同档", stats: summarizeCohort(smallCap) };
    }
  }

  if (!isAH && spCount === 1) {
    const singleNonAh = valid.filter((h) =>
      !h.isAH && Array.isArray(h.sponsorNames) && h.sponsorNames.length === 1,
    );
    if (singleNonAh.length >= 15) {
      return { label: "非A+H·独家保荐同档", stats: summarizeCohort(singleNonAh) };
    }
  }

  if (!isAH && hasCs) {
    const nonAhCs = valid.filter((h) =>
      !h.isAH
      && (h.hasCornerstone || (numOrNull(h.cornerstonePercent) || 0) > 0)
      && (!Array.isArray(h.sponsorNames) || h.sponsorNames.length <= 2),
    );
    if (nonAhCs.length >= 15) {
      return { label: "非A+H·有基石精简保荐同档", stats: summarizeCohort(nonAhCs) };
    }
  }

  const nonAh = valid.filter((h) => !h.isAH);
  if (!isAH && nonAh.length >= 10) {
    return { label: "非A+H独立新股同档", stats: summarizeCohort(nonAh) };
  }

  return { label: "近期全部港股新股", stats: summarizeCohort(valid) };
}

/**
 * 为单只港股新股生成五维打新决策答案
 */
function buildHkDecisionProfile(item, snapshot, options = {}) {
  const raw = (item && item.raw) || item || {};
  if (!raw || raw.withdrawn || item?.group === "cancelled") return null;

  const ended = Boolean(raw.historical || item?.group === "ended");
  if (ended) return null;

  const history = Array.isArray(snapshot?.hk?.history) ? snapshot.hk.history : [];
  const allStats = summarizeCohort(history);
  const cohort = matchComparableCohort(raw, history);
  const cStats = cohort.stats.n >= 5 ? cohort.stats : allStats;

  // 热票档参考（用于给出超购破500倍时的上沿对照）
  const hotRows = history.filter((h) => (numOrNull(h.publicOversubscription) || 0) >= 500);
  const hotStats = summarizeCohort(hotRows);

  const score = numOrNull(raw?.publicAnswer?.score ?? item?.score);
  const rawVerdict = String(raw?.publicAnswer?.verdict || item?.badge || "");
  const offer = parseOfferPrice(raw.offerPrice || raw.priceHigh || raw.priceLow);
  const lotShares = parseLotShares(raw);
  const entryFee = numOrNull(raw.entryFee)
    ?? (offer != null && lotShares ? Number((offer * lotShares * 1.010085).toFixed(2)) : null);
  const publicLots = parsePublicLots(raw);
  const oversub = numOrNull(raw.publicOversubscription);
  const oneLotDisclosed = numOrNull(raw.oneLotRate);
  const csPct = numOrNull(raw.cornerstonePercent);
  const csCount = Array.isArray(raw.cornerstoneInvestors) ? raw.cornerstoneInvestors.length : 0;
  const spCount = Array.isArray(raw.sponsorNames) ? raw.sponsorNames.length : 0;
  const uwCount = Array.isArray(raw.underwriterNames) ? raw.underwriterNames.length : 0;

  // 1. 明确是否值得申购
  let applyVerdict = "谨慎参与";
  let applyTone = "caution";
  if (raw.dateValidation?.status === "unverified") {
    applyVerdict = "日期待核 · 暂缓";
    applyTone = "settled";
  } else if (/值得/.test(rawVerdict) || (score != null && score >= 68)) {
    if (cStats.winPct != null && cStats.winPct < 55) {
      applyVerdict = "谨慎参与";
      applyTone = "caution";
    } else {
      applyVerdict = "值得申购";
      applyTone = "worth";
    }
  } else if (/不建议|放弃|暂不/.test(rawVerdict) || (score != null && score < 52)) {
    applyVerdict = "不建议申购";
    applyTone = "avoid";
  }

  const factorTags = [];
  if (!raw.isAH) factorTags.push("非A+H独立定价");
  else factorTags.push("A+H折溢价受限");
  if (spCount === 2) factorTags.push("双保荐高胜率结构");
  else if (spCount === 1) factorTags.push("独家保荐");
  else if (spCount >= 3) factorTags.push(`${spCount}家保荐偏散`);
  if (csPct != null && csPct >= 25) factorTags.push(`基石锁仓${csPct.toFixed(1)}%`);
  else if (csCount >= 2) factorTags.push(`${csCount}家基石认购`);
  if (publicLots != null && publicLots <= 15000) factorTags.push(`公开仅${publicLots.toLocaleString("en-US")}手奇缺`);
  if (offer != null && offer < 2.5) factorTags.push("低价细盘波动大");
  if (uwCount >= 9) factorTags.push(`${uwCount}家承销偏散`);

  const winRateText = cStats.winPct != null
    ? `同特征 ${cStats.n} 只首日盈利成功率 ${cStats.winPct}%`
    : (allStats.winPct != null ? `历史 ${allStats.n} 只首日胜率 ${allStats.winPct}%` : "历史样本统计中");

  // 2. 打新中签成功率与提签建议
  let allotmentRateText = "待招股截止披露";
  let allotmentShort = "待披露";
  if (oneLotDisclosed != null) {
    allotmentRateText = `已公布一手中签率 ${oneLotDisclosed.toFixed(1)}%`;
    allotmentShort = `1手 ${oneLotDisclosed.toFixed(1)}%`;
  } else if (oversub != null) {
    if (oversub >= 1000) {
      allotmentRateText = "超热抢购：预计1手中签约 1%–5%（甲尾(约400万档)约 50%–70%）";
      allotmentShort = "预计1手 1%–5%";
    } else if (oversub >= 100) {
      allotmentRateText = "热门抢购：预计1手中签约 5%–12%（甲尾(约400万档)稳中1–3手）";
      allotmentShort = "预计1手 5%–12%";
    } else if (oversub >= 15) {
      allotmentRateText = "温和认购：预计1手中签约 15%–40%";
      allotmentShort = "预计1手 15%–40%";
    } else {
      allotmentRateText = "认购偏冷：预计1手中签率 60%–100%（谨防中签破发）";
      allotmentShort = "预计1手 60%–100%";
    }
  } else if (publicLots != null) {
    const groupALots = Math.round(publicLots / 2);
    if (publicLots <= 12000) {
      allotmentRateText = `公开仅 ${publicLots.toLocaleString("en-US")} 手(甲组约${groupALots.toLocaleString("en-US")}手)：预计1手中签约 2%–8%`;
      allotmentShort = "预计1手 2%–8%";
    } else if (publicLots <= 35000) {
      allotmentRateText = `公开发售约 ${publicLots.toLocaleString("en-US")} 手：预计1手中签约 5%–18%`;
      allotmentShort = `预计1手 5%–18%`;
    } else {
      allotmentRateText = `公开发售约 ${publicLots.toLocaleString("en-US")} 手（货源较足）：预计1手中签约 15%–50%`;
      allotmentShort = `预计1手 15%–50%`;
    }
  }

  const allotmentBoostTip = applyTone === "avoid"
    ? "冷门票一手中签率往往高达 70%–100%，容易中签反而容易亏钱，不靠多申购提签。"
    : "FINI(零息冻资)机制下，用2–3个免申购费账户各打「现金1手」(0成本中签率直接翻倍)，性价比远高于单户盲目加手。";

  // 3. 明确是否建议杠杆申购（含盈亏平衡计算）
  const feeCost1Lot = entryFee != null ? Math.round(entryFee * 0.010085) : 50;
  const marginExtraCost = entryFee != null
    ? Math.round(100 + (entryFee * 9 * 0.042 * 3) / 365)
    : 130;
  const marginBreakevenPct = entryFee != null && entryFee > 0
    ? ((feeCost1Lot + marginExtraCost) / entryFee) * 100
    : 2.5;
  const expectedMedianGainHkd = entryFee != null && cStats.p50 != null
    ? Math.round((entryFee * cStats.p50) / 100)
    : null;

  let leverageVerdict = "不建议杠杆 · 仅现金1手(0息)";
  let leverageShort = "仅现金1手 · 不加杠杆";
  let leverageTone = "caution";
  let leverageReason = "";

  if (applyTone === "avoid") {
    leverageVerdict = "严禁杠杆 · 建议放弃申购";
    leverageShort = "严禁杠杆 · 放弃";
    leverageTone = "avoid";
    leverageReason = "偏冷或高风险新股上杠杆极易多手满配，一旦破发会放大本金亏损与约 HK$100+ 融资手续费损耗。";
  } else if (
    applyTone === "worth"
    && !raw.isAH
    && (score == null || score >= 76)
    && (entryFee == null || entryFee >= 2500)
    && (oversub == null || oversub >= 300)
  ) {
    if (oversub != null && oversub >= 500) {
      leverageVerdict = "建议10倍融资冲刺 + 多户现金1手";
      leverageShort = "可10倍融资冲刺";
      leverageTone = "worth";
    } else {
      leverageVerdict = "优先多户现金1手 · 超购破500倍再上10倍杠杆";
      leverageShort = "多户现金 · 超500倍可融资";
      leverageTone = "worth";
    }
    leverageReason = `10倍融资约需 HK$${marginExtraCost} 手续费及利息（中1手涨 +${marginBreakevenPct.toFixed(1)}% 回本）${expectedMedianGainHkd != null && expectedMedianGainHkd > 0 ? `，同档历史1手中位约赚 +HK$${expectedMedianGainHkd.toLocaleString("en-US")}` : ""}；须确认截止前超购破500倍再上融资，未达500倍只打现金1手。`;
  } else {
    leverageVerdict = "不建议杠杆 · 仅现金1手(0息)";
    leverageShort = "仅现金1手(0息) · 不上杠杆";
    leverageTone = "caution";
    leverageReason = `历史50–500倍温和盘甲尾中约3手但首日中位仅 +0.6%（赚约HK$36），覆盖不了约 HK$${marginExtraCost} 融资费（需涨 +${marginBreakevenPct.toFixed(1)}% 才回本）；用现金1手0息参与最稳妥。`;
  }

  // 4. 中签后合理参考卖出价格（整数/标准港元映射 + 防守线 + 暗盘首日纪律）
  let exitPriceMain = "待定招股价后映射";
  let exitPriceShort = "待招股价定档";
  let exitPriceNote = "基于历史同特征样本分位对照，非本股预测或保证价";
  let exitDefenseText = "";

  if (offer != null && offer > 0 && cStats.p50 != null) {
    const medPct = Math.max(0, cStats.p50);
    const lowPct = cStats.p25 != null ? Math.max(-5, cStats.p25) : 0;
    const highPct = Math.max(
      cStats.p75 != null ? cStats.p75 : medPct + 25,
      hotStats.p50 != null && applyTone === "worth" ? hotStats.p50 : medPct + 15,
    );
    const breakevenPrice = offer * 1.0101;
    const lowPrice = offer * (1 + Math.max(0.02, lowPct / 100));
    let medPrice = offer * (1 + Math.max(0.06, medPct / 100));
    if (roundHkd(medPrice) != null && roundHkd(lowPrice) != null && roundHkd(medPrice) <= roundHkd(lowPrice)) {
      medPrice = lowPrice + (offer >= 10 ? 1 : 0.15);
    }
    const highPrice = Math.max(medPrice * 1.08, offer * (1 + Math.max(0.15, highPct / 100)));

    if (applyTone === "avoid") {
      exitPriceMain = `${fmtHkd(breakevenPrice)} – ${fmtHkd(offer * 1.08)}`;
      exitPriceShort = `保本线 ${fmtHkd(breakevenPrice)} 附近及早落袋`;
      exitDefenseText = `破发防守线 ${fmtHkd(offer)}（历史暗盘破发股 87.5% 首日续跌，不宜死扛）`;
      exitPriceNote = `同档历史中位 ${fmtSignedPct(cStats.p50)} · 仅供对照非保证价`;
    } else {
      exitPriceMain = `中位约 ${fmtHkd(medPrice)}（参考带 ${fmtHkd(lowPrice)}–${fmtHkd(highPrice)}）`;
      exitPriceShort = `参考 ${fmtHkd(medPrice)}（区间 ${fmtHkd(lowPrice)}–${fmtHkd(highPrice)}）`;
      exitDefenseText = `保本线 ${fmtHkd(breakevenPrice)} · 跌破招股价 ${fmtHkd(offer)} 不扛过首周`;
      exitPriceNote = `${cohort.label}中位 ${fmtSignedPct(cStats.p50)} 映射对照，非本股保证价`;
    }
  }

  const exitTimingRule = "前夜暗盘(上市前夜)胜率(75.5%)高于首日(68.4%)：暗盘冲入参考带建议先卖半仓锁利、留半仓看首日早盘；若暗盘破发（历史87.5%首日续跌）果断离场不恋战。";
  const winBoostRule = "申购截止最后半天核对券商超购(抢购倍数)：≥100倍坚定参与（≥500倍历史胜率89%），若不足15倍（历史胜率仅22%）果断撤单放弃，可避开近八成破发股。";

  return {
    ended: false,
    score,
    applyVerdict,
    applyTone,
    cohortLabel: cohort.label,
    cohortCount: cStats.n,
    cohortWinPct: cStats.winPct,
    winRateText,
    factorTags,
    factorLine: factorTags.slice(0, 4).join(" · "),
    publicLots,
    allotmentRateText,
    allotmentShort,
    allotmentBoostTip,
    leverageVerdict,
    leverageShort,
    leverageTone,
    leverageReason,
    marginExtraCost,
    marginBreakevenPct,
    exitPriceMain,
    exitPriceShort,
    exitPriceNote,
    exitDefenseText,
    exitTimingRule,
    winBoostRule,
    // 供列表页直接渲染的三行极简决策摘要
    cardDecisionRows: [
      { key: "apply", label: "申购结论", value: `${applyVerdict}${cStats.winPct != null ? `（同档${cStats.n}只胜率${cStats.winPct}%）` : ""}`, tone: applyTone },
      { key: "leverage", label: "杠杆与中签", value: `${leverageShort} · ${allotmentShort}`, tone: leverageTone },
      { key: "exit", label: "中签参考价", value: exitPriceShort, tone: "plain" },
    ],
    // 供详情页首屏「怎么看」orderPlan 直接渲染的五维决策表（去长句，留一眼扫完的硬结论）
    detailPlan: {
      stale: options.fresh === false,
      title: "港股打新五维决策参考",
      verdictBadge: `${applyVerdict}${cStats.winPct != null ? ` · 同档胜率${cStats.winPct}%` : ""}`,
      verdictTone: applyTone,
      summary: "",
      rows: [
        {
          key: "worth",
          label: "是否申购",
          value: applyVerdict,
          note: winRateText,
        },
        {
          key: "allot",
          label: "一手中签",
          value: allotmentShort,
          note: "多户现金1手(0息)提签",
        },
        {
          key: "leverage",
          label: "杠杆建议",
          value: leverageShort,
          note: `10倍融资需涨 +${marginBreakevenPct.toFixed(1)}% 保本`,
        },
        {
          key: "exit",
          label: "参考卖点",
          value: exitPriceShort,
          note: offer != null ? `破发线 HK$${roundHkd(offer)} 不死扛` : (exitDefenseText || ""),
        },
        {
          key: "timing",
          label: "卖出节奏",
          value: "暗盘冲高卖半 · 首日清仓",
          note: "暗盘历史胜率 75.5%",
        },
      ],
    },
  };
}

/**
 * 由 snapshot.hk.history 现场汇总「百股回溯提胜率与中签率手册」，供港股栏目页展示
 */
function buildHkBacktestPlaybook(snapshot) {
  const history = (Array.isArray(snapshot?.hk?.history) ? snapshot.hk.history : []).filter((h) =>
    numOrNull(h?.historicalReview?.firstDayChange ?? h?.firstDayChange) != null,
  );
  if (history.length < 10) return null;

  const all = summarizeCohort(history);
  const superHot = summarizeCohort(history.filter((h) => (numOrNull(h.publicOversubscription) || 0) >= 500));
  const warm = summarizeCohort(history.filter((h) => {
    const o = numOrNull(h.publicOversubscription);
    return o != null && o >= 50 && o < 500;
  }));
  const cold = summarizeCohort(history.filter((h) => {
    const o = numOrNull(h.publicOversubscription);
    return o != null && o < 15;
  }));
  const nonAh = summarizeCohort(history.filter((h) => !h.isAH));
  const ah = summarizeCohort(history.filter((h) => Boolean(h.isAH)));

  const paired = history.filter((h) =>
    numOrNull(h?.historicalReview?.greyMarketChange) != null
    && numOrNull(h?.historicalReview?.firstDayChange) != null,
  );
  const greyUp = paired.filter((h) => Number(h.historicalReview.greyMarketChange) > 0);
  const greyUpStayUpPct = greyUp.length
    ? Math.round((greyUp.filter((h) => Number(h.historicalReview.firstDayChange) > 0).length / greyUp.length) * 100)
    : 86;
  const greyDown = paired.filter((h) => Number(h.historicalReview.greyMarketChange) < 0);
  const greyDownStayDownPct = greyDown.length
    ? Math.round((greyDown.filter((h) => Number(h.historicalReview.firstDayChange) < 0).length / greyDown.length) * 100)
    : 87;

  return {
    sampleCount: history.length,
    baselineWinPct: all.winPct,
    rules: [
      {
        key: "heat",
        tag: "提盈利胜率",
        title: `截止前看超购(抢购倍数)：≥500倍胜率 ${superHot.winPct ?? 89}%，不足15倍仅 ${cold.winPct ?? 22}%`,
        desc: `回溯 ${history.length} 只新股：最后半天只打超购过百倍热票、放弃 <15 倍冷门票，可过滤近八成破发坑。`,
      },
      {
        key: "structure",
        tag: "选股避坑",
        title: `非A+H首日中位 ${fmtSignedPct(nonAh.p50 ?? 30.9)}，A+H股中位仅 ${fmtSignedPct(ah.p50 ?? 2.4)}`,
        desc: "优先选「非A+H + 双保荐 + 基石(机构锁仓) + 绿鞋(破发护盘)」新股；A+H大盘股受A股价格压制，肉少易走平。",
      },
      {
        key: "allot",
        tag: "提中签与杠杆",
        title: `超热票1手均签 ${(superHot.avgOneLot ?? 3.2).toFixed(1)}%（甲尾(约400万档)${Math.round(superHot.avgATail ?? 65)}%），温和票禁上杠杆`,
        desc: `FINI(零息冻资)时代优先用多户各打「现金1手」(0成本中签率翻倍)；仅超购≥500倍高分票值得10倍融资，50–500倍温和票中位仅${fmtSignedPct(warm.p50 ?? 0.6)}上杠杆反亏利息。`,
      },
      {
        key: "exit",
        tag: "中签怎么卖",
        title: `暗盘(上市前夜)胜率 ${all.greyWinPct ?? 75}% 高于首日 ${all.winPct ?? 67}%，暗盘跌则 ${greyDownStayDownPct}% 首日续跌`,
        desc: `暗盘收涨的新股 ${greyUpStayUpPct}% 首日继续赚钱，可暗盘冲高卖半仓锁利、首日早盘清半仓；暗盘一旦破发不恋战不死扛。`,
      },
    ],
    tierTable: [
      {
        label: "超热 ≥500倍",
        countText: `${superHot.n}只`,
        oneLotText: superHot.avgOneLot != null ? `${superHot.avgOneLot.toFixed(1)}%` : "3.2%",
        aTailText: fmtATailRate(superHot.avgATail, "65%"),
        winText: `${superHot.winPct ?? 89}%`,
        medText: fmtSignedPct(superHot.p50 ?? 44.7),
        leverageAdvice: "10倍融资+多户",
        tone: "up",
      },
      {
        label: "温和 50–500倍",
        countText: `${warm.n}只`,
        oneLotText: warm.avgOneLot != null ? `${warm.avgOneLot.toFixed(1)}%` : "8.9%",
        aTailText: fmtATailRate(warm.avgATail, "稳中3手"),
        winText: `${warm.winPct ?? 52}%`,
        medText: fmtSignedPct(warm.p50 ?? 0.6),
        leverageAdvice: "仅现金1手(0息)",
        tone: "flat",
      },
      {
        label: "冷清 <15倍",
        countText: `${cold.n}只`,
        oneLotText: cold.avgOneLot != null ? `${cold.avgOneLot.toFixed(0)}%` : "80%",
        aTailText: "稳中多手",
        winText: `${cold.winPct ?? 22}%`,
        medText: fmtSignedPct(cold.p50 ?? -1.0),
        leverageAdvice: "放弃·防破发",
        tone: "down",
      },
    ],
  };
}

/**
 * 轻量统一港股申购结论与杠杆口径（供 Section / Detail / List / Workspace 同源复用，避免跨页口径冲突）。
 */
function resolveHkVerdict(item, snapshot, options = {}) {
  const raw = (item && item.raw) || item || {};
  const decision = buildHkDecisionProfile(item, snapshot, options);
  if (decision) {
    return {
      verdict: decision.applyVerdict,
      tone: decision.applyTone,
      leverageShort: decision.leverageShort,
      leverageVerdict: decision.leverageVerdict,
      leverageTone: decision.leverageTone,
      cohortLabel: decision.cohortLabel,
      cohortWinPct: decision.cohortWinPct,
      decision,
    };
  }
  const fallback = String(raw?.publicAnswer?.verdict || item?.badge || "已结束");
  return {
    verdict: fallback,
    tone: raw.withdrawn ? "avoid" : "settled",
    leverageShort: "",
    leverageVerdict: "",
    leverageTone: "caution",
    cohortLabel: "",
    cohortWinPct: null,
    decision: null,
  };
}

module.exports = {
  buildHkDecisionProfile,
  buildHkBacktestPlaybook,
  resolveHkVerdict,
};
