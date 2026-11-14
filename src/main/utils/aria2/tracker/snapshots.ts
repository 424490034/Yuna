import { TRACKER_MAX_CANDIDATES, TRACKER_RETRY_DELAYS } from './constants';
import { sourceKey } from './selector';
import type {
  TrackerSource,
  TrackerSourceKind,
  TrackerSourceSnapshot,
  TrackerSourceFetchStatus,
} from './types';

/**
 * 合并来源抓取快照
 * 维护成功时间、内容变化、ETag 与失败退避
 * @param snapshots 现有快照
 * @param sources 本次抓取的来源
 * @param statuses 抓取结果
 * @param kind 来源种类
 * @param now 当前时间
 * @param eligibleSources 全部可用来源
 * @returns 合并后的快照
 */
export const mergeSourceSnapshots = (
  snapshots: Record<string, TrackerSourceSnapshot>,
  sources: TrackerSource[],
  statuses: Record<string, TrackerSourceFetchStatus>,
  kind: TrackerSourceKind,
  now: number,
  eligibleSources: TrackerSource[] = sources,
): Record<string, TrackerSourceSnapshot> => {
  const result = { ...snapshots };
  for (const source of sources) {
    const status = statuses[source.id];
    if (!status) {
      continue;
    }
    const key = sourceKey(kind, source.id);
    const previous =
      result[key]?.url === source.url ? result[key] : undefined;
    const urls = status.urls ?? [];

    // 统计其他来源的 URL，避免合并后突破候选总量上限
    const otherUrls = new Set(
      Object.entries(result)
        .filter(
          ([id, snapshot]) =>
            id !== key &&
            snapshot.kind === kind &&
            eligibleSources.some(
              (item) =>
                item.enabled &&
                item.id === snapshot.id &&
                item.url === snapshot.url,
            ),
        )
        .flatMap(([, snapshot]) => snapshot.urls),
    );
    for (const url of urls) {
      otherUrls.add(url);
    }

    const ok = status.ok && otherUrls.size <= TRACKER_MAX_CANDIDATES;
    const failures = ok ? 0 : (previous?.failures ?? 0) + 1;
    const delay =
      TRACKER_RETRY_DELAYS[
        Math.min(failures - 1, TRACKER_RETRY_DELAYS.length - 1)
      ];
    result[key] = {
      id: source.id,
      url: source.url,
      kind,
      urls: ok ? urls : previous?.urls ?? [],
      lastAttemptAt: now,
      lastSuccessAt: ok ? now : previous?.lastSuccessAt ?? null,
      contentChangedAt:
        ok && (!previous || previous.urls.join('\n') !== urls.join('\n'))
          ? now
          : previous?.contentChangedAt ?? null,
      etag: ok ? status.etag : previous?.etag,
      lastModified: ok ? status.lastModified : previous?.lastModified,
      error: ok ? null : status.ok ? 'limit' : status.failure ?? 'network',
      failures,
      nextRetryAt: ok ? null : now + Math.max(delay, status.retryAfterMs ?? 0),
    };
  }
  return result;
};

/**
 * 判断来源是否已到重试时间
 * @param snapshot 来源快照
 * @param now 当前时间
 * @returns 是否可抓取
 */
export const isSourceDue = (
  snapshot: TrackerSourceSnapshot | undefined,
  now: number,
): boolean => !snapshot?.nextRetryAt || snapshot.nextRetryAt <= now;
