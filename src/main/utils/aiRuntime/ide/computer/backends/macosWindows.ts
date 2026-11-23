// info macOS 窗口映射：把 CGWindowList 原始条目映射为桌面窗口并归属显示器
// info 显式选择显示器时不回退到其他显示器，避免跨屏误用

import { findDisplayForRect, resolveDisplay } from '../coordinates';
import type { DesktopDisplay, DesktopWindow } from '../types';
import { applyWindowCoverage } from '../windowCoverage';

/** 解析 macOS 窗口原始条目 */
export function parseMacWindows(raw: unknown): Array<Record<string, unknown>> {
  return Array.isArray(raw) ? (raw as Array<Record<string, unknown>>) : [];
}

/** 映射窗口并归属显示器 */
export function mapMacWindows(
  raw: Array<Record<string, unknown>>,
  displays: DesktopDisplay[],
  displayId?: string,
): DesktopWindow[] {
  const target = displayId ? resolveDisplay(displays, displayId) : null;
  const windows: DesktopWindow[] = [];
  for (const item of raw) {
    const handle = Number(item.handle) || 0;
    const bounds = {
      x: Number(item.x) || 0,
      y: Number(item.y) || 0,
      width: Number(item.width) || 0,
      height: Number(item.height) || 0,
    };
    if (handle === 0 || bounds.width <= 0 || bounds.height <= 0) {
      continue;
    }
    const owner = findDisplayForRect(displays, bounds);
    const display = target ?? owner ?? displays[0];
    if (!display) {
      continue;
    }
    if (target && owner?.id !== target.id) {
      continue;
    }
    // info 不在屏幕上的窗口包含最小化窗口与位于其他空间的窗口，统一接入列表
    const onScreen = item.onScreen !== false;
    windows.push({
      id: String(handle),
      handle,
      displayId: display.id,
      title: String(item.title ?? ''),
      className: '',
      processId: Number(item.processId) || 0,
      processName: String(item.processName ?? ''),
      processPath: null,
      bounds,
      minimized: !onScreen,
      active: item.active === true,
      onScreen,
    });
  }
  return applyWindowCoverage(windows);
}
