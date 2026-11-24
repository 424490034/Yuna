import { getAria2HistoryStore } from '../aria2/storage/Aria2HistoryStore';
import { getSharedMediaDownloader } from './mediaDownload';

/** 提交幂等回执存储 */
export interface SubmitReceiptStore {
  /**
   * 读取回执
   * @param clientId 客户端标识
   * @param submitId 提交标识
   * @returns 任务标识；未命中返回 null
   */
  get(clientId: string, submitId: string): string | null;
  /**
   * 写入回执
   * @param input 回执内容
   */
  put(input: {
    clientId: string;
    submitId: string;
    taskId: string;
    createdAt?: number;
  }): void;
  /**
   * 判断回执指向的任务是否仍然有效
   * @param taskId 任务标识
   * @returns 是否仍有效
   */
  isActive(taskId: string): boolean;
}

/**
 * 创建提交幂等回执存储
 * 回执与 aria2 历史同库持久化，媒体任务按内存任务表校验有效性
 * @returns 回执存储
 */
export const createSubmitReceiptStore = (): SubmitReceiptStore => ({
  get(clientId, submitId) {
    try {
      return getAria2HistoryStore().getSubmitReceipt(clientId, submitId);
    } catch {
      return null;
    }
  },
  put(input) {
    try {
      getAria2HistoryStore().upsertSubmitReceipt(input);
    } catch {
      // 回执写入失败不影响本次提交
    }
  },
  isActive(taskId) {
    if (!taskId) {
      return false;
    }
    try {
      const mediaTask = getSharedMediaDownloader().get(taskId);
      if (mediaTask) {
        // 已取消的媒体任务视为已移除，允许用户重新下载
        return mediaTask.status !== 'cancelled';
      }
    } catch {
      // 媒体下载器未初始化时继续按 aria2 历史校验
    }
    try {
      return getAria2HistoryStore().isSubmitReceiptActive(taskId);
    } catch {
      return false;
    }
  },
});
