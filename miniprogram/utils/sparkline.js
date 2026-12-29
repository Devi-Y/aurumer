// 走势图：首页走势卡、美股每行、红利 ETF 卡、黄金指标、详情页价格走势共用这一套画法；零轴柱首页和港股栏目共用。
// 走势线出成 SVG 图片（<image src="data:...">），不走 canvas：canvas 是原生层，
// 开发者工具里偶尔会画到别的格子上，而且 wx:if 切换后还得重画；图片跟着布局走，不会错位。
// 线一律品牌蓝（蓝白灰主色调），涨跌只看旁边那个红涨绿跌的数字。
// 黄金栏目那张带坐标标签的大图另有 paintGoldLineChart，不走这里。

const LINE_COLOR = "#133A63";
const SLATE_LINE_COLOR = "#1B4978";
const UP_COLOR = "#cf3f33";
const DOWN_COLOR = "#1d8a5b";
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function toneOf(value) {
  return value > 0 ? "up" : value < 0 ? "down" : "flat";
}

// 序列太长时等距抽点，保留首尾，画出来的形状不变、图片也不会太大。
function sampleSeries(values, limit = 60) {
  if (values.length <= limit) return values;
  return Array.from({ length: limit }, (_, index) => values[Math.round((index / (limit - 1)) * (values.length - 1))]);
}

// UTF-8 字节安全 Base64 编码，不依赖 btoa，非 ASCII 字符也不会静默破坏位流。
function asciiBase64(text) {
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

const fmt = (value) => String(Math.round(value * 10) / 10);

// width/height 用 rpx 数值，和 WXML 里图片的 CSS 尺寸同比例；默认按期末相对期初涨跌自动切换护眼红/绿（Robinhood / Apple 股市同款）。
function sparklineSvg(values, { width = 300, height = 100, color = "auto", grid = false } = {}) {
  const rawSeries = (values || []).filter((value) => Number.isFinite(value));
  if (rawSeries.length < 2) return "";
  const maxPts = width <= 320 ? 24 : 52;
  const series = sampleSeries(rawSeries, maxPts);
  const strokeColor = color === "auto"
    ? (series[series.length - 1] > series[0] ? UP_COLOR : (series[series.length - 1] < series[0] ? DOWN_COLOR : LINE_COLOR))
    : (color === "slate" ? SLATE_LINE_COLOR : (color || LINE_COLOR));
  const low = Math.min(...series);
  const high = Math.max(...series);
  const span = Math.max(high - low, 1e-6);
  const padTop = 10;
  const padBottom = 8;
  const padX = 8;
  const plotH = height - padTop - padBottom;
  const stepX = (width - padX * 2) / (series.length - 1);
  const pts = series.map((value, index) => [Math.round(padX + index * stepX), Math.round((padTop + (1 - (value - low) / span) * plotH) * 2) / 2]);
  let line = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 1; i < pts.length; i++) {
    line += `L${pts[i][0]},${pts[i][1]}`;
  }
  const end = pts[pts.length - 1];
  const area = `${line}V${height}H${pts[0][0]}Z`;
  // 起点参考虚线：一眼看出期末相对期初的高低位置，干净克制不抢视觉。
  const baseLine = `<path d="M${padX} ${pts[0][1]}H${width - padX}" stroke="#dce3ee" stroke-width="1.2" stroke-dasharray="4 4" fill="none"/>`;
  // 详情页大图多两条浅网格线（1/3、2/3 高度），首页小卡不画，保持干净。
  const gridLines = grid
    ? [1 / 3, 2 / 3].map((f) => `<path d="M${padX} ${fmt(padTop + plotH * f)}H${width - padX}" stroke="#e7ecf3" stroke-width="1.2" fill="none"/>`).join("")
    : "";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">`
    + gridLines
    + baseLine
    + `<defs><linearGradient id="f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${strokeColor}" stop-opacity="0.18"/><stop offset="0.7" stop-color="${strokeColor}" stop-opacity="0.03"/><stop offset="1" stop-color="${strokeColor}" stop-opacity="0"/></linearGradient></defs>`
    + `<path d="${area}" fill="url(#f)"/>`
    + `<path d="${line}" fill="none" stroke="${strokeColor}" stroke-width="2.8" stroke-linejoin="round" stroke-linecap="round"/>`
    + `<circle cx="${end[0]}" cy="${end[1]}" r="8" fill="${strokeColor}" fill-opacity="0.16"/>`
    + `<circle cx="${end[0]}" cy="${end[1]}" r="4.2" fill="${strokeColor}"/>`
    + "</svg>";
  return `data:image/svg+xml;base64,${asciiBase64(svg)}`;
}

// 零轴柱：正数从零轴往上、负数往下，高度按整组最大跨度归一，最矮留 3% 保证看得见。
// 返回的是直接塞进 style 的字符串，WXML 里不用再算。
function zeroAxisBars(values) {
  const maxPos = Math.max(0, ...values);
  const minNeg = Math.min(0, ...values);
  const range = maxPos - minNeg || 1;
  const zero = (-minNeg / range) * 100;
  return {
    zeroStyle: `bottom:${zero.toFixed(1)}%`,
    bars: values.map((value, index) => {
      const height = Math.max(3, (Math.abs(value) / range) * 100);
      const bottom = value >= 0 ? zero : Math.max(0, zero - height);
      return { key: index, tone: toneOf(value), style: `height:${height.toFixed(1)}%;bottom:${bottom.toFixed(1)}%` };
    }),
  };
}

module.exports = { toneOf, sampleSeries, sparklineSvg, zeroAxisBars };
