import { act, renderHook, waitFor } from '@testing-library/react';
import { useDirectoryPreferences } from '../useDirectoryPreferences';

/** 当前目录偏好 */
let mockData = {
  favorites: ['D:/favorite'],
  history: ['D:/recent', 'D:/old'],
};

/** 读取 mock */
const mockRefetch = jest.fn();
/** 保存 mock */
const mockSave = jest.fn();

jest.mock('../../../../apis/aria2/app', () => ({
  useLoadDirectoryPreferences: () => [
    { data: mockData, loading: false },
    mockRefetch,
  ],
  useSaveDirectoryPreferences: () => [{}, mockSave],
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockData = {
    favorites: ['D:/favorite'],
    history: ['D:/recent', 'D:/old'],
  };
  mockRefetch.mockImplementation(async () => ({ data: mockData }));
  mockSave.mockImplementation(
    async (config: {
      data: { favorites?: string[]; history?: string[] };
    }) => ({
      data: {
        favorites: config.data.favorites ?? mockData.favorites,
        history: config.data.history ?? mockData.history,
      },
    }),
  );
});

describe('useDirectoryPreferences', () => {
  it('读取收藏与历史目录', async () => {
    const { result } = renderHook(() => useDirectoryPreferences());
    await waitFor(() => {
      expect(result.current.favorites).toEqual(['D:/favorite']);
      expect(result.current.history).toEqual(['D:/recent', 'D:/old']);
    });
  });

  it('切换收藏时新增目录且保留历史', async () => {
    const { result } = renderHook(() => useDirectoryPreferences());
    await waitFor(() => {
      expect(result.current.favorites).toHaveLength(1);
    });

    await act(async () => {
      await result.current.toggleFavorite('D:/new');
    });

    expect(mockSave).toHaveBeenCalledWith({
      data: { favorites: ['D:/favorite', 'D:/new'] },
    });
    expect(result.current.favorites).toEqual(['D:/favorite', 'D:/new']);
    expect(result.current.history).toEqual(['D:/recent', 'D:/old']);
  });

  it('切换已收藏目录时移除', async () => {
    const { result } = renderHook(() => useDirectoryPreferences());
    await waitFor(() => {
      expect(result.current.favorites).toHaveLength(1);
    });

    await act(async () => {
      await result.current.toggleFavorite('d:\\favorite\\');
    });

    expect(result.current.favorites).toEqual([]);
  });

  it('移除与清空最近目录', async () => {
    const { result } = renderHook(() => useDirectoryPreferences());
    await waitFor(() => {
      expect(result.current.history).toHaveLength(2);
    });

    await act(async () => {
      await result.current.removeHistory('D:/recent');
    });
    expect(mockSave).toHaveBeenCalledWith({
      data: { history: ['D:/old'] },
    });
    expect(result.current.history).toEqual(['D:/old']);

    await act(async () => {
      await result.current.clearHistory();
    });
    expect(result.current.history).toEqual([]);
  });

  it('刷新时重新读取偏好', async () => {
    const { result } = renderHook(() => useDirectoryPreferences());
    await waitFor(() => {
      expect(result.current.favorites).toHaveLength(1);
    });
    mockData = { favorites: ['D:/next'], history: [] };

    await act(async () => {
      await result.current.refresh();
    });

    expect(mockRefetch).toHaveBeenCalledTimes(1);
    expect(result.current.favorites).toEqual(['D:/next']);
    expect(result.current.history).toEqual([]);
  });

  it('拒绝空目录', async () => {
    const { result } = renderHook(() => useDirectoryPreferences());
    await waitFor(() => {
      expect(result.current.favorites).toHaveLength(1);
    });

    let ok = true;
    await act(async () => {
      ok = await result.current.toggleFavorite('   ');
    });

    expect(ok).toBe(false);
    expect(mockSave).not.toHaveBeenCalled();
  });
});
