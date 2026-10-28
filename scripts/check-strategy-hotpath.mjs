/**
 * 热路径黑名单校验：策略事件总线禁止挂点到流式内环
 *
 * 检查项：
 *   黑名单文件（SSE/流解析、delta 流适配、工具调用内环、消息构建、provider
 *   调用执行体）必须零 import strategy-events——事件总线只允许挂
 *   off-热路径点位（轮前/轮末收口/错误分支/压缩判定）。
 *
 * 用法: node scripts/check-strategy-hotpath.mjs
 * 退出码: 0=通过, 1=有错误
 */
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';

const rootDir = process.cwd();

// ── 热路径黑名单（仓库相对路径，posix 分隔） ──────────────────────────
// 对应设计稿性能边界 §7：SSE/stream 解析、delta 处理、工具调用内环、
// 消息构建主体、provider 调用执行体成功路径。
const HOTPATH_FILES = [
  // SSE / 流解析
  'src/main/utils/aiRuntime/core/nativeSseParser.ts',
  'src/main/utils/aiRuntime/core/nativeResponsesSseParser.ts',
  // delta 流适配 / 流收集
  'src/main/utils/aiRuntime/core/chatStreamAdapter.ts',
  'src/main/utils/aiRuntime/core/streamCollector.ts',
  // 工具调用内环（工具定义适配）
  'src/main/utils/aiRuntime/core/toolAdapter.ts',
  // 消息构建主体
  'src/main/utils/aiRuntime/core/messageBuilder.ts',
  // provider 调用执行体
  'src/main/utils/aiRuntime/core/nativeLanguageModel.ts',
  'src/main/utils/aiRuntime/core/nativeResponsesLanguageModel.ts',
];

// ── 引用匹配：import/require/动态 import/export-from 语句中的 strategy-events ──
// 不带 g 标志：test() 仅做存在性判定，避免 lastIndex 跨文件残留漏检
const STRATEGY_IMPORT_RE =
  /(?:from|require|projectRequire(?:\.resolve)?|import)\s*\(?\s*['"][^'"]*strategy-events/;

// ── 执行检查 ─────────────────────────────────────────────────────────
let hasErrors = false;

for (const relPath of HOTPATH_FILES) {
  const fullPath = join(rootDir, ...relPath.split('/'));
  if (!existsSync(fullPath)) {
    console.error(`[错误] 黑名单文件不存在，请更新脚本内清单: ${relPath}`);
    hasErrors = true;
    continue;
  }
  const content = readFileSync(fullPath, 'utf-8');
  if (STRATEGY_IMPORT_RE.test(content)) {
    console.error(`[错误] 热路径文件禁止引入 strategy-events: ${relPath}`);
    hasErrors = true;
  }
}

if (hasErrors) {
  console.error('\n存在热路径黑名单违规，请将策略事件挂点移出流式内环。');
  process.exit(1);
} else {
  console.log('✓ 热路径黑名单文件零 strategy-events 引用');
  process.exit(0);
}
