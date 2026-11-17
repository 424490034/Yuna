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
