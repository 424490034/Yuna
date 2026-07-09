import { LogicFuncProps } from '../../router';
import {
  getDLNAPlaybackStatus,
} from '../../../dlna';
import type { GetTransportInfoResponse, GetPositionInfoResponse } from '../../../dlna';

export type DLNAGetPlaybackStatusRequest = { deviceLocation: string };
export type DLNAGetPlaybackStatusResponse = {
  transportInfo: GetTransportInfoResponse;
  positionInfo: GetPositionInfoResponse;
};

type DLNAGetPlaybackStatusProps = LogicFuncProps<
  DLNAGetPlaybackStatusRequest,
  DLNAGetPlaybackStatusResponse
>;

/**
 * 获取 DLNA 设备当前播放状态（Transport/Position 信息）
 */
export default async function ({
  requestBody: { body },
}: DLNAGetPlaybackStatusProps): Promise<DLNAGetPlaybackStatusResponse> {
  const result = await getDLNAPlaybackStatus(body.deviceLocation);
  return result;
}