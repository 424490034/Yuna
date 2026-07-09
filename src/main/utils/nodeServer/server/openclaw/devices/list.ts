import { listDevicePairing } from '../../../../openclaw/utils/openclaw-device';

import type { DeviceListResponse } from '../../../types/ai/openclawDeviceType';

/**
 * 查询设备列表接口
 * 直接读取 OpenClaw 本地配对文件，不需要连接 Gateway
 */
export default async function (): Promise<DeviceListResponse> {
  return await listDevicePairing();
}
