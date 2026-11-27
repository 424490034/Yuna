import { useCallback, useEffect, useRef } from 'react';

/** 空闲入睡阈值（毫秒） */
const SLEEP_IDLE_MS = 5 * 60 * 1000;

/** 默认梦话周期（毫秒；settings.eventsRefreshSec.sleepTalk 秒，缺省 60s） */
const DEFAULT_SLEEP_TALK_MS = 60 * 1000;

/** 睡眠系统回调 */
export type SleepSystemCallbacks = {
  /** 触发入睡 */
  onSleep: () => void;
  /** 梦话冒泡（睡中周期触发；sleepTalkMs<=0 时关闭） */
  onSleepTalk?: () => void;
  /** 梦话周期毫秒（settings.eventsRefreshSec.sleepTalk × 1000；缺省 60s） */
  sleepTalkMs?: number;
};

/** 睡眠系统控制器 */
export type SleepSystemController = {
  /** 记录一次交互（重置空闲计时并取消待入睡定时） */
  markInteraction: () => void;
  /** 标记进入睡眠（梦话周期启动入口） */
  markAsleep: () => void;
  /** 标记唤醒（梦话周期停止） */
  markAwake: () => void;
};

/** 空闲入睡调度（5 分钟无交互触发 onSleep）+ 睡中梦话周期调度 */
export const useSleepSystem = (
  callbacks: SleepSystemCallbacks,
): SleepSystemController => {
  /** 回调引用 */
  const callbacksRef = useRef(callbacks);
  callbacksRef.current = callbacks;

  /** 入睡定时器 */
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** 梦话周期定时器 */
  const talkTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  /** 清除入睡定时器 */
  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  /** 清除梦话周期定时器 */
  const clearTalkTimer = useCallback(() => {
    if (talkTimerRef.current) {
      clearInterval(talkTimerRef.current);
      talkTimerRef.current = null;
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

  /** 标记进入睡眠：启动梦话周期（周期<=0 时不开） */
  const markAsleep = useCallback(() => {
    clearTalkTimer();
    /** 梦话周期（毫秒） */
    const talkMs = callbacksRef.current.sleepTalkMs ?? DEFAULT_SLEEP_TALK_MS;
    if (!callbacksRef.current.onSleepTalk || talkMs <= 0) {
      return;
    }
    talkTimerRef.current = setInterval(() => {
      callbacksRef.current.onSleepTalk?.();
    }, talkMs);
  }, [clearTalkTimer]);

  /** 标记唤醒：停止梦话周期 */
  const markAwake = useCallback(() => {
    clearTalkTimer();
  }, [clearTalkTimer]);

  /** 挂载即开始计时，卸载清理 */
  useEffect(() => {
    markInteraction();
    return () => {
      clearTimer();
      clearTalkTimer();
    };
  }, [markInteraction, clearTimer, clearTalkTimer]);

  return { markInteraction, markAsleep, markAwake };
};
