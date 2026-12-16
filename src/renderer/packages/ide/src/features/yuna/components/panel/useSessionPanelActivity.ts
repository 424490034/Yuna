/**
 * useSessionPanelActivity — 宿主会话面板读取已登记活动源的订阅 Hook。
 *
 * 行为：订阅活动登记快照与条目快照，挂载期间 hold(sessionId) 维持该会话的活动观察；
 * 卸载时释放持有。空会话或无条目时返回空列表，不产生占位刷新。
 */
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { sessionPanelActivityHub } from '../../extensions/dshRuntime/dshSessionPanelActivityHub';
import type { SessionActivity, SessionActivityItem } from './sessionActivityModel';

/** 一个活动分区及其当前条目 */
export interface SessionActivityEntry {
  /** 活动源 */
  activity: SessionActivity;
  /** 当前会话下的活动条目列表（非空） */
  items: readonly SessionActivityItem[];
}

/**
 * 订阅当前会话的活动分区列表
 *
 * @param sessionId 会话线程 id；为空时不持有任何观察
 * @returns 有内容的活动分区（按 order 升序）
 */
export function useSessionPanelActivities(sessionId: string | null): readonly SessionActivityEntry[] {
  const registered = useSyncExternalStore(
    sessionPanelActivityHub.registeredActivities.subscribe,
    sessionPanelActivityHub.registeredActivities.getSnapshot,
    sessionPanelActivityHub.registeredActivities.getSnapshot,
  );
  const itemsBySession = useSyncExternalStore(
    sessionPanelActivityHub.items.subscribe,
    sessionPanelActivityHub.items.getSnapshot,
    sessionPanelActivityHub.items.getSnapshot,
  );
  useEffect(() => {
    if (!sessionId) {
      return;
    }
    const release = sessionPanelActivityHub.hold(sessionId);
    return () => {
      release();
    };
  }, [sessionId]);
  return useMemo(() => {
    if (!sessionId) {
      return [];
    }
    const byActivity = itemsBySession.get(sessionId);
    if (!byActivity) {
      return [];
    }
    const sorted = [...registered].sort((left, right) => (left.order ?? 200) - (right.order ?? 200));
    const entries: SessionActivityEntry[] = [];
    for (const activity of sorted) {
      const items = byActivity.get(activity.id);
      if (items && items.length > 0) {
        entries.push({ activity, items });
      }
    }
    return entries;
  }, [itemsBySession, registered, sessionId]);
}

/**
 * 活动列表的周期时钟：存在运行中计时或相对时间时按指定间隔刷新当前时间
 *
 * @param tickMs 刷新间隔（0 表示不启动定时器）
 * @returns 当前 epoch 毫秒时间戳
 */
export function useSessionActivityNow(tickMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (tickMs <= 0) {
      return;
    }
    setNow(Date.now());
    const timer = setInterval(() => {
      setNow(Date.now());
    }, tickMs);
    return () => {
      clearInterval(timer);
    };
  }, [tickMs]);
  return now;
}
