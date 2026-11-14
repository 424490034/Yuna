import type { LogicFuncProps } from '../../../router';
import { aria2Logger } from '../../../../logger';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import type { TrackerListResponse } from '../../../../aria2/tracker';

type RetryTrackerSourcesProps = LogicFuncProps<
  Record<string, never>,
  TrackerListResponse
>;

/**
 * 重试失败的 Tracker 来源
 */
export default async function retryTrackerSources(
  _props: RetryTrackerSourcesProps,
): Promise<TrackerListResponse> {
  const service = Aria2Application.trackerService;
  if (!service) {
    throw new Error('Tracker 服务未初始化');
  }
  aria2Logger.info('[Aria2-Server] 重试 Tracker 来源');
  return service.retrySources();
}
