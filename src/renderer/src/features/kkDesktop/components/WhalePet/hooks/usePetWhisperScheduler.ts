/**
 * usePetWhisperScheduler — 碎碎念固定拍调度器（逐实例末次时刻 + 错峰队列，驱动各实例执行器）。
 *
 * 只负责节奏与顺序：读实例清单/周期/跳过判定，把到点实例排进 FIFO 队列，
 * 一次只让一只实例生成，完成后间隔固定错峰再发下一只；生成与演出由实例执行器完成。
 */
import { useEffect, useRef } from 'react';
import type { PetWhisperController } from './usePetWhisper';
import {
  collectDueWhisperPets,
  DEFAULT_WHISPER_INTERVAL_SEC,
  WHISPER_STAGGER_MS,
  type WhisperScheduleEntry,
} from './petWhisperSchedule';

/** 调度条目（在纯调度信息上附加逐实例跳过判定） */
export interface WhisperSchedulerEntry extends WhisperScheduleEntry {
  /** 是否睡眠中 */
  isSleeping: () => boolean;
  /** 是否被第三方占用锁 */
  isLocked: () => boolean;
}

/** 调度器入参 */
export interface UsePetWhisperSchedulerOptions {
  /** 当前可见实例清单 */
  entries: readonly WhisperSchedulerEntry[];
  /** 按实例取执行器（未注册返回 null） */
  getController: (petId: string) => PetWhisperController | null;
  /** 按实例取触发函数（优先于 getController；远程实例经主进程转发到目标窗口执行） */
  getTrigger?: (petId: string) => (() => Promise<void> | void) | null;
  /** 页面是否隐藏（缺省读 document.visibilityState） */
  isPageHidden?: () => boolean;
}

/**
 * 碎碎念固定拍调度器。
 *
 * 定时器只在挂载时建立一次，逐拍通过 ref 读取最新实例清单与执行器注册表；
 * 跳过（睡眠/锁占用/页面隐藏/队列已满）不推进末次时刻，下一拍满足条件即补说。
 */
export const usePetWhisperScheduler = (options: UsePetWhisperSchedulerOptions): void => {
  /** 最新入参引用（定时器闭包读取免依赖抖动） */
  const optionsRef = useRef(options);
  optionsRef.current = options;

  /** 固定拍建立（仅挂载执行一次；卸载清理拍与错峰定时器） */
  useEffect(() => {
    /** 是否已卸载 */
    let disposed = false;
    /** 拍定时器句柄 */
    let tickTimer: ReturnType<typeof setTimeout> | null = null;
    /** 错峰等待句柄 */
    let drainTimer: ReturnType<typeof setTimeout> | null = null;
    /** 是否正在生成（同一时刻只允许一只） */
    let pumping = false;
    /** 各实例末次入队时刻 */
    const lastWhisperAt = new Map<string, number>();
    /** 待发实例 FIFO 队列 */
    const pending: string[] = [];

    /** 页面是否隐藏（隐藏时跳过本轮） */
    const isHidden = (): boolean =>
      optionsRef.current.isPageHidden
        ? optionsRef.current.isPageHidden()
        : typeof document !== 'undefined' && document.visibilityState === 'hidden';

    /** 单实例跳过判定（睡眠/锁占用/页面隐藏） */
    const shouldSkip = (petId: string): boolean => {
      const entry = optionsRef.current.entries.find((item) => item.petId === petId);
      if (!entry) {
        return true;
      }
      return entry.isSleeping() || entry.isLocked() || isHidden();
    };

    /** 解析实例触发函数（远程实例经 getTrigger 走主进程转发；本地回退执行器） */
    const resolveTrigger = (petId: string): (() => Promise<void> | void) | null => {
      const remote = optionsRef.current.getTrigger?.(petId);
      if (remote) {
        return remote;
      }
      const controller = optionsRef.current.getController(petId);
      return controller ? () => controller.triggerWhisper(false) : null;
    };

    /** 从队列取下一只发布，等它写完再隔一个错峰发下一只 */
    const pump = async (): Promise<void> => {
      if (disposed || pumping || drainTimer !== null) {
        return;
      }
      const petId = pending.shift();
      if (petId === undefined) {
        return;
      }
      pumping = true;
      try {
        await resolveTrigger(petId)?.();
      } catch {
        // info 单只失败不挡住后续实例：原因由执行器内部处理
      } finally {
        pumping = false;
      }
      if (disposed || pending.length === 0) {
        return;
      }
      drainTimer = setTimeout(() => {
        drainTimer = null;
        void pump();
      }, WHISPER_STAGGER_MS);
    };

    /** 安排下一拍 */
    const arm = (sec: number): void => {
      if (disposed) {
        return;
      }
      tickTimer = setTimeout(() => void tick(), Math.max(1000, sec * 1000));
    };

    /** 单拍：收集到点实例入队并发布，按最小周期排下一拍 */
    const tick = (): void => {
      const now = Date.now();
      const result = collectDueWhisperPets({
        now,
        entries: optionsRef.current.entries,
        lastWhisperAt,
        pendingCount: pending.length,
        startImmediate: true,
        shouldSkip,
        fallbackPeriodSec: DEFAULT_WHISPER_INTERVAL_SEC,
      });
      for (const petId of result.due) {
        // info 执行器/远程触发尚未就绪时不计入本轮（不推进末次时刻，下一拍补说）
        if (!resolveTrigger(petId)) {
          continue;
        }
        // info 只在真正入队时推进末次时刻：跳过者留待下一拍补说
        lastWhisperAt.set(petId, now);
        pending.push(petId);
      }
      void pump();
      arm(result.nextPeriodSec);
    };

    // info 启动即说一次（从未说过的实例首拍即到点）
    void tick();
    return () => {
      disposed = true;
      if (tickTimer !== null) {
        clearTimeout(tickTimer);
      }
      if (drainTimer !== null) {
        clearTimeout(drainTimer);
      }
    };
  }, []);
};
