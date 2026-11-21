/**
 * 写入类域共享路径校验 — 允许根与工作目录的绝对路径、存在性与范围约束。
 */

import fs from 'node:fs';
import path from 'node:path';

import { Phase7RuntimeDomainError } from './types';

/** 抛出拒绝错误 */
function deny(message: string): never {
  throw new Phase7RuntimeDomainError('denied', message);
}

/** 抛出负载错误 */
function invalid(message: string): never {
  throw new Phase7RuntimeDomainError('invalid-payload', message);
}

/** 解析真实绝对路径 */
export function toRealPath(value: string): string {
  try {
    return fs.realpathSync(value);
  } catch {
    return path.resolve(value);
  }
}

/** 判断路径是否位于根目录内 */
export function isWithinRoot(candidate: string, root: string): boolean {
  const relative = path.relative(root, candidate);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

/** 读取允许根目录列表 */
export function readWriteAllowedRoots(payload: Record<string, unknown>): string[] {
  /** 原始允许根 */
  const raw = payload.allowedRoots;
  if (!Array.isArray(raw) || raw.length === 0) {
    invalid('allowedRoots must be a non-empty string array');
  }
  /** 归一后的允许根 */
  const roots: string[] = [];
  for (const item of raw as unknown[]) {
    if (typeof item !== 'string' || item.trim().length === 0 || !path.isAbsolute(item)) {
      invalid('allowedRoots must contain absolute paths');
    }
    /** 归一后的根路径 */
    const resolved = toRealPath(item.trim());
    let stat: fs.Stats;
    try {
      stat = fs.statSync(resolved);
    } catch {
      deny(`allowed root does not exist: ${item}`);
    }
    if (!stat.isDirectory()) {
      deny(`allowed root is not a directory: ${item}`);
    }
    roots.push(resolved);
  }
  return roots;
}

/** 读取并校验工作目录 */
export function readWriteCwd(
  payload: Record<string, unknown>,
  roots: readonly string[],
): string {
  /** 原始工作目录 */
  const cwd = payload.cwd;
  if (typeof cwd !== 'string' || cwd.trim().length === 0) {
    invalid('cwd is required');
  }
  if (!path.isAbsolute(cwd)) {
    invalid('cwd must be an absolute path');
  }
  /** 归一后的工作目录 */
  const resolved = toRealPath(cwd);
  if (!roots.some((root) => isWithinRoot(resolved, root))) {
    deny('cwd is outside allowedRoots');
  }
  let stat: fs.Stats;
  try {
    stat = fs.statSync(resolved);
  } catch {
    deny(`cwd does not exist: ${cwd}`);
  }
  if (!stat.isDirectory()) {
    deny('cwd must be a directory');
  }
  return resolved;
}
