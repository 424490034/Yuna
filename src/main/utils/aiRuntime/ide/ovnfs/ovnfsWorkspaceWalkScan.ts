/**
 * OVNFS 工作区遍历扫描辅助
 *
 * 职责：提供上限归一、忽略匹配、隐藏判断与目录/文件元数据读取，
 * 不负责整体遍历编排。
 */
import type { Dirent } from 'node:fs';
import fs from 'node:fs/promises';

/** 默认最大深度 */
export const DEFAULT_MAX_DEPTH = 8;

/** 默认最大条目数 */
export const DEFAULT_MAX_ENTRIES = 2000;

/** 默认最大字节数 */
export const DEFAULT_MAX_BYTES = 8 * 1024 * 1024;

/** 把未知上限归一为非负整数 */
export function normalizeLimit(value: number | undefined, fallback: number): number {
  if (value === undefined) return fallback;
  if (!Number.isFinite(value)) return fallback;
  return Math.max(0, Math.floor(value));
}

/** 按代码单元比较名称，保证跨区域设置稳定 */
function compareNames(a: Dirent, b: Dirent): number {
  if (a.name === b.name) return 0;
  return a.name < b.name ? -1 : 1;
}

/** 归一忽略列表为 POSIX 相对路径集合 */
export function normalizeIgnoreList(ignore: readonly string[] | undefined): string[] {
  const result: string[] = [];
  for (const item of ignore ?? []) {
    const normalized = item.trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '');
    if (normalized && !result.includes(normalized)) result.push(normalized);
  }
  return result;
}

/** 判断条目是否命中忽略列表 */
export function isIgnored(ignore: readonly string[], relativePath: string, name: string): boolean {
  return ignore.some((item) => name === item || relativePath === item || relativePath.startsWith(`${item}/`));
}

/** 判断名称是否为隐藏条目 */
export function isHiddenName(name: string): boolean {
  return name.startsWith('.');
}

/** 安全读取目录条目，失败时按空目录处理 */
export async function readDirectory(absolutePath: string): Promise<Dirent[]> {
  try {
    const entries = await fs.readdir(absolutePath, { withFileTypes: true });
    return entries.sort(compareNames);
  } catch {
    return [];
  }
}

/** 读取文件或链接大小，失败时返回 0 */
export async function readSize(absolutePath: string): Promise<number> {
  try {
    const stat = await fs.lstat(absolutePath);
    return stat.size;
  } catch {
    return 0;
  }
}
