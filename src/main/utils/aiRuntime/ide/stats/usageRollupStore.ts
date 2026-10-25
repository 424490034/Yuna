/**
 * usageRollupStore — 用量小时 rollup 的存储态维护（与纯口径 core 分离）
 *
 * 职责：
 * - 维护「小时 rollup 行 + 脏小时集合」的可持久化状态；
 * - 写入侧标记脏小时，落盘前按原始事件重建脏小时 rollup；
 * - 查询侧组合干净 rollup 与脏小时回扫，产出范围事实。
 */

import {
  EMPTY_USAGE_FACTS,
  EXACT_DIRTY_LIMIT,
  buildUsageRollup,
  hourBucketOf,
  readUsageFactsRange,
  type UsageEventFacts,
  type UsageFacts,
  type UsageMetrics,
  computeUsageMetrics,
} from './usageRollupCore';

/** 可持久化的 rollup 状态（小时桶键为字符串） */
export interface UsageRollupState {
  /** 小时桶起点毫秒 → 聚合事实 */
  rollups: Record<string, UsageFacts>;
  /** 待回扫的脏小时（小时桶起点毫秒） */
  dirtyHours: number[];
}

/** 空 rollup 状态 */
export const EMPTY_ROLLUP_STATE: UsageRollupState = { rollups: {}, dirtyHours: [] };

/** 规范化外部存储读到的 rollup 状态（缺失/非法字段回退空状态） */
export function normalizeRollupState(raw?: Partial<UsageRollupState> | null): UsageRollupState {
  if (!raw || typeof raw !== 'object') {
    return { rollups: {}, dirtyHours: [] };
  }
  const rollups: Record<string, UsageFacts> = {};
  if (raw.rollups && typeof raw.rollups === 'object') {
    for (const [key, value] of Object.entries(raw.rollups)) {
      if (value && typeof value === 'object') {
        rollups[key] = value;
      }
    }
  }
  const dirtyHours = Array.isArray(raw.dirtyHours)
    ? raw.dirtyHours.filter((hour): hour is number => Number.isFinite(hour))
    : [];
  return { rollups, dirtyHours };
}

/** 标记某事件所在小时为脏（去重，保持追加顺序） */
export function markRollupHourDirty(state: UsageRollupState, atMs: number): UsageRollupState {
  const bucket = hourBucketOf(atMs);
  if (state.dirtyHours.includes(bucket)) {
    return state;
  }
  return { ...state, dirtyHours: [...state.dirtyHours, bucket] };
}

/**
 * 按原始事件重建脏小时 rollup 后清空脏标记。
 * 事件已被保留窗口淘汰时保留旧 rollup，避免重建把历史数据清空。
 */
export function rebuildDirtyRollups(
  state: UsageRollupState,
  events: readonly UsageEventFacts[],
): UsageRollupState {
  if (state.dirtyHours.length === 0) {
    return state;
  }
  const raw = buildUsageRollup(events);
  const rollups: Record<string, UsageFacts> = { ...state.rollups };
  for (const bucket of state.dirtyHours) {
    const key = String(bucket);
    const next = raw.get(bucket);
    if (next) {
      rollups[key] = next;
    } else if (!rollups[key]) {
      rollups[key] = EMPTY_USAGE_FACTS;
    }
  }
  return { rollups, dirtyHours: [] };
}

/** 范围读取结果 */
export interface UsageRangeRead {
  /** 范围事实 */
  facts: UsageFacts;
  /** 派生指标 */
  metrics: UsageMetrics;
  /** 范围是否使用脏小时原始行精确读取 */
  exact: boolean;
  /** 命中并回扫的脏小时 */
  dirtyHoursInRange: number[];
}

/** 范围读：干净 rollup ∪ 脏小时原始行 ∪ 起点残小时原始行 */
export function readUsageRange(
  state: UsageRollupState,
  events: readonly UsageEventFacts[],
  fromMs: number,
  toMs: number,
): UsageRangeRead {
  const rollup = new Map<number, UsageFacts>();
  for (const [key, value] of Object.entries(state.rollups)) {
    const bucket = Number(key);
    if (Number.isFinite(bucket)) {
      rollup.set(bucket, value);
    }
  }
  const fromBucket = hourBucketOf(fromMs);
  const toBucket = hourBucketOf(toMs);
  const dirtyHoursInRange = state.dirtyHours.filter(
    (hour) => hour >= fromBucket && hour <= toBucket,
  );
  const facts = readUsageFactsRange({
    rollup,
    dirtyHours: state.dirtyHours,
    raw: buildUsageRollup(events),
    fromMs,
    toMs,
  });
  return {
    facts,
    metrics: computeUsageMetrics(facts),
    exact: dirtyHoursInRange.length <= EXACT_DIRTY_LIMIT,
    dirtyHoursInRange,
  };
}
