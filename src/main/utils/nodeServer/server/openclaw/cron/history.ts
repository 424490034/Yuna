import { getGatewayManager } from '../instance';
import type { LogicFuncProps } from '../../../router';

/** 获取 Cron 运行历史（通过 Gateway cron.runs 获取） */
export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  const manager = getGatewayManager();
  if (!manager.isConnected()) return [];
  try {
    const { id, taskId, jobId } = requestBody.body || {};
    const result = await manager.rpc('cron.runs', { id: id ?? taskId ?? jobId });
    return result;
  } catch {
    return [];
  }
}
