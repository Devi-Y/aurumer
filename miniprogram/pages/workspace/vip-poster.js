"use strict";

/**
 * 望岳 0.8.7 私行高清长图海报纯 Canvas 2D 绘制引擎（零外链图片、零 wx 依赖、可离线单测）。
 * 设计体系：深海蓝 #102B48 × 暖象牙白 #FAF8F5 × 香槟金 #C5A059（750px 宽 2× 高清）
 * 导出：
 *   - drawOnePageDigestPoster(canvas, ctx, w, h, digestPayload)   #23 家庭资产一页纸内参长图
 *   - drawIpoScorecardPoster(canvas, ctx, w, h, ledgerPayload)    #2  个人港股打新年度战绩长图
 */

const PALETTE = {
  ivory: "#FAF8F5",
  white: "#FFFFFF",
  navyDeep: "#0C2038",
  navy: "#102B48",
  navyMid: "#1B3D64",
  gold: "#C5A059",
  goldLight: "#F3DDA8",
  goldSoft: "#FAF3E3",
  goldInk: "#8C631E",
  border: "#EAE4D7",
  ink: "#1E293B",
  muted: "#64748B",
  subtle: "#94A3B8",
  up: "#C83A2B",
  down: "#15803D",
  warn: "#B45309",
};

const FONT_STACK = "-apple-system, BlinkMacSystemFont, 'PingFang SC', 'Helvetica Neue', sans-serif";

function drawRoundedRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function measureWidth(ctx, text) {
  if (ctx && typeof ctx.measureText === "function") {
    const m = ctx.measureText(String(text || ""));
    if (m && Number.isFinite(m.width)) return m.width;
  }
  return String(text || "").length * 11;
}

function fitLine(ctx, rawText, maxWidth) {
  const str = String(rawText || "").replace(/\s+/g, " ").trim();
  if (!str) return "";
  if (measureWidth(ctx, str) <= maxWidth) return str;
  let cut = str.length;
  while (cut > 1 && measureWidth(ctx, `${str.slice(0, cut)}…`) > maxWidth) {
    cut -= 1;
  }
  return `${str.slice(0, Math.max(1, cut))}…`;
}

function drawWrappedText(ctx, rawText, x, y, maxWidth, lineHeight, maxLines) {
  const text = String(rawText || "").replace(/\s+/g, " ").trim();
  if (!text) return y;
  const lines = [];
  let line = "";
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const next = line + ch;
    if (line && measureWidth(ctx, next) > maxWidth) {
      lines.push(line);
      line = ch;
      if (lines.length >= maxLines) break;
    } else {
      line = next;
    }
  }
  if (line && lines.length < maxLines) {
    lines.push(line);
  }
  if (lines.length === maxLines && text.length > lines.join("").length) {
    lines[maxLines - 1] = fitLine(ctx, `${lines[maxLines - 1]}…`, maxWidth);
  }
  lines.forEach((ln, idx) => {
    ctx.fillText(ln, x, y + idx * lineHeight);
  });
  return y + lines.length * lineHeight;
}

function drawHeader(ctx, vw, kicker, title, subtitle, badgeText) {
  const headerH = 108;
  const grad = ctx.createLinearGradient(0, 0, vw, headerH);
  grad.addColorStop(0, PALETTE.navyDeep);
  grad.addColorStop(0.58, PALETTE.navy);
  grad.addColorStop(1, PALETTE.navyMid);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, vw, headerH);

  // 顶部香槟金细线与右下角私行装饰几何线
  ctx.fillStyle = PALETTE.gold;
  ctx.fillRect(0, 0, vw, 3);

  ctx.save();
  ctx.strokeStyle = "rgba(197, 160, 89, 0.22)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(vw - 26, 26, 60, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(vw - 26, 26, 40, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  ctx.textBaseline = "top";
  ctx.textAlign = "left";
  ctx.fillStyle = PALETTE.goldLight;
  ctx.font = `700 10px ${FONT_STACK}`;
  ctx.fillText(kicker, 18, 16);

  if (badgeText) {
    ctx.font = `600 10px ${FONT_STACK}`;
    const bw = Math.min(130, measureWidth(ctx, badgeText) + 18);
    drawRoundedRect(ctx, vw - 18 - bw, 12, bw, 20, 10);
    ctx.fillStyle = "rgba(197, 160, 89, 0.20)";
    ctx.fill();
    ctx.strokeStyle = "rgba(197, 160, 89, 0.55)";
    ctx.lineWidth = 0.8;
    ctx.stroke();
    ctx.fillStyle = PALETTE.goldLight;
    ctx.textAlign = "center";
    ctx.fillText(fitLine(ctx, badgeText, bw - 10), vw - 18 - bw / 2, 17);
  }

  ctx.textAlign = "left";
  ctx.fillStyle = "#FFFDF9";
  ctx.font = `700 20px ${FONT_STACK}`;
  ctx.fillText(fitLine(ctx, title, vw - 36), 18, 40);

  ctx.fillStyle = "rgba(235, 241, 250, 0.78)";
  ctx.font = `500 11px ${FONT_STACK}`;
  ctx.fillText(fitLine(ctx, subtitle, vw - 36), 18, 70);

  // 底部香槟金收口线
  ctx.fillStyle = PALETTE.gold;
  ctx.fillRect(18, headerH - 12, 36, 2);

  return headerH;
}

function drawFooter(ctx, vw, vh, disclaimerLine) {
  const footY = vh - 44;
  ctx.strokeStyle = PALETTE.border;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(18, footY);
  ctx.lineTo(vw - 18, footY);
  ctx.stroke();

  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.fillStyle = PALETTE.navy;
  ctx.font = `700 10px ${FONT_STACK}`;
  ctx.fillText("望岳投资私行工具舱 · 微信搜「望岳投资」", vw / 2, footY + 8);

  ctx.fillStyle = PALETTE.subtle;
  ctx.font = `500 9px ${FONT_STACK}`;
  ctx.fillText(fitLine(ctx, disclaimerLine, vw - 30), vw / 2, footY + 23);
  ctx.textAlign = "left";
}

function toneColor(tone) {
  if (tone === "up") return PALETTE.up;
  if (tone === "down" || tone === "ok") return PALETTE.down;
  if (tone === "warn") return PALETTE.warn;
  return PALETTE.muted;
}

/**
 * #23 绘制《望岳家庭资产一页纸内参》高清私行海报长图
 * @param {object} canvas 微信小程序 Canvas 2D 节点（或单测 mock）
 * @param {object} ctx CanvasRenderingContext2D
 * @param {number} w 逻辑宽度（支持 375 逻辑像素或 750 物理像素）
 * @param {number} h 逻辑高度（建议 640 或 1280）
 * @param {object} digestPayload buildFamilyOnePageDigest 的返回结果
 */
function drawOnePageDigestPoster(canvas, ctx, w, h, digestPayload) {
  if (!ctx) return { ok: false, reason: "missing_ctx" };
  const safeW = Number(w) > 0 ? Number(w) : 375;
  const safeH = Number(h) > 0 ? Number(h) : 720;
  const scale = safeW / 375;
  const vw = 375;
  const vh = safeH / scale;
  const data = digestPayload && typeof digestPayload === "object" ? digestPayload : {};

  ctx.save();
  if (Math.abs(scale - 1) > 0.001) {
    ctx.scale(scale, scale);
  }

  // 暖象牙白底色 + 私行外框
  ctx.clearRect(0, 0, vw, vh);
  ctx.fillStyle = PALETTE.ivory;
  ctx.fillRect(0, 0, vw, vh);

  let y = drawHeader(
    ctx,
    vw,
    "WANGYUE PRIVATE DESK · 家庭资产一页内参",
    "望岳投资 · 家庭资产一页纸内参",
    "港股打新 · A股收息 · 15家大佬季报 · 全球温度计",
    String(data.asOf || "最新公开批次").slice(0, 14),
  );
  y += 10;

  // 全球温度计 4 宫格卡片
  const macroCards = Array.isArray(data.macroCards) ? data.macroCards.slice(0, 4) : [];
  if (macroCards.length) {
    const cardW = vw - 32;
    const boxH = 96;
    drawRoundedRect(ctx, 16, y, cardW, boxH, 12);
    ctx.fillStyle = PALETTE.white;
    ctx.fill();
    ctx.strokeStyle = PALETTE.border;
    ctx.lineWidth = 1;
    ctx.stroke();

    const cellW = cardW / 2;
    const cellH = boxH / 2;
    // 十字细分割线
    ctx.strokeStyle = "#F2EDE3";
    ctx.beginPath();
    ctx.moveTo(16 + cellW, y + 8);
    ctx.lineTo(16 + cellW, y + boxH - 8);
    ctx.moveTo(26, y + cellH);
    ctx.lineTo(16 + cardW - 10, y + cellH);
    ctx.stroke();

    macroCards.forEach((mc, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const cx = 16 + col * cellW + 12;
      const cy = y + row * cellH + 7;

      ctx.textAlign = "left";
      ctx.fillStyle = PALETTE.muted;
      ctx.font = `600 9.5px ${FONT_STACK}`;
      ctx.fillText(fitLine(ctx, mc.label || "", cellW - 22), cx, cy);

      ctx.fillStyle = PALETTE.navy;
      ctx.font = `700 14px ${FONT_STACK}`;
      ctx.fillText(fitLine(ctx, mc.value || "—", cellW - 68), cx, cy + 15);

      ctx.textAlign = "right";
      ctx.fillStyle = toneColor(mc.tone);
      ctx.font = `700 10px ${FONT_STACK}`;
      ctx.fillText(fitLine(ctx, mc.sub || "", 66), cx + cellW - 24, cy + 18);
    });
    ctx.textAlign = "left";
    y += boxH + 10;
  }

  // 三大研究摘要块（距页脚线 >= 14px，行与脚标严格受卡片底边界门控，永不穿框）
  const blocks = Array.isArray(data.blocks) ? data.blocks.slice(0, 3) : [];
  const maxContentBottom = vh - 58; // footY = vh - 44，严格留 >= 14px 净空
  blocks.forEach((blk) => {
    if (y > maxContentBottom - 56) return;
    const rows = Array.isArray(blk.rows) ? blk.rows.slice(0, 3) : [];
    const desiredH = 38 + rows.length * 20 + (blk.footnote ? 24 : 8);
    const cardH = Math.min(maxContentBottom - y, desiredH);
    drawRoundedRect(ctx, 16, y, vw - 32, cardH, 12);
    ctx.fillStyle = PALETTE.white;
    ctx.fill();
    ctx.strokeStyle = PALETTE.border;
    ctx.lineWidth = 1;
    ctx.stroke();

    // 标题行
    ctx.fillStyle = PALETTE.gold;
    ctx.font = `700 11px ${FONT_STACK}`;
    ctx.fillText(String(blk.num || "01"), 28, y + 10);

    ctx.fillStyle = PALETTE.navy;
    ctx.font = `700 12.5px ${FONT_STACK}`;
    ctx.fillText(fitLine(ctx, blk.title || "", 195), 48, y + 9);

    if (blk.badge) {
      ctx.font = `600 9.5px ${FONT_STACK}`;
      const bw = Math.min(86, measureWidth(ctx, blk.badge) + 14);
      drawRoundedRect(ctx, vw - 28 - bw, y + 8, bw, 17, 8.5);
      ctx.fillStyle = PALETTE.goldSoft;
      ctx.fill();
      ctx.fillStyle = PALETTE.goldInk;
      ctx.textAlign = "center";
      ctx.fillText(fitLine(ctx, blk.badge, bw - 8), vw - 28 - bw / 2, y + 12);
      ctx.textAlign = "left";
    }

    // 细分割线
    ctx.strokeStyle = "#F4EFE6";
    ctx.beginPath();
    ctx.moveTo(28, y + 30);
    ctx.lineTo(vw - 28, y + 30);
    ctx.stroke();

    let ry = y + 37;
    const rowBottomLimit = y + cardH - (blk.footnote ? 22 : 8);
    rows.forEach((row) => {
      if (ry + 13 > rowBottomLimit) return;
      ctx.fillStyle = PALETTE.ink;
      ctx.font = `600 10.5px ${FONT_STACK}`;
      ctx.textAlign = "left";
      ctx.fillText(fitLine(ctx, row.title || "", 148), 28, ry);

      ctx.fillStyle = PALETTE.muted;
      ctx.font = `500 10px ${FONT_STACK}`;
      ctx.textAlign = "right";
      ctx.fillText(fitLine(ctx, row.meta || "", 165), vw - 28, ry + 0.5);
      ctx.textAlign = "left";
      ry += 20;
    });

    if (blk.footnote && ry + 11 <= y + cardH - 6) {
      ctx.fillStyle = PALETTE.subtle;
      ctx.font = `500 9.5px ${FONT_STACK}`;
      ctx.fillText(fitLine(ctx, blk.footnote, vw - 56), 28, Math.min(ry + 2, y + cardH - 18));
    }

    y += cardH + 10;
  });

  drawFooter(
    ctx,
    vw,
    vh,
    "公开行情与季报整理，仅供家庭资产复盘参考，不构成投资建议",
  );

  ctx.restore();
  return { ok: true, kind: "digest", width: safeW, height: safeH };
}

/**
 * #2 绘制《望岳港股打新年度战绩单》高清私行海报长图
 * @param {object} canvas 微信小程序 Canvas 2D 节点（或单测 mock）
 * @param {object} ctx CanvasRenderingContext2D
 * @param {number} w 逻辑宽度
 * @param {number} h 逻辑高度
 * @param {object} ledgerPayload calcIpoLedgerSummary 的返回结果
 */
function drawIpoScorecardPoster(canvas, ctx, w, h, ledgerPayload) {
  if (!ctx) return { ok: false, reason: "missing_ctx" };
  const safeW = Number(w) > 0 ? Number(w) : 375;
  const safeH = Number(h) > 0 ? Number(h) : 720;
  const scale = safeW / 375;
  const vw = 375;
  const vh = safeH / scale;
  const data = ledgerPayload && typeof ledgerPayload === "object" ? ledgerPayload : {};

  ctx.save();
  if (Math.abs(scale - 1) > 0.001) {
    ctx.scale(scale, scale);
  }

  ctx.clearRect(0, 0, vw, vh);
  ctx.fillStyle = PALETTE.ivory;
  ctx.fillRect(0, 0, vw, vh);

  let y = drawHeader(
    ctx,
    vw,
    "WANGYUE HK IPO SCORECARD · 港股打新复盘",
    "个人港股打新年度战绩单",
    data.usingSamples ? "本机示例战绩演示 · 录入实盘流水即可生成专属长图" : "本机加密留档 · 实盘打新净盈亏与胜率复盘",
    data.usingSamples ? "示例战绩" : `${data.totalCount || 0} 笔实盘`,
  );
  y += 14;

  // 核心深蓝私行战绩主卡
  const heroH = 126;
  drawRoundedRect(ctx, 16, y, vw - 32, heroH, 14);
  const heroGrad = ctx.createLinearGradient(16, y, vw - 16, y + heroH);
  heroGrad.addColorStop(0, PALETTE.navyDeep);
  heroGrad.addColorStop(1, PALETTE.navyMid);
  ctx.fillStyle = heroGrad;
  ctx.fill();
  ctx.strokeStyle = "rgba(197, 160, 89, 0.45)";
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.textAlign = "left";
  ctx.fillStyle = PALETTE.goldLight;
  ctx.font = `600 10.5px ${FONT_STACK}`;
  ctx.fillText("累计打新净盈亏（扣除申购与融资费用）", 30, y + 16);

  ctx.fillStyle = data.netTone === "down" ? "#86EFAC" : "#FFFDF9";
  ctx.font = `700 28px ${FONT_STACK}`;
  ctx.fillText(String(data.totalNetHkdText || "HK$0"), 30, y + 36);

  ctx.fillStyle = PALETTE.goldLight;
  ctx.font = `600 12px ${FONT_STACK}`;
  ctx.fillText(`折合人民币约 ${String(data.totalNetCnyText || "¥0")}`, 30, y + 72);

  // 胜率进度条
  const winRate = Math.max(0, Math.min(100, Number(data.winRatePct) || 0));
  const barX = 30;
  const barY = y + 98;
  const barW = vw - 60;
  drawRoundedRect(ctx, barX, barY, barW, 8, 4);
  ctx.fillStyle = "rgba(255, 255, 255, 0.16)";
  ctx.fill();
  if (winRate > 0) {
    drawRoundedRect(ctx, barX, barY, Math.max(10, Math.round((barW * winRate) / 100)), 8, 4);
    ctx.fillStyle = PALETTE.gold;
    ctx.fill();
  }
  ctx.textAlign = "right";
  ctx.fillStyle = PALETTE.goldLight;
  ctx.font = `700 11px ${FONT_STACK}`;
  ctx.fillText(`胜率 ${winRate}%`, vw - 30, y + 74);
  ctx.textAlign = "left";

  y += heroH + 12;

  // 3 列关键统计 KPI 卡
  const kpis = [
    { label: "实战场次", val: `${data.totalCount || 0} 笔`, sub: `${data.winCount || 0} 笔收正` },
    { label: "实战胜率", val: String(data.winRateText || `${winRate}%`), sub: "首日/卖出计" },
    { label: "总手续费", val: String(data.totalFeeText || "HK$0"), sub: "本机留档" },
  ];
  const gap = 8;
  const kpiW = (vw - 32 - gap * 2) / 3;
  kpis.forEach((k, idx) => {
    const kx = 16 + idx * (kpiW + gap);
    drawRoundedRect(ctx, kx, y, kpiW, 64, 10);
    ctx.fillStyle = PALETTE.white;
    ctx.fill();
    ctx.strokeStyle = PALETTE.border;
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.fillStyle = PALETTE.muted;
    ctx.font = `600 9.5px ${FONT_STACK}`;
    ctx.fillText(k.label, kx + kpiW / 2, y + 10);

    ctx.fillStyle = idx === 2 ? PALETTE.goldInk : PALETTE.navy;
    ctx.font = `700 14.5px ${FONT_STACK}`;
    ctx.fillText(fitLine(ctx, k.val, kpiW - 10), kx + kpiW / 2, y + 26);

    ctx.fillStyle = PALETTE.subtle;
    ctx.font = `500 9px ${FONT_STACK}`;
    ctx.fillText(k.sub, kx + kpiW / 2, y + 46);
  });
  ctx.textAlign = "left";
  y += 76;

  // 打新明细列表卡
  const entries = Array.isArray(data.entries) ? data.entries.slice(0, 6) : [];
  const listH = Math.min(vh - 58 - y, 42 + Math.max(1, entries.length) * 34);
  drawRoundedRect(ctx, 16, y, vw - 32, listH, 12);
  ctx.fillStyle = PALETTE.white;
  ctx.fill();
  ctx.strokeStyle = PALETTE.border;
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = PALETTE.navy;
  ctx.font = `700 12px ${FONT_STACK}`;
  ctx.fillText("近期打新流水明细", 28, y + 12);

  ctx.textAlign = "right";
  ctx.fillStyle = PALETTE.subtle;
  ctx.font = `500 9.5px ${FONT_STACK}`;
  ctx.fillText("涨跌幅 · 净盈亏(HK$)", vw - 28, y + 14);
  ctx.textAlign = "left";

  let ey = y + 36;
  if (!entries.length) {
    ctx.fillStyle = PALETTE.muted;
    ctx.font = `500 11px ${FONT_STACK}`;
    drawWrappedText(ctx, "暂无自定义记录，可在打新账本中点击「+ 记一笔打新」补充。", 28, ey + 6, vw - 56, 16, 2);
  } else {
    entries.forEach((item, idx) => {
      if (ey + 28 > y + listH - 6) return;
      if (idx > 0) {
        ctx.strokeStyle = "#F4EFE6";
        ctx.beginPath();
        ctx.moveTo(28, ey - 5);
        ctx.lineTo(vw - 28, ey - 5);
        ctx.stroke();
      }
      ctx.fillStyle = PALETTE.navy;
      ctx.font = `700 11.5px ${FONT_STACK}`;
      ctx.textAlign = "left";
      const titleStr = `${item.name || "新股"}${item.code ? ` (${item.code}.HK)` : ""}`;
      ctx.fillText(fitLine(ctx, titleStr, 200), 28, ey);

      ctx.fillStyle = PALETTE.subtle;
      ctx.font = `500 9px ${FONT_STACK}`;
      const rawMeta = String(item.metaLine || "");
      const compactMeta = measureWidth(ctx, rawMeta) > 212
        ? rawMeta.replace(/招股\s*/g, "").replace(/费用\s*/g, "费")
        : rawMeta;
      ctx.fillText(fitLine(ctx, compactMeta, 214), 28, ey + 15);

      ctx.textAlign = "right";
      ctx.fillStyle = toneColor(item.tone);
      ctx.font = `700 12px ${FONT_STACK}`;
      ctx.fillText(String(item.netHkdText || "HK$0"), vw - 28, ey);

      ctx.fillStyle = PALETTE.muted;
      ctx.font = `500 9px ${FONT_STACK}`;
      ctx.fillText(`${item.sellChangeText || "0.0%"} · ${item.netCnyText || "¥0"}`, vw - 28, ey + 15);
      ctx.textAlign = "left";

      ey += 34;
    });
  }

  drawFooter(
    ctx,
    vw,
    vh,
    "本机实盘复盘记录，历史表现不代表未来，不构成投资建议",
  );

  ctx.restore();
  return { ok: true, kind: "ipo_scorecard", width: safeW, height: safeH };
}

module.exports = {
  drawOnePageDigestPoster,
  drawIpoScorecardPoster,
};
