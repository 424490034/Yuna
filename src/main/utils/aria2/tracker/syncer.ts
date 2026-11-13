import {
  TRACKER_SOURCE_FETCH_CONCURRENCY,
} from './constants';
import { fetchSource } from './sourceFetcher';
import type {
  TrackerProxyConfig,
  TrackerSource,
  TrackerSourceFetchStatus,
  TrackerSourceSnapshot,
  TrackerSyncResult,
} from './types';

export { parseTrackerSource, SourceError } from './sourceFetcher';

/**
 * 逐源抓取 Tracker
 * @param sources 来源列表
 * @param proxy 代理配置
 * @param cache 已有快照
 * @param signal 取消信号
 * @returns 抓取结果
 */
export const fetchSourceResults = async (
  sources: TrackerSource[],
  proxy: TrackerProxyConfig,
  cache: Record<string, TrackerSourceSnapshot> = {},
  signal?: AbortSignal,
): Promise<TrackerSyncResult> => {
  const enabled = sources.filter((source) => source.enabled);
  if (enabled.length === 0) {
    return { trackers: [], sourceStatus: {} };
  }
  const sourceStatus: Record<string, TrackerSourceFetchStatus> = {};
  let index = 0;
  await Promise.all(
    Array.from(
      { length: Math.min(TRACKER_SOURCE_FETCH_CONCURRENCY, enabled.length) },
      async () => {
        while (index < enabled.length) {
          const source = enabled[index];
          index += 1;
          if (signal?.aborted) {
            return;
          }
          const first = await fetchSource(source, proxy, cache, signal);
          if (first.ok || first.failure !== 'network') {
            sourceStatus[source.id] = first;
            continue;
          }
          // 网络类失败在当前批次内重试一次
          await new Promise((resolve) => setTimeout(resolve, 300));
          sourceStatus[source.id] = await fetchSource(
            source,
            proxy,
            cache,
            signal,
          );
        }
      },
    ),
  );
  return {
    trackers: [
      ...new Set(
        Object.values(sourceStatus).flatMap((status) => status.urls ?? []),
      ),
    ],
    sourceStatus,
  };
};
