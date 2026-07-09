#!/usr/bin/env node

/**
 * bundle-autopilot-iife.mjs
 *
 * 将 AutoPilot RPC 源码打包为 IIFE 产物，注入 Edge WebView 后挂载 window.__ap_rpc__。
 *
 * 入口：src/main/utils/aiRuntime/agents/edge/autopilot-src/web/rpc-iife-entry.ts
 * 产物：resources/autopilot-v2-web-rpc.js
 *
 * 设计：
 * - bundle:true 全依赖内联（autopilot-src 自维护，已剔除 typebox / tool-params 依赖）
 * - format:iife + globalName:AutoPilotRpc（入口仅执行副作用，不导出值）
 * - platform:browser + target:chrome130（对齐 browserslist）
 *
 * 使用：pnpm run build:autopilot-iife
 */
import { build } from 'esbuild';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { statSync } from 'fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT = join(__dirname, '..');

/** IIFE 入口源文件 */
const ENTRY = join(
  ROOT,
  'src/main/utils/aiRuntime/agents/edge/autopilot-src/web/rpc-iife-entry.ts',
);
/** IIFE 产物输出路径（随仓库版本管理，由 AutoPilotBridge 读取注入） */
const OUT = join(ROOT, 'resources/autopilot-v2-web-rpc.js');

console.log('📦 构建 AutoPilot RPC IIFE...');
console.log('   入口:', ENTRY);
console.log('   输出:', OUT);

try {
  const result = await build({
    entryPoints: [ENTRY],
    bundle: true,
    minify: true,
    format: 'iife',
    globalName: 'AutoPilotRpc',
    target: 'chrome130',
    platform: 'browser',
    outfile: OUT,
    legalComments: 'none',
    logLevel: 'info',
    write: true,
  });

  // info 输出产物体积，便于核对 < 100KB gzip 目标
  const size = statSync(OUT).size;
  const gzipApprox = Math.round(size / 3); // info 粗略估算（实际 gzip 比约 1:3）
  console.log(`✅ 构建完成: ${size} bytes (${(size / 1024).toFixed(1)} KB), gzip 估算 ~${(gzipApprox / 1024).toFixed(1)} KB`);

  if (result.warnings.length > 0) {
    console.warn(`⚠️  ${result.warnings.length} 条警告`);
  }
} catch (err) {
  console.error('❌ AutoPilot RPC IIFE 构建失败:', err instanceof Error ? err.message : err);
  process.exit(1);
}
