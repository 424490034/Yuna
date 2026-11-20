/**
 * sharpshooterMemorySchemaCore — Sharpshooter 记忆排序与裁剪
 *
 * 按状态、类别、置信度确定性排序，并在记忆/历史上限内保留最有价值的条目。
 */

import {
  clampSharpshooterLimit,
  compareSharpshooterStrings,
  SHARPSHOOTER_HISTORY_DEFAULT_LIMIT,
  SHARPSHOOTER_HISTORY_HARD_LIMIT,
  SHARPSHOOTER_KIND_RANK,
  SHARPSHOOTER_MEMORY_DEFAULT_QUOTA,
  SHARPSHOOTER_MEMORY_HARD_QUOTA,
  SHARPSHOOTER_STATUS_RANK,
  type SharpshooterMemoryEvent,
  type SharpshooterMemoryRecord,
  type SharpshooterMemoryState,
} from './sharpshooterMemoryTypes';

/** 裁剪选项 */
export interface SharpshooterMemoryBoundOptions {
  /** 记忆上限 */
  maxMemories?: number;
  /** 历史上限 */
  maxHistory?: number;
}

/** 比较记忆记录排序 */
export function compareSharpshooterMemories(left: SharpshooterMemoryRecord, right: SharpshooterMemoryRecord): number {
  /** 状态差 */
  const statusDiff = SHARPSHOOTER_STATUS_RANK[left.status] - SHARPSHOOTER_STATUS_RANK[right.status];
  if (statusDiff !== 0) {
    return statusDiff;
  }
  /** 类别差 */
  const kindDiff = SHARPSHOOTER_KIND_RANK[left.kind] - SHARPSHOOTER_KIND_RANK[right.kind];
  if (kindDiff !== 0) {
    return kindDiff;
  }
  if (left.confidence !== right.confidence) {
    return right.confidence - left.confidence;
  }
  if (left.createdAt !== right.createdAt) {
    return right.createdAt - left.createdAt;
  }
  return compareSharpshooterStrings(left.id, right.id);
}

/** 排序记忆记录 */
export function sortSharpshooterMemories(
  memories: readonly SharpshooterMemoryRecord[],
): SharpshooterMemoryRecord[] {
  return [...memories].sort(compareSharpshooterMemories);
}

/** 比较历史事件排序 */
export function compareSharpshooterEvents(left: SharpshooterMemoryEvent, right: SharpshooterMemoryEvent): number {
  if (left.at !== right.at) {
    return left.at - right.at;
  }
  return compareSharpshooterStrings(left.id, right.id);
}

/** 排序历史事件 */
export function sortSharpshooterEvents(events: readonly SharpshooterMemoryEvent[]): SharpshooterMemoryEvent[] {
  return [...events].sort(compareSharpshooterEvents);
}

/** 裁剪历史，仅保留最近若干条 */
export function boundSharpshooterHistory(
  history: readonly SharpshooterMemoryEvent[],
  limit: number,
): SharpshooterMemoryEvent[] {
  /** 收敛后的上限 */
  const safeLimit = clampSharpshooterLimit({
    value: limit,
    fallback: SHARPSHOOTER_HISTORY_DEFAULT_LIMIT,
    min: 0,
    max: SHARPSHOOTER_HISTORY_HARD_LIMIT,
  });
  if (safeLimit === 0) {
    return [];
  }
  /** 升序事件 */
  const ordered = sortSharpshooterEvents(history);
  return ordered.slice(Math.max(0, ordered.length - safeLimit));
}

/** 计算记录淘汰优先级（数值越小越先淘汰） */
function removalRank(record: SharpshooterMemoryRecord): number {
  if (record.status === 'rejected') {
    return 0;
  }
  if (record.status === 'superseded') {
    return 1;
  }
  return 2;
}

/** 裁剪记忆配额，优先淘汰失效与陈旧记录 */
export function boundSharpshooterMemories(
  memories: readonly SharpshooterMemoryRecord[],
  limit: number,
): SharpshooterMemoryRecord[] {
  /** 收敛后的上限 */
  const safeLimit = clampSharpshooterLimit({
    value: limit,
    fallback: SHARPSHOOTER_MEMORY_DEFAULT_QUOTA,
    min: 0,
    max: SHARPSHOOTER_MEMORY_HARD_QUOTA,
  });
  if (safeLimit === 0) {
    return [];
  }
  /** 排序后的记录 */
  const ordered = sortSharpshooterMemories(memories);
  if (ordered.length <= safeLimit) {
    return ordered;
  }
  /** 淘汰顺序 */
  const removalOrder = [...ordered].sort((left, right) => {
    /** 淘汰优先级差 */
    const rankDiff = removalRank(left) - removalRank(right);
    if (rankDiff !== 0) {
      return rankDiff;
    }
    if (left.updatedAt !== right.updatedAt) {
      return left.updatedAt - right.updatedAt;
    }
    return compareSharpshooterStrings(left.id, right.id);
  });
  /** 被淘汰标识集合 */
  const removedIds = new Set(removalOrder.slice(0, ordered.length - safeLimit).map((record) => record.id));
  return ordered.filter((record) => !removedIds.has(record.id));
}

/** 按选项裁剪记忆状态 */
export function boundSharpshooterMemoryState(
  state: SharpshooterMemoryState,
  options: SharpshooterMemoryBoundOptions = {},
): SharpshooterMemoryState {
  return {
    memories: boundSharpshooterMemories(state.memories, options.maxMemories ?? SHARPSHOOTER_MEMORY_DEFAULT_QUOTA),
    history: boundSharpshooterHistory(state.history, options.maxHistory ?? SHARPSHOOTER_HISTORY_DEFAULT_LIMIT),
  };
}
