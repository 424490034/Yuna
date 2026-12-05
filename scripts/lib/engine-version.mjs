// 引擎版本单一来源：统一从 build/ide-tool-poc/package.json 读取目标版本，供构建与校验脚本派生使用
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** 引擎包名 */
export const ENGINE_PACKAGE = '@oh-my-pi/pi-coding-agent';

/** 版本清单相对仓库根的路径（唯一版本来源） */
export const ENGINE_VERSION_MANIFEST = 'build/ide-tool-poc/package.json';

/** 仓库根目录（脚本位于 scripts/lib 下） */
export const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** 精确三段版本号 */
const EXACT_VERSION_RE = /^\d+\.\d+\.\d+$/;

/**
 * 判断是否为精确三段版本号（排除 ^/~ 等范围写法）
 * @param {unknown} value 待判断值
 * @returns {boolean} 是否精确版本号
 */
export function isExactVersion(value) {
  return typeof value === 'string' && EXACT_VERSION_RE.test(value.trim());
}

/**
 * 从指定清单文件读取引擎版本
 * @param {string} manifestPath 清单文件路径
 * @returns {string | null} 精确版本号；缺失、损坏或非精确版本返回 null
 */
export function readManifestEngineVersion(manifestPath) {
  if (!existsSync(manifestPath)) return null;
  try {
    const parsed = JSON.parse(readFileSync(manifestPath, 'utf8'));
    const version = parsed?.dependencies?.[ENGINE_PACKAGE];
    return isExactVersion(version) ? version.trim() : null;
  } catch {
    return null;
  }
}

/**
 * 读取仓库内唯一版本来源的引擎版本
 * @param {string} [appRoot] 仓库根目录
 * @returns {string | null} 精确版本号；不可用时返回 null
 */
export function readPocEngineVersion(appRoot = APP_ROOT) {
  return readManifestEngineVersion(path.join(appRoot, ENGINE_VERSION_MANIFEST));
}

/**
 * 解析仓库内唯一版本来源的引擎版本，缺失或非法时 fail-loud
 * @param {string} [appRoot] 仓库根目录
 * @returns {string} 精确版本号
 */
export function resolveEngineVersion(appRoot = APP_ROOT) {
  const version = readPocEngineVersion(appRoot);
  if (!version) {
    throw new Error(
      `无法从 ${ENGINE_VERSION_MANIFEST} 解析 ${ENGINE_PACKAGE} 的精确版本（需 x.y.z），请确认该清单存在且依赖声明正确`,
    );
  }
  return version;
}
