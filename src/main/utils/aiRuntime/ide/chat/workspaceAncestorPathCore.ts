/**
 * workspaceAncestorPathCore — 祖先上下文收集的路径与边界纯核心（无 IO）。
 *
 * 提供可注入的路径运算层（默认 node:path，单测注入 posix 语义）、
 * 目录距离计算与 walk-up 边界解析：仓库根优先；仓库嵌套在主目录下时
 * 越过仓库根上探至主目录（不含主目录自身副本）。
 */

import * as path from 'node:path';

/** 路径运算适配层（默认 node:path；测试可注入 posix 语义实现） */
export interface AncestorPathOps {
  /** 拼接路径 */
  join(...parts: string[]): string;
  /** 取父目录 */
  dirname(target: string): string;
  /** 绝对化路径 */
  resolve(target: string): string;
  /** 取根前缀（盘符 / 斜杠根） */
  parseRoot(target: string): string;
  /** 目录分隔符 */
  sep: string;
  /** 是否 Windows 语义（大小写不敏感） */
  isWindows: boolean;
}

/** 默认路径运算（本机 node:path 语义） */
export const defaultAncestorPathOps: AncestorPathOps = {
  join: (...parts) => path.join(...parts),
  dirname: (target) => path.dirname(target),
  resolve: (target) => path.resolve(target),
  parseRoot: (target) => path.parse(target).root,
  sep: path.sep,
  isWindows: process.platform === 'win32',
};

/** walk-up 边界结论 */
export interface AncestorBoundary {
  /** 终止目录 */
  boundary: string;
  /** 是否纳入终止目录本身 */
  includeBoundary: boolean;
  /** 是否排除主目录自身副本 */
  excludeHome: boolean;
}

/** 边界解析参数 */
export interface AncestorBoundaryInput {
  /** 起始目录 */
  cwd: string;
  /** 仓库根锚点 */
  repoRoot?: string | null;
  /** 用户主目录 */
  home?: string | null;
}

/** 判定同一路径（Windows 盘符路径大小写不敏感） */
export function sameAncestorPath(left: string, right: string, ops: AncestorPathOps): boolean {
  const a = ops.resolve(left);
  const b = ops.resolve(right);
  return ops.isWindows ? a.toLowerCase() === b.toLowerCase() : a === b;
}

/** 判定 child 是否位于 parent 之内或等于 parent */
export function isWithinAncestor(parent: string, child: string, ops: AncestorPathOps): boolean {
  const rel = path.relative(ops.resolve(parent), ops.resolve(child));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/** 计算目录距 cwd 的层数（cwd 自身为 0，向上递增） */
export function calculateContextDepth(
  cwd: string,
  targetDir: string,
  ops: AncestorPathOps = defaultAncestorPathOps,
): number {
  const cwdSegments = ops.resolve(cwd).split(ops.sep).filter(Boolean).length;
  const targetSegments = ops.resolve(targetDir).split(ops.sep).filter(Boolean).length;
  return Math.max(0, cwdSegments - targetSegments);
}

/**
 * 解析 walk-up 边界：仓库根优先；仓库嵌套在主目录下时上探至主目录（不含）。
 * @param input 起始目录、仓库根与主目录
 * @param ops 路径运算层
 */
export function resolveAncestorBoundary(
  input: AncestorBoundaryInput,
  ops: AncestorPathOps,
): AncestorBoundary {
  const cwd = ops.resolve(input.cwd);
  const home = input.home ? ops.resolve(input.home) : null;
  const repoRoot = input.repoRoot ? ops.resolve(input.repoRoot) : null;
  const filesystemRoot = ops.parseRoot(cwd);
  const cwdUnderHome = home !== null && isWithinAncestor(home, cwd, ops);
  const repoIsHome = repoRoot !== null && home !== null && sameAncestorPath(home, repoRoot, ops);
  const repoUnderHome = repoRoot !== null && home !== null && isWithinAncestor(home, repoRoot, ops) && !repoIsHome;
  // info 仓库嵌套在主目录下时越过仓库根继续上探，但止于主目录（不含其自身副本）
  const scanToHome = repoRoot !== null && cwdUnderHome && repoUnderHome;
  const boundary = scanToHome ? home! : (repoRoot ?? (cwdUnderHome ? home! : filesystemRoot));
  // info 无仓库根时纳入主目录边界本身；越过仓库根到主目录时排除主目录副本；其余纳入仓库根
  const includeBoundary = scanToHome ? false : repoRoot !== null ? true : cwdUnderHome;
  return { boundary, includeBoundary, excludeHome: scanToHome };
}
