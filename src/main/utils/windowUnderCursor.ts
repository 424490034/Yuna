import { BrowserWindow, screen } from 'electron';

export interface WindowInfo {
  id: number;
  title: string;
  bounds: Electron.Rectangle;
  isVisible: boolean;
  isMinimized: boolean;
  isAlwaysOnTop: boolean;
}

function pointInBounds(point: Electron.Point, bounds: Electron.Rectangle) {
  return (
    point.x >= bounds.x &&
    point.x <= bounds.x + bounds.width &&
    point.y >= bounds.y &&
    point.y <= bounds.y + bounds.height
  );
}

/**
 * 获取当前鼠标所在位置对应的窗口信息。
 * 逻辑：
 * 1) 获取所有窗口
 * 2) 过滤出可见、未最小化、未销毁且包含鼠标点的窗口
 * 3) 按 alwaysOnTop、是否聚焦、id（作为新近程度）排序，返回最上层窗口
 */
export function getWindowInfoUnderCursor(): WindowInfo | null {
  const point = screen.getCursorScreenPoint();
  const windows = BrowserWindow.getAllWindows();

  const candidates = windows.filter(
    (win) =>
      !win.isDestroyed() &&
      win.isVisible() &&
      !win.isMinimized() &&
      pointInBounds(point, win.getBounds()),
  );

  if (candidates.length === 0) {
    return null;
  }

  candidates.sort((a, b) => {
    const atop = Number(a.isAlwaysOnTop()) - Number(b.isAlwaysOnTop());
    if (atop !== 0) return -atop; // 置顶优先
    const af = Number(a.isFocused()) - Number(b.isFocused());
    if (af !== 0) return -af; // 当前聚焦优先
    // 兜底：id 越大通常越新，作为近似的层级判断
    return b.id - a.id;
  });

  const win = candidates[0];
  return {
    id: win.id,
    title: win.getTitle(),
    bounds: win.getBounds(),
    isVisible: win.isVisible(),
    isMinimized: win.isMinimized(),
    isAlwaysOnTop: win.isAlwaysOnTop(),
  };
}

// 新增：获取鼠标所在显示器的屏幕边界（跨显示器可靠）
export function getDisplayBoundsUnderCursor(): Electron.Rectangle {
  const point = screen.getCursorScreenPoint();
  const display = screen.getDisplayNearestPoint(point);
  return display.bounds;
}