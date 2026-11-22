import fs from 'node:fs';
import path from 'node:path';

/** 路径统一为正斜杠。 */
export function normalizePath(value: string): string {
  return value.split('\\').join('/');
}

/** 安全读取路径状态。 */
export function statSafe(target: string): fs.Stats | undefined {
  try {
    return fs.statSync(target);
  } catch {
    return undefined;
  }
}

/** 递归统计目录内文件数。 */
export function countFiles(target: string): number {
  /** 目标状态。 */
  const stat = statSafe(target);
  if (!stat) {
    return 0;
  }
  if (stat.isFile()) {
    return 1;
  }
  /** 文件累计数。 */
  let total = 0;
  for (const entry of fs.readdirSync(target, { withFileTypes: true })) {
    if (entry.isFile() || entry.isDirectory()) {
      total += countFiles(path.join(target, entry.name));
    }
  }
  return total;
}

/** 判断证据路径是否存在且非空。 */
export function isEvidenceUsable(root: string, relativePath: string): boolean {
  /** 证据绝对路径。 */
  const target = path.join(root, relativePath);
  /** 证据状态。 */
  const stat = statSafe(target);
  if (!stat) {
    return false;
  }
  return stat.isDirectory() ? countFiles(target) > 0 : stat.size > 0;
}

/** 递归统计目录内测试文件数。 */
export function countTestFiles(target: string): number {
  /** 目标状态。 */
  const stat = statSafe(target);
  if (!stat) {
    return 0;
  }
  if (stat.isFile()) {
    return target.endsWith('.test.ts') || target.endsWith('.test.tsx') ? 1 : 0;
  }
  /** 测试文件累计数。 */
  let total = 0;
  for (const entry of fs.readdirSync(target, { withFileTypes: true })) {
    if (entry.isFile() || entry.isDirectory()) {
      total += countTestFiles(path.join(target, entry.name));
    }
  }
  return total;
}
