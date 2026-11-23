import { act, renderHook } from '@testing-library/react';
import { Storage } from '../../../../../utils/storage';
import {
  DASHBOARD_HIDDEN_KEY,
  DASHBOARD_LAYOUT_KEY,
  type DashboardTileId,
} from '../constants';
import { useDashboardLayoutState } from '../hooks/useDashboardLayoutState';
import { buildPresetLayout } from '../presets';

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

  it('迁移旧版默认布局为新版默认布局', () => {
    Storage.set(DASHBOARD_LAYOUT_KEY, [
      { i: 'engine', x: 0, y: 0, w: 1, h: 1, minW: 1, minH: 1 },
      { i: 'speedLimit', x: 1, y: 0, w: 1, h: 1, minW: 1, minH: 1 },
      { i: 'speedDown', x: 2, y: 0, w: 1, h: 1, minW: 1, minH: 1 },
      { i: 'speedUp', x: 3, y: 0, w: 1, h: 1, minW: 1, minH: 1 },
      { i: 'active', x: 0, y: 1, w: 2, h: 1, minW: 1, minH: 1 },
      { i: 'transfer', x: 2, y: 1, w: 2, h: 1, minW: 1, minH: 1 },
      { i: 'activity', x: 0, y: 2, w: 2, h: 2, minW: 1, minH: 2 },
      { i: 'tasks', x: 2, y: 2, w: 1, h: 2, minW: 1, minH: 1 },
      { i: 'nat', x: 3, y: 2, w: 1, h: 2, minW: 1, minH: 1 },
    ]);

    const { result } = renderHook(() => useDashboardLayoutState());
    const find = (id: DashboardTileId) =>
      result.current.layout.find((item) => item.i === id);

    expect(find('activity')).toMatchObject({ x: 0, y: 2, w: 4, h: 2 });
    expect(find('tasks')).toMatchObject({ x: 0, y: 4, w: 2, h: 1 });
    expect(find('nat')).toMatchObject({ x: 2, y: 4, w: 2, h: 1 });
  });

  it('自定义布局不做高度迁移', () => {
    Storage.set(DASHBOARD_LAYOUT_KEY, buildPresetLayout('all').map((item) =>
      item.i === 'activity' ? { ...item, y: 6, h: 3 } : item,
    ));

    const { result } = renderHook(() => useDashboardLayoutState());
    const activity = result.current.layout.find(
      (item) => item.i === 'activity',
    );

    expect(activity).toMatchObject({ y: 6, h: 3 });
  });

  it('紧凑预设活动磁贴保持一行', () => {
    Storage.set(DASHBOARD_LAYOUT_KEY, buildPresetLayout('compact'));

    const { result } = renderHook(() => useDashboardLayoutState());
    const activity = result.current.layout.find(
      (item) => item.i === 'activity',
    );

    expect(activity?.h).toBe(1);
    expect(result.current.activePreset).toBe('compact');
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
