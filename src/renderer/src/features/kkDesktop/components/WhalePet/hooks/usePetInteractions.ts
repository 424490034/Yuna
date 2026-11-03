import { useCallback, useRef } from 'react';
import type { MutableRefObject } from 'react';
import type { PetStageController } from '../PetStage';
import { useSleepSystem } from './useSleepSystem';
import { usePetInteraction } from './usePetInteraction';
import { ANIMATION_GROUPS } from '../consts/animations';
import { PET_PHRASES, pickPhrase } from '../consts/phrases';
import { pickRandomAvoidRepeat } from '../utils/schedule';

/** 喂食冷却（毫秒） */
const FEED_COOLDOWN_MS = 30 * 1000;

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
};

/** usePetInteractions 入参 */
export type PetInteractionsOptions = {
  /** 动画能力切片 */
  animation: AnimationSlice;
  /** 拖动窗口开始（页面负责窗口边界同步） */
  onWindowDragStart?: () => void;
  /** 拖动窗口位移 */
  onWindowDragMove?: (delta: { x: number; y: number }) => void;
  /** 拖动窗口结束 */
  onWindowDragEnd?: () => void;
};

/** 桌宠指针/睡眠交互（单击、双击喂食、拖动、睡眠唤醒） */
export const usePetInteractions = ({
  animation,
  onWindowDragStart,
  onWindowDragMove,
  onWindowDragEnd,
}: PetInteractionsOptions): PetInteractionBinder => {
  /** 上一次喂食时间 */
  const lastFeedRef = useRef(0);
  /** 睡眠交互标记引用（onSleep 闭包内调用，避免 hook 依赖抖动） */
  const markInteractionRef = useRef<() => void>(() => undefined);

  /** 睡眠系统（onSleep 闭包经引用调用） */
  const { markInteraction } = useSleepSystem({
    onSleep: useCallback(() => {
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
    }, [animation]),
  });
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
      animation.showMessage(pickPhrase(PET_PHRASES.wake));
      animation.stageRef.current?.play(ANIMATION_GROUPS.sleepWake, {
        onEnded: () => animation.playIdleCycle(),
      });
      return true;
    }
    return false;
  }, [animation]);

  /** 单击回应（工作中转为"被打扰"） */
  const handleSingleClick = useCallback(() => {
    if (handleInteraction()) {
      return;
    }
    if (animation.isWorkingRef.current) {
      animation.showMessage('哎呀，别打扰我干活啦…');
      animation.playWorkSpecial(ANIMATION_GROUPS.workDisturbed);
      return;
    }
    animation.playSpecial(
      pickRandomAvoidRepeat(ANIMATION_GROUPS.clickPool, null),
      pickPhrase(PET_PHRASES.click),
    );
  }, [animation, handleInteraction]);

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
      animation.playSpecial(
        pickRandomAvoidRepeat(ANIMATION_GROUPS.feedPool, null),
        pickPhrase(PET_PHRASES.feed),
      );
    },
    [animation, handleInteraction, handleSingleClick],
  );

  /** 双击喂食（冷却期内退化为单击回应） */
  const handleDoubleClick = useCallback(() => {
    feed();
  }, [feed]);

  /** 拖动开始 */
  const handleDragStart = useCallback(() => {
    handleInteraction();
    animation.phaseRef.current = 'drag';
    animation.clearIdleTimer();
    animation.stageRef.current?.play(ANIMATION_GROUPS.drag, { loop: true });
    onWindowDragStart?.();
  }, [animation, handleInteraction, onWindowDragStart]);

  /** 拖动位移 */
  const handleDragMove = useCallback(
    (delta: { x: number; y: number }) => {
      onWindowDragMove?.(delta);
    },
    [onWindowDragMove],
  );

  /** 拖动结束（工作中回到工作轮播） */
  const handleDragEnd = useCallback(() => {
    onWindowDragEnd?.();
    if (animation.isWorkingRef.current) {
      animation.startWorkLoop();
    } else {
      animation.playIdleCycle();
    }
  }, [animation, onWindowDragEnd]);

  /** 指针交互处理器集合（feed 显式暴露供右键菜单复用双击喂食路径） */
  return { ...usePetInteraction({
    onSingleClick: handleSingleClick,
    onDoubleClick: handleDoubleClick,
    onDragStart: handleDragStart,
    onDragMove: handleDragMove,
    onDragEnd: handleDragEnd,
  }), feed };
};
