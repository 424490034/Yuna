import { getGatewayManager } from '../instance';
import type { LogicFuncProps } from '../../../router';

export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  const { id, taskId, jobId, enabled } = requestBody.body;
  const manager = getGatewayManager();
  return manager.rpc('cron.update', { id: id ?? taskId ?? jobId, patch: { enabled } });
}
