// info useCodeCliSettings 契约测试：写队列串行化 / refresh 等待队列排空 / 挂载 lite 轮询
import { act, renderHook, waitFor } from '@testing-library/react';
import { useCodeCliSettings } from '../../../../../../../agent-chat/src/hooks/codeCli/useCodeCliSettings';

// info 全量配置拉取句柄 mock
const mockFetchConfigs = jest.fn();
// info 配置保存句柄 mock
const mockSaveConfigs = jest.fn();
// info lite 快照拉取句柄 mock
const mockFetchConfigsLite = jest.fn();

// info mock 数据层 apis 模块（hook 仅消费这三个封装；全量改为手动 hook）
jest.mock('../../../../../../../agent-chat/src/apis/codeCli', () => ({
  useGetCodeCliConfigsFull: () => [{ data: undefined, loading: false }, mockFetchConfigs],
  useSaveCodeCliConfigs: () => [{ data: undefined, loading: false }, mockSaveConfigs],
  useGetCodeCliConfigsLite: () => [{ data: undefined, loading: false }, mockFetchConfigsLite],
}));

// info 保存请求载荷形状（saveConfigs 收到的完整配置信封）
type SavePayload = {
  data:
    | Record<string, { current: string | null; providers: Record<string, unknown> }>
    | undefined;
};

describe('useCodeCliSettings', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // info lite 快照默认无数据（不触发状态写入，保持用例确定性）
    mockFetchConfigsLite.mockResolvedValue({ data: undefined });
  });

  it('挂载即触发 lite 快照轮询拉取', async () => {
    renderHook(() => useCodeCliSettings());

    // info 挂载即执行首轮 lite 拉取（5s 间隔轮询的第一次）
    await waitFor(() => {
      expect(mockFetchConfigsLite).toHaveBeenCalledTimes(1);
    });
  });

  it('writeConfig 串行入队：并发两次写，saveConfigs 依序收到两次完整值', async () => {
    // info 保存默认成功
    mockSaveConfigs.mockResolvedValue({ data: { ok: true } });

    const { result } = renderHook(() => useCodeCliSettings());

    // info 并发发起两次写（不等待第一次完成即发起第二次）
    await act(async () => {
      const p1 = result.current.writeConfig('t1', (prev) => ({
        ...prev,
        providers: { p1: { modelId: 'm1' } },
        current: 'p1',
        installStatus: 'installed' as const,
      }));
      const p2 = result.current.writeConfig('t1', (prev) => ({ ...prev, current: 'p2' }));
      await Promise.all([p1, p2]);
    });

    // info 两次写依序落盘
    expect(mockSaveConfigs).toHaveBeenCalledTimes(2);
    // info 第一次保存：完整配置含第一次 patch 结果
    const firstPayload = mockSaveConfigs.mock.calls[0]?.[0] as SavePayload | undefined;
    expect(firstPayload?.data?.t1?.current).toBe('p1');
    expect(firstPayload?.data?.t1?.providers).toEqual({ p1: { modelId: 'm1' } });
    // info 第二次保存：基于第一次结果累加（串行化未被覆盖）
    const secondPayload = mockSaveConfigs.mock.calls[1]?.[0] as SavePayload | undefined;
    expect(secondPayload?.data?.t1?.current).toBe('p2');
    expect(secondPayload?.data?.t1?.providers).toEqual({ p1: { modelId: 'm1' } });
    // info 本地状态与最后一次写一致
    expect(result.current.configs.t1?.current).toBe('p2');
  });

  it('refreshConfigs 等待写队列排空后才拉取并更新 configs', async () => {
    // info 首次保存挂起（模拟后端慢响应）
    let releaseSave: (value: unknown) => void = () => undefined;
    mockSaveConfigs.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          releaseSave = resolve;
        }),
    );
    // info 排空后全量拉取返回后端最新值
    mockFetchConfigs.mockResolvedValue({
      data: { data: { 'claude-code': { providers: {}, current: null, installStatus: 'installed' } } },
    });

    const { result } = renderHook(() => useCodeCliSettings());

    // info 发起一次写（保存挂起中）
    await act(async () => {
      void result.current.writeConfig('t1', (prev) => ({ ...prev, current: 'p1' }));
    });
    expect(mockSaveConfigs).toHaveBeenCalledTimes(1);

    // info 保存未落盘前发起刷新：不得提前拉取（避免旧快照覆盖未落盘写操作）
    let refreshPromise: Promise<void> = Promise.resolve();
    act(() => {
      refreshPromise = result.current.refreshConfigs();
    });
    expect(mockFetchConfigs).not.toHaveBeenCalled();

    // info 放行保存 → 队列排空 → 刷新继续
    await act(async () => {
      releaseSave({ data: { ok: true } });
      await Promise.resolve();
    });
    await act(async () => {
      await refreshPromise;
    });

    // info 排空后恰好拉取一次，configs 更新为全量返回值
    expect(mockFetchConfigs).toHaveBeenCalledTimes(1);
    expect(result.current.configs['claude-code']?.installStatus).toBe('installed');
  });

  it('clearConfig 写入空工具态并落盘', async () => {
    // info 保存默认成功
    mockSaveConfigs.mockResolvedValue({ data: { ok: true } });

    const { result } = renderHook(() => useCodeCliSettings());

    await act(async () => {
      await result.current.writeConfig('t1', (prev) => ({
        ...prev,
        providers: { p1: { modelId: 'm1' } },
        current: 'p1',
        installStatus: 'installed' as const,
      }));
    });
    // info 清除单工具配置
    await act(async () => {
      await result.current.clearConfig('t1');
    });

    expect(mockSaveConfigs).toHaveBeenCalledTimes(2);
    // info 清除后该工具为空工具态（providers 清空、无当前连接、未安装）
    const clearPayload = mockSaveConfigs.mock.calls[1]?.[0] as SavePayload | undefined;
    expect(clearPayload?.data?.t1).toEqual({
      providers: {},
      current: null,
      installStatus: 'not-installed',
    });
    expect(result.current.configs.t1).toEqual({
      providers: {},
      current: null,
      installStatus: 'not-installed',
    });
  });

  it('挂载约 1s 后才触发一次全量刷新（首屏不阻塞）', async () => {
    jest.useFakeTimers();
    const { unmount } = renderHook(() => useCodeCliSettings());
    try {
      mockFetchConfigs.mockResolvedValue({ data: { data: {} } });
      // info 刚挂载时不做全量探测，先由 lite 出数据
      expect(mockFetchConfigs).not.toHaveBeenCalled();
      // info 推进延迟窗口，触发一次全量刷新
      await act(async () => {
        jest.advanceTimersByTime(1000);
      });
      await act(async () => {
        await Promise.resolve();
      });
      expect(mockFetchConfigs).toHaveBeenCalledTimes(1);
    } finally {
      unmount();
      jest.useRealTimers();
    }
  });
});

describe('useCodeCliSettings 事件驱动刷新', () => {
  /** IPC 订阅桩 */
  const onMock = jest.fn();
  /** 取消订阅桩 */
  const unsubscribe = jest.fn();
  /** 捕获的二进制工具变更回调 */
  let trigger: ((payload: unknown) => void) | undefined;

  beforeEach(() => {
    jest.clearAllMocks();
    trigger = undefined;
    unsubscribe.mockReset();
    mockFetchConfigsLite.mockResolvedValue({ data: undefined });
    onMock.mockImplementation((_channel: unknown, callback: (payload: unknown) => void) => {
      trigger = callback;
      return unsubscribe;
    });
    window.electron = {
      ipcRenderer: { on: onMock },
    } as unknown as typeof window.electron;
  });

  afterEach(() => {
    window.electron = undefined;
  });

  it('二进制工具变更事件到达后刷新 lite 快照', async () => {
    const { unmount } = renderHook(() => useCodeCliSettings());
    await waitFor(() => expect(mockFetchConfigsLite).toHaveBeenCalledTimes(1));

    act(() => {
      trigger?.({ action: 'install', toolId: 'x' });
    });
    await waitFor(() => expect(mockFetchConfigsLite).toHaveBeenCalledTimes(2), {
      timeout: 2000,
    });

    unmount();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });
});
