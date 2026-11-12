import type { LogicFuncProps } from '../../../router';
import { aria2Logger } from '../../../../logger';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import type { Aria2TrackerSyncState } from '../../../../aria2/types/monitor';

/**
 * 保存Tracker源请求参数
 */
export interface SaveTrackerSourcesRequest {
  /** 源地址列表 */
  sources: string[];
}

type SaveTrackerSourcesProps = LogicFuncProps<
  SaveTrackerSourcesRequest,
  Aria2TrackerSyncState
>;

/**
 * 保存Tracker源并立即同步
 */
export default async function saveTrackerSources({
  requestBody,
}: SaveTrackerSourcesProps): Promise<Aria2TrackerSyncState> {
  const { sources } = requestBody.body;
  if (!Array.isArray(sources)) {
    throw new Error('Tracker源格式无效');
  }
  if (sources.length > 200) {
    throw new Error('Tracker源数量不能超过 200 个');
  }
  aria2Logger.info('[Aria2-Server] 保存Tracker源:', sources);

  return Aria2Application.saveTrackerSources(sources);
}
