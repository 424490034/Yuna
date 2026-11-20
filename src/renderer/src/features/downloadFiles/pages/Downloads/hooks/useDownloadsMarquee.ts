import { useCallback, useEffect, useRef, useState } from 'react';
import type React from 'react';
import type { DownloadTaskView } from '../types';
import {
  createMarqueeRect,
  isMarqueeBlockedTarget,
  isSameSelection,
  resolveMarqueeRowRange,
  toggleMarqueeSelection,
  type MarqueeDragState,
  type MarqueeRect,
} from '../utils/marquee';
import { registerMarqueeListeners } from '../utils/marqueeListeners';

/** 拖动判定阈值 */
const DRAG_THRESHOLD = 3;

/** 框选参数 */
export interface UseDownloadsMarqueeOptions {
  /** 当前可见任务 */
  tasks: DownloadTaskView[];
  /** 当前选中任务 */
  selectedIds: string[];
  /** 行高 */
  rowHeight: number;
  /** 粘性表头高度 */
  headerHeight: number;
  /** 滚动容器引用 */
  scrollerRef: React.RefObject<HTMLDivElement | null>;
  /** 选择变化回调 */
  onSelectionChange?: (taskIds: string[]) => void;
}

/** 框选控制器 */
export interface DownloadsMarqueeController {
  /** 当前框选矩形 */
  rect: MarqueeRect | null;
  /** 开始框选 */
  handleMouseDown: (event: React.MouseEvent) => void;
}

/**
 * 下载列表框选
 * 仅在表体空白区域按下时启动，拖动结束时提交，Escape 取消
 * @param options 框选参数
 * @returns 框选矩形与开始处理函数
 */
export const useDownloadsMarquee = ({
  tasks,
  selectedIds,
  rowHeight,
  headerHeight,
  scrollerRef,
  onSelectionChange,
}: UseDownloadsMarqueeOptions): DownloadsMarqueeController => {
  // 当前框选矩形
  const [rect, setRect] = useState<MarqueeRect | null>(null);
  // 当前拖动上下文
  const dragRef = useRef<MarqueeDragState | null>(null);
  // 是否抑制拖动后的误触点击
  const suppressClickRef = useRef(false);
  // 最新任务
  const tasksRef = useRef(tasks);
  // 最新选择
  const selectedIdsRef = useRef(selectedIds);
  // 最新选择回调
  const onSelectionChangeRef = useRef(onSelectionChange);
  // 最新表格几何参数
  const geometryRef = useRef({ rowHeight, headerHeight });
  tasksRef.current = tasks;
  selectedIdsRef.current = selectedIds;
  onSelectionChangeRef.current = onSelectionChange;
  geometryRef.current = { rowHeight, headerHeight };

  // 结束拖动并清理矩形
  const finishDrag = useCallback(() => {
    dragRef.current = null;
    setRect(null);
  }, []);

  // 取消拖动并恢复拖动前选择
  const cancelDrag = useCallback(() => {
    const drag = dragRef.current;
    if (drag) {
      onSelectionChangeRef.current?.(drag.baseIds);
    }
    finishDrag();
  }, [finishDrag]);

  // 根据指针位置更新框选矩形与选中行
  const applySelection = useCallback(
    (event: MouseEvent) => {
      const drag = dragRef.current;
      const scroller = scrollerRef.current;
      if (!drag || !scroller) {
        return;
      }
      const deltaX = event.clientX - drag.start.x;
      const deltaY = event.clientY - drag.start.y;
      if (!drag.moved && Math.hypot(deltaX, deltaY) < DRAG_THRESHOLD) {
        return;
      }
      if (!drag.moved) {
        drag.moved = true;
        suppressClickRef.current = true;
      }
      const nextRect = createMarqueeRect(drag.start, {
        x: event.clientX,
        y: event.clientY,
      });
      setRect(nextRect);

      const bounds = scroller.getBoundingClientRect();
      const range = resolveMarqueeRowRange({
        rect: {
          left: nextRect.left - bounds.left,
          top: nextRect.top - bounds.top,
          right: nextRect.right - bounds.left,
          bottom: nextRect.bottom - bounds.top,
        },
        scrollTop: scroller.scrollTop,
        scrollLeft: scroller.scrollLeft,
        headerHeight: geometryRef.current.headerHeight,
        rowHeight: geometryRef.current.rowHeight,
        itemCount: tasksRef.current.length,
        viewportHeight: scroller.clientHeight,
        contentWidth: scroller.scrollWidth,
      });
      const hitIds = tasksRef.current
        .slice(range.startIndex, range.endIndex)
        .map((task) => task.id);
      const nextIds = drag.additive
        ? toggleMarqueeSelection(drag.baseIds, hitIds)
        : hitIds;
      if (!isSameSelection(nextIds, selectedIdsRef.current)) {
        selectedIdsRef.current = nextIds;
        onSelectionChangeRef.current?.(nextIds);
      }
    },
    [scrollerRef],
  );

  // 在表体空白区域按下时开始框选
  const handleMouseDown = useCallback(
    (event: React.MouseEvent) => {
      if (!onSelectionChangeRef.current || event.button !== 0) {
        return;
      }
      const scroller = scrollerRef.current;
      if (!scroller) {
        return;
      }
      const target = event.target;
      if (!(target instanceof Node) || !scroller.contains(target)) {
        return;
      }
      if (isMarqueeBlockedTarget(target)) {
        return;
      }
      const bounds = scroller.getBoundingClientRect();
      const point = { x: event.clientX, y: event.clientY };
      const localX = point.x - bounds.left;
      const localY = point.y - bounds.top;
      const { headerHeight: header, rowHeight: rowHeightValue } =
        geometryRef.current;
      // 粘性表头不参与框选
      if (localY < header) {
        return;
      }
      // 命中任务行时交由行自身处理，只有空白区能启动框选
      const startRange = resolveMarqueeRowRange({
        rect: {
          left: localX,
          top: localY,
          right: localX + 1,
          bottom: localY + 1,
        },
        scrollTop: scroller.scrollTop,
        scrollLeft: scroller.scrollLeft,
        headerHeight: header,
        rowHeight: rowHeightValue,
        itemCount: tasksRef.current.length,
        viewportHeight: scroller.clientHeight,
        contentWidth: scroller.scrollWidth,
      });
      if (startRange.endIndex > startRange.startIndex) {
        return;
      }
      dragRef.current = {
        start: point,
        baseIds: [...selectedIdsRef.current],
        additive: event.ctrlKey || event.metaKey,
        moved: false,
      };
      suppressClickRef.current = false;
      event.preventDefault();
    },
    [scrollerRef],
  );

  // 文档级事件处理器引用，避免依赖变化重建监听
  const handlersRef = useRef({ applySelection, cancelDrag, finishDrag });
  handlersRef.current = { applySelection, cancelDrag, finishDrag };

  // 注册文档级拖动、取消、文本选择与误触点击监听
  useEffect(
    () =>
      registerMarqueeListeners({ dragRef, suppressClickRef, handlersRef }),
    [],
  );

  return { rect, handleMouseDown };
};
