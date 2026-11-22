/**
 * @jest-environment node
 */
// info 窗口遮挡用例：完全覆盖、部分覆盖、多窗口合并与前到后层级

import type { DesktopWindow } from '../types';
import { applyWindowCoverage, isRectFullyCovered } from '../windowCoverage';

/** 构造窗口 */
function window(
  id: string,
  bounds: DesktopWindow['bounds'],
  overrides: Partial<DesktopWindow> = {},
): DesktopWindow {
  return {
    id,
    handle: Number(id),
    displayId: 'D1',
    title: id,
    className: '',
    processId: 1,
    processName: 'demo',
    processPath: null,
    bounds,
    minimized: false,
    active: false,
    ...overrides,
  };
}

describe('isRectFullyCovered', () => {
  const target = { x: 100, y: 100, width: 400, height: 300 };

  it('单个前置窗口完全覆盖目标', () => {
    expect(isRectFullyCovered(target, [{ x: 0, y: 0, width: 1920, height: 1080 }])).toBe(true);
  });

  it('前置窗口只覆盖一部分时不判定遮挡', () => {
    expect(isRectFullyCovered(target, [{ x: 0, y: 0, width: 300, height: 1080 }])).toBe(false);
  });

  it('多个前置窗口矩形合并后完全覆盖目标', () => {
    expect(
      isRectFullyCovered(target, [
        { x: 0, y: 0, width: 300, height: 1080 },
        { x: 300, y: 0, width: 300, height: 1080 },
      ]),
    ).toBe(true);
  });

  it('覆盖区域重叠但未铺满时不判定遮挡', () => {
    expect(
      isRectFullyCovered(target, [
        { x: 0, y: 0, width: 300, height: 1080 },
        { x: 0, y: 0, width: 300, height: 1080 },
      ]),
    ).toBe(false);
  });
});

describe('applyWindowCoverage', () => {
  it('按前到后顺序只把后置窗口标记为遮挡', () => {
    const windows = applyWindowCoverage([
      window('1', { x: 0, y: 0, width: 1920, height: 1080 }),
      window('2', { x: 100, y: 100, width: 400, height: 300 }),
    ]);
    expect(windows[0]?.covered).toBe(false);
    expect(windows[1]?.covered).toBe(true);
  });

  it('后置窗口不会遮挡前置窗口', () => {
    const windows = applyWindowCoverage([
      window('1', { x: 100, y: 100, width: 400, height: 300 }),
      window('2', { x: 0, y: 0, width: 1920, height: 1080 }),
    ]);
    expect(windows[0]?.covered).toBe(false);
    expect(windows[1]?.covered).toBe(false);
  });

  it('最小化与不在屏幕上的窗口不参与遮挡', () => {
    const windows = applyWindowCoverage([
      window('1', { x: 0, y: 0, width: 800, height: 600 }, { minimized: true, onScreen: false }),
      window('2', { x: 0, y: 0, width: 800, height: 600 }),
    ]);
    expect(windows[0]?.covered).toBe(false);
    expect(windows[1]?.covered).toBe(false);
  });
});
