// 生成宿主 VS Code 引擎版本常量：读取扩展宿主依赖包的 product 产物，输出到 src 下的 generated 文件。
// 依赖升级（pnpm install）后由 postinstall 自动执行，消除手写常量与宿主实际版本漂移。
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** 仓库根目录 */
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** product 产物路径（扩展宿主实际运行的 VS Code 内核版本来源） */
const PRODUCT_PATH = resolve(
  repoRoot,
  'node_modules/@codingame/monaco-vscode-api/vscode/src/vs/platform/product/common/product.js',
);

/** 生成文件输出路径 */
const OUT_PATH = resolve(
  repoRoot,
  'src/main/utils/aiRuntime/ide/extensions/extEngineVersion.generated.ts',
);

/** 渲染 generated 文件内容（tab 缩进，与 src 约定一致） */
function render(version, commit) {
  return [
    '/**',
    ' * extEngineVersion.generated — 宿主 VS Code 引擎版本常量（生成产物，请勿手改）。',
    ' *',
    ' * 由 scripts/gen-ext-engine-version.mjs 读取扩展宿主依赖包 @codingame/monaco-vscode-api',
    ' * 的 product 产物生成；依赖升级后由 postinstall 自动刷新，避免手写常量与宿主实际版本漂移。',
    ' */',
    '',
    '/** 扩展宿主实际运行的 VS Code 内核版本（engines.vscode 判定口径） */',
    `export const HOST_VSCODE_ENGINE_VERSION = '${version}';`,
    '',
    '/** 对应的 VS Code 源码 commit（升级核对用） */',
    `export const HOST_VSCODE_COMMIT = '${commit}';`,
    '',
  ].join('\n');
}

/** 主流程：解析 product 产物 → 生成常量文件；源缺失时保留现有文件（非致命） */
function main() {
  if (!existsSync(PRODUCT_PATH)) {
    console.warn('[gen-ext-engine-version] 未找到 product 产物，保留现有生成文件（生产安装场景属正常）');
    return;
  }
  const source = readFileSync(PRODUCT_PATH, 'utf8');
  const versionMatch = /\bversion:\s*'([^']+)'/.exec(source);
  if (!versionMatch) {
    console.error('[gen-ext-engine-version] 无法从 product 产物解析 version');
    process.exit(1);
  }
  const commitMatch = /\bcommit:\s*'([0-9a-f]+)'/i.exec(source);
  const version = versionMatch[1];
  const commit = commitMatch ? commitMatch[1] : '';
  mkdirSync(dirname(OUT_PATH), { recursive: true });
  writeFileSync(OUT_PATH, render(version, commit), 'utf8');
  console.log(`[gen-ext-engine-version] 已生成 ${version}${commit ? ` (${commit.slice(0, 8)})` : ''}`);
}

main();
