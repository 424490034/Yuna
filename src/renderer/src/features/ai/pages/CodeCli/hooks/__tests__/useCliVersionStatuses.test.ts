// src/renderer/src/features/ai/pages/CodeCli/hooks/__tests__/useCliVersionStatuses.test.ts
// info useCliVersionStatuses 并入 useToolSnapshots 的契约测试（应用事实 fact 透传）
import { act, renderHook, waitFor } from '@testing-library/react';
import { CodeCli, CodeCliConfigs } from '../../../../../../../../shared/types/codeCli';
import { useCliVersionStatuses } from '../useCliVersionStatuses';

// info mock useToolSnapshots（返回 [result, fetch]；fetch 由每个用例定制）
const mockGetSnapshots = jest.fn();

jest.mock('../../../../../../apis/aiRuntime/binary', () => ({
  useToolSnapshots: () => [{}, mockGetSnapshots],
}));

// info mock useGetLatestCodeCliVersion：latest 拉取返回空版本（避免 undefined 结果使 setLatestMap 崩溃）
const mockGetLatest = jest.fn().mockResolvedValue({ data: { data: { version: null } } });

jest.mock('../../../../../../apis/aiRuntime/codeCli', () => ({
  useGetLatestCodeCliVersion: () => [{ data: undefined }, mockGetLatest],
}));

describe('useCliVersionStatuses 应用事实（applicationFact）', () => {
  // info 已安装 configs（latest 拉取分支触发，但不影响 fact 断言）
  const installedConfigs: CodeCliConfigs = {
    [CodeCli.CLAUDE_CODE]: { installStatus: 'installed', version: '1.2.3', providers: {}, current: null },
  };

  // info 自定义工具名 configs（string 键，验证不再依赖枚举）
  const customConfigs = {
    'my-cli': { installStatus: 'installed', version: '1.0.0' },
  } as unknown as CodeCliConfigs;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('applied 事实注入 VersionStatus.applicationFact', async () => {
    mockGetSnapshots.mockResolvedValue({
      data: {
        data: {
          [CodeCli.CLAUDE_CODE]: { fact: { status: 'applied', version: '1.2.3' } },
        },
      },
    });
    const { result } = renderHook(() => useCliVersionStatuses([CodeCli.CLAUDE_CODE], installedConfigs));
    await waitFor(() => {
      expect(result.current[CodeCli.CLAUDE_CODE]?.applicationFact).toEqual({
        status: 'applied',
        version: '1.2.3',
      });
    });
  });

  it('broken 事实透传', async () => {
    mockGetSnapshots.mockResolvedValue({
      data: {
        data: {
          [CodeCli.CLAUDE_CODE]: { fact: { status: 'broken' } },
        },
      },
    });
    const { result } = renderHook(() => useCliVersionStatuses([CodeCli.CLAUDE_CODE], installedConfigs));
    await waitFor(() => {
      expect(result.current[CodeCli.CLAUDE_CODE]?.applicationFact).toEqual({ status: 'broken' });
    });
  });

  it('快照为空时 applicationFact undefined', async () => {
    mockGetSnapshots.mockResolvedValue({ data: { data: {} } });
    const { result } = renderHook(() => useCliVersionStatuses([CodeCli.CLAUDE_CODE], installedConfigs));
    await waitFor(() => {
      expect(mockGetSnapshots).toHaveBeenCalled();
    });
    expect(result.current[CodeCli.CLAUDE_CODE]?.applicationFact).toBeUndefined();
  });

  it('toolIds 传自定义工具名时 applicationFact 按名注入', async () => {
    mockGetSnapshots.mockResolvedValue({
      data: {
        data: {
          'my-cli': { fact: { status: 'applied', version: '1.0.0' } },
        },
      },
    });
    const { result } = renderHook(() => useCliVersionStatuses(['my-cli'], customConfigs));
    await waitFor(() => {
      expect(result.current['my-cli']?.applicationFact).toEqual({
        status: 'applied',
        version: '1.0.0',
      });
    });
  });

  it('自定义工具名快照为空时 applicationFact undefined', async () => {
    mockGetSnapshots.mockResolvedValue({ data: { data: {} } });
    const { result } = renderHook(() => useCliVersionStatuses(['my-cli'], customConfigs));
    await waitFor(() => {
      expect(mockGetSnapshots).toHaveBeenCalled();
    });
    expect(result.current['my-cli']?.applicationFact).toBeUndefined();
  });
});

describe('useCliVersionStatuses 二进制变更事件订阅', () => {
  // info mock window.electron.ipcRenderer.on：捕获订阅监听器供用例手动触发广播（BinaryToolChanged）
  const mockOn = jest.fn();
  let capturedListener: ((payload: unknown) => void) | undefined;

  // info 已安装 configs（latest 拉取分支触发，fetchedRef 在初次拉取后被标记）
  const installedConfigs: CodeCliConfigs = {
    [CodeCli.CLAUDE_CODE]: { installStatus: 'installed', version: '1.2.3', providers: {}, current: null },
  };

  beforeEach(() => {
    jest.clearAllMocks();
    capturedListener = undefined;
    mockOn.mockImplementation((_channel: unknown, listener: (payload: unknown) => void) => {
      capturedListener = listener;
      return () => {
        capturedListener = undefined;
      };
    });
    // info 注入最小 electron 壳（仅 ipcRenderer.on 被 hook 消费），其余字段以断言类型收窄
    window.electron = {
      ipcRenderer: { on: mockOn },
    } as unknown as typeof window.electron;
  });

  afterEach(() => {
    window.electron = undefined;
  });

  it('收到 install 事件后刷新该工具 latest', async () => {
    mockGetSnapshots.mockResolvedValue({ data: { data: {} } });
    mockGetLatest.mockResolvedValue({ data: { data: { version: '1.2.3' } } });
    const { result } = renderHook(() => useCliVersionStatuses([CodeCli.CLAUDE_CODE], installedConfigs));
    // info 等待初次 latest 拉取完成（fetchedRef 已含该工具）
    await waitFor(() => {
      expect(mockGetLatest).toHaveBeenCalled();
    });
    // info 模拟 install 广播：latest 刷新为 3.0.0
    mockGetLatest.mockResolvedValue({ data: { data: { version: '3.0.0' } } });
    await act(async () => {
      capturedListener?.({ toolId: CodeCli.CLAUDE_CODE, action: 'install', version: '3.0.0' });
    });
    await waitFor(() => {
      expect(result.current[CodeCli.CLAUDE_CODE]?.latest).toBe('3.0.0');
    });
  });

  it('收到 upgrade 事件后刷新该工具 latest', async () => {
    mockGetSnapshots.mockResolvedValue({ data: { data: {} } });
    mockGetLatest.mockResolvedValue({ data: { data: { version: '1.2.3' } } });
    const { result } = renderHook(() => useCliVersionStatuses([CodeCli.CLAUDE_CODE], installedConfigs));
    await waitFor(() => {
      expect(mockGetLatest).toHaveBeenCalled();
    });
    mockGetLatest.mockResolvedValue({ data: { data: { version: '2.5.0' } } });
    await act(async () => {
      capturedListener?.({ toolId: CodeCli.CLAUDE_CODE, action: 'upgrade', version: '2.5.0' });
    });
    await waitFor(() => {
      expect(result.current[CodeCli.CLAUDE_CODE]?.latest).toBe('2.5.0');
    });
  });

  it('收到 remove 事件后清除 latest 缓存', async () => {
    mockGetSnapshots.mockResolvedValue({ data: { data: {} } });
    mockGetLatest.mockResolvedValue({ data: { data: { version: '1.2.3' } } });
    const { result } = renderHook(() => useCliVersionStatuses([CodeCli.CLAUDE_CODE], installedConfigs));
    await waitFor(() => {
      expect(result.current[CodeCli.CLAUDE_CODE]?.latest).toBe('1.2.3');
    });
    // info 模拟 remove 广播：latest 清空
    await act(async () => {
      capturedListener?.({ toolId: CodeCli.CLAUDE_CODE, action: 'remove' });
    });
    expect(result.current[CodeCli.CLAUDE_CODE]?.latest).toBeNull();
  });

  it('remove 后再次 install 不再直接刷新（fetchedRef 已清空，由初次拉取分支接管）', async () => {
    mockGetSnapshots.mockResolvedValue({ data: { data: {} } });
    mockGetLatest.mockResolvedValue({ data: { data: { version: '1.2.3' } } });
    const { result } = renderHook(() => useCliVersionStatuses([CodeCli.CLAUDE_CODE], installedConfigs));
    await waitFor(() => {
      expect(mockGetLatest).toHaveBeenCalled();
    });
    await act(async () => {
      capturedListener?.({ toolId: CodeCli.CLAUDE_CODE, action: 'remove' });
    });
    // info remove 后 fetchedRef 已删除：install 事件不再直接触发拉取
    const callsAfterRemove = mockGetLatest.mock.calls.length;
    mockGetLatest.mockClear();
    await act(async () => {
      capturedListener?.({ toolId: CodeCli.CLAUDE_CODE, action: 'install', version: '4.0.0' });
    });
    expect(mockGetLatest).not.toHaveBeenCalled();
    expect(mockGetLatest.mock.calls.length).toBe(0);
    // info latest 保持 null（configs 未变化，初次拉取 effect 不会重跑）
    expect(result.current[CodeCli.CLAUDE_CODE]?.latest).toBeNull();
    expect(callsAfterRemove).toBeGreaterThan(0);
  });

  it('组件卸载时取消事件订阅', async () => {
    mockGetSnapshots.mockResolvedValue({ data: { data: {} } });
    const { unmount } = renderHook(() => useCliVersionStatuses([CodeCli.CLAUDE_CODE], installedConfigs));
    expect(capturedListener).toBeDefined();
    unmount();
    expect(capturedListener).toBeUndefined();
  });

  it('快照 latestVersion 作为最新版本兜底来源', async () => {
    mockGetLatest.mockResolvedValue({ data: { data: { version: null } } });
    mockGetSnapshots.mockResolvedValue({
      data: {
        data: {
          [CodeCli.CLAUDE_CODE]: { fact: { status: 'applied', version: '1.2.3' }, latestVersion: '2.0.0' },
        },
      },
    });
    const { result } = renderHook(() => useCliVersionStatuses([CodeCli.CLAUDE_CODE], installedConfigs));
    await waitFor(() => {
      expect(result.current[CodeCli.CLAUDE_CODE]?.latest).toBe('2.0.0');
    });
    expect(result.current[CodeCli.CLAUDE_CODE]?.latestUnknown).toBe(false);
    expect(result.current[CodeCli.CLAUDE_CODE]?.canUpgrade).toBe(true);
  });

  it('两处都取不到最新版本时标记 latestUnknown（不误报已是最新）', async () => {
    mockGetLatest.mockResolvedValue({ data: { data: { version: null } } });
    mockGetSnapshots.mockResolvedValue({
      data: { data: { [CodeCli.CLAUDE_CODE]: { fact: { status: 'applied', version: '1.2.3' } } } },
    });
    const { result } = renderHook(() => useCliVersionStatuses([CodeCli.CLAUDE_CODE], installedConfigs));
    await waitFor(() => {
      expect(result.current[CodeCli.CLAUDE_CODE]?.latestUnknown).toBe(true);
    });
    expect(result.current[CodeCli.CLAUDE_CODE]?.canUpgrade).toBe(false);
  });

});
