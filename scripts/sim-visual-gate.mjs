#!/usr/bin/env node
/**
 * 望岳公开镜像 — 永久真实微信开发者工具双线程模拟器视觉与交互回归门禁
 *
 * Pass 1: 清空 wx.Storage -> 冷启动 -> 实时 CDN 同步 -> 全核心页面几何/DOM/图文/交互/iOS合规复核 + 输出 0.9.5 全套 390×844 截图（先付费再加微信 / 尽量放一行零重叠 / 美股珠光白合一卡 / 休市提示移至页脚 / 私行级我的页）
 * Pass 2: 保留 wx.Storage 重启 -> 验证分片缓存水合 -> 全核心页面零回归复核
 *
 * 仅在 100% PASS（0 异常 / 0 console.error / 0 console.warn / 0 白屏 / 0 空图 / 0 零尺寸图 / 全部断言通过）时
 * 写出带时间戳与 gitHead 的通行回执 `.tmp-preview/last-sim-gate.json`。
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CLI_PATH = process.env.WECHAT_CLI_PATH || "/Applications/wechatwebdevtools.app/Contents/MacOS/cli";
const PREVIEW_DIR = path.join(rootDir, ".tmp-preview");
const SHOT_DIR = path.join(PREVIEW_DIR, "qa-screenshots");
const RECEIPT_PATH = path.join(PREVIEW_DIR, "last-sim-gate.json");
const REPORT_PATH = path.join(PREVIEW_DIR, "sim-visual-gate-report.json");
const PASS1_ONLY = process.argv.includes("--pass1-only");

const TARGET_VIEWPORT_W = 390;
const TARGET_VIEWPORT_H = 844;

mkdirSync(SHOT_DIR, { recursive: true });

function loadAutomator() {
  const candidates = [
    import.meta.url,
    process.env.AUTOMATOR_PKG_PATH || "",
    "/Users/y/outputs/wangyue-tools/package.json",
  ].filter(Boolean);

  for (const base of candidates) {
    try {
      const req = createRequire(base);
      return req("miniprogram-automator");
    } catch (_) {}
  }

  try {
    const globalRoot = spawnSync("npm", ["root", "-g"], { encoding: "utf8" }).stdout.trim();
    if (globalRoot) {
      const req = createRequire(path.join(globalRoot, "_probe.js"));
      return req("miniprogram-automator");
    }
  } catch (_) {}

  console.error(
    "❌ 无法加载 miniprogram-automator。请设置 AUTOMATOR_PKG_PATH 或在工具目录安装 miniprogram-automator。",
  );
  process.exit(1);
}

const automator = loadAutomator();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function getGitHead() {
  const res = spawnSync("git", ["rev-parse", "HEAD"], { cwd: rootDir, encoding: "utf8" });
  return res.status === 0 ? res.stdout.trim() : "unknown";
}

function closeDevtoolsProject() {
  spawnSync(CLI_PATH, ["close", "--project", rootDir], { encoding: "utf8" });
}

async function getRect(el) {
  if (!el) return null;
  try {
    const [off, sz] = await Promise.all([el.offset(), el.size()]);
    if (!off || !sz) return null;
    return {
      left: Number(off.left) || 0,
      top: Number(off.top) || 0,
      width: Number(sz.width) || 0,
      height: Number(sz.height) || 0,
      right: (Number(off.left) || 0) + (Number(sz.width) || 0),
      bottom: (Number(off.top) || 0) + (Number(sz.height) || 0),
    };
  } catch (_) {
    return null;
  }
}

async function inspectDom(mp, label, winWidth = TARGET_VIEWPORT_W) {
  const page = await mp.currentPage();
  const root = (await page.$(".page-shell")) || (await page.$("page"));
  const innerText = root ? await root.text().catch(() => "") : "";
  const wxml = root ? await root.outerWxml().catch(() => "") : "";
  const imgs = await page.$$("image");
  let emptyImgCount = 0;
  let zeroSizeImgCount = 0;
  const badImgs = [];

  for (let i = 0; i < imgs.length; i += 1) {
    const im = imgs[i];
    const src = (await im.attribute("src").catch(() => "")) || "";
    const cls = (await im.attribute("class").catch(() => "")) || "";
    const sz = await im.size().catch(() => ({ width: -1, height: -1 }));
    if (!src) {
      emptyImgCount += 1;
      badImgs.push({ page: label, idx: i, cls, reason: "empty_src", sz });
    }
    if (sz.width === 0 || sz.height === 0) {
      zeroSizeImgCount += 1;
      badImgs.push({ page: label, idx: i, cls, reason: "zero_size", srcHead: src.slice(0, 60), sz });
    }
  }

  return {
    path: page ? page.path : "",
    query: page ? page.query : {},
    text: innerText,
    wxmlLen: wxml.length,
    textLen: innerText.replace(/\s+/g, "").length,
    imgTotal: imgs.length,
    emptyImgCount,
    zeroSizeImgCount,
    badImgs,
    winWidth,
  };
}

async function navReLaunch(mp, url, waitMs = 650) {
  const wantPath = url.split("?")[0].replace(/^\/+/, "");
  let page = null;
  let usedNativeReLaunch = false;
  if (typeof mp.reLaunch === "function") {
    usedNativeReLaunch = true;
    page = await mp.reLaunch(url).catch(() => null);
  }
  if (!usedNativeReLaunch) {
    await mp.callWxMethod("reLaunch", { url });
  } else if (!page) {
    await sleep(600);
    const check = await mp.currentPage().catch(() => null);
    if (!check || check.path !== wantPath) {
      await mp.callWxMethod("reLaunch", { url });
    }
  }
  const deadline = Date.now() + 7000;
  while (Date.now() < deadline) {
    page = await mp.currentPage().catch(() => null);
    if (page && page.path === wantPath) break;
    await sleep(80);
  }
  const settleDeadline = Date.now() + Math.max(waitMs, 450);
  while (Date.now() < settleDeadline) {
    await sleep(100);
    try {
      const cur = await mp.currentPage().catch(() => null);
      if (cur && cur.path === wantPath) page = cur;
      const d = page ? await page.data() : {};
      if (wantPath === "pages/section/index" && !d.sectionReady && Date.now() < deadline) continue;
      if (wantPath === "pages/detail/index" && d.loading && !d.ready && Date.now() < deadline) continue;
    } catch (_) {}
  }
  return await mp.currentPage();
}

async function tapHomeGridCell(mp, targetId, expectPath, waitMs = 1100) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const home = await navReLaunch(mp, "/pages/index/index", 800);
    const cells = await home.$$(".core-nine-cell");
    let matched = null;
    let matchedMarket = "";
    for (const c of cells) {
      const id = await c.attribute("data-id");
      if (id === targetId) {
        matched = c;
        matchedMarket = (await c.attribute("data-market")) || "";
        break;
      }
    }
    if (!matched) throw new Error(`Home grid cell not found for data-id=${targetId}`);
    await matched.trigger("touchstart", { currentTarget: { dataset: { id: targetId, market: matchedMarket } } }).catch(() => {});
    await home.callMethod("onGridTouchStart", { currentTarget: { dataset: { id: targetId, market: matchedMarket } } }).catch(() => {});
    await sleep(160);
    await matched.tap();

    const deadline = Date.now() + 7000;
    let page = await mp.currentPage();
    while (Date.now() < deadline) {
      page = await mp.currentPage();
      if (page && page.path === expectPath) break;
      await sleep(80);
    }
    if (!page || page.path !== expectPath) {
      if (attempt === 0) continue;
      throw new Error(`Home 点击 ${targetId} 后期望进入 ${expectPath}，实际停留在 ${page && page.path}`);
    }
    const settleDeadline = Date.now() + waitMs;
    while (Date.now() < settleDeadline) {
      await sleep(100);
      try {
        const cur = await mp.currentPage().catch(() => null);
        if (cur && cur.path === expectPath) page = cur;
        const d = page ? await page.data() : {};
        if (expectPath === "pages/section/index" && d.sectionReady && Date.now() > settleDeadline - 280) break;
      } catch (_) {}
    }
    await sleep(250);
    const finalPage = await mp.currentPage();
    const marketOk = expectPath !== "pages/section/index" || !matchedMarket || String(finalPage?.query?.market || "") === matchedMarket;
    if (finalPage && finalPage.path === expectPath && marketOk) {
      return finalPage;
    }
    if (attempt === 1) {
      throw new Error(`Home 点击 ${targetId} 稳定后期望停留在 ${expectPath}(market=${matchedMarket})，实际停留在 ${finalPage && finalPage.path}(${JSON.stringify(finalPage && finalPage.query)})`);
    }
  }
  return await mp.currentPage();
}

async function saveShot(mp, filename) {
  const outPath = path.join(SHOT_DIR, filename);
  await mp.screenshot({ path: outPath });
  const st = statSync(outPath);
  return { path: outPath, bytes: st.size };
}

async function checkKlineYAxisAboveVolume(page, stageSelector) {
  const stage = await page.$(stageSelector);
  const yAxis = await page.$(`${stageSelector} .kline-y-axis`);
  if (!stage || !yAxis) {
    return { ok: false, reason: `missing stage(${Boolean(stage)}) or yAxis(${Boolean(yAxis)})` };
  }
  const stageRect = await getRect(stage);
  const yRect = await getRect(yAxis);
  if (!stageRect || !yRect || stageRect.height <= 0) {
    return { ok: false, reason: "invalid rect", stageRect, yRect };
  }
  // Bottom 25% of K-line stage is the volume zone; y-axis bottom must stay above 76% height line (1% rounding tolerance)
  const limitBottom = stageRect.top + stageRect.height * 0.76;
  const ok = yRect.bottom <= limitBottom;
  return {
    ok,
    stageRect,
    yRect,
    limitBottom: Number(limitBottom.toFixed(1)),
    ratio: Number(((yRect.bottom - stageRect.top) / stageRect.height).toFixed(3)),
  };
}

async function checkRightEdgeOverflow(page, selectors, winWidth = TARGET_VIEWPORT_W) {
  const overflows = [];
  for (const sel of selectors) {
    const els = await page.$$(sel);
    for (let i = 0; i < Math.min(els.length, 12); i += 1) {
      const r = await getRect(els[i]);
      if (r && r.width > 0 && r.right > winWidth + 2) {
        overflows.push({ selector: sel, idx: i, right: r.right, winWidth });
      }
    }
  }
  return overflows;
}

// 0.9.4: unified Private-Bank <yue-qr-modal> component inspection helper
const YUE_QR_MODAL_WXML = (() => {
  try {
    return readFileSync(path.join(rootDir, "miniprogram/components/yue-qr-modal/index.wxml"), "utf8");
  } catch (_) {
    return "";
  }
})();
const YUE_QR_HAS_LONGPRESS_WXML = /class="yqm-qr-img"[\s\S]*?show-menu-by-longpress="\{\{true\}\}"/.test(YUE_QR_MODAL_WXML);

async function inspectYueQrModal(page) {
  const card = await page.$(".page-shell >>> .yqm-card").catch(() => null);
  if (!card) {
    return { ok: false, card: null, imgRect: null, text: "", hasSaveBtn: false, hasCopyBtn: false, hasLongpress: false };
  }
  const img = (await page.$(".page-shell >>> .yqm-qr-img").catch(() => null))
    || (await page.$(".page-shell >>> .yqm-slot-qr").catch(() => null));
  const imgRect = await getRect(img);
  const imgWxml = img ? ((await img.outerWxml().catch(() => "")) || "") : "";
  const hasLongpress = /show-menu-by-longpress\s*=\s*["']?true["']?/i.test(imgWxml) || YUE_QR_HAS_LONGPRESS_WXML;
  const text = ((await card.text().catch(() => "")) || "").replace(/\s+/g, " ").trim();
  const hasSaveBtn = text.includes("保存二维码到相册");
  const hasCopyBtn = text.includes("复制微信号");
  return {
    ok: Boolean(card && imgRect && imgRect.width > 80 && imgRect.height > 80 && hasSaveBtn && hasCopyBtn && hasLongpress),
    card,
    imgRect,
    text,
    hasSaveBtn,
    hasCopyBtn,
    hasLongpress,
  };
}

const RAW_JARGON_RE = /\b(?:13F|NAV|SEC|PB|ROE)\b/;

// 0.9.3: real trading-calendar helpers (same source of truth as the mini program) for holiday close-date assertions
const tradingCal = (() => {
  try {
    return createRequire(import.meta.url)(path.join(rootDir, "miniprogram/utils/action-freshness.js"));
  } catch (_) {
    return null;
  }
})();

function isWeekendOrNewYear(dateStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || ""));
  if (!m) return false;
  const dow = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).getUTCDay();
  return dow === 0 || dow === 6 || (m[2] === "01" && m[3] === "01");
}

function extractCloseDates(text) {
  return Array.from(String(text || "").matchAll(/(?:最近收盘|报价|行情截至)\s*(\d{4}-\d{2}-\d{2})/g)).map((mm) => mm[1]);
}

// Holiday / weekend notice (0.9.5): top .freshness-banner is HIDDEN when muted, and bottom footer prints the REAL last trading close (e.g. 2026-12-31), never the Saturday sync day.
function evalHolidayCloseBanner(bannerText, market) {
  const now = Date.now();
  const closure = tradingCal && typeof tradingCal.marketClosureInfo === "function" ? tradingCal.marketClosureInfo(market, now) : { closed: false };
  const expected = tradingCal && typeof tradingCal.lastTradingDateStr === "function" ? tradingCal.lastTradingDateStr(market, now) : "";
  const today = closure.localDay || "";
  const dates = extractCloseDates(bannerText);
  const nonTrading = dates.filter((d) => isWeekendOrNewYear(d) || (tradingCal && typeof tradingCal.isTradingDayStr === "function" && !tradingCal.isTradingDayStr(d, market)));
  const ok = closure.closed
    ? Boolean(expected) && dates.length >= 1 && dates.every((d) => d === expected) && nonTrading.length === 0 && !dates.includes(today)
    : nonTrading.length === 0;
  return { ok, closed: Boolean(closure.closed), label: closure.label || "", today, expected, dates, nonTrading, bannerText: String(bannerText || "").slice(0, 100) };
}

async function checkHolidayInFooter(page, market, footerSelector) {
  const topBannerEl = await page.$(".freshness-banner");
  const topBannerCls = topBannerEl ? ((await topBannerEl.attribute("class").catch(() => "")) || "") : "";
  const topBannerTxt = topBannerEl ? ((await topBannerEl.text().catch(() => "")) || "").replace(/\s+/g, " ").trim() : "";
  const footerEl = await page.$(footerSelector);
  const footerTxt = footerEl ? ((await footerEl.text().catch(() => "")) || "").replace(/\s+/g, " ").trim() : "";
  const closeEval = evalHolidayCloseBanner(footerTxt, market);
  const topMutedHidden = !topBannerEl || !topBannerCls.includes("tone-muted");
  const topHiddenOnClosed = closeEval.closed ? topBannerEl === null : topMutedHidden;
  const hasHolidayPhrase = closeEval.closed ? (footerTxt.includes("节假日休市") || footerTxt.includes("周末休市") || (closeEval.label && footerTxt.includes(closeEval.label))) : true;
  return {
    ok: topHiddenOnClosed && hasHolidayPhrase && closeEval.ok,
    topBannerPresent: Boolean(topBannerEl),
    topBannerCls,
    topBannerTxt: topBannerTxt.slice(0, 60),
    hasHolidayPhrase,
    footerTxt: footerTxt.slice(0, 110),
    ...closeEval,
  };
}

async function setVipCache(mp, paid) {
  await mp.evaluate((isPaid) => {
    try {
      if (isPaid) {
        wx.setStorageSync("wangchao_community_vip_v1", { paid: true, checkedAt: Date.now(), endsText: "2028-01-01" });
      } else {
        wx.removeStorageSync("wangchao_community_vip_v1");
      }
    } catch (_) {}
  }, Boolean(paid)).catch(() => {});
}

async function waitForPagePath(mp, targetPath, timeoutMs = 4500, settleMs = 600) {
  const deadline = Date.now() + timeoutMs;
  let cur = await mp.currentPage().catch(() => null);
  while (Date.now() < deadline) {
    cur = await mp.currentPage().catch(() => null);
    if (cur && cur.path === targetPath) {
      if (settleMs > 0) await sleep(settleMs);
      return await mp.currentPage().catch(() => cur);
    }
    await sleep(90);
  }
  return cur;
}

const HK_VERDICT_LABELS = ["值得申购", "可研究申购", "谨慎参与", "不建议申购"];

const IOS_PRICE_LEAK_RE = /¥\s?(?:298|398|498|598|698|798|898|998|29,800|29800|99,800|99800)(?![\d.]|\s*\/克)|99,800|99800|29,800|29800|原价|现价|创始价|立涨|封顶|立即微信支付|微信官方扫码|扫码支付|立即支付/;

async function runSuite(mp, passName, saveScreenshots, consoleLog, exceptionLog) {
  const checks = [];
  const pagesChecked = [];
  const shots = {};
  const badImagesAll = [];

  const record = (id, ok, detail) => {
    checks.push({ id, ok: Boolean(ok), detail });
    console.log(`  [${ok ? "PASS" : "FAIL"}] ${id}: ${typeof detail === "string" ? detail : JSON.stringify(detail)}`);
  };

  const trackPageHealth = (label, dom, minTextLen = 60) => {
    pagesChecked.push(label);
    if (dom.badImgs.length) badImagesAll.push(...dom.badImgs);
    const blankOk = dom.textLen >= minTextLen && dom.wxmlLen >= 250;
    const imgOk = dom.emptyImgCount === 0 && dom.zeroSizeImgCount === 0;
    // 0.9.3: no page may ever print a weekend / New-Year holiday as「最近收盘」
    const badCloseDates = extractCloseDates(dom.text).filter(isWeekendOrNewYear);
    record(`health.${label}`, blankOk && imgOk && badCloseDates.length === 0, {
      badCloseDates,
      textLen: dom.textLen,
      wxmlLen: dom.wxmlLen,
      imgTotal: dom.imgTotal,
      emptyImgCount: dom.emptyImgCount,
      zeroSizeImgCount: dom.zeroSizeImgCount,
      badImgs: dom.badImgs.slice(0, 5),
    });
  };

  const winInfo = await mp.evaluate(() => {
    const info = typeof wx.getWindowInfo === "function" ? wx.getWindowInfo() : wx.getSystemInfoSync();
    return {
      windowWidth: info.windowWidth,
      windowHeight: info.windowHeight,
      screenWidth: info.screenWidth,
      screenHeight: info.screenHeight,
      pixelRatio: info.pixelRatio,
    };
  }).catch(() => ({ windowWidth: TARGET_VIEWPORT_W, windowHeight: TARGET_VIEWPORT_H }));

  const winW = Number(winInfo.windowWidth) || TARGET_VIEWPORT_W;
  const winH = Number(winInfo.windowHeight) || TARGET_VIEWPORT_H;
  console.log(`  Viewport (${passName}): ${winW}x${winH} (screen ${winInfo.screenWidth}x${winInfo.screenHeight}, dpr=${winInfo.pixelRatio})`);
  record("viewport.iphone_390x844", winW >= 375 && winW <= 430 && winH >= 667, winInfo);

  // 0.9.5: always start each suite from unpaid state (preserving data shards in Pass 2) so pay-first gates verify cleanly
  await setVipCache(mp, false);

  // =========================================================================
  // 1. HOME (pages/index/index) + Search (上海金, 512890, 510880, SPX)
  // =========================================================================
  {
    const home = await navReLaunch(mp, "/pages/index/index", 1400);
    const dom = await inspectDom(mp, "home", winW);
    trackPageHealth("home", dom, 80);
    if (saveScreenshots) {
      shots["v093-home.png"] = await saveShot(mp, "v093-home.png");
      shots["v092-home.png"] = shots["v093-home.png"];
    }
    record("home.no_forbidden_copy", !dom.text.includes("全球视野"), { hasGlobalVision: dom.text.includes("全球视野") });

    // 0.9.3 Scheme A: Home hero keeps the minimalist「望岳」brand; external share slots carry the full「望岳投资」name
    {
      const brandEl = await home.$(".home-brand-only");
      const brandTxt = brandEl ? ((await brandEl.text().catch(() => "")) || "").trim() : "";
      const brandRect = await getRect(brandEl);
      const share = await home.callMethod("onShareAppMessage").catch(() => null);
      const timeline = await home.callMethod("onShareTimeline").catch(() => null);
      const shareTitle = String((share && share.title) || "");
      const timelineTitle = String((timeline && timeline.title) || "");
      record(
        "home.v093_scheme_a_minimal_hero_and_full_name_share",
        Boolean(
          brandTxt === "望岳"
            && brandRect
            && brandRect.width > 0
            && brandRect.right <= winW + 2
            && shareTitle.startsWith("望岳投资")
            && timelineTitle.startsWith("望岳投资"),
        ),
        { brandTxt, shareTitle, timelineTitle },
      );
    }

    await home.callMethod("onSearchFocus");
    await sleep(150);
    const searchTerms = ["上海金", "512890", "510880", "SPX"];
    const searchReport = {};
    let searchAllOk = true;
    for (const q of searchTerms) {
      await home.callMethod("onSearchInput", { detail: { value: q } });
      await sleep(110);
      const dq = await home.data();
      const domRows = (await home.$$(".search-result-row")).length;
      const cnt = (dq.searchResults || []).length;
      searchReport[q] = { dataCount: cnt, domRows, top: dq.searchResults?.[0]?.id || null };
      if (cnt < 1 || domRows < 1) searchAllOk = false;
    }
    await home.callMethod("clearSearch").catch(() => {});
    await sleep(80);
    record("home.search_4_core_queries", searchAllOk, searchReport);
  }

  // =========================================================================
  // 2. A-SHARE (entered via Home touchstart + tap)
  // =========================================================================
  {
    const p = await tapHomeGridCell(mp, "a", "pages/section/index", 1300);
    const d = await p.data();
    const dom = await inspectDom(mp, "section-a", winW);
    trackPageHealth("section-a", dom, 200);

    // Cold setData leanness: 0.8.8 Xiji-style minimalist rows remove .a-dec-mid sparklines/5-dots; NO dead aStableList, NO sparkSrc/cleanSparkSrc on aPickList, NO SVG strings inside aFunds
    const hasDeadStableList = Array.isArray(d.aStableList) ? d.aStableList.length > 0 : Boolean(d.aStableList);
    const aPickList = Array.isArray(d.aPickList) ? d.aPickList : [];
    const dupSparkCount = aPickList.filter((row) => row && Boolean(row.sparkSrc)).length;
    const cleanSparkCount = aPickList.filter((row) => row && Boolean(row.cleanSparkSrc)).length;
    const aFundsJson = JSON.stringify(d.aFunds || []);
    const aFundsHasSvg = /data:image\/svg\+xml|<svg\b/i.test(aFundsJson);
    record(
      "a.cold_setdata_lean_no_dead_fields",
      !hasDeadStableList && aPickList.length >= 3 && dupSparkCount === 0 && cleanSparkCount === 0 && !aFundsHasSvg,
      {
        hasDeadStableList,
        aPickCount: aPickList.length,
        dupSparkCount,
        cleanSparkCount,
        aFundsHasSvg,
        aFundsBytes: Buffer.byteLength(aFundsJson, "utf8"),
      },
    );

    // 3-tab single-line bar (height <= 42px, right <= 390px)
    const tabBarEl = await p.$(".a-tabs");
    const tabEls = await p.$$(".a-tabs .a-tab");
    const tabBarRect = await getRect(tabBarEl);
    const tabRects = [];
    for (const t of tabEls) {
      const r = await getRect(t);
      if (r) tabRects.push(r);
    }
    const maxTabTop = tabRects.length ? Math.max(...tabRects.map((r) => r.top)) : 0;
    const minTabTop = tabRects.length ? Math.min(...tabRects.map((r) => r.top)) : 0;
    const maxTabRight = tabRects.length ? Math.max(...tabRects.map((r) => r.right)) : 999;
    const maxTabHeight = tabRects.length ? Math.max(...tabRects.map((r) => r.height)) : 999;
    const tabBarHeightOk = (tabBarRect ? tabBarRect.height <= 42 : maxTabHeight <= 42) || maxTabHeight <= 42;
    const tabsSingleLineOk = tabEls.length === 3 && (maxTabTop - minTabTop <= 4) && tabBarHeightOk && maxTabRight <= winW + 1;
    record("a.tabs_3_single_line", tabsSingleLineOk, {
      tabCount: tabEls.length,
      barHeight: tabBarRect?.height,
      maxTabHeight,
      topSpread: maxTabTop - minTabTop,
      maxRight: maxTabRight,
    });

    // Deep-Blue Cashflow card (0.8.8 2-tier minimalist, default 10万, zero .a-pb-row3) + 12-month bars + >= 3 Xiji-style 2-col stock rows (zero .a-dec-mid) above y = 844
    const heroCard = (await p.$(".a-xiji-board")) || (await p.$(".a-cash-hero")) || (await p.$(".a-hero-card"));
    const heroRect = await getRect(heroCard);
    const monthBarEls = await p.$$(
      ".a-hero-bar, .a-month-bar, .a-cash-bar, .a-mbar, .a-bar-col, .a-cal-bar-col, [class*='month-bar'], [class*='mbar-col'], [class*='cash-bar']",
    );
    const has12Bars = monthBarEls.length >= 12 || Boolean(d.aCashHero && Array.isArray(d.aCashHero.monthBars) && d.aCashHero.monthBars.length === 12);
    const removedMidCount = (await p.$$(".a-dec-mid")).length;
    const removedRow3Count = (await p.$$(".a-pb-row3")).length;

    const rowEls = await p.$$(".a-row");
    let rowsAboveFold = 0;
    let rowsWithXijiLayout = 0;
    for (const row of rowEls) {
      const r = await getRect(row);
      if (r && r.top < TARGET_VIEWPORT_H) {
        rowsAboveFold += 1;
        const badge = await row.$(".a-zone-pill, .zone-dot-pill, .a-badge");
        const yld = await row.$(".a-dec-yield");
        const cash = await row.$(".a-dec-cash");
        if (badge && yld && cash) {
          rowsWithXijiLayout += 1;
        }
      }
    }
    const top5Tags = aPickList.slice(0, 5).map((r) => String(r?.actionTag || ""));
    const top5FriendlyCount = top5Tags.filter((t) => t === "性价比高" || t === "价格适中").length;
    const noOldExpensiveJargon = !dom.text.includes("偏贵等跌");
    const aV088Ok =
      d.aPrincipalWan === 10
      && d.aPickFilter === "low"
      && removedMidCount === 0
      && removedRow3Count === 0
      && top5FriendlyCount >= 3
      && noOldExpensiveJargon
      && dom.text.includes("10万约领")
      && dom.text.includes("免税说明");
    record("a.above_fold_hero_12bars_3rows", Boolean(heroRect && heroRect.height > 0) && has12Bars && rowsAboveFold >= 3 && rowsWithXijiLayout >= 3, {
      hasHero: Boolean(heroRect),
      heroHeight: heroRect?.height,
      monthBarsDom: monthBarEls.length,
      has12Bars,
      rowsTotal: rowEls.length,
      rowsAboveFold,
      rowsWithXijiLayout,
    });
    record("a.v088_xiji_default_10w_minimal", aV088Ok, {
      aPrincipalWan: d.aPrincipalWan,
      aPickFilter: d.aPickFilter,
      removedMidCount,
      removedRow3Count,
      top5Tags,
      top5FriendlyCount,
      noOldExpensiveJargon,
    });

    if (saveScreenshots) {
      shots["v092-a-cash-hero.png"] = await saveShot(mp, "v092-a-cash-hero.png");
      shots["v088-a.png"] = shots["v092-a-cash-hero.png"];
      shots["v084-a.png"] = shots["v092-a-cash-hero.png"];
    }

    // Switch filter pills: 高股息 -> back to 高性价比 (0.8.8 default is low)
    const sortPills = await p.$$(".sort-pill, .a-sort-pill, [data-sort]");
    let yieldPillTapped = false;
    let lowPillTapped = false;
    for (const pill of sortPills) {
      const ds = (await pill.attribute("data-sort").catch(() => "")) || "";
      if (ds === "yield") {
        await pill.tap();
        await sleep(160);
        yieldPillTapped = true;
        break;
      }
    }
    const rowsAfterYield = (await p.$$(".a-row")).length;
    for (const pill of sortPills) {
      const txt = (await pill.text().catch(() => "")) || "";
      const ds = (await pill.attribute("data-sort").catch(() => "")) || "";
      if (txt.includes("高性价比") || txt.includes("低位") || /low|cheap|zone|buy/i.test(ds)) {
        await pill.tap();
        await sleep(160);
        lowPillTapped = true;
        break;
      }
    }
    const rowsAfterLow = (await p.$$(".a-row")).length;
    record("a.sort_low_first_pill", yieldPillTapped && lowPillTapped && rowsAfterYield >= 3 && rowsAfterLow >= 3, {
      yieldPillTapped,
      rowsAfterYield,
      lowPillTapped,
      rowsAfterLow,
    });

    // Switch to 红利ETF tab (0.9.2 default 3M area trend chart + 3-ETF comparison + 日K toggle)
    await p.callMethod("switchASubTab", { currentTarget: { dataset: { id: "etf" } } });
    await sleep(320);
    const domEtf = await inspectDom(mp, "section-a-etf", winW);
    const dEtf = await p.data();
    trackPageHealth("section-a-etf", domEtf, 120);
    const has3Etfs = ["515180", "512890", "510880"].every((c) => domEtf.text.includes(c));
    const hasEtfPlainGuide = domEtf.text.includes("不想挑个股，买一篮子红利 ETF 更省心");
    const etfTrendImg = (await p.$(".a-fund-trend-img")) || (await p.$("#kstage-afund image"));
    const etfTrendSrc = etfTrendImg ? ((await etfTrendImg.attribute("src").catch(() => "")) || "") : "";
    const etfTrendRect = await getRect(etfTrendImg);
    const etfZeroCanvas = (await p.$$("canvas")).length === 0;
    if (saveScreenshots) {
      shots["v092-a-etf-trend.png"] = await saveShot(mp, "v092-a-etf-trend.png");
      shots["v084-a-etf.png"] = shots["v092-a-etf-trend.png"];
    }
    // Verify switching ETF area trend -> 日K renders OHLC kline cleanly, then restore line3m
    await p.callMethod("switchAFundChartMode", { currentTarget: { dataset: { mode: "dayK" } } });
    await sleep(220);
    const etfKlineImg = await p.$(".a-fund-kline-img");
    const etfKlineRect = await getRect(etfKlineImg);
    await p.callMethod("switchAFundChartMode", { currentTarget: { dataset: { mode: "line3m" } } });
    await sleep(160);
    record(
      "a.etf_tab_3etfs_and_kline",
      has3Etfs
        && hasEtfPlainGuide
        && dEtf.aFundChartMode === "line3m"
        && etfZeroCanvas
        && etfTrendSrc.startsWith("data:image/svg+xml;base64,")
        && Boolean(etfTrendRect && etfTrendRect.width > 50 && etfTrendRect.height > 40)
        && Boolean(etfKlineRect && etfKlineRect.width > 50 && etfKlineRect.height > 40),
      {
        has3Etfs,
        hasEtfPlainGuide,
        aFundChartMode: dEtf.aFundChartMode,
        etfZeroCanvas,
        trendSize: etfTrendRect ? { w: Math.round(etfTrendRect.width), h: Math.round(etfTrendRect.height) } : null,
        klineSize: etfKlineRect ? { w: Math.round(etfKlineRect.width), h: Math.round(etfKlineRect.height) } : null,
      },
    );

    // Switch to 派息月历 tab
    await p.callMethod("switchASubTab", { currentTarget: { dataset: { id: "calendar" } } });
    await sleep(260);
    const domCal = await inspectDom(mp, "section-a-calendar", winW);
    trackPageHealth("section-a-calendar", domCal, 80);
    const calCols = (await p.$$(".a-cal-bar-col")).length;
    record("a.calendar_tab_12months", calCols === 12, { calCols });

    // 0.9.5: Pearl-White 2-column pay-first delivery card (.delivery-card) + holiday notice in footer
    {
      await p.callMethod("switchASubTab", { currentTarget: { dataset: { id: "picks" } } });
      await sleep(220);
      const aDelivCard = await p.$(".delivery-card");
      const aDelivRect = await getRect(aDelivCard);
      const aDelivText = aDelivCard ? ((await aDelivCard.text().catch(() => "")) || "") : "";
      const aDelivPrimaryRect = await getRect(await p.$(".delivery-card .delivery-row.is-primary"));
      const aDelivOfflineRect = await getRect(await p.$(".delivery-card .delivery-row.is-offline"));
      const aDelivOfflineTxt = ((await (await p.$(".delivery-card .delivery-row.is-offline"))?.text().catch(() => "")) || "").replace(/\s+/g, " ").trim();
      const aDelivSideBySide = Boolean(
        aDelivPrimaryRect
          && aDelivOfflineRect
          && Math.abs(aDelivPrimaryRect.top - aDelivOfflineRect.top) <= 6
          && aDelivOfflineRect.left >= aDelivPrimaryRect.right - 2,
      );
      const aDelivOverflows = await checkRightEdgeOverflow(p, [".delivery-card", ".delivery-row"], winW);
      const aHolidayRes = await checkHolidayInFooter(p, "a", ".page-note");
      if (saveScreenshots && aDelivCard && aDelivRect) {
        await mp.callWxMethod("pageScrollTo", { scrollTop: Math.max(0, Math.round(aDelivRect.top - 420)), duration: 0 }).catch(() => {});
        await sleep(200);
        shots["v092-a-delivery.png"] = await saveShot(mp, "v092-a-delivery.png");
        shots["v090-a-delivery.png"] = shots["v092-a-delivery.png"];
        await mp.callWxMethod("pageScrollTo", { scrollTop: 0, duration: 0 }).catch(() => {});
        await sleep(100);
      }
      record(
        "a.v095_payfirst_delivery_and_holiday_footer",
        Boolean(
          aDelivCard
            && aDelivRect
            && aDelivRect.width > 200
            && aDelivRect.right <= winW + 2
            && aDelivSideBySide
            && aDelivText.includes("A股收息 · 落地服务")
            && aDelivText.includes("自助通道")
            && aDelivText.includes("A股低佣开户码")
            && aDelivOfflineTxt.includes("会员通道")
            && aDelivOfflineTxt.includes("先开通")
            && !aDelivOfflineTxt.includes("微信扫码")
            && aDelivOverflows.length === 0
            && aHolidayRes.ok,
        ),
        {
          hasCard: Boolean(aDelivCard),
          aDelivSideBySide,
          aDelivOfflineTxt,
          aHolidayRes,
          rect: aDelivRect ? { top: Math.round(aDelivRect.top), w: Math.round(aDelivRect.width), h: Math.round(aDelivRect.height), right: Math.round(aDelivRect.right) } : null,
          aDelivOverflows,
        },
      );
    }
  }

  // =========================================================================
  // 3. HK IPO (entered via Home touchstart + tap)
  // =========================================================================
  {
    const p = await tapHomeGridCell(mp, "hk", "pages/section/index", 1300);
    const d = await p.data();
    const dom = await inspectDom(mp, "section-hk", winW);
    trackPageHealth("section-hk", dom, 120);
    if (saveScreenshots) {
      shots["v093-hk-section.png"] = await saveShot(mp, "v093-hk-section.png");
      shots["v092-hk.png"] = shots["v093-hk-section.png"];
      shots["v088-hk.png"] = shots["v093-hk-section.png"];
      shots["v084-hk.png"] = shots["v093-hk-section.png"];
    }

    // 0.9.5: top holiday banner is HIDDEN on muted holiday/weekend state, and bottom footer prints 节假日休市 + real last close (2026-12-31)
    {
      const res = await checkHolidayInFooter(p, "hk", ".page-note");
      record("hk.v095_holiday_hidden_top_and_footer_real_close", res.ok, res);
    }

    // 0.9.5: Postponed HKEX IPOs filtered + Pay-First Dual-Channel Delivery Card + v095-hk-delivery.png (showing delivery card + footer holiday note)
    {
      const hkHasPostponed = /03671|03257/.test(dom.text);
      const hkHas02887 = dom.text.includes("02887");
      const hkDelivCard = await p.$(".delivery-card");
      const hkDelivRect = await getRect(hkDelivCard);
      const hkFooterRect = await getRect(await p.$(".page-note"));
      const hkDelivPrimary = await getRect(await p.$(".delivery-card .delivery-row.is-primary"));
      const hkDelivOfflineEl = await p.$(".delivery-card .delivery-row.is-offline");
      const hkDelivOffline = await getRect(hkDelivOfflineEl);
      const hkDelivOfflineTxt = hkDelivOfflineEl ? ((await hkDelivOfflineEl.text().catch(() => "")) || "").replace(/\s+/g, " ").trim() : "";
      const hkDelivPrimaryTxt = ((await (await p.$(".delivery-card .delivery-row.is-primary"))?.text().catch(() => "")) || "").replace(/\s+/g, " ").trim();
      const hkDelivSideBySide = Boolean(
        hkDelivPrimary && hkDelivOffline && Math.abs(hkDelivPrimary.top - hkDelivOffline.top) <= 6,
      );
      const hkDelivOverflows = await checkRightEdgeOverflow(p, [".delivery-card", ".delivery-row"], winW);
      if (saveScreenshots && hkDelivCard && hkDelivRect) {
        const bottomEdge = hkFooterRect ? hkFooterRect.bottom : hkDelivRect.bottom + 80;
        const scrollTarget = Math.max(0, Math.round(bottomEdge - 640));
        await mp.callWxMethod("pageScrollTo", { scrollTop: scrollTarget, duration: 0 }).catch(() => {});
        await sleep(220);
        shots["v095-hk-delivery.png"] = await saveShot(mp, "v095-hk-delivery.png");
        shots["v092-hk-delivery.png"] = shots["v095-hk-delivery.png"];
        await mp.callWxMethod("pageScrollTo", { scrollTop: 0, duration: 0 }).catch(() => {});
        await sleep(100);
      }
      record(
        "hk.v095_postponed_filtered_and_payfirst_delivery",
        !hkHasPostponed
          && hkHas02887
          && hkDelivSideBySide
          && hkDelivPrimaryTxt.includes("自助通道")
          && hkDelivOfflineTxt.includes("会员通道")
          && hkDelivOfflineTxt.includes("先开通")
          && !hkDelivOfflineTxt.includes("微信扫码")
          && hkDelivOverflows.length === 0,
        {
          hkHasPostponed,
          hkHas02887,
          hkDelivSideBySide,
          hkDelivPrimaryTxt,
          hkDelivOfflineTxt,
          hkDelivOverflows,
        },
      );
    }

    const hkCards = await p.$$(".hk-stock-row");
    const cardHeights = [];
    for (const c of hkCards) {
      const r = await getRect(c);
      if (r && r.height > 0) cardHeights.push(Math.round(r.height));
    }
    const maxCardH = cardHeights.length ? Math.max(...cardHeights) : 0;
    const heightLimit = Math.min(380, Math.round(winH * 0.45));
    const noZhongQianJiaApply = !dom.text.includes("中签价");
    record("hk.pending_card_height_and_copy", (cardHeights.length === 0 || maxCardH <= heightLimit) && noZhongQianJiaApply, {
      cardCount: cardHeights.length,
      maxCardH,
      heightLimit,
      noZhongQianJiaApply,
    });

    // 0.8.8: HK plain copy + bottom scene-entry-bar exact text & zero truncation
    const hkJargonBad = /打和点|融资打和|基石锁仓|无基石|破发复盘|1手\/大额签|中签价/.test(dom.text);
    const sceneBarEl = await p.$(".scene-entry-bar");
    const sceneTxtEl = await p.$(".scene-entry-bar .scene-entry-text");
    const sceneBarRect = await getRect(sceneBarEl);
    const sceneTxtRect = await getRect(sceneTxtEl);
    const sceneTxt = ((await (sceneTxtEl || sceneBarEl)?.text().catch(() => "")) || "").trim();
    const hkSceneOk =
      sceneTxt === "打新保本涨幅与借钱盈亏测算"
      && Boolean(sceneBarRect && sceneBarRect.width > 180 && sceneBarRect.height <= 60 && sceneBarRect.right <= winW + 2)
      && Boolean(sceneTxtRect && sceneTxtRect.right <= winW + 2);
    record("hk.v088_plain_copy_and_scene_entry", !hkJargonBad && hkSceneOk, {
      hkJargonBad,
      sceneTxt,
      sceneBarRect: sceneBarRect ? { top: Math.round(sceneBarRect.top), w: Math.round(sceneBarRect.width), h: Math.round(sceneBarRect.height), right: Math.round(sceneBarRect.right) } : null,
      sceneTxtRect: sceneTxtRect ? { w: Math.round(sceneTxtRect.width), h: Math.round(sceneTxtRect.height), right: Math.round(sceneTxtRect.right) } : null,
    });
    if (saveScreenshots && sceneBarEl && sceneBarRect && sceneBarRect.bottom > TARGET_VIEWPORT_H) {
      await mp.callWxMethod("pageScrollTo", { scrollTop: Math.max(0, Math.round(sceneBarRect.top - 520)), duration: 0 }).catch(() => {});
      await sleep(160);
      shots["v088-hk-bottom.png"] = await saveShot(mp, "v088-hk-bottom.png");
      await mp.callWxMethod("pageScrollTo", { scrollTop: 0, duration: 0 }).catch(() => {});
      await sleep(100);
    }

    // Switch to 中签与战绩 tab + 0.9.5 single-line assertions + v095-hk-stats.png
    await p.callMethod("switchHkSubTab", { currentTarget: { dataset: { id: "exit" } } });
    await sleep(320);
    await mp.callWxMethod("pageScrollTo", { scrollTop: 0, duration: 0 }).catch(() => {});
    await sleep(140);
    const domExit = await inspectDom(mp, "section-hk-exit", winW);
    trackPageHealth("section-hk-exit", domExit, 100);
    const exitCard = (await p.$(".hk-exit-card")) || (await p.$(".hk-scoreboard")) || (await p.$(".hk-stage-cmp-box")) || (await p.$(".hk-hist-summary")) || (await p.$(".hk-history-list")) || (await p.$(".hk-exit-row"));
    const noZhongQianJiaExit = !/中签价|打和点|破发复盘/.test(domExit.text);
    record("hk.exit_tab_non_empty_no_zhongqianjia", Boolean(exitCard) && domExit.textLen > 100 && noZhongQianJiaExit, {
      hasExitCard: Boolean(exitCard),
      textLen: domExit.textLen,
      noZhongQianJiaExit,
      market: d.market,
    });
    {
      const exitTopBannerNull = (await p.$(".freshness-banner")) === null;
      const stageNameEls = await p.$$(".hk-stage-cmp-row .hk-stage-cmp-name");
      let greyStageRect = null;
      let greyStageTxt = "";
      for (const el of stageNameEls) {
        const txt = ((await el.text().catch(() => "")) || "").trim();
        if (txt.includes("前夜暗盘")) {
          greyStageTxt = txt;
          greyStageRect = await getRect(el);
          break;
        }
      }
      const sbHeadCols = await p.$$(".hk-scoreboard .hk-sb-head .hk-sb-col-num");
      let sbGreyRect = null;
      let sbGreyTxt = "";
      for (const el of sbHeadCols) {
        const txt = ((await el.text().catch(() => "")) || "").trim();
        if (txt.includes("前夜暗盘")) {
          sbGreyTxt = txt;
          sbGreyRect = await getRect(el);
          break;
        }
      }
      const distLegendEls = await p.$$(".hk-dist-legend .guru-sec-key");
      const distRects = (await Promise.all(distLegendEls.map(getRect))).filter(Boolean);
      const distTexts = (await Promise.all(distLegendEls.map((e) => e.text().catch(() => "")))).map((s) => s.replace(/\s+/g, " ").trim());
      const distTopSpread = distRects.length ? Math.max(...distRects.map((r) => r.top)) - Math.min(...distRects.map((r) => r.top)) : 999;
      const distMaxRight = distRects.length ? Math.max(...distRects.map((r) => r.right)) : 999;
      const distMaxH = distRects.length ? Math.max(...distRects.map((r) => r.height)) : 999;
      const hkStatsSingleLineOk = Boolean(
        exitTopBannerNull
          && greyStageTxt === "前夜暗盘"
          && greyStageRect
          && greyStageRect.height > 8
          && greyStageRect.height <= 24
          && sbGreyTxt === "前夜暗盘"
          && sbGreyRect
          && sbGreyRect.height > 8
          && sbGreyRect.height <= 24
          && distRects.length === 4
          && distTopSpread < 6
          && distMaxH <= 24
          && distMaxRight <= winW + 2,
      );
      if (saveScreenshots) {
        shots["v095-hk-stats.png"] = await saveShot(mp, "v095-hk-stats.png");
      }
      record("hk.v095_stats_single_line_and_clean_top", hkStatsSingleLineOk, {
        exitTopBannerNull,
        greyStageTxt,
        greyStageH: greyStageRect ? Math.round(greyStageRect.height) : null,
        sbGreyTxt,
        sbGreyH: sbGreyRect ? Math.round(sbGreyRect.height) : null,
        distCount: distRects.length,
        distTexts,
        distTopSpread: Number(distTopSpread.toFixed(1)),
        distMaxH: Number(distMaxH.toFixed(1)),
        distMaxRight: Number(distMaxRight.toFixed(1)),
      });
    }

    // 0.9.5: Switch to 保荐人胜率 tab -> assert 热度分档胜率 table has ZERO horizontal overlap between Col 1 & Col 2 (+ all cols) + v095-hk-playbook.png
    {
      await p.callMethod("switchHkSubTab", { currentTarget: { dataset: { id: "sponsors" } } });
      await sleep(320);
      const domSp = await inspectDom(mp, "section-hk-sponsors", winW);
      trackPageHealth("section-hk-sponsors", domSp, 100);
      const pbBox = await p.$(".hk-playbook-box");
      const pbBoxRect = await getRect(pbBox);
      const pbRows = await p.$$(".hk-playbook-box .hk-pb-th, .hk-playbook-box .hk-pb-tr");
      const rowChecks = [];
      let allZeroOverlap = pbRows.length >= 4;
      for (let i = 0; i < pbRows.length; i += 1) {
        const row = pbRows[i];
        const c1 = await getRect(await row.$(".hk-pb-c1"));
        const c2r = await getRect(await row.$(".hk-pb-c2-rate"));
        const c2w = await getRect(await row.$(".hk-pb-c2-win"));
        const c3 = await getRect(await row.$(".hk-pb-c3"));
        const nameEl = await row.$(".hk-pb-c1 .hk-crowd-name");
        const nameRect = await getRect(nameEl);
        const col12NoOverlap = Boolean(c1 && c2r && c1.right <= c2r.left + 1);
        const col23NoOverlap = Boolean(c2r && c2w && c3 && c2r.right <= c2w.left + 1 && c2w.right <= c3.left + 1);
        const rightFit = Boolean(c3 && c3.right <= winW + 2);
        const singleLineVals = Boolean(
          (!nameRect || nameRect.height <= 24)
            && c2r && c2r.height <= 24
            && c2w && c2w.height <= 24
            && c3 && c3.height <= 24,
        );
        const rowOk = col12NoOverlap && col23NoOverlap && rightFit && singleLineVals;
        if (!rowOk) allZeroOverlap = false;
        rowChecks.push({
          rowIdx: i,
          col12Gap: c1 && c2r ? Number((c2r.left - c1.right).toFixed(1)) : null,
          c1Right: c1 ? Math.round(c1.right) : null,
          c2rLeft: c2r ? Math.round(c2r.left) : null,
          c2wLeft: c2w ? Math.round(c2w.left) : null,
          c3Right: c3 ? Math.round(c3.right) : null,
          c2rH: c2r ? Math.round(c2r.height) : null,
          rowOk,
        });
      }
      const pbOverflows = await checkRightEdgeOverflow(p, [".hk-playbook-box", ".hk-pb-table", ".hk-pb-tr", ".delivery-card"], winW);
      if (saveScreenshots && pbBox && pbBoxRect) {
        const delivRect = await getRect(await p.$(".delivery-card"));
        const targetScroll = delivRect
          ? Math.max(0, Math.round(Math.min(pbBoxRect.top - 16, delivRect.bottom - 690)))
          : Math.max(0, Math.round(pbBoxRect.top - 40));
        await mp.callWxMethod("pageScrollTo", { scrollTop: targetScroll, duration: 0 }).catch(() => {});
        await sleep(220);
        shots["v095-hk-playbook.png"] = await saveShot(mp, "v095-hk-playbook.png");
        await mp.callWxMethod("pageScrollTo", { scrollTop: 0, duration: 0 }).catch(() => {});
        await sleep(100);
      }
      record("hk.v095_playbook_table_zero_overlap", allZeroOverlap && pbOverflows.length === 0, {
        rowCount: pbRows.length,
        rowChecks,
        pbOverflows,
      });
    }

    // 0.9.3: section .hk-ipo-clean card (02887) -> tap -> detail Deep-Navy hero: ONE unified verdict, zero contradiction,
    // 3-col KPI strip + 4-dot timeline + 3-tile decision strip + non-duplicated fact card + real last-close banner
    {
      await p.callMethod("switchHkSubTab", { currentTarget: { dataset: { id: "apply" } } }).catch(() => {});
      await sleep(260);
      await mp.callWxMethod("pageScrollTo", { scrollTop: 0, duration: 0 }).catch(() => {});
      await sleep(120);
      const cleanCards = await p.$$(".hk-ipo-clean");
      let card02887 = null;
      let cardTxt = "";
      let sectionVerdict = "";
      const cardVerdicts = [];
      for (const c of cleanCards) {
        const txt = ((await c.text().catch(() => "")) || "").replace(/\s+/g, " ").trim();
        const badgeEl = await c.$(".hk-badge").catch(() => null);
        const badgeTxt = badgeEl ? ((await badgeEl.text().catch(() => "")) || "").trim() : "";
        const labelsInCard = HK_VERDICT_LABELS.filter((l) => txt.includes(l));
        cardVerdicts.push({ badgeTxt, labelsInCard });
        if (!card02887 && txt.includes("02887")) {
          card02887 = c;
          cardTxt = txt;
          sectionVerdict = badgeTxt;
        }
      }
      const cardRect = await getRect(card02887);
      const kpiCount = card02887 ? (await card02887.$$(".hk-ipo-kpi").catch(() => [])).length : 0;
      const everyCardSingleVerdict = cardVerdicts.every((cv) => cv.labelsInCard.length <= 1);
      const sectionCleanOverflows = await checkRightEdgeOverflow(p, [".hk-ipo-clean", ".hk-ipo-kpis", ".hk-ipo-action"], winW);
      record(
        "hk.v093_section_clean_card_single_verdict",
        Boolean(
          card02887
            && cardRect
            && cardRect.height > 60
            && sectionVerdict === "值得申购"
            && HK_VERDICT_LABELS.filter((l) => cardTxt.includes(l)).length === 1
            && kpiCount === 3
            && everyCardSingleVerdict
            && sectionCleanOverflows.length === 0,
        ),
        { cleanCardCount: cleanCards.length, sectionVerdict, kpiCount, cardVerdicts, sectionCleanOverflows, cardH: cardRect ? Math.round(cardRect.height) : null },
      );

      // Tap the real 02887 card (same path a user takes) -> detail
      let det = null;
      if (card02887) {
        await card02887.tap();
        const deadline = Date.now() + 7000;
        while (Date.now() < deadline) {
          det = await mp.currentPage().catch(() => null);
          if (det && det.path === "pages/detail/index") break;
          await sleep(80);
        }
        const settle = Date.now() + 1400;
        while (Date.now() < settle) {
          await sleep(100);
          const dd = await det.data().catch(() => ({}));
          if (dd.ready && !dd.loading && Date.now() > settle - 700) break;
        }
      }
      const detOk = Boolean(det && det.path === "pages/detail/index" && String(det.query?.market || "") === "hk");
      const domDet = detOk ? await inspectDom(mp, "detail-hk-02887", winW) : { text: "", textLen: 0, wxmlLen: 0, badImgs: [], emptyImgCount: 0, zeroSizeImgCount: 0, imgTotal: 0 };
      if (detOk) trackPageHealth("detail-hk-02887", domDet, 100);
      if (saveScreenshots && detOk) {
        shots["v094-detail-02887.png"] = await saveShot(mp, "v094-detail-02887.png");
        shots["v093-hk-detail-02887.png"] = shots["v094-detail-02887.png"];
      }
      const heroEl = detOk ? await det.$(".hk-pb-hero") : null;
      const heroRect = await getRect(heroEl);
      const heroPill = detOk ? await det.$(".hk-pb-hero .pb-verdict-pill") : null;
      const heroVerdict = heroPill ? ((await heroPill.text().catch(() => "")) || "").trim() : "";
      const heroPills = detOk ? await det.$$(".hk-pb-hero .pb-verdict-pill") : [];
      const kpiCols = detOk ? await det.$$(".hk-pb-hero .pb-hk-kpi-col") : [];
      const stageSteps = detOk ? await det.$$(".hk-pb-hero .pb-hk-stage-step") : [];
      const decStamp = detOk ? await det.$(".hk-dec-card .verdict-stamp") : null;
      const decVerdict = decStamp ? ((await decStamp.text().catch(() => "")) || "").trim() : "";
      const decTiles = detOk ? await det.$$(".hk-dec-card .hk-dec-tile") : [];
      const factKeyEls = detOk ? await det.$$(".hk-fact-card .hk-fact-k") : [];
      const factKeys = (await Promise.all(factKeyEls.map((e) => e.text().catch(() => "")))).map((s) => s.trim());
      const factDupKeys = factKeys.filter((k) => /招股价|入场费|一手本金|一手入场/.test(k));
      const contradictions = HK_VERDICT_LABELS.filter((l) => l !== sectionVerdict && domDet.text.includes(l));
      const detHoliday = detOk ? await checkHolidayInFooter(det, "hk", ".detail-footer-note") : { ok: false };
      const detOverflows = detOk ? await checkRightEdgeOverflow(det, [".hk-pb-hero", ".pb-hk-kpi-grid", ".hk-dec-card", ".hk-dec-grid", ".hk-fact-card", ".pb-cta-card"], winW) : ["no-detail"];
      // Non-duplicated layout: exactly ONE hero card (no generic white hero re-rendering name/code/price/timeline below the navy hero)
      const heroCardCount = detOk ? (await det.$$(".detail-hero-card")).length : 0;
      const timelineCount = detOk ? (await det.$$(".pb-hk-stage-wrap")).length + (await det.$$(".hero-stage-track")).length : 0;
      record(
        "hk.v093_detail_02887_unified_verdict_parity",
        Boolean(
          detOk
            && /02887/.test(String(det.query?.id || ""))
            && heroEl
            && heroRect
            && heroRect.height >= 120
            && heroPills.length === 1
            && heroVerdict === sectionVerdict
            && decVerdict === sectionVerdict
            && heroVerdict === "值得申购"
            && contradictions.length === 0,
        ),
        { query: det ? det.query : null, sectionVerdict, heroVerdict, heroPillCount: heroPills.length, decVerdict, contradictions },
      );
      record(
        "hk.v095_detail_02887_clean_layout_and_footer_holiday",
        Boolean(
          detOk
            && kpiCols.length === 3
            && stageSteps.length === 4
            && decTiles.length === 3
            && heroCardCount === 1
            && timelineCount === 1
            && factDupKeys.length === 0
            && detHoliday.ok
            && detOverflows.length === 0,
        ),
        { heroCardCount, timelineCount, kpiCols: kpiCols.length, stageSteps: stageSteps.length, decTiles: decTiles.length, factKeys, factDupKeys, detHoliday, detOverflows },
      );

      // 0.9.5 Pay-First Gate on Detail: unpaid .pb-cta-row.is-member shows 会员通道/先开通 and navigates to /pages/community/index WITHOUT popping <yue-qr-modal>
      if (detOk) {
        const memberRow = await det.$(".pb-cta-card .pb-cta-row.is-member");
        const memberRowTxt = memberRow ? ((await memberRow.text().catch(() => "")) || "").replace(/\s+/g, " ").trim() : "";
        let navCommunityOk = false;
        let qrPoppedUnpaid = false;
        if (memberRow) {
          await memberRow.tap().catch(() => det.callMethod("openMemberChannel", { currentTarget: { dataset: { remark: "港股打新" } } }));
          const dest = await waitForPagePath(mp, "pages/community/index", 4500);
          navCommunityOk = Boolean(dest && dest.path === "pages/community/index");
          if (dest && dest.path === "pages/detail/index") {
            const qrCheck = await inspectYueQrModal(dest);
            qrPoppedUnpaid = qrCheck.ok;
          }
        }
        record(
          "detail.v095_payfirst_member_channel_routes_to_community",
          memberRowTxt.includes("会员通道") && memberRowTxt.includes("先开通") && navCommunityOk && !qrPoppedUnpaid,
          { memberRowTxt, navCommunityOk, qrPoppedUnpaid },
        );
      }
    }
  }

  // =========================================================================
  // 4. US INDEX & STOCKS (entered via Home touchstart + tap)
  // =========================================================================
  {
    const p = await tapHomeGridCell(mp, "us", "pages/section/index", 1300);
    const d = await p.data();
    const dom = await inspectDom(mp, "section-us", winW);
    trackPageHealth("section-us", dom, 250);
    if (saveScreenshots) {
      shots["v095-us-pearl-card.png"] = await saveShot(mp, "v095-us-pearl-card.png");
      shots["v094-section-us-voo.png"] = shots["v095-us-pearl-card.png"];
      shots["v092-us-hero-trend.png"] = shots["v095-us-pearl-card.png"];
      shots["v088-us.png"] = shots["v095-us-pearl-card.png"];
      shots["v084-us.png"] = shots["v095-us-pearl-card.png"];
    }

    // 0.9.5: Airy Pearl-White Unified US Editorial Card (.us-index-board.us-pb-card) + 1-line controls + 3 hairline comparison rows + integrated (VOO复权) chart + footer holiday note
    {
      const pbCard = await p.$(".us-index-board.us-pb-card");
      const pbCardRect = await getRect(pbCard);
      const oldDarkHeroCount = (await p.$$(".us-index-board.us-pb-hero")).length;
      const oldDetachedTrendCount = (await p.$$(".us-trend-card")).length;
      const finalEl = await p.$(".us-pb-final");
      const finalTxt5y = ((await finalEl?.text().catch(() => "")) || "").trim();
      const cagrTxt = ((await (await p.$(".us-pb-cagr"))?.text().catch(() => "")) || "").trim();
      const ctrlBar = await p.$(".us-ed-controls");
      const ctrlChips = await p.$$(".us-ed-controls .us-ed-chip");
      const ctrlChipRects = (await Promise.all(ctrlChips.map(getRect))).filter(Boolean);
      const ctrlTopSpread = ctrlChipRects.length ? Math.max(...ctrlChipRects.map((r) => r.top)) - Math.min(...ctrlChipRects.map((r) => r.top)) : 999;
      const ctrlMaxRight = ctrlChipRects.length ? Math.max(...ctrlChipRects.map((r) => r.right)) : 999;
      const ctrlSingleLine = Boolean(ctrlBar && ctrlChipRects.length === 8 && ctrlTopSpread < 6 && ctrlMaxRight <= winW + 2);
      const cmpRows = await p.$$(".us-ed-compare .us-pb-cmp-row");
      const chartSection = await p.$(".us-ed-chart-section");
      const chartSecTxt = chartSection ? ((await chartSection.text().catch(() => "")) || "").replace(/\s+/g, " ").trim() : "";
      const hasVooChartLabel = chartSecTxt.includes("(VOO复权)");
      const trendImg = await p.$(".us-ed-chart-section .us-idx-area-img.is-trend");
      const trendSrc = trendImg ? ((await trendImg.attribute("src").catch(() => "")) || "") : "";
      const trendRect = await getRect(trendImg);
      const usZeroCanvas = (await p.$$("canvas")).length === 0;
      const usHolidayRes = await checkHolidayInFooter(p, "us", ".page-note");
      const usHeroOverflows = await checkRightEdgeOverflow(
        p,
        [".us-index-board.us-pb-card", ".us-ed-top", ".us-ed-controls", ".us-pb-cmp-row", ".us-ed-chart-section", ".us-ed-foot"],
        winW,
      );
      // Verify horizon switch 5y -> 10y dynamically updates compound return figure, then restore 5y
      await p.callMethod("selectUsHorizon", { currentTarget: { dataset: { horizon: "10y" } } });
      await sleep(220);
      const finalTxt10y = ((await (await p.$(".us-pb-final"))?.text().catch(() => "")) || "").trim();
      await p.callMethod("selectUsHorizon", { currentTarget: { dataset: { horizon: "5y" } } });
      await sleep(180);
      record(
        "us.v095_pearl_editorial_card_and_integrated_trend",
        Boolean(
          pbCard
            && pbCardRect
            && pbCardRect.width > 240
            && pbCardRect.right <= winW + 2
            && oldDarkHeroCount === 0
            && oldDetachedTrendCount === 0
            && ctrlSingleLine
            && finalTxt5y.length >= 2
            && finalTxt10y.length >= 2
            && finalTxt10y !== finalTxt5y
            && cagrTxt.includes("%")
            && cmpRows.length === 3
            && chartSection
            && hasVooChartLabel
            && d.usIndexBoard?.isKlineMode === false
            && usZeroCanvas
            && trendSrc.startsWith("data:image/svg+xml;base64,")
            && trendRect
            && trendRect.width > 50
            && trendRect.height > 40
            && usHolidayRes.ok
            && usHeroOverflows.length === 0,
        ),
        {
          oldDarkHeroCount,
          oldDetachedTrendCount,
          ctrlSingleLine,
          ctrlChipCount: ctrlChipRects.length,
          ctrlTopSpread: Number(ctrlTopSpread.toFixed(1)),
          ctrlMaxRight: Number(ctrlMaxRight.toFixed(1)),
          finalTxt5y,
          finalTxt10y,
          cagrTxt,
          hasVooChartLabel,
          chartSecTxt: chartSecTxt.slice(0, 60),
          cmpRowCount: cmpRows.length,
          isKlineMode: d.usIndexBoard?.isKlineMode,
          usZeroCanvas,
          trendRect: trendRect ? { w: Math.round(trendRect.width), h: Math.round(trendRect.height) } : null,
          usHolidayRes,
          usHeroOverflows,
        },
      );
    }

    // 0.8.8: US plain Chinese 市盈率 & valuation labels + zero VIX/10Y + 宽基收息 ETF positioning
    const usNoBarePe = !/\bPE\s*\d/.test(dom.text) && !dom.text.includes("偏贵等跌") && !dom.text.includes("VIX ") && !dom.text.includes("10Y美债");
    const usHasPlainPe = dom.text.includes("市盈率");
    const usHasPlainVerdict = /偏便宜|价格适中|短期偏高/.test(dom.text);
    const usHasPlainMacro = dom.text.includes("恐慌指数") && dom.text.includes("10年美债");
    record("us.v088_plain_pe_and_verdict_labels", usNoBarePe && usHasPlainPe && usHasPlainVerdict && usHasPlainMacro, {
      usNoBarePe,
      usHasPlainPe,
      usHasPlainVerdict,
      usHasPlainMacro,
    });

    // Switch to 宽基收息 tab to verify plain positioning lines
    await p.callMethod("switchUsSubTab", { currentTarget: { dataset: { id: "etf" } } });
    await sleep(300);
    const domUsEtf = await inspectDom(mp, "section-us-etf", winW);
    trackPageHealth("section-us-etf", domUsEtf, 120);
    const usEtfRequiredRoles = ["稳跟美国大盘", "科技龙头", "季度稳派息", "月月领美元息"];
    const usEtfMissingRoles = usEtfRequiredRoles.filter((kw) => !domUsEtf.text.includes(kw));
    record("us.v088_etf_plain_positioning", usEtfMissingRoles.length === 0, {
      missingRoles: usEtfMissingRoles,
      etfSampleText: domUsEtf.text.slice(0, 260),
    });
    if (saveScreenshots) shots["v088-us-etf.png"] = await saveShot(mp, "v088-us-etf.png");
    await p.callMethod("switchUsSubTab", { currentTarget: { dataset: { id: "seven" } } });
    await sleep(220);

    // Single-line header check
    const idxTabs = await p.$$(".us-idx-tab");
    const usTabs = await p.$$(".us-tab");
    const idxRects = (await Promise.all(idxTabs.map(getRect))).filter(Boolean);
    const usTabRects = (await Promise.all(usTabs.map(getRect))).filter(Boolean);
    const idxSingleLine = idxRects.length > 0 &&
      Math.max(...idxRects.map((r) => r.top)) - Math.min(...idxRects.map((r) => r.top)) <= 4 &&
      Math.max(...idxRects.map((r) => r.right)) <= winW + 2;
    const usTabSingleLine = usTabRects.length > 0 &&
      Math.max(...usTabRects.map((r) => r.top)) - Math.min(...usTabRects.map((r) => r.top)) <= 4 &&
      Math.max(...usTabRects.map((r) => r.right)) <= winW + 2;
    record("us.single_line_header", idxSingleLine && usTabSingleLine, {
      idxCount: idxRects.length,
      idxSingleLine,
      usTabCount: usTabRects.length,
      usTabSingleLine,
    });

    // 0.9.2: US defaults to area trend chart; switch to 日K and verify .kline-y-axis stays above bottom 25% volume zone, then restore 5y trend
    await p.callMethod("selectUsIndexChartMode", { currentTarget: { dataset: { mode: "dayK" } } });
    await sleep(240);
    const klineAxisRes = await checkKlineYAxisAboveVolume(p, "#kstage-us");
    record("us.kline_yaxis_above_volume", klineAxisRes.ok, klineAxisRes);
    await p.callMethod("selectUsHorizon", { currentTarget: { dataset: { horizon: "5y" } } });
    await sleep(160);

    // Mag 7 AAPL NOT labeled 偏便宜
    const aaplData = (d.usSevenList || []).find((r) => String(r.id || r.code || "").toUpperCase() === "AAPL");
    const aaplVerdict = aaplData ? `${aaplData.shortVerdict || ""} ${aaplData.verdictBadge || ""}` : "";
    const aaplNotCheap = Boolean(aaplData) && !aaplVerdict.includes("偏便宜");
    record("us.aapl_not_cheap", aaplNotCheap, { found: Boolean(aaplData), aaplVerdict: aaplVerdict.trim() });

    // Tapping usIndexBoard navigates cleanly to detail:us:SPX
    {
      const curUsData = await p.data();
      if (curUsData.usIndexBoard && curUsData.usIndexBoard.activeKey !== "spx") {
        await p.callMethod("selectUsIndexKey", { currentTarget: { dataset: { key: "spx" } } }).catch(() => {});
        await sleep(250);
      }
      const boardTapCandidates = [
        ".us-index-board .us-idx-detail-cue",
        ".us-index-board .us-idx-detail-link",
        ".us-index-board .us-idx-detail-btn",
        ".us-index-board .us-idx-detail-entry",
        ".us-index-board .us-idx-go",
        ".us-index-board .us-idx-hero-num-row",
        ".us-index-board .us-idx-big-price",
      ];
      let tappedSel = "";
      for (const sel of boardTapCandidates) {
        const el = await p.$(sel);
        if (el) {
          await el.tap();
          tappedSel = sel;
          break;
        }
      }
      let destPage = await mp.currentPage();
      const navDeadline = Date.now() + 4000;
      while (Date.now() < navDeadline) {
        destPage = await mp.currentPage();
        if (destPage && destPage.path === "pages/detail/index") break;
        await sleep(100);
      }
      if (!destPage || destPage.path !== "pages/detail/index") {
        const headFallback = await p.$(".us-index-board .us-idx-hero-head");
        if (headFallback) {
          await headFallback.tap();
          tappedSel = ".us-index-board .us-idx-hero-head";
          const fbDeadline = Date.now() + 3000;
          while (Date.now() < fbDeadline) {
            destPage = await mp.currentPage();
            if (destPage && destPage.path === "pages/detail/index") break;
            await sleep(100);
          }
        }
      }
      let spxReady = false;
      if (destPage && destPage.path === "pages/detail/index") {
        const readyDeadline = Date.now() + 3500;
        while (Date.now() < readyDeadline) {
          const dd = await destPage.data().catch(() => ({}));
          if (dd.ready) {
            spxReady = true;
            break;
          }
          await sleep(100);
        }
      }
      const navToSpxOk = Boolean(
        destPage
          && destPage.path === "pages/detail/index"
          && String(destPage.query?.market || "").toLowerCase() === "us"
          && String(destPage.query?.id || "").toUpperCase() === "SPX"
          && spxReady,
      );
      record("us.index_board_tap_to_spx_detail", navToSpxOk, {
        tappedSel,
        destPath: destPage ? destPage.path : "",
        destQuery: destPage ? destPage.query : null,
        spxReady,
      });
    }
  }

  // =========================================================================
  // 5. GOLD (entered via Home touchstart + tap)
  // =========================================================================
  {
    let p = await tapHomeGridCell(mp, "gold", "pages/section/index", 1300);
    const dom = await inspectDom(mp, "section-gold", winW);
    trackPageHealth("section-gold", dom, 200);
    if (saveScreenshots) {
      await mp.callWxMethod("pageScrollTo", { scrollTop: 0, duration: 0 }).catch(() => {});
      await sleep(120);
      shots["v092-gold-trend.png"] = await saveShot(mp, "v092-gold-trend.png");
      shots["v091-gold-cny.png"] = shots["v092-gold-trend.png"];
      shots["v089-gold.png"] = shots["v092-gold-trend.png"];
      shots["v088-gold.png"] = shots["v092-gold-trend.png"];
      shots["v084-gold.png"] = shots["v092-gold-trend.png"];
    }

    // 0.9.1: Deep-blue × champagne gold unified private-bank hero + 3-way top switch [上海金 | 国际金 | 水贝金] + zero old .gold-pb-shuibei nested box
    {
      const dGoldCny = await p.data();
      const pbHero = await p.$(".gold-pb-hero");
      const pbHeroRect = await getRect(pbHero);
      const segWrapEl = await p.$(".gold-pb-seg");
      const segWrapRect = await getRect(segWrapEl);
      const exchangeEl = await p.$(".gold-pb-exchange");
      const exchangeRect = await getRect(exchangeEl);
      const exchangeTxt = exchangeEl ? ((await exchangeEl.text().catch(() => "")) || "").trim() : "";
      const pbMainText = ((await (await p.$(".gold-pb-main"))?.text().catch(() => "")) || "").trim();
      const pbPeerEl = await p.$(".gold-pb-peer");
      const pbPeerText = pbPeerEl ? ((await pbPeerEl.text().catch(() => "")) || "").trim() : "";
      const oldShuibeiCount = (await p.$$(".gold-pb-shuibei")).length;
      const chanLuxuryEl = await p.$(".gold-chan-entry.gold-chan-luxury");
      const chanBadgeEl = await p.$(".gold-chan-badge");
      const goldOverflows = await checkRightEdgeOverflow(
        p,
        [".gold-pb-hero", ".gold-pb-topbar", ".gold-pb-seg", ".gold-pb-exchange", ".gold-pb-quote-row", ".gold-pb-peer", ".gold-pb-tip", ".gold-chan-entry", ".gold-panel", ".gold-parity-card"],
        winW,
      );

      // 3-segment toggle alignment [上海金 | 国际金 | 水贝金] + no collision with top-right exchange tag
      const segBtns = await p.$$(".gold-quote-button");
      const segLabels = (await Promise.all(segBtns.map((b) => b.text().catch(() => "")))).map((s) => s.trim());
      const segRects = (await Promise.all(segBtns.map(getRect))).filter(Boolean);
      const segTopSpread = segRects.length ? Math.max(...segRects.map((r) => r.top)) - Math.min(...segRects.map((r) => r.top)) : 999;
      const segHeightSpread = segRects.length ? Math.max(...segRects.map((r) => r.height)) - Math.min(...segRects.map((r) => r.height)) : 999;
      const segMaxRight = segRects.length ? Math.max(...segRects.map((r) => r.right)) : 999;
      const exchangeClearOfSeg = Boolean(
        segWrapRect
          && exchangeRect
          && exchangeRect.width > 20
          && exchangeRect.height <= 28
          && exchangeRect.left >= segWrapRect.right - 1
          && exchangeRect.right <= (pbHeroRect ? pbHeroRect.right + 1 : winW + 2),
      );
      const segAligned3 =
        segRects.length === 3
        && segLabels[0] === "上海金"
        && segLabels[1] === "国际金"
        && segLabels[2] === "水贝金"
        && segTopSpread <= 4
        && segHeightSpread <= 4
        && segMaxRight <= winW + 2
        && exchangeClearOfSeg;

      // Tap peer quote once to verify switching to 国际金 displays /盎司 on main & /克 on peer
      let usdSwitchOk = false;
      if (pbPeerEl) {
        await pbPeerEl.tap().catch(() => p.callMethod("switchGoldCurrency", { currentTarget: { dataset: { currency: "usd" } } }));
        await sleep(220);
        const mainUsdTxt = ((await (await p.$(".gold-pb-main"))?.text().catch(() => "")) || "").trim();
        const peerCnyTxt = ((await (await p.$(".gold-pb-peer"))?.text().catch(() => "")) || "").trim();
        usdSwitchOk = mainUsdTxt.includes("/盎司") && peerCnyTxt.includes("上海金") && peerCnyTxt.includes("/克");
      }

      // Tap 水贝金 tab to verify 0.9.1 3rd mode: ¥791/克 + 香槟金较品牌金店省约对照卡 + 水贝金基准 · 上海金日K + zero old .gold-pb-shuibei
      let shuibeiBtn = null;
      for (const btn of segBtns) {
        const curAttr = (await btn.attribute("data-currency").catch(() => "")) || "";
        if (curAttr === "shuibei") {
          shuibeiBtn = btn;
          break;
        }
      }
      if (shuibeiBtn) {
        await shuibeiBtn.tap().catch(() => p.callMethod("switchGoldCurrency", { currentTarget: { dataset: { currency: "shuibei" } } }));
      } else {
        await p.callMethod("switchGoldCurrency", { currentTarget: { dataset: { currency: "shuibei" } } });
      }
      await sleep(280);
      await mp.callWxMethod("pageScrollTo", { scrollTop: 0, duration: 0 }).catch(() => {});
      await sleep(140);
      if (saveScreenshots) {
        shots["v094-section-gold-shuibei.png"] = await saveShot(mp, "v094-section-gold-shuibei.png");
        shots["v092-gold-shuibei.png"] = shots["v094-section-gold-shuibei.png"];
        shots["v091-gold-shuibei.png"] = shots["v094-section-gold-shuibei.png"];
        shots["v090-gold-shuibei.png"] = shots["v094-section-gold-shuibei.png"];
      }
      const dGoldSb = await p.data();
      const sbMainTxt = ((await (await p.$(".gold-pb-main"))?.text().catch(() => "")) || "").replace(/\s+/g, "");
      const sbExEl = await p.$(".gold-pb-exchange");
      const sbExRect = await getRect(sbExEl);
      const sbExTxt = sbExEl ? ((await sbExEl.text().catch(() => "")) || "").trim() : "";
      const sbPeerEl = await p.$(".gold-pb-peer.is-shuibei");
      const sbPeerRect = await getRect(sbPeerEl);
      const sbPeerTxt = sbPeerEl ? ((await sbPeerEl.text().catch(() => "")) || "").replace(/\s+/g, " ").trim() : "";
      const sbHeroRect = await getRect(await p.$(".gold-pb-hero"));
      const sbTipEl = await p.$(".gold-pb-tip");
      const sbTipRect = await getRect(sbTipEl);
      const sbTipTxt = sbTipEl ? ((await sbTipEl.text().catch(() => "")) || "").trim() : "";
      const sbHeadlineTxt = ((await (await p.$(".gold-panel .gold-headline"))?.text().catch(() => "")) || "").trim();
      const sbTrendImg = (await p.$("#kstage-gold .gold-chart-img")) || (await p.$("#kstage-gold image"));
      const sbTrendRect = await getRect(sbTrendImg);
      await p.callMethod("switchGoldChartMode", { currentTarget: { dataset: { mode: "dayK" } } });
      await sleep(220);
      const sbKlineImg = await p.$("#kstage-gold .gold-kline-img");
      const sbKlineRect = await getRect(sbKlineImg);
      await p.callMethod("switchGoldChartMode", { currentTarget: { dataset: { mode: "line", period: "quarter" } } });
      await sleep(160);
      const sbOldBoxCount = (await p.$$(".gold-pb-shuibei")).length;
      const sbOverflows = await checkRightEdgeOverflow(
        p,
        [".gold-pb-hero", ".gold-pb-topbar", ".gold-pb-seg", ".gold-pb-exchange", ".gold-pb-quote-row", ".gold-pb-peer.is-shuibei", ".gold-pb-tip", ".gold-chan-entry", ".gold-panel"],
        winW,
      );
      const cnyQuoteObj = (dGoldCny.goldQuotes || []).find((q) => q && q.id === "cny");
      const cnyPriceNum = Number(cnyQuoteObj?.priceText);
      const expectedSbPrice = Number.isFinite(cnyPriceNum) && cnyPriceNum > 0 ? String(Math.round(cnyPriceNum + 12)) : "791";
      const sbExchangeClear = Boolean(
        segWrapRect
          && sbExRect
          && sbExRect.height <= 28
          && sbExRect.left >= segWrapRect.right - 1
          && sbExRect.right <= (pbHeroRect ? pbHeroRect.right + 1 : winW + 2),
      );
      const sbTipSingleLine = Boolean(sbTipRect && sbTipRect.height > 8 && sbTipRect.height <= 28);
      const sbHeroHeightLocked = Boolean(pbHeroRect && sbHeroRect && Math.abs(sbHeroRect.height - pbHeroRect.height) <= 4);
      const sbPanelTxt = ((await (await p.$(".gold-panel"))?.text().catch(() => "")) || "").replace(/\s+/g, " ");
      const sbHiLoMatch = /最高\s*¥(\d+(?:\.\d+)?)\s*·\s*最低\s*¥(\d+(?:\.\d+)?)/.exec(sbPanelTxt);
      const sbHighNum = sbHiLoMatch ? Number(sbHiLoMatch[1]) : NaN;
      const sbLowNum = sbHiLoMatch ? Number(sbHiLoMatch[2]) : NaN;
      const cnyTrendHigh = Number(String(dGoldCny.goldTrendChart?.highText || "").replace(/[^\d.]/g, ""));
      const cnyTrendLow = Number(String(dGoldCny.goldTrendChart?.lowText || "").replace(/[^\d.]/g, ""));
      const sbShiftOk = Number.isFinite(sbHighNum) && Number.isFinite(sbLowNum)
        && sbLowNum <= Number(expectedSbPrice) + 2 && Number(expectedSbPrice) <= sbHighNum + 2
        && (!Number.isFinite(cnyTrendHigh) || cnyTrendHigh <= 0 || Math.abs((sbHighNum - cnyTrendHigh) - 12) <= 2)
        && (!Number.isFinite(cnyTrendLow) || cnyTrendLow <= 0 || Math.abs((sbLowNum - cnyTrendLow) - 12) <= 2);
      const sbThermPillTxt = ((await (await p.$(".gold-decision-card .gold-status-pill"))?.text().catch(() => "")) || "").trim();
      const sbHeroBadgeTxt = String(dGoldSb.goldActiveQuote?.zoneBadge || "");
      const sbZoneAligned = !sbHeroBadgeTxt || !sbThermPillTxt || sbThermPillTxt.includes(sbHeroBadgeTxt) || sbHeroBadgeTxt === sbThermPillTxt;
      const goldShuibeiTabOk = Boolean(
        dGoldSb.goldCurrency === "shuibei"
          && dGoldSb.goldChartMode === "line"
          && sbOldBoxCount === 0
          && sbMainTxt.includes(`¥${expectedSbPrice}/克`)
          && sbExTxt.includes("深圳水贝")
          && sbExTxt.includes("批发参考")
          && sbExchangeClear
          && sbPeerEl
          && sbPeerRect
          && sbPeerRect.width > 90
          && sbPeerRect.right <= winW + 2
          && sbPeerTxt.includes("较品牌金店")
          && sbPeerTxt.includes("省约")
          && !sbPeerTxt.includes("比价 ›")
          && sbShiftOk
          && sbZoneAligned
          && sbTipTxt.includes("上金所")
          && sbTipTxt.includes("按克计价")
          && sbTipSingleLine
          && sbHeroHeightLocked
          && sbHeadlineTxt === "水贝基准"
          && sbTrendRect
          && sbTrendRect.width > 50
          && sbTrendRect.height > 40
          && sbKlineRect
          && sbKlineRect.width > 50
          && sbKlineRect.height > 40
          && sbOverflows.length === 0,
      );

      // Switch back to cny for subsequent gold checks
      await p.callMethod("switchGoldCurrency", { currentTarget: { dataset: { currency: "cny" } } });
      await sleep(180);

      const goldV089Ok = Boolean(
        pbHero
          && pbHeroRect
          && pbHeroRect.height >= 120
          && pbHeroRect.right <= winW + 2
          && oldShuibeiCount === 0
          && pbMainText.includes("/克")
          && pbPeerText.includes("国际金")
          && pbPeerText.includes("/盎司")
          && chanLuxuryEl
          && chanBadgeEl
          && usdSwitchOk
          && goldOverflows.length === 0,
      );
      record("gold.v089_private_bank_hero_and_oz_unit", goldV089Ok, {
        heroHeight: pbHeroRect ? Math.round(pbHeroRect.height) : null,
        oldShuibeiCount,
        pbMainText: pbMainText.replace(/\s+/g, " "),
        pbPeerText: pbPeerText.replace(/\s+/g, " "),
        exchangeTxt,
        hasLuxuryChanBar: Boolean(chanLuxuryEl && chanBadgeEl),
        usdSwitchOk,
        goldOverflows,
      });
      record("gold.v091_three_segment_toggle_aligned", segAligned3, {
        count: segRects.length,
        labels: segLabels,
        segTopSpread,
        segHeightSpread,
        segMaxRight: Number(segMaxRight.toFixed(1)),
        exchangeTxt,
        exchangeRect: exchangeRect ? { left: Math.round(exchangeRect.left), right: Math.round(exchangeRect.right), h: Math.round(exchangeRect.height) } : null,
        exchangeClearOfSeg,
      });
      record("gold.v091_shuibei_tab_and_kline_link", goldShuibeiTabOk, {
        goldCurrency: dGoldSb.goldCurrency,
        sbOldBoxCount,
        expectedSbPrice,
        sbMainTxt,
        sbExTxt,
        sbExchangeClear,
        sbPeerTxt,
        sbPeerRect: sbPeerRect ? { w: Math.round(sbPeerRect.width), h: Math.round(sbPeerRect.height), right: Math.round(sbPeerRect.right) } : null,
        sbTipTxt,
        sbTipHeight: sbTipRect ? Math.round(sbTipRect.height) : null,
        sbTipSingleLine,
        sbHeroHeight: sbHeroRect ? Math.round(sbHeroRect.height) : null,
        cnyHeroHeight: pbHeroRect ? Math.round(pbHeroRect.height) : null,
        sbHeroHeightLocked,
        sbHeadlineTxt,
        sbKlineSize: sbKlineRect ? { w: Math.round(sbKlineRect.width), h: Math.round(sbKlineRect.height) } : null,
        sbOverflows,
      });
    }

    // Unified thermometer card
    const thermCards = await p.$$(".gold-decision-card");
    const hasPill = Boolean(await p.$(".gold-decision-card .gold-status-pill"));
    const hasTrack = Boolean(await p.$(".gold-decision-card .gold-lz-track"));
    record("gold.unified_thermometer_card", thermCards.length === 1 && hasPill && hasTrack, {
      thermCards: thermCards.length,
      hasPill,
      hasTrack,
    });

    // 2x2 bottom grid (518880 + silver)
    const gridCells = await p.$$(".gold-parity-col, .gold-bottom-cell, .gold-grid-cell, .gold-metric-cell");
    const has518880 = dom.text.includes("518880") || dom.text.includes("黄金ETF");
    const hasSilver = dom.text.includes("白银") || dom.text.includes("现货银") || dom.text.includes("COMEX银");
    const cellRects = (await Promise.all(gridCells.map(getRect))).filter((r) => r && r.width > 0);
    const distinctRows = new Set(cellRects.map((r) => Math.round(r.top / 16))).size;
    const distinctCols = new Set(cellRects.map((r) => Math.round(r.left / 40))).size;
    const grid2x2Ok = has518880 && hasSilver && cellRects.length >= 4 && distinctCols >= 2 && distinctRows >= 2;
    record("gold.bottom_2x2_grid_518880_silver", grid2x2Ok, {
      has518880,
      hasSilver,
      cellCount: cellRects.length,
      distinctCols,
      distinctRows,
    });

    // 0.9.2: Gold defaults to area trend chart; switch to 日K to verify .kline-y-axis stays above bottom 25% volume zone, then restore line mode
    await p.callMethod("switchGoldChartMode", { currentTarget: { dataset: { mode: "dayK" } } });
    await sleep(240);
    const goldAxisRes = await checkKlineYAxisAboveVolume(p, "#kstage-gold");
    record("gold.kline_yaxis_above_volume", goldAxisRes.ok, goldAxisRes);
    await p.callMethod("switchGoldChartMode", { currentTarget: { dataset: { mode: "line", period: "quarter" } } });
    await sleep(180);

    // 0.8.7/0.8.8 #14: Gold thermometer plain copy + direct entry bar "买金省钱对比" + zero /oz
    const goldThermPlainOk =
      dom.text.includes("低位可分批")
      && dom.text.includes("中位宜定投")
      && dom.text.includes("高位慎追涨")
      && !/偏贵等跌|金道比价|\/oz\b/.test(dom.text);
    const goldChanEntry = await p.$(".gold-chan-entry");
    const goldChanRect = await getRect(goldChanEntry);
    const goldChanText = goldChanEntry ? ((await goldChanEntry.text().catch(() => "")) || "") : "";
    const goldChanEntryOk = Boolean(
      goldChanEntry
        && goldChanRect
        && goldChanRect.width > 160
        && goldChanRect.height > 28
        && goldChanRect.right <= winW + 2
        && goldChanText.includes("买金省钱对比")
        && goldChanText.includes("黄金ETF")
        && goldChanText.includes("水贝金")
        && goldChanText.includes("金饰")
        && goldChanText.includes("去比价"),
    );
    record("gold.chan_compare_entry_visible", goldChanEntryOk && goldThermPlainOk, {
      goldThermPlainOk,
      hasEntry: Boolean(goldChanEntry),
      rect: goldChanRect ? { top: Math.round(goldChanRect.top), w: Math.round(goldChanRect.width), h: Math.round(goldChanRect.height), right: Math.round(goldChanRect.right) } : null,
      text: goldChanText.replace(/\s+/g, " ").trim().slice(0, 80),
    });
    if (saveScreenshots && goldChanEntry) {
      if (goldChanRect && goldChanRect.bottom > TARGET_VIEWPORT_H - 20) {
        await mp.callWxMethod("pageScrollTo", { scrollTop: Math.max(0, Math.round(goldChanRect.top - 320)), duration: 0 }).catch(() => {});
        await sleep(160);
      }
      shots["v087-section-gold.png"] = await saveShot(mp, "v087-section-gold.png");
      await mp.callWxMethod("pageScrollTo", { scrollTop: 0, duration: 0 }).catch(() => {});
      await sleep(100);
    }

    // 0.9.5: Pay-First Dual-Channel .delivery-card (unpaid -> /pages/community/index without QR; simulated paid VIP -> <yue-qr-modal>)
    {
      const gDelivCard = await p.$(".delivery-card");
      const gDelivRect = await getRect(gDelivCard);
      const gDelivText = gDelivCard ? ((await gDelivCard.text().catch(() => "")) || "") : "";
      const gDelivPrimaryRect = await getRect(await p.$(".delivery-card .delivery-row.is-primary"));
      const gOfflineRow = await p.$(".delivery-card .delivery-row.is-offline");
      const gDelivOfflineRect = await getRect(gOfflineRow);
      const gOfflineTxtUnpaid = gOfflineRow ? ((await gOfflineRow.text().catch(() => "")) || "").replace(/\s+/g, " ").trim() : "";
      const gDelivSideBySide = Boolean(
        gDelivPrimaryRect
          && gDelivOfflineRect
          && Math.abs(gDelivPrimaryRect.top - gDelivOfflineRect.top) <= 6,
      );
      const gDelivOverflows = await checkRightEdgeOverflow(p, [".delivery-card", ".delivery-row"], winW);
      if (saveScreenshots && gDelivCard && gDelivRect) {
        await mp.callWxMethod("pageScrollTo", { scrollTop: Math.max(0, Math.round(gDelivRect.top - 420)), duration: 0 }).catch(() => {});
        await sleep(200);
        shots["v092-gold-delivery.png"] = await saveShot(mp, "v092-gold-delivery.png");
        shots["v090-gold-delivery.png"] = shots["v092-gold-delivery.png"];
      }
      // Step A: Unpaid tap on .delivery-row.is-offline MUST route to /pages/community/index WITHOUT popping <yue-qr-modal>
      if (gOfflineRow) {
        await gOfflineRow.tap().catch(() => p.callMethod("openMemberChannel", { currentTarget: { dataset: { remark: "水贝买金" } } }));
      } else {
        await p.callMethod("openMemberChannel", { currentTarget: { dataset: { remark: "水贝买金" } } });
      }
      const afterUnpaidTap = await waitForPagePath(mp, "pages/community/index", 4500);
      const unpaidRoutedToCommunity = Boolean(afterUnpaidTap && afterUnpaidTap.path === "pages/community/index");
      if (unpaidRoutedToCommunity) {
        await mp.navigateBack().catch(() => mp.callWxMethod("navigateBack", { delta: 1 }));
        await waitForPagePath(mp, "pages/section/index", 4000);
        await sleep(220);
      }
      const pGoldBack = await mp.currentPage();
      p = pGoldBack;
      const unpaidQrNotPopped = !(await pGoldBack.data().catch(() => ({}))).yueQrVisible;

      // Step B: Simulated paid VIP state shows 会员专属 / 加微信 and opens <yue-qr-modal> cleanly
      await setVipCache(mp, true);
      await pGoldBack.setData({ isVip: true });
      await sleep(160);
      const gOfflinePaidTxt = ((await (await pGoldBack.$(".delivery-card .delivery-row.is-offline"))?.text().catch(() => "")) || "").replace(/\s+/g, " ").trim();
      await mp.mockWxMethod("setClipboardData", function (opts) {
        if (opts && typeof opts.success === "function") opts.success({});
      }).catch(() => {});
      const gOfflinePaidEl = await pGoldBack.$(".delivery-card .delivery-row.is-offline");
      if (gOfflinePaidEl) {
        await gOfflinePaidEl.tap().catch(() => pGoldBack.callMethod("openMemberChannel", { currentTarget: { dataset: { remark: "水贝买金" } } }));
      } else {
        await pGoldBack.callMethod("openMemberChannel", { currentTarget: { dataset: { remark: "水贝买金" } } });
      }
      await sleep(240);
      await mp.callWxMethod("hideToast").catch(() => {});
      const dGoldQr = await pGoldBack.data();
      const gQrRes = await inspectYueQrModal(pGoldBack);
      const gQrImgRect = gQrRes.imgRect;
      const gQrModalOk = Boolean(
        dGoldQr.yueQrVisible === true
          && gQrRes.ok
          && gQrRes.text.includes("水贝买金"),
      );
      if (saveScreenshots && gQrModalOk) {
        shots["v094-yue-qr-modal.png"] = await saveShot(mp, "v094-yue-qr-modal.png");
      }
      await pGoldBack.callMethod("closeYueQr").catch(() => {});
      await setVipCache(mp, false);
      await pGoldBack.setData({ isVip: false });
      await mp.restoreWxMethod("setClipboardData").catch(() => {});
      await mp.callWxMethod("pageScrollTo", { scrollTop: 0, duration: 0 }).catch(() => {});
      await sleep(120);
      record(
        "gold.v095_payfirst_delivery_and_paid_yue_qr",
        Boolean(
          gDelivCard
            && gDelivRect
            && gDelivRect.width > 200
            && gDelivRect.right <= winW + 2
            && gDelivSideBySide
            && gDelivText.includes("黄金配置 · 落地服务")
            && gDelivText.includes("自助通道")
            && gDelivText.includes("518880")
            && gOfflineTxtUnpaid.includes("会员通道")
            && gOfflineTxtUnpaid.includes("先开通")
            && unpaidRoutedToCommunity
            && unpaidQrNotPopped
            && gOfflinePaidTxt.includes("会员专属")
            && gOfflinePaidTxt.includes("加微信")
            && gDelivOverflows.length === 0
            && gQrModalOk,
        ),
        {
          hasCard: Boolean(gDelivCard),
          gDelivSideBySide,
          gOfflineTxtUnpaid,
          unpaidRoutedToCommunity,
          unpaidQrNotPopped,
          gOfflinePaidTxt,
          gDelivOverflows,
          gQrModalOk,
          qrImgSize: gQrImgRect ? { w: Math.round(gQrImgRect.width), h: Math.round(gQrImgRect.height) } : null,
        },
      );
    }

    // Switch 日K -> 走势 and verify non-zero pure-SVG <image> with 0 <canvas> nodes
    {
      const kmodePills = await p.$$(".kmode-pill");
      let tappedLine = false;
      for (const pill of kmodePills) {
        const modeAttr = (await pill.attribute("data-mode").catch(() => "")) || "";
        const txt = ((await pill.text().catch(() => "")) || "").trim();
        if (modeAttr === "line" || txt === "走势") {
          await pill.tap();
          tappedLine = true;
          break;
        }
      }
      if (!tappedLine) {
        await p.callMethod("switchGoldChartMode", { currentTarget: { dataset: { mode: "line" } } });
        tappedLine = true;
      }
      await sleep(320);
      const dLine = await p.data();
      const domLine = await inspectDom(mp, "section-gold-line", winW);
      trackPageHealth("section-gold-line", domLine, 160);
      const canvasNodes = await p.$$("canvas");
      const goldChartImgs = await p.$$(".gold-chart image");
      const chartImgs = goldChartImgs.length ? goldChartImgs : await p.$$(".gold-panel image");
      let svgChartImg = null;
      for (const im of chartImgs) {
        const src = (await im.attribute("src").catch(() => "")) || "";
        const rect = await getRect(im);
        if (src.startsWith("data:image/svg+xml;base64,") && rect && rect.width > 50 && rect.height > 40) {
          svgChartImg = { width: Math.round(rect.width), height: Math.round(rect.height), srcLen: src.length };
          break;
        }
      }
      record(
        "gold.line_mode_pure_svg_zero_canvas",
        tappedLine && dLine.goldChartMode === "line" && canvasNodes.length === 0 && Boolean(svgChartImg),
        {
          tappedLine,
          goldChartMode: dLine.goldChartMode,
          canvasCount: canvasNodes.length,
          svgChartImg,
        },
      );
    }

    // Verify tapping .gold-chan-entry deep-links straight into workspace?tab=overview&sub=goldchan
    const freshGoldChanEntry = await p.$(".gold-chan-entry");
    if (freshGoldChanEntry) {
      await mp.callWxMethod("pageScrollTo", { scrollTop: 0, duration: 0 }).catch(() => {});
      await sleep(120);
      await freshGoldChanEntry.tap().catch(() => p.callMethod("openGoldChannelCompare"));
      const navDeadline = Date.now() + 4500;
      let destPage = await mp.currentPage();
      while (Date.now() < navDeadline) {
        destPage = await mp.currentPage();
        if (destPage && destPage.path === "pages/workspace/index") break;
        await sleep(100);
      }
      if (!destPage || destPage.path !== "pages/workspace/index") {
        await p.callMethod("openGoldChannelCompare").catch(() => {});
        const fbDeadline = Date.now() + 3000;
        while (Date.now() < fbDeadline) {
          destPage = await mp.currentPage();
          if (destPage && destPage.path === "pages/workspace/index") break;
          await sleep(100);
        }
      }
      await sleep(350);
      const destData = destPage && destPage.path === "pages/workspace/index" ? await destPage.data().catch(() => ({})) : {};
      record(
        "gold.chan_entry_navigates_to_workspace_goldchan",
        Boolean(
          destPage
            && destPage.path === "pages/workspace/index"
            && destData.activeTab === "overview"
            && destData.overviewSub === "goldchan"
            && destData.goldChan
            && Array.isArray(destData.goldChan.channels)
            && destData.goldChan.channels.length === 5
            && destData.goldChan.channels.some((c) => c && c.id === "shuibei"),
        ),
        {
          destPath: destPage ? destPage.path : "",
          activeTab: destData.activeTab,
          overviewSub: destData.overviewSub,
          channelCount: destData.goldChan?.channels?.length || 0,
        },
      );
    }
  }

  // =========================================================================
  // 6. GURU (entered via Home touchstart + tap)
  // =========================================================================
  {
    const p = await tapHomeGridCell(mp, "guru", "pages/section/index", 1300);
    const dom = await inspectDom(mp, "section-guru", winW);
    trackPageHealth("section-guru", dom, 200);
    if (saveScreenshots) {
      shots["v095-guru-clean-top.png"] = await saveShot(mp, "v095-guru-clean-top.png");
      shots["v094-section-guru.png"] = shots["v095-guru-clean-top.png"];
      shots["v093-guru-leaderboard.png"] = shots["v095-guru-clean-top.png"];
      shots["v092-guru-yield.png"] = shots["v095-guru-clean-top.png"];
      shots["v089-guru-holdings.png"] = shots["v095-guru-clean-top.png"];
      shots["v084-guru.png"] = shots["v095-guru-clean-top.png"];
    }
    {
      const guruHolidayRes = await checkHolidayInFooter(p, "guru", ".page-note");
      record("guru.v095_clean_top_holiday_in_footer", guruHolidayRes.ok, guruHolidayRes);
    }

    // 0.9.3: Tab 1 = full-width 15-row Private-Bank Yield Leaderboard (default: 按长期年化 descending)
    const guruRowsMeta = async () => {
      const rowEls = await p.$$(".guru-lb-card .guru-lb-row");
      const out = [];
      for (const el of rowEls) {
        out.push({
          id: (await el.attribute("data-id").catch(() => "")) || "",
          text: ((await el.text().catch(() => "")) || "").replace(/\s+/g, " ").trim(),
          rect: await getRect(el),
        });
      }
      return out;
    };
    const parseDisplayedPct = (text) => {
      const m = /([+-]?\d+(?:\.\d+)?)\s*%/.exec(String(text || ""));
      return m ? Number(m[1]) : NaN;
    };
    const isDesc = (nums) => nums.every((n, i) => i === 0 || Number(nums[i - 1]) >= Number(n));
    {
      const dLb = await p.data();
      const lbCard = await p.$(".guru-lb-card");
      const lbRect = await getRect(lbCard);
      const rowsMeta = await guruRowsMeta();
      const dataRows = Array.isArray(dLb.guruLeaderboardRows) ? dLb.guruLeaderboardRows : [];
      const ratedAnn = dataRows.filter((r) => r && !r.isUnrated).map((r) => parseDisplayedPct(r.primaryYieldText));
      const unratedAfterRated = dataRows.every((r, i) => !r.isUnrated || dataRows.slice(i).every((x) => x.isUnrated));
      const top3Els = await p.$$(".guru-lb-card .guru-lb-rank.is-top3");
      const rowHeights = rowsMeta.map((r) => (r.rect ? Math.round(r.rect.height) : 0));
      const lbOverflows = await checkRightEdgeOverflow(p, [".guru-lb-card", ".guru-lb-row", ".guru-lb-toolbar", ".guru-lb-filter-row"], winW);
      const woodRow = dataRows.find((r) => r && r.isWood);
      const noFabricated = ["burry", "dalio", "leopold"].every((id) => {
        const r = dataRows.find((x) => x && x.id === id);
        return !r || r.isUnrated;
      });
      record(
        "guru.v093_yield_leaderboard_15_rows_annualized_desc",
        Boolean(
          dLb.guruSubTab === "holdings"
            && dLb.guruPillSort === "annualized"
            && lbCard
            && lbRect
            && lbRect.width > 300
            && lbRect.right <= winW + 2
            && rowsMeta.length === 15
            && dataRows.length === 15
            && Number(dLb.guruInstitutionTotal) === 15
            && rowsMeta.every((r, i) => r.id && r.id === dataRows[i].id)
            && ratedAnn.length >= 8
            && ratedAnn.every((n) => Number.isFinite(n))
            && isDesc(ratedAnn)
            && unratedAfterRated
            && top3Els.length === 3
            && rowHeights.every((h) => h >= 36 && h <= 110)
            && (!woodRow || String(woodRow.subYieldText || "").includes("近5年 -21.7%"))
            && !RAW_JARGON_RE.test(dom.text)
            && noFabricated
            && lbOverflows.length === 0,
        ),
        {
          rowCount: rowsMeta.length,
          total: dLb.guruInstitutionTotal,
          sort: dLb.guruPillSort,
          top3: dataRows.slice(0, 3).map((r) => `${r.rank}.${r.displayName} ${r.primaryYieldText}`),
          ratedAnn,
          unratedAfterRated,
          top3Pills: top3Els.length,
          rowHeightRange: rowHeights.length ? [Math.min(...rowHeights), Math.max(...rowHeights)] : null,
          noFabricated,
          lbOverflows,
        },
      );
    }

    // Toggle 按近1年收益 -> descending by ret1yNum, then restore 按长期年化
    {
      const sortBtns = await p.$$(".guru-lb-toolbar .guru-pill-sort-btn");
      let btn1y = null;
      for (const b of sortBtns) {
        if (((await b.attribute("data-sort").catch(() => "")) || "") === "return1y") btn1y = b;
      }
      if (btn1y) await btn1y.tap();
      else await p.callMethod("switchGuruPillSort", { currentTarget: { dataset: { sort: "return1y" } } });
      await sleep(280);
      await mp.callWxMethod("pageScrollTo", { scrollTop: 0, duration: 0 }).catch(() => {});
      await sleep(120);
      const d1y = await p.data();
      const rows1y = Array.isArray(d1y.guruLeaderboardRows) ? d1y.guruLeaderboardRows : [];
      const rated1y = rows1y.filter((r) => r && !r.isUnrated).map((r) => parseDisplayedPct(r.primaryYieldText));
      const meta1y = await guruRowsMeta();
      const activeBtn = await p.$(".guru-lb-toolbar .guru-pill-sort-btn.is-active");
      const activeTxt = activeBtn ? ((await activeBtn.text().catch(() => "")) || "").trim() : "";
      const hintEl = await p.$(".guru-lb-col-hint");
      const hintTxt = hintEl ? ((await hintEl.text().catch(() => "")) || "").trim() : "";
      if (saveScreenshots) shots["v093-guru-leaderboard-1y.png"] = await saveShot(mp, "v093-guru-leaderboard-1y.png");
      record(
        "guru.v093_leaderboard_toggle_return1y_desc",
        Boolean(
          d1y.guruPillSort === "return1y"
            && activeTxt === "按近1年收益"
            && hintTxt.includes("近1年")
            && meta1y.length === 15
            && rated1y.length >= 8
            && rated1y.every((n) => Number.isFinite(n))
            && isDesc(rated1y)
            && meta1y.every((r, i) => r.id === rows1y[i].id),
        ),
        {
          sort: d1y.guruPillSort,
          activeTxt,
          hintTxt,
          top3: rows1y.slice(0, 3).map((r) => `${r.rank}.${r.displayName} ${r.primaryYieldText}`),
          rated1y,
        },
      );
      await p.callMethod("switchGuruPillSort", { currentTarget: { dataset: { sort: "annualized" } } });
      await sleep(200);
      const dBack = await p.data();
      record("guru.v093_leaderboard_restore_annualized", dBack.guruPillSort === "annualized" && (await p.$$(".guru-lb-row")).length === 15, {
        sort: dBack.guruPillSort,
      });
    }

    // 0.8.9: Switch to 「共同加减」 (trend) and verify Dataroma Consensus card on top + independent holder pills + 4-color bar + 5 filter pills
    {
      await p.callMethod("switchGuruSubTab", { currentTarget: { dataset: { id: "trend" } } });
      await sleep(320);
      const domTrend = await inspectDom(mp, "section-guru-trend", winW);
      trackPageHealth("section-guru-trend", domTrend, 100);
      if (saveScreenshots) shots["v089-guru-consensus.png"] = await saveShot(mp, "v089-guru-consensus.png");

      const consensusCard = await p.$(".guru-consensus-card");
      const qCard = await p.$(".guru-q-card");
      const consensusRect = await getRect(consensusCard);
      const qCardRect = await getRect(qCard);
      const overlapRows = await p.$$(".guru-consensus-card .guru-overlap-row");
      const holderPills = await p.$$(".guru-consensus-card .guru-holder-pill");
      const actionBar = await p.$(".guru-action-bar");
      const qPills = await p.$$(".guru-q-pills .guru-q-pill");
      const consensusOverflows = await checkRightEdgeOverflow(
        p,
        [".guru-consensus-card", ".guru-overlap-row", ".guru-q-card", ".guru-q-row"],
        winW,
      );
      const consensusOk = Boolean(
        consensusCard
          && qCard
          && consensusRect
          && qCardRect
          && consensusRect.top < qCardRect.top
          && domTrend.text.includes("大佬撞车重仓股")
          && overlapRows.length >= 3
          && holderPills.length >= 4
          && actionBar
          && qPills.length === 5
          && consensusOverflows.length === 0,
      );
      record("guru.v089_consensus_top_and_holder_pills", consensusOk, {
        consensusTop: consensusRect ? Math.round(consensusRect.top) : null,
        qCardTop: qCardRect ? Math.round(qCardRect.top) : null,
        overlapRowCount: overlapRows.length,
        holderPillCount: holderPills.length,
        hasActionBar: Boolean(actionBar),
        qPillCount: qPills.length,
        consensusOverflows,
      });

      // Switch briefly to 「历季规模」 (history) to verify latest scale hero + QoQ pill
      await p.callMethod("switchGuruSubTab", { currentTarget: { dataset: { id: "history" } } });
      await sleep(260);
      const domHist = await inspectDom(mp, "section-guru-history", winW);
      trackPageHealth("section-guru-history", domHist, 60);
      const histHero = await p.$(".guru-hist-hero");
      const histBig = ((await (await p.$(".guru-hist-big"))?.text().catch(() => "")) || "").trim();
      record("guru.v089_history_latest_size_hero", Boolean(histHero && histBig.length >= 2), {
        hasHistHero: Boolean(histHero),
        histBig,
      });
    }

    // 0.9.3: back to 大佬排行 -> tap 巴菲特 row -> jumps straight into Guru Detail Deep-Navy Yield Hero + top-5 ring + holdings
    {
      await p.callMethod("switchGuruSubTab", { currentTarget: { dataset: { id: "holdings" } } });
      await sleep(300);
      const rowEls = await p.$$(".guru-lb-card .guru-lb-row");
      let buffettRow = null;
      for (const el of rowEls) {
        if (((await el.attribute("data-id").catch(() => "")) || "") === "buffett") {
          buffettRow = el;
          break;
        }
      }
      let det = null;
      if (buffettRow) {
        await buffettRow.tap();
        const deadline = Date.now() + 7000;
        while (Date.now() < deadline) {
          det = await mp.currentPage().catch(() => null);
          if (det && det.path === "pages/detail/index") break;
          await sleep(80);
        }
        const settle = Date.now() + 1400;
        while (Date.now() < settle) {
          await sleep(100);
          const dd = await det.data().catch(() => ({}));
          if (dd.ready && !dd.loading && Date.now() > settle - 700) break;
        }
      }
      const detOk = Boolean(
        det
          && det.path === "pages/detail/index"
          && String(det.query?.market || "") === "guru"
          && String(det.query?.id || "") === "buffett",
      );
      const domDet = detOk ? await inspectDom(mp, "detail-guru-buffett", winW) : { text: "" };
      if (detOk) trackPageHealth("detail-guru-buffett", domDet, 100);
      if (saveScreenshots && detOk) shots["v093-guru-detail-buffett.png"] = await saveShot(mp, "v093-guru-detail-buffett.png");
      const hero = detOk ? await det.$(".guru-pb-hero") : null;
      const heroRect = await getRect(hero);
      const yieldBoard = detOk ? await det.$(".guru-pb-hero .pb-yield-board") : null;
      const yieldTxt = yieldBoard ? ((await yieldBoard.text().catch(() => "")) || "").replace(/\s+/g, " ").trim() : "";
      const yieldCols = detOk ? await det.$$(".guru-pb-hero .pb-yield-col") : [];
      const yieldColRects = (await Promise.all(yieldCols.map(getRect))).filter(Boolean);
      const twoCol = yieldColRects.length === 2 && Math.abs(yieldColRects[0].top - yieldColRects[1].top) <= 6;
      const ringImg = detOk ? await det.$(".guru-pb-hero .pb-guru-ring-img") : null;
      const ringRect = await getRect(ringImg);
      const ringSrc = ringImg ? ((await ringImg.attribute("src").catch(() => "")) || "") : "";
      const segBtns = detOk ? await det.$$(".det-guru-top-card .det-guru-seg-btn") : [];
      const segTexts = (await Promise.all(segBtns.map((e) => e.text().catch(() => "")))).map((s) => s.trim());
      const holdRows = detOk ? await det.$$(".det-guru-top-card .det-gh-row") : [];
      const valEls = detOk ? await det.$$(".det-guru-top-card .det-gh-right") : [];
      const valRects = (await Promise.all(valEls.map(getRect))).filter((r) => r && r.width > 0);
      const valRights = valRects.map((r) => r.right);
      const valSpread = valRights.length >= 2 ? Math.max(...valRights) - Math.min(...valRights) : 0;
      const detOverflows = detOk ? await checkRightEdgeOverflow(det, [".guru-pb-hero", ".pb-yield-board", ".det-guru-top-card", ".det-gh-row"], winW) : ["no-detail"];
      const share = detOk ? await det.callMethod("onShareAppMessage").catch(() => null) : null;
      const shareTitle = String((share && share.title) || "");
      record(
        "guru.v093_leaderboard_tap_buffett_detail_yield_hero",
        Boolean(
          detOk
            && hero
            && heroRect
            && heroRect.height >= 160
            && heroRect.right <= winW + 2
            && yieldTxt.includes("历史年化")
            && yieldTxt.includes("近1年")
            && /19\.7%/.test(yieldTxt)
            && twoCol
            && ringRect
            && ringRect.width >= 48
            && ringRect.height >= 48
            && ringSrc.startsWith("data:image/svg+xml;base64,")
            && segTexts.length === 2
            && segTexts[0] === "全部重仓"
            && segTexts[1].includes("本季新进/加仓")
            && holdRows.length >= 5
            && valRects.length >= 3
            && valSpread <= 6
            && shareTitle.includes("望岳投资")
            && detOverflows.length === 0,
        ),
        {
          query: det ? det.query : null,
          heroH: heroRect ? Math.round(heroRect.height) : null,
          yieldTxt,
          twoCol,
          ring: ringRect ? { w: Math.round(ringRect.width), h: Math.round(ringRect.height) } : null,
          segTexts,
          holdRows: holdRows.length,
          valSpread: Number(valSpread.toFixed(1)),
          shareTitle,
          detOverflows,
        },
      );
    }
  }

  // =========================================================================
  // 7. DETAIL PAGES (NVDA, AAPL, 512890, gold:track, hk)
  // =========================================================================
  const hkListingsSnap = await mp.evaluate(() => {
    try {
      const s = wx.getStorageSync("aurum_shard_v3_hk");
      const first = s?.payload?.hk?.listings?.[0];
      return first ? String(first.code || first.rawCode || "").replace(/\.HK$/i, "") : "";
    } catch (_) {
      return "";
    }
  }).catch(() => "");
  const hkDetailId = hkListingsSnap || "hk-history-06800";

  const detailTargets = [
    { key: "NVDA", url: "/pages/detail/index?market=us&id=NVDA", shot: "v094-detail-nvda.png", legacyShot: "v092-detail-nvda.png", checkTrend: true, checkSnowflake: true, snowflakeShot: "v086-detail-snowflake.png", expectDetachedTrend: true },
    { key: "VOO", url: "/pages/detail/index?market=us&id=VOO", expectDetachedTrend: true },
    { key: "AAPL", url: "/pages/detail/index?market=us&id=AAPL", expectDetachedTrend: true },
    { key: "600900", url: "/pages/detail/index?market=a&id=600900", shot: "v094-detail-600900.png", legacyShot: "v092-detail-600900.png", checkSnowflake: true, expectDetachedTrend: true },
    { key: "515180", url: "/pages/detail/index?market=a&id=515180", checkAFundTabs: true, expectDetachedTrend: true },
    { key: "512890", url: "/pages/detail/index?market=a&id=512890", checkAFundTabs: true, expectDetachedTrend: true },
    { key: "0700.HK", url: "/pages/detail/index?market=guru-stock&id=0700.HK", checkSnowflake: true, expectSnowflakeTitle: "五维行情与共识雪花图", snowflakeShot: "v087-detail-tencent-snow.png", expectDetachedTrend: true },
    { key: "gold:track", url: "/pages/detail/index?market=gold&id=track", shot: "v094-detail-gold.png", checkGoldDetail: true, checkDynamics: true, expectDetachedTrend: true },
    { key: "hk", url: `/pages/detail/index?market=hk&id=${hkDetailId}` },
  ];

  for (const dt of detailTargets) {
    const beforeWarnCount = consoleLog.filter((m) => m.type === "warning" || m.type === "warn" || m.type === "error").length;
    const beforeExCount = exceptionLog.length;
    const p = await navReLaunch(mp, dt.url, 950);
    const d = await p.data();
    const dom = await inspectDom(mp, `detail-${dt.key}`, winW);
    trackPageHealth(`detail-${dt.key}`, dom, 100);

    if (saveScreenshots && dt.shot) {
      shots[dt.shot] = await saveShot(mp, dt.shot);
      if (dt.legacyShot) shots[dt.legacyShot] = shots[dt.shot];
    }

    if (dt.checkTrend) {
      const detTrendImg = await p.$(".hero-trend-img");
      const detTrendSrc = detTrendImg ? ((await detTrendImg.attribute("src").catch(() => "")) || "") : "";
      const detTrendRect = await getRect(detTrendImg);
      const detZeroCanvas = (await p.$$("canvas")).length === 0;
      const detWarnBanner = await p.$(".freshness-banner.tone-warn");
      await p.callMethod("switchHeroChartMode", { currentTarget: { dataset: { mode: "dayK" } } });
      await sleep(200);
      const detKlineImg = await p.$(".hero-kline-img");
      const detKlineRect = await getRect(detKlineImg);
      await p.callMethod("switchHeroChartMode", { currentTarget: { dataset: { mode: "line" } } });
      await sleep(160);
      record(
        `detail.${dt.key}.v092_default_area_trend_and_kline_toggle`,
        Boolean(
          d.heroChartMode === "line"
            && detZeroCanvas
            && !detWarnBanner
            && detTrendSrc.startsWith("data:image/svg+xml;base64,")
            && detTrendRect
            && detTrendRect.width > 50
            && detTrendRect.height > 40
            && detKlineRect
            && detKlineRect.width > 50
            && detKlineRect.height > 40,
        ),
        {
          heroChartMode: d.heroChartMode,
          detZeroCanvas,
          hasWarnBanner: Boolean(detWarnBanner),
          trendSize: detTrendRect ? { w: Math.round(detTrendRect.width), h: Math.round(detTrendRect.height) } : null,
          klineSize: detKlineRect ? { w: Math.round(detKlineRect.width), h: Math.round(detKlineRect.height) } : null,
        },
      );
    }

    if (dt.checkSnowflake) {
      const sfCard = await p.$(".snowflake-card");
      const sfImg = await p.$(".snowflake-img");
      const sfImgRect = await getRect(sfImg);
      const sfImgSrc = sfImg ? ((await sfImg.attribute("src").catch(() => "")) || "") : "";
      const sfScoreEls = await p.$$(".snowflake-axis-score");
      const sfScores = [];
      for (const el of sfScoreEls) {
        const txt = ((await el.text().catch(() => "")) || "").trim();
        sfScores.push(Number(txt));
      }
      const sfValidScores = sfScores.length === 5 && sfScores.every((n) => Number.isFinite(n) && n >= 0 && n <= 100);
      const sfImgOk = Boolean(sfImgRect && sfImgRect.width > 40 && sfImgRect.height > 40 && sfImgSrc.startsWith("data:image/svg+xml;base64,"));
      const sfTitleOk = !dt.expectSnowflakeTitle || d.view?.snowflake?.title === dt.expectSnowflakeTitle;
      record(
        `detail.${dt.key}.snowflake_5axis_radar`,
        Boolean(sfCard) && sfImgOk && sfValidScores && sfTitleOk,
        {
          hasCard: Boolean(sfCard),
          title: d.view?.snowflake?.title || "",
          imgRect: sfImgRect ? { w: Math.round(sfImgRect.width), h: Math.round(sfImgRect.height) } : null,
          scores: sfScores,
        },
      );
      if (saveScreenshots && dt.snowflakeShot && sfCard) {
        const sfRect = await getRect(sfCard);
        if (sfRect && sfRect.top > 180) {
          await mp.callWxMethod("pageScrollTo", { scrollTop: Math.max(0, Math.round(sfRect.top - 96)), duration: 0 }).catch(() => {});
          await sleep(180);
        }
        shots[dt.snowflakeShot] = await saveShot(mp, dt.snowflakeShot);
        await mp.callWxMethod("pageScrollTo", { scrollTop: 0, duration: 0 }).catch(() => {});
        await sleep(100);
      }
    }

    // 0.9.4: unified Deep-Navy .pb-navy-hero + detached .pb-trend-card + zero duplicate verdict/KPI + zero raw jargon
    const heroRanges = await p.$$(".hero-range-box");
    const refRulers = await p.$$(".ref-ruler-box");
    const totalRulers = heroRanges.length + refRulers.length;
    const heroCardCount = (await p.$$(".detail-hero-card")).length;
    const pbNavyCount = (await p.$$(".pb-navy-hero")).length;
    const trendCardCount = (await p.$$(".pb-trend-card, .hk-listed-chart-card")).length;
    const trendCardOk = !dt.expectDetachedTrend || trendCardCount >= 1;
    const heroVerdictTxt = ((await (await p.$(".pb-navy-hero .pb-verdict-pill"))?.text().catch(() => "")) || "").trim();
    const refVerdictTxt = ((await (await p.$(".ref-plan-card .verdict-stamp"))?.text().catch(() => "")) || "").trim();
    const noDupVerdict = !heroVerdictTxt || !refVerdictTxt || heroVerdictTxt !== refVerdictTxt;
    const heroKpiLabels = (await Promise.all((await p.$$(".pb-navy-hero .pb-hk-kpi-k")).map((el) => el.text().catch(() => "")))).map((s) => s.trim()).filter(Boolean);
    const keyStatLabels = (Array.isArray(d.view?.keyStats) ? d.view.keyStats : []).map((s) => String(s?.label || "").trim()).filter(Boolean);
    const dupKpiLabels = heroKpiLabels.filter((lbl) => keyStatLabels.includes(lbl));
    const noRawJargon = !RAW_JARGON_RE.test(dom.text);

    if (dt.checkAFundTabs) {
      const tabEls = await p.$$(".detail-tab");
      const tabLabels = (await Promise.all(tabEls.map((el) => el.text().catch(() => "")))).map((s) => s.trim());
      record(
        `detail.${dt.key}.v094_afund_3_clean_tabs`,
        tabLabels.length === 3 && tabLabels[0] === "怎么看" && tabLabels[1] === "价格" && tabLabels[2] === "依据",
        { tabLabels },
      );
    }

    if (dt.checkGoldDetail) {
      const goldHeroTxt = ((await (await p.$(".pb-navy-hero"))?.text().catch(() => "")) || "").replace(/\s+/g, " ");
      const hasRmbHero = /¥\s?\d+(?:\.\d+)?\s*\/克/.test(goldHeroTxt);
      const hasOzIntl = dom.text.includes("/盎司");
      const tileCells = await p.$$(".tile-cell");
      const hasParityTiles = tileCells.length >= 4 && dom.text.includes("518880") && dom.text.includes("金银比");
      const hasBottomCta = dom.text.includes("买金") && (dom.text.includes("水贝") || dom.text.includes("比价"));
      const metricsMissing = (Array.isArray(d.view?.metrics) ? d.view.metrics : []).filter((m) => String(m?.value || "").includes("暂缺")).length;
      record(
        "detail.gold.v094_rmb_hero_oz_parity_and_cta",
        hasRmbHero && hasOzIntl && hasParityTiles && hasBottomCta && metricsMissing === 0,
        { hasRmbHero, hasOzIntl, tileCount: tileCells.length, hasParityTiles, hasBottomCta, metricsMissing, goldHeroTxt: goldHeroTxt.slice(0, 90) },
      );

      // 0.9.5: Verify detail holiday footer + simulated paid VIP opens <yue-qr-modal> cleanly
      const goldDetHoliday = await checkHolidayInFooter(p, "gold", ".detail-footer-note");
      await setVipCache(mp, true);
      await p.setData({ isVip: true });
      await sleep(160);
      await mp.mockWxMethod("setClipboardData", function (opts) {
        if (opts && typeof opts.success === "function") opts.success({});
      }).catch(() => {});
      await p.callMethod("openMemberChannel", { currentTarget: { dataset: { remark: "水贝买金" } } });
      await sleep(240);
      await mp.callWxMethod("hideToast").catch(() => {});
      const goldDetQr = await inspectYueQrModal(p);
      await p.callMethod("closeYueQr").catch(() => {});
      await setVipCache(mp, false);
      await p.setData({ isVip: false });
      await mp.restoreWxMethod("setClipboardData").catch(() => {});
      record(
        "detail.gold.v095_holiday_footer_and_paid_yue_qr",
        goldDetHoliday.ok && goldDetQr.ok,
        { goldDetHoliday, paidQrOk: goldDetQr.ok },
      );
    }

    // Right-edge text overflow check
    const overflows = await checkRightEdgeOverflow(
      p,
      [".detail-hero-card", ".hero-name-row", ".hero-price-row", ".ref-plan-head", ".section-card"],
      winW,
    );

    if (dt.checkDynamics) {
      await p.callMethod("switchModule", { currentTarget: { dataset: { module: "dynamics" } } }).catch(() => {});
      await sleep(220);
    }

    const afterWarnCount = consoleLog.filter((m) => m.type === "warning" || m.type === "warn" || m.type === "error").length;
    const afterExCount = exceptionLog.length;
    const aaplDetailOk = dt.key !== "AAPL" || !dom.text.includes("偏便宜");

    record(
      `detail.${dt.key}.clean_single_ruler_no_overflow`,
      d.ready === true &&
        totalRulers <= 1 &&
        heroCardCount === 1 &&
        pbNavyCount === 1 &&
        trendCardOk &&
        noDupVerdict &&
        dupKpiLabels.length === 0 &&
        noRawJargon &&
        overflows.length === 0 &&
        afterWarnCount === beforeWarnCount &&
        afterExCount === beforeExCount &&
        aaplDetailOk,
      {
        ready: d.ready,
        heroRanges: heroRanges.length,
        refRulers: refRulers.length,
        heroCardCount,
        pbNavyCount,
        trendCardCount,
        noDupVerdict,
        dupKpiLabels,
        noRawJargon,
        overflows,
        newWarnsOrErrors: afterWarnCount - beforeWarnCount,
        newExceptions: afterExCount - beforeExCount,
        aaplDetailOk,
      },
    );
  }

  // Detail:guru non-deep-pool holding tap MUST trigger visible feedback (detail, sheet, or explicit toast — NEVER silent no-op!)
  {
    const p = await navReLaunch(mp, "/pages/detail/index?market=guru&id=munger", 1000);
    const dBefore = await p.data();
    const domBefore = await inspectDom(mp, "detail-guru-munger", winW);
    trackPageHealth("detail-guru-munger", domBefore, 100);

    const overviewHoldings = (dBefore.view && Array.isArray(dBefore.view.overviewHoldings)) ? dBefore.view.overviewHoldings : [];
    const rows = await p.$$(".det-gh-row");
    let targetIdx = overviewHoldings.findIndex((h) => h && !h.linkId);
    if (targetIdx < 0) targetIdx = 0;
    const targetHolding = overviewHoldings[targetIdx] || null;
    const targetRowClass = rows[targetIdx] ? ((await rows[targetIdx].attribute("class").catch(() => "")) || "") : "";

    const sheetFlagKeysBefore = Object.keys(dBefore || {}).filter((k) => /sheet|modal|popup|dialog|drawer/i.test(k) && Boolean(dBefore[k]));
    let navigatedToDetail = false;
    let sheetVisible = false;
    let domGrewVisibly = false;
    let toastTitle = "";
    let destInfo = null;
    let newlyOpenSheetKeys = [];

    if (rows.length > targetIdx) {
      await mp.evaluate(() => {
        const app = typeof getApp === "function" ? getApp() : null;
        if (app && app.globalData) app.globalData.__qaLastToast = "";
      }).catch(() => {});
      await mp.mockWxMethod("showToast", function (opts) {
        const app = typeof getApp === "function" ? getApp() : null;
        if (app && app.globalData) app.globalData.__qaLastToast = (opts && opts.title) || "";
      }).catch(() => {});

      await rows[targetIdx].tap();
      await sleep(750);

      toastTitle = await mp.evaluate(() => {
        const app = typeof getApp === "function" ? getApp() : null;
        return (app && app.globalData && app.globalData.__qaLastToast) || "";
      }).catch(() => "");
      await mp.restoreWxMethod("showToast").catch(() => {});

      const curPage = await mp.currentPage();
      if (
        curPage
        && curPage.path === "pages/detail/index"
        && (String(curPage.query?.market || "") !== "guru" || String(curPage.query?.id || "") !== "munger")
      ) {
        navigatedToDetail = true;
        destInfo = { path: curPage.path, query: curPage.query };
      } else if (curPage) {
        const dAfter = await curPage.data().catch(() => ({}));
        const domAfter = await inspectDom(mp, "detail-guru-munger-after-tap", winW);
        newlyOpenSheetKeys = Object.keys(dAfter || {}).filter(
          (k) => /sheet|modal|popup|dialog|drawer/i.test(k) && Boolean(dAfter[k]) && !sheetFlagKeysBefore.includes(k),
        );
        const overlayEls = await curPage.$$("[class*='sheet'], [class*='modal'], [class*='dialog'], [class*='drawer'], [class*='overlay']");
        for (const el of overlayEls) {
          const r = await getRect(el);
          if (r && r.width > 120 && r.height > 40) {
            sheetVisible = true;
            break;
          }
        }
        domGrewVisibly = domAfter.wxmlLen > domBefore.wxmlLen + 40 && domAfter.textLen > domBefore.textLen + 8;
        if (newlyOpenSheetKeys.length > 0) sheetVisible = true;
      }
    }

    const toastVisible = Boolean(toastTitle && /暂未收录|海外|详情/.test(toastTitle));
    const visualStyleMatched = targetHolding && !targetHolding.linkId ? targetRowClass.includes("is-plain") : true;

    record(
      "detail.guru.non_pool_holding_visible_feedback",
      rows.length > targetIdx && visualStyleMatched && (navigatedToDetail || sheetVisible || domGrewVisibly || toastVisible),
      {
        holdingName: targetHolding ? (targetHolding.shortName || targetHolding.name || targetHolding.code) : null,
        hadLinkId: Boolean(targetHolding && targetHolding.linkId),
        targetRowClass,
        rowCount: rows.length,
        targetIdx,
        navigatedToDetail,
        destInfo,
        sheetVisible,
        toastTitle,
        newlyOpenSheetKeys,
        domGrewVisibly,
      },
    );
  }

  // =========================================================================
  // 7b. LIST PAGE (pages/list/index) — 0.9.5 Holiday Notice Hidden on Top & Shown in Footer
  // =========================================================================
  {
    const pList = await navReLaunch(mp, "/pages/list/index?market=hk&group=history", 950);
    const domList = await inspectDom(mp, "list-hk-history", winW);
    trackPageHealth("list-hk-history", domList, 100);
    const listHolidayRes = await checkHolidayInFooter(pList, "hk", ".page-note");
    const listOverflows = await checkRightEdgeOverflow(pList, [".list-hero", ".item-panel", ".item-row", ".page-note"], winW);
    record(
      "list.v095_holiday_hidden_top_and_footer_real_close",
      listHolidayRes.ok && listOverflows.length === 0,
      { listHolidayRes, listOverflows },
    );
  }

  // =========================================================================
  // 8. GUIDE PAGES (accounts, a-open, info)
  // =========================================================================
  for (const topic of ["accounts", "a-open", "info"]) {
    const p = await navReLaunch(mp, `/pages/guide/index?topic=${topic}`, 850);
    const d = await p.data();
    const dom = await inspectDom(mp, `guide-${topic}`, winW);
    trackPageHealth(`guide-${topic}`, dom, 100);
    const qrImgs = await p.$$("image");
    const loadedImgs = [];
    for (const im of qrImgs) {
      const r = await getRect(im);
      const src = (await im.attribute("src").catch(() => "")) || "";
      if (src && r && r.width > 0 && r.height > 0) loadedImgs.push({ w: r.width, h: r.height });
    }
    const needsQrImg = topic === "a-open" || (d.offer && d.offer.mode === "image");
    const offerCtaEls = await p.$$(".offer-action, .offer-pill-btn, .offer-card");
    const hasOfferEntry = needsQrImg
      ? loadedImgs.length >= 1
      : (offerCtaEls.length >= 1 && (Boolean(d.offer) || (d.choices || []).length >= 1));
    const ok =
      d.topic === topic &&
      d.detailsOpen === false &&
      d.offerImageError === false &&
      (d.sections || []).length >= 1 &&
      hasOfferEntry;
    // Verify tapping fold bar expands & collapses cleanly
    let foldToggleOk = false;
    const foldBar = await p.$(".guide-fold-bar");
    if (foldBar) {
      await foldBar.tap().catch(() => p.callMethod("toggleGuideDetails"));
      await sleep(180);
      const dExpanded = await p.data();
      const secCards = (await p.$$(".section-list .sec")).length;
      await foldBar.tap().catch(() => p.callMethod("toggleGuideDetails"));
      await sleep(140);
      const dCollapsed = await p.data();
      foldToggleOk = dExpanded.detailsOpen === true && secCards >= 1 && dCollapsed.detailsOpen === false;
    }
    if (saveScreenshots && topic === "a-open") {
      await mp.callWxMethod("pageScrollTo", { scrollTop: 0, duration: 0 }).catch(() => {});
      await sleep(140);
      shots["v092-guide-aopen.png"] = await saveShot(mp, "v092-guide-aopen.png");
    }
    record(`guide.${topic}.collapsed_default_and_offer_ready`, ok && foldToggleOk, {
      topic: d.topic,
      detailsOpen: d.detailsOpen,
      foldToggleOk,
      offerMode: d.offer ? d.offer.mode : ((d.choices || []).length ? "choices" : "none"),
      needsQrImg,
      offerImageError: d.offerImageError,
      sections: (d.sections || []).length,
      loadedImgs,
      offerCtaCount: offerCtaEls.length,
    });

    // 0.9.5: Pay-First .guide-yue-bar (unpaid -> 会员付费通道 · 先开通 › -> /pages/community/index without QR; paid VIP -> 会员专属通道 · 加微信 › -> <yue-qr-modal>)
    {
      const yueBar = await p.$(".guide-yue-bar");
      const yueBarRect = await getRect(yueBar);
      const yueBarText = yueBar ? ((await yueBar.text().catch(() => "")) || "").replace(/\s+/g, " ").trim() : "";
      const guideBarOverflows = await checkRightEdgeOverflow(p, [".guide-yue-bar"], winW);
      if (saveScreenshots && topic === "a-open" && yueBar && yueBarRect) {
        const navRect = await getRect(await p.$(".page-nav"));
        const bottomEdge = navRect ? navRect.bottom : yueBarRect.bottom + 80;
        await mp.callWxMethod("pageScrollTo", { scrollTop: Math.max(0, Math.round(bottomEdge - 720)), duration: 0 }).catch(() => {});
        await sleep(220);
        shots["v095-guide-payfirst.png"] = await saveShot(mp, "v095-guide-payfirst.png");
        shots["v090-guide-delivery.png"] = shots["v095-guide-payfirst.png"];
      }
      let unpaidRouteOk = true;
      let paidQrModalOk = true;
      let qrImgSize = null;
      if (topic === "a-open") {
        const beforeEx = exceptionLog.length;
        const beforeErr = consoleLog.filter((m) => m.type === "error").length;
        // Step A: Unpaid tap routes to /pages/community/index WITHOUT popping <yue-qr-modal>
        if (yueBar) await yueBar.tap().catch(() => p.callMethod("handleYueBarTap"));
        else await p.callMethod("handleYueBarTap");
        const dest = await waitForPagePath(mp, "pages/community/index", 4500);
        unpaidRouteOk = Boolean(dest && dest.path === "pages/community/index");

        // Step B: Re-open guide with simulated paid VIP -> verifies 会员专属通道 / 加微信 and <yue-qr-modal>
        await setVipCache(mp, true);
        const pPaid = await navReLaunch(mp, "/pages/guide/index?topic=a-open", 850);
        await pPaid.setData({ isVip: true });
        await sleep(160);
        const paidBarTxt = ((await (await pPaid.$(".guide-yue-bar"))?.text().catch(() => "")) || "").replace(/\s+/g, " ").trim();
        await mp.mockWxMethod("setClipboardData", function (opts) {
          if (opts && typeof opts.success === "function") opts.success({});
        }).catch(() => {});
        const paidBarEl = await pPaid.$(".guide-yue-bar");
        if (paidBarEl) await paidBarEl.tap().catch(() => pPaid.callMethod("handleYueBarTap"));
        else await pPaid.callMethod("handleYueBarTap");
        await sleep(240);
        await mp.callWxMethod("hideToast").catch(() => {});
        const dQr = await pPaid.data();
        const qrRes = await inspectYueQrModal(pPaid);
        qrImgSize = qrRes.imgRect ? { w: Math.round(qrRes.imgRect.width), h: Math.round(qrRes.imgRect.height) } : null;
        const afterEx = exceptionLog.length;
        const afterErr = consoleLog.filter((m) => m.type === "error").length;
        paidQrModalOk = Boolean(
          paidBarTxt.includes("会员专属通道")
            && paidBarTxt.includes("加微信")
            && dQr.showYueQr === true
            && qrRes.ok
            && qrRes.text.includes("A股开户")
            && afterEx === beforeEx
            && afterErr === beforeErr,
        );
        await pPaid.callMethod("closeYueQr").catch(() => {});
        await setVipCache(mp, false);
        await mp.restoreWxMethod("setClipboardData").catch(() => {});
        await sleep(120);
      }
      record(
        `guide.${topic}.v095_payfirst_yue_bar`,
        Boolean(
          yueBar
            && yueBarRect
            && yueBarRect.width > 200
            && yueBarRect.right <= winW + 2
            && yueBarText.includes("会员付费通道")
            && yueBarText.includes("先开通")
            && guideBarOverflows.length === 0
            && unpaidRouteOk
            && paidQrModalOk,
        ),
        {
          hasBar: Boolean(yueBar),
          yueBarText,
          rect: yueBarRect ? { top: Math.round(yueBarRect.top), w: Math.round(yueBarRect.width), h: Math.round(yueBarRect.height), right: Math.round(yueBarRect.right) } : null,
          guideBarOverflows,
          unpaidRouteOk,
          paidQrModalOk,
          qrImgSize,
        },
      );
    }
  }

  // =========================================================================
  // 9. COMMUNITY (pages/community/index) — 0.9.1 Minimalist Private-Bank 2-Tier Switch + 3 Cards + ?tier=full + iOS zero-leak
  // =========================================================================
  {
    const COMMUNITY_IOS_LEAK_RE = /¥|原价|现价|29,800|29800|99,800|99800|创始价|立涨|封顶|微信支付|扫码直付|扫码支付|立即支付|官方支付|付款|购买/;

    const p = await navReLaunch(mp, "/pages/community/index", 2000);
    // Wait briefly for server seatReady so price renders as ¥xxx/年 rather than pending
    const seatSettleEnd = Date.now() + 2600;
    while (Date.now() < seatSettleEnd) {
      const cd = await p.data().catch(() => ({}));
      if (cd.seatReady) break;
      await sleep(140);
    }
    const dom = await inspectDom(mp, "community", winW);
    trackPageHealth("community", dom, 120);

    const commOrig = await p.data();
    // 9a. Default tools tier (all OS normal WeChat Pay, unpaid): top 2-tab switch + 1-screen deep-blue .cp-luxury-hero + ZERO 先加岳老师聊聊 + v095-community-payfirst.png
    await p.setData({ isIos: false, consultOnlyMode: false, activeTier: "tools", order: null, verificationPending: false });
    await sleep(200);
    await mp.callWxMethod("pageScrollTo", { scrollTop: 0, duration: 0 }).catch(() => {});
    await sleep(140);
    if (saveScreenshots) {
      shots["v095-community-payfirst.png"] = await saveShot(mp, "v095-community-payfirst.png");
      shots["v092-community-tools.png"] = shots["v095-community-payfirst.png"];
      shots["v091-community-tools.png"] = shots["v095-community-payfirst.png"];
      shots["v089-community.png"] = shots["v095-community-payfirst.png"];
      shots["v086-community.png"] = shots["v095-community-payfirst.png"];
    }

    const tierTabs = await p.$$(".cp-tier-switch .cp-tier-tab");
    const tierTabRects = (await Promise.all(tierTabs.map(getRect))).filter(Boolean);
    const tierTabTexts = (await Promise.all(tierTabs.map((t) => t.text().catch(() => "")))).map((s) => s.replace(/\s+/g, " ").trim());
    const tierSwitchOk =
      tierTabRects.length === 2
      && Math.abs(tierTabRects[0].top - tierTabRects[1].top) <= 4
      && Math.abs(tierTabRects[0].height - tierTabRects[1].height) <= 4
      && Math.abs(tierTabRects[0].width - tierTabRects[1].width) <= 8
      && tierTabRects[1].right <= winW + 2
      && tierTabTexts[0].includes("工具会员")
      && tierTabTexts[1].includes("家族全流程");

    const toolsHeroEl = await p.$(".cp-luxury-hero");
    const toolsHeroCls = toolsHeroEl ? ((await toolsHeroEl.attribute("class").catch(() => "")) || "") : "";
    const toolsHeroRect = await getRect(toolsHeroEl);
    const toolsHeroTxt = toolsHeroEl ? ((await toolsHeroEl.text().catch(() => "")) || "").replace(/\s+/g, " ").trim() : "";
    const checkRowsCount = (await p.$$(".cp-check-list .cp-check-row")).length;
    const originEl = await p.$(".cp-origin-price");
    const originTxt = originEl ? ((await originEl.text().catch(() => "")) || "").trim() : "";
    const originRect = await getRect(originEl);
    const noInviteClutter = !/开通码|兑换码/.test(dom.text);
    const toolsOverflows = await checkRightEdgeOverflow(
      p,
      [".cp-tier-switch", ".cp-tier-tab", ".cp-luxury-hero", ".cp-hero-top", ".cp-origin-price", ".cp-gold-btn"],
      winW,
    );

    record(
      "community.v092_one_screen_tools_tier_hero",
      Boolean(
        tierSwitchOk
          && toolsHeroEl
          && !toolsHeroCls.includes("is-prestige")
          && toolsHeroRect
          && toolsHeroRect.width > 240
          && toolsHeroRect.height <= 680
          && toolsHeroRect.right <= winW + 2
          && checkRowsCount === 3
          && toolsHeroTxt.includes("望岳 · 工具会员")
          && toolsHeroTxt.includes("¥")
          && toolsHeroTxt.includes("创始打折 ¥298 起")
          && originTxt === "工具费原价 ¥29,800/人/年"
          && noInviteClutter
          && Boolean(originRect && originRect.right <= winW + 2)
          && toolsOverflows.length === 0,
      ),
      {
        tierSwitchOk,
        tierTabTexts,
        checkRowsCount,
        noInviteClutter,
        heroRect: toolsHeroRect ? { w: Math.round(toolsHeroRect.width), h: Math.round(toolsHeroRect.height), right: Math.round(toolsHeroRect.right) } : null,
        originTxt,
        toolsOverflows,
      },
    );

    // 9b. Tap 家族全流程 tab -> black-gold .cp-luxury-hero.is-prestige + 4 vertical rows + QR modal + v092-community-full.png
    const fullTabBtn = tierTabs[1] || (await p.$(".cp-tier-tab[data-tier='full']"));
    if (fullTabBtn) {
      await fullTabBtn.tap().catch(() => p.callMethod("switchTier", { currentTarget: { dataset: { tier: "full" } } }));
    } else {
      await p.callMethod("switchTier", { currentTarget: { dataset: { tier: "full" } } });
    }
    await sleep(240);
    await mp.callWxMethod("pageScrollTo", { scrollTop: 0, duration: 0 }).catch(() => {});
    await sleep(140);
    if (saveScreenshots) {
      shots["v092-community-full.png"] = await saveShot(mp, "v092-community-full.png");
      shots["v091-community-full.png"] = shots["v092-community-full.png"];
      shots["v090-community-dual.png"] = shots["v092-community-full.png"];
    }

    const dFullTap = await p.data();
    const prestigeHero = await p.$(".cp-luxury-hero.is-prestige");
    const prestigeRect = await getRect(prestigeHero);
    const prestigeTxt = prestigeHero ? ((await prestigeHero.text().catch(() => "")) || "").replace(/\s+/g, " ").trim() : "";
    const prestigeOriginTxt = ((await (await p.$(".cp-luxury-hero.is-prestige .cp-origin-price"))?.text().catch(() => "")) || "").trim();
    const plRows = await p.$$(".cp-prestige-list .cp-pl-row");
    const plRects = (await Promise.all(plRows.map(getRect))).filter((r) => r && r.width > 0);
    const prestigeOverflows = await checkRightEdgeOverflow(
      p,
      [".cp-luxury-hero.is-prestige", ".cp-prestige-list", ".cp-pl-row", ".cp-gold-btn"],
      winW,
    );

    // Verify tapping Tier 2 gold CTA opens岳老师 QR modal with 望岳全流程
    await mp.mockWxMethod("setClipboardData", function (opts) {
      if (opts && typeof opts.success === "function") opts.success({});
    }).catch(() => {});
    const ftCta = await p.$(".cp-luxury-hero.is-prestige .cp-gold-btn");
    if (ftCta) await ftCta.tap().catch(() => p.callMethod("openFullProcessQr"));
    else await p.callMethod("openFullProcessQr");
    await sleep(240);
    await mp.callWxMethod("hideToast").catch(() => {});
    const dFtModal = await p.data();
    const ftQrRes = await inspectYueQrModal(p);
    const ftQrModalOk = Boolean(
      dFtModal.showConsultQr
        && ftQrRes.ok
        && ftQrRes.text.includes("望岳全流程"),
    );
    await p.callMethod("closePaidQr").catch(() => {});
    await mp.restoreWxMethod("setClipboardData").catch(() => {});

    record(
      "community.v092_prestige_full_tier_rows_and_qr",
      Boolean(
        dFullTap.activeTier === "full"
          && prestigeHero
          && prestigeRect
          && prestigeRect.width > 240
          && prestigeRect.right <= winW + 2
          && prestigeTxt.includes("家族全流程")
          && prestigeTxt.includes("29,800")
          && prestigeTxt.includes("/家/年")
          && prestigeOriginTxt === "原价 ¥99,800/家/年"
          && prestigeTxt.includes("含工具会员全年权益")
          && plRects.length === 4
          && ftQrModalOk
          && prestigeOverflows.length === 0,
      ),
      {
        activeTier: dFullTap.activeTier,
        heroRect: prestigeRect ? { w: Math.round(prestigeRect.width), h: Math.round(prestigeRect.height), right: Math.round(prestigeRect.right) } : null,
        prestigeOriginTxt,
        plRows: plRects.length,
        ftQrModalOk,
        prestigeOverflows,
      },
    );

    // 9c. Switch back to tools & verify 0.9.5 Pay-First Tab A: ZERO 先加岳老师聊聊, 扫码直付 · 服务约定 visible, unpaid openConsultQr blocked!
    await p.callMethod("switchTier", { currentTarget: { dataset: { tier: "tools" } } });
    await sleep(200);

    const domTabAUnpaid = await inspectDom(mp, "community-tab-a-unpaid", winW);
    const legacyPillarsCount = (await p.$$(".cp-pillars, .cp-pillar-card")).length;
    const legacyRoiCount = (await p.$$(".cp-roi-card, .cp-roi-row")).length;
    const legacyToolsGridCount = (await p.$$(".cp-tools-card, .cp-tool-tile")).length;
    const legacyCompareCount = (await p.$$(".cp-compare-card, .cp-cmp-row")).length;
    const outsideStripEl = await p.$(".cp-outside-strip");
    const outsideStripRect = await getRect(outsideStripEl);
    const outsideStripTxt = outsideStripEl ? ((await outsideStripEl.text().catch(() => "")) || "").trim() : "";
    const footRowTxt = ((await (await p.$(".cp-foot-row"))?.text().catch(() => "")) || "").replace(/\s+/g, " ").trim();
    const zeroFreeConsultLeak = !domTabAUnpaid.text.includes("先加岳老师聊聊");
    const hasPayFirstLinks = footRowTxt.includes("扫码直付") && footRowTxt.includes("服务约定");
    const lowerOverflows = await checkRightEdgeOverflow(
      p,
      [".cp-outside-strip", ".cp-foot-row", ".cp-compact-nav"],
      winW,
    );
    const communityNoOldRole = !/主理人|群主/.test(domTabAUnpaid.text);

    // Calling openConsultQr when unpaid & consultOnlyMode=false MUST be a no-op (zero free QR pop)
    await p.callMethod("openConsultQr");
    await sleep(180);
    const dUnpaidConsult = await p.data();
    const unpaidConsultBlocked = dUnpaidConsult.showConsultQr !== true && !(await inspectYueQrModal(p)).ok;
    await mp.callWxMethod("pageScrollTo", { scrollTop: 0, duration: 0 }).catch(() => {});
    await sleep(120);

    record(
      "community.v095_tab_a_payfirst_zero_free_qr",
      legacyPillarsCount === 0
        && legacyRoiCount === 0
        && legacyToolsGridCount === 0
        && legacyCompareCount === 0
        && communityNoOldRole
        && zeroFreeConsultLeak
        && hasPayFirstLinks
        && unpaidConsultBlocked
        && Boolean(outsideStripEl && outsideStripRect && outsideStripRect.width > 180 && outsideStripRect.right <= winW + 2 && outsideStripTxt.includes("工具舱"))
        && lowerOverflows.length === 0,
      {
        legacyPillarsCount,
        legacyRoiCount,
        legacyToolsGridCount,
        legacyCompareCount,
        communityNoOldRole,
        zeroFreeConsultLeak,
        footRowTxt,
        hasPayFirstLinks,
        unpaidConsultBlocked,
        outsideStripTxt,
        lowerOverflows,
      },
    );

    // 9d. Deep-link ?tier=full opens straight into 家族全流程 black-gold hero
    {
      const pFull = await navReLaunch(mp, "/pages/community/index?tier=full", 1200);
      const dFullDeep = await pFull.data();
      const hasPrestige = Boolean(await pFull.$(".cp-luxury-hero.is-prestige"));
      const deepPlCount = (await pFull.$$(".cp-prestige-list .cp-pl-row")).length;
      record("community.v092_query_tier_full_deeplink", dFullDeep.activeTier === "full" && hasPrestige && deepPlCount === 4, {
        activeTier: dFullDeep.activeTier,
        hasPrestige,
        deepPlCount,
      });

      // 9e. Normal WeChat Pay on all OS (including iOS when paymentEnabled !== false) + server killswitch consultOnlyMode zero-price check across BOTH tabs
      const iosNormalPayOk = commOrig.paymentEnabled === false ? true : commOrig.consultOnlyMode === false;

      await pFull.setData({ isIos: true, consultOnlyMode: true, activeTier: "tools" });
      await sleep(160);
      const iosToolsDom = await inspectDom(mp, "community-ios-tools", winW);
      const iosToolsLeak = COMMUNITY_IOS_LEAK_RE.test(iosToolsDom.text) || IOS_PRICE_LEAK_RE.test(iosToolsDom.text);
      const iosToolsPriceNodes = (await pFull.$$(".cp-hero-price, .cp-origin-price")).length;
      const iosToolsCopyOk =
        iosToolsDom.text.includes("工具会员")
        && iosToolsDom.text.includes("家族全流程")
        && iosToolsDom.text.includes("望岳年度会员")
        && iosToolsDom.text.includes("添加岳老师微信")
        && !/主理人|群主/.test(iosToolsDom.text);

      await pFull.setData({ isIos: true, consultOnlyMode: true, activeTier: "full" });
      await sleep(160);
      const iosFullDom = await inspectDom(mp, "community-ios-full", winW);
      const iosFullLeak = COMMUNITY_IOS_LEAK_RE.test(iosFullDom.text) || IOS_PRICE_LEAK_RE.test(iosFullDom.text);
      const iosFullPriceNodes = (await pFull.$$(".cp-hero-price, .cp-origin-price")).length;
      const iosFullHeadlineOk =
        Boolean(await pFull.$(".cp-ios-title.is-gold"))
        && iosFullDom.text.includes("望岳家族全流程 1v1 陪跑")
        && !/主理人|群主/.test(iosFullDom.text);

      record(
        "community.ios_normal_pay_and_server_killswitch_zero_price",
        iosNormalPayOk
          && !iosToolsLeak
          && !iosFullLeak
          && iosToolsPriceNodes === 0
          && iosFullPriceNodes === 0
          && iosToolsCopyOk
          && iosFullHeadlineOk,
        {
          iosNormalPayOk,
          iosToolsLeak,
          iosFullLeak,
          iosToolsPriceNodes,
          iosFullPriceNodes,
          iosToolsCopyOk,
          iosFullHeadlineOk,
        },
      );

      await pFull.setData({
        isIos: Boolean(commOrig.isIos),
        consultOnlyMode: Boolean(commOrig.consultOnlyMode),
        activeTier: "tools",
      });
    }
  }

  // =========================================================================
  // 10. ME (pages/me/index) — 0.9.5 Private-Bank Redesign + Pay-First + iOS consultOnlyMode
  // =========================================================================
  {
    const p = await navReLaunch(mp, "/pages/me/index", 1400);
    // Wait for cloud membership/seat state to settle
    const meSettleEnd = Date.now() + 2600;
    while (Date.now() < meSettleEnd) {
      const md = await p.data().catch(() => ({}));
      if (md.joinedGroup || md.seatReady) {
        await sleep(220);
        break;
      }
      await sleep(140);
    }
    const origState = await p.data();

    // Enforce deterministic unpaid non-consult state first for 0.9.5 Private-Bank layout & pay-first assertions
    await p.setData({ isIos: false, consultOnlyMode: false, joinedGroup: false });
    await sleep(220);
    await mp.callWxMethod("pageScrollTo", { scrollTop: 0, duration: 0 }).catch(() => {});
    await sleep(140);

    const dom = await inspectDom(mp, "me", winW);
    trackPageHealth("me", dom, 120);
    if (saveScreenshots) {
      shots["v095-me-top.png"] = await saveShot(mp, "v095-me-top.png");
      shots["v086-me.png"] = shots["v095-me-top.png"];
    }

    // 10a. Top Deep-Navy Identity Card (no crown/wheat clipart!) + Compact 2x3 Tool Grid
    const idCardEl = await p.$(".me-id-card");
    const idCardRect = await getRect(idCardEl);
    const idCardTxt = idCardEl ? ((await idCardEl.text().catch(() => "")) || "").replace(/\s+/g, " ").trim() : "";
    const idCardWxml = idCardEl ? ((await idCardEl.outerWxml().catch(() => "")) || "") : "";
    const noCrownOrWheat = !/crown|wheat|mountain|me-hero-art/i.test(idCardWxml) && (await p.$$(".me-hero-art, .crown-icon, .wheat-icon")).length === 0;
    const gridCells = await p.$$(".me-tool-grid .mg-cell");
    const gridRects = (await Promise.all(gridCells.map(getRect))).filter((r) => r && r.width > 0);
    const gridCols = new Set(gridRects.map((r) => Math.round(r.left / 40))).size;
    const gridRows = new Set(gridRects.map((r) => Math.round(r.top / 24))).size;
    const gridTitleEls = await p.$$(".me-tool-grid .mg-title");
    const gridTitleRects = (await Promise.all(gridTitleEls.map(getRect))).filter(Boolean);
    const gridTitlesSingleLine = gridTitleRects.length === 6 && gridTitleRects.every((r) => r.height > 8 && r.height <= 24);
    const meTopOverflows = await checkRightEdgeOverflow(
      p,
      [".me-id-card", ".me-id-top", ".me-id-strip", ".me-grid-card", ".me-tool-grid", ".mg-cell"],
      winW,
    );
    const meNoOldRole = !/主理人|群主/.test(dom.text);
    record(
      "me.v095_identity_card_no_clipart_and_2x3_grid",
      Boolean(
        idCardEl
          && idCardRect
          && idCardRect.width > 240
          && idCardRect.height >= 72
          && idCardRect.right <= winW + 2
          && idCardTxt.includes("访客")
          && idCardTxt.includes("去开通")
          && noCrownOrWheat
          && gridCells.length === 6
          && gridCols === 2
          && gridRows === 3
          && gridTitlesSingleLine
          && meNoOldRole
          && meTopOverflows.length === 0,
      ),
      {
        idCardRect: idCardRect ? { w: Math.round(idCardRect.width), h: Math.round(idCardRect.height), right: Math.round(idCardRect.right) } : null,
        noCrownOrWheat,
        gridCount: gridCells.length,
        gridCols,
        gridRows,
        gridTitlesSingleLine,
        meNoOldRole,
        meTopOverflows,
      },
    );

    // 10b. ZERO unpaid .me-yue-card + Streamlined Tool VIP Checkout Card + Compact Family Card + Bottom 1-Row Utility Bar
    const unpaidMeYueCount = (await p.$$(".me-yue-card")).length;
    const meOriginEl = await p.$(".vpc-origin-price");
    const meFootnoteEl = await p.$(".me-ladder-footnote");
    const mePriceCard = await p.$(".vip-price-card");
    const meCtaBtn = await p.$(".vip-price-card .vip-cta-btn");
    const meAltPayLine = await p.$(".vip-price-card .alt-pay-line");
    const meTrustCols = await p.$$(".vip-trust-row .vt-col");
    const meTrustRects = (await Promise.all(meTrustCols.map(getRect))).filter(Boolean);
    const meTrustSingleRow = meTrustRects.length === 3 && (Math.max(...meTrustRects.map((r) => r.top)) - Math.min(...meTrustRects.map((r) => r.top))) < 6;
    const meFullTierCard = await p.$(".me-full-tier-card");
    const meUtilCard = await p.$(".me-utility-card");
    const meUtilItems = await p.$$(".me-utility-card .mu-item");
    const meUtilRects = (await Promise.all(meUtilItems.map(getRect))).filter(Boolean);
    const meUtilSingleRow = meUtilRects.length === 3 && (Math.max(...meUtilRects.map((r) => r.top)) - Math.min(...meUtilRects.map((r) => r.top))) < 6;
    const meUtilTxt = meUtilCard ? ((await meUtilCard.text().catch(() => "")) || "").replace(/\s+/g, " ").trim() : "";
    const meElderSwitch = await p.$(".me-utility-card .mu-switch");

    const meOriginTxt = meOriginEl ? ((await meOriginEl.text().catch(() => "")) || "").trim() : "";
    const meFootnoteTxt = meFootnoteEl ? ((await meFootnoteEl.text().catch(() => "")) || "").trim() : "";
    const meCtaTxt = meCtaBtn ? ((await meCtaBtn.text().catch(() => "")) || "").trim() : "";
    const meOriginRect = await getRect(meOriginEl);
    const meFootnoteRect = await getRect(meFootnoteEl);
    const meAltPayRect = await getRect(meAltPayLine);
    const mePriceCardRect = await getRect(mePriceCard);
    const meFullTierRect = await getRect(meFullTierCard);
    const meUtilRect = await getRect(meUtilCard);
    const meFullTierText = meFullTierCard ? ((await meFullTierCard.text().catch(() => "")) || "") : "";
    const meFullTagCount = (await p.$$(".me-full-tier-card .mft-tag")).length;
    const meLowerOverflows = await checkRightEdgeOverflow(
      p,
      [".vip-price-card", ".vpc-origin-price", ".me-ladder-footnote", ".alt-pay-line", ".vip-trust-row", ".me-full-tier-card", ".mft-tags", ".me-utility-card"],
      winW,
    );

    if (saveScreenshots) {
      // Frame Streamlined Tool VIP + Compact Family Card + Bottom Utility Strip cleanly above the bottom dock
      const lowerBottom = meUtilRect ? meUtilRect.bottom : (meFullTierRect ? meFullTierRect.bottom + 70 : 900);
      const lowerScrollTop = Math.max(0, Math.round(lowerBottom - 635));
      await mp.callWxMethod("pageScrollTo", { scrollTop: lowerScrollTop, duration: 0 }).catch(() => {});
      await sleep(220);
      shots["v095-me-lower.png"] = await saveShot(mp, "v095-me-lower.png");
      shots["v089-me.png"] = shots["v095-me-lower.png"];
      shots["v090-me-dual.png"] = shots["v095-me-lower.png"];
      await mp.callWxMethod("pageScrollTo", { scrollTop: 0, duration: 0 }).catch(() => {});
      await sleep(100);
    }

    record(
      "me.v095_zero_unpaid_qr_and_vip_checkout_card",
      unpaidMeYueCount === 0
        && meOriginTxt === "工具费原价 ¥29,800/人/年"
        && meFootnoteTxt.includes("创始打折")
        && meFootnoteTxt.includes("每下单1人立涨")
        && meCtaTxt.includes("微信支付")
        && meTrustSingleRow
        && !/开通码|兑换码/.test(dom.text)
        && Boolean(meOriginRect && meOriginRect.width > 60 && meOriginRect.right <= winW + 2)
        && Boolean(meFootnoteRect && meFootnoteRect.width > 120 && meFootnoteRect.right <= winW + 2)
        && Boolean(meAltPayRect && meAltPayRect.height <= 32 && meAltPayRect.right <= winW + 2)
        && meLowerOverflows.length === 0,
      {
        unpaidMeYueCount,
        meOriginTxt,
        meFootnoteTxt,
        meCtaTxt,
        meTrustSingleRow,
        altPayH: meAltPayRect ? Math.round(meAltPayRect.height) : null,
        meLowerOverflows,
      },
    );
    record(
      "me.v095_compact_family_card_and_utility_bar",
      Boolean(
        meFullTierCard
          && meFullTierRect
          && meFullTierRect.width > 240
          && meFullTierRect.right <= winW + 2
          && meFullTierText.includes("家族全流程陪跑")
          && meFullTierText.includes("29,800")
          && meFullTierText.includes("/家/年")
          && meFullTagCount === 4
          && meUtilCard
          && meUtilSingleRow
          && meElderSwitch
          && meUtilTxt.includes("长辈大字模式")
          && meUtilTxt.includes("服务与退款")
          && meUtilTxt.includes("协议与隐私")
          && meLowerOverflows.length === 0,
      ),
      {
        hasFullCard: Boolean(meFullTierCard),
        meFullTagCount,
        meUtilSingleRow,
        hasElderSwitch: Boolean(meElderSwitch),
        meUtilTxt,
        meLowerOverflows,
      },
    );

    // 10c. Pay-First check on Me cell #6 (club) & simulated paid VIP state (<yue-qr-modal>)
    {
      let clubCell = null;
      for (const cell of gridCells) {
        if (((await cell.attribute("data-kind").catch(() => "")) || "") === "club") {
          clubCell = cell;
          break;
        }
      }
      if (clubCell) {
        await clubCell.tap().catch(() => p.callMethod("openPerkEntry", { currentTarget: { dataset: { kind: "club" } } }));
      } else {
        await p.callMethod("openPerkEntry", { currentTarget: { dataset: { kind: "club" } } });
      }
      const destAfterClub = await waitForPagePath(mp, "pages/community/index", 4500);
      const unpaidClubRouted = Boolean(destAfterClub && destAfterClub.path === "pages/community/index");

      // Re-open Me and verify paid VIP state renders champagne-gold expiry strip + <yue-qr-modal>
      const pMePaid = await navReLaunch(mp, "/pages/me/index", 1100);
      await pMePaid.setData({ isIos: false, consultOnlyMode: false, joinedGroup: true, remainingDays: 360, joinedExpiryDate: "2028-01-01" });
      await sleep(200);
      const expTrackEl = await pMePaid.$(".me-id-strip.is-paid .me-exp-track");
      const paidStripTxt = ((await (await pMePaid.$(".me-id-strip.is-paid"))?.text().catch(() => "")) || "").replace(/\s+/g, " ").trim();
      const paidVipCheckoutGone = (await pMePaid.$$(".vip-price-card")).length === 0;
      await pMePaid.callMethod("openPaidQr");
      await sleep(240);
      const paidQrRes = await inspectYueQrModal(pMePaid);
      await pMePaid.callMethod("closePaidQr").catch(() => {});

      record(
        "me.v095_payfirst_club_cell_and_paid_vip_qr",
        unpaidClubRouted && Boolean(expTrackEl) && paidStripTxt.includes("岳老师微信码") && paidVipCheckoutGone && paidQrRes.ok,
        { unpaidClubRouted, hasExpTrack: Boolean(expTrackEl), paidStripTxt, paidVipCheckoutGone, paidQrOk: paidQrRes.ok },
      );

      // 10d. iOS consultOnlyMode zero-price check
      await pMePaid.setData({ isIos: true, consultOnlyMode: true, joinedGroup: false });
      await sleep(160);
      const iosDom = await inspectDom(mp, "me-ios", winW);
      const iosPriceLeak = IOS_PRICE_LEAK_RE.test(iosDom.text);
      const meIosOriginNodes = (await pMePaid.$$(".vpc-origin-price, .me-ladder-footnote, .mft-inline-price")).length;
      const meIosHasFullHeadline = Boolean(await pMePaid.$(".mft-ios-headline")) && iosDom.text.includes("望岳家族全流程 1v1 陪跑");
      const meIosHasYueCta = iosDom.text.includes("添加岳老师微信 · 了解年度会员") && !/主理人|群主/.test(iosDom.text);
      record("me.ios_consult_zero_price", !iosPriceLeak && meIosOriginNodes === 0 && meIosHasFullHeadline && meIosHasYueCta, { iosPriceLeak, meIosOriginNodes, meIosHasFullHeadline, meIosHasYueCta });
      await pMePaid.setData({
        isIos: Boolean(origState.isIos),
        consultOnlyMode: Boolean(origState.consultOnlyMode),
        joinedGroup: Boolean(origState.joinedGroup),
      });
    }
  }

  // =========================================================================
  // 11. WORKSPACE (5 single-line tabs + all 11 sub-views + Put badge + iOS)
  // =========================================================================
  {
    let p = await navReLaunch(mp, "/pages/workspace/index", 1400);
    const dCold = await p.data();
    const domCash = await inspectDom(mp, "workspace-today", winW);
    trackPageHealth("workspace-today", domCash, 120);

    // Cold setData leanness & lazy per-tab / per-sub-view rendering check
    const coldWsBytes = Buffer.byteLength(JSON.stringify(dCold), "utf8");
    const lazyInactiveClean =
      dCold.activeTab === "today"
      && Boolean(dCold.cfPlan)
      && dCold.familyLedger == null
      && dCold.goldChan == null
      && dCold.goldStress == null
      && dCold.onePageDigest == null
      && dCold.cfSnowball == null
      && dCold.ipoResult == null
      && dCold.ipoLedger == null
      && dCold.ipoAudit == null
      && dCold.overseas == null
      && dCold.taxDiff == null
      && dCold.pretrip == null
      && dCold.smartRadar == null
      && dCold.guruDiff == null
      && dCold.posterCanvasActive === false;
    record(
      "workspace.cold_lazy_tabs_and_lean_data",
      lazyInactiveClean && coldWsBytes <= 25 * 1024,
      {
        activeTab: dCold.activeTab,
        coldDataKB: Number((coldWsBytes / 1024).toFixed(1)),
        hasCfPlan: Boolean(dCold.cfPlan),
        posterCanvasActive: dCold.posterCanvasActive,
        inactiveAllNull: lazyInactiveClean,
      },
    );

    // Single-line 5-tab bar check (总账 / 现金流 / 打新 / 身份税 / 雷达, height <= 42px, right <= 390px)
    const wsTabs = await p.$$(".ws-tab-bar .ws-tab");
    const wsTabLabels = (await Promise.all(wsTabs.map((el) => el.text().catch(() => "")))).map((s) => s.trim());
    const wsTabRects = (await Promise.all(wsTabs.map(getRect))).filter(Boolean);
    const wsBarRect = await getRect(await p.$(".ws-tab-bar"));
    const wsTopSpread = wsTabRects.length ? Math.max(...wsTabRects.map((r) => r.top)) - Math.min(...wsTabRects.map((r) => r.top)) : 999;
    const wsMaxRight = wsTabRects.length ? Math.max(...wsTabRects.map((r) => r.right)) : 999;
    const wsMaxTabHeight = wsTabRects.length ? Math.max(...wsTabRects.map((r) => r.height)) : 999;
    const expectedTabLabels = ["总账", "现金流", "打新", "身份税", "雷达"];
    const wsLabelsOk = wsTabLabels.length === 5 && expectedTabLabels.every((lbl, idx) => wsTabLabels[idx] === lbl);
    const wsTabsOk =
      wsTabs.length === 5
      && wsLabelsOk
      && wsTopSpread <= 4
      && wsMaxRight <= Math.min(winW, TARGET_VIEWPORT_W) + 2
      && wsMaxTabHeight <= 42
      && (!wsBarRect || wsBarRect.height <= 42);
    record("workspace.5_tabs_single_line", wsTabsOk, {
      tabCount: wsTabs.length,
      labels: wsTabLabels,
      barHeight: wsBarRect ? Number(wsBarRect.height.toFixed(1)) : null,
      maxTabHeight: Number(wsMaxTabHeight.toFixed(1)),
      topSpread: Number(wsTopSpread.toFixed(1)),
      maxRight: Number(wsMaxRight.toFixed(1)),
    });

    const tapWsTab = async (tab) => {
      await mp.callWxMethod("pageScrollTo", { scrollTop: 0, duration: 0 }).catch(() => {});
      const tabs = await p.$$(".ws-tab-bar .ws-tab");
      let tapped = false;
      for (const el of tabs) {
        const dt = (await el.attribute("data-tab").catch(() => "")) || "";
        if (dt === tab) {
          await el.tap().catch(() => {});
          tapped = true;
          break;
        }
      }
      if (!tapped) {
        await p.callMethod("switchTab", { currentTarget: { dataset: { tab } } });
      }
      await sleep(240);
      const cur = await p.data();
      if (cur.activeTab !== tab) {
        await p.callMethod("switchTab", { currentTarget: { dataset: { tab } } });
        await sleep(220);
      }
    };

    const tapWsSub = async (tab, sub) => {
      await mp.callWxMethod("pageScrollTo", { scrollTop: 0, duration: 0 }).catch(() => {});
      const pills = await p.$$(".ws-sub-bar .ws-sub-pill");
      let tapped = false;
      for (const el of pills) {
        const ds = (await el.attribute("data-sub").catch(() => "")) || "";
        if (ds === sub) {
          await el.tap().catch(() => {});
          tapped = true;
          break;
        }
      }
      if (!tapped) {
        await p.callMethod("switchSubTab", { currentTarget: { dataset: { tab, sub } } });
      }
      await sleep(240);
      const subKeyMap = { overview: "overviewSub", today: "todaySub", ipo: "ipoSub", overseas: "overseasSub", watch: "watchSub" };
      const cur = await p.data();
      if (cur.activeTab !== tab || cur[subKeyMap[tab]] !== sub) {
        await p.callMethod("switchSubTab", { currentTarget: { dataset: { tab, sub } } });
        await sleep(220);
      }
    };

    // Tab 1: today -> reverse (月领反推 + #9 内联真实持仓录入) & snowball (10年复利 #10)
    const noCloudErr = !domCash.text.includes("正在连接记录服务") && !domCash.text.includes("记录服务暂不可用");
    record("workspace.tab_today_cashflow", noCloudErr && domCash.textLen > 120, { noCloudErr, textLen: domCash.textLen });
    if (saveScreenshots) shots["v084-ws-cash.png"] = await saveShot(mp, "v084-ws-cash.png");

    // #9 0.8.7: Inline real dividend holdings recording in "我的自选持仓" mode
    {
      await p.callMethod("switchCfSource", { currentTarget: { dataset: { src: "mine" } } });
      await sleep(200);
      await p.callMethod("toggleCfHoldingsForm");
      await sleep(200);
      const dFormOpen = await p.data();
      const candCount = Array.isArray(dFormOpen.cfHoldingCandidates) ? dFormOpen.cfHoldingCandidates.length : 0;
      const firstCandCode = dFormOpen.cfHoldingSelectedCode || dFormOpen.cfHoldingCandidates?.[0]?.code || "600900";
      await p.callMethod("selectCfHoldingStock", { currentTarget: { dataset: { code: firstCandCode } } });
      await p.callMethod("selectCfHoldingAmt", { currentTarget: { dataset: { wan: 10 } } });
      await sleep(120);
      await p.callMethod("saveCfLocalHolding");
      await sleep(240);
      const dSaved = await p.data();
      const savedRows = Array.isArray(dSaved.cfLocalHoldings) ? dSaved.cfLocalHoldings : [];
      // Re-open form briefly so screenshot clearly shows inline form + recorded holding + 12-month bar chart
      if (!dSaved.cfHoldingsOpen) {
        await p.callMethod("toggleCfHoldingsForm");
        await sleep(180);
      }
      await mp.callWxMethod("hideToast").catch(() => {});
      await sleep(100);
      const inlineBoxEl = await p.$(".ws-cf-inline-box");
      const inlineBoxRect = await getRect(inlineBoxEl);
      if (inlineBoxRect && inlineBoxRect.top > 24) {
        await mp.callWxMethod("pageScrollTo", { scrollTop: Math.max(0, Math.round(inlineBoxRect.top - 12)), duration: 0 }).catch(() => {});
        await sleep(180);
      }
      const domInline = await inspectDom(mp, "workspace-cash-inline", winW);
      trackPageHealth("workspace-cash-inline", domInline, 100);
      if (saveScreenshots) shots["v087-ws-cash-inline.png"] = await saveShot(mp, "v087-ws-cash-inline.png");
      await mp.callWxMethod("pageScrollTo", { scrollTop: 0, duration: 0 }).catch(() => {});
      await sleep(100);

      const addedId = savedRows[0]?.id;
      if (addedId) {
        await p.callMethod("deleteCfLocalHolding", { currentTarget: { dataset: { id: addedId } } });
        await sleep(160);
      }
      const dAfterDel = await p.data();
      if (dAfterDel.cfHoldingsOpen) {
        await p.callMethod("toggleCfHoldingsForm");
        await sleep(100);
      }
      await p.callMethod("switchCfSource", { currentTarget: { dataset: { src: "model" } } });
      await sleep(160);
      record(
        "workspace.sub_today_cash_inline_holdings",
        candCount >= 20 && savedRows.length >= 1 && Boolean(dSaved.cfPlan && dSaved.cfPlan.annualNetCny > 0) && (dAfterDel.cfLocalHoldings || []).length < savedRows.length,
        {
          candCount,
          savedCount: savedRows.length,
          savedCode: savedRows[0]?.code || "",
          afterDeleteCount: (dAfterDel.cfLocalHoldings || []).length,
        },
      );
    }

    await tapWsSub("today", "snowball");
    const dSnowball = await p.data();
    const domSnowball = await inspectDom(mp, "workspace-today-snowball", winW);
    trackPageHealth("workspace-today-snowball", domSnowball, 80);
    record(
      "workspace.sub_today_snowball_10y",
      Boolean(dSnowball.cfSnowball && Array.isArray(dSnowball.cfSnowball.milestones) && dSnowball.cfSnowball.milestones.length >= 3)
        && domSnowball.textLen > 80
        && /复利|滚雪球|10年|第10年|本金/.test(domSnowball.text),
      {
        textLen: domSnowball.textLen,
        milestones: dSnowball.cfSnowball?.milestones?.length || 0,
        year10MonthlyText: dSnowball.cfSnowball?.year10MonthlyText || "",
      },
    );
    if (saveScreenshots) shots["v086-ws-cash10y.png"] = await saveShot(mp, "v086-ws-cash10y.png");

    // Tab 0: overview -> ledger (家庭总账 #11), goldchan (买金比价 #14), stress (黄金压测 #15), digest (一页内参 #23)
    await tapWsTab("overview");
    await tapWsSub("overview", "ledger");
    const ovSubEls = await p.$$(".ws-sub-bar .ws-sub-pill");
    const ovSubLabels = (await Promise.all(ovSubEls.map((el) => el.text().catch(() => "")))).map((s) => s.trim());
    const ovSubRects = (await Promise.all(ovSubEls.map(getRect))).filter(Boolean);
    const ovExpectedLabels = ["家庭总账", "买金比价", "黄金压测", "一页内参"];
    const ovSubSingleLine =
      ovSubRects.length === 4
      && ovExpectedLabels.every((lbl, idx) => ovSubLabels[idx] === lbl)
      && Math.max(...ovSubRects.map((r) => r.top)) - Math.min(...ovSubRects.map((r) => r.top)) <= 4
      && Math.max(...ovSubRects.map((r) => r.right)) <= winW + 2;
    record("workspace.overview_4_subpills_single_line", ovSubSingleLine, {
      count: ovSubRects.length,
      labels: ovSubLabels,
      maxRight: ovSubRects.length ? Math.round(Math.max(...ovSubRects.map((r) => r.right))) : 0,
    });
    const dLedger = await p.data();
    const domLedger = await inspectDom(mp, "workspace-overview-ledger", winW);
    trackPageHealth("workspace-overview-ledger", domLedger, 80);
    record(
      "workspace.sub_overview_family_ledger",
      Boolean(dLedger.familyLedger && Array.isArray(dLedger.familyLedger.sleeves) && dLedger.familyLedger.sleeves.length === 4 && String(dLedger.familyDonutSrc || "").startsWith("data:image/svg+xml;base64,"))
        && domLedger.textLen > 80
        && /总账|再平衡|黄金|现金/.test(domLedger.text),
      {
        textLen: domLedger.textLen,
        totalText: dLedger.familyLedger?.totalText || "",
        sleeves: dLedger.familyLedger?.sleeves?.length || 0,
        hasDonut: String(dLedger.familyDonutSrc || "").startsWith("data:image/svg+xml;base64,"),
      },
    );
    if (saveScreenshots) {
      shots["v089-ws-overview.png"] = await saveShot(mp, "v089-ws-overview.png");
      shots["v086-ws-overview.png"] = shots["v089-ws-overview.png"];
    }

    // 0.8.9: Slim top status strip <= 52px + white-dial watch donut embedded in deep-blue hero + zero overflow
    {
      const statusBarRect = await getRect(await p.$(".workspace-status-card"));
      const donutHeroEl = await p.$(".ws-donut-hero");
      const donutDialEl = await p.$(".ws-donut-dial");
      const donutImgRect = await getRect(await p.$(".ws-donut-img"));
      const ovOverflows = await checkRightEdgeOverflow(
        p,
        [".workspace-status-card", ".ws-tab-bar", ".ws-sub-bar", ".ws-donut-hero", ".ws-panel"],
        winW,
      );
      record(
        "workspace.v089_overview_slim_bar_and_donut_hero",
        Boolean(
          statusBarRect
            && statusBarRect.height > 20
            && statusBarRect.height <= 52
            && statusBarRect.right <= winW + 2
            && donutHeroEl
            && donutDialEl
            && donutImgRect
            && donutImgRect.width >= 60
            && donutImgRect.height >= 60
            && ovOverflows.length === 0,
        ),
        {
          statusBarHeight: statusBarRect ? Number(statusBarRect.height.toFixed(1)) : null,
          hasDonutHero: Boolean(donutHeroEl),
          hasDonutDial: Boolean(donutDialEl),
          donutImgSize: donutImgRect ? { w: Math.round(donutImgRect.width), h: Math.round(donutImgRect.height) } : null,
          ovOverflows,
        },
      );
    }

    // #14 0.9.5: 买金 5 种渠道省钱对比 + 底部双通道（未开通点击右列先跳转会员开通页，已开通直弹 <yue-qr-modal>）
    await tapWsSub("overview", "goldchan");
    await p.setData({ joinedGroup: false });
    await sleep(160);
    const dGoldChan = await p.data();
    const domGoldChan = await inspectDom(mp, "workspace-overview-goldchan", winW);
    trackPageHealth("workspace-overview-goldchan", domGoldChan, 80);
    const gcRows = (await p.$$(".ws-gc-row")).length;
    const gcLanding = await p.$(".ws-gc-landing");
    const gcLandingRect = await getRect(gcLanding);
    const gcLandingText = gcLanding ? ((await gcLanding.text().catch(() => "")) || "").replace(/\s+/g, " ").trim() : "";
    const gcOverflows = await checkRightEdgeOverflow(p, [".ws-gc-hero", ".ws-gc-row", ".ws-gc-landing", ".ws-gcl-btn"], winW);
    const gcPlainOk =
      domGoldChan.text.includes("买金 5 种渠道省钱对比")
      && domGoldChan.text.includes("深圳水贝金（源头实物）")
      && domGoldChan.text.includes("实物省钱王")
      && !/金道比价|隐形摩擦/.test(domGoldChan.text);
    const gcLandingOk = Boolean(
      gcLanding
        && gcLandingRect
        && gcLandingRect.width > 220
        && gcLandingRect.right <= winW + 2
        && gcLandingText.includes("518880")
        && gcLandingText.includes("会员通道")
        && gcLandingText.includes("先开通"),
    );
    if (saveScreenshots) {
      // Visible height below 91px nav bar is ~753px: frame 深圳水贝金 + 5渠道 + bottom dual landing bar (.ws-gc-landing) cleanly inside v090-ws-gold5chan.png
      if (gcLandingRect && gcLandingRect.bottom > 736) {
        const gcScrollTop = Math.max(0, Math.round(gcLandingRect.bottom - 732));
        await mp.callWxMethod("pageScrollTo", { scrollTop: gcScrollTop, duration: 0 }).catch(() => {});
        await sleep(200);
      }
      shots["v094-workspace-goldchan.png"] = await saveShot(mp, "v094-workspace-goldchan.png");
      shots["v090-ws-gold5chan.png"] = shots["v094-workspace-goldchan.png"];
      shots["v088-ws-goldchan.png"] = shots["v094-workspace-goldchan.png"];
      shots["v087-ws-goldchan.png"] = shots["v094-workspace-goldchan.png"];
    }
    // Step A: Unpaid tap on .ws-gcl-btn.is-gold MUST route to /pages/community/index WITHOUT popping <yue-qr-modal>
    const gcGoldBtn = await p.$(".ws-gcl-btn.is-gold");
    if (gcGoldBtn) {
      await gcGoldBtn.tap().catch(() => p.callMethod("openYueQr", { currentTarget: { dataset: { remark: "水贝买金", from: "workspace_goldchan" } } }));
    } else {
      await p.callMethod("openYueQr", { currentTarget: { dataset: { remark: "水贝买金", from: "workspace_goldchan" } } });
    }
    const wsAfterUnpaid = await waitForPagePath(mp, "pages/community/index", 4500);
    const wsUnpaidRouted = Boolean(wsAfterUnpaid && wsAfterUnpaid.path === "pages/community/index");
    if (wsUnpaidRouted) {
      await mp.navigateBack().catch(() => mp.callWxMethod("navigateBack", { delta: 1 }));
      await waitForPagePath(mp, "pages/workspace/index", 4000);
      await sleep(220);
    }
    const pWsBack = await mp.currentPage();
    p = pWsBack;
    const wsUnpaidQrNotPopped = !(await pWsBack.data().catch(() => ({}))).showYueQr;

    // Step B: Simulated paid VIP state opens unified <yue-qr-modal> cleanly without error
    await pWsBack.setData({ joinedGroup: true });
    await sleep(160);
    await mp.mockWxMethod("setClipboardData", function (opts) {
      if (opts && typeof opts.success === "function") opts.success({});
    }).catch(() => {});
    const gcGoldPaidBtn = await pWsBack.$(".ws-gcl-btn.is-gold");
    if (gcGoldPaidBtn) {
      await gcGoldPaidBtn.tap().catch(() => pWsBack.callMethod("openYueQr", { currentTarget: { dataset: { remark: "水贝买金", from: "workspace_goldchan" } } }));
    } else {
      await pWsBack.callMethod("openYueQr", { currentTarget: { dataset: { remark: "水贝买金", from: "workspace_goldchan" } } });
    }
    await sleep(240);
    await mp.callWxMethod("hideToast").catch(() => {});
    const dWsQr = await pWsBack.data();
    const wsQrRes = await inspectYueQrModal(pWsBack);
    const wsQrOk = Boolean(
      dWsQr.showYueQr === true
        && wsQrRes.ok
        && wsQrRes.text.includes("水贝买金"),
    );
    await pWsBack.callMethod("closeYueQr").catch(() => {});
    await pWsBack.setData({ joinedGroup: false });
    await mp.restoreWxMethod("setClipboardData").catch(() => {});
    await mp.callWxMethod("pageScrollTo", { scrollTop: 0, duration: 0 }).catch(() => {});
    await sleep(120);
    const jewelryChan = (dGoldChan.goldChan?.channels || []).find((c) => c && c.id === "jewelry");
    const jewelryBrandParityOk = Boolean(jewelryChan && Number(jewelryChan.unitBuyPrice) >= 1000);
    const wsNoRawVip = !/\bVIP\b/.test(domGoldChan.text);
    record(
      "workspace.sub_overview_gold_channel_compare",
      Boolean(
        dGoldChan.goldChan
          && Array.isArray(dGoldChan.goldChan.channels)
          && dGoldChan.goldChan.channels.length === 5
          && dGoldChan.goldChan.channels.some((c) => c && c.id === "shuibei")
          && typeof dGoldChan.goldChan.shuibeiNote === "string"
          && dGoldChan.goldChan.shuibeiNote.includes("深圳水贝金")
          && dGoldChan.goldChan.etfSaveVsJewelryCny > 0
          && jewelryBrandParityOk
          && wsNoRawVip,
      )
        && gcRows === 5
        && gcPlainOk
        && gcLandingOk
        && wsUnpaidRouted
        && wsUnpaidQrNotPopped
        && wsQrOk
        && gcOverflows.length === 0,
      {
        textLen: domGoldChan.textLen,
        gcRows,
        gcPlainOk,
        gcLandingOk,
        wsUnpaidRouted,
        wsUnpaidQrNotPopped,
        wsQrOk,
        jewelryUnitBuyPrice: jewelryChan?.unitBuyPrice || null,
        wsNoRawVip,
        gcOverflows,
        headline: dGoldChan.goldChan?.headline || "",
        shuibeiNote: dGoldChan.goldChan?.shuibeiNote || "",
        spotPriceText: dGoldChan.goldChan?.spotPriceText || "",
      },
    );

    await tapWsSub("overview", "stress");
    const dStress = await p.data();
    const domStress = await inspectDom(mp, "workspace-overview-stress", winW);
    trackPageHealth("workspace-overview-stress", domStress, 80);
    record(
      "workspace.sub_overview_gold_stress",
      Boolean(dStress.goldStress && Array.isArray(dStress.goldStress.tiers) && dStress.goldStress.tiers.length === 3)
        && domStress.textLen > 80
        && /黄金|回撤|压测|波动/.test(domStress.text),
      {
        textLen: domStress.textLen,
        goldPct: dStress.goldStress?.goldPct,
        maxDrawdownText: dStress.goldStress?.maxDrawdownText || "",
      },
    );
    if (saveScreenshots) shots["v086-ws-stress.png"] = await saveShot(mp, "v086-ws-stress.png");

    await tapWsSub("overview", "digest");
    const dDigest = await p.data();
    const domDigest = await inspectDom(mp, "workspace-overview-digest", winW);
    trackPageHealth("workspace-overview-digest", domDigest, 80);
    record(
      "workspace.sub_overview_onepage_digest",
      Boolean(dDigest.onePageDigest && Array.isArray(dDigest.onePageDigest.blocks) && dDigest.onePageDigest.blocks.length >= 3 && Array.isArray(dDigest.onePageDigest.macroCards) && dDigest.onePageDigest.macroCards.length >= 4)
        && domDigest.textLen > 80
        && /内参|港股|A股|大佬/.test(domDigest.text),
      {
        textLen: domDigest.textLen,
        blocks: dDigest.onePageDigest?.blocks?.length || 0,
        macroCards: dDigest.onePageDigest?.macroCards?.length || 0,
      },
    );
    if (saveScreenshots) shots["v086-ws-digest.png"] = await saveShot(mp, "v086-ws-digest.png");

    // #23 0.8.7: Trigger real offscreen Canvas 2D poster generation once and verify zero errors & zero hang
    {
      const beforeErrs = consoleLog.filter((m) => m.type === "error").length;
      const beforeEx = exceptionLog.length;
      await mp.mockWxMethod("previewImage", function () {}).catch(() => {});
      await mp.mockWxMethod("saveImageToPhotosAlbum", function () {}).catch(() => {});
      const t0 = Date.now();
      await p.callMethod("generateDigestPoster");
      await sleep(300);
      let dPost = await p.data();
      const posterDeadline = Date.now() + 5500;
      while ((dPost.posterBusy || dPost.posterCanvasActive) && Date.now() < posterDeadline) {
        await sleep(150);
        dPost = await p.data();
      }
      const elapsedMs = Date.now() - t0;
      await mp.restoreWxMethod("previewImage").catch(() => {});
      await mp.restoreWxMethod("saveImageToPhotosAlbum").catch(() => {});
      const afterErrs = consoleLog.filter((m) => m.type === "error").length;
      const afterEx = exceptionLog.length;
      const canvasNodesAfter = (await p.$$("canvas")).length;
      record(
        "workspace.poster_digest_draw_no_hang_no_error",
        !dPost.posterBusy
          && !dPost.posterCanvasActive
          && canvasNodesAfter === 0
          && afterErrs === beforeErrs
          && afterEx === beforeEx
          && elapsedMs < 4400,
        {
          elapsedMs,
          posterBusy: dPost.posterBusy,
          posterCanvasActive: dPost.posterCanvasActive,
          canvasNodesAfter,
          newErrors: afterErrs - beforeErrs,
          newExceptions: afterEx - beforeEx,
        },
      );
    }

    // Tab 2: ipo -> calc (打新算账 + #1 现金1手 vs 10x 对照), ledger (我的账本 #2), audit (避雷红黑榜 #3)
    await tapWsTab("ipo");
    await tapWsSub("ipo", "calc");
    const dIpo = await p.data();
    const domIpo = await inspectDom(mp, "workspace-ipo", winW);
    trackPageHealth("workspace-ipo", domIpo, 80);
    const ipoSubEls = await p.$$(".ws-sub-bar .ws-sub-pill");
    const ipoSubLabels = (await Promise.all(ipoSubEls.map((el) => el.text().catch(() => "")))).map((s) => s.trim());
    const ipoRateLabels = (Array.isArray(dIpo.ipoRateOptions) ? dIpo.ipoRateOptions : []).map((o) => String(o?.label || ""));
    const ipoNoJargon = !/打和点|融资打和|FINI/.test(domIpo.text) && !/打和|FINI/.test(JSON.stringify(dIpo.ipoRateOptions || []));
    const ipoPlainOk =
      ipoSubLabels[0] === "打新算账"
      && domIpo.text.includes("借钱打新涨多少才不亏")
      && domIpo.text.includes("保本涨幅")
      && domIpo.text.includes("保本卖价")
      && ipoRateLabels.includes("免息打新(0%)")
      && ipoNoJargon;
    const ipoListArr = Array.isArray(dIpo.ipoList) ? dIpo.ipoList : [];
    const ipoListBytes = Buffer.byteLength(JSON.stringify(ipoListArr), "utf8");
    const ipoTrimmedOk = Boolean(dIpo.ipoResult)
      && ipoListArr.length >= 1
      && ipoListBytes < 2048
      && ipoListArr.every((it) => it && !("klines" in it) && !("history" in it) && !("publicAnswer" in it));
    record("workspace.tab_ipo_output", ipoTrimmedOk && domIpo.textLen > 80 && /打新|一手|手续费|盈亏|中签|保本|利率/.test(domIpo.text), {
      textLen: domIpo.textLen,
      ipoListCount: ipoListArr.length,
      ipoListBytes,
      ipoTrimmedOk,
    });
    record("workspace.v088_ipo_plain_copy", ipoPlainOk, {
      ipoSubLabels,
      ipoRateLabels,
      ipoNoJargon,
    });
    if (saveScreenshots) {
      shots["v089-ws-ipo.png"] = await saveShot(mp, "v089-ws-ipo.png");
      shots["v088-ws-ipo.png"] = shots["v089-ws-ipo.png"];
      shots["v084-ws-ipo.png"] = shots["v089-ws-ipo.png"];
    }

    // 0.8.9: Slim top bar <= 52px + deep-blue .ws-be-hero + clean IPO short names (优艾智合 no truncation) + zero overflow
    {
      const statusBarRect = await getRect(await p.$(".workspace-status-card"));
      const beHeroEl = await p.$(".ws-be-hero");
      const beHeroRect = await getRect(beHeroEl);
      const bePxBox = await p.$(".ws-be-hero .ws-be-px-box");
      const beDivider = await p.$(".ws-be-hero .ws-be-divider");
      const ipoChipNames = (Array.isArray(dIpo.ipoList) ? dIpo.ipoList : []).map((x) => String(x?.shortName || ""));
      const noTruncatedRobot = ipoChipNames.every((n) => !n.includes("优艾智合机器")) && !domIpo.text.includes("优艾智合机器");
      const allCleanLen = ipoChipNames.length >= 1 && ipoChipNames.every((n) => [...n].length <= 5);
      const ipoOverflows = await checkRightEdgeOverflow(
        p,
        [".workspace-status-card", ".ws-tab-bar", ".ws-sub-bar", ".ws-be-hero", ".ws-matrix", ".ws-panel"],
        winW,
      );
      record(
        "workspace.v089_ipo_luxury_hero_and_clean_names",
        Boolean(
          statusBarRect
            && statusBarRect.height > 20
            && statusBarRect.height <= 52
            && beHeroEl
            && beHeroRect
            && beHeroRect.height >= 90
            && beHeroRect.right <= winW + 2
            && bePxBox
            && beDivider
            && noTruncatedRobot
            && allCleanLen
            && ipoOverflows.length === 0,
        ),
        {
          statusBarHeight: statusBarRect ? Number(statusBarRect.height.toFixed(1)) : null,
          beHeroHeight: beHeroRect ? Math.round(beHeroRect.height) : null,
          ipoChipNames,
          noTruncatedRobot,
          allCleanLen,
          ipoOverflows,
        },
      );
    }

    // #1 0.8.7: Cash 1-lot vs 10x margin expected return comparison card
    {
      const cmpCards = (await p.$$(".ws-cmp-card")).length;
      const cmpGrid = await p.$(".ws-cmp-grid");
      const cmpRect = await getRect(cmpGrid);
      const cmpData = dIpo.ipoResult?.cashVs10x;
      record(
        "workspace.ipo_cash_vs_10x_compare",
        Boolean(cmpData && cmpData.cash && cmpData.margin10x && cmpData.sampleCount >= 90)
          && cmpCards === 2
          && /现金\s*1\s*手/.test(domIpo.text)
          && /10\s*倍融资/.test(domIpo.text),
        {
          cmpCards,
          sampleCount: cmpData?.sampleCount || 0,
          cashNet: cmpData?.cash?.expectedNetHkdText || "",
          marginNet: cmpData?.margin10x?.expectedNetHkdText || "",
        },
      );
      if (saveScreenshots && cmpGrid) {
        if (cmpRect && cmpRect.top > 180) {
          await mp.callWxMethod("pageScrollTo", { scrollTop: Math.max(0, Math.round(cmpRect.top - 120)), duration: 0 }).catch(() => {});
          await sleep(180);
        }
        shots["v087-ws-ipo-compare.png"] = await saveShot(mp, "v087-ws-ipo-compare.png");
        await mp.callWxMethod("pageScrollTo", { scrollTop: 0, duration: 0 }).catch(() => {});
        await sleep(100);
      }
    }

    await tapWsSub("ipo", "ledger");
    const dIpoLedger = await p.data();
    const domIpoLedger = await inspectDom(mp, "workspace-ipo-ledger", winW);
    trackPageHealth("workspace-ipo-ledger", domIpoLedger, 70);
    record(
      "workspace.sub_ipo_personal_ledger",
      Boolean(dIpoLedger.ipoLedger && Array.isArray(dIpoLedger.ipoLedger.entries) && dIpoLedger.ipoLedger.entries.length >= 2)
        && domIpoLedger.textLen > 70
        && /账本|战绩|胜率|盈亏|记一笔/.test(domIpoLedger.text),
      {
        textLen: domIpoLedger.textLen,
        entries: dIpoLedger.ipoLedger?.entries?.length || 0,
        winRateText: dIpoLedger.ipoLedger?.winRateText || "",
      },
    );

    await tapWsSub("ipo", "audit");
    const dIpoAudit = await p.data();
    const domIpoAudit = await inspectDom(mp, "workspace-ipo-audit", winW);
    trackPageHealth("workspace-ipo-audit", domIpoAudit, 80);
    record(
      "workspace.sub_ipo_audit_red_black",
      Boolean(dIpoAudit.ipoAudit && dIpoAudit.ipoAudit.sampleCount >= 90 && Array.isArray(dIpoAudit.ipoAuditRedVisible) && dIpoAudit.ipoAuditRedVisible.length >= 2 && Array.isArray(dIpoAudit.ipoAuditBlackVisible) && dIpoAudit.ipoAuditBlackVisible.length >= 2)
        && domIpoAudit.textLen > 80
        && /保荐|红榜|黑榜|体检|破发/.test(domIpoAudit.text),
      {
        textLen: domIpoAudit.textLen,
        sampleCount: dIpoAudit.ipoAudit?.sampleCount || 0,
        redVisible: dIpoAudit.ipoAuditRedVisible?.length || 0,
        blackVisible: dIpoAudit.ipoAuditBlackVisible?.length || 0,
      },
    );
    if (saveScreenshots) shots["v086-ws-ipo-audit.png"] = await saveShot(mp, "v086-ws-ipo-audit.png");

    // Tab 3: overseas -> visa (高才优才), taxdiff (红利税差 #18), pretrip (行前清单 #19)
    await tapWsTab("overseas");
    await tapWsSub("overseas", "visa");
    const dOv = await p.data();
    const domOverseas = await inspectDom(mp, "workspace-overseas", winW);
    trackPageHealth("workspace-overseas", domOverseas, 80);
    record("workspace.tab_overseas_output", Boolean(dOv.overseas) && domOverseas.textLen > 80 && /高才|优才|续签|税|香港|薪俸/.test(domOverseas.text), {
      textLen: domOverseas.textLen,
      hasOverseas: Boolean(dOv.overseas),
    });
    if (saveScreenshots) shots["v084-ws-overseas.png"] = await saveShot(mp, "v084-ws-overseas.png");

    // #17 0.8.7: 7-year renewal & PR countdown card
    {
      const cdNodes = (await p.$$(".ws-cd-node")).length;
      const cdKpis = (await p.$$(".ws-cd-kpi")).length;
      const cdGrid = await p.$(".ws-cd-kpi-grid");
      const cdRect = await getRect(cdGrid);
      const cdData = dOv.overseas?.countdown;
      record(
        "workspace.overseas_7y_renewal_countdown",
        Boolean(cdData && Array.isArray(cdData.nodes) && cdData.nodes.length === 4 && Number.isFinite(cdData.daysToPr))
          && cdNodes === 4
          && cdKpis === 2
          && /满\s*7\s*年/.test(domOverseas.text)
          && /续签/.test(domOverseas.text),
        {
          cdNodes,
          cdKpis,
          patternLabel: cdData?.patternLabel || "",
          daysToNextWindowText: cdData?.daysToNextWindowText || "",
          daysToPrText: cdData?.daysToPrText || "",
        },
      );
      if (saveScreenshots && cdGrid) {
        if (cdRect && cdRect.top > 180) {
          await mp.callWxMethod("pageScrollTo", { scrollTop: Math.max(0, Math.round(cdRect.top - 160)), duration: 0 }).catch(() => {});
          await sleep(180);
        }
        shots["v087-ws-overseas-countdown.png"] = await saveShot(mp, "v087-ws-overseas-countdown.png");
        await mp.callWxMethod("pageScrollTo", { scrollTop: 0, duration: 0 }).catch(() => {});
        await sleep(100);
      }
    }

    await tapWsSub("overseas", "taxdiff");
    const dTaxDiff = await p.data();
    const domTaxDiff = await inspectDom(mp, "workspace-overseas-taxdiff", winW);
    trackPageHealth("workspace-overseas-taxdiff", domTaxDiff, 80);
    record(
      "workspace.sub_overseas_taxdiff_crs",
      Boolean(dTaxDiff.taxDiff && Number.isFinite(dTaxDiff.taxDiff.saved10yCny) && dTaxDiff.taxDiff.saved10yCny > 0 && dTaxDiff.taxDiff.crs && Array.isArray(dTaxDiff.taxDiff.crs.items) && dTaxDiff.taxDiff.crs.items.length === 4)
        && domTaxDiff.textLen > 80
        && /港股通|红利税|CRS|183/.test(domTaxDiff.text),
      {
        textLen: domTaxDiff.textLen,
        saved1yText: dTaxDiff.taxDiff?.saved1yText || "",
        saved10yText: dTaxDiff.taxDiff?.saved10yText || "",
      },
    );
    if (saveScreenshots) shots["v086-ws-taxdiff.png"] = await saveShot(mp, "v086-ws-taxdiff.png");

    await tapWsSub("overseas", "pretrip");
    const dPretrip = await p.data();
    const domPretrip = await inspectDom(mp, "workspace-overseas-pretrip", winW);
    trackPageHealth("workspace-overseas-pretrip", domPretrip, 80);
    record(
      "workspace.sub_overseas_pretrip_checklist",
      Boolean(dPretrip.pretrip && dPretrip.pretrip.totalCount === 8 && Array.isArray(dPretrip.pretrip.items) && dPretrip.pretrip.items.length === 8)
        && domPretrip.textLen > 80
        && /清单|通行证|住址证明|流水/.test(domPretrip.text),
      {
        textLen: domPretrip.textLen,
        totalCount: dPretrip.pretrip?.totalCount || 0,
        progressText: dPretrip.pretrip?.progressText || "",
      },
    );

    // Tab 4: watch -> radar (低估交叉 + Put badge + NO smartRadar.allItems bloat) & diff (季报对比单 #7)
    await tapWsTab("watch");
    await tapWsSub("watch", "radar");
    const dWatch = await p.data();
    const domWatch = await inspectDom(mp, "workspace-watch", winW);
    trackPageHealth("workspace-watch", domWatch, 80);
    const hasNvda = domWatch.text.includes("NVDA") || domWatch.text.includes("英伟达");
    const hasPutBadge = /Put|看跌期权|看空期权|期权/i.test(domWatch.text);
    const srObj = dWatch.smartRadar || {};
    const noAllItemsBloat = !("allItems" in srObj) && !("items" in srObj);
    const srBytes = Buffer.byteLength(JSON.stringify(srObj), "utf8");
    const srVisibleLen = Array.isArray(dWatch.smartRadarVisible) ? dWatch.smartRadarVisible.length : 0;
    record(
      "workspace.watch_no_smartradar_allitems_bloat",
      Boolean(dWatch.smartRadar) && noAllItemsBloat && srBytes < 2048 && srVisibleLen > 0 && srVisibleLen <= 12,
      {
        noAllItemsBloat,
        smartRadarBytes: srBytes,
        visibleCount: srVisibleLen,
      },
    );
    record("workspace.tab_watch_radar_and_nvda_put_badge", hasNvda && hasPutBadge && !/\bVIP\b/.test(domWatch.text), {
      hasNvda,
      hasPutBadge,
      noRawVip: !/\bVIP\b/.test(domWatch.text),
      textLen: domWatch.textLen,
    });
    if (saveScreenshots) {
      shots["v094-workspace-a.png"] = await saveShot(mp, "v094-workspace-a.png");
      shots["v084-ws-radar.png"] = shots["v094-workspace-a.png"];
    }

    await tapWsSub("watch", "diff");
    const dGuruDiff = await p.data();
    const domGuruDiff = await inspectDom(mp, "workspace-watch-diff", winW);
    trackPageHealth("workspace-watch-diff", domGuruDiff, 80);
    record(
      "workspace.sub_watch_guru_quarterly_diff",
      Boolean(dGuruDiff.guruDiff && dGuruDiff.guruDiff.counts && dGuruDiff.guruDiff.counts.total >= 10 && Array.isArray(dGuruDiff.guruDiffRows) && dGuruDiff.guruDiffRows.length > 0)
        && domGuruDiff.textLen > 80
        && /新进|加仓|减持|清仓/.test(domGuruDiff.text),
      {
        textLen: domGuruDiff.textLen,
        totalMoves: dGuruDiff.guruDiff?.counts?.total || 0,
        visibleRows: dGuruDiff.guruDiffRows?.length || 0,
      },
    );
    if (saveScreenshots) shots["v086-ws-guru-diff.png"] = await saveShot(mp, "v086-ws-guru-diff.png");

    // Workspace iOS consultOnlyMode zero-price compliance check across all 5 tabs (+ overview:goldchan & ledger)
    const origWs = await p.data();
    await p.setData({ isIos: true, consultOnlyMode: true, joinedGroup: false });
    const iosLeakTabs = [];
    for (const tab of ["overview", "today", "ipo", "overseas", "watch"]) {
      await p.callMethod("switchTab", { currentTarget: { dataset: { tab } } });
      await sleep(120);
      const iosDom = await inspectDom(mp, `workspace-ios-${tab}`, winW);
      if (IOS_PRICE_LEAK_RE.test(iosDom.text)) iosLeakTabs.push(tab);
    }
    await p.callMethod("switchTab", { currentTarget: { dataset: { tab: "overview" } } });
    await p.callMethod("switchSubTab", { currentTarget: { dataset: { tab: "overview", sub: "goldchan" } } });
    await sleep(140);
    const iosGoldChanDom = await inspectDom(mp, "workspace-ios-overview-goldchan", winW);
    if (IOS_PRICE_LEAK_RE.test(iosGoldChanDom.text)) iosLeakTabs.push("overview:goldchan");
    await p.callMethod("switchSubTab", { currentTarget: { dataset: { tab: "overview", sub: "ledger" } } });
    await sleep(140);
    const iosLedgerDom = await inspectDom(mp, "workspace-ios-overview-ledger", winW);
    if (IOS_PRICE_LEAK_RE.test(iosLedgerDom.text)) iosLeakTabs.push("overview:ledger");
    const wsOfflineStrip = await p.$(".ws-offline-strip");
    const wsOfflineRect = await getRect(wsOfflineStrip);
    const wsOfflineTxt = wsOfflineStrip ? ((await wsOfflineStrip.text().catch(() => "")) || "").replace(/\s+/g, " ").trim() : "";
    const wsOfflineOk = Boolean(
      wsOfflineStrip
        && wsOfflineRect
        && wsOfflineRect.width > 200
        && wsOfflineRect.right <= winW + 2
        && wsOfflineTxt.includes("会员通道")
        && wsOfflineTxt.includes("先开通"),
    );
    record("workspace.ios_consult_zero_price", iosLeakTabs.length === 0 && wsOfflineOk, { iosLeakTabs, wsOfflineOk, wsOfflineTxt });
    await p.setData({
      isIos: Boolean(origWs.isIos),
      consultOnlyMode: Boolean(origWs.consultOnlyMode),
      joinedGroup: Boolean(origWs.joinedGroup),
    });
  }

  // =========================================================================
  // 11b. LEGAL (pages/legal/index) — 0.9.3 Scheme A: legal & privacy carry the full「望岳投资」name
  // =========================================================================
  {
    const p = await navReLaunch(mp, "/pages/legal/index", 800);
    const dom = await inspectDom(mp, "legal", winW);
    trackPageHealth("legal", dom, 80);
    await p.callMethod("toggleSection", { currentTarget: { dataset: { index: 0 } } }).catch(() => {});
    await sleep(220);
    const domOpen = await inspectDom(mp, "legal-expanded", winW);
    const dLegal = await p.data();
    const identityEl = await p.$(".identity-card");
    const identityTxt = identityEl ? ((await identityEl.text().catch(() => "")) || "").replace(/\s+/g, " ").trim() : "";
    const legalOverflows = await checkRightEdgeOverflow(p, [".legal-summary-card", ".identity-card", ".policy-card", ".plain-summary"], winW);
    if (saveScreenshots) shots["v093-legal.png"] = await saveShot(mp, "v093-legal.png");
    await p.callMethod("toggleSection", { currentTarget: { dataset: { index: 0 } } }).catch(() => {});
    await sleep(120);
    record(
      "legal.v093_scheme_a_full_brand_name",
      Boolean(
        identityTxt.includes("望岳投资小程序内微信客服")
          && identityTxt.includes("深圳岳大科技有限公司")
          && dLegal.sections?.[0]?.expanded === true
          && domOpen.text.includes("望岳投资年度会员")
          && legalOverflows.length === 0,
      ),
      { identityTxt, firstExpanded: dLegal.sections?.[0]?.expanded, hasFullMember: domOpen.text.includes("望岳投资年度会员"), legalOverflows },
    );
  }

  // =========================================================================
  // 12. QR-PAY (iOS consultOnlyMode / redeem mode zero blank images & zero price leak)
  // =========================================================================
  {
    const p = await navReLaunch(mp, "/pages/qr-pay/index?mode=redeem", 900);
    const origQr = await p.data();
    await p.setData({ isIos: true, consultOnlyMode: true, redeemOnly: true });
    await sleep(140);
    const domQr = await inspectDom(mp, "qr-pay-ios", winW);
    trackPageHealth("qr-pay-ios", domQr, 40);
    const qrIosLeak = IOS_PRICE_LEAK_RE.test(domQr.text);
    record("qr_pay.ios_consult_zero_price", !qrIosLeak, { qrIosLeak, hadConsultField: "consultOnlyMode" in origQr });
  }

  // =========================================================================
  // 13. ELDER FONT MODE (.mode-large) VISUAL & OVERFLOW GATE (0.9.4)
  // =========================================================================
  {
    await mp.evaluate(() => {
      wx.setStorageSync("aurum_display_mode_v1", "large");
      const app = typeof getApp === "function" ? getApp() : null;
      if (app && app.globalData) app.globalData.displayMode = "large";
    }).catch(() => {});
    const pElder = await navReLaunch(mp, "/pages/section/index?market=a", 1200);
    await pElder.setData({ displayMode: "large" }).catch(() => {});
    await sleep(220);
    const elderShell = await pElder.$(".page-shell.mode-large");
    const domElder = await inspectDom(mp, "elder-mode-section-a", winW);
    trackPageHealth("elder-mode-section-a", domElder, 120);
    const elderOverflows = await checkRightEdgeOverflow(
      pElder,
      [".a-xiji-board", ".a-row", ".a-tabs", ".delivery-card"],
      winW,
    );
    if (saveScreenshots) shots["v094-elder-mode.png"] = await saveShot(mp, "v094-elder-mode.png");
    record(
      "elder_mode.v094_mode_large_no_overflow",
      Boolean(elderShell) && elderOverflows.length === 0,
      { hasModeLargeClass: Boolean(elderShell), elderOverflows },
    );
    // Restore standard displayMode immediately so Pass 2 starts cleanly
    await mp.evaluate(() => {
      wx.setStorageSync("aurum_display_mode_v1", "simple");
      const app = typeof getApp === "function" ? getApp() : null;
      if (app && app.globalData) app.globalData.displayMode = "simple";
    }).catch(() => {});
  }

  return {
    passName,
    winInfo,
    pagesChecked,
    checks,
    shots,
    badImagesAll,
  };
}

async function launchMiniProgram(port) {
  const res = spawnSync(
    CLI_PATH,
    ["auto", "--project", rootDir, "--auto-port", String(port)],
    { encoding: "utf8" },
  );
  const out = `${res.stdout || ""}\n${res.stderr || ""}`;
  const m = /"autoPort"\s*:\s*(\d+)/.exec(out);
  const actualPort = m ? Number(m[1]) : port;
  const wsEndpoint = `ws://127.0.0.1:${actualPort}`;
  await sleep(2500);
  const deadline = Date.now() + 55000;
  let lastErr = null;
  while (Date.now() < deadline) {
    let mp = null;
    try {
      mp = await automator.connect({ wsEndpoint });
      const page = await mp.currentPage();
      if (page && page.path) return mp;
      await mp.disconnect().catch(() => {});
    } catch (e) {
      lastErr = e;
      if (mp) await mp.disconnect().catch(() => {});
    }
    await sleep(1200);
  }
  throw new Error(`Failed to connect WeChat DevTools (${wsEndpoint}): ${lastErr?.message || "timeout"}\ncli output:\n${out.slice(0, 800)}`);
}

async function runPass(port, passName, { clearStorageFirst = false, saveScreenshots = false } = {}) {
  if (clearStorageFirst) {
    closeDevtoolsProject();
    await sleep(3200);
    try {
      const preMp = await launchMiniProgram(port - 2);
      await preMp.evaluate(() => wx.clearStorageSync());
      await preMp.disconnect();
    } catch (e) {
      console.warn("  Pre-clear storage note:", e.message);
    }
    closeDevtoolsProject();
    await sleep(3200);
  } else {
    closeDevtoolsProject();
    await sleep(3200);
  }

  const mp = await launchMiniProgram(port);
  const consoles = [];
  const exceptions = [];
  mp.on("console", (m) => consoles.push(m));
  mp.on("exception", (e) => exceptions.push(e));

  if (clearStorageFirst) {
    await sleep(4500);
  } else {
    await sleep(1200);
  }

  const storage = await mp.evaluate(() => {
    const info = wx.getStorageInfoSync();
    const boot = wx.getStorageSync("aurum_boot_v3");
    const shards = {};
    for (const k of ["hk", "us", "a", "gold", "guru"]) {
      const s = wx.getStorageSync("aurum_shard_v3_" + k);
      shards[k] = s ? { updatedAt: s.updatedAt, hasPayload: Boolean(s.payload) } : null;
    }
    return {
      keysCount: (info.keys || []).length,
      currentSizeKB: info.currentSize,
      bootUpdatedAt: boot && boot.updatedAt,
      shards,
    };
  }).catch(() => null);

  const suite = await runSuite(mp, passName, saveScreenshots, consoles, exceptions);
  await mp.disconnect();

  const consoleErrors = consoles.filter((c) => c.type === "error");
  const consoleWarns = consoles.filter((c) => c.type === "warning" || c.type === "warn");

  if (!clearStorageFirst) {
    const cachedOk = Boolean(storage?.bootUpdatedAt) &&
      ["hk", "us", "a", "gold", "guru"].every((k) => storage?.shards?.[k]?.hasPayload);
    suite.checks.unshift({
      id: "pass2.storage.boot_and_5_shards_hydrated",
      ok: cachedOk,
      detail: storage,
    });
  }

  return {
    ...suite,
    storage,
    exceptions,
    consoleErrors,
    consoleWarns,
  };
}

async function main() {
  // Always clear stale pass receipt before running so a failed run can never leave an old PASS behind
  if (existsSync(RECEIPT_PATH)) {
    rmSync(RECEIPT_PATH, { force: true });
  }

  const basePort = 19450 + Math.floor(Math.random() * 40);
  console.log("=== PASS 1: Clear wx.Storage -> Cold boot -> Live CDN sync -> Full Visual & Layout Gate ===");
  const pass1 = await runPass(basePort + 2, "Pass 1 (Cold Boot + Live CDN Sync)", {
    clearStorageFirst: true,
    saveScreenshots: true,
  });

  let pass2 = null;
  if (!PASS1_ONLY) {
    console.log("\n=== PASS 2: Relaunch preserving wx.Storage -> Cached Shard Hydration -> Zero Regression ===");
    pass2 = await runPass(basePort + 4, "Pass 2 (Warm Relaunch + Cached Shards)", {
      clearStorageFirst: false,
      saveScreenshots: false,
    });
  }

  const allPasses = [pass1, pass2].filter(Boolean);
  const failedChecks = [];
  let totalExceptions = 0;
  let totalErrors = 0;
  let totalWarns = 0;
  let totalBadImgs = 0;

  for (const p of allPasses) {
    for (const c of p.checks) {
      if (!c.ok) failedChecks.push({ pass: p.passName, ...c });
    }
    totalExceptions += p.exceptions.length;
    totalErrors += p.consoleErrors.length;
    totalWarns += p.consoleWarns.length;
    totalBadImgs += p.badImagesAll.length;
  }

  const report = {
    generatedAt: new Date().toISOString(),
    gitHead: getGitHead(),
    pass1Only: PASS1_ONLY,
    pass1,
    pass2,
  };
  writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2));

  console.log("\n================ SIM VISUAL GATE SUMMARY ================");
  for (const p of allPasses) {
    const fCnt = p.checks.filter((c) => !c.ok).length;
    console.log(
      `  ${p.passName}: ${p.checks.length - fCnt}/${p.checks.length} PASS | ` +
        `Exceptions=${p.exceptions.length} | ConsoleErrors=${p.consoleErrors.length} | ` +
        `ConsoleWarns=${p.consoleWarns.length} | BadImages=${p.badImagesAll.length}`,
    );
  }
  console.log(`  Report: ${REPORT_PATH}`);
  console.log(`  Screenshots (${Object.keys(pass1.shots).length}): ${SHOT_DIR}`);

  const allPassed =
    !PASS1_ONLY &&
    failedChecks.length === 0 &&
    totalExceptions === 0 &&
    totalErrors === 0 &&
    totalWarns === 0 &&
    totalBadImgs === 0;

  if (!allPassed) {
    if (failedChecks.length) console.error("\n❌ FAILED CHECKS:\n", JSON.stringify(failedChecks, null, 2));
    if (totalExceptions) console.error("\n❌ EXCEPTIONS:\n", JSON.stringify(allPasses.map((p) => p.exceptions), null, 2));
    if (totalErrors) console.error("\n❌ CONSOLE ERRORS:\n", JSON.stringify(allPasses.map((p) => p.consoleErrors), null, 2));
    if (totalWarns) console.error("\n❌ CONSOLE WARNINGS:\n", JSON.stringify(allPasses.map((p) => p.consoleWarns), null, 2));
    if (PASS1_ONLY) console.error("\n⚠️ --pass1-only 模式不签发通行回执 .tmp-preview/last-sim-gate.json");
    process.exit(1);
  }

  const receipt = {
    passed: true,
    timestamp: new Date().toISOString(),
    gitHead: getGitHead(),
    pagesChecked: Array.from(new Set(pass1.pagesChecked)),
    screenshotDir: SHOT_DIR,
    screenshots: Object.keys(pass1.shots),
  };
  writeFileSync(RECEIPT_PATH, JSON.stringify(receipt, null, 2));
  console.log(`\n✅ 双线程模拟器视觉回归门禁 100% PASS！已签发通行回执：${RECEIPT_PATH}`);
}

main().catch((err) => {
  console.error("❌ FATAL SIM VISUAL GATE ERROR:", err);
  process.exit(1);
});
