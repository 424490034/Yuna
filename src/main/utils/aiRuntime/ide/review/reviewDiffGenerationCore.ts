/**
 * reviewDiffGenerationCore — PR diff 冻结代际纯核心（无 IO）。
 *
 * 代际键由基准提交 SHA 与文件集合共同决定：基准提交或文件集合变化即失效重建，
 * 相同代际在有效期内复用已冻结的 diff，避免审查到漂移内容。
 */

import { createHash } from 'node:crypto';

/** 代际判定输入 */
export interface ReviewDiffGenerationDescriptor {
  /** 基准提交 SHA（PR merge-base / 工作区 HEAD） */
  baseSha: string;
  /** 参与判定的文件路径集合（顺序无关） */
  files: readonly string[];
}

/** 冻结的 diff 代际快照 */
export interface ReviewDiffGenerationSnapshot {
  /** 代际键 */
  key: string;
  /** 基准提交 SHA */
  baseSha: string;
  /** 归一化并排序后的文件集合 */
  files: string[];
  /** 冻结时刻（毫秒） */
  frozenAt: number;
  /** 冻结的完整 diff 文本 */
  rawDiff: string;
}

/** 代际存储（进程内或可替换实现） */
export interface ReviewDiffGenerationStore {
  /** 读取代际快照 */
  get(key: string): ReviewDiffGenerationSnapshot | undefined;
  /** 写入代际快照 */
  set(snapshot: ReviewDiffGenerationSnapshot): void;
}

/** 默认代际有效期（毫秒） */
export const REVIEW_DIFF_GENERATION_TTL_MS = 30 * 60 * 1000;

/** 默认进程内代际条目上限 */
export const REVIEW_DIFF_GENERATION_MAX_ENTRIES = 32;

/** 归一化文件路径：反斜杠转正斜杠、去空白、去重并排序 */
export function normalizeReviewGenerationFiles(files: readonly string[]): string[] {
  const unique = new Set<string>();
  for (const file of files) {
    const normalized = (file ?? '').trim().replace(/\\/g, '/');
    if (normalized) {
      unique.add(normalized);
    }
  }
  return [...unique].sort();
}

/**
 * 计算代际键：基准提交 SHA + 文件集合摘要。
 * @param descriptor 代际判定输入
 * @returns 稳定代际键
 */
export function computeReviewDiffGenerationKey(descriptor: ReviewDiffGenerationDescriptor): string {
  const files = normalizeReviewGenerationFiles(descriptor.files);
  const digest = createHash('sha256').update(files.join('\n')).digest('hex');
  return `${descriptor.baseSha.trim().toLowerCase()}:${digest}`;
}

/** 代际复用判定输入 */
export interface ReviewDiffGenerationReuseInput {
  /** 已存在的快照 */
  snapshot: ReviewDiffGenerationSnapshot;
  /** 本次判定输入 */
  descriptor: ReviewDiffGenerationDescriptor;
  /** 当前时刻（毫秒） */
  now: number;
  /** 有效期（毫秒） */
  ttlMs: number;
}

/**
 * 判定既有代际能否复用：键一致且未超过有效期。
 * @param input 复用判定输入
 * @returns 是否可复用
 */
export function isReviewDiffGenerationReusable(input: ReviewDiffGenerationReuseInput): boolean {
  if (input.snapshot.key !== computeReviewDiffGenerationKey(input.descriptor)) {
    return false;
  }
  return input.now - input.snapshot.frozenAt <= Math.max(0, input.ttlMs);
}

/**
 * 创建进程内代际存储：超过条目上限时淘汰最陈旧条目。
 * @param maxEntries 条目上限
 * @returns 代际存储
 */
export function createInMemoryReviewDiffGenerationStore(
  maxEntries: number = REVIEW_DIFF_GENERATION_MAX_ENTRIES,
): ReviewDiffGenerationStore {
  const entries = new Map<string, ReviewDiffGenerationSnapshot>();
  return {
    get(key) {
      return entries.get(key);
    },
    set(snapshot) {
      entries.set(snapshot.key, snapshot);
      while (entries.size > Math.max(1, maxEntries)) {
        const oldest = entries.keys().next();
        if (oldest.done) {
          break;
        }
        entries.delete(oldest.value);
      }
    },
  };
}

/** 冻结代际解析输入 */
export interface ResolveFrozenReviewDiffInput {
  /** 代际存储 */
  store: ReviewDiffGenerationStore;
  /** 代际判定输入 */
  descriptor: ReviewDiffGenerationDescriptor;
  /** 代际失效时的重建器 */
  load: () => Promise<string>;
  /** 当前时刻（测试注入） */
  now?: number;
  /** 有效期（毫秒） */
  ttlMs?: number;
}

/** 冻结代际解析结果 */
export interface FrozenReviewDiffResult {
  /** 代际快照 */
  snapshot: ReviewDiffGenerationSnapshot;
  /** 是否命中既有代际 */
  reused: boolean;
}

/**
 * 解析冻结 diff：同代际且未过期直接复用，否则调用重建器并写入新代际。
 * @param input 解析输入
 * @returns 冻结快照与命中标记
 */
export async function resolveFrozenReviewDiff(
  input: ResolveFrozenReviewDiffInput,
): Promise<FrozenReviewDiffResult> {
  const key = computeReviewDiffGenerationKey(input.descriptor);
  const now = input.now ?? Date.now();
  const ttlMs = input.ttlMs ?? REVIEW_DIFF_GENERATION_TTL_MS;
  const existing = input.store.get(key);
  if (existing && isReviewDiffGenerationReusable({ snapshot: existing, descriptor: input.descriptor, now, ttlMs })) {
    return { snapshot: existing, reused: true };
  }
  const rawDiff = await input.load();
  const snapshot: ReviewDiffGenerationSnapshot = {
    key,
    baseSha: input.descriptor.baseSha.trim(),
    files: normalizeReviewGenerationFiles(input.descriptor.files),
    frozenAt: now,
    rawDiff,
  };
  input.store.set(snapshot);
  return { snapshot, reused: false };
}
