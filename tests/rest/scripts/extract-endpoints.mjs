/**
 * 从 nodeServer/consts/router.ts 提取 NodeIPCServerUrl 端点清单
 *
 * 过滤排除项（定制化 Agent / 图片视频音乐 / 桌面环境依赖等），
 * 输出 tests/rest/endpoints.json 供 01-endpoints.spec.ts 存活探测使用。
 * 端点随代码演进后重跑：node tests/rest/scripts/extract-endpoints.mjs
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = resolve(fileURLToPath(import.meta.url), '..');

// 测试范围内端点前缀（aiRuntime 相关，见 proposal.md「范围」）
const INCLUDE_PREFIXES = [
  '/ai',
  '/app/ai',
  '/edge/ai',
  '/terminal/ai',
  '/mcp',
  '/skill-manager',
  '/prompt',
  '/translate',
  '/system/global',
];

// 范围内仍需排除的前缀（定制化 Agent / 图片视频音乐 / 桌面环境等）
const EXCLUDE_PREFIXES = [
  '/openclaw/',
  '/ai/subagent',
  '/ai/feature-agent',
  '/ai/aiKK',
  '/ai/image',
  '/ai/video',
  '/ai/music',
  '/ai/media',
  '/desktop/ai',
  '/wallpaper/ai',
  '/public-api',
  '/socket',
  '/message',
];

/** 提取全文件中以 '/' 开头的路径字面量（覆盖 NodeIPCServerUrl 与 PublicNodeIPCServerUrl） */
function extractEndpoints(source) {
  const paths = [];
  for (const line of source.split('\n')) {
    const m = line.match(/=\s*['"]([^'"]+)['"]\s*,?\s*$/);
    if (m && m[1].startsWith('/')) {
      paths.push(m[1]);
    }
  }
  return paths;
}

const routerFile = resolve(
  __dirname,
  '../../../src/main/utils/nodeServer/consts/router.ts',
);
const source = readFileSync(routerFile, 'utf-8');
const all = extractEndpoints(source);
// 白名单：仅保留 aiRuntime 相关前缀
const inScope = all.filter((p) =>
  INCLUDE_PREFIXES.some((prefix) => p.startsWith(prefix)),
);
const filtered = inScope
  .filter((p) => !EXCLUDE_PREFIXES.some((prefix) => p.startsWith(prefix)))
  .filter((p, i, arr) => arr.indexOf(p) === i)
  .sort();

const outFile = resolve(__dirname, '../endpoints.json');
writeFileSync(outFile, JSON.stringify(filtered, null, 2) + '\n', 'utf-8');
console.log(
  `已提取 ${all.length} 个端点，过滤后保留 ${filtered.length} 个 → ${outFile}`,
);
