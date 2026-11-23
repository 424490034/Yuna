import type { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';

/** 有效 Tracker 查询响应 */
export interface GetEffectiveTrackersResponse {
  /** 当前生效的 Tracker */
  trackers: string[];
  /** 黑名单 Tracker */
  blacklist: string[];
}

/** 保存 Tracker 黑名单请求 */
export interface SaveTrackerBlacklistRequest {
  /** 黑名单 Tracker */
  trackers: string[];
}

type SaveTrackerBlacklistProps = LogicFuncProps<
  SaveTrackerBlacklistRequest,
  GetEffectiveTrackersResponse
>;

/**
 * 保存 Tracker 黑名单
 */
export default async function saveTrackerBlacklist({
  requestBody,
}: SaveTrackerBlacklistProps): Promise<GetEffectiveTrackersResponse> {
  const trackers = (requestBody.body.trackers ?? [])
    .map((item: string) => item.trim())
    .filter(Boolean);
  const service = Aria2Application.trackerService;
  if (service) {
    const list = await service.saveBlacklist(trackers);
    return { trackers: list.effective, blacklist: list.blacklist };
  }
  if (!Aria2Application.engineClient) {
    throw new Error('Aria2引擎客户端未初始化');
  }
  const value = trackers.join(',');
  await Aria2Application.engineClient.changeGlobalOption({
    'bt-exclude-tracker': value,
  });
  Aria2Application.configManager?.setSystemConfig('bt-exclude-tracker', value);

  aria2Logger.info('[Aria2-Server] 保存 Tracker 黑名单:', {
    count: trackers.length,
  });

  const options = await Aria2Application.engineClient.getGlobalOption();
  return {
    trackers: String(options.btTracker ?? '')
      .split(/[\n,]+/)
      .map((item) => item.trim())
      .filter(Boolean),
    blacklist: trackers,
  };
}
