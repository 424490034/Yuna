import {
  BUILTIN_BLACKLIST_SOURCES,
  BUILTIN_TRACKER_SOURCES,
} from './constants';
import type { TrackerPipelineHost } from './pipelineHost';
import { normalizeTrackerUrl } from './selector';
import { applySourceUrls } from './sources';
import type {
  TrackerListResponse,
  TrackerSettings,
  TrackerSourceKind,
} from './types';

/**
 * 保存来源 URL 列表
 * @param host 管线宿主
 * @param urls 来源 URL
 * @param kind 来源种类
 * @returns 列表响应
 */
export const saveTrackerSources = async (
  host: TrackerPipelineHost,
  urls: string[],
  kind: TrackerSourceKind,
): Promise<TrackerListResponse> => {
  const settings = host.getSettings();
  const catalog =
    kind === 'tracker' ? BUILTIN_TRACKER_SOURCES : BUILTIN_BLACKLIST_SOURCES;
  const current =
    kind === 'tracker' ? settings.sources : settings.blacklistSources;
  const next = applySourceUrls(catalog, current, urls);
  const updated = {
    ...settings,
    ...(kind === 'tracker' ? { sources: next } : { blacklistSources: next }),
  };
  host.deps.saveSettings(updated);
  host.reselect(updated);
  host.state.revision += 1;
  host.state.pendingEngineApply = true;
  await host.applyEngine(updated);
  const enabled =
    kind === 'tracker' ? updated.sourcesEnabled : updated.blacklistEnabled;
  if (enabled) {
    await host.awaitInFlight();
    return host.sync('manual');
  }
  return host.getList();
};

/**
 * 保存手动黑名单
 * @param host 管线宿主
 * @param trackers 黑名单 Tracker
 * @returns 列表响应
 */
export const saveTrackerBlacklist = async (
  host: TrackerPipelineHost,
  trackers: string[],
): Promise<TrackerListResponse> => {
  const settings = host.getSettings();
  host.state.manualBlacklist = [
    ...new Set(
      trackers
        .map((url) => normalizeTrackerUrl(url))
        .filter((url): url is string => url !== null),
    ),
  ];
  host.reselect(settings);
  host.state.revision += 1;
  host.state.pendingEngineApply = true;
  await host.persist();
  await host.applyEngine(settings);
  host.report(settings);
  return host.getList();
};

/**
 * 更新 Tracker 配置
 * @param host 管线宿主
 * @param patch 配置补丁
 * @param sync 是否立即同步
 * @returns 列表响应
 */
export const updateTrackerSettings = async (
  host: TrackerPipelineHost,
  patch: Partial<TrackerSettings>,
  sync: boolean,
): Promise<TrackerListResponse> => {
  const updated = { ...host.getSettings(), ...patch };
  host.deps.saveSettings(updated);
  host.reselect(updated);
  host.state.revision += 1;
  host.state.pendingEngineApply = true;
  await host.applyEngine(updated);
  if (sync) {
    await host.awaitInFlight();
    return host.sync('manual');
  }
  return host.getList();
};
