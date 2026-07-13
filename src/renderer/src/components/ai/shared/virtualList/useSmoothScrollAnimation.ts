/**
 * 基于 requestAnimationFrame 的平滑滚动控制器
 *
 * 浏览器原生的 behavior:'smooth' 不适合流式跟随场景:
 * 浏览器拥有动画曲线、无法中途取消、与内容增长竞争——
 * 每个新 token 都会在进行中的平滑滚动之上再叠加一次
 *
 * 本 hook 逐帧驱动滚动目标,并在用户向上滚动时干净地取消
 */

import { type RefObject, useCallback, useEffect, useMemo, useRef } from 'react';

/** 平滑滚动动画的可选配置 */
export interface SmoothScrollOptions {
  /** 动画总帧数,默认 50(约 830ms @60fps) */
  frames?: number;
  /**
   * 缓动函数,将 t(0..1) 映射到进度(0..1)
   * 默认:1 - 2^(-10t) —— 指数缓出曲线
   */
  easing?: (t: number) => number;
  /** 最后一帧落在活动目标后调用,取消时不调用 */
  onComplete?: () => void;
}

/** 跟随移动目标的可选配置 */
export interface SmoothFollowOptions {
  /** 每帧最大 scrollTop 移动量,默认 64px */
  maxStep?: number;
  /** 每帧最小 scrollTop 移动量直到收敛,默认 4px */
  minStep?: number;
  /** 每帧覆盖剩余距离的比例,默认 0.32 */
  damping?: number;
  /** 剩余距离小于此值时直接吸附到目标,默认 1px */
  settleThreshold?: number;
}

/** 平滑滚动控制器接口 */
export interface SmoothScrollController {
  /**
   * 启动一次指向 getTargetOffset() 的动画
   * 目标每帧重采样,使动画能跟随移动中的目标(例如流式内容持续增长)
   */
  scrollTo(getTargetOffset: () => number, options?: SmoothScrollOptions): void;
  /**
   * 以每帧速度限制跟随移动目标
   * 新目标位置会被拾取而不从头重启动画
   */
  followTo(getTargetOffset: () => number, options?: SmoothFollowOptions): void;
  /** 取消进行中的动画 */
  cancel(): void;
  /** 当前是否有进行中的动画 */
  isAnimating(): boolean;
}

/** 默认动画帧数 */
const DEFAULT_FRAMES = 50;
/** 默认缓动函数:指数缓出 */
const DEFAULT_EASING = (t: number): number => 1 - 2 ** (-10 * t);
/** 默认跟随最大步长 */
const DEFAULT_FOLLOW_MAX_STEP = 64;
/** 默认跟随最小步长 */
const DEFAULT_FOLLOW_MIN_STEP = 4;
/** 默认跟随阻尼系数 */
const DEFAULT_FOLLOW_DAMPING = 0.32;
/** 默认收敛阈值 */
const DEFAULT_FOLLOW_SETTLE_THRESHOLD = 1;

/** requestAnimationFrame 的类型别名 */
type RafLike = (cb: FrameRequestCallback) => number;
/** cancelAnimationFrame 的类型别名 */
type CafLike = (handle: number) => void;

/** hook 的可选配置(用于测试注入) */
interface UseSmoothScrollAnimationOptions {
  /**
   * 测试覆盖项,默认使用全局 requestAnimationFrame / cancelAnimationFrame
   * 生产代码不应传入
   */
  raf?: RafLike;
  caf?: CafLike;
}

/**
 * 绑定到 scrollerRef 的平滑滚动控制器
 * 调用方负责在用户向上滚动时触发取消
 * (订阅同一元素的 wheel 事件,方向反转时调用 cancel())
 */
export function useSmoothScrollAnimation(
  scrollerRef: RefObject<HTMLElement | null>,
  { raf, caf }: UseSmoothScrollAnimationOptions = {}
): SmoothScrollController {
  /** 当前挂起的 RAF 句柄 */
  const rafIdRef = useRef<number | null>(null);
  /** 是否正在动画中 */
  const animatingRef = useRef(false);

  /** 解析后的 requestAnimationFrame 函数 */
  const requestFrame = useMemo<RafLike>(() => raf ?? ((cb) => requestAnimationFrame(cb)), [raf]);
  /** 解析后的 cancelAnimationFrame 函数 */
  const cancelFrame = useMemo<CafLike>(() => caf ?? ((id) => cancelAnimationFrame(id)), [caf]);

  /** 取消进行中的动画并重置状态 */
  const cancel = useCallback(() => {
    if (rafIdRef.current != null) {
      cancelFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    animatingRef.current = false;
  }, [cancelFrame]);

  /** 启动一次指向动态目标的逐帧动画 */
  const scrollTo = useCallback(
    (getTargetOffset: () => number, options: SmoothScrollOptions = {}) => {
      const el = scrollerRef.current;
      if (!el) return;

      // 取消之前的动画:始终动画到最新目标,而非排队
      if (rafIdRef.current != null) cancelFrame(rafIdRef.current);

      const frames = Math.max(1, options.frames ?? DEFAULT_FRAMES);
      const easing = options.easing ?? DEFAULT_EASING;
      const onComplete = options.onComplete;
      // 起始 scrollTop
      const startOffset = el.scrollTop;
      let frame = 0;

      animatingRef.current = true;

      /** 每帧步进函数 */
      const step = (): void => {
        const node = scrollerRef.current;
        if (!node) {
          animatingRef.current = false;
          rafIdRef.current = null;
          return;
        }

        frame += 1;
        // 当前进度
        const progress = Math.min(1, easing(frame / frames));
        // 重采样目标
        const target = getTargetOffset();
        // 下一帧 scrollTop
        const next = startOffset + (target - startOffset) * progress;

        node.scrollTop = next;

        if (frame >= frames) {
          // 最终帧吸附到活动目标,确保移动目标(流式增长)被完全追上
          node.scrollTop = getTargetOffset();
          animatingRef.current = false;
          rafIdRef.current = null;
          onComplete?.();
          return;
        }

        rafIdRef.current = requestFrame(step);
      };

      rafIdRef.current = requestFrame(step);
    },
    [cancelFrame, requestFrame, scrollerRef]
  );

  /** 以速度限制跟随移动目标 */
  const followTo = useCallback(
    (getTargetOffset: () => number, options: SmoothFollowOptions = {}) => {
      const el = scrollerRef.current;
      if (!el) return;

      // 正在进行的跟随已每帧重采样活动目标,直接返回
      if (rafIdRef.current != null) return;

      const maxStep = Math.max(1, options.maxStep ?? DEFAULT_FOLLOW_MAX_STEP);
      const minStep = Math.min(maxStep, Math.max(1, options.minStep ?? DEFAULT_FOLLOW_MIN_STEP));
      const damping = Math.max(0.01, Math.min(1, options.damping ?? DEFAULT_FOLLOW_DAMPING));
      const settleThreshold = Math.max(0, options.settleThreshold ?? DEFAULT_FOLLOW_SETTLE_THRESHOLD);

      animatingRef.current = true;

      /** 每帧步进函数 */
      const step = (): void => {
        const node = scrollerRef.current;
        if (!node) {
          animatingRef.current = false;
          rafIdRef.current = null;
          return;
        }

        const target = getTargetOffset();
        // 剩余距离(带符号)
        const remaining = target - node.scrollTop;
        // 剩余距离(绝对值)
        const distance = Math.abs(remaining);

        if (distance <= settleThreshold) {
          // 小于阈值直接吸附
          node.scrollTop = target;
          animatingRef.current = false;
          rafIdRef.current = null;
          return;
        }

        // 本帧移动量:受最大/最小步长与阻尼约束
        const magnitude = Math.min(distance, Math.min(maxStep, Math.max(minStep, distance * damping)));
        node.scrollTop += Math.sign(remaining) * magnitude;
        rafIdRef.current = requestFrame(step);
      };

      rafIdRef.current = requestFrame(step);
    },
    [requestFrame, scrollerRef]
  );

  /** 查询当前是否正在动画 */
  const isAnimating = useCallback(() => animatingRef.current, []);

  // 卸载时取消动画
  useEffect(() => {
    return () => cancel();
  }, [cancel]);

  return useMemo(() => ({ scrollTo, followTo, cancel, isAnimating }), [cancel, followTo, isAnimating, scrollTo]);
}
