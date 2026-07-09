import type { LogicFuncProps } from '../../../router';

import { rejectDevicePairing } from '../../../../openclaw/utils/openclaw-device';

import type {
  DeviceRejectRequest,
  DeviceRejectResponse,
} from '../../../types/ai/openclawDeviceType';

/** 设备拒绝接口参数 */
type DeviceRejectProps = LogicFuncProps<
  Record<string, unknown>,
  DeviceRejectRequest
>;

/**
 * 拒绝设备配对请求接口
 */
export default async function (
  requestData: DeviceRejectProps,
): Promise<DeviceRejectResponse> {
  const body = requestData.requestBody.body ?? {};
  const { requestId } = body;

  return await rejectDevicePairing(requestId);
}
