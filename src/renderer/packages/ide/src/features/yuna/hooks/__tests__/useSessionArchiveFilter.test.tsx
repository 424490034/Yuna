/** 归档筛选 Hook：偏好缓存读取、水合回填、本地写入与跨窗口 storage 事件。 */
import { act, renderHook, waitFor } from '@testing-library/react';
import {
  SESSION_ARCHIVE_FILTER_STORAGE_KEY,
  parseSessionArchiveFilter,
} from '../../utils/sessionArchiveFilter';

/** 模拟的偏好缓存值。 */
let mockStored: unknown;
/** 模拟的写入函数。 */
const mockWriteLocal = jest.fn((key: string, value: unknown) => {
  if (key === SESSION_ARCHIVE_FILTER_STORAGE_KEY) {
    mockStored = value;
  }
});

jest.mock('../../../../../../agent-chat/src/utils/localStore', () => ({
  hydrateLocalStore: jest.fn(async () => undefined),
  readLocal: (_key: string) => mockStored,
  writeLocal: (key: string, value: unknown) => mockWriteLocal(key, value),
}));

import { useSessionArchiveFilter } from '../useSessionArchiveFilter';

describe('useSessionArchiveFilter', () => {
  beforeEach(() => {
    mockStored = undefined;
    mockWriteLocal.mockClear();
  });

  it('水合后回填已保存筛选，用户修改写入偏好并更新状态', async () => {
    mockStored = 'show';
    const { result } = renderHook(() => useSessionArchiveFilter());
    await waitFor(() => expect(result.current[0]).toBe('show'));
    act(() => result.current[1]('only'));
    expect(result.current[0]).toBe('only');
    expect(mockWriteLocal).toHaveBeenCalledWith(SESSION_ARCHIVE_FILTER_STORAGE_KEY, 'only');
    expect(parseSessionArchiveFilter(mockStored)).toBe('only');
  });

  it('收到 storage 事件时重新读取偏好缓存，忽略无关键', () => {
    mockStored = 'default';
    const { result } = renderHook(() => useSessionArchiveFilter());
    mockStored = 'only';
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'other-key', newValue: 'only' }));
    });
    expect(result.current[0]).toBe('default');
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', {
        key: SESSION_ARCHIVE_FILTER_STORAGE_KEY,
        newValue: 'only',
      }));
    });
    expect(result.current[0]).toBe('only');
  });
});
