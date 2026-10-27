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
  // info 审批作用域（session=本会话内同类操作免审批）
  scope?: 'session';
}

// info 审批等待器
interface ApprovalWaiter {
  resolve: (result: ApprovalWaiterResult) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout> | null;
  // info M6: 保存 abort 监听器引用，等待结束后移除，防止监听器泄漏
  abortSignal?: AbortSignal;
  onAbort?: () => void;
}

// info 全局 Map：conversationId → ApprovalWaiter
const waiterMap = new Map<string, ApprovalWaiter>();

// info 默认超时 5 分钟
const DEFAULT_TIMEOUT_MS = 5 * 60 * 1000;

// info 私有：移除等待器的 abort 监听器
function removeWaiterAbortListener(waiter: ApprovalWaiter): void {
  if (waiter.abortSignal && waiter.onAbort) {
    waiter.abortSignal.removeEventListener('abort', waiter.onAbort);
  }
}

// info 注册审批等待 — 返回 Promise，在审批完成或超时时 resolve/reject
export function registerApprovalWaiter(
  conversationId: string,
  abortSignal?: AbortSignal,
): Promise<ApprovalWaiterResult> {
  // info 先清理旧等待器
  unregisterApprovalWaiter(conversationId);

  // info 外部信号已中止：立即 reject，避免把已失效的 waiter 注册进 Map
  if (abortSignal?.aborted) {
    return Promise.reject(new DOMException('已取消', 'AbortError'));
  }

  return new Promise<ApprovalWaiterResult>((resolve, reject) => {
    // info 超时自动拒绝
    const timer = setTimeout(() => {
      unregisterApprovalWaiter(conversationId);
      aiLogger.warn(`[approvalWaiter] 审批超时: conversationId=${conversationId}`);
      reject(new Error('审批超时，已自动拒绝'));
    }, DEFAULT_TIMEOUT_MS);

    // info 外部中止信号
    let onAbort: (() => void) | undefined;
    if (abortSignal) {
      onAbort = () => {
        unregisterApprovalWaiter(conversationId);
        reject(new DOMException('已取消', 'AbortError'));
      };
      abortSignal.addEventListener('abort', onAbort, { once: true });
    }

    waiterMap.set(conversationId, { resolve, reject, timer, abortSignal, onAbort });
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
  // info M6: 正常完成后移除 abort 监听器，防止泄漏
  removeWaiterAbortListener(waiter);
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
    // info M6: 取消等待时同步移除 abort 监听器，防止泄漏
    removeWaiterAbortListener(waiter);
    waiterMap.delete(conversationId);
  }
}
