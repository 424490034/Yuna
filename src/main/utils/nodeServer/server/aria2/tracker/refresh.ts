import type { LogicFuncProps } from '../../../router';
import { aria2Logger } from '../../../../logger';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import type { TrackerListResponse } from '../../../../aria2/tracker';

type RefreshTrackersProps = LogicFuncProps<
  Record<string, never>,
  TrackerListResponse
>;

/**
 * 刷新 Tracker 健康状态并重新选择
 */
export default async function refreshTrackers(
  _props: RefreshTrackersProps,
): Promise<TrackerListResponse> {
  const service = Aria2Application.trackerService;
  if (!service) {
    throw new Error('Tracker 服务未初始化');
  }
  aria2Logger.info('[Aria2-Server] 刷新 Tracker');
  return service.refresh();
}
