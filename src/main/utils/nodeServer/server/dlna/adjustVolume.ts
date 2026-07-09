import { LogicFuncProps } from '../../router';
import { adjustDLNAVolume } from '../../../dlna';

export type DLNAAdjustVolumeRequest = {
  deviceLocation: string;
  direction: 'up' | 'down';
  step?: number;
};
export type DLNAAdjustVolumeResponse = { success: boolean; message: string };

type DLNAAdjustVolumeProps = LogicFuncProps<
  DLNAAdjustVolumeRequest,
  DLNAAdjustVolumeResponse
>;

/**
 * 调整 DLNA 设备音量（按步长上下调整）
 */
export default async function ({
  requestBody: { body },
}: DLNAAdjustVolumeProps): Promise<DLNAAdjustVolumeResponse> {
  const result = await adjustDLNAVolume(
    body.deviceLocation,
    body.direction,
    body.step,
  );
  return result;
}