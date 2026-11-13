import type { Aria2TrackerSyncState } from '../types/monitor';
import type { TrackerSettings, TrackerState, TrackerSyncPhase } from './types';
import { sourceKey } from './selector';

/**
 * 将 Tracker 状态转换为旧版同步视图
 * @param state 持久化状态
 * @param settings 配置
 * @param phase 当前阶段
 * @param error 错误信息
 * @returns 旧版同步状态
 */
export const buildLegacySyncState = (
  state: TrackerState,
  settings: TrackerSettings,
  phase: TrackerSyncPhase,
  error: string,
): Aria2TrackerSyncState => {
  const results = [
    ...settings.sources
      .filter((source) => source.enabled)
      .map((source) => ({ kind: 'tracker' as const, source })),
    ...settings.blacklistSources
      .filter((source) => source.enabled)
      .map((source) => ({ kind: 'blacklist' as const, source })),
  ].map(({ kind, source }) => {
    const snapshot = state.snapshots[sourceKey(kind, source.id)];
    return {
      source: source.url,
      success: Boolean(snapshot && !snapshot.error),
      trackerCount: snapshot?.urls.length ?? 0,
      elapsedMs: 0,
      error: snapshot?.error ?? '',
      finishedAt: snapshot?.lastAttemptAt ?? 0,
    };
  });
  return {
    phase: phase === 'probing' ? 'fetching' : phase,
    autoSync: settings.autoSync,
    intervalMs: settings.syncIntervalHours * 3_600_000,
    lastAttemptAt: state.lastAttemptAt ?? 0,
    lastSyncAt: state.lastSyncAt ?? 0,
    trackerCount: state.effective.length,
    results,
    error,
  };
};
