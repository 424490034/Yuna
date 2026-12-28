import React, { memo, useCallback, useRef } from 'react';
import styled from 'styled-components';
import type { EdgeWindowBounds } from '../../../../preload';
import { OVERLAY_HIT_EXCLUDE_CLASS } from '../utils/overlayDetector';

/** Electron 窗口缩放方向 */
type EdgeResizeDirection =
  | 'top'
  | 'right'
  | 'bottom'
  | 'left'
  | 'top-left'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-right';

/** Electron 窗口缩放状态 */
interface ElectronResizeState {
  /** 缩放方向 */
  direction: EdgeResizeDirection;

  /** 初始窗口边界 */
  bounds: EdgeWindowBounds;

  /** 初始鼠标横坐标 */
  screenX: number;

  /** 初始鼠标纵坐标 */
  screenY: number;
}

/** resize 热区配置 */
interface ResizeHandleConfig {
  /** 缩放方向 */
  direction: EdgeResizeDirection;

  /** 热区 className */
  className: string;

  /** 鼠标样式 */
  cursor: string;
}

/** 最小窗口宽度 */
const MIN_WINDOW_WIDTH = 900;

/** 最小窗口高度 */
const MIN_WINDOW_HEIGHT = 600;

/** 缩放热区配置 */
const RESIZE_HANDLE_CONFIGS: ResizeHandleConfig[] = [
  { direction: 'top', className: 'top', cursor: 'ns-resize' },
  { direction: 'right', className: 'right', cursor: 'ew-resize' },
  { direction: 'bottom', className: 'bottom', cursor: 'ns-resize' },
  { direction: 'left', className: 'left', cursor: 'ew-resize' },
  { direction: 'top-left', className: 'topLeft', cursor: 'nwse-resize' },
  { direction: 'top-right', className: 'topRight', cursor: 'nesw-resize' },
  { direction: 'bottom-left', className: 'bottomLeft', cursor: 'nesw-resize' },
  { direction: 'bottom-right', className: 'bottomRight', cursor: 'nwse-resize' },
];

/** 计算缩放后的窗口边界 */
const getNextBounds = (
  state: ElectronResizeState,
  event: MouseEvent,
): EdgeWindowBounds => {
  /** 横向拖动距离 */
  const deltaX = event.screenX - state.screenX;
  /** 纵向拖动距离 */
  const deltaY = event.screenY - state.screenY;
  /** 初始窗口边界 */
  const { bounds, direction } = state;
  /** 初始右边界 */
  const right = bounds.x + bounds.width;
  /** 初始下边界 */
  const bottom = bounds.y + bounds.height;
  /** 下一帧窗口边界 */
  const nextBounds: EdgeWindowBounds = { ...bounds };

  if (direction.includes('right')) {
    nextBounds.width = Math.max(MIN_WINDOW_WIDTH, bounds.width + deltaX);
  }

  if (direction.includes('bottom')) {
    nextBounds.height = Math.max(MIN_WINDOW_HEIGHT, bounds.height + deltaY);
  }

  if (direction.includes('left')) {
    nextBounds.width = Math.max(MIN_WINDOW_WIDTH, bounds.width - deltaX);
    nextBounds.x = right - nextBounds.width;
  }

  if (direction.includes('top')) {
    nextBounds.height = Math.max(MIN_WINDOW_HEIGHT, bounds.height - deltaY);
    nextBounds.y = bottom - nextBounds.height;
  }

  return nextBounds;
};

/** Electron 窗口 8 向缩放热区 */
export const ElectronResizeHandles = memo(() => {
  /** 当前缩放状态 */
  const resizeStateRef = useRef<ElectronResizeState | null>(null);

  /** 执行缩放 */
  const handleResizeMove = useCallback((event: MouseEvent) => {
    const state = resizeStateRef.current;

    if (!state) {
      return;
    }

    void window.electron?.edge.setCurrentWindowBounds(getNextBounds(state, event));
  }, []);

  /** 结束缩放 */
  const handleResizeEnd = useCallback(() => {
    resizeStateRef.current = null;
    document.removeEventListener('mousemove', handleResizeMove);
    document.removeEventListener('mouseup', handleResizeEnd);
  }, [handleResizeMove]);

  /** 开始缩放 */
  const handleResizeStart = useCallback(
    (direction: EdgeResizeDirection) => async (event: React.MouseEvent<HTMLDivElement>) => {
      event.preventDefault();
      event.stopPropagation();

      const isMaximized = await window.electron?.edge.isCurrentWindowMaximized();

      if (isMaximized) {
        return;
      }

      const bounds = await window.electron?.edge.getCurrentWindowBounds();

      if (!bounds) {
        return;
      }

      resizeStateRef.current = {
        direction,
        bounds,
        screenX: event.screenX,
        screenY: event.screenY,
      };
      document.addEventListener('mousemove', handleResizeMove);
      document.addEventListener('mouseup', handleResizeEnd);
    },
    [handleResizeEnd, handleResizeMove],
  );

  return (
    <>
      {RESIZE_HANDLE_CONFIGS.map((item) => (
        <ResizeHandle
          key={item.direction}
          className={`${item.className} ${OVERLAY_HIT_EXCLUDE_CLASS}`}
          $cursor={item.cursor}
          onMouseDown={handleResizeStart(item.direction)}
        />
      ))}
    </>
  );
});

ElectronResizeHandles.displayName = 'ElectronResizeHandles';

/** resize 热区 */
const ResizeHandle = styled.div<{ $cursor: string }>`
  position: fixed;
  z-index: 10000;
  -webkit-app-region: no-drag;

  &.top {
    top: 0;
    left: 12px;
    right: 12px;
    height: 6px;
    cursor: ${(props) => props.$cursor};
  }

  &.right {
    top: 12px;
    right: 0;
    bottom: 12px;
    width: 6px;
    cursor: ${(props) => props.$cursor};
  }

  &.bottom {
    right: 12px;
    bottom: 0;
    left: 12px;
    height: 6px;
    cursor: ${(props) => props.$cursor};
  }

  &.left {
    top: 12px;
    bottom: 12px;
    left: 0;
    width: 6px;
    cursor: ${(props) => props.$cursor};
  }

  &.topLeft,
  &.topRight,
  &.bottomLeft,
  &.bottomRight {
    width: 12px;
    height: 12px;
    cursor: ${(props) => props.$cursor};
  }

  &.topLeft {
    top: 0;
    left: 0;
  }

  &.topRight {
    top: 0;
    right: 0;
  }

  &.bottomLeft {
    bottom: 0;
    left: 0;
  }

  &.bottomRight {
    right: 0;
    bottom: 0;
  }
`;
