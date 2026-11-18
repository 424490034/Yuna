// info Linux X11 输出解析：xrandr 显示器几何与 wmctrl 窗口行
// info 只解析真实命令输出，非法行直接跳过，不猜测缺失字段

import {
  defaultDisplay,
  findDisplayForRect,
  resolveDisplay,
} from '../coordinates';
import type { DesktopDisplay, DesktopWindow } from '../types';

/** 解析 xrandr 显示器几何 */
export function parseXrandrDisplays(stdout: string): DesktopDisplay[] {
  const pattern = /^(\S+)\s+connected\s+(primary\s+)?(\d+)x(\d+)\+(-?\d+)\+(-?\d+)/;
  const displays: DesktopDisplay[] = [];
  for (const line of stdout.split(/\r?\n/)) {
    const match = line.match(pattern);
    if (!match) {
      continue;
    }
    const [, device, primaryMark, width, height, x, y] = match;
    const bounds = {
      x: Number(x),
      y: Number(y),
      width: Number(width),
      height: Number(height),
    };
    if (bounds.width <= 0 || bounds.height <= 0) {
      continue;
    }
    const index = displays.length;
    const primary = Boolean(primaryMark);
    displays.push({
      id: device!,
      index,
      label: `显示器 ${index + 1}${primary ? '（主）' : ''}`,
      primary,
      bounds,
      workArea: { ...bounds },
      scaleFactor: 1,
    });
  }
  displays.sort((left, right) => {
    if (left.primary !== right.primary) {
      return left.primary ? -1 : 1;
    }
    return left.bounds.x - right.bounds.x;
  });
  return displays.map((display, index) => ({
    ...display,
    index,
    label: `显示器 ${index + 1}${display.primary ? '（主）' : ''}`,
  }));
}

/** 解析 wmctrl 窗口行 */
export function parseWmctrlWindows(
  stdout: string,
  displays: DesktopDisplay[],
  displayId?: string,
): DesktopWindow[] {
  const pattern =
    /^(0x[0-9a-f]+)\s+(-?\d+)\s+(\d+)\s+(-?\d+)\s+(-?\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/i;
  const target = displayId ? resolveDisplay(displays, displayId) : null;
  const fallback = displays.length > 0 ? defaultDisplay(displays) : null;
  const windows: DesktopWindow[] = [];
  for (const line of stdout.split(/\r?\n/)) {
    const match = line.match(pattern);
    if (!match) {
      continue;
    }
    const [, rawId, , rawPid, rawX, rawY, rawWidth, rawHeight, className, rest] = match;
    const handle = Number.parseInt(rawId!, 16);
    const bounds = {
      x: Number(rawX),
      y: Number(rawY),
      width: Number(rawWidth),
      height: Number(rawHeight),
    };
    if (!Number.isFinite(handle) || bounds.width <= 0 || bounds.height <= 0) {
      continue;
    }
    const owner = findDisplayForRect(displays, bounds);
    const display = target ?? owner ?? fallback;
    if (!display) {
      continue;
    }
    if (target && owner?.id !== target.id) {
      continue;
    }
    windows.push({
      id: String(handle),
      handle,
      displayId: display.id,
      title: (rest ?? '').trim(),
      className: className ?? '',
      processId: Number(rawPid),
      processName: className ?? '',
      processPath: null,
      bounds,
      minimized: false,
      active: false,
    });
  }
  return windows;
}
