/**
 * 上下文检查点状态（按线程内存态）：checkpoint 开启、rewind 结束时清理。
 * 检查点仅在一次探索回合内有效，不跨进程重启持久化；回退锚点由消息快照反查。
 */

/** 单个线程的活动检查点 */
export interface CheckpointState {
  /** 线程 id */
  threadId: string;
  /** 探索目标（模型自述） */
  goal: string;
  /** 开启时间（ISO 字符串） */
  startedAt: string;
}

/** 活动检查点表（线程 id → 状态） */
const activeCheckpoints = new Map<string, CheckpointState>();

/** 开启检查点：已有活动检查点时返回 null（不覆盖） */
export function beginCheckpoint(threadId: string, goal: string): CheckpointState | null {
  if (activeCheckpoints.has(threadId)) {
    return null;
  }
  const state: CheckpointState = {
    threadId,
    goal,
    startedAt: new Date().toISOString(),
  };
  activeCheckpoints.set(threadId, state);
  return state;
}

/** 读取活动检查点（缺失返回 null） */
export function getActiveCheckpoint(threadId: string): CheckpointState | null {
  return activeCheckpoints.get(threadId) ?? null;
}

/** 清理检查点（rewind 完成、线程删除或用户新回合时调用） */
export function clearCheckpoint(threadId: string): void {
  activeCheckpoints.delete(threadId);
}
