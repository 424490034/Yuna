import type { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import type { Aria2TrackerSyncState } from '../../../../aria2/types/monitor';

type GetTrackerStateProps = LogicFuncProps<
  Record<string, never>,
  Aria2TrackerSyncState
>;

/**
 * 获取Tracker同步状态
 */
export default async function getTrackerState(
  _props: GetTrackerStateProps,
): Promise<Aria2TrackerSyncState> {
  return Aria2Application.getTrackerSyncState();
}
