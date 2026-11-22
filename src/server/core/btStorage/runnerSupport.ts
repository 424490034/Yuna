import { removeTaskAnyState } from './engine';
import type {
  BtStorageVerification,
  StorageOperationDeps,
} from './types';

/**
 * 抛出取消错误
 * @param signal 取消信号
 */
export const throwIfAborted = (signal: AbortSignal): void => {
  if (!signal.aborted) {
    return;
  }
  const reason: unknown = signal.reason;
  throw reason instanceof Error ? reason : new Error('操作已取消');
};

/**
 * 格式化校验失败信息
 * @param verification 校验结果
 * @returns 错误消息
 */
export const formatVerificationError = (
  verification: BtStorageVerification,
): string =>
  `文件校验未通过：缺失 ${verification.missingFiles.length} 个，损坏 ${verification.invalidFiles.length} 个`;

/**
 * 移除新任务
 * @param deps 依赖
 * @param gid 新任务 GID
 * @returns 是否已清理
 */
export const removeNewTask = async (
  deps: StorageOperationDeps,
  gid: string,
): Promise<boolean> => {
  try {
    await removeTaskAnyState(deps.engine, gid, '');
    return true;
  } catch {
    return false;
  }
};

/**
 * 恢复暂停任务
 * @param deps 依赖
 * @param gid 任务 GID
 * @param shouldResume 是否需要恢复
 * @returns 是否成功
 */
export const restorePausedTask = async (
  deps: StorageOperationDeps,
  gid: string,
  shouldResume: boolean,
): Promise<boolean> => {
  if (!shouldResume) {
    return true;
  }
  try {
    await deps.engine.resume(gid);
    return true;
  } catch {
    return false;
  }
};
