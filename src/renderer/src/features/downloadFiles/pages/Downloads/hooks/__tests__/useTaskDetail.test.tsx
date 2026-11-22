import { act, renderHook } from '@testing-library/react';
import {
  useGetTaskFiles,
  useGetTaskOptions,
  useGetTaskPeers,
  useGetTaskStatus,
} from '../../../../../../apis/aria2/query';
import { useTaskDetail } from '../useTaskDetail';

jest.mock('../../../../../../apis/aria2/query', () => ({
  useGetTaskStatus: jest.fn(),
  useGetTaskFiles: jest.fn(),
  useGetTaskPeers: jest.fn(),
  useGetTaskOptions: jest.fn(),
}));

/** 状态请求 hook mock */
const mockedStatus = useGetTaskStatus as jest.Mock;
/** 文件请求 hook mock */
const mockedFiles = useGetTaskFiles as jest.Mock;
/** 节点请求 hook mock */
const mockedPeers = useGetTaskPeers as jest.Mock;
/** 选项请求 hook mock */
const mockedOptions = useGetTaskOptions as jest.Mock;

/** 状态请求 */
const fetchStatus = jest.fn();
/** 文件请求 */
const fetchFiles = jest.fn();
/** 节点请求 */
const fetchPeers = jest.fn();
/** 选项请求 */
const fetchOptions = jest.fn();

/**
 * 渲染任务详情 hook
 * @param gid 任务标识
 * @param active 是否启用
 * @returns 渲染结果
 */
const renderDetail = (gid: string, active: boolean) =>
  renderHook(
    ({ nextGid, nextActive }: { nextGid: string; nextActive: boolean }) =>
      useTaskDetail(nextGid, nextActive),
    { initialProps: { nextGid: gid, nextActive: active } },
  );

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  fetchStatus.mockResolvedValue({ data: { gid: 'gid-1', status: 'active' } });
  fetchFiles.mockResolvedValue({ data: [{ index: '1', path: 'a.bin' }] });
  fetchPeers.mockResolvedValue({ data: [{ peerId: 'peer-1' }] });
  fetchOptions.mockResolvedValue({ data: { dir: 'C:/downloads' } });
  mockedStatus.mockReturnValue([{ data: { gid: 'gid-1', status: 'active' } }, fetchStatus]);
  mockedFiles.mockReturnValue([{ data: [{ index: '1', path: 'a.bin' }] }, fetchFiles]);
  mockedPeers.mockReturnValue([{ data: [{ peerId: 'peer-1' }] }, fetchPeers]);
  mockedOptions.mockReturnValue([{ data: { dir: 'C:/downloads' } }, fetchOptions]);
});

afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
});

describe('useTaskDetail', () => {
  it('打开时拉取全部详情数据', () => {
    const { result } = renderDetail('gid-1', true);

    expect(fetchStatus).toHaveBeenCalledWith({ data: { gid: 'gid-1' } });
    expect(fetchFiles).toHaveBeenCalledWith({ data: { gid: 'gid-1' } });
    expect(fetchPeers).toHaveBeenCalledWith({ data: { gid: 'gid-1' } });
    expect(fetchOptions).toHaveBeenCalledWith({ data: { gid: 'gid-1' } });
    expect(result.current.status).toEqual({ gid: 'gid-1', status: 'active' });
    expect(result.current.files).toHaveLength(1);
    expect(result.current.peers).toHaveLength(1);
    expect(result.current.options).toEqual({ dir: 'C:/downloads' });
  });

  it('缺少 gid 或未启用时不发起请求', () => {
    renderDetail('', true);
    renderDetail('gid-1', false);

    expect(fetchStatus).not.toHaveBeenCalled();
    expect(fetchFiles).not.toHaveBeenCalled();
  });

  it('按两秒轮询详情并在关闭后停止', async () => {
    const { rerender } = renderDetail('gid-1', true);
    expect(fetchStatus).toHaveBeenCalledTimes(1);

    await act(async () => {
      jest.advanceTimersByTime(2000);
      await Promise.resolve();
    });
    expect(fetchStatus).toHaveBeenCalledTimes(2);

    rerender({ nextGid: 'gid-1', nextActive: false });
    await act(async () => {
      jest.advanceTimersByTime(6000);
      await Promise.resolve();
    });
    expect(fetchStatus).toHaveBeenCalledTimes(2);
  });

  it('切换 gid 后立即按新任务重新拉取', () => {
    const { rerender } = renderDetail('gid-1', true);
    expect(fetchStatus).toHaveBeenCalledTimes(1);

    rerender({ nextGid: 'gid-2', nextActive: true });

    expect(fetchStatus).toHaveBeenCalledTimes(2);
    expect(fetchStatus).toHaveBeenLastCalledWith({ data: { gid: 'gid-2' } });
    expect(fetchFiles).toHaveBeenLastCalledWith({ data: { gid: 'gid-2' } });
    expect(fetchPeers).toHaveBeenLastCalledWith({ data: { gid: 'gid-2' } });
    expect(fetchOptions).toHaveBeenLastCalledWith({ data: { gid: 'gid-2' } });
  });

  it('卸载后清理轮询定时器', () => {
    const { unmount } = renderDetail('gid-1', true);
    expect(jest.getTimerCount()).toBe(1);

    unmount();

    expect(jest.getTimerCount()).toBe(0);
  });

  it('手动刷新在无 gid 时直接返回', async () => {
    const { result } = renderDetail('', false);

    await act(async () => {
      await result.current.refresh();
    });

    expect(fetchStatus).not.toHaveBeenCalled();
  });

  it('单个请求失败不影响其余数据拉取', async () => {
    fetchStatus.mockRejectedValue(new Error('engine offline'));
    const { result } = renderDetail('gid-1', true);

    await act(async () => {
      await result.current.refresh();
    });

    expect(fetchFiles).toHaveBeenCalled();
    expect(fetchPeers).toHaveBeenCalled();
    expect(fetchOptions).toHaveBeenCalled();
  });

  it('数据缺失时返回空数组兜底', () => {
    mockedFiles.mockReturnValue([{}, fetchFiles]);
    mockedPeers.mockReturnValue([{}, fetchPeers]);
    const { result } = renderDetail('gid-1', false);

    expect(result.current.files).toEqual([]);
    expect(result.current.peers).toEqual([]);
  });

  it('聚合请求加载态与错误文案', () => {
    mockedStatus.mockReturnValue([
      { data: undefined, loading: true, error: new Error('status down') },
      fetchStatus,
    ]);
    mockedFiles.mockReturnValue([{ data: [] }, fetchFiles]);
    mockedPeers.mockReturnValue([{ data: [] }, fetchPeers]);
    const { result } = renderDetail('gid-1', false);

    expect(result.current.loading).toBe(true);
    expect(result.current.error).toBe('status down');
    expect(result.current.empty).toBe(true);
  });

  it('无状态且无文件节点时标记空态', () => {
    mockedStatus.mockReturnValue([{}, fetchStatus]);
    mockedFiles.mockReturnValue([{ data: [] }, fetchFiles]);
    mockedPeers.mockReturnValue([{ data: [] }, fetchPeers]);
    const { result } = renderDetail('gid-1', false);

    expect(result.current.empty).toBe(true);
    expect(result.current.loading).toBe(false);
  });

  it('有详情数据时不标记空态', () => {
    const { result } = renderDetail('gid-1', false);

    expect(result.current.empty).toBe(false);
    expect(result.current.error).toBe('');
  });
});
