import type { TrackerHealthEntry } from './types';

/** 判定成功率所需的最少样本数 */
export const MIN_HEALTH_SAMPLES = 3;

/** 计算有效 Tracker 入参 */
export interface EffectiveTrackerInput {
  /** 配置的 Tracker */
  trackers: string[];
  /** 黑名单 */
  blacklist: string[];
  /** 健康记录 */
  health: Record<string, TrackerHealthEntry>;
  /** 最低成功率 */
  minSuccessRate: number;
  /** 最少样本数 */
  minSamples?: number;
}

/**
 * 去重并保持顺序
 * @param values 原始列表
 * @returns 去重列表
 */
const dedupe = (values: string[]): string[] => {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    if (seen.has(value)) {
      continue;
    }
    seen.add(value);
    result.push(value);
  }
  return result;
};

/**
 * 计算有效 Tracker：先移除黑名单，再按成功率过滤
 * 样本不足时保留，全部被过滤时回退为最佳候选
 * @param input 计算参数
 * @returns 有效 Tracker
 */
export const computeEffectiveTrackers = (
  input: EffectiveTrackerInput,
): string[] => {
  const blocked = new Set(input.blacklist);
  const candidates = dedupe(input.trackers).filter(
    (tracker) => !blocked.has(tracker),
  );
  if (candidates.length === 0) {
    return [];
  }
  const minSamples = input.minSamples ?? MIN_HEALTH_SAMPLES;
  const eligible = candidates.filter((tracker) => {
    const entry = input.health[tracker];
    if (!entry || entry.samples.length < minSamples) {
      return true;
    }
    return entry.successRate >= input.minSuccessRate;
  });
  if (eligible.length > 0) {
    return eligible;
  }
  return [...candidates].sort((left, right) => {
    const leftEntry = input.health[left];
    const rightEntry = input.health[right];
    const rate =
      (rightEntry?.successRate ?? 0) - (leftEntry?.successRate ?? 0);
    if (rate !== 0) {
      return rate;
    }
    return (rightEntry?.samples.length ?? 0) - (leftEntry?.samples.length ?? 0);
  });
};
