import type { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';

/** 修改任务 Tracker 请求 */
export interface ChangeTaskTrackersRequest {
  /** 任务标识 */
  gid: string;
  /** Tracker 列表 */
  trackers: string[];
}

/** 修改任务 Tracker 响应 */
export interface ChangeTaskTrackersResponse {
  /** 保存后的 Tracker */
  trackers: string[];
}

type ChangeTaskTrackersProps = LogicFuncProps<
  ChangeTaskTrackersRequest,
  ChangeTaskTrackersResponse
>;

/**
 * 修改任务 Tracker
 * 通过 aria2 changeOption 写入每任务 bt-tracker
 */
export default async function changeTaskTrackers({
  requestBody,
}: ChangeTaskTrackersProps): Promise<ChangeTaskTrackersResponse> {
  const { gid, trackers } = requestBody.body;
  if (!Aria2Application.engineClient) {
    throw new Error('Aria2引擎客户端未初始化');
  }
  const list = (trackers ?? [])
    .map((item: string) => item.trim())
    .filter(Boolean);
  await Aria2Application.engineClient.changeOption({
    gid,
    options: { 'bt-tracker': list.join(',') },
  });
  aria2Logger.info('[Aria2-Server] 修改任务 Tracker:', {
    gid,
    count: list.length,
  });
  return { trackers: list };
}
