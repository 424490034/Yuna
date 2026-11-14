import type { TrackerProbeResult } from '../utils/trackerProbe';
import { TRACKER_PROBE_BATCH_LIMIT } from './constants';
import { mergeTrackerHealth } from './health';
import { collectProbeTargets, probeTargetsHealth } from './pipeline';
import type { TrackerPipelineHost } from './pipelineHost';
import type { TrackerListResponse } from './types';

/**
 * 探测 Tracker 健康
 * @param host 管线宿主
 * @param trackers 指定 Tracker
 * @returns 探测结果
 */
export const runTrackerProbe = async (
  host: TrackerPipelineHost,
  trackers?: string[],
): Promise<TrackerProbeResult[]> => {
  const settings = host.getSettings();
  const targets = (trackers && trackers.length > 0 ? trackers : host.state.effective)
    .map((url) => url.trim())
    .filter(Boolean)
    .slice(0, TRACKER_PROBE_BATCH_LIMIT);
  if (targets.length === 0) {
    return [];
  }
  host.phase = 'probing';
  host.report(settings);
  const health = await probeTargetsHealth(host, settings, targets);
  host.state.healthMap = mergeTrackerHealth(host.state.healthMap, health);
  host.state.lastProbeAt = Date.now();
  host.reselect(settings);
  await host.persist();
  host.phase = 'idle';
  host.report(settings);
  return health.map((item) => ({
    url: item.url,
    protocol:
      item.protocol === 'ws' || item.protocol === 'wss' ? 'other' : item.protocol,
    reachable: item.status === 'healthy' || item.status === 'slow',
    statusCode: 0,
    latencyMs: item.lastProbeMs ?? 0,
    error: item.status === 'unreachable' ? 'Tracker 不可达' : '',
  }));
};

/**
 * 刷新探测结果与选择
 * @param host 管线宿主
 * @returns 列表响应
 */
export const runTrackerRefresh = async (
  host: TrackerPipelineHost,
): Promise<TrackerListResponse> => {
  const settings = host.getSettings();
  const targets = collectProbeTargets(host, settings, Date.now());
  if (targets.length > 0) {
    host.phase = 'probing';
    host.report(settings);
    const health = await probeTargetsHealth(host, settings, targets);
    host.state.healthMap = mergeTrackerHealth(host.state.healthMap, health);
    host.state.lastProbeAt = Date.now();
  }
  host.reselect(settings);
  host.state.revision += 1;
  host.state.pendingEngineApply = true;
  host.state.nextCheckAt = Date.now() + settings.syncIntervalHours * 3_600_000;
  await host.persist();
  await host.applyEngine(settings);
  host.phase = host.state.pendingEngineApply ? 'applying' : 'idle';
  host.report(settings);
  return host.getList();
};
