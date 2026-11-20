/**
 * dragOutWindow — 拖出编辑器到新窗口的释放点判定纯函数。
 *
 * 官方语义（editorTabsControl.maybeCreateAuxiliaryEditorPartAt）：
 * - 仅当释放时窗口「可见且聚焦」才做窗口内判定；未聚焦窗口一律放行开新窗；
 * - 释放点落在窗口矩形（screenX/screenY/outerWidth/outerHeight 闭区间）内 → 不开窗（防误触）；
 * - 开窗位置 = 释放点 - (元素半宽, 标题栏高度 30 + 元素半高)，并钳制到显示器边界内。
 */

/** 新窗定位的标题栏高度补偿（官方原值：30px 近似） */
export const DRAG_OUT_TITLE_BAR_ALLOWANCE_PX = 30;

/** 光标屏幕点 */
export interface DragScreenPoint {
  /** 屏幕绝对 x */
  x: number;
  /** 屏幕绝对 y */
  y: number;
}

/** 窗口视口（window.screenX/screenY/outerWidth/outerHeight 同构） */
export interface DragViewport {
  /** 窗口屏幕左上角 x */
  x: number;
  /** 窗口屏幕左上角 y */
  y: number;
  /** 窗口外框宽 */
  width: number;
  /** 窗口外框高 */
  height: number;
}

/** 显示器边界（钳制新窗位置用；缺省不钳制） */
export interface DragDisplayBounds {
  /** 显示器左上角 x */
  x: number;
  /** 显示器左上角 y */
  y: number;
  /** 显示器宽 */
  width: number;
  /** 显示器高 */
  height: number;
}

/** 判定入参选项 */
export interface DragOutJudgeOptions {
  /** 释放时窗口是否聚焦（document.hasFocus） */
  windowFocused: boolean;
}

/**
 * 释放点是否应开新窗：
 * - 窗口未聚焦 → 开窗（官方只对「可见且聚焦」窗口做防误触）；
 * - 聚焦窗口且释放点在窗口矩形闭区间内 → 不开窗；
 * - 视口字段不完整（NaN 等）→ 保守不开窗。
 */
export function isDragOutToNewWindow(
  point: DragScreenPoint,
  viewport: DragViewport,
  options: DragOutJudgeOptions,
): boolean {
  if (!options.windowFocused) {
    return true;
  }
  const { x, y, width, height } = viewport;
  if (![x, y, width, height].every((n) => Number.isFinite(n))) {
    return false;
  }
  const insideWindow =
    point.x >= x && point.x <= x + width && point.y >= y && point.y <= y + height;
  return !insideWindow;
}

/**
 * 计算新窗位置：释放点减去拖拽影像偏移（元素半宽 / 标题栏 30 + 元素半高），
 * 越出显示器左/上边界时钳制（官方原语义：仅钳左/上，右/下交给窗口系统）。
 */
export function resolveDragOutBounds(
  point: DragScreenPoint,
  offsetElement: { width: number; height: number },
  display?: DragDisplayBounds,
): { x: number; y: number } {
  const offsetX = offsetElement.width / 2;
  const offsetY = DRAG_OUT_TITLE_BAR_ALLOWANCE_PX + offsetElement.height / 2;
  const bounds = {
    x: point.x - offsetX,
    y: point.y - offsetY,
  };
  if (display) {
    if (bounds.x < display.x) {
      bounds.x = display.x;
    }
    if (bounds.y < display.y) {
      bounds.y = display.y;
    }
  }
  return bounds;
}
