import { act, renderHook } from '@testing-library/react';
import { Storage } from '../../../../../utils/storage';
import {
  DASHBOARD_HIDDEN_KEY,
  DASHBOARD_LAYOUT_KEY,
  type DashboardTileId,
} from '../constants';
import { useDashboardLayoutState } from '../hooks/useDashboardLayoutState';

describe('useDashboardLayoutState', () => {
  beforeEach(() => {
    Storage.remove(DASHBOARD_LAYOUT_KEY);
    Storage.remove(DASHBOARD_HIDDEN_KEY);
  });

  it('应用紧凑预设并匹配当前预设', () => {
    const { result } = renderHook(() => useDashboardLayoutState());

    act(() => {
      result.current.applyPreset('compact');
    });

    expect(result.current.hidden).toEqual([]);
    expect(result.current.activePreset).toBe('compact');
  });

  it('应用任务优先预设后可撤销恢复', () => {
    const { result } = renderHook(() => useDashboardLayoutState());

    act(() => {
      result.current.applyPreset('taskFocus');
    });
    expect(result.current.hidden).toEqual([
      'speedDown',
      'speedUp',
      'transfer',
      'activity',
    ]);
    expect(result.current.activePreset).toBe('taskFocus');

    act(() => {
      result.current.undo();
    });
    expect(result.current.hidden).toEqual([]);
    expect(result.current.activePreset).toBe('all');
  });

  it('阻止移除最后一个可见磁贴', () => {
    const { result } = renderHook(() => useDashboardLayoutState());
    const removable: DashboardTileId[] = [
      'speedLimit',
      'speedDown',
      'speedUp',
      'active',
      'transfer',
      'activity',
      'tasks',
      'nat',
    ];

    removable.forEach((id) => {
      act(() => {
        result.current.toggleTile(id);
      });
    });

    act(() => {
      result.current.toggleTile('engine');
    });

    expect(result.current.hidden).toHaveLength(8);
    expect(result.current.hidden).not.toContain('engine');
  });
});
