#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const rawArgs = process.argv.slice(2);
let skipGate = false;
let flagVersion = "";
let flagDesc = "";
const posArgs = [];
for (let i = 0; i < rawArgs.length; i += 1) {
  const arg = rawArgs[i];
  if (arg === "--skip-gate") {
    skipGate = true;
  } else if ((arg === "--version" || arg === "-v") && i + 1 < rawArgs.length) {
    flagVersion = rawArgs[++i];
  } else if (arg.startsWith("--version=")) {
    flagVersion = arg.slice("--version=".length);
  } else if ((arg === "--desc" || arg === "-d") && i + 1 < rawArgs.length) {
    flagDesc = rawArgs[++i];
  } else if (arg.startsWith("--desc=")) {
    flagDesc = arg.slice("--desc=".length);
  } else {
    posArgs.push(arg);
  }
}
const version = flagVersion || posArgs[0] || "0.8.4";
const desc =
  flagDesc ||
  (flagVersion ? posArgs.join(" ") : posArgs.slice(1).join(" ")) ||
  "0.8.4 自动复核门禁全绿版本发布";
const cli = process.env.WECHAT_CLI_PATH || "/Applications/wechatwebdevtools.app/Contents/MacOS/cli";
const logDir = resolve(root, ".tmp-preview");
mkdirSync(logDir, { recursive: true });
const receiptPath = resolve(logDir, "last-sim-gate.json");
const MAX_SIM_GATE_AGE_MS = 30 * 60 * 1000;

function runGateStep(label, scriptRel) {
  console.log(`\n[Pre-Upload Gate] 运行 ${label} (${scriptRel})...`);
  const res = spawnSync(process.execPath, [resolve(root, scriptRel)], {
    cwd: root,
    encoding: "utf8",
    stdio: "inherit",
  });
  if (res.status !== 0) {
    console.error(`\n❌ 上传已拦截：${label} 未通过（退出码 ${res.status ?? 1}）。`);
    console.error("请先修复上述报错后重试（紧急跳过请显式传入 --skip-gate）。");
    process.exit(1);
  }
}

function verifySimGateReceipt() {
  console.log(`\n[Pre-Upload Gate] 核验双线程模拟器视觉回归回执 (${receiptPath})...`);
  if (!existsSync(receiptPath)) {
    console.error("\n❌ 上传已拦截：未找到双线程模拟器通行回执 .tmp-preview/last-sim-gate.json。");
    console.error("请先运行 npm run audit:sim 并全部通过后再上传（紧急跳过请显式传入 --skip-gate）。");
    process.exit(1);
  }
  let receipt;
  try {
    receipt = JSON.parse(readFileSync(receiptPath, "utf8"));
  } catch (err) {
    console.error(`\n❌ 上传已拦截：无法解析通行回执 JSON (${err.message})。请重新运行 npm run audit:sim。`);
    process.exit(1);
  }
  if (receipt?.passed !== true) {
    console.error(`\n❌ 上传已拦截：通行回执显示 passed=${JSON.stringify(receipt?.passed)}，并非通过状态。请重新运行 npm run audit:sim。`);
    process.exit(1);
  }
  const tsMs = Date.parse(String(receipt.timestamp || ""));
  if (!Number.isFinite(tsMs)) {
    console.error(`\n❌ 上传已拦截：通行回执缺少有效 timestamp (${JSON.stringify(receipt.timestamp)})。请重新运行 npm run audit:sim。`);
    process.exit(1);
  }
  const ageMs = Date.now() - tsMs;
  if (ageMs < -60_000 || ageMs > MAX_SIM_GATE_AGE_MS) {
    const mins = (ageMs / 60_000).toFixed(1);
    console.error(
      `\n❌ 上传已拦截：双线程模拟器通行回执已过期（距今 ${mins} 分钟，超过 30 分钟有效期；timestamp=${receipt.timestamp}）。`,
    );
    console.error("请重新运行 npm run audit:sim 刷新验证回执后再上传（紧急跳过请显式传入 --skip-gate）。");
    process.exit(1);
  }
  console.log(
    `✅ 模拟器通行回执有效：timestamp=${receipt.timestamp}（距今 ${(ageMs / 60_000).toFixed(1)} 分钟），` +
      `gitHead=${String(receipt.gitHead || "unknown").slice(0, 12)}，覆盖 ${(receipt.pagesChecked || []).length} 个页面视图`,
  );
}

if (skipGate) {
  console.warn("⚠️ 已传入 --skip-gate，跳过上传前 UI 卫生 / 数据准确性 / 双线程模拟器回归门禁！");
} else {
  runGateStep("UI 卫生与合规红线复核", "scripts/audit-ui-hygiene.mjs");
  runGateStep("全站数据准确性与跨页一致性复核", "scripts/audit-data-accuracy.mjs");
  verifySimGateReceipt();
  console.log("\n✅ 上传前三大自动复核门禁全部通过，开始执行微信开发者工具上传...\n");
}

const logPath = resolve(logDir, `upload-${version}.log`);
const startedAt = Date.now();

const result = spawnSync(
  cli,
  ["upload", "--project", root, "-v", version, "-d", desc, "-i", logPath],
  { encoding: "utf8", stdio: "inherit" },
);

if (result.status !== 0) {
  process.exit(result.status ?? 1);
}

// 开发者工具编译失败（比如记着一个已删的临时文件）时 CLI 照样返回 0；
// 只有本次写出了上传信息文件才算传上去了，不然别打印「完成」。
if (!existsSync(logPath) || statSync(logPath).mtimeMs < startedAt - 1000) {
  console.error(`小程序开发版上传失败：${version}，没有生成本次上传日志，看上面的报错`);
  process.exit(1);
}

console.log(`小程序开发版上传完成：${version}，日志 ${logPath}`);
