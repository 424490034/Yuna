import { LogicFuncProps } from '../../router';
import { checkDLNADeviceOnline, DLNADevice } from '../../../dlna';

export type DLNADeviceStatusRequest = { deviceLocation: string };

export type DLNADeviceStatusResponse = {
  online: boolean;
  deviceLocation: string;
  matchedDevice?: DLNADevice;
  message: string;
};

type DLNADeviceStatusProps = LogicFuncProps<
  DLNADeviceStatusRequest,
  DLNADeviceStatusResponse
>;

/** 检查 DLNA 设备是否在线 */
export default async function ({
  requestBody: { body },
}: DLNADeviceStatusProps): Promise<DLNADeviceStatusResponse> {
  const result = await checkDLNADeviceOnline(body.deviceLocation);

  return {
    ...result,
    message: result.online ? '设备在线' : '设备不在线',
  };
}
