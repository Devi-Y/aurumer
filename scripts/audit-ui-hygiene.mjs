#!/usr/bin/env node
/**
 * 望岳公开镜像 — 小程序 UI 卫生、WXSS 编译器兼容与合规红线自动复核门禁
 * 任一项不达标即输出精确 [文件:行号] 诊断并以非零状态码退出。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const miniDir = path.join(rootDir, "miniprogram");

const failures = [];
let filesScanned = 0;

function fail(file, line, rule, detail) {
  const rel = path.relative(rootDir, file);
  const loc = line != null ? `${rel}:${line}` : rel;
  failures.push(`[${rule}] ${loc} — ${detail}`);
}

function walkFiles(dir, extRe, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.name === "node_modules" || ent.name.startsWith(".")) continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      walkFiles(full, extRe, out);
    } else if (extRe.test(ent.name)) {
      out.push(full);
    }
  }
  return out;
}

/**
 * Strip JS comments while preserving newlines so line numbers remain exact.
 * Optionally also blank out string/template literal contents (for code-only checks like this.data mutation).
 */
function stripJs(source, { stripStrings = false } = {}) {
  let out = "";
  let i = 0;
  const len = source.length;
  while (i < len) {
    const ch = source[i];
    const next = source[i + 1];
    // Line comment
    if (ch === "/" && next === "/") {
      out += "  ";
      i += 2;
      while (i < len && source[i] !== "\n") {
        out += " ";
        i += 1;
      }
      continue;
    }
    // Block comment
    if (ch === "/" && next === "*") {
      out += "  ";
      i += 2;
      while (i < len && !(source[i] === "*" && source[i + 1] === "/")) {
        out += source[i] === "\n" ? "\n" : " ";
        i += 1;
      }
      if (i < len) {
        out += "  ";
        i += 2;
      }
      continue;
    }
    // Single or double quoted string
    if (ch === "'" || ch === '"') {
      const quote = ch;
      out += stripStrings ? " " : ch;
      i += 1;
      while (i < len) {
        const c = source[i];
        if (c === "\\") {
          out += stripStrings ? (source[i + 1] === "\n" ? " \n" : "  ") : (c + (source[i + 1] || ""));
          i += 2;
          continue;
        }
        if (c === quote) {
          out += stripStrings ? " " : c;
          i += 1;
          break;
        }
        out += stripStrings ? (c === "\n" ? "\n" : " ") : c;
        i += 1;
      }
      continue;
    }
    // Template literal
    if (ch === "`") {
      out += stripStrings ? " " : ch;
      i += 1;
      while (i < len) {
        const c = source[i];
        if (c === "\\") {
          out += stripStrings ? (source[i + 1] === "\n" ? " \n" : "  ") : (c + (source[i + 1] || ""));
          i += 2;
          continue;
        }
        if (c === "`") {
          out += stripStrings ? " " : c;
          i += 1;
          break;
        }
        if (stripStrings && c === "$" && source[i + 1] === "{") {
          // Preserve expression inside ${ ... } so mutations inside template expressions are still scanned
          out += "  ";
          i += 2;
          let depth = 1;
          while (i < len && depth > 0) {
            if (source[i] === "{") depth += 1;
            else if (source[i] === "}") depth -= 1;
            if (depth > 0) out += source[i];
            else out += " ";
            i += 1;
          }
          continue;
        }
        out += stripStrings ? (c === "\n" ? "\n" : " ") : c;
        i += 1;
      }
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

function stripWxssComments(source) {
  let out = "";
  let i = 0;
  const len = source.length;
  while (i < len) {
    if (source[i] === "/" && source[i + 1] === "*") {
      out += "  ";
      i += 2;
      while (i < len && !(source[i] === "*" && source[i + 1] === "/")) {
        out += source[i] === "\n" ? "\n" : " ";
        i += 1;
      }
      if (i < len) {
        out += "  ";
        i += 2;
      }
      continue;
    }
    out += source[i];
    i += 1;
  }
  return out;
}

function stripWxmlComments(source) {
  return source.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, " "));
}

// =========================================================================
// 1. Scan ALL miniprogram/**/*.wxss for illegal WeChat wcsc selectors
//    - Universal selector `*`
//    - Bare pseudo-selectors without element/class/id prefix
//      e.g. `> :first-child`, `> :last-child`, `> :nth-child(...)`
// =========================================================================
const BARE_PSEUDO_RE = /(?:^|[\s,>+~]):(?:first-child|last-child|nth-child|nth-last-child|first-of-type|last-of-type|nth-of-type|only-child|only-of-type)\b/;

function extractWxssSelectors(source) {
  const clean = stripWxssComments(source);
  const selectors = [];
  let buf = "";
  let bufStartLine = 1;
  let line = 1;
  let depth = 0;
  let inAtNested = false;
  let atNestedDepth = -1;
  let quote = null;

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (ch === "\n") line += 1;

    if (quote) {
      if (ch === "\\" && i + 1 < clean.length) {
        if (clean[i + 1] === "\n") line += 1;
        i += 1;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      continue;
    }

    const atSelectorLevel = depth === 0 || (inAtNested && depth === atNestedDepth);

    if (ch === "{") {
      const trimmed = buf.trim();
      if (atSelectorLevel && trimmed) {
        if (/^@(?:media|supports)\b/i.test(trimmed)) {
          inAtNested = true;
          atNestedDepth = depth + 1;
        } else if (!/^@/.test(trimmed)) {
          selectors.push({ selector: trimmed, line: bufStartLine });
        }
      }
      buf = "";
      depth += 1;
      continue;
    }
    if (ch === "}") {
      depth = Math.max(0, depth - 1);
      if (inAtNested && depth < atNestedDepth) {
        inAtNested = false;
        atNestedDepth = -1;
      }
      buf = "";
      continue;
    }
    if (ch === ";" && atSelectorLevel) {
      buf = "";
      continue;
    }
    if (atSelectorLevel) {
      if (!buf && !/\s/.test(ch)) bufStartLine = line;
      buf += ch;
    }
  }
  return selectors;
}

const wxssFiles = walkFiles(miniDir, /\.wxss$/i);
for (const file of wxssFiles) {
  filesScanned += 1;
  const raw = fs.readFileSync(file, "utf8");
  const sels = extractWxssSelectors(raw);
  for (const { selector, line } of sels) {
    // Remove attribute selectors [attr*="val"] before checking universal `*`
    const noAttrs = selector.replace(/\[[^\]]*\]/g, "");
    if (/(?:^|[\s,>+~])\*|(?:\*(?:$|[\s,>+~.:#[]))/.test(noAttrs)) {
      fail(file, line, "wxss-illegal-selector", `微信 wcsc 不支持通配符选择器 '*': "${selector.replace(/\s+/g, " ")}"`);
    }
    if (BARE_PSEUDO_RE.test(noAttrs)) {
      fail(
        file,
        line,
        "wxss-illegal-selector",
        `微信 wcsc 不支持无元素/类名前缀的裸伪类选择器: "${selector.replace(/\s+/g, " ")}"`,
      );
    }
  }
}

// =========================================================================
// 2. Scan ALL miniprogram/pages/**/*.js for:
//    - Direct `this.data.<key> =` mutations
//    - Raw `wx.navigateTo(` calls (must use `openPage` from `utils/nav.js` for 10-stack safety)
// =========================================================================
const DIRECT_DATA_MUTATION_RE =
  /\bthis\.data(?:\.[A-Za-z_$][\w$]*|\s*\[[^\]]+\])(?:\.[A-Za-z_$][\w$]*|\s*\[[^\]]+\])*\s*(?:(?:[+\-*/%&|^]|<<|>>|>>>|\?\?|&&|\|\|)?=(?!=)|\+\+|--)/;
const PREFIX_DATA_MUTATION_RE =
  /(?:\+\+|--)\s*this\.data(?:\.[A-Za-z_$][\w$]*|\s*\[[^\]]+\])/;
const RAW_WX_NAVIGATE_TO_RE = /\bwx\s*\.\s*navigateTo\s*\(/;

const pageJsFiles = walkFiles(path.join(miniDir, "pages"), /\.js$/i);
for (const file of pageJsFiles) {
  filesScanned += 1;
  const raw = fs.readFileSync(file, "utf8");
  const origLines = raw.split("\n");
  const codeOnly = stripJs(raw, { stripStrings: true });
  const codeLines = codeOnly.split("\n");
  for (let i = 0; i < codeLines.length; i += 1) {
    const lineStr = codeLines[i];
    if (DIRECT_DATA_MUTATION_RE.test(lineStr) || PREFIX_DATA_MUTATION_RE.test(lineStr)) {
      fail(
        file,
        i + 1,
        "direct-this-data-mutation",
        `禁止直接修改 this.data 属性（会导致双线程视图空白/不同步），请改用 this.setData 或实例私有字段: ${origLines[i].trim()}`,
      );
    }
    if (RAW_WX_NAVIGATE_TO_RE.test(lineStr)) {
      fail(
        file,
        i + 1,
        "raw-wx-navigate-to",
        `禁止在页面 JS 中直接调用 wx.navigateTo（满 10 层页面栈后会静默失效），请改用 utils/nav.js 的 openPage(): ${origLines[i].trim()}`,
      );
    }
  }
}

// =========================================================================
// 3. Scan ALL miniprogram/** for forbidden / obsolete / compliance-risk strings
// =========================================================================
const FORBIDDEN_EXACT_STRINGS = [
  "全球视野",
  "按住滑动查价",
  "[看图说明]",
  "正在连接记录服务",
  "记录服务暂不可用",
  "近期公司事件待核验",
  "解决苹果端受限",
  "yunti2.net",
  "中签价",
];

const COMPLIANCE_RISK_WORDS = ["荐股", "喊单", "稳赚", "必涨", "高才包过"];
const COMPLIANCE_NEGATION_RE =
  /(?:不含|不提供|不做|不涉及(?:金融)?|不对接|不构成|不承诺|不保证|绝不|非|无|0\s*|拒绝|禁止|远离|杜绝)(?:任何)?(?:金融)?(?:荐股喊单|荐股或喊单|荐股|喊单|稳赚不赔|稳赚|必涨|高才包过)/g;

const FORBIDDEN_TOKEN_EXEMPTIONS = {
  // test-us-event-display.mjs asserts byte-equality of this internal unverified fallback across mini/cloud/web;
  // pages/detail/index.js already gates UI rendering behind eventVerified so it never renders to users.
  "近期公司事件待核验": new Set(["miniprogram/utils/us-event-facts.js"]),
};

const SVG_UTF8_DATA_URI_RE = /data:image\/svg\+xml\s*;\s*(?:charset\s*=\s*)?utf-?8\s*,/i;

const allTextFiles = walkFiles(miniDir, /\.(js|wxml|wxss|json|wxs)$/i);
for (const file of allTextFiles) {
  filesScanned += 1;
  const relPosix = path.relative(rootDir, file).replace(/\\/g, "/");
  const raw = fs.readFileSync(file, "utf8");
  const ext = path.extname(file).toLowerCase();
  let stripped = raw;
  if (ext === ".js" || ext === ".wxs") stripped = stripJs(raw, { stripStrings: false });
  else if (ext === ".wxml") stripped = stripWxmlComments(raw);
  else if (ext === ".wxss") stripped = stripWxssComments(raw);

  const lines = stripped.split("\n");
  const origLines = raw.split("\n");

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line.trim()) continue;

    if (SVG_UTF8_DATA_URI_RE.test(line)) {
      fail(
        file,
        i + 1,
        "svg-utf8-data-uri",
        `禁止使用 data:image/svg+xml;utf8,（真机兼容脆弱），请改用 Base64（utils/svg-charts.js 的 toDataUri）: ${origLines[i].trim().slice(0, 120)}`,
      );
    }

    for (const token of FORBIDDEN_EXACT_STRINGS) {
      if (line.includes(token)) {
        const exemptSet = FORBIDDEN_TOKEN_EXEMPTIONS[token];
        if (exemptSet && exemptSet.has(relPosix)) continue;
        fail(
          file,
          i + 1,
          "forbidden-string",
          `发现禁用/废弃文案「${token}」: ${origLines[i].trim().slice(0, 120)}`,
        );
      }
    }

    // Check prohibited financial claims (allowing explicit legal negation disclaimers like "不提供荐股" / "0 荐股")
    let hasClaimWord = false;
    for (const word of COMPLIANCE_RISK_WORDS) {
      if (line.includes(word)) {
        hasClaimWord = true;
        break;
      }
    }
    if (hasClaimWord) {
      const residual = line.replace(COMPLIANCE_NEGATION_RE, "");
      for (const word of COMPLIANCE_RISK_WORDS) {
        if (residual.includes(word)) {
          fail(
            file,
            i + 1,
            "compliance-redline",
            `发现金融合规高风险词「${word}」（非明确免责否定语境）: ${origLines[i].trim().slice(0, 120)}`,
          );
        }
      }
    }
  }
}

// =========================================================================
// 4. Verify iOS `consultOnlyMode` gating in 4 mandatory monetization pages
// =========================================================================
const CONSULT_MODE_PAGES = [
  "pages/me/index",
  "pages/community/index",
  "pages/workspace/index",
  "pages/qr-pay/index",
];

for (const pageBase of CONSULT_MODE_PAGES) {
  const jsFile = path.join(miniDir, `${pageBase}.js`);
  const wxmlFile = path.join(miniDir, `${pageBase}.wxml`);

  if (!fs.existsSync(jsFile)) {
    fail(jsFile, null, "ios-consult-gate", "页面 JS 文件不存在");
    continue;
  }
  const jsClean = stripJs(fs.readFileSync(jsFile, "utf8"), { stripStrings: false });
  const hasConsultProp = /\bconsultOnlyMode\b/.test(jsClean);
  const hasIosCheck = /\b(?:isIosPlatform|isIos)\b/.test(jsClean);
  const hasConsultBranch = /(?:this\.data\.consultOnlyMode|\bconsultOnlyMode\s*[?:&|]|consultOnlyMode\s*:)/.test(jsClean);

  if (!hasConsultProp || !hasIosCheck || !hasConsultBranch) {
    fail(
      jsFile,
      null,
      "ios-consult-gate",
      `缺少完整的 iOS consultOnlyMode 合规门控 (consultOnlyMode=${hasConsultProp}, isIos检测=${hasIosCheck}, 逻辑门控=${hasConsultBranch})`,
    );
  }

  if (fs.existsSync(wxmlFile)) {
    const wxmlClean = stripWxmlComments(fs.readFileSync(wxmlFile, "utf8"));
    if (!/\bconsultOnlyMode\b/.test(wxmlClean)) {
      fail(
        wxmlFile,
        null,
        "ios-consult-gate",
        "页面 WXML 未使用 consultOnlyMode 隐藏 iOS 支付与价格元素",
      );
    }
  }
}

// =========================================================================
// 5. Verify pages/community/index.js single-source from config/community.js
// =========================================================================
{
  const commJsFile = path.join(miniDir, "pages", "community", "index.js");
  if (!fs.existsSync(commJsFile)) {
    fail(commJsFile, null, "community-single-source", "pages/community/index.js 不存在");
  } else {
    const raw = fs.readFileSync(commJsFile, "utf8");
    const clean = stripJs(raw, { stripStrings: false });
    const lines = clean.split("\n");
    for (let i = 0; i < lines.length; i += 1) {
      if (/\bDEFAULT_PILLARS\b/.test(lines[i])) {
        fail(commJsFile, i + 1, "community-single-source", "不得在 pages/community/index.js 重复定义 DEFAULT_PILLARS，必须单一来源自 config/community.js");
      }
      if (/\bDEFAULT_COMPARE\b/.test(lines[i])) {
        fail(commJsFile, i + 1, "community-single-source", "不得在 pages/community/index.js 重复定义 DEFAULT_COMPARE，必须单一来源自 config/community.js");
      }
    }
    if (!/require\(["']\.\.\/\.\.\/config\/community["']\)/.test(clean)) {
      fail(commJsFile, null, "community-single-source", "pages/community/index.js 必须引入 ../../config/community");
    }
    if (!/COMMUNITY\.pillars\b/.test(clean) || !/COMMUNITY\.compareRows\b/.test(clean)) {
      fail(commJsFile, null, "community-single-source", "pages/community/index.js 必须直接引用 COMMUNITY.pillars 与 COMMUNITY.compareRows");
    }
  }
}

// =========================================================================
// 6. Verify every miniprogram/assets/**/*.svg has explicit width & height
// =========================================================================
const assetSvgDir = path.join(miniDir, "assets");
const assetSvgFiles = fs.existsSync(assetSvgDir) ? walkFiles(assetSvgDir, /\.svg$/i) : [];
for (const file of assetSvgFiles) {
  filesScanned += 1;
  const raw = fs.readFileSync(file, "utf8");
  const clean = stripWxmlComments(raw);
  const svgTagMatch = /<svg\b[^>]*>/i.exec(clean);
  if (!svgTagMatch) {
    fail(file, 1, "svg-missing-dimensions", "静态 SVG 文件缺少有效的 <svg> 根标签");
    continue;
  }
  const svgLine = clean.slice(0, svgTagMatch.index).split("\n").length;
  const tag = svgTagMatch[0];
  const hasWidth = /\bwidth\s*=\s*["'][^"']+["']/i.test(tag);
  const hasHeight = /\bheight\s*=\s*["'][^"']+["']/i.test(tag);
  if (!hasWidth || !hasHeight) {
    const missing = [!hasWidth ? "width" : "", !hasHeight ? "height" : ""].filter(Boolean).join(" & ");
    fail(
      file,
      svgLine,
      "svg-missing-dimensions",
      `静态 SVG 根节点 <svg> 缺少显式 ${missing} 属性（Android 真机易栅格化异常）`,
    );
  }
}

// =========================================================================
// 7. Canvas hygiene:
//    - ZERO <canvas in miniprogram/pages/section/index.wxml (gold 走势 must stay pure SVG)
//    - share-poster-canvas in miniprogram/pages/detail/index.wxml must be gated by wx:if
// =========================================================================
{
  const sectionWxml = path.join(miniDir, "pages", "section", "index.wxml");
  if (fs.existsSync(sectionWxml)) {
    const raw = fs.readFileSync(sectionWxml, "utf8");
    const clean = stripWxmlComments(raw);
    const lines = clean.split("\n");
    const origLines = raw.split("\n");
    for (let i = 0; i < lines.length; i += 1) {
      if (/<canvas\b/i.test(lines[i])) {
        fail(
          sectionWxml,
          i + 1,
          "section-forbidden-canvas",
          `禁止在 pages/section/index.wxml 中使用 <canvas>（黄金走势等图表必须保持纯 SVG，杜绝真机白屏）: ${origLines[i].trim().slice(0, 120)}`,
        );
      }
    }
  }

  const detailWxml = path.join(miniDir, "pages", "detail", "index.wxml");
  if (fs.existsSync(detailWxml)) {
    const raw = fs.readFileSync(detailWxml, "utf8");
    const clean = stripWxmlComments(raw);
    const tagRe = /<\/?([a-zA-Z][\w:-]*)(\s[^>]*?)?\/?>/g;
    const stack = [];
    let m;
    while ((m = tagRe.exec(clean)) !== null) {
      const fullTag = m[0];
      const tagName = m[1].toLowerCase();
      const isClose = fullTag.startsWith("</");
      const isSelfClose = fullTag.endsWith("/>");
      if (isClose) {
        for (let k = stack.length - 1; k >= 0; k -= 1) {
          if (stack[k].tagName === tagName) {
            stack.splice(k);
            break;
          }
        }
        continue;
      }
      const wxIfMatch = /\bwx:(?:if|elif)\s*=\s*["']([^"']+)["']/.exec(fullTag);
      const wxIfExpr = wxIfMatch ? wxIfMatch[1] : "";
      if (tagName === "canvas" && /\bid\s*=\s*["']share-poster-canvas["']/.test(fullTag)) {
        const canvasLine = clean.slice(0, m.index).split("\n").length;
        const parent = stack.length > 0 ? stack[stack.length - 1] : null;
        const selfGated = Boolean(wxIfExpr);
        const parentPosterGated = Boolean(parent && parent.wxIfExpr && /poster/i.test(parent.wxIfExpr));
        if (!selfGated && !parentPosterGated) {
          fail(
            detailWxml,
            canvasLine,
            "ungated-poster-canvas",
            "share-poster-canvas 必须受 wx:if（如 wx:if=\"{{posterBusy}}\"）按需挂载，禁止常驻离屏原生 Canvas 占用显存与导致死锁",
          );
        }
      }
      if (!isSelfClose) {
        stack.push({ tagName, wxIfExpr });
      }
    }
  }

  // Workspace offscreen poster <canvas> must be strictly gated by wx:if and protected by timeout + onFail cleanup
  const wsWxml = path.join(miniDir, "pages", "workspace", "index.wxml");
  const wsJs = path.join(miniDir, "pages", "workspace", "index.js");
  if (fs.existsSync(wsWxml)) {
    const raw = fs.readFileSync(wsWxml, "utf8");
    const clean = stripWxmlComments(raw);
    const tagRe = /<\/?([a-zA-Z][\w:-]*)(\s[^>]*?)?\/?>/g;
    const stack = [];
    let canvasCount = 0;
    let m;
    while ((m = tagRe.exec(clean)) !== null) {
      const fullTag = m[0];
      const tagName = m[1].toLowerCase();
      const isClose = fullTag.startsWith("</");
      const isSelfClose = fullTag.endsWith("/>");
      if (isClose) {
        for (let k = stack.length - 1; k >= 0; k -= 1) {
          if (stack[k].tagName === tagName) {
            stack.splice(k);
            break;
          }
        }
        continue;
      }
      const wxIfMatch = /\bwx:(?:if|elif)\s*=\s*["']([^"']+)["']/.exec(fullTag);
      const wxIfExpr = wxIfMatch ? wxIfMatch[1] : "";
      if (tagName === "canvas") {
        canvasCount += 1;
        const canvasLine = clean.slice(0, m.index).split("\n").length;
        const selfGated = Boolean(wxIfExpr);
        const ancestorGated = stack.some((anc) => anc.wxIfExpr && /poster|canvas/i.test(anc.wxIfExpr));
        if (!selfGated && !ancestorGated) {
          fail(
            wsWxml,
            canvasLine,
            "ungated-workspace-canvas",
            "workspace 离屏海报 <canvas> 必须严格受 wx:if（如 wx:if=\"{{posterCanvasActive}}\"）按需挂载，禁止常驻离屏原生 Canvas",
          );
        }
      }
      if (!isSelfClose) {
        stack.push({ tagName, wxIfExpr });
      }
    }
    if (canvasCount === 0) {
      fail(wsWxml, null, "missing-workspace-poster-canvas", "pages/workspace/index.wxml 缺少按需挂载的离屏海报 <canvas>");
    }
  }
  if (fs.existsSync(wsJs)) {
    const rawWsJs = fs.readFileSync(wsJs, "utf8");
    const cleanWsJs = stripJs(rawWsJs, { stripStrings: false });
    const hasTimeoutGuard = /\bsetTimeout\s*\(/.test(cleanWsJs) && /\bclearTimeout\s*\(/.test(cleanWsJs);
    const hasCanvasReset = /posterCanvasActive\s*:\s*false/.test(cleanWsJs) && /posterBusy\s*:\s*false/.test(cleanWsJs);
    const hasFailHandler = /\bonFail\b/.test(cleanWsJs);
    if (!hasTimeoutGuard || !hasCanvasReset || !hasFailHandler) {
      fail(
        wsJs,
        null,
        "workspace-poster-timeout-guard",
        `workspace 离屏海报绘制缺少完整防死锁超时保护 (setTimeout/clearTimeout=${hasTimeoutGuard}, reset=${hasCanvasReset}, onFail=${hasFailHandler})`,
      );
    }
  }
}

// =========================================================================
// 8. Main package bloat guard, QR asset compression budget & preloadRule hygiene
// =========================================================================
{
  const appJsonPath = path.join(miniDir, "app.json");
  const appJson = JSON.parse(fs.readFileSync(appJsonPath, "utf8"));
  const subRoots = new Set((appJson.subpackages || appJson.subPackages || []).map((s) => String(s.root || "").replace(/\/+$/, "")));
  const mePreload = appJson.preloadRule?.["pages/me/index"]?.packages || [];
  if (!mePreload.includes("workspace") || mePreload.includes("legal") || mePreload.includes("communityTerms")) {
    fail(
      appJsonPath,
      null,
      "me-preload-hygiene",
      `pages/me/index preloadRule 应优先预载 workspace 与 community 并移除低频 legal/communityTerms (实际: ${JSON.stringify(mePreload)})`,
    );
  }

  const MAIN_PKG_BUDGET_BYTES = 1650 * 1024;
  const ignoreMainRel = new Set(["data/live-snapshot.js", "package.json", "project.config.json", "README.md"]);
  let mainPkgBytes = 0;
  function sumMainPkg(dir, rel = "") {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (ent.name === ".DS_Store" || ent.name === "node_modules") continue;
      const r = rel ? `${rel}/${ent.name}` : ent.name;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        if (subRoots.has(r)) continue;
        sumMainPkg(full, r);
      } else {
        if (ignoreMainRel.has(r) || /live-snapshot\.js$/.test(r)) continue;
        mainPkgBytes += fs.statSync(full).size;
      }
    }
  }
  sumMainPkg(miniDir);
  if (mainPkgBytes > MAIN_PKG_BUDGET_BYTES) {
    fail(
      appJsonPath,
      null,
      "main-pkg-bloat",
      `主包总体积 ${(mainPkgBytes / 1024).toFixed(1)} KiB 超出 0.8.7 门禁上限 ${(MAIN_PKG_BUDGET_BYTES / 1024).toFixed(0)} KiB，请核查是否引入大资源或未分包代码`,
    );
  }

  const qrChecks = [
    ["assets/offers/community-wechat.jpg", 45 * 1024],
    ["assets/offers/a-open-account.png", 20 * 1024],
  ];
  for (const [rel, maxBytes] of qrChecks) {
    const abs = path.join(miniDir, rel);
    if (!fs.existsSync(abs)) {
      fail(abs, null, "qr-asset-missing", `缺少二维码资源 ${rel}`);
    } else {
      const sz = fs.statSync(abs).size;
      if (sz > maxBytes) {
        fail(
          abs,
          null,
          "qr-asset-bloat",
          `二维码资源 ${rel} 体积 ${(sz / 1024).toFixed(1)} KiB 超过压缩预算 ${(maxBytes / 1024).toFixed(0)} KiB`,
        );
      }
    }
  }
}

if (failures.length > 0) {
  console.error(`\n❌ UI 卫生与合规红线自动复核失败：共 ${failures.length} 处问题`);
  failures.forEach((msg, idx) => {
    console.error(`  ${String(idx + 1).padStart(2, "0")}. ${msg}`);
  });
  process.exit(1);
}

console.log(
  `✅ UI 卫生、WXSS 编译器兼容与合规红线复核通过：` +
    `已扫描 ${wxssFiles.length} 个 WXSS · ${pageJsFiles.length} 个页面 JS · ${allTextFiles.length} 个小程序源文件 · ` +
    `${assetSvgFiles.length} 个静态 SVG · 4 页 iOS consultOnlyMode 门控 · community 单一配置源 · 零裸navigateTo/零utf8-SVG/零section-canvas`,
);
