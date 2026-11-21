// info Tern 会话目标状态：维护真实目标列表、已选目标与过期原因
// info 解析目标只接受列表中的真实条目，过期编号以显式原因拒绝

import { selectTernTarget, type TernTarget } from './browserTernCore';
import { TernSessionError, requireQuery, type TernSessionState } from './browserTernSessionTypes';

/** 会话目标状态 */
export interface TernTargetState {
  /** 会话状态 */
  state: TernSessionState;
  /** 最近一次目标列表 */
  targets: TernTarget[];
  /** 已选目标 */
  selected?: TernTarget;
  /** 最近失效的目标编号 */
  staleTargetId?: string;
  /** 最近失效原因 */
  staleReason?: string;
}

/** 创建空目标状态 */
export function createTernTargetState(): TernTargetState {
  return { state: 'idle', targets: [] };
}

/** 记录过期目标并清除选择 */
export function markTargetStale(
  state: TernTargetState,
  targetId: string,
  reason: string,
): void {
  state.selected = undefined;
  state.state = 'stale';
  state.staleTargetId = targetId;
  state.staleReason = reason;
}

/** 清除过期标记与选择 */
export function clearTargetStale(state: TernTargetState): void {
  state.staleTargetId = undefined;
  state.staleReason = undefined;
}

/** 构造过期目标错误 */
export function createStaleError(state: TernTargetState, targetId: string): TernSessionError {
  return new TernSessionError(
    'stale-target',
    state.staleReason ?? `目标 ${targetId} 已过期`,
    targetId,
  );
}

/** 在真实目标列表中匹配编号或文本 */
export function matchTarget(state: TernTargetState, token: string): TernTarget | undefined {
  /** 目标选择结果 */
  const selection = selectTernTarget({ targets: state.targets, target: token });
  return selection.matched;
}

/** 选择目标并清理过期标记 */
export function selectTargetFromState(
  state: TernTargetState,
  query: string,
): TernTarget {
  /** 已校验查询编号 */
  const token = requireQuery(query);
  /** 命中的真实目标 */
  const target = matchTarget(state, token);
  if (!target) {
    if (token === state.staleTargetId) throw createStaleError(state, token);
    throw new TernSessionError('target-not-found', `未找到目标 ${token}`, token);
  }
  state.selected = target;
  state.state = 'ready';
  clearTargetStale(state);
  return target;
}

/** 解析或复核目标状态；refresh 用于重新读取真实列表 */
export async function resolveTargetFromState(input: {
  state: TernTargetState;
  query?: string;
  refresh(): Promise<void>;
}): Promise<TernTarget> {
  /** 可变目标状态 */
  const { state, query, refresh } = input;
  if (query !== undefined) {
    /** 已校验查询编号 */
    const token = requireQuery(query);
    if (token === state.staleTargetId) throw createStaleError(state, token);
    /** 缓存命中的目标 */
    const cached = matchTarget(state, token);
    if (cached) return cached;
    await refresh();
    /** 刷新后命中的目标 */
    const refreshed = matchTarget(state, token);
    if (refreshed) {
      clearTargetStale(state);
      return refreshed;
    }
    if (token === state.staleTargetId) throw createStaleError(state, token);
    throw new TernSessionError('target-not-found', `未找到目标 ${token}`, token);
  }
  if (!state.selected) {
    if (state.staleReason !== undefined) {
      throw createStaleError(state, state.staleTargetId ?? '');
    }
    throw new TernSessionError('no-selection', '尚未选择目标');
  }
  /** 已选目标编号 */
  const selectedId = state.selected.target;
  /** 缓存中的已选目标 */
  const current = state.targets.find((item) => item.target === selectedId);
  if (current) {
    state.selected = current;
    return current;
  }
  await refresh();
  /** 刷新后的已选目标 */
  const refreshed = state.targets.find((item) => item.target === selectedId);
  if (refreshed) {
    state.selected = refreshed;
    clearTargetStale(state);
    return refreshed;
  }
  markTargetStale(state, selectedId, `目标 ${selectedId} 已不在目标列表中`);
  throw createStaleError(state, selectedId);
}

/** 重连后复核已选目标 */
export function revalidateTargetAfterReconnect(state: TernTargetState): void {
  if (!state.selected) return;
  /** 重连前选中的目标编号 */
  const selectedId = state.selected.target;
  /** 重连后的同编号目标 */
  const current = state.targets.find((item) => item.target === selectedId);
  if (current) {
    state.selected = current;
    clearTargetStale(state);
    return;
  }
  markTargetStale(state, selectedId, `目标 ${selectedId} 在重连后不再可用`);
}
