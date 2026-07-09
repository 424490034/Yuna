import { getGatewayManager } from '../instance';
import type { LogicFuncProps } from '../../../router';
import { buildCronUpdatePatch } from './utils';
import type { CronUpdateInput } from './types';

/** 更新 Cron 任务（使用 buildCronUpdatePatch 构建更新补丁） */
export default async function ({
  requestBody,
}: LogicFuncProps<Record<string, unknown>, unknown>) {
  const manager = getGatewayManager();
  const { id, taskId, jobId, ...updateFields } = requestBody.body as CronUpdateInput & {
    id?: string;
    taskId?: string;
    jobId?: string;
  };
  const patch = buildCronUpdatePatch(updateFields as Record<string, unknown>);
  return manager.rpc('cron.update', { id: id ?? taskId ?? jobId, patch });
}
