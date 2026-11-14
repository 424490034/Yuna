import { createHash, randomUUID } from 'node:crypto';
import {
  TRACKER_HISTORY_LIMIT,
  TRACKER_HISTORY_MAX_AGE_MS,
  TRACKER_PROBE_BATCH_LIMIT,
  TRACKER_PROBE_FRESH_MS,
} from './constants';
import { mergeTrackerHealth, pruneTrackerHealth } from './health';
import { probeTrackerHealth } from './prober';
import { isSupportedTrackerUrl, selectTrackers, sourceKey } from './selector';
import { mergeSourceSnapshots } from './snapshots';
import { fetchSourceResults } from './syncer';
import type { TrackerPipelineHost } from './pipelineHost';
import type {
  TrackerListResponse,
  TrackerSettings,
  TrackerSourceFetchStatus,
  TrackerSourceKind,
  TrackerSourceSnapshot,
} from './types';

/**
 * 执行 Tracker 同步管线
 * @param host 管线宿主
 * @param trigger 触发方式
 * @returns 列表响应
 */
export const runTrackerSync = async (
  host: TrackerPipelineHost,
  trigger: 'manual' | 'scheduled' | 'retry',
): Promise<TrackerListResponse> => {
  const settings = host.getSettings();
  const proxy = host.deps.getProxy();
  const startedAt = Date.now();
  host.phase = 'fetching';
  host.error = '';
  host.state.lastAttemptAt = startedAt;
  host.routeKey = createHash('sha256')
    .update(proxy.enable && proxy.server ? proxy.server : 'direct')
    .digest('hex')
    .slice(0, 16);
  host.prune(settings);
  host.report(settings);

  const statuses = {
    ...(await fetchKind(host, 'tracker', settings, trigger)),
    ...(await fetchKind(host, 'blacklist', settings, trigger)),
  };
  const sourceStatus = Object.values(statuses).length;
  const failed = Object.values(statuses).filter((value) => !value.ok).length;

  let selection = selectTrackers({
    settings,
    snapshots: host.state.snapshots,
    health: host.state.healthMap,
    previous: host.state.effective,
    firstSeen: host.state.firstSeen,
    now: Date.now(),
    routeKey: host.routeKey,
    manualBlacklist: host.state.manualBlacklist,
  });
  const probeTargets = collectProbeTargets(host, settings, Date.now(), selection.candidates);
  if (probeTargets.length > 0) {
    host.phase = 'probing';
    host.report(settings);
    const health = await probeTargetsHealth(host, settings, probeTargets);
    host.state.healthMap = mergeTrackerHealth(host.state.healthMap, health);
  }
  selection = selectTrackers({
    settings,
    snapshots: host.state.snapshots,
    health: host.state.healthMap,
    previous: host.state.effective,
    firstSeen: selection.firstSeen,
    now: Date.now(),
    routeKey: host.routeKey,
    manualBlacklist: host.state.manualBlacklist,
  });

  const previous = new Set(host.state.effective);
  const next = new Set(selection.effective);
  Object.assign(host.state, selection, {
    healthMap: pruneTrackerHealth(
      host.state.healthMap,
      new Set(selection.candidates.map((candidate) => candidate.url)),
      Date.now(),
    ),
    revision: host.state.revision + 1,
    history: [
      {
        id: randomUUID(),
        trigger,
        startedAt,
        finishedAt: Date.now(),
        outcome:
          failed === 0
            ? ('success' as const)
            : failed < sourceStatus
              ? ('partial' as const)
              : ('failed' as const),
        successfulSources: sourceStatus - failed,
        failedSources: failed,
        added: [...next].filter((url) => !previous.has(url)).length,
        removed: [...previous].filter((url) => !next.has(url)).length,
        selected: next.size,
      },
      ...host.state.history,
    ]
      .filter((run) => Date.now() - run.finishedAt <= TRACKER_HISTORY_MAX_AGE_MS)
      .slice(0, TRACKER_HISTORY_LIMIT),
    lastAttemptAt: Date.now(),
    lastSyncAt:
      sourceStatus > 0 && failed === 0 ? Date.now() : host.state.lastSyncAt,
    lastProbeAt: probeTargets.length > 0 ? Date.now() : host.state.lastProbeAt,
    nextCheckAt: Date.now() + settings.syncIntervalHours * 3_600_000,
    pendingEngineApply: true,
  });
  host.prune(settings);
  await host.persist();
  host.phase = 'applying';
  host.report(settings);
  await host.applyEngine(settings);
  if (host.state.pendingEngineApply) {
    host.phase = 'applying';
    host.error = '引擎待应用，恢复后自动重推';
  } else {
    host.phase = failed > 0 ? 'failed' : 'idle';
    host.error = failed > 0 ? `${failed} 个来源同步失败` : '';
  }
  await host.persist();
  host.report(settings);
  return host.getList();
};

/**
 * 抓取某一类来源并合并快照
 * @param host 管线宿主
 * @param kind 来源种类
 * @param settings 配置
 * @param trigger 触发方式
 * @returns 抓取状态
 */
const fetchKind = async (
  host: TrackerPipelineHost,
  kind: TrackerSourceKind,
  settings: TrackerSettings,
  trigger: 'manual' | 'scheduled' | 'retry',
): Promise<Record<string, TrackerSourceFetchStatus>> => {
  const enabled = kind === 'tracker' ? settings.sourcesEnabled : settings.blacklistEnabled;
  const catalog = kind === 'tracker' ? settings.sources : settings.blacklistSources;
  const sources = catalog.filter((source) => {
    if (!enabled || !source.enabled) {
      return false;
    }
    const snapshot = host.state.snapshots[sourceKey(kind, source.id)];
    if (trigger === 'retry') {
      return Boolean(snapshot?.error);
    }
    if (trigger === 'scheduled') {
      return !snapshot?.nextRetryAt || snapshot.nextRetryAt <= Date.now();
    }
    return true;
  });
  if (sources.length === 0) {
    return {};
  }
  const cache: Record<string, TrackerSourceSnapshot> = {};
  for (const source of sources) {
    const snapshot = host.state.snapshots[sourceKey(kind, source.id)];
    if (snapshot?.url === source.url) {
      cache[source.id] = snapshot;
    }
  }
  const result = await fetchSourceResults(sources, host.deps.getProxy(), cache);
  host.state.snapshots = mergeSourceSnapshots(
    host.state.snapshots,
    sources,
    result.sourceStatus,
    kind,
    Date.now(),
    kind === 'tracker' ? settings.sources : settings.blacklistSources,
  );
  return result.sourceStatus;
};

/**
 * 收集需要探测的 Tracker
 * @param host 管线宿主
 * @param settings 配置
 * @param now 当前时间
 * @param candidates 候选
 * @returns 待探测 Tracker
 */
const collectProbeTargets = (
  host: TrackerPipelineHost,
  settings: TrackerSettings,
  now: number,
  candidates = host.state.candidates,
): string[] => {
  if (!settings.probeEnabled) {
    return [];
  }
  return candidates
    .filter(
      (candidate) =>
        candidate.reason !== 'blacklisted' &&
        candidate.reason !== 'unsupported' &&
        isSupportedTrackerUrl(candidate.url),
    )
    .sort(
      (left, right) =>
        (host.state.healthMap[left.url]?.lastProbeAt ?? 0) -
          (host.state.healthMap[right.url]?.lastProbeAt ?? 0) ||
        left.url.localeCompare(right.url),
    )
    .filter((candidate) => {
      const health = host.state.healthMap[candidate.url];
      return (
        health?.routeKey !== host.routeKey ||
        health?.lastProbeAt == null ||
        now - health.lastProbeAt >= TRACKER_PROBE_FRESH_MS
      );
    })
    .slice(0, TRACKER_PROBE_BATCH_LIMIT)
    .map((candidate) => candidate.url);
};

/**
 * 探测 Tracker 健康
 * @param host 管线宿主
 * @param settings 配置
 * @param targets Tracker 列表
 * @returns 健康记录
 */
const probeTargetsHealth = async (
  host: TrackerPipelineHost,
  settings: TrackerSettings,
  targets: string[],
) => {
  const proxy = host.deps.getProxy();
  return probeTrackerHealth(targets, {
    timeoutMs: settings.probeTimeoutMs,
    healthyThresholdMs: settings.healthyThresholdMs,
    hasProxy: Boolean(proxy.enable && proxy.server),
    routeKey: host.routeKey,
  });
};

export { collectProbeTargets, probeTargetsHealth };
