import {
  TRACKER_HEALTH_MAX_AGE_MS,
  TRACKER_HEALTH_SAMPLE_LIMIT,
  TRACKER_HISTORY_MAX_AGE_MS,
  TRACKER_PROBE_FRESH_MS,
} from './constants';
import type { TrackerHealth } from './types';

/**
 * 合并健康探测结果
 * 对同一路由保留历史采样并重算成功率
 * @param existing 现有健康记录
 * @param fresh 新探测结果
 * @returns 合并后的健康记录
 */
export const mergeTrackerHealth = (
  existing: Record<string, TrackerHealth>,
  fresh: TrackerHealth[],
): Record<string, TrackerHealth> => {
  const result = { ...existing };
  for (const item of fresh) {
    const previous = result[item.url];
    const now = item.lastProbeAt ?? Date.now();
    const compatible = previous?.routeKey === item.routeKey;
    const samples = (compatible ? previous?.samples ?? [] : []).filter(
      (sample) => now - sample.at <= TRACKER_HEALTH_MAX_AGE_MS,
    );
    if (item.status !== 'unknown') {
      samples.push({ at: now, ok: item.status !== 'unreachable' });
    }
    const recent = samples.slice(-TRACKER_HEALTH_SAMPLE_LIMIT);
    const successCount = recent.filter((sample) => sample.ok).length;
    const failCount = recent.length - successCount;
    result[item.url] = {
      ...item,
      samples: recent,
      successCount,
      failCount,
      successRate: recent.length ? successCount / recent.length : 0,
    };
  }
  return result;
};

/**
 * 判断健康记录是否新鲜
 * @param health 健康记录
 * @param now 当前时间
 * @param routeKey 路由标识
 * @returns 是否新鲜可用
 */
export const isFreshHealth = (
  health: TrackerHealth | undefined,
  now: number,
  routeKey?: string,
): boolean =>
  Boolean(
    health &&
      health.status !== 'unknown' &&
      health.routeKey === routeKey &&
      health.lastProbeAt !== null &&
      now >= health.lastProbeAt &&
      now - health.lastProbeAt < TRACKER_PROBE_FRESH_MS,
  );

/**
 * 计算连续失败次数
 * @param health 健康记录
 * @returns 连续失败次数
 */
export const countConsecutiveFailures = (
  health: TrackerHealth | undefined,
): number => {
  if (health?.samples?.length) {
    let count = 0;
    for (let index = health.samples.length - 1; index >= 0; index -= 1) {
      if (health.samples[index].ok) {
        break;
      }
      count += 1;
    }
    return count;
  }
  return health?.status === 'unreachable' ? 1 : 0;
};

/**
 * 计算候选排序分数
 * @param health 健康记录
 * @param now 当前时间
 * @param routeKey 路由标识
 * @param previous 上一次选中集合
 * @param url Tracker 地址
 * @returns 排序分数
 */
export const scoreTrackerCandidate = (
  health: TrackerHealth | undefined,
  now: number,
  routeKey: string | undefined,
  previous: Set<string>,
  url: string,
): number => {
  if (!health || !isFreshHealth(health, now, routeKey)) {
    return previous.has(url) ? 0.05 : 0;
  }
  return (
    health.successRate * 10 +
    (health.status === 'unreachable' ? -4 : 1) +
    (previous.has(url) ? 0.25 : 0) -
    Math.min(5, Math.floor((health.lastProbeMs ?? 5000) / 1000)) * 0.1
  );
};

/**
 * 清理未被引用且过期的健康记录
 * @param health 健康记录
 * @param referenced 被引用的 Tracker 集合
 * @param now 当前时间
 * @returns 清理后的健康记录
 */
export const pruneTrackerHealth = (
  health: Record<string, TrackerHealth>,
  referenced: Set<string>,
  now: number,
): Record<string, TrackerHealth> => {
  const archived = Object.entries(health)
    .filter(
      ([url, record]) =>
        !referenced.has(url) &&
        record.lastProbeAt != null &&
        now - record.lastProbeAt <= TRACKER_HISTORY_MAX_AGE_MS,
    )
    .sort((left, right) => (right[1].lastProbeAt ?? 0) - (left[1].lastProbeAt ?? 0))
    .slice(0, 5000);
  return Object.fromEntries([
    ...archived,
    ...Object.entries(health).filter(([url]) => referenced.has(url)),
  ]);
};
