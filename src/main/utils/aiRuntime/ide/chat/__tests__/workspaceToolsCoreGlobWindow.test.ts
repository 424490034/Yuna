/**
 * workspaceToolsCore — glob 截断先行纯核心验证
 *
 * 覆盖：每根预截断窗口（windowGlobMatchesPerRoot）与截断提示（globWindowNotice）：
 * 命中不超窗保持全量、超窗仅保留字典序前 window 条且全量计数不变、
 * 多根独立窗口互不挤占、边界与空输入、默认窗口常量形态。
 */

import {
  GLOB_MAX_RESULTS,
  GLOB_STAT_WINDOW,
  globWindowNotice,
  windowGlobMatchesPerRoot,
} from '../workspaceToolsCore';

describe('windowGlobMatchesPerRoot — glob 每根预截断窗口（截断先行）', () => {
  it('命中不超窗：窗口原样返回且不标记截断', () => {
    const result = windowGlobMatchesPerRoot([['a.ts', 'b.ts'], ['ref/x.ts']], 4);
    expect(result.windows).toEqual([['a.ts', 'b.ts'], ['ref/x.ts']]);
    expect(result.totalMatches).toBe(3);
    expect(result.windowApplied).toBe(false);
  });

  it('命中超窗：仅前 window 条进入窗口，全量计数不变', () => {
    const result = windowGlobMatchesPerRoot([['a.ts', 'b.ts', 'c.ts', 'd.ts', 'e.ts']], 2);
    expect(result.windows).toEqual([['a.ts', 'b.ts']]);
    expect(result.totalMatches).toBe(5);
    expect(result.windowApplied).toBe(true);
  });

  it('多根独立截断：参考根不因主根超窗被挤出', () => {
    const result = windowGlobMatchesPerRoot([['m1', 'm2', 'm3'], ['ref/x']], 2);
    expect(result.windows).toEqual([['m1', 'm2'], ['ref/x']]);
    expect(result.totalMatches).toBe(4);
    expect(result.windowApplied).toBe(true);
  });

  it('恰好等于窗口：不标记截断（边界）', () => {
    const result = windowGlobMatchesPerRoot([['a', 'b']], 2);
    expect(result.windows).toEqual([['a', 'b']]);
    expect(result.windowApplied).toBe(false);
  });

  it('空输入/空根：零计数零窗口且不标记截断', () => {
    expect(windowGlobMatchesPerRoot([], 4)).toEqual({
      windows: [],
      totalMatches: 0,
      windowApplied: false,
    });
    expect(windowGlobMatchesPerRoot([[], []], 4)).toEqual({
      windows: [[], []],
      totalMatches: 0,
      windowApplied: false,
    });
  });

  it('默认窗口为常量 GLOB_STAT_WINDOW：超一条即截断', () => {
    const many = Array.from({ length: GLOB_STAT_WINDOW + 1 }, (_, i) => `f${i}`);
    const result = windowGlobMatchesPerRoot([many]);
    expect(result.windows[0]).toHaveLength(GLOB_STAT_WINDOW);
    expect(result.totalMatches).toBe(GLOB_STAT_WINDOW + 1);
    expect(result.windowApplied).toBe(true);
  });

  it('窗口常量覆盖输出上限（>= GLOB_MAX_RESULTS，避免常态命中退化）', () => {
    expect(GLOB_STAT_WINDOW).toBeGreaterThanOrEqual(GLOB_MAX_RESULTS);
  });
});

describe('globWindowNotice — 截断先行提示', () => {
  it('包含窗口数与全量命中数，且非空', () => {
    const text = globWindowNotice(2, 7);
    expect(text).toContain('2');
    expect(text).toContain('7');
    expect(text.length).toBeGreaterThan(0);
  });
});
