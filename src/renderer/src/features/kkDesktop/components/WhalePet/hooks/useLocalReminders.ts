import { useEffect, useRef } from 'react';

/** 提醒回调集合 */
export type LocalReminderCallbacks = {
  /** 番茄钟到点 */
  onPomodoro: () => void;
  /** 深夜关怀到点 */
  onNightCare: () => void;
};

/** 调度所需设置（气泡总开关 + 各提醒开关与间隔） */
export type LocalReminderSettings = {
  /** 提醒气泡总开关 */
  bubbleNotice: boolean;
  /** 番茄钟开关 */
  pomodoroEnabled: boolean;
  /** 番茄钟间隔（分钟） */
  pomodoroMinutes: number;
  /** 深夜关怀开关 */
  nightCareEnabled: boolean;
  /** 深夜关怀间隔（分钟） */
  nightCareMinutes: number;
};

/** 工作状态探测（由 WhalePet 注入，番茄钟仅空闲阶段触发） */
export type WorkingStateProbe = {
  /** 是否处于 ide 工作中（true 时番茄钟顺延） */
  isWorking: () => boolean;
};

/** useLocalReminders 入参 */
export type LocalRemindersOptions = {
  /** 提醒回调 */
  callbacks: LocalReminderCallbacks;
  /** 设置引用（每 tick 读取最新值） */
  settingsRef: React.MutableRefObject<LocalReminderSettings | null>;
  /** 工作状态探测 */
  workingState: WorkingStateProbe;
  /** 是否启用（多窗口仅主实例窗口调度，缺省 true） */
  enabled?: boolean;
};

/** 轮询间隔（毫秒，时间戳判定基于此粒度） */
const TICK_INTERVAL_MS = 30 * 1000;

/** 番茄钟默认间隔（分钟，设置缺失时兜底） */
const POMODORO_DEFAULT_MINUTES = 25;

/** 深夜关怀默认间隔（分钟，设置缺失时兜底） */
const NIGHT_CARE_DEFAULT_MINUTES = 20;

/** 深夜关怀时段：起始小时（23:00） */
const NIGHT_CARE_START_HOUR = 23;

/** 深夜关怀时段：结束小时（05:00） */
const NIGHT_CARE_END_HOUR = 5;

/** 当前小时是否落在深夜关怀窗口（23:00-次日 05:00，跨零点） */
const isNightCareWindow = (now: Date): boolean => {
  const hour = now.getHours();
  return hour >= NIGHT_CARE_START_HOUR || hour < NIGHT_CARE_END_HOUR;
};

/**
 * 本地提醒调度（番茄钟/深夜关怀）
 * setInterval + 时间戳判定，避免 setTimeout 链漂移；全部受 bubbleNotice 总开关控制。
 */
export const useLocalReminders = ({
  callbacks,
  settingsRef,
  workingState,
  enabled = true,
}: LocalRemindersOptions): void => {
  /** 回调引用（避免定时器闭包过期） */
  const callbacksRef = useRef(callbacks);
  callbacksRef.current = callbacks;
  /** 工作状态探测引用 */
  const workingStateRef = useRef(workingState);
  workingStateRef.current = workingState;

  useEffect(() => {
    // info 多窗口仅主实例窗口调度，避免各窗重复弹番茄钟/深夜关怀
    if (!enabled) {
      return;
    }
    /** 番茄钟上次触发时间戳（0=未触发过，首 tick 即满足间隔判定） */
    let pomodoroLastAt = 0;
    /** 深夜关怀上次触发时间戳 */
    let nightCareLastAt = 0;

    /** 单次轮询：逐项做开关与间隔判定 */
    const tick = (): void => {
      const settings = settingsRef.current;
      if (!settings || !settings.bubbleNotice) {
        return;
      }
      const now = Date.now();

      // info 番茄钟：按间隔触发，仅空闲阶段（工作中顺延到下一 tick）
      const pomodoroIntervalMs =
        Math.max(1, settings.pomodoroMinutes || POMODORO_DEFAULT_MINUTES) *
        60 *
        1000;
      if (
        settings.pomodoroEnabled &&
        (pomodoroLastAt === 0 || now - pomodoroLastAt >= pomodoroIntervalMs) &&
        !workingStateRef.current.isWorking()
      ) {
        pomodoroLastAt = now;
        callbacksRef.current.onPomodoro();
      }

      // info 深夜关怀：仅 23:00-05:00 窗口内按间隔触发
      const nightCareIntervalMs =
        Math.max(1, settings.nightCareMinutes || NIGHT_CARE_DEFAULT_MINUTES) *
        60 *
        1000;
      if (
        settings.nightCareEnabled &&
        isNightCareWindow(new Date()) &&
        (nightCareLastAt === 0 || now - nightCareLastAt >= nightCareIntervalMs)
      ) {
        nightCareLastAt = now;
        callbacksRef.current.onNightCare();
      }

    };

    const timer = setInterval(tick, TICK_INTERVAL_MS);
    return () => {
      clearInterval(timer);
    };
  }, [settingsRef, enabled]);
};
