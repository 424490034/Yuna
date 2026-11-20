/**
 * dragOutWindow 测试 — 释放点判定纯函数（官方防误触语义）。
 */

import {
  DRAG_OUT_TITLE_BAR_ALLOWANCE_PX,
  isDragOutToNewWindow,
  resolveDragOutBounds,
} from '../dragOutWindow';

/** 视口便捷构造（window.screenX/screenY/outerWidth/outerHeight 同构字段） */
function viewport(overrides?: Partial<{ x: number; y: number; width: number; height: number }>) {
  return {
    x: 100,
    y: 100,
    width: 1200,
    height: 800,
    ...overrides,
  };
}

describe('dragOutWindow 释放点判定', () => {
  it('窗口未聚焦时一律开新窗（官方：仅 active focused 窗口防误触）', () => {
    const point = { x: 500, y: 500 };
    expect(isDragOutToNewWindow(point, viewport(), { windowFocused: false })).toBe(true);
    expect(isDragOutToNewWindow(point, viewport(), { windowFocused: true })).toBe(false);
  });

  it('聚焦窗口内释放不开窗（防误触）', () => {
    const point = { x: 500, y: 500 };
    expect(isDragOutToNewWindow(point, viewport(), { windowFocused: true })).toBe(false);
  });

  it('聚焦但释放点在窗口外四边均开窗', () => {
    const vp = viewport();
    const focused = { windowFocused: true as const };
    // 左侧外
    expect(isDragOutToNewWindow({ x: 99, y: 500 }, vp, focused)).toBe(true);
    // 右侧外
    expect(isDragOutToNewWindow({ x: 1301, y: 500 }, vp, focused)).toBe(true);
    // 上方外
    expect(isDragOutToNewWindow({ x: 500, y: 99 }, vp, focused)).toBe(true);
    // 下方外
    expect(isDragOutToNewWindow({ x: 500, y: 901 }, vp, focused)).toBe(true);
  });

  it('边界点（正好在窗口边缘）不开窗（官方闭区间判定）', () => {
    const vp = viewport();
    const focused = { windowFocused: true as const };
    expect(isDragOutToNewWindow({ x: 100, y: 500 }, vp, focused)).toBe(false);
    expect(isDragOutToNewWindow({ x: 1300, y: 500 }, vp, focused)).toBe(false);
    expect(isDragOutToNewWindow({ x: 500, y: 100 }, vp, focused)).toBe(false);
    expect(isDragOutToNewWindow({ x: 500, y: 900 }, vp, focused)).toBe(false);
  });

  it('screenPoint 缺失且 viewport 不完整时保守不开窗', () => {
    const point = { x: -5000, y: -5000 };
    const broken = { x: Number.NaN, y: 100, width: 1200, height: 800 };
    expect(isDragOutToNewWindow(point, broken, { windowFocused: true })).toBe(false);
  });

  it('resolveDragOutBounds 按标题栏高度偏移新窗位置并钳制到显示器内', () => {
    const bounds = resolveDragOutBounds(
      { x: 500, y: 500 },
      { width: 120, height: 60 },
      { x: 0, y: 0, width: 1920, height: 1080 },
    );
    // 新窗左上角 = 释放点 - 偏移（标题栏 30 + 元素半高 30 / 元素半宽 60）
    expect(bounds.x).toBe(500 - 60);
    expect(bounds.y).toBe(500 - (DRAG_OUT_TITLE_BAR_ALLOWANCE_PX + 30));
  });

  it('resolveDragOutBounds 越界时钳制到显示器左/上边缘', () => {
    const bounds = resolveDragOutBounds(
      { x: -300, y: -100 },
      { width: 200, height: 100 },
      { x: 0, y: 0, width: 1920, height: 1080 },
    );
    expect(bounds.x).toBe(0);
    expect(bounds.y).toBe(0);
  });
});
