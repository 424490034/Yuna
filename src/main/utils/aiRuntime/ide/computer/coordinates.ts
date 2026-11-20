// info 显示器与坐标换算：解析真实显示器、显式选择、窗口归属与区域校验
// info 截图坐标帧固定为完整显示器物理像素，区域坐标相对显示器左上角

import { DesktopError } from './errors';
import type { RawDisplayProbe } from './scripts/displays';
import type { DesktopDisplay, DesktopRect } from './types';

/** 截图像素尺寸 */
export interface CaptureSize {
  width: number;
  height: number;
}

/** 截图坐标帧 */
export interface CaptureFrame {
  width: number;
  height: number;
  coordinateWidth: number;
  coordinateHeight: number;
  region: DesktopRect | null;
}

/** 读取有限数值 */
function finiteNumber(value: unknown, fallback = 0): number {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

/** 解析显示器原始探测结果，主显示器排在最前 */
export function parseDisplays(raw: unknown): DesktopDisplay[] {
  const list = Array.isArray(raw) ? (raw as RawDisplayProbe[]) : [];
  const displays: DesktopDisplay[] = [];
  for (const item of list) {
    if (!item || typeof item.device !== 'string' || item.device.trim() === '') {
      continue;
    }
    const width = Math.round(finiteNumber(item.width));
    const height = Math.round(finiteNumber(item.height));
    if (width <= 0 || height <= 0) {
      continue;
    }
    displays.push({
      id: item.device,
      index: displays.length,
      label: '',
      primary: item.primary === true,
      bounds: {
        x: Math.round(finiteNumber(item.x)),
        y: Math.round(finiteNumber(item.y)),
        width,
        height,
      },
      workArea: {
        x: Math.round(finiteNumber(item.workX, finiteNumber(item.x))),
        y: Math.round(finiteNumber(item.workY, finiteNumber(item.y))),
        width: Math.round(finiteNumber(item.workWidth, width)),
        height: Math.round(finiteNumber(item.workHeight, height)),
      },
      scaleFactor:
        finiteNumber(item.scaleFactor, 1) > 0
          ? finiteNumber(item.scaleFactor, 1)
          : 1,
    });
  }
  displays.sort((left, right) => {
    if (left.primary !== right.primary) {
      return left.primary ? -1 : 1;
    }
    if (left.bounds.y !== right.bounds.y) {
      return left.bounds.y - right.bounds.y;
    }
    return left.bounds.x - right.bounds.x;
  });
  return displays.map((display, index) => ({
    ...display,
    index,
    label: `显示器 ${index + 1}${display.primary ? '（主）' : ''}`,
  }));
}

/** 默认显示器：主显示器，缺失时取第一个 */
export function defaultDisplay(displays: DesktopDisplay[]): DesktopDisplay {
  const primary = displays.find((display) => display.primary);
  const display = primary ?? displays[0];
  if (!display) {
    throw new DesktopError(
      'DISPLAY_NOT_FOUND',
      '未检测到可用显示器',
      '请确认当前会话已连接物理或虚拟显示器，并处于交互式桌面。',
    );
  }
  return display;
}

/** 显式解析显示器：支持设备名与序号，未指定时返回主显示器 */
export function resolveDisplay(
  displays: DesktopDisplay[],
  requested?: string | number | null,
): DesktopDisplay {
  if (requested === undefined || requested === null || requested === '') {
    return defaultDisplay(displays);
  }
  const key = String(requested).trim();
  const matched = displays.find(
    (display) => display.id === key || String(display.index) === key,
  );
  if (matched) {
    return matched;
  }
  const available = displays
    .map((display) => `${display.index}:${display.id}`)
    .join(', ');
  throw new DesktopError(
    'DISPLAY_NOT_FOUND',
    `未找到显示器 "${key}"`,
    available
      ? `可用显示器标识：${available}；请使用显示器 id 或序号显式选择。`
      : '当前未检测到任何显示器。',
  );
}

/** 计算两个矩形的交叉面积 */
export function intersectArea(left: DesktopRect, right: DesktopRect): number {
  const x1 = Math.max(left.x, right.x);
  const y1 = Math.max(left.y, right.y);
  const x2 = Math.min(left.x + left.width, right.x + right.width);
  const y2 = Math.min(left.y + left.height, right.y + right.height);
  if (x2 <= x1 || y2 <= y1) {
    return 0;
  }
  return (x2 - x1) * (y2 - y1);
}

/** 按最大交叉面积查找窗口所属显示器 */
export function findDisplayForRect(
  displays: DesktopDisplay[],
  rect: DesktopRect,
): DesktopDisplay | null {
  let best: DesktopDisplay | null = null;
  let bestArea = 0;
  for (const display of displays) {
    const area = intersectArea(display.bounds, rect);
    if (area > bestArea) {
      best = display;
      bestArea = area;
    }
  }
  return best;
}

/** 校验并规范化相对显示器的区域坐标 */
export function normalizeRegion(
  display: DesktopDisplay,
  region?: DesktopRect | null,
): DesktopRect | null {
  if (!region) {
    return null;
  }
  const normalized = {
    x: Math.round(finiteNumber(region.x, Number.NaN)),
    y: Math.round(finiteNumber(region.y, Number.NaN)),
    width: Math.round(finiteNumber(region.width, Number.NaN)),
    height: Math.round(finiteNumber(region.height, Number.NaN)),
  };
  const finite =
    Number.isFinite(normalized.x) &&
    Number.isFinite(normalized.y) &&
    Number.isFinite(normalized.width) &&
    Number.isFinite(normalized.height);
  const inside =
    finite &&
    normalized.width > 0 &&
    normalized.height > 0 &&
    normalized.x >= 0 &&
    normalized.y >= 0 &&
    normalized.x + normalized.width <= display.bounds.width &&
    normalized.y + normalized.height <= display.bounds.height;
  if (!inside) {
    throw new DesktopError(
      'INVALID_ARGUMENT',
      '截图区域超出显示器范围或尺寸非法',
      `显示器 ${display.id} 尺寸为 ${display.bounds.width}x${display.bounds.height}，区域需以显示器左上角为原点且完整落在其内部。`,
    );
  }
  return normalized;
}

/** 把相对显示器的区域换算为虚拟屏幕绝对坐标 */
export function absoluteRect(
  display: DesktopDisplay,
  region: DesktopRect,
): DesktopRect {
  return {
    x: display.bounds.x + region.x,
    y: display.bounds.y + region.y,
    width: region.width,
    height: region.height,
  };
}

/** 生成截图坐标帧，保证图像尺寸与坐标帧语义一致 */
export function createCaptureFrame(
  display: DesktopDisplay,
  capture: CaptureSize,
  region?: DesktopRect | null,
): CaptureFrame {
  const normalized = normalizeRegion(display, region);
  return {
    width: Math.round(finiteNumber(capture.width)),
    height: Math.round(finiteNumber(capture.height)),
    coordinateWidth: display.bounds.width,
    coordinateHeight: display.bounds.height,
    region: normalized,
  };
}
