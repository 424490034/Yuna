// info 下载中心任务来源的运行时事件
// info 任务重试会换新 gid，调用方通过该事件跟随新任务

import type { DownloadTaskSourceId } from '../../../shared/download/taskSource';
import type { DownloadTaskGroupMeta } from '../../../shared/download/taskGroup';

/** 任务被重试替换的元数据 */
export interface TaskSourceReplacementEvent {
  /** 被替换的旧 gid */
  previousGid: string;
  /** 新任务 gid */
  nextGid: string;
  /** 继承的下载来源 */
  source: DownloadTaskSourceId;
  /** 继承的下载批次 */
  group?: DownloadTaskGroupMeta;
}

/** 来源替换监听器集合（仅进程内，不持久化） */
const listeners = new Set<(event: TaskSourceReplacementEvent) => void>();

/**
 * 订阅任务来源替换事件
 * @param listener 收到旧新 gid 与来源的回调
 * @returns 取消订阅函数
 */
export function subscribeTaskSourceReplacement(
  listener: (event: TaskSourceReplacementEvent) => void,
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * 通知任务来源替换；单个监听方异常不影响其他监听方
 * @param event 替换事件元数据
 */
export function notifyTaskSourceReplacement(
  event: TaskSourceReplacementEvent,
): void {
  for (const listener of [...listeners]) {
    try {
      listener(event);
    } catch {
      // info 监听方异常不影响任务重试结果
    }
  }
}
