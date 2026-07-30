/**
 * 二进制环境变量工具
 * 提供二进制搜索路径、PATH 合并等环境变量工具
 */
import { delimiter, join, resolve } from 'path';
import { homedir } from 'os';
import { existsSync, mkdirSync } from 'fs';

/**
 * 获取运行时二进制目录（cherry.bin 等价）
 * 路径：~/.yuan-platform/bin
 */
export function getRuntimeBinDir(): string {
  const dir = resolve(join(homedir(), '.yuan-platform', 'bin'));
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
  return dir;
}

/**
 * 获取 shims 目录
 * 路径：~/.yuan-platform/bin/shims
 */
export function getBinaryShimsDir(): string {
  return join(getRuntimeBinDir(), 'shims');
}

/**
 * 获取二进制搜索路径列表（按优先级顺序）
 * 1. shims 目录
 * 2. 运行时二进制目录（cherry.bin）
 */
export function getBinarySearchDirs(): string[] {
  return [getBinaryShimsDir(), getRuntimeBinDir()];
}

/**
 * 获取二进制执行环境变量
 * 当前不需要 mise，返回空对象
 * 后续 mise 启用后可在此注入 MISE_* 环境变量
 */
export function getBinaryExecutionEnv(): Record<string, string> {
  return {};
}

/**
 * 去重 PATH 段
 */
export function dedupePathSegments(pathStr: string): string {
  const segments = pathStr.split(delimiter);
  const seen = new Set<string>();
  const result: string[] = [];
  for (const seg of segments) {
    const normalized = resolve(seg);
    if (!seen.has(normalized)) {
      seen.add(normalized);
      result.push(seg);
    }
  }
  return result.join(delimiter);
}

/**
 * 合并二进制搜索目录到现有 PATH
 * @param existingPath - 现有的 PATH 值
 * @returns 合并后的 PATH
 */
export function mergeBinaryExecutionEnv(existingPath: string): string {
  const searchDirs = getBinarySearchDirs();
  const merged = [...searchDirs, existingPath];
  return dedupePathSegments(merged.join(delimiter));
}

/**
 * 获取完整的二进制执行环境（PATH + 自定义环境变量）
 * @returns 环境变量对象
 */
export function getBinaryEnv(): Record<string, string> {
  return {
    PATH: mergeBinaryExecutionEnv(process.env.PATH || ''),
    ...getBinaryExecutionEnv(),
  };
}

export default {
  getRuntimeBinDir,
  getBinaryShimsDir,
  getBinarySearchDirs,
  getBinaryExecutionEnv,
  mergeBinaryExecutionEnv,
  getBinaryEnv,
  dedupePathSegments,
};