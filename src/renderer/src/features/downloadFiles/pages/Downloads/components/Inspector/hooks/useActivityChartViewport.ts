import { useCallback, useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';
import type {
  ActivityChartViewportController,
  UseActivityChartViewportParams,
} from '../types/activityChartViewport';
import {
  ACTIVITY_MAX_ZOOM,
  ACTIVITY_MIN_ZOOM,
  ACTIVITY_PAN_STEP,
  ACTIVITY_ZOOM_STEP,
  createActivityViewport,
  panActivityViewport,
  readActivityFocusPoint,
  wheelActivityViewport,
  zoomActivityViewport,
  type ActivityViewport,
  type ActivityViewportFocus,
} from '../utils/activityViewport';

/** 拖拽起点状态 */
interface DragState {
  /** 指针标识 */
  pointerId: number;
  /** 起点逻辑坐标 */
  start: ActivityViewportFocus;
  /** 起点横向偏移 */
  offsetX: number;
  /** 起点纵向偏移 */
  offsetY: number;
}

/**
 * 活动图表视口控制
 * 负责滚轮缩放、拖拽平移、双击重置与键盘操作
 * @param params Hook 参数
 * @returns 视口状态与事件处理器
 */
export const useActivityChartViewport = ({
  enabled,
}: UseActivityChartViewportParams): ActivityChartViewportController => {
  const chartRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const [viewport, setViewport] = useState<ActivityViewport>(
    createActivityViewport,
  );
  const [isDragging, setIsDragging] = useState(false);

  // 有数据时监听非被动滚轮事件，避免页面跟随滚动
  useEffect(() => {
    const node = chartRef.current;
    if (!node || !enabled) {
      return;
    }

    /** 处理滚轮缩放 */
    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      const focus = readActivityFocusPoint(node, event.clientX, event.clientY);
      setViewport((prev) => wheelActivityViewport(prev, event.deltaY, focus));
    };

    node.addEventListener('wheel', handleWheel, { passive: false });
    return () => node.removeEventListener('wheel', handleWheel);
  }, [enabled]);

  // 指针按下，仅在放大后启用平移
  const onPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (!enabled || event.button !== 0 || viewport.zoom <= ACTIVITY_MIN_ZOOM) {
        return;
      }
      const start = readActivityFocusPoint(
        event.currentTarget,
        event.clientX,
        event.clientY,
      );
      dragRef.current = {
        pointerId: event.pointerId,
        start,
        offsetX: viewport.offsetX,
        offsetY: viewport.offsetY,
      };
      event.currentTarget.setPointerCapture?.(event.pointerId);
      setIsDragging(true);
    },
    [enabled, viewport.offsetX, viewport.offsetY, viewport.zoom],
  );

  // 指针移动时按逻辑坐标平移
  const onPointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const drag = dragRef.current;
      if (!drag) {
        return;
      }
      const focus = readActivityFocusPoint(
        event.currentTarget,
        event.clientX,
        event.clientY,
      );
      setViewport((prev) =>
        panActivityViewport(
          { zoom: prev.zoom, offsetX: drag.offsetX, offsetY: drag.offsetY },
          focus.x - drag.start.x,
          focus.y - drag.start.y,
        ),
      );
    },
    [],
  );

  // 结束拖拽并释放指针捕获
  const endDrag = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) {
      return;
    }
    dragRef.current = null;
    setIsDragging(false);
    try {
      event.currentTarget.releasePointerCapture?.(drag.pointerId);
    } catch {
      // 指针捕获已失效时忽略释放异常
    }
  }, []);

  // 放大一档
  const zoomIn = useCallback(() => {
    setViewport((prev) =>
      zoomActivityViewport(prev, prev.zoom * ACTIVITY_ZOOM_STEP),
    );
  }, []);

  // 缩小一档
  const zoomOut = useCallback(() => {
    setViewport((prev) =>
      zoomActivityViewport(prev, prev.zoom / ACTIVITY_ZOOM_STEP),
    );
  }, []);

  // 重置为 100% 并清除偏移
  const reset = useCallback(() => {
    setViewport(createActivityViewport());
  }, []);

  // 双击重置视口
  const onDoubleClick = useCallback(() => {
    if (enabled) {
      reset();
    }
  }, [enabled, reset]);

  // 键盘缩放与平移，保持图表可键盘操作
  const onKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (!enabled) {
        return;
      }
      if (event.key === '+' || event.key === '=') {
        event.preventDefault();
        zoomIn();
        return;
      }
      if (event.key === '-' || event.key === '_') {
        event.preventDefault();
        zoomOut();
        return;
      }
      if (event.key === '0') {
        event.preventDefault();
        reset();
        return;
      }
      if (event.key.startsWith('Arrow')) {
        event.preventDefault();
        const deltaX =
          event.key === 'ArrowLeft'
            ? -ACTIVITY_PAN_STEP
            : event.key === 'ArrowRight'
              ? ACTIVITY_PAN_STEP
              : 0;
        const deltaY =
          event.key === 'ArrowUp'
            ? -ACTIVITY_PAN_STEP
            : event.key === 'ArrowDown'
              ? ACTIVITY_PAN_STEP
              : 0;
        setViewport((prev) => panActivityViewport(prev, deltaX, deltaY));
      }
    },
    [enabled, reset, zoomIn, zoomOut],
  );

  return {
    chartRef,
    viewport,
    zoomPercent: Math.round(viewport.zoom * 100),
    isDragging,
    canZoomIn: enabled && viewport.zoom < ACTIVITY_MAX_ZOOM,
    canZoomOut: enabled && viewport.zoom > ACTIVITY_MIN_ZOOM,
    canReset:
      enabled &&
      (viewport.zoom !== ACTIVITY_MIN_ZOOM ||
        viewport.offsetX !== 0 ||
        viewport.offsetY !== 0),
    onPointerDown,
    onPointerMove,
    onPointerUp: endDrag,
    onPointerCancel: endDrag,
    onDoubleClick,
    onKeyDown,
    zoomIn,
    zoomOut,
    reset,
  };
};
