import type { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import type { TrackerListResponse } from '../../../../aria2/tracker';

type GetTrackerListProps = LogicFuncProps<
  Record<string, never>,
  TrackerListResponse
>;

/**
 * 获取 Tracker 全量列表
 * 包含来源快照、候选、健康、同步历史与引擎待应用状态
 */
export default async function getTrackerList(
  _props: GetTrackerListProps,
): Promise<TrackerListResponse> {
  const service = Aria2Application.trackerService;
  if (!service) {
    throw new Error('Tracker 服务未初始化');
  }
  return service.getList();
}
