import { LogicFuncProps } from '../../router';
import { setDLNAVolume } from '../../../dlna';

export type DLNASetVolumeRequest = { deviceLocation: string; volume: number };
export type DLNASetVolumeResponse = { success: boolean; message: string };

type DLNASetVolumeProps = LogicFuncProps<
  DLNASetVolumeRequest,
  DLNASetVolumeResponse
>;

/**
 * 设置 DLNA 设备音量（0-100）
 */
export default async function ({
  requestBody: { body },
}: DLNASetVolumeProps): Promise<DLNASetVolumeResponse> {
  const result = await setDLNAVolume(body.deviceLocation, body.volume);
  return result;
}
