import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import type { PetStageController } from '../PetStage';
import { BUILTIN_PACKS, mergeAnimations, type PetAnimations } from '../consts/animationConfig';
import { pickRandomAvoidRepeat, randomDelay } from '../utils/schedule';
import { usePetLocomotion } from './usePetLocomotion';
import { resolveInstanceAnimations, type PetPackView } from './packRegistry';

/** 桌宠阶段 */
export type PetPhase =
  | 'idle'
  | 'special'
  | 'drag'
  | 'sleep-enter'
  | 'sleep-loop'
  | 'wake'
  | 'time'
  | 'work-start'
  | 'work-loop';

/** 待机轮换间隔（毫秒） */
const IDLE_GAP_MIN_MS = 600;
const IDLE_GAP_MAX_MS = 2400;
/** 工作轮播切换间隔（毫秒） */
const WORK_LOOP_INTERVAL_MS = 10500;
/** 工作轮播插播概率（每次到点以该概率插入生活化动画） */
const WORK_BREAK_CHANCE = 0.25;
/** 工作状态台词递进间隔（毫秒；每满该时长升一档，最多到末档） */
const WORK_STATUS_STEP_MS = 3 * 60 * 1000;

/** 动画控制器（供交互/事件/提醒层调用） */
export type PetAnimationController = {
  /** 舞台控制器引用 */
  stageRef: MutableRefObject<PetStageController | null>;
  /** 当前阶段引用 */
  phaseRef: MutableRefObject<PetPhase>;
  /** 是否处于 ide 工作中 */
  isWorkingRef: MutableRefObject<boolean>;
  /** 当前气泡文案 */
  bubbleMessage: string;
  /** 显示气泡文案（threadId 非空时气泡可点击跳转 ide 会话） */
  showMessage: (text: string, threadId?: string) => void;
  /** 气泡点击动作引用（当前气泡关联的跳转线程 id；空串不可点） */
  bubbleActionRef: MutableRefObject<string>;
  /** 清除待机轮换定时器 */
  clearIdleTimer: () => void;
  /** 回到待机轮播 */
  playIdleCycle: () => void;
  /** 播放一段单次动画后回待机 */
  playSpecial: (name: string, bubble?: string) => void;
  /** 启动工作轮播 */
  startWorkLoop: () => void;
  /** 停止工作轮播 */
  stopWorkLoop: () => void;
  /** 结束整段工作（停轮播 + 重置工作计时与档位；收工/被打断收尾） */
  endWork: () => void;
  /** 工作中插播一段单次动画 */
  playWorkSpecial: (name: string) => void;
  /** 喂入水平移动速度（>阈值进 moves 池播放移动动画，回落回待机） */
  setLocomotionSpeed: (speed: number) => void;
  /** 朝向写入（物理 vx 显著方向驱动镜像清单动画水平翻转） */
  setFacingRight: (right: boolean) => void;
  /** 是否朝右（物理 vx 显著右移时镜像清单动画水平翻转） */
  facingRight: boolean;
  /** 同步主实例素材包根目录（pack 切换后编排池整表换包；同值幂等） */
  syncPrimaryPackRoot: (packRoot: string) => void;
  /** 同步包级工作状态台词（6 档；空数组表示无包层覆盖，关闭工作台词冒泡） */
  syncWorkStatusTexts: (tiers: string[][]) => void;
};

/** 空 packs 常量（默认入参稳定引用，避免每次渲染重建动画清单） */
const EMPTY_PACKS: PetPackView[] = [];

/** 按分类 key 从动画清单取语义池（无该分类时给空数组） */
const pickCategoryItems = (animations: PetAnimations, key: string): string[] => {
  return animations.categories.find((category) => category.key === key)?.items ?? [];
};

/** 桌宠动画编排（待机轮播/单次插播/工作轮播） */
export const usePetAnimation = (packs: PetPackView[] = EMPTY_PACKS): PetAnimationController => {
  /** 舞台控制器引用 */
  const stageRef = useRef<PetStageController>(null);
  /** 当前阶段 */
  const phaseRef = useRef<PetPhase>('idle');
  /** 上一次待机动画 */
  const lastIdleRef = useRef<string | null>(null);
  /** 待机轮换定时器 */
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** 工作轮播定时器 */
  const workTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  /** 上一次工作动画 */
  const lastWorkRef = useRef<string | null>(null);
  /** 是否处于 ide 工作中 */
  const isWorkingRef = useRef(false);
  /** 气泡文案 */
  const [bubbleMessage, setBubbleMessage] = useState('');
  /** 气泡点击动作引用（当前气泡关联的跳转线程 id；空串不可点） */
  const bubbleActionRef = useRef('');
  /** 是否朝右（镜像清单动画水平翻转） */
  const [facingRight, setFacingRightState] = useState(false);
  /** 主实例素材包根目录（外部 syncPrimaryPackRoot 写入；驱动编排池 useMemo 重建） */
  const [primaryPackRoot, setPrimaryPackRoot] = useState('main');
  /** 包级工作状态台词（外部 syncWorkStatusTexts 写入；空数组即不冒泡） */
  const workStatusTextsRef = useRef<string[][]>([]);
  /** 当前工作状态档位引用（-1=尚未表态；开工清零，按工作时长递进） */
  const workStatusTierRef = useRef(-1);
  /** 本次工作起始时刻引用（0=未计时） */
  const workStartAtRef = useRef(0);

  /** 外部写入包级工作状态台词（同值幂等；换包即换台词池） */
  const syncWorkStatusTexts = useCallback((tiers: string[][]): void => {
    workStatusTextsRef.current = tiers;
  }, []);

  /** 当前生效动画清单：显式消费快照 packs，避免注册表晚到导致停留在内置清单 */
  const animations = useMemo<PetAnimations>(
    () => resolveInstanceAnimations(primaryPackRoot, mergeAnimations(BUILTIN_PACKS.main), packs),
    [primaryPackRoot, packs],
  );

  /** 外部写入主实例 packRoot（同值幂等；切换后编排池整表换包） */
  const syncPrimaryPackRoot = useCallback((packRoot: string): void => {
    setPrimaryPackRoot((prev) => (prev === packRoot ? prev : packRoot));
  }, []);

  /** 加权待机池（清单 idle 已含基底 ×3，保持原有权重构成） */
  const idleWeightedPool = useMemo(() => animations.idle, [animations]);

  /** 工作轮播池 */
  const workPool = useMemo(() => pickCategoryItems(animations, 'work'), [animations]);

  /** 工作插播池（生活化动画） */
  const workBreakPool = useMemo(() => pickCategoryItems(animations, 'work-break'), [animations]);

  /** 朝向写入（物理 vx 显著方向；镜像清单动画按值翻转） */
  const setFacingRight = useCallback((right: boolean) => {
    setFacingRightState(right);
  }, []);

  /** 清除待机轮换定时器 */
  const clearIdleTimer = useCallback(() => {
    if (idleTimerRef.current) {
      clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
  }, []);

  /** 显示气泡文案（threadId 非空时记录点击跳转目标） */
  const showMessage = useCallback((text: string, threadId = '') => {
    bubbleActionRef.current = threadId;
    setBubbleMessage(text);
  }, []);

  /** 回到待机轮播（工作中不触发，防止旧定时器覆盖工作动画） */
  const playIdleCycle = useCallback(() => {
    if (isWorkingRef.current) {
      return;
    }
    phaseRef.current = 'idle';
    clearIdleTimer();
    const next = pickRandomAvoidRepeat(idleWeightedPool, lastIdleRef.current);
    // info 空待机池（包清单缺 idle）不发起空播，避免 onEnded 立即递归空转
    if (!next) {
      return;
    }
    lastIdleRef.current = next;
    stageRef.current?.play(next, {
      onEnded: () => {
        idleTimerRef.current = setTimeout(
          () => playIdleCycle(),
          randomDelay(IDLE_GAP_MIN_MS, IDLE_GAP_MAX_MS),
        );
      },
    });
  }, [clearIdleTimer, idleWeightedPool]);

  /** 动画清单变化（换包/快照晚到）时若处于待机，立即按新清单重播，避免停留在上一套皮肤 */
  const previousAnimationsRef = useRef(animations);
  useEffect(() => {
    if (previousAnimationsRef.current === animations) {
      return;
    }
    previousAnimationsRef.current = animations;
    if (phaseRef.current === 'idle') {
      playIdleCycle();
    }
  }, [animations, playIdleCycle]);

  /** 播放一段单次动画后回待机 */
  const playSpecial = useCallback(
    (name: string, bubble?: string) => {
      // info 工作中只允许工作链路动画；普通插播/待机类动画直接忽略
      if (isWorkingRef.current) {
        return;
      }
      phaseRef.current = 'special';
      clearIdleTimer();
      if (bubble) {
        showMessage(bubble);
      }
      stageRef.current?.play(name, {
        onEnded: () => playIdleCycle(),
      });
    },
    [clearIdleTimer, playIdleCycle, showMessage],
  );

  /** 停止工作轮播定时器（仅停定时器；工作计时与档位保留，供特殊动画插播后继续递进） */
  const stopWorkLoop = useCallback(() => {
    if (workTimerRef.current) {
      clearInterval(workTimerRef.current);
      workTimerRef.current = null;
    }
  }, []);

  /** 结束整段工作（清定时器 + 重置工作计时与档位；收工/被打断收尾调用） */
  const endWork = useCallback(() => {
    stopWorkLoop();
    workStartAtRef.current = 0;
    workStatusTierRef.current = -1;
  }, [stopWorkLoop]);

  /** 启动工作轮播（每 10.5s 随机切换；约 25% 概率插播生活化动画；按工作时长冒包内工作台词） */
  const startWorkLoop = useCallback(() => {
    // info 先清待机定时器，避免开工后旧定时器把画面切回待机
    clearIdleTimer();
    stopWorkLoop();
    phaseRef.current = 'work-loop';
    // info 仅在尚无计时（真正开工）时初始化计时；插播特殊动画后恢复轮播不重置档位
    if (workStartAtRef.current <= 0) {
      workStartAtRef.current = Date.now();
      workStatusTierRef.current = -1;
    }
    const playNext = () => {
      const breakRoll = Math.random() < WORK_BREAK_CHANCE;
      const next = breakRoll
        ? pickRandomAvoidRepeat(workBreakPool, lastWorkRef.current)
        : pickRandomAvoidRepeat(workPool, lastWorkRef.current);
      lastWorkRef.current = next;
      stageRef.current?.play(next);
      // info 包级工作台词：按工作时长递进档位，档位变化时冒一句（同档不重复刷屏）
      const tiers = workStatusTextsRef.current;
      if (tiers.length > 0 && workStartAtRef.current > 0) {
        /** 按工作时长换算的目标档位（夹到末档） */
        const tier = Math.min(tiers.length - 1, Math.floor((Date.now() - workStartAtRef.current) / WORK_STATUS_STEP_MS));
        if (tier > workStatusTierRef.current) {
          workStatusTierRef.current = tier;
          /** 该档词条池 */
          const pool = tiers[tier];
          if (pool.length > 0) {
            setBubbleMessage(pool[Math.floor(Math.random() * pool.length)]);
          }
        }
      }
    };
    playNext();
    workTimerRef.current = setInterval(playNext, WORK_LOOP_INTERVAL_MS);
  }, [clearIdleTimer, stopWorkLoop, workPool, workBreakPool]);

  /** 工作中插播一段单次动画后回到轮播 */
  const playWorkSpecial = useCallback(
    (name: string) => {
      stopWorkLoop();
      stageRef.current?.play(name, {
        onEnded: () => {
          if (isWorkingRef.current) {
            startWorkLoop();
          } else {
            playIdleCycle();
          }
        },
      });
    },
    [playIdleCycle, startWorkLoop, stopWorkLoop],
  );

  /** 漫游移动池调度（moves 池播放/静止回待机；自带卸载清理，控制器引用 memo 稳定） */
  const locomotion = usePetLocomotion(animations, {
    stageRef,
    phaseRef,
    isWorkingRef,
    clearIdleTimer,
    playIdleCycle,
  });

  /** 卸载清理全部定时器（locomotion 定时器由其内部 effect 自清理，不在此重复） */
  useEffect(() => {
    return () => {
      clearIdleTimer();
      stopWorkLoop();
    };
  }, [clearIdleTimer, stopWorkLoop]);

  return {
    stageRef,
    phaseRef,
    isWorkingRef,
    bubbleMessage,
    showMessage,
    bubbleActionRef,
    clearIdleTimer,
    playIdleCycle,
    playSpecial,
    startWorkLoop,
    stopWorkLoop,
    endWork,
    playWorkSpecial,
    setLocomotionSpeed: locomotion.setLocomotionSpeed,
    setFacingRight,
    facingRight,
    syncPrimaryPackRoot,
    syncWorkStatusTexts,
  };
};
