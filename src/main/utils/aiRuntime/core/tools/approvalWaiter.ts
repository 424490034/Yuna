// info approvalWaiter — 审批等待与通知机制
// info 当 SSE 流检测到 tool-approval-request 时，注册一个 Promise 等待
// info IPC 审批处理器在收到用户审批后，resolve 该 Promise 并携带审批结果
// info 这样 SSE 连接保持开启直到用户完成审批操作

import { aiLogger } from '../../../logger';

// info 审批结果
export interface ApprovalWaiterResult {
  approved: boolean;
  reason?: string;
  updatedInput?: Record<string, unknown>;
}

// info 审批等待器
interface ApprovalWaiter {
  resolve: (result: ApprovalWaiterResult) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout> | null;
}

// info 全局 Map：conversationId → ApprovalWaiter
const waiterMap = new Map<string, ApprovalWaiter>();

// info 默认超时 5 分钟
const DEFAULT_TIMEOUT_MS = 5 * 60 * 1000;

// info 注册审批等待 — 返回 Promise，在审批完成或超时时 resolve/reject
export function registerApprovalWaiter(
  conversationId: string,
  abortSignal?: AbortSignal,
): Promise<ApprovalWaiterResult> {
  // info 先清理旧等待器
  unregisterApprovalWaiter(conversationId);

  return new Promise<ApprovalWaiterResult>((resolve, reject) => {
    // info 超时自动拒绝
    const timer = setTimeout(() => {
      unregisterApprovalWaiter(conversationId);
      aiLogger.warn(`[approvalWaiter] 审批超时: conversationId=${conversationId}`);
      reject(new Error('审批超时，已自动拒绝'));
    }, DEFAULT_TIMEOUT_MS);

    // info 外部中止信号
    if (abortSignal) {
      abortSignal.addEventListener('abort', () => {
        unregisterApprovalWaiter(conversationId);
        reject(new DOMException('已取消', 'AbortError'));
      }, { once: true });
    }

    waiterMap.set(conversationId, { resolve, reject, timer });
    aiLogger.info(`[approvalWaiter] 注册审批等待: conversationId=${conversationId}`);
  });
}

// info 通知审批结果 — IPC 审批处理器调用，resolve 对应的 Promise
export function notifyApprovalComplete(
  conversationId: string,
  result: ApprovalWaiterResult,
): boolean {
  const waiter = waiterMap.get(conversationId);
  if (!waiter) {
    aiLogger.warn(`[approvalWaiter] 未找到等待器: conversationId=${conversationId}`);
    return false;
  }

  if (waiter.timer) clearTimeout(waiter.timer);
  waiter.resolve(result);
  waiterMap.delete(conversationId);
  aiLogger.info(
    `[approvalWaiter] 审批完成: conversationId=${conversationId}, approved=${result.approved}`,
  );
  return true;
}

// info 取消等待
export function unregisterApprovalWaiter(conversationId: string): void {
  const waiter = waiterMap.get(conversationId);
  if (waiter) {
    if (waiter.timer) clearTimeout(waiter.timer);
    waiterMap.delete(conversationId);
  }
}
