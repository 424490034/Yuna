/**
 * subagentCompletionDeliveryCore — 子代理完成通知投递决策纯核心。
 *
 * 语义：
 * - 每个任务只投递一次；已投递标记随任务快照持久化，重启后不重复；
 * - 等待者已直接消费结果的完成事件不再二次投递；
 * - 父代理仍在运行时优先入其输入队列（忙时排队、空闲即唤醒）；
 * - 顶层会话按线程后续消息投递（父线程忙时排队）。
 */

/** 完成通知投递动作 */
export type SubagentCompletionAction =
  | 'already-delivered'
  | 'suppressed'
  | 'wait-consumed'
  | 'queue-spawner'
  | 'thread-follow-up'
  | 'not-completed';

/** 投递决策入参 */
export interface SubagentCompletionDecisionInput {
  /** 任务是否已进入完成/失败终态 */
  completed: boolean;
  /** 任务是否停驻在运行中（停止态不走完成通知） */
  stopped?: boolean;
  /** 已完成通知是否已投递（持久化标记） */
  completionDelivered?: boolean;
  /** 是否由步骤报告覆盖（步骤图子任务） */
  suppressCompletionNotice?: boolean;
  /** 是否有等待者已直接消费结果 */
  hasWaiter: boolean;
  /** 父代理是否仍在运行（完成消息可入其输入队列） */
  spawnerRunning: boolean;
}

/** 投递决策结果 */
export interface SubagentCompletionDecision {
  /** 投递动作 */
  action: SubagentCompletionAction;
  /** 是否需要投递消息 */
  deliver: boolean;
}

/**
 * 解析完成通知投递动作。
 *
 * @param input 决策事实
 * @returns 投递动作与是否需要投递
 */
export function resolveSubagentCompletionDelivery(
  input: SubagentCompletionDecisionInput,
): SubagentCompletionDecision {
  if (input.completionDelivered) {
    return { action: 'already-delivered', deliver: false };
  }
  if (input.suppressCompletionNotice) {
    return { action: 'suppressed', deliver: false };
  }
  if (!input.completed) {
    return { action: 'not-completed', deliver: false };
  }
  if (input.hasWaiter) {
    return { action: 'wait-consumed', deliver: false };
  }
  if (input.spawnerRunning) {
    return { action: 'queue-spawner', deliver: true };
  }
  return { action: 'thread-follow-up', deliver: true };
}
