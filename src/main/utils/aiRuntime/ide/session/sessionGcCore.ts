/**
 * 会话 GC（体积 + 年龄双阈值，支持 dry-run）
 *
 * 安全口径：
 * - 只清理**非活跃**会话（活跃会话与最近活动会话一律保留）；
 * - 双阈值同时判定（体积超限 且 年龄超限）才可清理，避免误删刚产生的长会话；
 * - `dryRun=true` 只给结论不执行删除。
 */

/** 会话 GC 候选 */
export interface SessionGcCandidate {
  /** 会话 id */
  id: string;
  /** 会话所属线程/工作区标识（用于日志） */
  threadId?: string;
  /** 文件体积（字节） */
  sizeBytes: number;
  /** 最近修改时间（毫秒） */
  updatedAt: number;
  /** 是否活跃（有运行中的轮次） */
  active: boolean;
}

/** GC 判定结论 */
export interface SessionGcResult {
  /** 可清理的会话 id */
  removable: string[];
  /** 保留的会话 id */
  retained: string[];
  /** 逐条说明 */
  notes: string[];
  /** 是否为 dry-run */
  dryRun: boolean;
}

/** GC 输入 */
export interface SessionGcInput {
  /** 候选会话 */
  candidates: readonly SessionGcCandidate[];
  /** 体积阈值（字节，缺省 8MB） */
  maxSizeBytes?: number;
  /** 年龄阈值（毫秒，缺省 30 天） */
  maxAgeMs?: number;
  /** 当前时间（毫秒） */
  now?: number;
  /** 仅演练 */
  dryRun?: boolean;
}

/** 默认体积阈值（8MB） */
export const DEFAULT_SESSION_MAX_SIZE_BYTES = 8 * 1024 * 1024;

/** 默认年龄阈值（30 天） */
export const DEFAULT_SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * 判定可清理的会话
 *
 * @param input GC 输入
 * @returns GC 结论（dry-run 时不产生副作用，本函数本身就是纯判定）
 */
export function resolveSessionGc(input: SessionGcInput): SessionGcResult {
  const maxSizeBytes = input.maxSizeBytes ?? DEFAULT_SESSION_MAX_SIZE_BYTES;
  const maxAgeMs = input.maxAgeMs ?? DEFAULT_SESSION_MAX_AGE_MS;
  const now = input.now ?? Date.now();
  const removable: string[] = [];
  const retained: string[] = [];
  const notes: string[] = [];

  for (const candidate of input.candidates) {
    if (candidate.active) {
      retained.push(candidate.id);
      notes.push(`${candidate.id}：活跃会话，保留`);
      continue;
    }
    const age = now - candidate.updatedAt;
    if (candidate.sizeBytes < maxSizeBytes || age < maxAgeMs) {
      retained.push(candidate.id);
      notes.push(
        `${candidate.id}：未同时超过双阈值（体积 ${candidate.sizeBytes}/${maxSizeBytes}，年龄 ${Math.round(age / 86_400_000)} 天/${Math.round(maxAgeMs / 86_400_000)} 天），保留`,
      );
      continue;
    }
    removable.push(candidate.id);
    notes.push(`${candidate.id}：体积与年龄均超阈值，可清理`);
  }

  return { removable, retained, notes, dryRun: input.dryRun === true };
}
