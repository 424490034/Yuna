// info useCliVersionStatuses 契约测试：refreshSignal 强刷 / IPC 缺失静默 / remove 广播清缓存
import { act, renderHook, waitFor } from '@testing-library/react';
import { useCliVersionStatuses } from '../../../../../../../agent-chat/src/hooks/codeCli/useCliVersionStatuses';
import type { CodeCliConfigs } from '../../../../../../../agent-chat/src/vendor/shared/types/codeCli';

// info npm latest 拉取句柄 mock（返回值由用例定制）
const mockGetLatest = jest.fn();
// info 应用事实快照拉取句柄 mock（默认空快照，不干扰 latest 断言）
const mockGetSnapshots = jest.fn();

// info mock 数据层 apis 模块（hook 仅消费这两个封装；IpcMainKey 为纯枚举不 mock）
jest.mock('../../../../../../../agent-chat/src/apis/codeCli', () => ({
  useGetLatestCodeCliVersion: () => [{ data: undefined }, mockGetLatest],
}));

jest.mock('../../../../../../../agent-chat/src/apis/binary', () => ({
  useToolSnapshots: () => [{}, mockGetSnapshots],
}));

// info 已安装工具 configs（稳定引用：初次拉取 effect 依赖 configs，重渲染不得重复触发）
const installedConfigs: CodeCliConfigs = {
  'claude-code': { installStatus: 'installed', version: '1.2.3', providers: {}, current: null },
};

describe('useCliVersionStatuses refreshSignal 强刷', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('signal=0 时仅初次拉取一次；signal=1 绕过 fetchedRef 再次拉取并更新 latest', async () => {
    // info 初始 latest 返回 1.2.3
    mockGetSnapshots.mockResolvedValue({ data: { data: {} } });
    mockGetLatest.mockResolvedValue({ data: { data: { version: '1.2.3' } } });

    const { result, rerender } = renderHook(
      ({ signal }: { signal: number }) =>
        useCliVersionStatuses(['claude-code'], installedConfigs, { refreshSignal: signal }),
      { initialProps: { signal: 0 } },
    );

    // info 初始挂载：一次性拉取恰好 1 次，latest 写入结果
    await waitFor(() => {
      expect(mockGetLatest).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(result.current['claude-code']?.latest).toBe('1.2.3');
    });

    // info 外部强刷信号递增：绕过 fetchedRef 强制重拉（npm latest 已更新为 2.0.0）
    mockGetLatest.mockResolvedValue({ data: { data: { version: '2.0.0' } } });
    rerender({ signal: 1 });

    await waitFor(() => {
      expect(mockGetLatest).toHaveBeenCalledTimes(2);
    });
    await waitFor(() => {
      expect(result.current['claude-code']?.latest).toBe('2.0.0');
    });
  });

  it('signal=1 时对未安装工具不发起强刷', async () => {
    // info 未安装 configs：初次拉取与强刷都不应触发请求
    mockGetSnapshots.mockResolvedValue({ data: { data: {} } });
    const notInstalledConfigs: CodeCliConfigs = {
      'claude-code': { installStatus: 'not-installed', providers: {}, current: null },
    };

    const { rerender } = renderHook(
      ({ signal }: { signal: number }) =>
        useCliVersionStatuses(['claude-code'], notInstalledConfigs, { refreshSignal: signal }),
      { initialProps: { signal: 0 } },
    );
    rerender({ signal: 1 });

    // info 等待一轮微任务后仍无请求
    await act(async () => {
      await Promise.resolve();
    });
    expect(mockGetLatest).not.toHaveBeenCalled();
  });
});

describe('useCliVersionStatuses IPC 广播订阅', () => {
  // info 捕获订阅监听器供用例手动触发广播（IpcMainKey.BinaryToolChanged）
  const mockOn = jest.fn();
  let capturedListener: ((payload: unknown) => void) | undefined;

  beforeEach(() => {
    jest.clearAllMocks();
    capturedListener = undefined;
    mockOn.mockImplementation((_channel: unknown, listener: (payload: unknown) => void) => {
      capturedListener = listener;
      return () => {
        capturedListener = undefined;
      };
    });
    // info 注入最小 electron 壳（仅 ipcRenderer.on 被 hook 消费）
    window.electron = {
      ipcRenderer: { on: mockOn },
    } as unknown as typeof window.electron;
  });

  afterEach(() => {
    window.electron = undefined;
  });

  it('window.electron 缺失时订阅静默不抛错（组件正常渲染）', async () => {
    // info 卸载 electron 注入，模拟 preload 未注入环境
    window.electron = undefined;
    mockGetSnapshots.mockResolvedValue({ data: { data: {} } });
    mockGetLatest.mockResolvedValue({ data: { data: { version: null } } });

    let render: ReturnType<typeof renderHook> | undefined;
    expect(() => {
      render = renderHook(() => useCliVersionStatuses(['claude-code'], installedConfigs));
    }).not.toThrow();
    // info 等待挂载期异步拉取落定（避免 act 外 setState 告警）
    await act(async () => {
      await Promise.resolve();
    });
    // info 订阅静默：未注入 electron 时不注册监听器，其余拉取流程正常
    expect(mockOn).not.toHaveBeenCalled();
    expect(render).toBeDefined();
  });

  it('remove 广播后清空 latest 缓存且 fetchedRef 复位（install 不再直接刷新）', async () => {
    mockGetSnapshots.mockResolvedValue({ data: { data: {} } });
    mockGetLatest.mockResolvedValue({ data: { data: { version: '1.2.3' } } });

    const { result } = renderHook(() =>
      useCliVersionStatuses(['claude-code'], installedConfigs),
    );
    // info 等待初次 latest 拉取完成（fetchedRef 已含该工具）
    await waitFor(() => {
      expect(result.current['claude-code']?.latest).toBe('1.2.3');
    });

    // info 模拟 remove 广播：latest 清空
    await act(async () => {
      capturedListener?.({ toolId: 'claude-code', action: 'remove' });
    });
    expect(result.current['claude-code']?.latest).toBeNull();

    // info fetchedRef 已复位：install 事件不再直接触发拉取（由初次拉取分支接管）
    mockGetLatest.mockClear();
    await act(async () => {
      capturedListener?.({ toolId: 'claude-code', action: 'install', version: '4.0.0' });
    });
    expect(mockGetLatest).not.toHaveBeenCalled();
  });
});
