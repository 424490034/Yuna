/**
 * toolChoiceQueueRegistry — 按线程维护工具选择指令队列的进程级注册表。
 *
 * 口径：
 * - 同一线程在轮内/续跑轮复用同一队列，生产者入队、主循环 prepareStep 消费；
 * - 线程轮次结束或删除时重置，避免跨会话残留指令；
 * - 纯内存 Map，无 IO；供主循环、续跑调度与单测共享。
 */

import { ToolChoiceQueue } from './toolChoiceQueueCore';

/** 线程 id → 指令队列 */
const queues = new Map<string, ToolChoiceQueue>();

/**
 * 取线程的指令队列（不存在则创建）
 *
 * @param threadId 线程 id
 * @returns 该线程的队列实例
 */
export function getToolChoiceQueue(threadId: string): ToolChoiceQueue {
  const existing = queues.get(threadId);
  if (existing) {
    return existing;
  }
  const created = new ToolChoiceQueue();
  queues.set(threadId, created);
  return created;
}

/**
 * 重置线程的指令队列（清空并移除）
 *
 * @param threadId 线程 id
 */
export function resetToolChoiceQueue(threadId: string): void {
  queues.get(threadId)?.clear();
  queues.delete(threadId);
}

/**
 * 在线程队列中压入一次性工具选择（生产者入口）
 *
 * @param threadId 线程 id
 * @param choice 工具选择值
 * @param label 稳定标签
 */
export function pushThreadToolChoice(
  threadId: string,
  choice: 'auto' | 'none' | 'required' | { type: 'tool'; toolName: string },
  label: string,
): void {
  getToolChoiceQueue(threadId).pushOnce(choice, { label });
}
