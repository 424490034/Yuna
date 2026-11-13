import type { LogicFuncProps } from '../../../router';
import { aria2Logger } from '../../../../logger';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import type { Aria2TrackerSyncState } from '../../../../aria2/types/monitor';

type SyncTrackersProps = LogicFuncProps<
  Record<string, never>,
  Aria2TrackerSyncState
>;

/**
 * 立即同步Tracker
 */
export default async function syncTrackers(
  _props: SyncTrackersProps,
): Promise<Aria2TrackerSyncState> {
  aria2Logger.info('[Aria2-Server] 立即同步Tracker');
  return Aria2Application.syncTrackersNow();
}
