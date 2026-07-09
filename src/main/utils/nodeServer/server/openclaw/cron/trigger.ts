import { getGatewayManager } from '../instance';
import type { LogicFuncProps } from '../../../router';

export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  const { id, taskId, jobId } = requestBody.body;
  const manager = getGatewayManager();
  return manager.rpc('cron.run', { id: id ?? taskId ?? jobId, mode: 'force' });
}
