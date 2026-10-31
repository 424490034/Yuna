import { useCallback, useEffect, useRef } from 'react';

/** 空闲入睡阈值（毫秒） */
const SLEEP_IDLE_MS = 5 * 60 * 1000;

/** 睡眠系统回调 */
export type SleepSystemCallbacks = {
  /** 触发入睡 */
  onSleep: () => void;
};

/** 睡眠系统控制器 */
export type SleepSystemController = {
  /** 记录一次交互（重置空闲计时并取消待入睡定时） */
  markInteraction: () => void;
};

/** 空闲入睡调度（5 分钟无交互触发 onSleep） */
export const useSleepSystem = (
  callbacks: SleepSystemCallbacks,
): SleepSystemController => {
  /** 回调引用 */
  const callbacksRef = useRef(callbacks);
  callbacksRef.current = callbacks;

  /** 入睡定时器 */
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  /** 清除入睡定时器 */
  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  /** 记录交互：清除旧定时并重新计时 */
  const markInteraction = useCallback(() => {
    clearTimer();
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      callbacksRef.current.onSleep();
    }, SLEEP_IDLE_MS);
  }, [clearTimer]);

  /** 挂载即开始计时，卸载清理 */
  useEffect(() => {
    markInteraction();
    return () => {
      clearTimer();
    };
  }, [markInteraction, clearTimer]);

  return { markInteraction };
};
