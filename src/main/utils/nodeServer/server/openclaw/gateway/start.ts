import { getGatewayManager } from '../instance';
import type { LogicFuncProps } from '../../../router';

/** 启动 Gateway */
export default async function ({ requestBody: _requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  const manager = getGatewayManager();
  await manager.start();
  const status = manager.getStatus();
  return { success: true, port: status.port };
}
