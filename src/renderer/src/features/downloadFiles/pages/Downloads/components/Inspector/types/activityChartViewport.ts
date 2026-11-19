import type {
  KeyboardEvent,
  PointerEvent as ReactPointerEvent,
  RefObject,
} from 'react';
import type { ActivityViewport } from '../utils/activityViewport';

/** 视口 Hook 参数 */
export interface UseActivityChartViewportParams {
  /** 是否存在可交互图表 */
  enabled: boolean;
}

/** 视口 Hook 返回值 */
export interface ActivityChartViewportController {
  /** 画布引用 */
  chartRef: RefObject<HTMLDivElement | null>;
  /** 当前视口 */
  viewport: ActivityViewport;
  /** 当前缩放百分比 */
  zoomPercent: number;
  /** 是否正在拖拽 */
  isDragging: boolean;
  /** 是否可放大 */
  canZoomIn: boolean;
  /** 是否可缩小 */
  canZoomOut: boolean;
  /** 是否可重置 */
  canReset: boolean;
  /** 指针按下 */
  onPointerDown: (event: ReactPointerEvent<HTMLDivElement>) => void;
  /** 指针移动 */
  onPointerMove: (event: ReactPointerEvent<HTMLDivElement>) => void;
  /** 指针抬起 */
  onPointerUp: (event: ReactPointerEvent<HTMLDivElement>) => void;
  /** 指针取消 */
  onPointerCancel: (event: ReactPointerEvent<HTMLDivElement>) => void;
  /** 双击重置 */
  onDoubleClick: () => void;
  /** 键盘操作 */
  onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
  /** 放大 */
  zoomIn: () => void;
  /** 缩小 */
  zoomOut: () => void;
  /** 重置 */
  reset: () => void;
}
