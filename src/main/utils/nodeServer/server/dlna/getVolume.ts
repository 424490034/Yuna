import { LogicFuncProps } from '../../router';
import { getDLNAVolume } from '../../../dlna';

export type DLNAGetVolumeRequest = { deviceLocation: string };
export type DLNAGetVolumeResponse = number;

type DLNAGetVolumeProps = LogicFuncProps<
  DLNAGetVolumeRequest,
  DLNAGetVolumeResponse
>;

/**
 * 获取 DLNA 设备当前音量（0-100）
 */
export default async function ({
  requestBody: { body },
}: DLNAGetVolumeProps): Promise<DLNAGetVolumeResponse> {
  const vol = await getDLNAVolume(body.deviceLocation);
  return vol;
}