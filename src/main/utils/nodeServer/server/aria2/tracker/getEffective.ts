import type { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';

/** 有效 Tracker 查询响应 */
export interface GetEffectiveTrackersResponse {
  /** 当前有效的 Tracker */
  trackers: string[];
  /** 黑名单 Tracker */
  blacklist: string[];
}

type GetEffectiveTrackersProps = LogicFuncProps<
  Record<string, never>,
  GetEffectiveTrackersResponse
>;

/**
 * 获取有效 Tracker 与黑名单
 */
export default async function getEffectiveTrackers(
  _props: GetEffectiveTrackersProps,
): Promise<GetEffectiveTrackersResponse> {
  const service = Aria2Application.trackerService;
  if (service) {
    const state = await service.getList();
    return { trackers: state.effective, blacklist: state.blacklist };
  }
  if (!Aria2Application.engineClient) {
    throw new Error('Aria2引擎客户端未初始化');
  }
  const options = await Aria2Application.engineClient.getGlobalOption();
  return {
    trackers: String(options.btTracker ?? '')
      .split(/[\n,]+/)
      .map((item) => item.trim())
      .filter(Boolean),
    blacklist: String(options.btExcludeTracker ?? '')
      .split(/[\n,]+/)
      .map((item) => item.trim())
      .filter(Boolean),
  };
}
