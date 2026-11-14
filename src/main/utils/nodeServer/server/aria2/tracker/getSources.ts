import type { LogicFuncProps } from '../../../router';
import { aria2Logger } from '../../../../logger';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { TRACKER_SOURCE_OPTIONS } from '../../../../aria2/shared/constants';
import type { Aria2TrackerSyncState } from '../../../../aria2/types/monitor';

/**
 * Tracker源查询响应
 */
export interface GetTrackerSourcesResponse {
  /** 当前启用的源 */
  sources: string[];
  /** 内置源目录 */
  options: typeof TRACKER_SOURCE_OPTIONS;
  /** 同步状态 */
  state: Aria2TrackerSyncState;
}

type GetTrackerSourcesProps = LogicFuncProps<
  Record<string, never>,
  GetTrackerSourcesResponse
>;

/**
 * 获取Tracker源与同步状态
 */
export default async function getTrackerSources(
  _props: GetTrackerSourcesProps,
): Promise<GetTrackerSourcesResponse> {
  const service = Aria2Application.trackerService;
  const settings = service?.getSettings();
  const sources =
    settings?.sources
      .filter((source) => source.enabled)
      .map((source) => source.url) ?? [];

  aria2Logger.info('[Aria2-Server] 获取Tracker源');

  return {
    sources,
    options: TRACKER_SOURCE_OPTIONS,
    state: Aria2Application.getTrackerSyncState(),
  };
}
