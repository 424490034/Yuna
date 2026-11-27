/**
 * pathContainmentCore — 根目录包含判定与安全拼接（纯核心）。
 *
 * 判定在 realpath 归一化后的路径上进行：符号链接会被解析，因此越界与链接逃逸都判为
 * 根外；相对结果只有独立 `..` 段或绝对路径才算越界，`..name` 这类以两点开头的子项
 * 仍在根内。Windows 下比较大小写不敏感，避免同盘不同大小写被误判。
 */

import * as fs from 'node:fs';
import * as path from 'node:path';

/** 路径包含判定选项 */
export interface PathContainmentOptions {
  /** 目标尚不存在时，经最深的已存在祖先解析，保留缺失后缀 */
  throughMissing?: boolean;
  /** 平台（缺省取 process.platform，单测可注入） */
  platform?: NodeJS.Platform;
}

/**
 * 解析等价真实路径：存在则取 realpath，缺失时按需经由最深已存在祖先拼接。
 * @param inputPath 输入路径
 * @param options 解析选项
 * @returns 归一化后的路径
 */
function resolveEquivalentPath(inputPath: string, options: PathContainmentOptions): string {
  const resolved = path.resolve(inputPath);
  try {
    return fs.realpathSync(resolved);
  } catch {
    if (!options.throughMissing) return resolved;
  }
  const missing: string[] = [];
  let current = resolved;
  for (;;) {
    const parent = path.dirname(current);
    if (parent === current) return resolved;
    missing.unshift(path.basename(current));
    current = parent;
    try {
      return path.join(fs.realpathSync(current), ...missing);
    } catch {
      // 继续向上寻找已存在祖先
    }
  }
}

/**
 * 归一化为比较用路径（解析符号链接，Windows 转小写）。
 * @param inputPath 输入路径
 * @param options 解析选项
 * @returns 比较用路径
 */
function comparablePath(inputPath: string, options: PathContainmentOptions): string {
  const resolved = resolveEquivalentPath(inputPath, options);
  const platform = options.platform ?? process.platform;
  return platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/**
 * 比较两个已归一化路径，返回候选相对根的路径；越界返回 null。
 * 仅独立 `..` 段或绝对结果算越界，`..name` 子项仍在根内。
 * @param normalizedRoot 已归一化根目录
 * @param normalizedCandidate 已归一化候选路径
 * @returns 相对路径（根自身为空串）或 null
 */
export function relativePathWithinNormalizedRoot(
  normalizedRoot: string,
  normalizedCandidate: string,
): string | null {
  const relative = path.relative(normalizedRoot, normalizedCandidate);
  // `..name` 是子项，只有独立 `..` 段才离开根目录
  if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    return null;
  }
  return relative;
}

/**
 * 判定候选路径是否位于根目录内（含根自身），解析符号链接。
 * @param root 根目录
 * @param candidate 候选路径
 * @param options 解析选项
 * @returns 是否在根内
 */
export function isPathWithinRoot(
  root: string,
  candidate: string,
  options: PathContainmentOptions = {},
): boolean {
  const normalizedRoot = comparablePath(root, options);
  const normalizedCandidate = comparablePath(candidate, options);
  return relativePathWithinNormalizedRoot(normalizedRoot, normalizedCandidate) !== null;
}

/**
 * 候选路径相对根目录的路径；越界、链接逃逸或与根等价时返回 null。
 * @param root 根目录
 * @param candidate 候选路径
 * @param options 解析选项
 * @returns 相对路径或 null
 */
export function relativePathWithinRoot(
  root: string,
  candidate: string,
  options: PathContainmentOptions = {},
): string | null {
  const normalizedRoot = comparablePath(root, options);
  const normalizedCandidate = comparablePath(candidate, options);
  return relativePathWithinNormalizedRoot(normalizedRoot, normalizedCandidate) || null;
}

/**
 * 断言候选路径在根内并返回解析后的绝对路径；越界或符号链接逃逸抛错。
 * @param root 根目录
 * @param candidate 候选路径（可为相对或绝对）
 * @param options 解析选项
 * @returns 解析后的绝对路径
 */
export function resolveWithinRoot(
  root: string,
  candidate: string,
  options: PathContainmentOptions = {},
): string {
  const resolved = path.resolve(root, candidate);
  if (!isPathWithinRoot(root, resolved, options)) {
    throw new Error('路径超出允许的根目录');
  }
  return resolveEquivalentPath(resolved, options);
}
