import { Aria2RpcError, type Aria2RpcClient } from './aria2RpcClient';

/**
 * 判断错误是否为任务不存在
 * @param error 原始异常
 * @returns 是否不存在
 */
export const isTaskNotFoundError = (error: unknown): boolean => {
  if (!(error instanceof Aria2RpcError)) {
    return false;
  }
  return /not found|not exist|不存在/i.test(error.message);
};

/**
 * 判断是否为重复暂停冲突
 * @param error 原始异常
 * @returns 是否为暂停冲突
 */
const isPauseConflict = (error: unknown): boolean =>
  error instanceof Aria2RpcError && /cannot be paused now/i.test(error.message);

/**
 * 判断是否为重复恢复冲突
 * @param error 原始异常
 * @returns 是否为恢复冲突
 */
const isResumeConflict = (error: unknown): boolean =>
  error instanceof Aria2RpcError && /cannot be unpaused now/i.test(error.message);

/**
 * 读取任务当前状态，失败时返回 null
 * @param rpc aria2 RPC 客户端
 * @param gid 任务 ID
 * @returns 任务状态
 */
const readTaskStatus = async (
  rpc: Aria2RpcClient,
  gid: string,
): Promise<string | null> => {
  try {
    const raw = await rpc.tellStatus(gid, ['status']);
    return raw.status ?? null;
  } catch {
    return null;
  }
};

/**
 * 幂等暂停任务
 * 任务已暂停时视为成功；已完成、错误等不可暂停状态仍抛出原始错误
 * @param rpc aria2 RPC 客户端
 * @param gid 任务 ID
 */
export const pauseTaskIdempotently = async (
  rpc: Aria2RpcClient,
  gid: string,
): Promise<void> => {
  try {
    await rpc.forcePause(gid);
    return;
  } catch (error) {
    if (isPauseConflict(error)) {
      const status = await readTaskStatus(rpc, gid);
      if (status === 'paused') {
        return;
      }
    }
    throw error;
  }
};

/**
 * 幂等恢复任务
 * 任务已处于活动或等待状态时视为成功；已完成、错误等状态仍抛出原始错误
 * @param rpc aria2 RPC 客户端
 * @param gid 任务 ID
 */
export const resumeTaskIdempotently = async (
  rpc: Aria2RpcClient,
  gid: string,
): Promise<void> => {
  try {
    await rpc.unpause(gid);
    return;
  } catch (error) {
    if (isResumeConflict(error)) {
      const status = await readTaskStatus(rpc, gid);
      if (status === 'active' || status === 'waiting') {
        return;
      }
    }
    throw error;
  }
};
