/**
 * dshPrimitivesTooltip — 锚定悬浮提示原语（渲染层宿主等价实现）。
 *
 * 官方 Tooltip 消费子集（dshmarket 实测）：
 *   { label: string, side?: 'bottom'|'top', delayMs?: number,
 *     portal?: boolean, maxWidth?: number, children: ReactElement }
 *
 * 宿主口径：
 *   - 克隆 anchor 子元素并链式合并其 pointerenter/leave 与 focus/blur 处理器
 *   - 延迟 delayMs 显示（默认 0）；离开/失焦即取消并隐藏
 *   - 气泡 fixed 定位贴锚点（side 优先；量得气泡尺寸后空间不足翻转对侧）
 *   - 定位变换由样式层按放置侧承担，JS 只算锚点坐标
 *   - portal 时挂 document.body；视觉用 --void-* 令牌（卡片面 + 描边 + 阴影）
 */
import {
  cloneElement,
  useCallback,
  useEffect,
  useRef,
  useState,
  type FocusEvent as ReactFocusEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import styled from 'styled-components';

/** 提示 props（官方消费子集） */
export interface DshTooltipProps {
  /** 气泡文本 */
  label: string;
  /** 优先放置侧（缺省 right） */
  side?: 'bottom' | 'top' | 'left' | 'right';
  /** 悬浮延迟（毫秒；缺省 0） */
  delayMs?: number;
  /** 是否挂 document.body（逃逸裁剪容器；缺省原地渲染） */
  portal?: boolean;
  /** 气泡最大宽度（像素） */
  maxWidth?: number;
  /** 锚点（单个 React 元素） */
  children: ReactElement;
}

/** 放置侧（含翻转后的最终值） */
type TooltipSide = 'bottom' | 'top' | 'left' | 'right';

/** 气泡（定位变换按放置侧由样式层承担） */
const TooltipBubble = styled.div<{
  $x: number;
  $y: number;
  $side: TooltipSide;
  $maxWidth: number | null;
}>`
  position: fixed;
  left: ${(p) => `${p.$x}px`};
  top: ${(p) => `${p.$y}px`};
  transform: ${(p) => {
    // info 上下侧水平居中；左右侧贴锚点边并垂直居中；top 侧整体上移自身高度
    if (p.$side === 'bottom') {
      return 'translateX(-50%)';
    }
    if (p.$side === 'top') {
      return 'translate(-50%, -100%)';
    }
    return p.$side === 'left' ? 'translate(-100%, -50%)' : 'translateY(-50%)';
  }};
  z-index: 1300;
  width: max-content;
  max-width: ${(p) => (p.$maxWidth === null ? '320px' : `${p.$maxWidth}px`)};
  padding: 6px 10px;
  border: 1px solid var(--void-border-soft);
  border-radius: var(--void-radius-md);
  background: var(--void-bg-1);
  color: var(--void-fg-1);
  font-size: var(--void-font-size-xs);
  line-height: 18px;
  box-shadow: var(--void-shadow-card);
  pointer-events: none;
  white-space: pre-wrap;
`;

/** 气泡定位坐标（锚点侧偏移；垂直居中由 translateY 无从得知，用锚点中线锚定） */
interface BubblePosition {
  x: number;
  y: number;
}

/**
 * 计算气泡坐标（贴锚点 + 侧向间距；垂直中线用固定偏移近似居中）
 *
 * @param rect 锚点矩形
 * @param side 放置侧
 * @returns 气泡左上角坐标
 */
function bubblePosition(rect: DOMRect, side: TooltipSide): BubblePosition {
  const gap = 8;
  switch (side) {
    case 'bottom':
      return { x: rect.left + rect.width / 2, y: rect.bottom + gap };
    case 'top':
      return { x: rect.left + rect.width / 2, y: rect.top - gap };
    case 'right':
      return { x: rect.right + gap, y: rect.top + rect.height / 2 };
    default:
      return { x: rect.left - gap, y: rect.top + rect.height / 2 };
  }
}

/**
 * 锚定悬浮提示（官方 Tooltip 等价）
 *
 * @param props 提示 props
 * @returns 克隆的锚点 + 悬浮气泡
 */
export function DshTooltip(props: DshTooltipProps): ReactNode {
  const { label, side = 'right', delayMs = 0, portal = false, maxWidth, children } = props;
  /** 锚点 DOM（定位与清理计时） */
  const anchorRef = useRef<HTMLElement | null>(null);
  /** 显示计时器（悬浮延迟；离开/失焦取消） */
  const showTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** 锚点矩形（显示时测量） */
  const [rect, setRect] = useState<DOMRect | null>(null);
  /** 气泡实际尺寸（首帧渲染后量得，供翻转判定） */
  const [bubbleSize, setBubbleSize] = useState<{ width: number; height: number } | null>(null);
  /** 翻转后的最终放置侧 */
  const [placedSide, setPlacedSide] = useState<TooltipSide>(side);

  /** 清除显示计时器 */
  const clearTimer = useCallback((): void => {
    if (showTimerRef.current !== null) {
      clearTimeout(showTimerRef.current);
      showTimerRef.current = null;
    }
  }, []);

  /** 触发显示（延迟 delayMs；显示时测量锚点并复位气泡尺寸） */
  const scheduleShow = useCallback((): void => {
    clearTimer();
    showTimerRef.current = setTimeout(() => {
      const anchor = anchorRef.current;
      if (!anchor) {
        return;
      }
      setBubbleSize(null);
      setPlacedSide(side);
      setRect(anchor.getBoundingClientRect());
    }, delayMs);
  }, [clearTimer, delayMs, side]);

  /** 立即隐藏（取消计时并撤回气泡） */
  const hide = useCallback((): void => {
    clearTimer();
    setRect(null);
  }, [clearTimer]);

  // info 卸载期清理计时器（防泄漏）
  useEffect(() => clearTimer, [clearTimer]);

  // info 空间翻转：优先侧放不下（越界）时翻到对侧（量得气泡尺寸后判定一次）
  useEffect(() => {
    if (rect === null || bubbleSize === null) {
      return;
    }
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const gap = 8;
    let next = placedSide;
    if (placedSide === 'bottom' && rect.bottom + gap + bubbleSize.height > viewport.height) {
      next = 'top';
    } else if (placedSide === 'top' && rect.top - gap - bubbleSize.height < 0) {
      next = 'bottom';
    } else if (placedSide === 'right' && rect.right + gap + bubbleSize.width > viewport.width) {
      next = 'left';
    } else if (placedSide === 'left' && rect.left - gap - bubbleSize.width < 0) {
      next = 'right';
    }
    if (next !== placedSide) {
      setPlacedSide(next);
    }
  }, [rect, bubbleSize, placedSide]);

  // info 非元素 children 原样返回（官方对文本子节点不做克隆）
  if (!(children && typeof children === 'object' && 'props' in (children as ReactElement))) {
    return children;
  }
  /** 锚点子元素（读取其已有处理器与 ref 以便链式合并） */
  const child = children as ReactElement<{
    onPointerEnter?: (event: ReactPointerEvent) => void;
    onPointerLeave?: (event: ReactPointerEvent) => void;
    onFocus?: (event: ReactFocusEvent) => void;
    onBlur?: (event: ReactFocusEvent) => void;
    ref?: unknown;
  }>;
  // info 链式合并锚点已有处理器：子元素语义在前，提示触发在后（官方同序）
  const mergedHandlers = {
    onPointerEnter: (event: ReactPointerEvent): void => {
      child.props.onPointerEnter?.(event);
      scheduleShow();
    },
    onPointerLeave: (event: ReactPointerEvent): void => {
      child.props.onPointerLeave?.(event);
      hide();
    },
    onFocus: (event: ReactFocusEvent): void => {
      child.props.onFocus?.(event);
      scheduleShow();
    },
    onBlur: (event: ReactFocusEvent): void => {
      child.props.onBlur?.(event);
      hide();
    },
  };
  /** 合并子元素 ref（子自身 ref 保持转发，官方「包 Tooltip 不断 ref」语义） */
  const childRef = child.props.ref;
  const mergedRef = (el: HTMLElement | null): void => {
    anchorRef.current = el;
    if (typeof childRef === 'function') {
      childRef(el);
    } else if (childRef && typeof childRef === 'object' && 'current' in (childRef as object)) {
      (childRef as { current: unknown }).current = el;
    }
  };
  const anchor = cloneElement(child, {
    ...mergedHandlers,
    ref: mergedRef,
  });

  /** 气泡坐标与放置侧（rect 就绪后按最终侧定位） */
  const position = rect === null ? null : bubblePosition(rect, placedSide);
  const bubble =
    rect === null || position === null ? null : (
      <TooltipBubble
        $x={position.x}
        $y={position.y}
        $side={placedSide}
        $maxWidth={typeof maxWidth === 'number' ? maxWidth : null}
        ref={(el: HTMLDivElement | null) => {
          // info 首帧量得气泡尺寸供翻转判定（量得后不再重复设置）
          if (el && bubbleSize === null) {
            setBubbleSize({ width: el.offsetWidth, height: el.offsetHeight });
          }
        }}
      >
        {label}
      </TooltipBubble>
    );

  if (!portal) {
    return (
      <>
        {anchor}
        {bubble}
      </>
    );
  }
  return (
    <>
      {anchor}
      {bubble !== null ? createPortal(bubble, document.body) : null}
    </>
  );
}
