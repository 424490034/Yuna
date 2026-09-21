// info 审批注册表 — 管理所有待审批的工具调用
// info 使用 Map<approvalId, PendingApproval> 存储待审批条目
// info register() 记录待审批条目（含超时定时器）
// info dispatch() resolve Promise 并触发后续流程
// info 同一 approvalId 只能被 dispatch 一次（防止多窗口冲突）

import type {
  PendingApproval,
  PermissionResult,
  DispatchDecision,
} from '../../../ai/tools/_shared/approvalTypes';
import { aiLogger } from '../../../logger';

// info 默认审批超时（60 秒）
const DEFAULT_APPROVAL_TIMEOUT_MS = 60_000;

// info 审批注册表类
export class ToolApprovalRegistry {
  // info 待审批条目 Map（approvalId → PendingApproval）
  private pending: Map<string, PendingApproval> = new Map();
  // info 已 dispatch 的 approvalId 集合（防止重复 dispatch）
  private dispatched: Set<string> = new Set();
  // info 超时定时器 Map（approvalId → NodeJS.Timeout）
  private timeouts: Map<string, NodeJS.Timeout> = new Map();

  // info 注册待审批条目
  // info timeoutMs > 0 时，超时后自动拒绝
  register(entry: Omit<PendingApproval, 'createdAt'>): void {
    const pendingEntry: PendingApproval = {
      ...entry,
      createdAt: Date.now(),
    };

    this.pending.set(entry.approvalId, pendingEntry);

    // info 设置超时定时器
    const timeoutMs = entry.timeoutMs ?? DEFAULT_APPROVAL_TIMEOUT_MS;
    if (timeoutMs > 0) {
      const timer = setTimeout(() => {
        this.dispatch(entry.approvalId, {
          approved: false,
          reason: '审批超时',
        });
      }, timeoutMs);
      this.timeouts.set(entry.approvalId, timer);
    }

    aiLogger.info(
      `[ToolApprovalRegistry] 注册待审批: approvalId=${entry.approvalId}, tool=${entry.toolName}, timeout=${timeoutMs}ms`,
    );
  }

  // info 分发审批决策（resolve 对应 Promise）
  // info 同一 approvalId 只能 dispatch 一次，后续调用返回 false
  // info 单路径设计：approvalCompletionHandler 注册条目 → resolve 注册的 Promise
  // info 注：needsApproval 已采用 AI SDK v6 语义（返回 boolean 立即决策），不再有 FIFO 队列需要 resolve
  dispatch(approvalId: string, decision: DispatchDecision): boolean {
    // info 防止重复 dispatch
    if (this.dispatched.has(approvalId)) {
      aiLogger.warn(
        `[ToolApprovalRegistry] approvalId=${approvalId} 已被 dispatch，忽略重复调用`,
      );
      return false;
    }

    const entry = this.pending.get(approvalId);

    // info 无注册条目 → 无法 resolve
    if (!entry) {
      aiLogger.warn(
        `[ToolApprovalRegistry] approvalId=${approvalId} 未找到注册条目`,
      );
      return false;
    }

    // info 标记为已 dispatch
    this.dispatched.add(approvalId);

    // info 清除超时定时器
    const timer = this.timeouts.get(approvalId);
    if (timer) {
      clearTimeout(timer);
      this.timeouts.delete(approvalId);
    }

    // info resolve 注册的 Promise（通知 handleStreamCompletion / continueConversation 路径）
    const result: PermissionResult = {
      approved: decision.approved,
      reason: decision.reason,
      updatedInput: decision.updatedInput,
    };
    entry.resolve(result);

    // info 清理注册条目
    this.pending.delete(approvalId);

    aiLogger.info(
      `[ToolApprovalRegistry] dispatch: approvalId=${approvalId}, approved=${decision.approved}`,
    );
    return true;
  }

  // info 按会话 ID 批量中止
  // info 用于会话终止时清理所有相关审批
  // info M7: toolCallId 实际存储的是 approvalId（注册时故意替换），与 sessionId 不匹配
  // info 因此优先按注册时记录的 topicId 精确匹配，兼容旧格式按 toolCallId 前缀匹配
  abort(sessionId: string, reason?: string): void {
    const abortReason = reason ?? '会话已中止';
    for (const [approvalId, entry] of this.pending) {
      const matchByTopic = entry.topicId === sessionId;
      const matchByToolCall = entry.toolCallId.startsWith(sessionId);
      if (matchByTopic || matchByToolCall) {
        this.dispatch(approvalId, { approved: false, reason: abortReason });
      }
    }
  }

  // info 清空所有待审批条目
  clear(reason?: string): void {
    const clearReason = reason ?? '注册表已清空';
    for (const [approvalId] of this.pending) {
      this.dispatch(approvalId, { approved: false, reason: clearReason });
    }
  }

  // info 获取待审批条目数量
  get size(): number {
    return this.pending.size;
  }

  // info 获取指定 approvalId 的待审批条目（用于调试）
  getPending(approvalId: string): PendingApproval | undefined {
    return this.pending.get(approvalId);
  }
}
