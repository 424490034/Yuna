/**
 * liveTurnSnapshotStore — 进行中轮次快照登记表（主进程内存单例）
 *
 * 在统一事件出口拦截流式事件并累积；窗口重进 / 切回会话时由
 * `threads:messages` / `agent:getSession` 下发，渲染层据此恢复进行中内容。
 *
 * 生命周期：
 * - 主聊天轮次：首个片段懒创建，无 scope 的 done 或显式中止清除（error 不清，由轮次收尾统一清）；
 * - 团队轮次：按 teamRoleScope 分桶，某角色 done/error 只移除该桶（其余角色继续累积）；
 * - 子代理流（parentToolCallId）：不参与主聊天快照。
 */
import type { LiveTurnSnapshot } from '../../../../../shared/ide/liveTurn';
import {
  appendLiveTurnFragment,
  createLiveTurnAccumulator,
  hasLiveTurnContent,
  isLiveTurnTerminalEvent,
  isLiveTurnRoleTerminalEvent,
  liveTurnScopeKey,
  readLiveTurnScope,
  readLiveTurnThreadId,
  snapshotLiveTurn,
  toLiveTurnFragment,
  type LiveTurnAccumulator,
} from './liveTurnSnapshotCore';

/** 线程 → 进行中轮次累积器 */
const liveTurns = new Map<string, LiveTurnAccumulator>();

/** 读取对象型载荷（非对象返回 null） */
function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

/** 判定事件是否来自子代理流（parentToolCallId 有值） */
function isParentScopedEvent(payload: unknown): boolean {
  const record = asRecord(payload);
  return typeof record?.parentToolCallId === 'string' && record.parentToolCallId.length > 0;
}

/**
 * 登记线程轮次起点（新轮开始覆盖旧残留）。
 * @param threadId 线程 id
 * @param startedAt 轮次开始时间戳（缺省当前时刻）
 * @param now 当前时刻
 */
export function beginLiveTurn(
  threadId: string,
  startedAt = Date.now(),
  now = Date.now(),
): void {
  if (!threadId) {
    return;
  }
  liveTurns.set(threadId, createLiveTurnAccumulator(threadId, startedAt, now));
}

/**
 * 观察一条流式事件：收录为可重放片段；终态事件按桶收敛。
 * @param payload 事件载荷
 * @param now 当前时刻
 */
export function observeLiveTurnEvent(payload: unknown, now = Date.now()): void {
  const threadId = readLiveTurnThreadId(payload);
  if (!threadId) {
    return;
  }
  // info 子代理流由侧栏承载，不进主聊天快照（其 done 也不得清除主轮次）
  if (isParentScopedEvent(payload)) {
    return;
  }
  const scope = readLiveTurnScope(payload);
  const terminal =
    isLiveTurnTerminalEvent(payload) ||
    (scope !== null && isLiveTurnRoleTerminalEvent(payload));
  if (terminal) {
    const state = liveTurns.get(threadId);
    if (!state) {
      return;
    }
    if (scope) {
      // info 团队某角色结束：只收敛该角色桶，其余角色继续累积
      state.roles.delete(liveTurnScopeKey(scope));
      if (!hasLiveTurnContent(state)) {
        liveTurns.delete(threadId);
      }
      return;
    }
    liveTurns.delete(threadId);
    return;
  }
  const fragment = toLiveTurnFragment(payload);
  if (!fragment) {
    return;
  }
  const state = liveTurns.get(threadId) ?? createLiveTurnAccumulator(threadId, now, now);
  liveTurns.set(threadId, appendLiveTurnFragment(state, fragment, now, scope));
}

/**
 * 读取线程进行中轮次快照。
 * @param threadId 线程 id
 * @param startedAtOverride 权威轮次起点（运行态摘要；缺省用首帧时刻）
 * @returns 快照；无内容返回 null
 */
export function readLiveTurnSnapshot(
  threadId: string,
  startedAtOverride?: number,
): LiveTurnSnapshot | null {
  if (!threadId) {
    return null;
  }
  const state = liveTurns.get(threadId);
  if (!state || !hasLiveTurnContent(state)) {
    return null;
  }
  const snapshot = snapshotLiveTurn(state);
  if (typeof startedAtOverride === 'number' && startedAtOverride > 0) {
    snapshot.startedAt = startedAtOverride;
  }
  return snapshot;
}

/**
 * 清除线程快照（轮次收尾 / 中止 / 线程删除）。
 * @param threadId 线程 id
 */
export function clearLiveTurnSnapshot(threadId: string): void {
  if (!threadId) {
    return;
  }
  liveTurns.delete(threadId);
}

/** 测试重置：清空全部线程快照 */
export function resetLiveTurnSnapshotsForTest(): void {
  liveTurns.clear();
}
