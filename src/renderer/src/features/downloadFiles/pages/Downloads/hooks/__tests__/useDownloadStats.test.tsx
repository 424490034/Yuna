import { act, renderHook } from '@testing-library/react';
import { useGetGlobalStats } from '../../../../../../apis/aria2/config';
import { useDownloadStats } from '../useDownloadStats';

jest.mock('../../../../../../apis/aria2/config', () => ({
  useGetGlobalStats: jest.fn(),
}));

/** 全局统计请求 hook mock */
const mockedGetGlobalStats = useGetGlobalStats as jest.Mock;

/** 监控事件监听器 */
type MonitorListener = (...args: unknown[]) => void;

/** 当前注册的事件监听器 */
let listener: MonitorListener | null = null;

/** 取消订阅 mock */
const unsubscribe = jest.fn();

/**
 * 注册窗口 IPC 监听
 * @param result 取消订阅返回值
 * @returns 监听注册函数
 */
const installIpc = (result: unknown = unsubscribe) => {
  const on = jest.fn((_channel: unknown, handler: MonitorListener) => {
    listener = handler;
    return result;
  });
  (window as unknown as { electron: { ipcRenderer: { on: jest.Mock } } }).electron =
    { ipcRenderer: { on } };
  return on;
};

/**
 * 派发一条监控事件
 * @param payload 事件负载
 */
const emit = (payload: unknown) => {
  act(() => {
    listener?.(payload);
  });
};

beforeEach(() => {
  jest.clearAllMocks();
  listener = null;
  mockedGetGlobalStats.mockReturnValue([{ data: undefined }, jest.fn()]);
  installIpc();
});

describe('useDownloadStats', () => {
  it('接口快照缺失时返回零值兜底', () => {
    const { result } = renderHook(() => useDownloadStats());

    expect(result.current.downloadSpeed).toBe(0);
    expect(result.current.uploadSpeed).toBe(0);
    expect(result.current.activeCount).toBe(0);
    expect(result.current.createTime).toBeGreaterThan(0);
  });

  it('接口快照存在时转换为数字统计', () => {
    mockedGetGlobalStats.mockReturnValue([
      {
        data: { downloadSpeed: '1024', uploadSpeed: '256', numActive: '3' },
      },
      jest.fn(),
    ]);
    const { result } = renderHook(() => useDownloadStats());

    expect(result.current.downloadSpeed).toBe(1024);
    expect(result.current.uploadSpeed).toBe(256);
    expect(result.current.activeCount).toBe(3);
  });

  it('统计事件覆盖快照并忽略非统计事件', () => {
    mockedGetGlobalStats.mockReturnValue([
      { data: { downloadSpeed: 1, uploadSpeed: 2, numActive: 3 } },
      jest.fn(),
    ]);
    const { result } = renderHook(() => useDownloadStats());

    emit({ type: 'task-updated', data: [] });
    expect(result.current.downloadSpeed).toBe(1);

    emit({
      type: 'stats-updated',
      data: { downloadSpeed: 9, uploadSpeed: 8, activeCount: 7, createTime: 5 },
    });
    expect(result.current.downloadSpeed).toBe(9);
    expect(result.current.uploadSpeed).toBe(8);
    expect(result.current.activeCount).toBe(7);
    expect(result.current.createTime).toBe(5);
  });

  it('空事件负载不会更新统计', () => {
    const { result } = renderHook(() => useDownloadStats());

    emit(undefined);
    emit(null);

    expect(result.current.downloadSpeed).toBe(0);
  });

  it('缺少 electron 桥接时使用快照且卸载安全', () => {
    (window as unknown as { electron?: unknown }).electron = undefined;
    mockedGetGlobalStats.mockReturnValue([
      { data: { downloadSpeed: '64', uploadSpeed: '8', numActive: '1' } },
      jest.fn(),
    ]);
    const { result, unmount } = renderHook(() => useDownloadStats());

    expect(result.current.downloadSpeed).toBe(64);
    expect(result.current.activeCount).toBe(1);
    expect(() => unmount()).not.toThrow();
  });

  it('取消订阅返回空时卸载安全', () => {
    installIpc(undefined);
    const { unmount } = renderHook(() => useDownloadStats());

    expect(() => unmount()).not.toThrow();
  });

  it('卸载时取消事件订阅', () => {
    const { unmount } = renderHook(() => useDownloadStats());

    unmount();

    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('快照加载中暴露加载态', () => {
    mockedGetGlobalStats.mockReturnValue([
      { data: undefined, loading: true },
      jest.fn(),
    ]);
    const { result } = renderHook(() => useDownloadStats());

    expect(result.current.loading).toBe(true);
    expect(result.current.empty).toBe(true);
    expect(result.current.error).toBe('');
  });

  it('快照失败暴露错误文案且不伪造数据', () => {
    mockedGetGlobalStats.mockReturnValue([
      { data: undefined, loading: false, error: new Error('engine down') },
      jest.fn(),
    ]);
    const { result } = renderHook(() => useDownloadStats());

    expect(result.current.error).toBe('engine down');
    expect(result.current.empty).toBe(true);
    expect(result.current.downloadSpeed).toBe(0);
  });

  it('实时事件到达后清除空态标记', () => {
    const { result } = renderHook(() => useDownloadStats());

    emit({
      type: 'stats-updated',
      data: { downloadSpeed: 3, uploadSpeed: 0, activeCount: 1, createTime: 9 },
    });

    expect(result.current.loading).toBe(false);
    expect(result.current.empty).toBe(false);
    expect(result.current.downloadSpeed).toBe(3);
  });
});
