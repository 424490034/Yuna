import { useCallback, useEffect, useRef } from 'react';

/** 时间感知场景 */
export type TimeScene = 'morning' | 'lunch' | 'night';

/** 时间窗口定义（小时，支持跨零点） */
const TIME_WINDOWS: Array<{
  scene: TimeScene;
  startHour: number;
  endHour: number;
}> = [
  { scene: 'morning', startHour: 8, endHour: 10 },
  { scene: 'night', startHour: 23, endHour: 3 },
];

/** 午餐触发小时 */
const LUNCH_HOUR = 12;

/** 检查间隔（毫秒） */
const CHECK_INTERVAL_MS = 60 * 1000;

/** 时间感知回调 */
export type TimeAwarenessCallbacks = {
  /** 触发时间场景（仅在空闲时会被状态机消费） */
  onTrigger: (scene: TimeScene) => void;
};

/** 时间感知控制器 */
export type TimeAwarenessController = {
  /** 当前是否处于午餐时段 */
  isLunchTime: () => boolean;
};

/** 判断小时是否落在窗口内（支持跨零点） */
const inWindow = (hour: number, startHour: number, endHour: number): boolean => {
  if (startHour <= endHour) {
    return hour >= startHour && hour < endHour;
  }
  return hour >= startHour || hour < endHour;
};

/** 时间感知调度（早/午/晚场景触发） */
export const useTimeAwareness = (
  callbacks: TimeAwarenessCallbacks,
): TimeAwarenessController => {
  /** 回调引用 */
  const callbacksRef = useRef(callbacks);
  callbacksRef.current = callbacks;

  /** 已触发过午餐的日期（每日一次） */
  const lastLunchDateRef = useRef('');

  /** 周期检查 */
  useEffect(() => {
    const check = () => {
      const now = new Date();
      const hour = now.getHours();
      for (const window of TIME_WINDOWS) {
        if (inWindow(hour, window.startHour, window.endHour)) {
          callbacksRef.current.onTrigger(window.scene);
          return;
        }
      }
      if (
        hour === LUNCH_HOUR &&
        lastLunchDateRef.current !== now.toDateString()
      ) {
        lastLunchDateRef.current = now.toDateString();
        callbacksRef.current.onTrigger('lunch');
      }
    };
    check();
    const timer = setInterval(check, CHECK_INTERVAL_MS);
    return () => clearInterval(timer);
  }, []);

  /** 查询午餐时段 */
  const isLunchTime = useCallback(() => {
    return new Date().getHours() === LUNCH_HOUR;
  }, []);

  return { isLunchTime };
};
