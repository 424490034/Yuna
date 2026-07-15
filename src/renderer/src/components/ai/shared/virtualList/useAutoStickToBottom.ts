/**
 * 自动贴底 hook:每次内容尺寸变化时,若用户之前在底部且内容增长,则跟随到新底部
 *
 * 可见增长以每帧速度限制跟随,避免行换行渲染产生突然的滚动跳跃
 * 通过注入的 isLocked() 谓词让位于更高优先级的滚动所有者(滚动锚点)
 * 编排器拥有优先级判定,本 hook 不知道锚点的存在
 */

import { type RefObject, useCallback, useMemo, useRef } from 'react';

import { getDistanceToBottom, getRealBottom } from './scrollGeometry';
import type { SmoothScrollController } from './useSmoothScrollAnimation';

/** 底部跟随最小步长 */
const BOTTOM_FOLLOW_MIN_STEP_PX = 4;
/** 底部跟随阻尼系数 */
const BOTTOM_FOLLOW_DAMPING = 0.32;
/**
 * 超过此视口倍数时,逐帧爬行过慢会导致底部"橡皮筋"般远离最新内容
 * 此时一次性跳到活动底部;普通流式增长远低于此值,保持平滑爬行
 */
const BOTTOM_FOLLOW_SNAP_DISTANCE_VIEWPORTS = 3;

/**
 * 计算底部跟随的最大步长,与视口尺寸成比例
 */
function getBottomFollowMaxStep(element: HTMLElement): number {
  return Math.max(48, Math.min(96, element.clientHeight * 0.12));
}

/** 注入到自动贴底 hook 的输入 */
export interface AutoStickInputs {
  /** 滚动容器 ref */
  scrollerRef: RefObject<HTMLElement | null>;
  /** 获取底部内边距(锚点间隔 + 冻结间隔) */
  getBottomInset?(): number;
  /** 平滑滚动控制器 */
  smoothScroll: SmoothScrollController;
  /** 查询当前是否在底部 */
  isAtBottom(): boolean;
  /** 返回 true 时自动贴底让位(另一所有者控制 scrollTop) */
  isLocked(): boolean;
  /** 发起程序化贴底后调用,以便底部追踪器更新状态 */
  markStuck(): void;
}

/** 自动贴底 hook 的对外 API */
export interface AutoStickToBottom {
  /** 调用方在每次观测到内容尺寸变化时调用 */
  onContentSizeChange(): void;
}

/**
 * 创建自动贴底控制器
 */
export function useAutoStickToBottom({
  scrollerRef,
  getBottomInset,
  smoothScroll,
  isAtBottom,
  isLocked,
  markStuck
}: AutoStickInputs): AutoStickToBottom {
  /** 上一次的真实底部值 */
  const lastRealBottomRef = useRef(0);

  /** 计算当前目标底部 */
  const targetBottom = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return 0;
    return getRealBottom(el, getBottomInset?.() ?? 0);
  }, [getBottomInset, scrollerRef]);

  /** 内容尺寸变化时的处理 */
  const onContentSizeChange = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const prev = lastRealBottomRef.current;
    // 当前真实底部
    const curr = getRealBottom(el, getBottomInset?.() ?? 0);
    // 无变化直接返回
    if (curr === prev) return;
    lastRealBottomRef.current = curr;
    // 被其他所有者锁定时不介入
    if (isLocked()) return;
    // 不在底部时不跟随
    if (!isAtBottom()) return;
    // 内容收缩不跟随
    if (curr <= prev) return;
    // 正在手动平滑滚动(回到底部按钮)时不介入
    if (smoothScroll.isAnimating()) return;
    // 落后太多时直接吸附,避免动画追不上
    if (getDistanceToBottom(el, getBottomInset?.() ?? 0) > el.clientHeight * BOTTOM_FOLLOW_SNAP_DISTANCE_VIEWPORTS) {
      el.scrollTop = targetBottom();
      markStuck();
      return;
    }
    // 以速度限制跟随目标
    smoothScroll.followTo(targetBottom, {
      maxStep: getBottomFollowMaxStep(el),
      minStep: BOTTOM_FOLLOW_MIN_STEP_PX,
      damping: BOTTOM_FOLLOW_DAMPING
    });
    markStuck();
  }, [getBottomInset, isAtBottom, isLocked, markStuck, scrollerRef, smoothScroll, targetBottom]);

  return useMemo(() => ({ onContentSizeChange }), [onContentSizeChange]);
}
