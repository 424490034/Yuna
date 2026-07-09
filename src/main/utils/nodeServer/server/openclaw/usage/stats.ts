import { getGatewayManager } from '../instance';
import type { LogicFuncProps } from '../../../router';

/** 获取用量统计（通过 Gateway usage.status 获取） */
export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  const manager = getGatewayManager();

  if (!manager.isConnected()) {
    return {};
  }

  try {
    const result = await manager.rpc('usage.status', requestBody.body);
    return result;
  } catch {
    return {};
  }
}
