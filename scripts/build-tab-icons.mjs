#!/usr/bin/env node
/**
 * 纯 Node 无依赖超采样抗锯齿 PNG 图标生成器：
 * 生成微信原生底部 tabBar 所需的 8 张 96x96 (@3x) 高清图标（首页 / 市场 / 工具 / 我的 × 默认灰蓝 / 选中深海蓝）。
 */
import zlib from "node:zlib";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.join(root, "miniprogram", "assets", "tabs");

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n += 1) {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  CRC_TABLE[n] = c >>> 0;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}
function encodePng(width, height, rgba) {
  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * stride] = 0;
    rgba.copy(raw, y * stride + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // 8-bit
  ihdr[9] = 6; // RGBA
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    sig,
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function hexToRgb(hex) {
  const n = parseInt(hex.replace("#", ""), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function distToSeg(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const l2 = dx * dx + dy * dy;
  if (l2 === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / l2));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function distToRoundRect(px, py, cx, cy, hw, hh, r) {
  const qx = Math.abs(px - cx) - (hw - r);
  const qy = Math.abs(py - cy) - (hh - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

function renderIcon(size, drawSdf, colorHex, accentHex = null) {
  const rgba = Buffer.alloc(size * size * 4);
  const [cr, cg, cb] = hexToRgb(colorHex);
  const [ar, ag, ab] = hexToRgb(accentHex || colorHex);
  const samples = [-0.25, 0.25];
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let sumMain = 0;
      let sumAcc = 0;
      for (const sy of samples) {
        for (const sx of samples) {
          const res = drawSdf((x + 0.5 + sx) / size * 96, (y + 0.5 + sy) / size * 96);
          const dMain = typeof res === "number" ? res : res.main;
          const dAcc = typeof res === "number" ? 999 : (res.accent ?? 999);
          sumMain += Math.max(0, Math.min(1, 0.65 - dMain));
          sumAcc += Math.max(0, Math.min(1, 0.65 - dAcc));
        }
      }
      const aMain = sumMain / 4;
      const aAcc = accentHex ? sumAcc / 4 : 0;
      const a = Math.min(1, aMain + aAcc * (1 - aMain));
      if (a > 0.004) {
        const idx = (y * size + x) * 4;
        const wAcc = aAcc > 0 ? aAcc / (aMain + aAcc + 1e-6) : 0;
        rgba[idx] = Math.round(cr * (1 - wAcc) + ar * wAcc);
        rgba[idx + 1] = Math.round(cg * (1 - wAcc) + ag * wAcc);
        rgba[idx + 2] = Math.round(cb * (1 - wAcc) + ab * wAcc);
        rgba[idx + 3] = Math.round(a * 255);
      }
    }
  }
  return encodePng(size, size, rgba);
}

// 1. 首页 (House: solid when active, clean stroke when inactive)
function homeSdf(active) {
  return (x, y) => {
    const roof = Math.min(
      distToSeg(x, y, 16, 46, 48, 18) - 3.6,
      distToSeg(x, y, 48, 18, 80, 46) - 3.6,
    );
    const bodyOuter = distToRoundRect(x, y, 48, 58, 23, 21, 5);
    const door = distToRoundRect(x, y, 48, 67, 7, 13, 3);
    if (active) {
      // Filled house + roof triangle
      const inTri = y >= 19 && y <= 46 && Math.abs(x - 48) <= ((y - 18) / 28) * 31 ? -2 : 10;
      const solid = Math.min(roof, Math.max(Math.min(bodyOuter, inTri), -door));
      return { main: solid };
    }
    const bodyStroke = Math.max(Math.abs(bodyOuter) - 3.2, 39 - y);
    const doorStroke = Math.max(Math.abs(door) - 2.8, y - 79);
    return { main: Math.min(roof, bodyStroke, doorStroke) };
  };
}

// 2. 市场 (Bar chart + rising trend line, matching preview Tab 2)
function marketSdf(active) {
  return (x, y) => {
    const b1 = distToRoundRect(x, y, 26, 62, 5.5, 14, 2.5);
    const b2 = distToRoundRect(x, y, 48, 54, 5.5, 22, 2.5);
    const b3 = distToRoundRect(x, y, 70, 44, 5.5, 32, 2.5);
    const base = distToSeg(x, y, 16, 78, 80, 78) - 3.0;
    const trend = Math.min(
      distToSeg(x, y, 24, 38, 44, 26) - 2.8,
      distToSeg(x, y, 44, 26, 68, 18) - 2.8,
    );
    if (active) {
      return { main: Math.min(b1, b2, b3, base), accent: trend };
    }
    const s1 = Math.abs(b1) - 2.2;
    const s2 = Math.abs(b2) - 2.2;
    const s3 = Math.abs(b3) - 2.2;
    return { main: Math.min(s1, s2, s3, base, trend) };
  };
}

// 3. 工具 (2x2 rounded grid with subtle rotated/accent top-right tile, matching preview Tab 3)
function toolsSdf(active) {
  return (x, y) => {
    const t1 = distToRoundRect(x, y, 31, 31, 13, 13, 4.5);
    const t2 = distToRoundRect(x, y, 65, 31, 13, 13, 4.5);
    const t3 = distToRoundRect(x, y, 31, 65, 13, 13, 4.5);
    const t4 = distToRoundRect(x, y, 65, 65, 13, 13, 4.5);
    if (active) {
      return { main: Math.min(t1, t3, t4), accent: t2 };
    }
    return {
      main: Math.min(
        Math.abs(t1) - 3.0,
        Math.abs(t2) - 3.0,
        Math.abs(t3) - 3.0,
        Math.abs(t4) - 3.0,
      ),
    };
  };
}

// 4. 我的 (Clean user avatar silhouette, matching preview Tab 4)
function mineSdf(active) {
  return (x, y) => {
    const headOuter = Math.hypot(x - 48, y - 33) - 14.5;
    const shoulderOuter = distToRoundRect(x, y, 48, 70, 26, 13, 12);
    if (active) {
      return { main: Math.min(headOuter, shoulderOuter) };
    }
    const headStroke = Math.abs(headOuter) - 3.2;
    const arcDist = Math.abs(Math.hypot(x - 48, y - 82) - 27) - 3.2;
    const shoulderArc = Math.max(arcDist, y - 78, 54 - y);
    const baseLine = distToSeg(x, y, 22, 78, 74, 78) - 3.0;
    return { main: Math.min(headStroke, shoulderArc, baseLine) };
  };
}

await mkdir(outDir, { recursive: true });
const INACTIVE = "#7A8694";
const ACTIVE = "#133A63";
const GOLD = "#C89B5E";

const specs = [
  ["home.png", homeSdf(false), INACTIVE, null],
  ["home-active.png", homeSdf(true), ACTIVE, null],
  ["market.png", marketSdf(false), INACTIVE, null],
  ["market-active.png", marketSdf(true), ACTIVE, GOLD],
  ["tools.png", toolsSdf(false), INACTIVE, null],
  ["tools-active.png", toolsSdf(true), ACTIVE, GOLD],
  ["mine.png", mineSdf(false), INACTIVE, null],
  ["mine-active.png", mineSdf(true), ACTIVE, null],
];

for (const [name, fn, col, acc] of specs) {
  const buf = renderIcon(96, fn, col, acc);
  await writeFile(path.join(outDir, name), buf);
}
console.log(`已生成 8 张高清底部导航图标至 ${outDir}`);
