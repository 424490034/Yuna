// info 窗口遮挡判定：按窗口层级顺序与矩形并集估算完全遮挡
// info 仅基于真实窗口几何，忽略透明与异形窗口，无法判定时按未遮挡处理

import type { DesktopRect, DesktopWindow } from './types';

/** 裁剪矩形到目标范围 */
function clipRect(target: DesktopRect, rect: DesktopRect): DesktopRect | null {
  const left = Math.max(target.x, rect.x);
  const top = Math.max(target.y, rect.y);
  const right = Math.min(target.x + target.width, rect.x + rect.width);
  const bottom = Math.min(target.y + target.height, rect.y + rect.height);
  if (right <= left || bottom <= top) {
    return null;
  }
  return {
    x: left,
    y: top,
    width: right - left,
    height: bottom - top,
  };
}

/** 合并纵向区间 */
function mergeIntervals(intervals: Array<[number, number]>): number {
  if (intervals.length === 0) {
    return 0;
  }
  const sorted = [...intervals].sort((left, right) => left[0] - right[0]);
  let total = 0;
  let start = sorted[0]![0];
  let end = sorted[0]![1];
  for (const [nextStart, nextEnd] of sorted.slice(1)) {
    if (nextStart <= end) {
      end = Math.max(end, nextEnd);
      continue;
    }
    total += end - start;
    start = nextStart;
    end = nextEnd;
  }
  return total + (end - start);
}

/** 计算若干矩形合并后的总面积 */
function unionArea(rects: DesktopRect[]): number {
  if (rects.length === 0) {
    return 0;
  }
  const xs = Array.from(
    new Set(rects.flatMap((rect) => [rect.x, rect.x + rect.width])),
  ).sort((left, right) => left - right);
  let area = 0;
  for (let index = 0; index < xs.length - 1; index += 1) {
    const start = xs[index]!;
    const end = xs[index + 1]!;
    const width = end - start;
    if (width <= 0) {
      continue;
    }
    const intervals: Array<[number, number]> = [];
    for (const rect of rects) {
      if (rect.x <= start && rect.x + rect.width >= end) {
        intervals.push([rect.y, rect.y + rect.height]);
      }
    }
    area += width * mergeIntervals(intervals);
  }
  return area;
}

/** 判断目标窗口是否被前置窗口完全遮挡 */
export function isRectFullyCovered(
  target: DesktopRect,
  occluders: DesktopRect[],
): boolean {
  const targetArea = target.width * target.height;
  if (targetArea <= 0) {
    return false;
  }
  const clipped = occluders
    .map((rect) => clipRect(target, rect))
    .filter((rect): rect is DesktopRect => rect !== null);
  if (clipped.length === 0) {
    return false;
  }
  return unionArea(clipped) >= targetArea - 0.5;
}

/** 窗口是否参与遮挡与遮挡判定 */
function visibleForCoverage(window: DesktopWindow): boolean {
  if (window.minimized || window.onScreen === false) {
    return false;
  }
  return window.bounds.width > 0 && window.bounds.height > 0;
}

/** 按前到后顺序标记窗口遮挡状态 */
export function applyWindowCoverage(windows: DesktopWindow[]): DesktopWindow[] {
  const visible = windows.filter(visibleForCoverage);
  return windows.map((window) => {
    if (!visibleForCoverage(window)) {
      return { ...window, covered: false };
    }
    const index = visible.indexOf(window);
    const ahead = visible.slice(0, index).map((item) => item.bounds);
    return { ...window, covered: isRectFullyCovered(window.bounds, ahead) };
  });
}
