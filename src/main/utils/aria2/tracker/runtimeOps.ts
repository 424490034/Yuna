import { pruneTrackerHealth } from './health';
import type { TrackerPipelineHost } from './pipelineHost';
import { selectTrackers, sourceKey } from './selector';
import type { TrackerSettings } from './types';

/**
 * 重新选择 Tracker
 * @param host 管线宿主
 * @param settings 配置
 */
export const reselectState = (
  host: TrackerPipelineHost,
  settings = host.getSettings(),
): void => {
  const selection = selectTrackers({
    settings,
    snapshots: host.state.snapshots,
    health: host.state.healthMap,
    previous: host.state.effective,
    firstSeen: host.state.firstSeen,
    now: Date.now(),
    routeKey: host.routeKey,
    manualBlacklist: host.state.manualBlacklist,
  });
  host.state.effective = selection.effective;
  host.state.blacklist = selection.blacklist;
  host.state.sourceMap = selection.sourceMap;
  host.state.candidates = selection.candidates;
  host.state.firstSeen = selection.firstSeen;
};

/**
 * 清理过期快照与健康记录
 * @param host 管线宿主
 * @param settings 配置
 */
export const pruneState = (
  host: TrackerPipelineHost,
  settings: TrackerSettings,
): void => {
  const keys = new Set([
    ...settings.sources.map((source) => sourceKey('tracker', source.id)),
    ...settings.blacklistSources.map((source) =>
      sourceKey('blacklist', source.id),
    ),
  ]);
  host.state.snapshots = Object.fromEntries(
    Object.entries(host.state.snapshots).filter(([key]) => keys.has(key)),
  );
  host.state.healthMap = pruneTrackerHealth(
    host.state.healthMap,
    new Set(host.state.candidates.map((candidate) => candidate.url)),
    Date.now(),
  );
};

/**
 * 应用 Tracker 到引擎
 * @param host 管线宿主
 * @param settings 配置
 * @returns 应用完成
 */
export const applyStateToEngine = async (
  host: TrackerPipelineHost,
  settings: TrackerSettings,
): Promise<void> => {
  try {
    await host.deps.applyToEngine(host.state.effective, host.state.blacklist);
    host.state.pendingEngineApply = false;
    host.error = '';
  } catch (error) {
    host.state.pendingEngineApply = true;
    host.error = (error as Error).message;
  }
  await host.persist();
  host.report(settings);
};
