/**
 * 记忆 LLM 重写核心：候选分组与超限判定
 *
 * 口径：
 * - 主题相近或超出单文件上限的记忆进入重写候选；
 * - 目标文件取组内最新修改者，供冲突裁决与写盘定位；
 * - 快照文本分组前统一过凭据脱敏闸（旧条目原文兼容读取，
 *   重写模型的 provider 可见内容只含稳定占位，凭证原文不进入重写链路）。
 */

import { redactMemoryCandidateText } from '../chat/memoryExtractionCore';
import { memorySimilarity } from './memoryConsolidationCore';
import type { TrustTier, Veracity } from './memoryTrustCore';

/** 单文件正文行数上限（与召回截断口径一致） */
export const REWRITE_MAX_LINES = 120;

/** 单文件正文字符上限（与写入合并口径一致） */
export const REWRITE_MAX_CHARS = 4000;

/** 相近主题判定阈值 */
export const REWRITE_SIMILARITY = 0.86;

/** 单次运行最多重写组数（控制 LLM 调用成本） */
export const REWRITE_MAX_GROUPS = 5;

/** 记忆文件快照 */
export interface MemoryFileSnapshot {
  /** 记忆目录内相对文件名 */
  filename: string;
  /** 标题 */
  title: string | null;
  /** 描述 */
  description: string | null;
  /** 记忆类型 */
  type: string | null;
  /** 来源可信度分层 */
  trustTier: TrustTier;
  /** 语义可信度 */
  veracity: Veracity;
  /** 修改时间（毫秒） */
  mtimeMs: number;
  /** 正文（不含 frontmatter） */
  body: string;
}

/** 重写候选组 */
export interface MemoryRewriteGroup {
  /** 重写目标文件（组内最新） */
  target: MemoryFileSnapshot;
  /** 组内全部文件（按修改时间降序） */
  members: MemoryFileSnapshot[];
  /** 候选原因 */
  reason: 'duplicate' | 'oversized' | 'both';
}

/** 重写选项 */
export interface MemoryRewriteOptions {
  /** 单文件行数上限 */
  maxLines?: number;
  /** 单文件字符上限 */
  maxChars?: number;
  /** 相近主题阈值 */
  similarity?: number;
  /** 单次最大组数 */
  maxGroups?: number;
}

/** 规范标题（去空白、小写） */
function normalizeTitle(title: string | null): string {
  return (title ?? '').trim().toLowerCase();
}

/** 统计正文有效行数 */
export function countMemoryBodyLines(body: string): number {
  return body.split(/\r?\n/).filter((line) => line.trim().length > 0).length;
}

/** 判断单文件是否超限 */
function isOversized(file: MemoryFileSnapshot, options: MemoryRewriteOptions): boolean {
  const maxLines = options.maxLines ?? REWRITE_MAX_LINES;
  const maxChars = options.maxChars ?? REWRITE_MAX_CHARS;
  return countMemoryBodyLines(file.body) > maxLines || file.body.length > maxChars;
}

/** 判断两个文件是否属于同一主题 */
function isRelated(
  left: MemoryFileSnapshot,
  right: MemoryFileSnapshot,
  similarity: number,
): boolean {
  const leftTitle = normalizeTitle(left.title);
  const rightTitle = normalizeTitle(right.title);
  if (leftTitle.length > 0 && leftTitle === rightTitle) {
    return true;
  }
  return memorySimilarity(left.body, right.body) >= similarity;
}

/**
 * 选出需要重写的候选组（相近主题合并 / 超长单文件截断）
 *
 * @param files 记忆文件快照
 * @param options 重写选项
 * @returns 重写候选组（组内成员按修改时间降序）
 */
export function selectMemoryRewriteGroups(
  files: readonly MemoryFileSnapshot[],
  options: MemoryRewriteOptions = {},
): MemoryRewriteGroup[] {
  const similarity = options.similarity ?? REWRITE_SIMILARITY;
  const maxGroups = options.maxGroups ?? REWRITE_MAX_GROUPS;
  // info 快照文本先过凭据脱敏闸：旧条目（无占位）兼容读取，重写模型只见稳定占位
  const redacted = files.map((file) => ({
    ...file,
    title: file.title === null ? null : redactMemoryCandidateText(file.title),
    description:
      file.description === null ? null : redactMemoryCandidateText(file.description),
    body: redactMemoryCandidateText(file.body),
  }));
  const ordered = redacted.slice().sort((left, right) => right.mtimeMs - left.mtimeMs);
  const clusters: MemoryFileSnapshot[][] = [];
  for (const file of ordered) {
    const cluster = clusters.find((members) =>
      members.some((member) => isRelated(member, file, similarity)),
    );
    if (cluster) {
      cluster.push(file);
    } else {
      clusters.push([file]);
    }
  }
  const groups: MemoryRewriteGroup[] = [];
  for (const members of clusters) {
    const target = members[0];
    if (!target) {
      continue;
    }
    if (members.length > 1) {
      groups.push({
        target,
        members,
        reason: isOversized(target, options) ? 'both' : 'duplicate',
      });
      continue;
    }
    if (isOversized(target, options)) {
      groups.push({ target, members, reason: 'oversized' });
    }
  }
  return groups.slice(0, maxGroups);
}
