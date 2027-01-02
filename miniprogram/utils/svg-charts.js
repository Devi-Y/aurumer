"use strict";

// 高级金融矢量图表引擎：纯 ASCII 几何 SVG + 自包含 Base64 Data-URI。
// 零原生 Canvas 层级穿透问题、零中文字体缺失风险（文字全部交由外层 WXML 渲染），
// 在 320px 小屏手机、标准手机、折叠屏、iPad 平板与电脑端微信上均保持 100% 锐利矢量缩放。

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

const PALETTE = [
  "#133A63", // 深海蓝
  "#3B6E9C", // 海雾蓝
  "#C89B5E", // 香槟金
  "#5E8C7A", // 松石青
  "#8D7B68", // 暖茶褐
  "#A3ADB8", // 岩石灰
];

function utf8Base64(text) {
  const s = String(text || "");
  const bytes = [];
  for (let i = 0; i < s.length; i += 1) {
    let cp = s.charCodeAt(i);
    if (cp < 0x80) {
      bytes.push(cp);
    } else if (cp < 0x800) {
      bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    } else if (cp >= 0xd800 && cp <= 0xdbff && i + 1 < s.length) {
      const next = s.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        cp = 0x10000 + ((cp - 0xd800) << 10) + (next - 0xdc00);
        i += 1;
        bytes.push(
          0xf0 | (cp >> 18),
          0x80 | ((cp >> 12) & 0x3f),
          0x80 | ((cp >> 6) & 0x3f),
          0x80 | (cp & 0x3f),
        );
      } else {
        bytes.push(0xef, 0xbf, 0xbd);
      }
    } else {
      bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    }
  }
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const n = (b0 << 16) | (b1 << 8) | b2;
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63]
      + (i + 1 < bytes.length ? B64[(n >> 6) & 63] : "=")
      + (i + 2 < bytes.length ? B64[n & 63] : "=");
  }
  return out;
}

const asciiBase64 = utf8Base64;

const f1 = (v) => String(Math.round(Number(v) * 10) / 10);
const f2 = (v) => String(Math.round(Number(v) * 100) / 100);

function toDataUri(svg) {
  return `data:image/svg+xml;base64,${asciiBase64(svg)}`;
}

/**
 * 1. 环形饼图 / 扇形占比图 (donutSvg)
 * 对标富途明星机构持仓饼图、捷利交易宝首日涨跌扇形图、息记资产结构环图。
 */
function donutSvg(segments, { size = 180, strokeWidth = 28, trackColor = "#eef1f5", innerFill = "#ffffff" } = {}) {
  const valid = (Array.isArray(segments) ? segments : [])
    .map((seg, idx) => ({
      value: Number(seg && seg.value),
      color: (seg && seg.color) || PALETTE[idx % PALETTE.length],
    }))
    .filter((seg) => Number.isFinite(seg.value) && seg.value > 0);
  if (!valid.length) return "";
  const total = valid.reduce((sum, seg) => sum + seg.value, 0);
  if (!(total > 0)) return "";

  const cx = size / 2;
  const cy = size / 2;
  const r = (size - strokeWidth - 8) / 2;
  const c = 2 * Math.PI * r;
  const gap = valid.length > 1 ? Math.min(3.2, c * 0.01) : 0;

  let offset = 0;
  const rings = valid.map((seg) => {
    const rawLen = (seg.value / total) * c;
    const drawLen = Math.max(1, rawLen - gap);
    const dashArray = `${f2(drawLen)} ${f2(Math.max(0, c - drawLen))}`;
    const dashOffset = f2(-offset);
    offset += rawLen;
    return `<circle cx="${f1(cx)}" cy="${f1(cy)}" r="${f1(r)}" fill="none" stroke="${seg.color}" stroke-width="${f1(strokeWidth)}" stroke-dasharray="${dashArray}" stroke-dashoffset="${dashOffset}" transform="rotate(-90 ${f1(cx)} ${f1(cy)})"/>`;
  }).join("");

  const innerR = Math.max(8, r - strokeWidth / 2 - 4);
  const centerCircle = innerFill && innerFill !== "none"
    ? `<circle cx="${f1(cx)}" cy="${f1(cy)}" r="${f1(innerR)}" fill="${innerFill}"/>`
    : "";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}">`
    + `<circle cx="${f1(cx)}" cy="${f1(cy)}" r="${f1(r)}" fill="none" stroke="${trackColor}" stroke-width="${f1(strokeWidth)}"/>`
    + rings
    + centerCircle
    + "</svg>";
  return toDataUri(svg);
}

/**
 * 2. 半圆扇形冷热仪表盘 / 分位表盘 (gaugeSvg)
 * 对标息记股息率冷热温度计、美股/黄金高低分位扇形表盘。
 * mode = "yield" 时右边高息为翠绿、左边低息为琥珀；默认左边低位翠绿、右边高位琥珀。
 */
function gaugeSvg(percent, { width = 260, height = 142, mode = "price" } = {}) {
  const p = Math.max(0, Math.min(100, Number.isFinite(Number(percent)) ? Number(percent) : 50));
  const cx = width / 2;
  const cy = height - 18;
  const r = Math.min(cx - 18, cy - 16);
  const sw = 18;

  const polar = (deg) => {
    const rad = (deg * Math.PI) / 180;
    return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)];
  };
  const arc = (startDeg, endDeg, color) => {
    const [x1, y1] = polar(startDeg);
    const [x2, y2] = polar(endDeg);
    return `<path d="M${f1(x1)} ${f1(y1)} A${f1(r)} ${f1(r)} 0 0 1 ${f1(x2)} ${f1(y2)}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="butt"/>`;
  };

  const colors = mode === "yield"
    ? ["#d97706", "#1E4E79", "#159960"]
    : ["#159960", "#1E4E79", "#d97706"];

  // 半圆从 180°（左端）顺时针到 360°（右端），中间留两道白缝增强仪表刻度感。
  const bgTrack = arc(180, 360, "#eef2f7");
  const seg1 = arc(180, 238, colors[0]);
  const seg2 = arc(241, 299, colors[1]);
  const seg3 = arc(302, 360, colors[2]);

  const needleDeg = 180 + (p / 100) * 180;
  const needleRad = (needleDeg * Math.PI) / 180;
  const nx = cx + (r - 12) * Math.cos(needleRad);
  const ny = cy + (r - 12) * Math.sin(needleRad);
  const baseRad1 = needleRad + Math.PI / 2;
  const baseRad2 = needleRad - Math.PI / 2;
  const b1x = cx + 4.5 * Math.cos(baseRad1);
  const b1y = cy + 4.5 * Math.sin(baseRad1);
  const b2x = cx + 4.5 * Math.cos(baseRad2);
  const b2y = cy + 4.5 * Math.sin(baseRad2);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">`
    + bgTrack
    + seg1 + seg2 + seg3
    + `<polygon points="${f1(b1x)},${f1(b1y)} ${f1(nx)},${f1(ny)} ${f1(b2x)},${f1(b2y)}" fill="#182235"/>`
    + `<circle cx="${f1(cx)}" cy="${f1(cy)}" r="8" fill="#182235"/>`
    + `<circle cx="${f1(cx)}" cy="${f1(cy)}" r="3.5" fill="#ffffff"/>`
    + "</svg>";
  return toDataUri(svg);
}

/**
 * 3. 双色并排对比柱状走势图 (groupedBarsSvg)
 * 对标东方财富 F10 / 富途美股财报：同一坐标系并排展示「营收 vs 净利润」多年趋势（支持负值零轴）。
 */
function groupedBarsSvg(groups, { width = 340, height = 148, colorA = "#133A63", colorB = "#C89B5E", negColorB = "#cf3f33" } = {}) {
  const valid = (Array.isArray(groups) ? groups : []).filter((g) => g && (Number.isFinite(g.a) || Number.isFinite(g.b)));
  if (valid.length < 2) return "";
  const allVals = valid.flatMap((g) => [Number(g.a) || 0, Number(g.b) || 0]);
  const maxPos = Math.max(1e-6, ...allVals, 0);
  const minNeg = Math.min(0, ...allVals);
  const span = maxPos - minNeg || 1;

  const padX = 14;
  const padTop = 12;
  const padBottom = 10;
  const plotW = width - padX * 2;
  const plotH = height - padTop - padBottom;
  const zeroY = padTop + (maxPos / span) * plotH;
  const slotW = plotW / valid.length;
  const barW = Math.min(22, Math.max(8, slotW * 0.28));
  const gap = Math.max(3, barW * 0.22);

  const grid = [0.25, 0.65].map((f) => {
    const gy = padTop + plotH * f;
    return `<line x1="${padX}" y1="${f1(gy)}" x2="${width - padX}" y2="${f1(gy)}" stroke="#edf1f7" stroke-width="1"/>`;
  }).join("");
  const zeroLine = `<line x1="${padX}" y1="${f1(zeroY)}" x2="${width - padX}" y2="${f1(zeroY)}" stroke="#cbd5e1" stroke-width="1.2"/>`;

  const rectFor = (val, x, posColor, negColor) => {
    if (!Number.isFinite(val)) return "";
    const rawH = (Math.abs(val) / span) * plotH;
    const h = Math.max(3, rawH);
    const y = val >= 0 ? Math.max(padTop, zeroY - h) : zeroY;
    const fill = val < 0 ? negColor : posColor;
    return `<rect x="${f1(x)}" y="${f1(y)}" width="${f1(barW)}" height="${f1(h)}" rx="3.5" fill="${fill}"/>`;
  };

  const bars = valid.map((g, idx) => {
    const center = padX + slotW * (idx + 0.5);
    const xA = center - barW - gap / 2;
    const xB = center + gap / 2;
    return rectFor(Number(g.a), xA, colorA, colorA) + rectFor(Number(g.b), xB, colorB, negColorB);
  }).join("");

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">`
    + grid + zeroLine + bars
    + "</svg>";
  return toDataUri(svg);
}

/**
 * 4. 带高低参考区间色带与虚线的专业走势图 (zoneSparklineSvg)
 * 在美股 / A股 / 黄金首屏走势线上直接叠加参考低位绿虚线、参考高位橙虚线与浅色带，一眼识高低。
 */
function zoneSparklineSvg(values, { width = 620, height = 116, buyPrice = null, sellPrice = null } = {}) {
  const series = (Array.isArray(values) ? values : []).map(Number).filter(Number.isFinite);
  if (series.length < 2) return "";
  const buy = Number.isFinite(Number(buyPrice)) && Number(buyPrice) > 0 ? Number(buyPrice) : null;
  const sell = Number.isFinite(Number(sellPrice)) && Number(sellPrice) > 0 ? Number(sellPrice) : null;

  const refPoints = [...series];
  if (buy !== null) refPoints.push(buy);
  if (sell !== null) refPoints.push(sell);
  const low = Math.min(...refPoints);
  const high = Math.max(...refPoints);
  const span = Math.max(high - low, 1e-6);

  const padTop = 10;
  const padBottom = 10;
  const padX = 6;
  const plotH = height - padTop - padBottom;
  const stepX = (width - padX * 2) / (series.length - 1);
  const yAt = (v) => padTop + (1 - (v - low) / span) * plotH;

  const strokeColor = "#133A63";

  const pts = series.map((v, i) => [padX + i * stepX, yAt(v)]);
  let line = `M${f1(pts[0][0])} ${f1(pts[0][1])}`;
  for (let i = 1; i < pts.length - 1; i += 1) {
    line += `Q${f1(pts[i][0])} ${f1(pts[i][1])} ${f1((pts[i][0] + pts[i + 1][0]) / 2)} ${f1((pts[i][1] + pts[i + 1][1]) / 2)}`;
  }
  const end = pts[pts.length - 1];
  line += `L${f1(end[0])} ${f1(end[1])}`;
  const area = `${line}L${f1(end[0])} ${height}L${f1(pts[0][0])} ${height}Z`;

  let zoneBand = "";
  if (buy !== null && sell !== null && sell > buy) {
    const yTop = yAt(sell);
    const yBot = yAt(buy);
    zoneBand += `<rect x="${padX}" y="${f1(yTop)}" width="${width - padX * 2}" height="${f1(Math.max(2, yBot - yTop))}" fill="#C89B5E" fill-opacity="0.08" rx="3"/>`;
  }
  if (buy !== null) {
    const yb = yAt(buy);
    zoneBand += `<line x1="${padX}" y1="${f1(yb)}" x2="${width - padX}" y2="${f1(yb)}" stroke="#1d8a5b" stroke-width="1.4" stroke-dasharray="4 3" stroke-opacity="0.72"/>`;
  }
  if (sell !== null) {
    const ys = yAt(sell);
    zoneBand += `<line x1="${padX}" y1="${f1(ys)}" x2="${width - padX}" y2="${f1(ys)}" stroke="#b88644" stroke-width="1.4" stroke-dasharray="4 3" stroke-opacity="0.76"/>`;
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">`
    + `<defs><linearGradient id="zf" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${strokeColor}" stop-opacity="0.17"/><stop offset="0.75" stop-color="${strokeColor}" stop-opacity="0.03"/><stop offset="1" stop-color="${strokeColor}" stop-opacity="0"/></linearGradient></defs>`
    + zoneBand
    + `<path d="${area}" fill="url(#zf)"/>`
    + `<path d="${line}" fill="none" stroke="${strokeColor}" stroke-width="2.8" stroke-linejoin="round" stroke-linecap="round"/>`
    + `<circle cx="${f1(end[0])}" cy="${f1(end[1])}" r="8" fill="${strokeColor}" fill-opacity="0.16"/>`
    + `<circle cx="${f1(end[0])}" cy="${f1(end[1])}" r="4.2" fill="${strokeColor}"/>`
    + "</svg>";
  return toDataUri(svg);
}

/**
 * 5. 搜索栏矢量放大镜图标 (searchIconSvg)
 * 替换原生字体偏基线的字符，保证各系统渲染锐利对齐。
 */
function searchIconSvg(color = "#133A63") {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="${color}" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><circle cx="10.8" cy="10.8" r="6.8"/><line x1="15.9" y1="15.9" x2="20.6" y2="20.6" stroke="#C89B5E"/></svg>`;
  return toDataUri(svg);
}

/**
 * 6. 首页三地代表卡片全宽极简走势曲线 (cleanSparkSvg)
 * 极窄左右留白、统一深海蓝渐变，避免与单日涨跌红绿胶囊产生撞色冲突。
 */
function sampleSvgPoints(arr, limit = 24) {
  if (arr.length <= limit) return arr;
  return Array.from({ length: limit }, (_, idx) => arr[Math.round((idx / (limit - 1)) * (arr.length - 1))]);
}

function cleanSparkSvg(values, { width = 196, height = 56, color = "#1B4978" } = {}) {
  const raw = (Array.isArray(values) ? values : []).map(Number).filter(Number.isFinite);
  if (raw.length < 2) return "";
  const series = sampleSvgPoints(raw, width <= 240 ? 22 : 40);
  const low = Math.min(...series);
  const high = Math.max(...series);
  const span = Math.max(high - low, 1e-6);
  const padX = 4;
  const padTop = 7;
  const padBottom = 6;
  const plotH = height - padTop - padBottom;
  const stepX = (width - padX * 2) / (series.length - 1);
  const pts = series.map((v, i) => [Math.round(padX + i * stepX), Math.round((padTop + (1 - (v - low) / span) * plotH) * 2) / 2]);
  let line = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 1; i < pts.length; i += 1) {
    line += `L${pts[i][0]},${pts[i][1]}`;
  }
  const end = pts[pts.length - 1];
  const area = `${line}V${height}H${pts[0][0]}Z`;
  const baseLine = `<line x1="${padX}" y1="${pts[0][1]}" x2="${width - padX}" y2="${pts[0][1]}" stroke="#e6ebf2" stroke-width="1" stroke-dasharray="3 3"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">`
    + `<defs><linearGradient id="cs" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity="0.18"/><stop offset="0.85" stop-color="${color}" stop-opacity="0.02"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>`
    + baseLine
    + `<path d="${area}" fill="url(#cs)"/>`
    + `<path d="${line}" fill="none" stroke="${color}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>`
    + `<circle cx="${end[0]}" cy="${end[1]}" r="6" fill="#C89B5E" fill-opacity="0.22"/>`
    + `<circle cx="${end[0]}" cy="${end[1]}" r="3.2" fill="${color}"/>`
    + "</svg>";
  return toDataUri(svg);
}

/**
 * 7. 首页港股新股卡片等高矢量进度与锁仓条 (ipoTrackSvg)
 * 让未上市无日线的新股卡片与美股、A股卡片拥有 100% 对称的视觉图形高度。
 */
function ipoTrackSvg({ stepIndex = 0, lockPercent = 28, width = 196, height = 56 } = {}) {
  const step = Math.max(0, Math.min(3, Number(stepIndex) || 0));
  const lock = Math.max(12, Math.min(92, Number(lockPercent) || 28));
  const padX = 12;
  const spanW = width - padX * 2;
  const yTop = 19;
  const xs = [0, 1, 2, 3].map((i) => padX + (spanW * i) / 3);
  const activeX = xs[step];
  const nodes = xs.map((x, idx) => {
    if (idx < step) {
      return `<circle cx="${f1(x)}" cy="${yTop}" r="4.2" fill="#133A63"/>`;
    }
    if (idx === step) {
      return `<circle cx="${f1(x)}" cy="${yTop}" r="8.5" fill="#C89B5E" fill-opacity="0.22"/><circle cx="${f1(x)}" cy="${yTop}" r="4.8" fill="#133A63"/>`;
    }
    return `<circle cx="${f1(x)}" cy="${yTop}" r="3.8" fill="#ffffff" stroke="#cbd5e1" stroke-width="2"/>`;
  }).join("");
  const yBar = 40;
  const fillW = (spanW * lock) / 100;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">`
    + `<line x1="${f1(xs[0])}" y1="${yTop}" x2="${f1(xs[3])}" y2="${yTop}" stroke="#e5eaf1" stroke-width="2.6" stroke-linecap="round"/>`
    + (step > 0 ? `<line x1="${f1(xs[0])}" y1="${yTop}" x2="${f1(activeX)}" y2="${yTop}" stroke="#133A63" stroke-width="2.6" stroke-linecap="round"/>` : "")
    + nodes
    + `<rect x="${padX}" y="${yBar}" width="${f1(spanW)}" height="6.5" rx="3.25" fill="#edf1f6"/>`
    + `<rect x="${padX}" y="${yBar}" width="${f1(fillW)}" height="6.5" rx="3.25" fill="#C89B5E"/>`
    + "</svg>";
  return toDataUri(svg);
}

/**
 * 8. 五维基本面多边形雷达图 (pentagonSvg)
 * 对标富途牛牛、东方财富、IBKR 基本面五维蛛网评分图，纯几何五边形无文字乱码。
 */
function pentagonSvg(scores, { size = 196, color = "#133A63" } = {}) {
  const vals = (Array.isArray(scores) ? scores : []).slice(0, 5).map((v) => Math.max(12, Math.min(100, Number(v) || 50)));
  if (vals.length < 5) return "";
  const cx = size / 2;
  const cy = size / 2 + 4;
  const maxR = size * 0.41;
  const ptAt = (idx, ratio) => {
    const rad = ((-90 + idx * 72) * Math.PI) / 180;
    return [cx + maxR * ratio * Math.cos(rad), cy + maxR * ratio * Math.sin(rad)];
  };
  const polyPoints = (ratio) => [0, 1, 2, 3, 4].map((i) => {
    const [x, y] = ptAt(i, ratio);
    return `${f1(x)},${f1(y)}`;
  }).join(" ");

  const spokes = [0, 1, 2, 3, 4].map((i) => {
    const [x, y] = ptAt(i, 1);
    return `<line x1="${f1(cx)}" y1="${f1(cy)}" x2="${f1(x)}" y2="${f1(y)}" stroke="#e2e8f0" stroke-width="1"/>`;
  }).join("");

  const dataPts = vals.map((v, i) => ptAt(i, v / 100));
  const dataPoly = dataPts.map(([x, y]) => `${f1(x)},${f1(y)}`).join(" ");
  const dots = dataPts.map(([x, y]) => (
    `<circle cx="${f1(x)}" cy="${f1(y)}" r="4" fill="#ffffff" stroke="#C89B5E" stroke-width="2.4"/>`
  )).join("");

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}">`
    + `<polygon points="${polyPoints(1)}" fill="#f8fafc" stroke="#dbe3ee" stroke-width="1.3"/>`
    + `<polygon points="${polyPoints(0.66)}" fill="none" stroke="#e5ebf3" stroke-width="1"/>`
    + `<polygon points="${polyPoints(0.33)}" fill="none" stroke="#eef2f7" stroke-width="1"/>`
    + spokes
    + `<polygon points="${dataPoly}" fill="${color}" fill-opacity="0.16" stroke="${color}" stroke-width="2.3" stroke-linejoin="round"/>`
    + dots
    + "</svg>";
  return toDataUri(svg);
}

/**
 * 8b. Simply Wall St 同款五维体检雪花雷达图 (snowflakeSvg)
 * 同心圆参考轨道 + 平滑闭合雪花多边形 + 随均分自适应语义色（>=70 翡翠绿 / 50-69 香槟金 / <50 暖绯红）
 * + 居中留白圆徽（外层 WXML 叠放综合分与五维中文标签，零字库裁剪风险，显式 width/height 纯 Base64 SVG）。
 */
function snowflakeSvg(axes, { size = 210, width, height, color } = {}) {
  const list = Array.isArray(axes) ? axes.slice(0, 5) : [];
  if (list.length < 5) return "";
  const vals = list.map((item) => {
    const raw = item && typeof item === "object" ? item.score : item;
    const n = Number(raw);
    return Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : 50;
  });
  const avg = vals.reduce((sum, v) => sum + v, 0) / 5;
  const w = Number(width) > 0 ? Math.round(Number(width)) : (Number(size) > 0 ? Math.round(Number(size)) : 210);
  const h = Number(height) > 0 ? Math.round(Number(height)) : (Number(size) > 0 ? Math.round(Number(size)) : 210);
  const cx = w / 2;
  const cy = h / 2;
  const maxR = Math.min(w, h) * 0.435;

  let stroke = color || "#137A4D";
  let fillStart = color || "#137A4D";
  let fillEnd = color || "#1EA66C";
  let ringTint = "#D8EFE4";
  if (!color) {
    if (avg >= 70) {
      stroke = "#137A4D";
      fillStart = "#137A4D";
      fillEnd = "#22A96E";
      ringTint = "#D8EFE4";
    } else if (avg >= 50) {
      stroke = "#C5A059";
      fillStart = "#C5A059";
      fillEnd = "#E0BE78";
      ringTint = "#F2E7D2";
    } else {
      stroke = "#C94A3D";
      fillStart = "#C94A3D";
      fillEnd = "#E06D60";
      ringTint = "#F7DFDC";
    }
  }

  const ptAt = (idx, ratio) => {
    const rad = ((-90 + idx * 72) * Math.PI) / 180;
    return [cx + maxR * ratio * Math.cos(rad), cy + maxR * ratio * Math.sin(rad)];
  };

  const rings = `<circle cx="${f1(cx)}" cy="${f1(cy)}" r="${f1(maxR)}" fill="#FAF9F6" stroke="#E5E0D6" stroke-width="1.2"/>`
    + `<circle cx="${f1(cx)}" cy="${f1(cy)}" r="${f1(maxR * 0.75)}" fill="none" stroke="#ECE8E0" stroke-width="1"/>`
    + `<circle cx="${f1(cx)}" cy="${f1(cy)}" r="${f1(maxR * 0.5)}" fill="none" stroke="#E3DDD2" stroke-width="1" stroke-dasharray="3 3"/>`
    + `<circle cx="${f1(cx)}" cy="${f1(cy)}" r="${f1(maxR * 0.25)}" fill="none" stroke="#F0ECE4" stroke-width="1"/>`;

  const spokes = [0, 1, 2, 3, 4].map((i) => {
    const [x, y] = ptAt(i, 1);
    return `<line x1="${f1(cx)}" y1="${f1(cy)}" x2="${f1(x)}" y2="${f1(y)}" stroke="#E8E4DC" stroke-width="1"/>`
      + `<circle cx="${f1(x)}" cy="${f1(y)}" r="2.2" fill="#CFC9BE"/>`;
  }).join("");

  const pts = vals.map((v, i) => ptAt(i, Math.max(0.24, Math.min(1, v / 100))));

  const clampVec = (vx, vy, maxLen) => {
    const len = Math.hypot(vx, vy);
    if (!(len > maxLen && len > 0)) return [vx, vy];
    const scale = maxLen / len;
    return [vx * scale, vy * scale];
  };

  let smoothPath = `M${f1(pts[0][0])},${f1(pts[0][1])}`;
  for (let i = 0; i < 5; i += 1) {
    const pPrev = pts[(i + 4) % 5];
    const p0 = pts[i];
    const p1 = pts[(i + 1) % 5];
    const pNext = pts[(i + 2) % 5];
    const segLen = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
    const cap = segLen * 0.30;
    const [t0x, t0y] = clampVec((p1[0] - pPrev[0]) * 0.14, (p1[1] - pPrev[1]) * 0.14, cap);
    const [t1x, t1y] = clampVec((pNext[0] - p0[0]) * 0.14, (pNext[1] - p0[1]) * 0.14, cap);
    smoothPath += `C${f1(p0[0] + t0x)},${f1(p0[1] + t0y)} ${f1(p1[0] - t1x)},${f1(p1[1] - t1y)} ${f1(p1[0])},${f1(p1[1])}`;
  }
  smoothPath += "Z";

  const activeSpokes = pts.map(([x, y]) => (
    `<line x1="${f1(cx)}" y1="${f1(cy)}" x2="${f1(x)}" y2="${f1(y)}" stroke="${stroke}" stroke-opacity="0.22" stroke-width="1.15"/>`
  )).join("");

  const nodes = pts.map(([x, y]) => (
    `<circle cx="${f1(x)}" cy="${f1(y)}" r="6" fill="${stroke}" fill-opacity="0.16"/>`
    + `<circle cx="${f1(x)}" cy="${f1(y)}" r="3.5" fill="#FFFFFF" stroke="${stroke}" stroke-width="2.2"/>`
  )).join("");

  const centerR = Math.max(20, Math.min(28, Math.round(maxR * 0.28)));
  const centerHub = `<circle cx="${f1(cx)}" cy="${f1(cy)}" r="${centerR}" fill="#FFFFFF" fill-opacity="0.94" stroke="${ringTint}" stroke-width="1.6"/>`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">`
    + `<defs><radialGradient id="sfg" cx="50%" cy="50%" r="54%">`
    + `<stop offset="0%" stop-color="${fillStart}" stop-opacity="0.34"/>`
    + `<stop offset="100%" stop-color="${fillEnd}" stop-opacity="0.15"/>`
    + `</radialGradient></defs>`
    + rings
    + spokes
    + `<path d="${smoothPath}" fill="url(#sfg)" stroke="${stroke}" stroke-width="2.4" stroke-linejoin="round"/>`
    + activeSpokes
    + nodes
    + centerHub
    + "</svg>";
  return toDataUri(svg);
}

/**
 * 9. 息记同款 12 个月派息热度柱状分布图 (monthDensitySvg)
 * 直观呈现全年各月除息密集度，当前选中月份高亮为品牌蓝。
 */
function monthDensitySvg(counts12, { width = 360, height = 84, activeMonth = 0 } = {}) {
  const counts = Array.from({ length: 12 }, (_, i) => Math.max(0, Number(counts12 && counts12[i]) || 0));
  const maxC = Math.max(1, ...counts);
  const padX = 0;
  const padTop = 8;
  const padBottom = 6;
  const plotW = width - padX * 2;
  const plotH = height - padTop - padBottom;
  const slotW = plotW / 12;
  const barW = Math.min(18, slotW * 0.58);

  const bars = counts.map((c, idx) => {
    const m = idx + 1;
    const isSel = m === Number(activeMonth);
    const x = padX + slotW * idx + (slotW - barW) / 2;
    const track = `<rect x="${f1(x)}" y="${padTop}" width="${f1(barW)}" height="${f1(plotH)}" rx="3.5" fill="#f1f4f9"/>`;
    if (c <= 0) return track;
    const h = Math.max(10, (c / maxC) * plotH);
    const y = padTop + plotH - h;
    const fill = isSel ? "#133A63" : (c >= 4 ? "#C89B5E" : "#3B6E9C");
    return track + `<rect x="${f1(x)}" y="${f1(y)}" width="${f1(barW)}" height="${f1(h)}" rx="3.5" fill="${fill}"/>`;
  }).join("");

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">`
    + `<line x1="${padX}" y1="${padTop + plotH}" x2="${width - padX}" y2="${padTop + plotH}" stroke="#e2e8f0" stroke-width="1"/>`
    + bars
    + "</svg>";
  return toDataUri(svg);
}

/**
 * 9b. 深海蓝私行现金流主卡与沙盘通用 12 个月收息节奏微柱图 (miniMonthBarsSvg)
 * 紧凑呈现全年 1-12 月派息分布，有派息月份以香槟金高亮，空月以柔和底轨示意。
 */
function miniMonthBarsSvg(monthCounts, {
  width = 216,
  height = 60,
  activeColor = "#E0B879",
  peakColor = "#F3D39B",
  emptyColor = "#ffffff",
  emptyOpacity = "0.18",
  baselineColor = "#ffffff",
  baselineOpacity = "0.16",
} = {}) {
  const counts = Array.from({ length: 12 }, (_, i) => Math.max(0, Number(monthCounts && monthCounts[i]) || 0));
  const maxC = Math.max(1, ...counts);
  const padX = 2;
  const padTop = 6;
  const padBottom = 6;
  const plotW = width - padX * 2;
  const plotH = Math.max(16, height - padTop - padBottom);
  const slotW = plotW / 12;
  const barW = Math.max(6, Math.min(12, slotW * 0.56));

  const bars = counts.map((c, idx) => {
    const x = padX + slotW * idx + (slotW - barW) / 2;
    if (c <= 0) {
      const eh = 5;
      const ey = padTop + plotH - eh;
      return `<rect x="${f1(x)}" y="${f1(ey)}" width="${f1(barW)}" height="${eh}" rx="2.5" fill="${emptyColor}" fill-opacity="${emptyOpacity}"/>`;
    }
    const h = Math.max(10, (c / maxC) * plotH);
    const y = padTop + plotH - h;
    const fill = c >= maxC && maxC >= 2 ? peakColor : activeColor;
    return `<rect x="${f1(x)}" y="${f1(y)}" width="${f1(barW)}" height="${f1(h)}" rx="2.5" fill="${fill}"/>`;
  }).join("");

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">`
    + `<line x1="${padX}" y1="${padTop + plotH}" x2="${width - padX}" y2="${padTop + plotH}" stroke="${baselineColor}" stroke-opacity="${baselineOpacity}" stroke-width="1"/>`
    + bars
    + "</svg>";
  return toDataUri(svg);
}

/**
 * 10. 同起点收益率双曲线叠加走势对比图 (dualLineSvg)
 * 对标富途牛牛、东方财富、IBKR「个股 vs 基准指数/ETF」同起点累计涨跌幅叠加曲线图。
 */
function dualLineSvg(seriesA, seriesB, { width = 340, height = 136, colorA = "#133A63", colorB = "#C89B5E" } = {}) {
  const rawA = (Array.isArray(seriesA) ? seriesA : []).map(Number).filter((v) => Number.isFinite(v) && v > 0);
  const rawB = (Array.isArray(seriesB) ? seriesB : []).map(Number).filter((v) => Number.isFinite(v) && v > 0);
  const len = Math.min(rawA.length, rawB.length);
  if (len < 6) return "";
  const subA = rawA.slice(-len);
  const subB = rawB.slice(-len);
  const baseA = subA[0];
  const baseB = subB[0];
  if (!(baseA > 0 && baseB > 0)) return "";

  const pctA = subA.map((v) => ((v - baseA) / baseA) * 100);
  const pctB = subB.map((v) => ((v - baseB) / baseB) * 100);
  const all = [...pctA, ...pctB, 0];
  const lo = Math.min(...all);
  const hi = Math.max(...all);
  const span = Math.max(hi - lo, 0.5);

  const padX = 10;
  const padTop = 12;
  const padBottom = 12;
  const plotW = width - padX * 2;
  const plotH = height - padTop - padBottom;
  const stepX = plotW / (len - 1);
  const yAt = (v) => padTop + (1 - (v - lo) / span) * plotH;

  const sampleDual = (arr) => sampleSvgPoints(arr, 48);
  const sPctA = sampleDual(pctA);
  const sPctB = sampleDual(pctB);
  const sStepX = plotW / (sPctA.length - 1);
  const buildPath = (arr) => {
    const pts = arr.map((v, i) => [Math.round(padX + i * sStepX), Math.round(yAt(v) * 2) / 2]);
    let d = `M${pts[0][0]},${pts[0][1]}`;
    for (let i = 1; i < pts.length; i += 1) {
      d += `L${pts[i][0]},${pts[i][1]}`;
    }
    const end = pts[pts.length - 1];
    return { d, pts, end };
  };

  const pathA = buildPath(sPctA);
  const pathB = buildPath(sPctB);
  const yZero = yAt(0);
  const areaA = `${pathA.d}V${height}H${pathA.pts[0][0]}Z`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">`
    + `<defs><linearGradient id="dlf" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${colorA}" stop-opacity="0.16"/><stop offset="0.85" stop-color="${colorA}" stop-opacity="0.02"/><stop offset="1" stop-color="${colorA}" stop-opacity="0"/></linearGradient></defs>`
    + `<line x1="${padX}" y1="${f1(yZero)}" x2="${width - padX}" y2="${f1(yZero)}" stroke="#cbd5e1" stroke-width="1.1" stroke-dasharray="4 3"/>`
    + `<path d="${areaA}" fill="url(#dlf)"/>`
    + `<path d="${pathB.d}" fill="none" stroke="${colorB}" stroke-width="2" stroke-dasharray="4 2.5" stroke-linejoin="round" stroke-linecap="round"/>`
    + `<path d="${pathA.d}" fill="none" stroke="${colorA}" stroke-width="2.8" stroke-linejoin="round" stroke-linecap="round"/>`
    + `<circle cx="${f1(pathB.end[0])}" cy="${f1(pathB.end[1])}" r="3.2" fill="${colorB}"/>`
    + `<circle cx="${f1(pathA.end[0])}" cy="${f1(pathA.end[1])}" r="7.5" fill="${colorA}" fill-opacity="0.16"/>`
    + `<circle cx="${f1(pathA.end[0])}" cy="${f1(pathA.end[1])}" r="4" fill="${colorA}"/>`
    + "</svg>";
  return toDataUri(svg);
}

function brandCrestSvg() {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40" width="40" height="40">`
    + `<defs><linearGradient id="bc" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#19487A"/><stop offset="1" stop-color="#091D36"/></linearGradient></defs>`
    + `<rect x="1" y="1" width="38" height="38" rx="11" fill="url(#bc)" stroke="#E2BE84" stroke-opacity="0.58" stroke-width="1.3"/>`
    + `<circle cx="27.2" cy="12.8" r="4.2" fill="#E9C58B" fill-opacity="0.92"/>`
    + `<path d="M5.8 29.2L16.4 11.4L23.2 21.8L28.2 15.6L34.4 29.2Z" fill="#FFFFFF" fill-opacity="0.96"/>`
    + `<path d="M16.4 11.4L20.1 29.2H5.8Z" fill="#DCE8F5" fill-opacity="0.32"/>`
    + `<path d="M7.2 31.8C13.8 30.1 20.6 32.8 32.8 30.8" fill="none" stroke="#E8C387" stroke-width="2.1" stroke-linecap="round"/>`
    + `</svg>`;
  return toDataUri(svg);
}

function homeHeroArtSvg() {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 380 156" width="380" height="156" preserveAspectRatio="none">`
    + `<defs>`
    + `<radialGradient id="hg" cx="0.8" cy="0.68" r="0.44"><stop offset="0" stop-color="#F6DFB7" stop-opacity="0.24"/><stop offset="0.55" stop-color="#6BA3D6" stop-opacity="0.1"/><stop offset="1" stop-color="#133A63" stop-opacity="0"/></radialGradient>`
    + `<linearGradient id="hw1" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#1E5285" stop-opacity="0.12"/><stop offset="0.6" stop-color="#2D6BA3" stop-opacity="0.34"/><stop offset="1" stop-color="#17426D" stop-opacity="0.48"/></linearGradient>`
    + `</defs>`
    + `<rect width="380" height="156" fill="url(#hg)"/>`
    + `<line x1="178" y1="102" x2="368" y2="102" stroke="#F0D7AE" stroke-opacity="0.22" stroke-width="1"/>`
    + `<path d="M0 116C68 102 134 124 208 108C274 96 328 106 380 98V156H0Z" fill="url(#hw1)"/>`
    + `<path d="M0 130C78 118 154 136 236 122C298 110 342 120 380 114V156H0Z" fill="#0B223B" fill-opacity="0.38"/>`
    + `<path d="M196 112C248 102 302 104 360 108" fill="none" stroke="#F5DEC0" stroke-opacity="0.22" stroke-width="1.2"/>`
    + `<polygon points="334,58 334,96 350,96" fill="#FAF2E4" fill-opacity="0.32"/>`
    + `<polygon points="331,66 331,96 320,96" fill="#E6C594" fill-opacity="0.26"/>`
    + `<path d="M317 98H353L348 103H322Z" fill="#091D34" fill-opacity="0.52"/>`
    + `<line x1="324" y1="107" x2="346" y2="107" stroke="#F5DEC0" stroke-opacity="0.28" stroke-width="1.2" stroke-linecap="round"/>`
    + `</svg>`;
  return toDataUri(svg);
}

function hkHeroSkylineSvg() {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 380 150" width="380" height="150" preserveAspectRatio="none">`
    + `<defs>`
    + `<radialGradient id="sg" cx="0.76" cy="0.58" r="0.48"><stop offset="0" stop-color="#F2D5A7" stop-opacity="0.22"/><stop offset="0.6" stop-color="#4A86BE" stop-opacity="0.12"/><stop offset="1" stop-color="#0F2D4E" stop-opacity="0"/></radialGradient>`
    + `</defs>`
    + `<rect width="380" height="150" fill="url(#sg)"/>`
    + `<g fill="#4D88C0" fill-opacity="0.24">`
    + `<rect x="206" y="64" width="14" height="44" rx="1"/>`
    + `<rect x="224" y="52" width="16" height="56" rx="1"/>`
    + `<polygon points="248,34 262,48 262,108 248,108"/>`
    + `<rect x="268" y="58" width="15" height="50" rx="1"/>`
    + `<rect x="290" y="24" width="18" height="84" rx="1.5"/>`
    + `<rect x="297" y="14" width="4" height="12" rx="1"/>`
    + `<rect x="314" y="46" width="16" height="62" rx="1"/>`
    + `<rect x="335" y="56" width="14" height="52" rx="1"/>`
    + `<rect x="353" y="68" width="13" height="40" rx="1"/>`
    + `</g>`
    + `<path d="M248 48L262 66L248 84L262 102" fill="none" stroke="#F4D9AE" stroke-opacity="0.24" stroke-width="1"/>`
    + `<line x1="182" y1="108" x2="374" y2="108" stroke="#F4D9AE" stroke-opacity="0.28" stroke-width="1.1"/>`
    + `<path d="M0 122C74 112 152 130 238 118C304 108 346 116 380 112V150H0Z" fill="#0A2139" fill-opacity="0.42"/>`
    + `<line x1="286" y1="115" x2="314" y2="115" stroke="#F4D9AE" stroke-opacity="0.28" stroke-width="1.3" stroke-linecap="round"/>`
    + `<line x1="244" y1="120" x2="268" y2="120" stroke="#F4D9AE" stroke-opacity="0.2" stroke-width="1.1" stroke-linecap="round"/>`
    + `</svg>`;
  return toDataUri(svg);
}

function marketAreaSvg(values, { width = 640, height = 180, tone = "up" } = {}) {
  const raw = (Array.isArray(values) ? values : []).map(Number).filter(Number.isFinite);
  if (raw.length < 2) return "";
  const series = sampleSvgPoints(raw, 56);
  const low = Math.min(...series);
  const high = Math.max(...series);
  const span = Math.max(high - low, 1e-6);
  const padX = 6;
  const padTop = 12;
  const padBottom = 10;
  const plotH = height - padTop - padBottom;
  const stepX = (width - padX * 2) / (series.length - 1);
  const pts = series.map((v, i) => [Math.round(padX + i * stepX), Math.round((padTop + (1 - (v - low) / span) * plotH) * 2) / 2]);
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 1; i < pts.length; i += 1) {
    d += `L${pts[i][0]},${pts[i][1]}`;
  }
  const end = pts[pts.length - 1];
  const area = `${d}V${height}H${pts[0][0]}Z`;

  let stroke = "#D84A3A";
  let stopTop = "#E85B4B";
  let topOp = "0.24";
  let gridStroke = "#F1E8E6";
  let gridOpacity = "";
  if (tone === "down") {
    stroke = "#1D8A5B";
    stopTop = "#24A16C";
    topOp = "0.22";
    gridStroke = "#E6F2EC";
  } else if (tone === "navyGold") {
    stroke = "#DFB778";
    stopTop = "#E5BE82";
    topOp = "0.30";
    gridStroke = "#ffffff";
    gridOpacity = "0.08";
  } else if (tone === "navy") {
    stroke = "#133A63";
    stopTop = "#1E5285";
    topOp = "0.20";
    gridStroke = "#EAEFF5";
  }

  const g1 = f1(padTop + plotH * 0.35);
  const g2 = f1(padTop + plotH * 0.72);
  const gridOpAttr = gridOpacity ? ` stroke-opacity="${gridOpacity}"` : "";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">`
    + `<defs><linearGradient id="ma" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${stopTop}" stop-opacity="${topOp}"/><stop offset="0.88" stop-color="${stopTop}" stop-opacity="0.03"/><stop offset="1" stop-color="${stopTop}" stop-opacity="0"/></linearGradient></defs>`
    + `<line x1="${padX}" y1="${g1}" x2="${width - padX}" y2="${g1}" stroke="${gridStroke}"${gridOpAttr} stroke-width="1"/>`
    + `<line x1="${padX}" y1="${g2}" x2="${width - padX}" y2="${g2}" stroke="${gridStroke}"${gridOpAttr} stroke-width="1"/>`
    + `<path d="${area}" fill="url(#ma)"/>`
    + `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="2.8" stroke-linejoin="round" stroke-linecap="round"/>`
    + `<circle cx="${f1(end[0])}" cy="${f1(end[1])}" r="4.2" fill="${stroke}"/>`
    + `</svg>`;
  return toDataUri(svg);
}

function flowBarsSvg(bars, { width = 280, height = 96 } = {}) {
  const list = (Array.isArray(bars) ? bars : []).slice(-8);
  if (!list.length) return "";
  const maxAbs = Math.max(0.4, ...list.map((b) => Math.abs(Number(b.pct) || 0.2)));
  const padX = 6;
  const padY = 8;
  const plotW = width - padX * 2;
  const plotH = height - padY * 2;
  const slotW = plotW / list.length;
  const barW = Math.min(20, slotW * 0.62);
  const rects = list.map((b, idx) => {
    const val = Number(b.pct) || 0;
    const h = Math.max(14, (Math.abs(val) / maxAbs) * plotH);
    const x = padX + idx * slotW + (slotW - barW) / 2;
    const y = height - padY - h;
    const fill = val >= 0 ? "#DF4B3B" : "#229A68";
    return `<rect x="${f1(x)}" y="${f1(y)}" width="${f1(barW)}" height="${f1(h)}" rx="4" fill="${fill}"/>`;
  }).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">${rects}</svg>`;
  return toDataUri(svg);
}

/**
 * 11. 富途 / TradingView 同款高清矢量 K 线蜡烛图 + MA5/MA20 双均线 + 量能副图 (klineSvg)
 * 支持真实日K (daily) 与自动右锚聚合周K (aggregateWeeklyKlines)：
 * - 阳线（收盘>=开盘）：中国红空心微底蜡烛 (#D9483B)，清晰轻盈不糊成红块；
 * - 阴线（收盘<开盘）：松石翠绿实心蜡烛 (#198F5E)；
 * - 均线在裁剪窗口前基于完整序列预计算，左侧起点零断档（MA5 香槟金 #C89B5E · MA20 深海蓝 #133A63）；
 * - 带有量能数据时底部 20% 同步渲染红绿量能柱，无量能时主图自动占满全高。
 */
function normalizeKlineBars(rawBars) {
  const out = [];
  for (const b of Array.isArray(rawBars) ? rawBars : []) {
    if (!b) continue;
    const o = Number(Array.isArray(b) ? b[0] : b.open);
    const h = Number(Array.isArray(b) ? b[1] : b.high);
    const l = Number(Array.isArray(b) ? b[2] : b.low);
    const c = Number(Array.isArray(b) ? b[3] : b.close);
    const v = Number(Array.isArray(b) ? b[4] : b.volume) || 0;
    if (!Number.isFinite(c) || c <= 0) continue;
    const open = Number.isFinite(o) && o > 0 ? o : c;
    const high = Math.max(open, c, Number.isFinite(h) && h > 0 ? h : c);
    const low = Math.min(open, c, Number.isFinite(l) && l > 0 ? l : c);
    out.push([open, high, low, c, Math.max(0, v)]);
  }
  return out;
}

function aggregateWeeklyKlines(rawDailyBars, daysPerWeek = 5) {
  const daily = normalizeKlineBars(rawDailyBars);
  if (daily.length < 4) return [];
  const step = Math.max(3, Number(daysPerWeek) || 5);
  const weeks = [];
  for (let end = daily.length; end > 0; end -= step) {
    const start = Math.max(0, end - step);
    const chunk = daily.slice(start, end);
    if (!chunk.length) continue;
    const o = chunk[0][0];
    const c = chunk[chunk.length - 1][3];
    let h = -Infinity;
    let l = Infinity;
    let vSum = 0;
    for (const bar of chunk) {
      if (bar[1] > h) h = bar[1];
      if (bar[2] < l) l = bar[2];
      vSum += bar[4] || 0;
    }
    weeks.push([o, h, l, c, Math.round(vSum / chunk.length)]);
  }
  weeks.reverse();
  const maxV = Math.max(0, ...weeks.map((w) => w[4]));
  if (maxV > 0) {
    for (const w of weeks) {
      w[4] = w[4] > 0 ? Math.max(4, Math.round((w[4] / maxV) * 100)) : 0;
    }
  }
  return weeks;
}

function stepTradingDateBack(isoDay, tradeSteps) {
  const m = String(isoDay || "").match(/(\d{4}-\d{2}-\d{2})/);
  if (!m) return "";
  let ts = Date.parse(`${m[1]}T00:00:00Z`);
  if (!Number.isFinite(ts)) return "";
  let rem = Math.max(0, Math.round(tradeSteps));
  const dayMs = 86400000;
  while (rem > 0) {
    ts -= dayMs;
    const wd = new Date(ts).getUTCDay();
    if (wd !== 0 && wd !== 6) rem -= 1;
  }
  return new Date(ts).toISOString().slice(5, 10);
}

const KLINE_PAD_LEFT = 10;
const KLINE_PAD_RIGHT = 76;

function buildKlineInteractive(rawBars, {
  width = 640,
  maxBars = 42,
  endDate = "",
  isWeekly = false,
  buyPrice = null,
  sellPrice = null,
  prefix = "",
  digits = null,
  formatPrice = null,
  padRight = KLINE_PAD_RIGHT,
} = {}) {
  const all = normalizeKlineBars(rawBars);
  if (all.length < 3) return null;
  const fmtPrice = typeof formatPrice === "function"
    ? formatPrice
    : (v) => {
        const n = Number(v);
        if (!Number.isFinite(n)) return "—";
        if (digits != null && Number.isFinite(Number(digits))) {
          const d = Number(digits);
          return prefix
            ? `${prefix}${n.toFixed(d)}`
            : (d === 0 ? Math.round(n).toLocaleString("en-US") : n.toFixed(d));
        }
        return `${prefix}${Math.round(n * 100) / 100}`;
      };

  const fullMa5 = all.map((_, idx) => {
    const w = Math.min(5, idx + 1);
    let s = 0;
    for (let j = idx - w + 1; j <= idx; j += 1) s += all[j][3];
    return s / w;
  });
  const fullMa20 = all.map((_, idx) => {
    const w = Math.min(20, idx + 1);
    let s = 0;
    for (let j = idx - w + 1; j <= idx; j += 1) s += all[j][3];
    return s / w;
  });

  const startIdx = Math.max(0, all.length - maxBars);
  const bars = all.slice(startIdx);
  const ma5 = fullMa5.slice(startIdx);
  const ma20 = fullMa20.slice(startIdx);

  let lo = Infinity;
  let hi = -Infinity;
  bars.forEach((b, i) => {
    if (b[1] > hi) hi = b[1];
    if (b[2] < lo) lo = b[2];
    if (ma5[i] > hi) hi = ma5[i];
    if (ma5[i] < lo) lo = ma5[i];
    if (ma20[i] > hi) hi = ma20[i];
    if (ma20[i] < lo) lo = ma20[i];
  });
  const buy = Number.isFinite(Number(buyPrice)) && Number(buyPrice) > 0 ? Number(buyPrice) : null;
  const sell = Number.isFinite(Number(sellPrice)) && Number(sellPrice) > 0 ? Number(sellPrice) : null;
  if (buy !== null) { lo = Math.min(lo, buy); hi = Math.max(hi, buy); }
  if (sell !== null) { lo = Math.min(lo, sell); hi = Math.max(sell, hi); }
  if (!Number.isFinite(hi) || !Number.isFinite(lo)) return null;

  const yTicks = [
    fmtPrice(hi),
    fmtPrice((hi + lo) / 2),
    fmtPrice(lo),
  ];

  let inferredEnd = endDate;
  if (!inferredEnd && Array.isArray(rawBars) && rawBars.length) {
    const lastRaw = rawBars[rawBars.length - 1];
    if (lastRaw && typeof lastRaw === "object") {
      inferredEnd = Array.isArray(lastRaw) ? (lastRaw[5] || "") : (lastRaw.date || lastRaw.time || lastRaw.asOf || "");
    }
  }
  const cleanEndMatch = String(inferredEnd || "").match(/(\d{4}-\d{2}-\d{2})/);
  const baseIso = cleanEndMatch ? cleanEndMatch[1] : "";
  const vbW = Number(width) > 100 ? Number(width) : 640;
  const padL = KLINE_PAD_LEFT;
  const padR = Number.isFinite(Number(padRight)) && Number(padRight) >= 10 ? Number(padRight) : KLINE_PAD_RIGHT;
  const plotW = Math.max(120, vbW - padL - padR);
  const slotW = plotW / bars.length;

  const points = bars.map((b, i) => {
    const [o, h, l, c] = b;
    const prevClose = (startIdx + i > 0) ? all[startIdx + i - 1][3] : o;
    const chgPct = prevClose > 0 ? ((c - prevClose) / prevClose) * 100 : 0;
    const stepsBack = (bars.length - 1 - i) * (isWeekly ? 5 : 1);
    const dateText = baseIso
      ? stepTradingDateBack(baseIso, stepsBack)
      : (isWeekly ? `近${bars.length - i}周` : `近${bars.length - i}日`);
    const xPct = Number((((padL + slotW * (i + 0.5)) / vbW) * 100).toFixed(1));
    return {
      idx: i,
      index: i,
      xPct,
      dateText: stepsBack === 0 && baseIso ? baseIso.slice(5, 10) : dateText,
      openText: fmtPrice(o),
      highText: fmtPrice(h),
      lowText: fmtPrice(l),
      closeText: fmtPrice(c),
      chgText: `${chgPct >= 0 ? "+" : ""}${chgPct.toFixed(2)}%`,
      tone: c > o || chgPct > 0.02 ? "up" : (c < o || chgPct < -0.02 ? "down" : "flat"),
    };
  });

  const startLabel = points[0] ? points[0].dateText : "";
  const endLabel = points[points.length - 1] ? points[points.length - 1].dateText : "";
  return {
    axis: {
      yTicks,
      startDate: startLabel,
      endDate: endLabel,
    },
    yTicks,
    startDate: startLabel,
    endDate: endLabel,
    points,
  };
}

function pickKlinePoint(points, touchX, rectLeft = 16, rectWidth = 310) {
  if (!Array.isArray(points) || !points.length || !Number.isFinite(Number(touchX))) return null;
  const w = Number(rectWidth) > 40 ? Number(rectWidth) : 310;
  const left = Number.isFinite(Number(rectLeft)) ? Number(rectLeft) : 16;
  const plotStart = left + (w * KLINE_PAD_LEFT) / 640;
  const plotSpan = Math.max(20, (w * (640 - KLINE_PAD_LEFT - KLINE_PAD_RIGHT)) / 640);
  const ratio = Math.max(0, Math.min(0.9999, (Number(touchX) - plotStart) / plotSpan));
  const idx = Math.max(0, Math.min(points.length - 1, Math.floor(ratio * points.length)));
  const pt = points[idx];
  return pt ? { active: true, ...pt } : null;
}

function computeKlineMeta(rawBars, maxBars = 40) {
  const all = normalizeKlineBars(rawBars);
  if (all.length < 3) return null;
  const maAt = (idx, win) => {
    if (idx + 1 < win) return null;
    let sum = 0;
    for (let j = idx - win + 1; j <= idx; j += 1) sum += all[j][3];
    return sum / win;
  };
  const lastIdx = all.length - 1;
  const slice = all.slice(-maxBars);
  let high = -Infinity;
  let low = Infinity;
  for (const b of slice) {
    if (b[1] > high) high = b[1];
    if (b[2] < low) low = b[2];
  }
  return {
    count: slice.length,
    ma5: maAt(lastIdx, 5),
    ma20: maAt(lastIdx, Math.min(20, all.length)),
    high,
    low,
    lastClose: all[lastIdx][3],
  };
}

function klineSvg(rawBars, {
  width = 640,
  height = 208,
  maxBars = 40,
  buyPrice = null,
  sellPrice = null,
  padRight = KLINE_PAD_RIGHT,
} = {}) {
  const all = normalizeKlineBars(rawBars);
  if (all.length < 3) return "";

  const fullMa5 = all.map((_, idx) => {
    const w = Math.min(5, idx + 1);
    let s = 0;
    for (let j = idx - w + 1; j <= idx; j += 1) s += all[j][3];
    return s / w;
  });
  const fullMa20 = all.map((_, idx) => {
    const w = Math.min(20, idx + 1);
    let s = 0;
    for (let j = idx - w + 1; j <= idx; j += 1) s += all[j][3];
    return s / w;
  });

  const startIdx = Math.max(0, all.length - maxBars);
  const bars = all.slice(startIdx);
  const ma5 = fullMa5.slice(startIdx);
  const ma20 = fullMa20.slice(startIdx);

  const buy = Number.isFinite(Number(buyPrice)) && Number(buyPrice) > 0 ? Number(buyPrice) : null;
  const sell = Number.isFinite(Number(sellPrice)) && Number(sellPrice) > 0 ? Number(sellPrice) : null;

  let lo = Infinity;
  let hi = -Infinity;
  let hiIdx = 0;
  let loIdx = 0;
  bars.forEach((b, i) => {
    if (b[1] > hi) { hi = b[1]; hiIdx = i; }
    if (b[2] < lo) { lo = b[2]; loIdx = i; }
    if (ma5[i] > hi) hi = ma5[i];
    if (ma5[i] < lo) lo = ma5[i];
    if (ma20[i] > hi) hi = ma20[i];
    if (ma20[i] < lo) lo = ma20[i];
  });
  if (buy !== null) {
    lo = Math.min(lo, buy);
    hi = Math.max(hi, buy);
  }
  if (sell !== null) {
    lo = Math.min(lo, sell);
    hi = Math.max(hi, sell);
  }
  const span = Math.max(hi - lo, 1e-6);

  const hasRealVol = bars.some((b) => b[4] > 0);
  const effectiveVols = hasRealVol
    ? bars.map((b) => b[4])
    : bars.map((b) => Math.max(0.0002, (b[1] - b[2]) / Math.max(b[0], 1e-6)));
  const hasVol = effectiveVols.some((v) => v > 0);
  const padLeft = KLINE_PAD_LEFT;
  const padR = Number.isFinite(Number(padRight)) && Number(padRight) >= 10 ? Number(padRight) : KLINE_PAD_RIGHT;
  const rightEdge = width - padR;
  const padTop = 12;
  const priceBottom = hasVol ? Math.round(height * 0.75) : (height - 10);
  const priceH = Math.max(60, priceBottom - padTop);
  const volTop = priceBottom + 8;
  const volBottom = height - 6;
  const volH = Math.max(18, volBottom - volTop);
  const plotW = Math.max(120, rightEdge - padLeft);
  const slotW = plotW / bars.length;
  const bodyW = Math.max(3.2, Math.min(18, slotW * 0.64));
  const yAt = (v) => padTop + (1 - (v - lo) / span) * priceH;

  const gridD = [0.25, 0.5, 0.75].map((r) => `M${padLeft} ${f1(padTop + priceH * r)}H${rightEdge}`).join("");
  const grid = `<path d="${gridD}" stroke="#EAEFF5" stroke-width="1" fill="none"/>`;

  let refLines = "";
  if (buy !== null && sell !== null && sell > buy) {
    const yS = yAt(sell);
    const yB = yAt(buy);
    refLines += `<rect x="${padLeft}" y="${f1(yS)}" width="${plotW}" height="${f1(Math.max(2, yB - yS))}" fill="#C89B5E" fill-opacity="0.06" rx="2"/>`;
  }
  if (buy !== null) {
    const yB = f1(yAt(buy));
    refLines += `<line x1="${padLeft}" y1="${yB}" x2="${rightEdge}" y2="${yB}" stroke="#198F5E" stroke-width="1.2" stroke-dasharray="4 3" stroke-opacity="0.72"/>`;
  }
  if (sell !== null) {
    const yS = f1(yAt(sell));
    refLines += `<line x1="${padLeft}" y1="${yS}" x2="${rightEdge}" y2="${yS}" stroke="#B88644" stroke-width="1.2" stroke-dasharray="4 3" stroke-opacity="0.75"/>`;
  }

  const maxVol = hasVol ? Math.max(1e-6, ...effectiveVols) : 1;
  const bw = f1(bodyW);
  let upWicksD = "";
  let downWicksD = "";
  let upHollowD = "";
  let upFlatD = "";
  let downBodyD = "";
  let upVolD = "";
  let downVolD = "";
  bars.forEach((b, i) => {
    const [o, h, l, c] = b;
    const v = effectiveVols[i];
    const isUp = c >= o;
    const cx = f1(padLeft + slotW * (i + 0.5));
    const xL = f1(padLeft + slotW * (i + 0.5) - bodyW / 2);
    const yH = f1(yAt(h));
    const yL = f1(yAt(l));
    const yO = yAt(o);
    const yC = yAt(c);
    const topY = f1(Math.min(yO, yC));
    const bodyH = Math.max(1.8, Math.abs(yC - yO));
    const bh = f1(bodyH);
    const rectCmd = `M${xL} ${topY}h${bw}v${bh}h-${bw}Z`;
    if (isUp) {
      upWicksD += `M${cx} ${yH}V${yL}`;
      if (bodyH >= 3.2) upHollowD += rectCmd;
      else upFlatD += rectCmd;
    } else {
      downWicksD += `M${cx} ${yH}V${yL}`;
      downBodyD += rectCmd;
    }
    if (hasVol && v > 0) {
      const vhNum = Math.max(2.5, (v / maxVol) * volH);
      const vy = f1(volBottom - vhNum);
      const vh = f1(vhNum);
      const vCmd = `M${xL} ${vy}h${bw}v${vh}h-${bw}Z`;
      if (isUp) upVolD += vCmd;
      else downVolD += vCmd;
    }
  });
  const volRects = (upVolD ? `<path d="${upVolD}" fill="#D9483B" fill-opacity="0.68"/>` : "")
    + (downVolD ? `<path d="${downVolD}" fill="#198F5E" fill-opacity="0.74"/>` : "");
  const candles = (upWicksD ? `<path d="${upWicksD}" stroke="#D9483B" stroke-width="1.4" stroke-linecap="round" fill="none"/>` : "")
    + (downWicksD ? `<path d="${downWicksD}" stroke="#198F5E" stroke-width="1.4" stroke-linecap="round" fill="none"/>` : "")
    + (upHollowD ? `<path d="${upHollowD}" fill="#FFF7F5" stroke="#D9483B" stroke-width="1.5" stroke-linejoin="round"/>` : "")
    + (upFlatD ? `<path d="${upFlatD}" fill="#D9483B"/>` : "")
    + (downBodyD ? `<path d="${downBodyD}" fill="#198F5E"/>` : "");

  const buildMaPath = (arr) => {
    let d = "";
    arr.forEach((val, i) => {
      const cx = f1(padLeft + slotW * (i + 0.5));
      const cy = f1(yAt(val));
      d += i === 0 ? `M${cx},${cy}` : `L${cx},${cy}`;
    });
    return d;
  };
  const ma20Path = `<path d="${buildMaPath(ma20)}" fill="none" stroke="#133A63" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round" stroke-opacity="0.88"/>`;
  const ma5Path = `<path d="${buildMaPath(ma5)}" fill="none" stroke="#C89B5E" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/>`;

  const hiX = f1(padLeft + slotW * (hiIdx + 0.5));
  const hiY = f1(yAt(bars[hiIdx][1]));
  const loX = f1(padLeft + slotW * (loIdx + 0.5));
  const loY = f1(yAt(bars[loIdx][2]));
  const pins = `<circle cx="${hiX}" cy="${hiY}" r="3.2" fill="#FFFFFF" stroke="#D9483B" stroke-width="1.8"/>`
    + `<circle cx="${loX}" cy="${loY}" r="3.2" fill="#FFFFFF" stroke="#133A63" stroke-width="1.8"/>`;

  const volSep = hasVol
    ? `<line x1="${padLeft}" y1="${priceBottom + 4}" x2="${rightEdge}" y2="${priceBottom + 4}" stroke="#E5EAF1" stroke-width="1"/>`
    : "";

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">`
    + grid + refLines + volSep + volRects + candles + ma20Path + ma5Path + pins
    + "</svg>";
  return toDataUri(svg);
}

/**
 * 零轴上下双向对比柱图（如七巨头距200日年线偏离度：上方偏离年线为金/深海蓝，下方跌破年线为翡翠绿低接观察色）。
 */
function divergingColumnsSvg(values, {
  width = 620,
  height = 126,
  posColor = "#C89B5E",
  negColor = "#198F5E",
} = {}) {
  const nums = (Array.isArray(values) ? values : []).map((v) => (Number.isFinite(Number(v)) ? Number(v) : 0));
  if (!nums.length) return "";
  const maxAbs = Math.max(8, ...nums.map((v) => Math.abs(v)));
  const padX = 16;
  const padY = 12;
  const midY = Math.round(height / 2);
  const halfH = Math.max(20, midY - padY);
  const slotW = (width - padX * 2) / nums.length;
  const barW = Math.max(14, Math.min(34, slotW * 0.44));
  let rects = "";
  nums.forEach((v, idx) => {
    const cx = padX + slotW * (idx + 0.5);
    const x = cx - barW / 2;
    const h = Math.max(3, (Math.min(maxAbs, Math.abs(v)) / maxAbs) * halfH);
    const isNeg = v < 0;
    const y = isNeg ? midY : (midY - h);
    const fill = isNeg ? negColor : posColor;
    rects += `<rect x="${f1(x)}" y="${f1(y)}" width="${f1(barW)}" height="${f1(h)}" rx="4" fill="${fill}" fill-opacity="${Math.abs(v) < 0.4 ? "0.35" : "0.9"}"/>`;
  });
  const topGuide = f1(padY + halfH * 0.35);
  const botGuide = f1(midY + halfH * 0.65);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">`
    + `<line x1="${padX}" y1="${topGuide}" x2="${width - padX}" y2="${topGuide}" stroke="#EEF2F7" stroke-width="1"/>`
    + `<line x1="${padX}" y1="${botGuide}" x2="${width - padX}" y2="${botGuide}" stroke="#EEF2F7" stroke-width="1"/>`
    + `<line x1="${padX}" y1="${midY}" x2="${width - padX}" y2="${midY}" stroke="#94A3B8" stroke-width="1.3" stroke-dasharray="4 3"/>`
    + rects
    + "</svg>";
  return toDataUri(svg);
}

function compoundIllusSvg() {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 92" width="220" height="92">`
    + `<defs><linearGradient id="cb" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3F78B5"/><stop offset="1" stop-color="#83ADD8"/></linearGradient></defs>`
    + `<rect x="18" y="68" width="20" height="18" rx="4" fill="url(#cb)" fill-opacity="0.45"/>`
    + `<rect x="48" y="58" width="20" height="28" rx="4" fill="url(#cb)" fill-opacity="0.58"/>`
    + `<rect x="78" y="45" width="20" height="41" rx="4" fill="url(#cb)" fill-opacity="0.72"/>`
    + `<rect x="108" y="30" width="20" height="56" rx="4" fill="url(#cb)" fill-opacity="0.86"/>`
    + `<rect x="138" y="14" width="22" height="72" rx="4" fill="#1A4D82"/>`
    + `<path d="M16 60C64 54 108 36 154 10" fill="none" stroke="#133A63" stroke-width="3" stroke-linecap="round"/>`
    + `<polyline points="142,8 156,9 153,23" fill="none" stroke="#133A63" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`
    + `</svg>`;
  return toDataUri(svg);
}

function uiMiniIconSvg(kind) {
  if (kind === "bell") {
    return toDataUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="#133A63" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0" stroke="#C89B5E"/></svg>`);
  }
  if (kind === "gear") {
    return toDataUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="#133A63" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3.2" stroke="#C89B5E"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.08a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>`);
  }
  if (kind === "bulb") {
    return toDataUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28" width="28" height="28" fill="none" stroke="#9B6722" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9.5 18.5c-1.8-1.5-3-3.7-3-6.2a7.5 7.5 0 0 1 15 0c0 2.5-1.2 4.7-3 6.2-.8.7-1.3 1.7-1.5 2.8h-6c-.2-1.1-.7-2.1-1.5-2.8z" fill="#F6DFB2" fill-opacity="0.55"/><path d="M11 24.5h6"/></svg>`);
  }
  if (kind === "crown") {
    return toDataUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28" width="28" height="28" fill="none" stroke="#9A6620" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20L6.5 9l6 5 1.5-6 1.5 6 6-5L24 20H4z" fill="#E8BF7E" fill-opacity="0.65"/><path d="M5 23.5h18"/></svg>`);
  }
  return "";
}

/**
 * 纯矢量二维散点图 (scatterSvg)
 * 用于港股历史新股「暗盘 × 首日涨跌」对照，彻底替代原生 <canvas type="2d">，零白屏零重试超时。
 */
function scatterSvg(points, highlightPoint = null, opts = {}) {
  const isHighlightObj = highlightPoint && typeof highlightPoint === "object"
    && Number.isFinite(Number(highlightPoint.x)) && Number.isFinite(Number(highlightPoint.y));
  const resolvedOpts = isHighlightObj ? (opts || {}) : ((highlightPoint && typeof highlightPoint === "object") ? highlightPoint : (opts || {}));
  const width = Number(resolvedOpts.width) > 0 ? Number(resolvedOpts.width) : 340;
  const height = Number(resolvedOpts.height) > 0 ? Number(resolvedOpts.height) : 168;
  const focusColor = resolvedOpts.focusColor || "#133A63";
  const cohortColor = resolvedOpts.cohortColor || "#C89B5E";
  const bgColor = resolvedOpts.bgColor || "#FAFBFD";

  const basePoints = (Array.isArray(points) ? points : [])
    .filter((p) => p && Number.isFinite(Number(p.x)) && Number.isFinite(Number(p.y)))
    .map((p) => ({
      x: Number(p.x),
      y: Number(p.y),
      tone: p.tone || (p.highlight ? "focus" : "cohort"),
    }));
  const allPoints = isHighlightObj
    ? [...basePoints, { x: Number(highlightPoint.x), y: Number(highlightPoint.y), tone: "focus" }]
    : basePoints;
  if (!allPoints.length) return "";

  const padX = 16;
  const padY = 14;
  const plotW = Math.max(40, width - padX * 2);
  const plotH = Math.max(40, height - padY * 2);
  const xs = allPoints.map((p) => p.x);
  const ys = allPoints.map((p) => p.y);
  const xMin = Math.min(0, ...xs);
  const xMax = Math.max(0, ...xs);
  const yMin = Math.min(0, ...ys);
  const yMax = Math.max(0, ...ys);
  const xPad = Math.max(xMax - xMin, 10) * 0.22;
  const yPad = Math.max(yMax - yMin, 10) * 0.22;
  const xLo = xMin - xPad;
  const xHi = xMax + xPad;
  const yLo = yMin - yPad;
  const yHi = yMax + yPad;
  const xAt = (v) => padX + ((v - xLo) / (xHi - xLo)) * plotW;
  const yAt = (v) => padY + (1 - (v - yLo) / (yHi - yLo)) * plotH;

  const zx = xAt(0);
  const zy = yAt(0);
  const zeroLines = (xLo < 0 && xHi > 0
    ? `<line x1="${f1(zx)}" y1="${padY}" x2="${f1(zx)}" y2="${f1(padY + plotH)}" stroke="#CBD5E1" stroke-width="1.2" stroke-dasharray="4 3"/>`
    : "")
    + (yLo < 0 && yHi > 0
      ? `<line x1="${padX}" y1="${f1(zy)}" x2="${f1(padX + plotW)}" y2="${f1(zy)}" stroke="#CBD5E1" stroke-width="1.2" stroke-dasharray="4 3"/>`
      : "");

  const cohortDots = [];
  const focusDots = [];
  for (const pt of allPoints) {
    const cx = f1(xAt(pt.x));
    const cy = f1(yAt(pt.y));
    if (pt.tone === "cohort") {
      cohortDots.push(`<circle cx="${cx}" cy="${cy}" r="5.2" fill="${cohortColor}" fill-opacity="0.22"/><circle cx="${cx}" cy="${cy}" r="3.4" fill="${cohortColor}"/>`);
    } else {
      focusDots.push(`<circle cx="${cx}" cy="${cy}" r="9.5" fill="${focusColor}" fill-opacity="0.16"/><circle cx="${cx}" cy="${cy}" r="5.2" fill="${focusColor}" stroke="#FFFFFF" stroke-width="1.6"/>`);
    }
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">`
    + `<rect x="${padX}" y="${padY}" width="${f1(plotW)}" height="${f1(plotH)}" rx="8" fill="${bgColor}" stroke="#E3E8F0" stroke-width="1"/>`
    + zeroLines
    + cohortDots.join("")
    + focusDots.join("")
    + "</svg>";
  return toDataUri(svg);
}

function meUiIcons() {
  return {
    navHomeOn: toDataUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="48" height="48" fill="none"><path d="M8 22L24 9l16 13v16a2 2 0 0 1-2 2H10a2 2 0 0 1-2-2V22z" fill="#133A63"/><rect x="20" y="27" width="8" height="13" rx="1" fill="#FFFFFF"/></svg>`),
    navHomeOff: toDataUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="48" height="48" fill="none"><path d="M8 22L24 9l16 13v16a2 2 0 0 1-2 2H10a2 2 0 0 1-2-2V22z" stroke="#64748B" stroke-width="3" stroke-linejoin="round"/><path d="M20 40V28h8v12" stroke="#64748B" stroke-width="2.8" stroke-linejoin="round"/></svg>`),
    navMeOff: toDataUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="48" height="48" fill="none"><circle cx="24" cy="16" r="7.5" stroke="#64748B" stroke-width="3"/><path d="M10 39c1.8-6.8 7.2-11 14-11s12.2 4.2 14 11" stroke="#64748B" stroke-width="3" stroke-linecap="round"/></svg>`),
    navMeOn: toDataUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="48" height="48" fill="none"><circle cx="24" cy="16" r="8" fill="#133A63"/><path d="M9.5 39.5c1.8-7.2 7.5-11.5 14.5-11.5s12.7 4.3 14.5 11.5" fill="#133A63"/></svg>`),
    crownEmblem: toDataUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 88 48" width="88" height="48" fill="none"><defs><linearGradient id="cg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#F9DF9F"/><stop offset="55%" stop-color="#E3B15A"/><stop offset="100%" stop-color="#C2882E"/></linearGradient></defs><path d="M16 36l4-19 12 10 12-15 12 15 12-10 4 19H16z" fill="url(#cg)"/><rect x="16" y="39" width="56" height="5" rx="2.5" fill="url(#cg)"/><circle cx="20" cy="14" r="3" fill="#F9DF9F"/><circle cx="44" cy="9" r="3.5" fill="#F9DF9F"/><circle cx="68" cy="14" r="3" fill="#F9DF9F"/></svg>`),
    wheatLeft: toDataUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 48" width="32" height="48" fill="none"><path d="M26 42C14 35 9 23 11 8" stroke="#E5B869" stroke-width="2.2" stroke-linecap="round"/><ellipse cx="10" cy="14" rx="3" ry="6" transform="rotate(-28 10 14)" fill="#F1CA82"/><ellipse cx="12" cy="23" rx="3" ry="6" transform="rotate(-20 12 23)" fill="#E5B869"/><ellipse cx="16" cy="32" rx="3" ry="6" transform="rotate(-12 16 32)" fill="#D6A24C"/><ellipse cx="17" cy="18" rx="2.6" ry="5.5" transform="rotate(24 17 18)" fill="#F1CA82"/><ellipse cx="20" cy="27" rx="2.6" ry="5.5" transform="rotate(30 20 27)" fill="#E5B869"/></svg>`),
    wheatRight: toDataUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 48" width="32" height="48" fill="none"><path d="M6 42C18 35 23 23 21 8" stroke="#E5B869" stroke-width="2.2" stroke-linecap="round"/><ellipse cx="22" cy="14" rx="3" ry="6" transform="rotate(28 22 14)" fill="#F1CA82"/><ellipse cx="20" cy="23" rx="3" ry="6" transform="rotate(20 20 23)" fill="#E5B869"/><ellipse cx="16" cy="32" rx="3" ry="6" transform="rotate(12 16 32)" fill="#D6A24C"/><ellipse cx="15" cy="18" rx="2.6" ry="5.5" transform="rotate(-24 15 18)" fill="#F1CA82"/><ellipse cx="12" cy="27" rx="2.6" ry="5.5" transform="rotate(-30 12 27)" fill="#E5B869"/></svg>`),
    perkRank: toDataUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="48" height="48" fill="none"><rect x="10" y="25" width="6" height="13" rx="1.8" fill="#D49B3E"/><rect x="21" y="17" width="6" height="21" rx="1.8" fill="#D49B3E"/><rect x="32" y="10" width="6" height="28" rx="1.8" fill="#B87E24"/><path d="M8 38.5h32" stroke="#B87E24" stroke-width="2.6" stroke-linecap="round"/></svg>`),
    perkShield: toDataUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="48" height="48" fill="none"><path d="M24 9l13 5v9.5c0 8.2-5.4 14.8-13 17.5-7.6-2.7-13-9.3-13-17.5V14l13-5z" fill="#FDE6B6" stroke="#C68B2C" stroke-width="2.8" stroke-linejoin="round"/><path d="M18.5 24l3.8 3.8 7.5-7.6" stroke="#B4781E" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`),
    perkCompare: toDataUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="48" height="48" fill="none"><path d="M11 18h24l-5.5-5.5M37 30H13l5.5 5.5" stroke="#C68B2C" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`),
    perkGlobe: toDataUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="48" height="48" fill="none"><circle cx="24" cy="24" r="14" fill="#FDE6B6" stroke="#C68B2C" stroke-width="2.8"/><ellipse cx="24" cy="24" rx="6.5" ry="14" stroke="#B4781E" stroke-width="2.4"/><path d="M10.5 24h27" stroke="#B4781E" stroke-width="2.4"/></svg>`),
    perkClub: toDataUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="48" height="48" fill="none"><path d="M10 15a5 5 0 0 1 5-5h18a5 5 0 0 1 5 5v13a5 5 0 0 1-5 5H21l-7.5 5.5V33H15a5 5 0 0 1-5-5V15z" fill="#FDE6B6" stroke="#C68B2C" stroke-width="2.8" stroke-linejoin="round"/><circle cx="19" cy="21.5" r="2" fill="#B4781E"/><circle cx="24" cy="21.5" r="2" fill="#B4781E"/><circle cx="29" cy="21.5" r="2" fill="#B4781E"/></svg>`),
    trustPay: toDataUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="48" height="48" fill="none"><path d="M24 8l13 5v10c0 8.2-5.5 14.8-13 17.5C16.5 37.8 11 31.2 11 23V13l13-5z" stroke="#183660" stroke-width="2.8" stroke-linejoin="round"/><path d="M18.5 24l3.8 3.8 7.5-7.6" stroke="#183660" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`),
    trustRefund: toDataUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="48" height="48" fill="none"><path d="M13 21A11.5 11.5 0 0 1 34 15.5L36.5 18M36.5 11.5V18H30M35 27A11.5 11.5 0 0 1 14 32.5L11.5 30M11.5 36.5V30H18" stroke="#183660" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`),
    trustData: toDataUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="48" height="48" fill="none"><rect x="12" y="21" width="24" height="18" rx="3.5" stroke="#183660" stroke-width="2.8"/><path d="M17 21v-5a7 7 0 0 1 14 0v5" stroke="#183660" stroke-width="2.8" stroke-linecap="round"/><circle cx="24" cy="30" r="2.4" fill="#183660"/></svg>`),
    peaksWatermark: toDataUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 120" width="600" height="120" preserveAspectRatio="none"><path d="M0 105L110 56l78 34 128-64 114 54 170-48v88H0z" fill="#133A63" fill-opacity="0.045"/><path d="M0 112L165 74l105 28 148-44 182 40v22H0z" fill="#C89B5E" fill-opacity="0.06"/></svg>`),
    homePeaksHero: toDataUri(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 750 480" width="750" height="480" preserveAspectRatio="none">`
      + `<defs>`
      + `<linearGradient id="hs" x1="0" y1="0" x2="0.18" y2="1"><stop offset="0%" stop-color="#051323"/><stop offset="40%" stop-color="#0D2644"/><stop offset="78%" stop-color="#173D6A"/><stop offset="100%" stop-color="#214E82"/></linearGradient>`
      + `<radialGradient id="hg" cx="0.74" cy="0.50" r="0.58"><stop offset="0%" stop-color="#FCE4B4" stop-opacity="0.38"/><stop offset="42%" stop-color="#D8A760" stop-opacity="0.14"/><stop offset="100%" stop-color="#102C4E" stop-opacity="0"/></radialGradient>`
      + `<radialGradient id="hg2" cx="0.22" cy="0.26" r="0.48"><stop offset="0%" stop-color="#3B6E9C" stop-opacity="0.24"/><stop offset="100%" stop-color="#0A1E36" stop-opacity="0"/></radialGradient>`
      + `<linearGradient id="hm0" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#386C9F" stop-opacity="0.36"/><stop offset="100%" stop-color="#14365D" stop-opacity="0.74"/></linearGradient>`
      + `<linearGradient id="hm1" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#265484" stop-opacity="0.80"/><stop offset="100%" stop-color="#0D2543" stop-opacity="0.95"/></linearGradient>`
      + `<linearGradient id="hm2" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#14345A" stop-opacity="0.94"/><stop offset="100%" stop-color="#081A30" stop-opacity="1"/></linearGradient>`
      + `<linearGradient id="mist" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#F7E1B8" stop-opacity="0"/><stop offset="55%" stop-color="#F7E3BE" stop-opacity="0.08"/><stop offset="100%" stop-color="#F6F4EF" stop-opacity="0.22"/></linearGradient>`
      + `</defs>`
      + `<rect width="750" height="480" fill="url(#hs)"/>`
      + `<rect width="750" height="480" fill="url(#hg2)"/>`
      + `<rect width="750" height="480" fill="url(#hg)"/>`
      + `<circle cx="556" cy="222" r="56" fill="#FCE2AA" fill-opacity="0.16"/>`
      + `<circle cx="556" cy="222" r="28" fill="#FFF0CB" fill-opacity="0.18"/>`
      + `<path d="M0 326C82 292 142 250 218 272C286 292 336 206 418 196C488 188 532 238 612 206C666 184 712 198 750 214V480H0Z" fill="url(#hm0)"/>`
      + `<path d="M0 326C82 292 142 250 218 272C286 292 336 206 418 196C488 188 532 238 612 206C666 184 712 198 750 214" fill="none" stroke="#F8E1B4" stroke-width="1.4" stroke-opacity="0.24"/>`
      + `<path d="M0 370C98 338 176 294 268 318C354 340 416 248 506 244C584 240 656 286 750 264V480H0Z" fill="url(#hm1)"/>`
      + `<path d="M0 410C124 382 236 352 356 376C472 398 584 334 750 348V480H0Z" fill="url(#hm2)"/>`
      + `<rect y="330" width="750" height="150" fill="url(#mist)"/>`
      + `</svg>`,
    ),
  };
}

/**
 * Apple Stocks × 蚂蚁财富风格极简渐变面积走势图 (trendAreaSvg)
 * 粗滑单调样条线（零过冲、精准穿过高低点）+ 柔和垂直渐变 + 首日虚线 + 高低点圆点 + 可选参考虚线。
 */
function trendAreaSvg(values, options = {}) {
  const o = options && typeof options === "object" ? options : {};
  const series = (Array.isArray(values) ? values : [])
    .map((v) => Number(v && typeof v === "object" ? (v.close != null ? v.close : v.value) : v))
    .filter(Number.isFinite);
  if (series.length < 2) return "";

  const width = Number(o.width) > 40 ? Number(o.width) : 640;
  const height = Number(o.height) > 40 ? Number(o.height) : 220;
  const isDark = o.theme === "dark";
  const positiveColor = o.positiveColor || "#D84A3A";
  const negativeColor = o.negativeColor || "#198F5E";
  const flatColor = o.flatColor || "#64748B";
  const darkAccent = o.darkAccent || "#E5BE82";
  const showBaseline = o.showBaseline !== false;
  const showExtrema = o.showExtrema !== false;
  const padTop = Number.isFinite(Number(o.padTop)) ? Number(o.padTop) : 18;
  const padBottom = Number.isFinite(Number(o.padBottom)) ? Number(o.padBottom) : 18;
  const padLeft = Number.isFinite(Number(o.padLeft)) ? Number(o.padLeft) : 10;
  const padRight = Number.isFinite(Number(o.padRight)) ? Number(o.padRight) : 10;

  const firstVal = series[0];
  const lastVal = series[series.length - 1];
  const eps = Math.max(1e-9, Math.abs(firstVal) * 1e-6);
  const diff = lastVal - firstVal;
  const lineColor = o.stroke
    || (isDark ? darkAccent : (diff > eps ? positiveColor : (diff < -eps ? negativeColor : flatColor)));

  let dataLo = Infinity, dataHi = -Infinity, hiIdx = 0, loIdx = 0;
  for (let i = 0; i < series.length; i += 1) {
    if (series[i] > dataHi) { dataHi = series[i]; hiIdx = i; }
    if (series[i] < dataLo) { dataLo = series[i]; loIdx = i; }
  }
  const dataSpan = Math.max(dataHi - dataLo, Math.abs(dataHi) * 0.002, 1e-6);
  const refMin = Math.min(dataLo * 0.80, dataLo - dataSpan * 0.65);
  const refMax = Math.max(dataHi * 1.20, dataHi + dataSpan * 0.65);
  const inRangeRef = (raw) => {
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 && n >= refMin && n <= refMax ? n : null;
  };
  const buy = inRangeRef(o.buyPrice);
  const sell = inRangeRef(o.sellPrice);
  const lo = Math.min(dataLo, buy ?? dataLo, sell ?? dataLo);
  const hi = Math.max(dataHi, buy ?? dataHi, sell ?? dataHi);
  const span = Math.max(hi - lo, Math.abs(hi) * 0.002, 1e-6);

  const plotW = Math.max(20, width - padLeft - padRight);
  const plotH = Math.max(20, height - padTop - padBottom);
  const stepX = plotW / (series.length - 1);
  const yAt = (v) => padTop + (1 - (v - lo) / span) * plotH;
  const pts = series.map((v, i) => [padLeft + i * stepX, yAt(v)]);

  // Fritsch-Carlson 单调三次样条：严格过点且零极值过冲
  const n = pts.length;
  const sec = pts.slice(0, -1).map((p, i) => (pts[i + 1][1] - p[1]) / Math.max(1e-6, pts[i + 1][0] - p[0]));
  const m = new Array(n);
  m[0] = sec[0];
  m[n - 1] = sec[n - 2];
  for (let i = 1; i < n - 1; i += 1) m[i] = sec[i - 1] * sec[i] <= 0 ? 0 : (sec[i - 1] + sec[i]) * 0.5;
  for (let i = 0; i < n - 1; i += 1) {
    if (Math.abs(sec[i]) < 1e-9) { m[i] = 0; m[i + 1] = 0; continue; }
    const a = m[i] / sec[i], b = m[i + 1] / sec[i], r2 = a * a + b * b;
    if (r2 > 9) { const t = 3 / Math.sqrt(r2); m[i] = t * a * sec[i]; m[i + 1] = t * b * sec[i]; }
  }
  let linePath = `M${f1(pts[0][0])} ${f1(pts[0][1])}`;
  for (let i = 0; i < n - 1; i += 1) {
    const dx = pts[i + 1][0] - pts[i][0];
    linePath += `C${f1(pts[i][0] + dx / 3)} ${f1(pts[i][1] + (m[i] * dx) / 3)} ${f1(pts[i + 1][0] - dx / 3)} ${f1(pts[i + 1][1] - (m[i + 1] * dx) / 3)} ${f1(pts[i + 1][0])} ${f1(pts[i + 1][1])}`;
  }
  const areaBottom = Math.min(height - 2, height - padBottom + 10);
  const areaPath = `${linePath}L${f1(pts[n - 1][0])} ${f1(areaBottom)}L${f1(pts[0][0])} ${f1(areaBottom)}Z`;
  const rightEdge = width - padRight;
  const defs = `<defs><linearGradient id="taG" x1="0" y1="0" x2="0" y2="1">`
    + `<stop offset="0%" stop-color="${lineColor}" stop-opacity="${isDark ? "0.30" : "0.22"}"/>`
    + `<stop offset="72%" stop-color="${lineColor}" stop-opacity="${isDark ? "0.04" : "0.03"}"/>`
    + `<stop offset="100%" stop-color="${lineColor}" stop-opacity="0"/></linearGradient></defs>`;
  const baseline = showBaseline
    ? `<line x1="${f1(padLeft)}" y1="${f1(pts[0][1])}" x2="${f1(rightEdge)}" y2="${f1(pts[0][1])}" stroke="${isDark ? "#FFFFFF" : "#CBD5E1"}" stroke-width="1.2" stroke-dasharray="4 4" stroke-opacity="${isDark ? "0.32" : "0.85"}"/>`
    : "";
  const refLines = (buy !== null ? `<line x1="${f1(padLeft)}" y1="${f1(yAt(buy))}" x2="${f1(rightEdge)}" y2="${f1(yAt(buy))}" stroke="#198F5E" stroke-width="1.2" stroke-dasharray="4 3" stroke-opacity="${isDark ? "0.55" : "0.68"}"/>` : "")
    + (sell !== null ? `<line x1="${f1(padLeft)}" y1="${f1(yAt(sell))}" x2="${f1(rightEdge)}" y2="${f1(yAt(sell))}" stroke="${isDark ? "#F3D7A3" : "#C89B5E"}" stroke-width="1.2" stroke-dasharray="4 3" stroke-opacity="${isDark ? "0.60" : "0.75"}"/>` : "");
  const dotFill = isDark ? "#133254" : "#FFFFFF";
  const markers = (showExtrema && hiIdx !== loIdx
    ? `<circle cx="${f1(pts[hiIdx][0])}" cy="${f1(pts[hiIdx][1])}" r="4.2" fill="${dotFill}" stroke="${isDark ? darkAccent : positiveColor}" stroke-width="2.2"/>`
      + `<circle cx="${f1(pts[loIdx][0])}" cy="${f1(pts[loIdx][1])}" r="4.2" fill="${dotFill}" stroke="${isDark ? "#93C5FD" : "#133A63"}" stroke-width="2.2"/>`
    : "")
    + `<circle cx="${f1(pts[n - 1][0])}" cy="${f1(pts[n - 1][1])}" r="3.6" fill="${lineColor}" stroke="${dotFill}" stroke-width="1.8"/>`;

  return toDataUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">`
    + `${defs}${baseline}${refLines}<path d="${areaPath}" fill="url(#taG)"/>`
    + `<path d="${linePath}" fill="none" stroke="${lineColor}" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>${markers}</svg>`);
}

function formatTrendDateLabel(rawDate) {
  const s = String(rawDate || "").trim();
  const ymd = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (ymd) return `${ymd[2]}-${ymd[3]}`;
  return s;
}

function buildTrendInteractive(points, options = {}) {
  const o = options && typeof options === "object" ? options : {};
  const width = Number(o.width) > 40 ? Number(o.width) : 640;
  const padLeft = Number.isFinite(Number(o.padLeft)) ? Number(o.padLeft) : 10;
  const padRight = Number.isFinite(Number(o.padRight)) ? Number(o.padRight) : 10;
  const unitPrefix = o.unitPrefix != null ? String(o.unitPrefix) : (o.prefix != null ? String(o.prefix) : "");
  const endMatch = String(o.endDate || "").match(/(\d{4}-\d{2}-\d{2})/);
  const baseIso = endMatch ? endMatch[1] : "";

  const rawList = points && !Array.isArray(points) && Array.isArray(points.values)
    ? points.values.map((v, i) => ({ date: (points.dates && points.dates[i]) || "", close: v }))
    : (Array.isArray(points) ? points.map((p) => (p && typeof p === "object"
      ? (Array.isArray(p) ? { date: p[0] || "", close: p[1] } : { date: p.date || p.time || p.asOf || "", close: p.close != null ? p.close : p.value })
      : { date: "", close: p })) : []);
  const valid = rawList.map((r) => ({ date: String(r.date || "").trim(), close: Number(r.close) })).filter((r) => Number.isFinite(r.close));
  if (valid.length < 2) {
    return { src: "", count: 0, firstVal: null, lastVal: null, changePct: 0, changePctText: "", direction: "flat", highVal: null, lowVal: null, highDate: "", lowDate: "", startDate: "", endDate: "", xRatioList: [], points: [] };
  }

  const n = valid.length;
  const hasExplicitDates = valid.some((r) => Boolean(r.date));
  const normalized = valid.map((r, i) => ({
    date: r.date || (!hasExplicitDates && baseIso ? (n - 1 - i === 0 ? baseIso.slice(5, 10) : stepTradingDateBack(baseIso, n - 1 - i)) : ""),
    close: r.close,
  }));
  const closes = normalized.map((p) => p.close);
  const src = trendAreaSvg(closes, o);
  const firstVal = closes[0], lastVal = closes[n - 1];
  const changePct = firstVal !== 0 ? Math.round(((lastVal - firstVal) / Math.abs(firstVal)) * 10000) / 100 : 0;
  const eps = Math.max(1e-9, Math.abs(firstVal) * 1e-6);
  const direction = (lastVal - firstVal) > eps ? "up" : ((lastVal - firstVal) < -eps ? "down" : "flat");
  const fmtPct = (v) => { const r = Math.abs(v) < 0.05 ? 0 : v; return `${r > 0 ? "+" : ""}${r.toFixed(1)}%`; };
  const digits = Number.isInteger(o.digits) ? o.digits : (Math.abs(lastVal) >= 1000 ? 0 : (Math.abs(lastVal) < 10 ? 3 : 2));
  const fmtClose = (v) => `${unitPrefix}${Math.abs(v) >= 10000 && digits === 0 ? Math.round(v).toLocaleString("en-US") : v.toFixed(digits)}`;

  let highVal = -Infinity, lowVal = Infinity, highDate = "", lowDate = "";
  const plotW = Math.max(20, width - padLeft - padRight);
  const stepX = plotW / (n - 1);
  const xRatioList = [];
  const outPoints = normalized.map((item, i) => {
    if (item.close > highVal) { highVal = item.close; highDate = item.date; }
    if (item.close < lowVal) { lowVal = item.close; lowDate = item.date; }
    const ratio = (padLeft + i * stepX) / width;
    xRatioList.push(Number(ratio.toFixed(4)));
    const pctFromStart = firstVal !== 0 ? Math.round(((item.close - firstVal) / Math.abs(firstVal)) * 10000) / 100 : 0;
    return {
      index: i,
      date: item.date,
      dateText: formatTrendDateLabel(item.date) || `第${i + 1}点`,
      close: item.close,
      closeText: fmtClose(item.close),
      pctFromStart,
      pctText: fmtPct(pctFromStart),
      tone: pctFromStart > 0.01 ? "up" : (pctFromStart < -0.01 ? "down" : "flat"),
      xPct: Number((ratio * 100).toFixed(1)),
    };
  });

  return {
    src, count: n, firstVal, lastVal, changePct, changePctText: fmtPct(changePct), direction,
    highVal, lowVal, highText: fmtClose(highVal), lowText: fmtClose(lowVal),
    highDate, lowDate, startDate: normalized[0].date, endDate: normalized[n - 1].date,
    startDateText: formatTrendDateLabel(normalized[0].date), endDateText: formatTrendDateLabel(normalized[n - 1].date),
    xRatioList, points: outPoints,
  };
}

function pickTrendPoint(points, touchX, rectLeft = 16, rectWidth = 310, { width = 640, padLeft = 10, padRight = 10 } = {}) {
  if (!Array.isArray(points) || !points.length || !Number.isFinite(Number(touchX))) return null;
  const w = Number(rectWidth) > 40 ? Number(rectWidth) : 310;
  const left = Number.isFinite(Number(rectLeft)) ? Number(rectLeft) : 16;
  const ratio = Math.max(0, Math.min(1, (Number(touchX) - (left + (w * padLeft) / width)) / Math.max(20, (w * (width - padLeft - padRight)) / width)));
  const pt = points[Math.max(0, Math.min(points.length - 1, Math.round(ratio * (points.length - 1))))];
  return pt ? { active: true, ...pt } : null;
}

module.exports = {
  PALETTE,
  toDataUri,
  scatterSvg,
  donutSvg,
  gaugeSvg,
  groupedBarsSvg,
  zoneSparklineSvg,
  searchIconSvg,
  cleanSparkSvg,
  ipoTrackSvg,
  pentagonSvg,
  snowflakeSvg,
  monthDensitySvg,
  miniMonthBarsSvg,
  dualLineSvg,
  brandCrestSvg,
  homeHeroArtSvg,
  hkHeroSkylineSvg,
  marketAreaSvg,
  trendAreaSvg,
  buildTrendInteractive,
  pickTrendPoint,
  flowBarsSvg,
  normalizeKlineBars,
  aggregateWeeklyKlines,
  buildKlineInteractive,
  pickKlinePoint,
  computeKlineMeta,
  klineSvg,
  divergingColumnsSvg,
  compoundIllusSvg,
  uiMiniIconSvg,
  meUiIcons,
};
