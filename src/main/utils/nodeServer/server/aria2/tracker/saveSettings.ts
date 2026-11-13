import type { LogicFuncProps } from '../../../router';
import { aria2Logger } from '../../../../logger';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import type { TrackerListResponse } from '../../../../aria2/tracker';
import type { TrackerSettings } from '../../../../aria2/tracker/types';

/** 保存 Tracker 配置请求 */
export interface SaveTrackerSettingsRequest {
  /** 配置补丁 */
  settings: Partial<TrackerSettings>;
  /** 是否立即同步 */
  sync?: boolean;
}

type SaveTrackerSettingsProps = LogicFuncProps<
  SaveTrackerSettingsRequest,
  TrackerListResponse
>;

/**
 * 保存 Tracker 配置
 */
export default async function saveTrackerSettings({
  requestBody,
}: SaveTrackerSettingsProps): Promise<TrackerListResponse> {
  const service = Aria2Application.trackerService;
  if (!service) {
    throw new Error('Tracker 服务未初始化');
  }
  const settings = requestBody.body.settings ?? {};
  aria2Logger.info('[Aria2-Server] 保存 Tracker 配置');
  return service.updateSettings(settings, Boolean(requestBody.body.sync));
}
