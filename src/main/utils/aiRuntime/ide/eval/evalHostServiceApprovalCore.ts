import { createEvalApprovalLedger } from './evalApprovalCore';
import type { EvalApprovalLedger, EvalApprovalRecord } from './evalApprovalCore';
import type { EvalHostApprovalSnapshot } from './evalHostServiceTypes';
import type { EvalApprovalRequest } from './evalToolBridgeTypes';

// 审批等待项
interface PendingApprovalWaiter {
  // 决策回调
  resolve: (granted: boolean) => void;
  // 过期定时器
  timer: ReturnType<typeof setTimeout>;
}

// 审批控制面创建选项
export interface EvalHostApprovalControlOptions {
  // 审批有效期
  ttlMs: number;
  // 当前时间函数
  now?: () => number;
}

// 宿主审批控制面
export interface EvalHostApprovalControl {
  // 读取当前账本
  lease: () => EvalApprovalLedger;
  // 登记审批请求并等待决策
  request: (request: EvalApprovalRequest) => Promise<boolean>;
  // 批准待审批记录
  approve: (requestId: string, reason?: string) => EvalHostApprovalSnapshot | null;
  // 拒绝待审批记录
  deny: (requestId: string, reason?: string) => EvalHostApprovalSnapshot | null;
  // 读取待审批快照
  pending: () => EvalHostApprovalSnapshot[];
  // 重置账本
  reset: () => void;
  // 释放账本
  dispose: () => void;
}

// 复制审批记录为宿主快照
export function toApprovalSnapshot(record: EvalApprovalRecord): EvalHostApprovalSnapshot {
  return {
    requestId: record.requestId,
    status: record.status,
    tool: record.tool,
    reason: record.reason,
    createdAt: record.createdAt,
    expiresAt: record.expiresAt,
    ...(record.decidedAt === undefined ? {} : { decidedAt: record.decidedAt }),
    ...(record.decisionReason === undefined ? {} : { decisionReason: record.decisionReason }),
  };
}

// 创建宿主审批控制面
export function createEvalHostApprovalControl(
  options: EvalHostApprovalControlOptions,
): EvalHostApprovalControl {
  // 当前时间函数
  const now = options.now ?? Date.now;
  // 审批有效期
  const ttlMs = options.ttlMs;
  // 待审批等待表
  const waiters = new Map<string, PendingApprovalWaiter>();
  // 是否已释放
  let disposed = false;

  // 创建审批账本
  const createLedger = (): EvalApprovalLedger => createEvalApprovalLedger({ ttlMs, now });
  // 当前审批账本
  let ledger = createLedger();

  // 结束单个审批等待
  const settleWaiter = (requestId: string, granted: boolean): void => {
    const waiter = waiters.get(requestId);
    if (!waiter) {
      return;
    }
    waiters.delete(requestId);
    clearTimeout(waiter.timer);
    waiter.resolve(granted);
  };

  // 结束全部审批等待
  const settleAll = (granted: boolean): void => {
    for (const requestId of Array.from(waiters.keys())) {
      settleWaiter(requestId, granted);
    }
  };

  // 登记审批请求并等待宿主决策
  const request = (input: EvalApprovalRequest): Promise<boolean> => {
    if (disposed) {
      return Promise.resolve(false);
    }
    const record = ledger.request({
      requestId: input.requestId,
      tool: input.tool,
      reason: input.reason,
      ttlMs,
    });
    if (record.status !== 'pending') {
      return Promise.resolve(record.status === 'approved');
    }
    return new Promise<boolean>((resolve) => {
      const remainingMs = Math.max(1, record.expiresAt - now());
      const timer = setTimeout(() => settleWaiter(input.requestId, false), remainingMs);
      waiters.set(input.requestId, { resolve, timer });
    });
  };

  // 批准待审批记录
  const approve = (requestId: string, reason?: string): EvalHostApprovalSnapshot | null => {
    if (disposed) {
      return null;
    }
    const record = ledger.approve(requestId, reason);
    if (!record) {
      return null;
    }
    settleWaiter(requestId, true);
    return toApprovalSnapshot(record);
  };

  // 拒绝待审批记录
  const deny = (requestId: string, reason?: string): EvalHostApprovalSnapshot | null => {
    if (disposed) {
      return null;
    }
    const record = ledger.deny(requestId, reason);
    if (!record) {
      return null;
    }
    settleWaiter(requestId, false);
    return toApprovalSnapshot(record);
  };

  // 读取待审批记录快照
  const pending = (): EvalHostApprovalSnapshot[] => {
    if (disposed) {
      return [];
    }
    return ledger
      .list()
      .filter((record) => record.status === 'pending')
      .map(toApprovalSnapshot);
  };

  // 重置审批账本
  const reset = (): void => {
    if (disposed) {
      return;
    }
    settleAll(false);
    ledger.dispose();
    ledger = createLedger();
  };

  // 释放审批账本
  const dispose = (): void => {
    if (disposed) {
      return;
    }
    disposed = true;
    settleAll(false);
    ledger.dispose();
  };

  return { lease: () => ledger, request, approve, deny, pending, reset, dispose };
}
