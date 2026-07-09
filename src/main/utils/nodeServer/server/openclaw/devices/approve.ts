import type { LogicFuncProps } from '../../../router';

import { approveDevicePairing } from '../../../../openclaw/utils/openclaw-device';

import type {
  DeviceApproveRequest,
  DeviceApproveResponse,
} from '../../../types/ai/openclawDeviceType';

type DeviceApproveProps = LogicFuncProps<
  Record<string, unknown>,
  DeviceApproveRequest
>;

/**
 * 批准设备配对请求接口
 * 直接写入 OpenClaw 本地配对文件，不需要连接 Gateway
 */
export default async function (
  requestData: DeviceApproveProps,
): Promise<DeviceApproveResponse> {
  const {
    requestBody: { body },
  } = requestData;

  const { requestId } = body;

  return await approveDevicePairing(requestId);
}
