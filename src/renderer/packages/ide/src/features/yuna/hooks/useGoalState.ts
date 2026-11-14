/** useGoalState — 线程目标状态加载与实时事件同步。 */

import { useCallback, useEffect, useState } from 'react';
import { useGoalStateSnapshot } from '../apis/goalState';
import type { GoalModeStateView } from '../types/goalTypes';

/** 目标状态事件载荷 */
interface GoalUpdatedPayload {
  /** 事件类型 */
  type: 'goal_updated';
  /** 线程标识 */
  threadId: string;
  /** 目标模式状态 */
  state: GoalModeStateView | null;
}

/** 线程目标状态 hook */
export function useGoalState(threadId: string | null | undefined) {
  /** 当前目标状态 */
  const [state, setState] = useState<GoalModeStateView | null>(null);
  /** 状态请求器 */
  const [, request] = useGoalStateSnapshot();

  /** 拉取当前线程目标状态 */
  const load = useCallback(
    async (id: string) => {
      try {
        const response = await request({ data: { action: 'get', threadId: id } });
        const data = response?.data;
        setState(data?.ok ? (data.state ?? null) : null);
      } catch {
        setState(null);
      }
    },
    [request],
  );

  useEffect(() => {
    if (!threadId) {
      setState(null);
      return;
    }
    void load(threadId);
    const unsubscribe = window.yunaShell?.subscribeChat?.((raw: unknown) => {
      const payload = raw as Partial<GoalUpdatedPayload>;
      if (payload.type !== 'goal_updated' || payload.threadId !== threadId) {
        return;
      }
      setState(payload.state ?? null);
    });
    return () => {
      unsubscribe?.();
    };
  }, [load, threadId]);

  return state;
}
