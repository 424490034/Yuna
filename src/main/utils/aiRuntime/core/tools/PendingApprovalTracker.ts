// info 待审批跟踪器 — 跟踪 needsApproval 返回 true 的工具调用
// info 在 stream end 后检测哪些工具等待审批，供 Agent 代码广播审批请求
// info 线程安全：使用 requestId 隔离不同请求的待审批列表

import { aiLogger } from '../../../logger';

// info 待审批条目（轻量版，仅用于跟踪）
export interface PendingApprovalEntry {
  // info 审批唯一 ID
  approvalId: string;
  // info 工具调用 ID
  toolCallId: string;
  // info 工具名称
  toolName: string;
  // info 工具输入
  input: Record<string, unknown>;
  // info 注册时间戳
  createdAt: number;
}

// info 待审批跟踪器类
// info 按 requestId 隔离，防止并发请求冲突
class PendingApprovalTrackerClass {
  // info 待审批映射：requestId → PendingApprovalEntry[]
  private pending: Map<string, PendingApprovalEntry[]> = new Map();

  // info 记录工具调用等待审批
  // info 在 needsApproval 返回 true 时调用
  track(requestId: string, entry: Omit<PendingApprovalEntry, 'createdAt'>): void {
    const fullEntry: PendingApprovalEntry = {
      ...entry,
      createdAt: Date.now(),
    };

    const existing = this.pending.get(requestId);
    if (existing) {
      existing.push(fullEntry);
    } else {
      this.pending.set(requestId, [fullEntry]);
    }

    aiLogger.info(
      `[PendingApprovalTracker] 跟踪: requestId=${requestId}, tool=${entry.toolName}, approvalId=${entry.approvalId}`,
    );
  }

  // info 获取并清空指定请求的待审批列表
  // info 在 stream end 后调用，返回所有等待审批的工具
  drain(requestId: string): PendingApprovalEntry[] {
    const entries = this.pending.get(requestId);
    if (!entries || entries.length === 0) {
      return [];
    }
    this.pending.delete(requestId);
    return entries;
  }

  // info 检查指定请求是否有待审批项
  hasPending(requestId: string): boolean {
    const entries = this.pending.get(requestId);
    return entries !== undefined && entries.length > 0;
  }

  // info 清除指定请求的待审批项（请求取消/错误时调用）
  clear(requestId: string): void {
    this.pending.delete(requestId);
  }

  // info 获取所有待审批项的总数
  get totalPending(): number {
    let count = 0;
    for (const entries of this.pending.values()) {
      count += entries.length;
    }
    return count;
  }
}

// info 进程级单例
let trackerInstance: PendingApprovalTrackerClass | null = null;

// info 获取待审批跟踪器单例
export function getPendingApprovalTracker(): PendingApprovalTrackerClass {
  if (!trackerInstance) {
    trackerInstance = new PendingApprovalTrackerClass();
  }
  return trackerInstance;
}

// info 重置单例（用于测试）
export function resetPendingApprovalTracker(): void {
  trackerInstance = null;
}
