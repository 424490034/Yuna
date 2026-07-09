import { getGatewayManager } from '../instance';
import type { LogicFuncProps } from '../../../router';

export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  const manager = getGatewayManager();
  if (!manager.isConnected()) return [];
  return manager.rpc('sessions.list', requestBody.body, 8000);
}
