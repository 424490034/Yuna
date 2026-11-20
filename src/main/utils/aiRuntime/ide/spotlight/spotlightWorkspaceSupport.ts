/**
 * Spotlight 工作区遍历辅助：路径约束、作用域解析、目录项分类与循环阻断。
 * 仅做本地文件系统元数据读取，不联网、不读取文件内容。
 */

import type { Dirent } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import path from 'node:path';

/** 目录项分类结果 */
export interface ClassifiedEntry {
  /** 条目类型 */
  kind: 'file' | 'dir' | 'other';
  /** 真实路径（普通文件为本身，链接为目标） */
  realPath: string;
}

/** 已解析的作用域 */
export interface ResolvedScope {
  /** 目录绝对路径 */
  abs: string;
  /** 相对根目录的斜杠路径 */
  rel: string;
  /** 目录真实路径 */
  real: string;
}

/**
 * 稳定文本比较（按字符编码，避免区域设置差异）。
 * @param left 左值
 * @param right 右值
 * @returns 比较结果
 */
export function compareText(left: string, right: string): number {
  if (left < right) {
    return -1;
  }
  if (left > right) {
    return 1;
  }
  return 0;
}

/**
 * 转换路径分隔符为斜杠。
 * @param value 原始路径
 * @returns 斜杠路径
 */
function toPosix(value: string): string {
  return value.replace(/\\/g, '/');
}

/**
 * 收敛可选整数上限。
 * @param value 原始值
 * @param fallback 缺省值
 * @param min 下界
 * @returns 收敛后的整数
 */
export function resolveLimit(value: number | undefined, fallback: number, min: number): number {
  // info 非有限值回落到缺省值，避免 NaN 破坏循环边界
  if (value === undefined || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(min, Math.floor(value));
}

/**
 * 判定目标路径是否位于根目录内（含根本身）。
 * @param rootAbs 根目录绝对路径
 * @param targetAbs 目标绝对路径
 * @returns 是否在根内
 */
function isWithin(rootAbs: string, targetAbs: string): boolean {
  const rel = path.relative(rootAbs, targetAbs);
  if (rel === '') {
    return true;
  }
  if (path.isAbsolute(rel)) {
    return false;
  }
  // info 仅首段为 .. 才算越界，避免误伤 ..foo 这类普通名称
  return rel.split(path.sep)[0] !== '..';
}

/**
 * 判定名称是否为隐藏项。
 * @param name 名称
 * @returns 是否以点开头
 */
export function isHiddenName(name: string): boolean {
  return name.startsWith('.');
}

/**
 * 解析相对作用域并校验其真实路径位于根内。
 * @param rootAbs 根目录绝对路径
 * @param rootReal 根目录真实路径
 * @param scope 相对作用域
 * @returns 解析结果（越界、绝对路径或非目录时为 null）
 */
export async function resolveScope(
  rootAbs: string,
  rootReal: string,
  scope: string | undefined,
): Promise<ResolvedScope | null> {
  const raw = scope?.trim() ?? '';
  if (raw === '') {
    return { abs: rootAbs, rel: '', real: rootReal };
  }
  if (path.isAbsolute(raw)) {
    return null;
  }
  const target = path.resolve(rootAbs, raw);
  if (!isWithin(rootAbs, target)) {
    return null;
  }
  try {
    const real = await realpath(target);
    const info = await stat(real);
    if (!isWithin(rootReal, real) || !info.isDirectory()) {
      return null;
    }
    return { abs: target, rel: toPosix(path.relative(rootAbs, target)), real };
  } catch {
    return null;
  }
}

/**
 * 分类目录项并解析符号链接策略。
 * @param entry readdir 目录项
 * @param abs 条目绝对路径
 * @param rootReal 根目录真实路径
 * @param followLinks 是否跟随符号链接
 * @returns 分类结果（跳过时为 null）
 */
export async function classifyEntry(
  entry: Dirent,
  abs: string,
  rootReal: string,
  followLinks: boolean,
): Promise<ClassifiedEntry | null> {
  if (entry.isSymbolicLink()) {
    // info 跳过策略下所有链接均不纳入
    if (!followLinks) {
      return null;
    }
    try {
      const real = await realpath(abs);
      // info 链接目标必须仍在根内，防止经由链接读取根外文件
      if (!isWithin(rootReal, real)) {
        return null;
      }
      const info = await stat(real);
      if (info.isDirectory()) {
        return { kind: 'dir', realPath: real };
      }
      if (info.isFile()) {
        return { kind: 'file', realPath: real };
      }
      return { kind: 'other', realPath: real };
    } catch {
      return null;
    }
  }
  if (entry.isDirectory()) {
    try {
      return { kind: 'dir', realPath: await realpath(abs) };
    } catch {
      return null;
    }
  }
  if (entry.isFile()) {
    return { kind: 'file', realPath: abs };
  }
  return { kind: 'other', realPath: abs };
}

/**
 * 复制祖先链并追加当前目录真实路径。
 * @param chain 祖先链
 * @param realPath 当前目录真实路径
 * @returns 新祖先链
 */
export function extendChain(chain: ReadonlySet<string>, realPath: string): Set<string> {
  const next = new Set(chain);
  next.add(realPath);
  return next;
}
