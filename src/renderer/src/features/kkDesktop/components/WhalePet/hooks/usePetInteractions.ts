import { useCallback, useMemo, useRef } from 'react';
import type { MutableRefObject } from 'react';
import type { PetStageController } from '../PetStage';
import { useSleepSystem } from './useSleepSystem';
import { usePetInteraction } from './usePetInteraction';
import type { PetDriverInteractionSlice } from './usePetPhysicsDriver';
import { ANIMATION_GROUPS } from '../consts/animations';
import { PET_PHRASES, pickPhrase } from '../consts/phrases';
import { pickRandomAvoidRepeat } from '../utils/schedule';
import { createThrottledCallback } from '../utils/throttle';

/** 喂食冷却（毫秒） */
const FEED_COOLDOWN_MS = 30 * 1000;

/** 交互语音节流窗口（毫秒；快速连点不重复出声） */
const INTERACTION_SPEECH_INTERVAL_MS = 1500;

/** 工作中被打扰的回应文案 */
const WORK_DISTURBED_TEXT = '哎呀，别打扰我干活啦…';

/** 交互依赖的动画能力切片 */
type AnimationSlice = {
  /** 舞台控制器引用 */
  stageRef: MutableRefObject<PetStageController | null>;
  /** 当前阶段引用 */
  phaseRef: MutableRefObject<string>;
  /** 是否处于 ide 工作中 */
  isWorkingRef: MutableRefObject<boolean>;
  /** 显示气泡文案 */
  showMessage: (text: string) => void;
  /** 清除待机轮换定时器 */
  clearIdleTimer: () => void;
  /** 回到待机轮播 */
  playIdleCycle: () => void;
  /** 播放一段单次动画后回待机 */
  playSpecial: (name: string, bubble?: string) => void;
  /** 启动工作轮播 */
  startWorkLoop: () => void;
  /** 工作中插播一段单次动画 */
  playWorkSpecial: (name: string) => void;
};

/** 指针交互处理器集合（透传给 PetStage） */
export type PetInteractionBinder = {
  onPointerDown: (event: React.PointerEvent<HTMLDivElement>) => void;
  onPointerMove: (event: React.PointerEvent<HTMLDivElement>) => void;
  onPointerUp: (event: React.PointerEvent<HTMLDivElement>) => void;
  onPointerCancel: (event: React.PointerEvent<HTMLDivElement>) => void;
  onClick: (event: React.MouseEvent<HTMLDivElement>) => void;
  onDoubleClick: (event: React.MouseEvent<HTMLDivElement>) => void;
  /** 主动喂食（右键菜单触发；force 跳过冷却） */
  feed: (options?: { force?: boolean }) => void;
  /** 睡觉切换（快捷键 S：睡中唤醒，醒着入睡） */
  toggleSleep: () => void;
};

/** usePetInteractions 入参 */
export type PetInteractionsOptions = {
  /** 动画能力切片 */
  animation: AnimationSlice;
  /** 物理驱动器切片（拖拽喂目标/轨迹，松手甩抛；双击弹弓） */
  driver: PetDriverInteractionSlice;
  /** 交互语音播报（气泡原文；播报门禁由上层统一处理） */
  speakInteraction?: (text: string) => void;
};

/** 桌宠指针/睡眠交互（单击、双击喂食+弹弓、拖拽物理弹簧跟手、睡眠唤醒） */
export const usePetInteractions = ({
  animation,
  driver,
  speakInteraction,
}: PetInteractionsOptions): PetInteractionBinder => {
  /** 上一次喂食时间 */
  const lastFeedRef = useRef(0);
  /** 睡眠交互标记引用（onSleep 闭包内调用，避免 hook 依赖抖动） */
  const markInteractionRef = useRef<() => void>(() => undefined);
  /** 交互语音回调引用（避免节流函数重建） */
  const speakInteractionRef = useRef(speakInteraction);
  speakInteractionRef.current = speakInteraction;
  /** 节流后的交互语音（1.5s 内连点只播一次） */
  const speakThrottled = useMemo(
    () =>
      createThrottledCallback(
        (text: string) => speakInteractionRef.current?.(text),
        INTERACTION_SPEECH_INTERVAL_MS,
      ),
    [],
  );

  /** 立即入睡（空闲定时与快捷键 S 共用；工作中顺延下一次入睡检查） */
  const enterSleep = useCallback(() => {
    // info ide 工作中不入睡，顺延下一次入睡检查
    if (animation.isWorkingRef.current) {
      markInteractionRef.current();
      return;
    }
    animation.phaseRef.current = 'sleep-enter';
    animation.clearIdleTimer();
    animation.showMessage(pickPhrase(PET_PHRASES.sleep));
    animation.stageRef.current?.play(ANIMATION_GROUPS.sleepEnter, {
      onEnded: () => {
        animation.phaseRef.current = 'sleep-loop';
        animation.stageRef.current?.play(ANIMATION_GROUPS.sleepLoop, { loop: true });
      },
    });
  }, [animation]);

  /** 睡眠系统（onSleep 闭包经引用调用） */
  const { markInteraction } = useSleepSystem({ onSleep: enterSleep });
  markInteractionRef.current = markInteraction;

  /** 任意交互入口：处理睡眠唤醒并重置空闲计时 */
  const handleInteraction = useCallback(() => {
    markInteractionRef.current();
    if (
      animation.phaseRef.current === 'sleep-loop' ||
      animation.phaseRef.current === 'sleep-enter'
    ) {
      animation.phaseRef.current = 'wake';
      animation.clearIdleTimer();
      /** 唤醒回应文案（气泡与语音同源） */
      const wakeText = pickPhrase(PET_PHRASES.wake);
      animation.showMessage(wakeText);
      speakThrottled(wakeText);
      animation.stageRef.current?.play(ANIMATION_GROUPS.sleepWake, {
        onEnded: () => animation.playIdleCycle(),
      });
      return true;
    }
    return false;
  }, [animation, speakThrottled]);

  /** 单击回应（工作中转为"被打扰"） */
  const handleSingleClick = useCallback(() => {
    if (handleInteraction()) {
      return;
    }
    if (animation.isWorkingRef.current) {
      animation.showMessage(WORK_DISTURBED_TEXT);
      speakThrottled(WORK_DISTURBED_TEXT);
      animation.playWorkSpecial(ANIMATION_GROUPS.workDisturbed);
      return;
    }
    /** 单击回应文案（气泡与语音同源） */
    const clickText = pickPhrase(PET_PHRASES.click);
    speakThrottled(clickText);
    animation.playSpecial(
      pickRandomAvoidRepeat(ANIMATION_GROUPS.clickPool, null),
      clickText,
    );
  }, [animation, handleInteraction, speakThrottled]);

  /** 喂食（双击与菜单共用；菜单显式喂食跳过冷却，双击保留 30s 冷却防连点） */
  const feed = useCallback(
    (options?: { force?: boolean }) => {
      if (handleInteraction()) {
        return;
      }
      // info 工作中只触发工作相关动画：喂食转为被打扰回应，不播放喂食动画
      if (animation.isWorkingRef.current) {
        handleSingleClick();
        return;
      }
      const now = Date.now();
      if (!options?.force && now - lastFeedRef.current < FEED_COOLDOWN_MS) {
        handleSingleClick();
        return;
      }
      lastFeedRef.current = now;
      /** 喂食回应文案（气泡与语音同源） */
      const feedText = pickPhrase(PET_PHRASES.feed);
      speakThrottled(feedText);
      animation.playSpecial(
        pickRandomAvoidRepeat(ANIMATION_GROUPS.feedPool, null),
        feedText,
      );
    },
    [animation, handleInteraction, handleSingleClick, speakThrottled],
  );

  /** 睡觉切换（快捷键 S：睡中唤醒，醒着立即入睡） */
  const toggleSleep = useCallback(() => {
    if (!handleInteraction()) {
      enterSleep();
    }
  }, [handleInteraction, enterSleep]);

  /** 双击：喂食回应 + 弹弓向上初速（物理演出与动画回应并行） */
  const handleDoubleClick = useCallback(() => {
    feed();
    driver.slingshot();
  }, [feed, driver]);

  /** 拖动开始（选中实例进入拖拽态 + 悬空动画） */
  const handleDragStart = useCallback(() => {
    handleInteraction();
    animation.phaseRef.current = 'drag';
    animation.clearIdleTimer();
    animation.stageRef.current?.play(ANIMATION_GROUPS.drag, { loop: true });
    driver.beginDrag();
  }, [animation, handleInteraction, driver]);

  /** 拖动位移（窗口内指针坐标喂驱动器弹簧目标与甩抛轨迹） */
  const handleDragMove = useCallback(
    (point: { x: number; y: number }) => {
      driver.moveDrag(point);
    },
    [driver],
  );

  /** 拖动结束（甩抛结算 + 贴边判定；工作中回到工作轮播） */
  const handleDragEnd = useCallback(() => {
    driver.endDrag();
    if (animation.isWorkingRef.current) {
      animation.startWorkLoop();
    } else {
      animation.playIdleCycle();
    }
  }, [animation, driver]);

  /** 指针交互处理器集合（feed 显式暴露供右键菜单复用双击喂食路径；toggleSleep 供快捷键 S） */
  return {
    ...usePetInteraction({
      onSingleClick: handleSingleClick,
      onDoubleClick: handleDoubleClick,
      onDragStart: handleDragStart,
      onDragMove: handleDragMove,
      onDragEnd: handleDragEnd,
    }),
    feed,
    toggleSleep,
  };
};
