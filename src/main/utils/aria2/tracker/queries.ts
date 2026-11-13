import { BUILTIN_TRACKER_SOURCES } from './constants';
import { buildLegacySyncState } from './legacy';
import type { TrackerPipelineHost } from './pipelineHost';
import type { TrackerListResponse } from './types';

/**
 * 读取 Tracker 列表响应
 * @param host 管线宿主
 * @returns 列表响应
 */
export const readTrackerList = (
  host: TrackerPipelineHost,
): TrackerListResponse => {
  const settings = host.getSettings();
  host.reselect(settings);
  return {
    ...structuredClone(host.state),
    settings,
    sync: buildLegacySyncState(host.state, settings, host.phase, host.error),
    builtinSources: [...BUILTIN_TRACKER_SOURCES],
  };
};
