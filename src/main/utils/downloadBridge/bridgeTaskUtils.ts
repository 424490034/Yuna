import { BridgeError } from './errors';
import type { BridgeTaskDetail, BridgeTaskSummary } from './types';

/**
 * 校验任务标识
 * @param taskId 任务标识
 * @returns 规范化标识
 */
export const assertTaskId = (taskId: string): string => {
  const normalized = taskId.trim();
  if (!/^[0-9a-fA-F]{1,64}$/.test(normalized)) {
    throw new BridgeError('protocol', '任务标识不合法', 400);
  }
  return normalized;
};

/**
 * 确保列表结果为数组
 * @param result 引擎返回
 * @returns 数组
 */
export const readList = async (
  result: Promise<unknown> | undefined,
): Promise<unknown[]> => {
  if (!result) {
    return [];
  }
  const list = await result;
  return Array.isArray(list) ? list : [];
};

/**
 * 将扩展摘要收敛为旧列表字段
 * @param detail 扩展摘要
 * @returns 旧列表摘要
 */
export const toSummaryView = (
  detail: BridgeTaskDetail,
): BridgeTaskSummary => ({
  id: detail.id,
  name: detail.name,
  status: detail.status,
  bytesDone: detail.bytesDone,
  bytesTotal: detail.bytesTotal,
  speedBps: detail.speedBps,
  progress: detail.progress,
  dir: detail.dir,
});
