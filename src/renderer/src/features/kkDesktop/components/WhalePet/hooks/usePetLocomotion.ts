/**
 * usePetLocomotion — 漫游移动池调度（物理显著水平速度 → moves 池播放/回待机）。
 *
 * 从 usePetAnimation 拆分：速度超过阈值进入 moves 池循环播放（清待机定时），
 * 静止保持 600ms 后回待机轮播；工作中/非空闲阶段不抢动画。
 */
import { useCallback, useEffect, useMemo, useRef } from 'react';
import type { MutableRefObject } from 'react';
import type { PetStageController } from '../PetStage';
import type { PetPhase } from './usePetAnimation';
import type { PetAnimations } from '../consts/animationConfig';
import { pickRandomAvoidRepeat } from '../utils/schedule';

/** 进入移动池的水平速度阈值（px/s，物理 vx 超过即播 moves 动画） */
const LOCOMOTION_SPEED_THRESHOLD = 60;
/** 移动池回落回待机的静止保持时长（毫秒） */
const LOCOMOTION_IDLE_MS = 600;

/** 漫游调度依赖切片 */
export type LocomotionDeps = {
  /** 舞台控制器引用 */
  stageRef: MutableRefObject<PetStageController | null>;
  /** 当前阶段引用 */
  phaseRef: MutableRefObject<PetPhase>;
  /** 是否处于 ide 工作中 */
  isWorkingRef: MutableRefObject<boolean>;
  /** 清除待机轮换定时器 */
  clearIdleTimer: () => void;
  /** 回到待机轮播 */
  playIdleCycle: () => void;
};

/** 漫游调度控制器 */
export type LocomotionController = {
  /** 喂入水平移动速度（>阈值进 moves 池，静止回待机） */
  setLocomotionSpeed: (speed: number) => void;
};

/** 漫游移动池调度（moves 池循环播放与静止回落） */
export const usePetLocomotion = (
  animations: PetAnimations,
  deps: LocomotionDeps,
): LocomotionController => {
  /** 依赖引用（回调闭包读取免重建） */
  const depsRef = useRef(deps);
  depsRef.current = deps;
  /** 移动池（物理显著水平速度时播放） */
  const movePool = useMemo(() => animations.moves.actions, [animations]);
  /** 当前是否播放移动池动画 */
  const locomotionRef = useRef(false);
  /** 移动回落回待机的定时器 */
  const locomotionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  /** 清除移动回落定时器 */
  const clearLocomotionTimer = useCallback(() => {
    if (locomotionTimerRef.current) {
      clearTimeout(locomotionTimerRef.current);
      locomotionTimerRef.current = null;
    }
  }, []);

  /** 喂入水平移动速度：>阈值进 moves 池循环播放，静止 600ms 后回待机轮播 */
  const setLocomotionSpeed = useCallback(
    (speed: number) => {
      const current = depsRef.current;
      // 工作中/特殊插播/睡觉链路不抢动画
      if (current.isWorkingRef.current || current.phaseRef.current !== 'idle') {
        return;
      }
      if (speed > LOCOMOTION_SPEED_THRESHOLD) {
        current.clearIdleTimer();
        if (!locomotionRef.current) {
          locomotionRef.current = true;
          const next = pickRandomAvoidRepeat(movePool, null);
          current.stageRef.current?.play(next, { loop: true });
        }
        clearLocomotionTimer();
        locomotionTimerRef.current = setTimeout(() => {
          locomotionTimerRef.current = null;
          // info 回落前校验仍处空闲阶段：special/drag 插播期间不截断当前动画
          if (current.phaseRef.current !== 'idle') {
            locomotionRef.current = false;
            return;
          }
          // 静止保持超时回待机（速度仍超阈值时由下一帧再次进入移动池）
          locomotionRef.current = false;
          current.playIdleCycle();
        }, LOCOMOTION_IDLE_MS);
        return;
      }
      // 低于阈值：结束移动池回待机
      if (locomotionRef.current) {
        locomotionRef.current = false;
        clearLocomotionTimer();
        current.playIdleCycle();
      }
    },
    [clearLocomotionTimer, movePool],
  );

  useEffect(() => {
    return () => {
      clearLocomotionTimer();
    };
  }, [clearLocomotionTimer]);

  /** 控制器引用稳定（memo 防 caller effect 因新引用逐帧重跑） */
  return useMemo(
    () => ({ setLocomotionSpeed }),
    [setLocomotionSpeed],
  );
};
