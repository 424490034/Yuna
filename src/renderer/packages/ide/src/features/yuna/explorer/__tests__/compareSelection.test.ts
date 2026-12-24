/**
 * compareSelection 单测 — 比较基线暂存状态机：
 * 暂存写入与覆盖、同文件判定、跨根禁用判定、清空回收、多实例订阅同步。
 */

import { renderHook, act } from '@testing-library/react';
import {
  clearCompareSelection,
  resolveCompareAvailability,
  setCompareSelection,
  useCompareSelection,
  type ExplorerCompareSelection,
} from '../../../../../../agent-chat/src/explorer/compareSelection';

/** 测试后清空基线（用例间状态隔离） */
function resetState(): void {
  clearCompareSelection();
}

describe('resolveCompareAvailability（比较可用性状态机）', () => {
  it('无基线返回 hidden', () => {
    expect(resolveCompareAvailability(null, 'rk', 'a.ts')).toBe('hidden');
  });

  it('基线即目标文件（同根同路径）返回 hidden', () => {
    const sel: ExplorerCompareSelection = { rootKey: 'rk', relPath: 'a.ts', displayName: 'a.ts' };
    expect(resolveCompareAvailability(sel, 'rk', 'a.ts')).toBe('hidden');
  });

  it('基线即目标文件（反斜杠路径归一后命中）返回 hidden', () => {
    const sel: ExplorerCompareSelection = { rootKey: 'rk', relPath: 'src/a.ts', displayName: 'a.ts' };
    expect(resolveCompareAvailability(sel, 'rk', 'src\\a.ts')).toBe('hidden');
  });

  it('跨根目标返回 disabled（跨根比较禁用）', () => {
    const sel: ExplorerCompareSelection = { rootKey: 'rk', relPath: 'a.ts', displayName: 'a.ts' };
    expect(resolveCompareAvailability(sel, 'other-root', 'a.ts')).toBe('disabled');
  });

  it('同根异文件返回 enabled', () => {
    const sel: ExplorerCompareSelection = { rootKey: 'rk', relPath: 'a.ts', displayName: 'a.ts' };
    expect(resolveCompareAvailability(sel, 'rk', 'b.ts')).toBe('enabled');
  });
});

describe('setCompareSelection / clearCompareSelection（暂存读写）', () => {
  beforeEach(resetState);
  afterEach(resetState);

  it('写入后 hook 读到暂存值', () => {
    const { result } = renderHook(() => useCompareSelection());
    expect(result.current).toBeNull();
    act(() => {
      setCompareSelection({ rootKey: 'rk', relPath: 'a.ts', displayName: 'a.ts' });
    });
    expect(result.current).toEqual({ rootKey: 'rk', relPath: 'a.ts', displayName: 'a.ts' });
  });

  it('再次写入覆盖旧基线', () => {
    act(() => {
      setCompareSelection({ rootKey: 'rk', relPath: 'a.ts', displayName: 'a.ts' });
    });
    const { result } = renderHook(() => useCompareSelection());
    act(() => {
      setCompareSelection({ rootKey: 'rk', relPath: 'b.ts', displayName: 'b.ts' });
    });
    expect(result.current).toEqual({ rootKey: 'rk', relPath: 'b.ts', displayName: 'b.ts' });
  });

  it('写入时反斜杠路径归一为正斜杠', () => {
    act(() => {
      setCompareSelection({ rootKey: 'rk', relPath: 'src\\a.ts', displayName: 'a.ts' });
    });
    const { result } = renderHook(() => useCompareSelection());
    expect(result.current?.relPath).toBe('src/a.ts');
  });

  it('清空后回到未暂存', () => {
    act(() => {
      setCompareSelection({ rootKey: 'rk', relPath: 'a.ts', displayName: 'a.ts' });
    });
    act(() => {
      clearCompareSelection();
    });
    const { result } = renderHook(() => useCompareSelection());
    expect(result.current).toBeNull();
  });

  it('多实例（主树/参考树）共享同一暂存', () => {
    const a = renderHook(() => useCompareSelection());
    const b = renderHook(() => useCompareSelection());
    act(() => {
      setCompareSelection({ rootKey: 'rk', relPath: 'shared.ts', displayName: 'shared.ts' });
    });
    expect(a.result.current?.relPath).toBe('shared.ts');
    expect(b.result.current?.relPath).toBe('shared.ts');
  });
});
