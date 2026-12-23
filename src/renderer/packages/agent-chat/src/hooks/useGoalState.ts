/** useGoalState — 线程目标状态加载、实时事件同步与用户停止 */

import { useCallback, useEffect, useState } from 'react';
import { useGoalStateSnapshot, useGoalStateStop } from '../apis/goalState';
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

/** 目标状态控制面 */
export interface GoalStateController {
  /** 当前目标状态 */
  state: GoalModeStateView | null;
  /** 停止请求进行中 */
  stopping: boolean;
  /** 停止当前目标，返回是否成功 */
  stop: () => Promise<boolean>;
}

/** 线程目标状态 hook */
export function useGoalState(
  threadId: string | null | undefined,
): GoalStateController {
  /** 当前目标状态 */
  const [state, setState] = useState<GoalModeStateView | null>(null);
  /** 停止请求进行中标记 */
  const [stopping, setStopping] = useState(false);
  /** 状态查询请求 */
  const [, request] = useGoalStateSnapshot();
  /** 停止请求 */
  const [, requestStop] = useGoalStateStop();

  /** 读取当前线程目标状态 */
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

  /** 停止当前目标（请求期间锁定，成功后同步回传状态） */
  const stop = useCallback(async (): Promise<boolean> => {
    if (!threadId || stopping) {
      return false;
    }
    setStopping(true);
    try {
      const response = await requestStop({
        data: { action: 'stop', threadId },
      });
      const data = response?.data;
      if (!data?.ok) {
        return false;
      }
      setState(data.state ?? null);
      return true;
    } catch {
      return false;
    } finally {
      setStopping(false);
    }
  }, [requestStop, stopping, threadId]);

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

  return { state, stopping, stop };
}
