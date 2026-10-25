/**
 * 记忆淘汰核心：文件数超上限时按可信度与时间选择淘汰对象
 *
 * 口径：
 * - 声明为 false 或超龄 IMPORTED 的低信度记忆优先淘汰；
 * - 其余按可信度权重升序、修改时间升序淘汰，保留高可信与较新记忆。
 */

import {
  shouldEvictLowTrust,
  trustWeight,
  type TrustTier,
  type Veracity,
} from './memoryTrustCore';

/** 淘汰候选 */
export interface MemoryEvictionCandidate {
  /** 记忆目录内相对文件名 */
  filename: string;
  /** 修改时间（毫秒） */
  mtimeMs: number;
  /** 来源可信度分层 */
  trustTier: TrustTier;
  /** 语义可信度 */
  veracity: Veracity;
}

/** 淘汰选项 */
export interface MemoryEvictionOptions {
  /** 文件数上限 */
  limit: number;
  /** 当前时间（毫秒） */
  now: number;
}

/** 单日毫秒数 */
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * 规划淘汰文件（不执行删除）
 *
 * @param candidates 淘汰候选
 * @param options 淘汰选项
 * @returns 应淘汰的文件名（按淘汰优先级排序）
 */
export function planMemoryEviction(
  candidates: readonly MemoryEvictionCandidate[],
  options: MemoryEvictionOptions,
): string[] {
  const excess = candidates.length - options.limit;
  if (excess <= 0) {
    return [];
  }
  const ranked = candidates
    .map((candidate) => {
      const ageDays = Math.max(0, (options.now - candidate.mtimeMs) / DAY_MS);
      return {
        candidate,
        lowTrust: shouldEvictLowTrust(candidate.trustTier, candidate.veracity, ageDays),
        weight: trustWeight(candidate.trustTier, candidate.veracity),
        ageDays,
      };
    })
    .sort((left, right) => {
      if (left.lowTrust !== right.lowTrust) {
        return left.lowTrust ? -1 : 1;
      }
      if (left.weight !== right.weight) {
        return left.weight - right.weight;
      }
      if (left.ageDays !== right.ageDays) {
        return right.ageDays - left.ageDays;
      }
      return left.candidate.filename.localeCompare(right.candidate.filename);
    });
  return ranked.slice(0, excess).map((entry) => entry.candidate.filename);
}
