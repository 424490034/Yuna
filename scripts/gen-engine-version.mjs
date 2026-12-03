// 从 build/ide-tool-poc/package.json 生成引擎版本派生常量，避免主进程与脚本多点硬编码漂移
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { APP_ROOT, ENGINE_PACKAGE, ENGINE_VERSION_MANIFEST, resolveEngineVersion } from './lib/engine-version.mjs';

/** 生成文件路径 */
const OUT_PATH = path.join(
  APP_ROOT,
  'src',
  'main',
  'utils',
  'ai',
  'tools',
  'ide',
  'engineVersion.generated.ts',
);

/**
 * 渲染生成文件内容
 * @param {string} version 引擎版本
 * @returns {string} TypeScript 源码
 */
function render(version) {
  return [
    '// info 引擎版本派生常量：由 scripts/gen-engine-version.mjs 从 build/ide-tool-poc/package.json 生成，请勿手改',
    '',
    '/** 引擎包名 */',
    `export const ENGINE_PACKAGE_NAME = '${ENGINE_PACKAGE}';`,
    '',
    '/** 随 IDE worker 交付的目标引擎版本 */',
    `export const EXPECTED_ENGINE_VERSION = '${version}';`,
    '',
  ].join('\n');
}

const version = resolveEngineVersion(APP_ROOT);
mkdirSync(path.dirname(OUT_PATH), { recursive: true });
writeFileSync(OUT_PATH, render(version), 'utf8');
console.log(`[gen-engine-version] 已从 ${ENGINE_VERSION_MANIFEST} 生成 ${version}`);
