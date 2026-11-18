import { act, renderHook } from '@testing-library/react';
import { useDownloadViewPreferences } from '../useDownloadViewPreferences';

/** 偏好存储键 */
const STORAGE_KEY = 'download-center:view-preferences';

describe('useDownloadViewPreferences', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('检查器偏好写入持久化并在重新挂载后恢复', () => {
    const first = renderHook(() => useDownloadViewPreferences());
    expect(first.result.current.preferences.inspectorVisible).toBe(false);

    act(() => first.result.current.setInspectorVisible(true));
    expect(first.result.current.preferences.inspectorVisible).toBe(true);

    first.unmount();

    const second = renderHook(() => useDownloadViewPreferences());
    expect(second.result.current.preferences.inspectorVisible).toBe(true);
  });

  it('状态与类型多选筛选写入持久化并在重新挂载后恢复', () => {
    const first = renderHook(() => useDownloadViewPreferences());

    act(() => {
      first.result.current.toggleStatusFilter('error');
      first.result.current.toggleStatusFilter('completed');
      first.result.current.toggleTypeFilter('bt');
      first.result.current.toggleTypeFilter('magnet');
    });

    expect(first.result.current.preferences.statusFilters).toEqual([
      'error',
      'completed',
    ]);
    expect(first.result.current.preferences.typeFilters).toEqual([
      'bt',
      'magnet',
    ]);

    first.unmount();

    const second = renderHook(() => useDownloadViewPreferences());
    expect(second.result.current.preferences.statusFilters).toEqual([
      'error',
      'completed',
    ]);
    expect(second.result.current.preferences.typeFilters).toEqual([
      'bt',
      'magnet',
    ]);
  });

  it('支持列重排与排序重置', () => {
    const { result } = renderHook(() => useDownloadViewPreferences());

    act(() => result.current.moveColumn('size', 'eta'));
    const ids = result.current.preferences.columns.map((item) => item.id);
    expect(ids.indexOf('size')).toBeGreaterThan(ids.indexOf('progress'));

    act(() => result.current.moveColumn('name', 'eta'));
    expect(result.current.preferences.columns[0]?.id).toBe('name');

    act(() => result.current.setSort('name', 'asc'));
    expect(result.current.preferences.sortColumn).toBe('name');

    act(() => result.current.resetSort());
    expect(result.current.preferences.sortColumn).toBe('createdAt');
    expect(result.current.preferences.sortDirection).toBe('desc');
  });

  it('列顺序写入持久化并在重新挂载后保持不变', () => {
    const first = renderHook(() => useDownloadViewPreferences());

    act(() => first.result.current.moveColumn('size', 'eta'));
    const expected = first.result.current.preferences.columns.map(
      (column) => column.id,
    );

    first.unmount();

    const second = renderHook(() => useDownloadViewPreferences());
    expect(
      second.result.current.preferences.columns.map((column) => column.id),
    ).toEqual(expected);
  });

  it('按持久化顺序恢复列并忽略未知列、补齐缺失列', () => {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        columns: [
          { id: 'status', visible: false, width: 150 },
          { id: 'unknown', visible: true, width: 120 },
          { id: 'name', visible: true, width: 260 },
        ],
      }),
    );

    const { result } = renderHook(() => useDownloadViewPreferences());
    const columns = result.current.preferences.columns;
    const ids = columns.map((column) => column.id);

    expect(ids.slice(0, 2)).toEqual(['status', 'name']);
    expect(columns).toHaveLength(10);
    expect(new Set(ids).size).toBe(10);
    expect(ids).not.toContain('unknown');
    expect(columns.find((column) => column.id === 'status')).toMatchObject({
      visible: false,
      width: 150,
    });
    expect(columns.find((column) => column.id === 'name')).toMatchObject({
      width: 260,
    });
  });

  it('忽略持久化中的非法筛选值并支持清空筛选', () => {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        statusFilters: ['error', 'unknown', 'error'],
        typeFilters: ['bt', 'unknown'],
      }),
    );

    const { result } = renderHook(() => useDownloadViewPreferences());
    expect(result.current.preferences.statusFilters).toEqual(['error']);
    expect(result.current.preferences.typeFilters).toEqual(['bt']);

    act(() => result.current.clearFilters());
    expect(result.current.preferences.statusFilters).toEqual([]);
    expect(result.current.preferences.typeFilters).toEqual([]);
  });
});
