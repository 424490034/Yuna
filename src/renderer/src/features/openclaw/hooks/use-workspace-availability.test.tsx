import { act, renderHook, waitFor } from '@testing-library/react';
import { useWorkspaceAvailability } from './use-workspace-availability';
import { DEFAULT_WORKSPACE_CWD } from '../lib/workspace-context';

// jest.mock 会被 hoist 到 imports 之前，factory 内不能引用外部变量
jest.mock('../lib/host-api', () => ({
  hostApi: {
    files: {
      resolveWorkspaceContext: jest.fn(),
    },
  },
}));

// 导入被 mock 后的 hostApi，获取 mock 函数引用
import { hostApi } from '../lib/host-api';
const mockResolveWorkspaceContext = hostApi.files
  .resolveWorkspaceContext as jest.Mock;

/** 创建一个延迟 promise 工具，用于控制异步操作时序 */
function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('useWorkspaceAvailability', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockResolveWorkspaceContext.mockResolvedValue({ ok: true });
  });

  it('返回所有路径的初始状态为 checking', () => {
    // 准备一个延迟响应，让检查过程保持 pending
    const d = deferred<{ ok: boolean }>();
    mockResolveWorkspaceContext.mockReturnValue(d.promise);

    const { result } = renderHook(() =>
      useWorkspaceAvailability(['/path/a', '/path/b']),
    );

    expect(result.current['/path/a']).toBe('checking');
    expect(result.current['/path/b']).toBe('checking');
  });

  it('检查完成后状态更新为 available 或 unavailable', async () => {
    mockResolveWorkspaceContext.mockImplementation(
      async ({ workspaceRoot }: { workspaceRoot: string }) => ({
        ok: workspaceRoot !== '/missing',
      }),
    );

    const { result } = renderHook(() =>
      useWorkspaceAvailability(['/available', '/missing']),
    );

    await waitFor(() => {
      expect(result.current['/available']).toBe('available');
      expect(result.current['/missing']).toBe('unavailable');
    });
    expect(mockResolveWorkspaceContext).toHaveBeenCalledTimes(2);
  });

  it('窗口 focus 时重新验证', async () => {
    const { result } = renderHook(() =>
      useWorkspaceAvailability(['/workspace']),
    );
    await waitFor(() =>
      expect(result.current['/workspace']).toBe('available'),
    );
    mockResolveWorkspaceContext.mockClear();

    act(() => {
      window.dispatchEvent(new Event('focus'));
    });

    await waitFor(() =>
      expect(mockResolveWorkspaceContext).toHaveBeenCalledTimes(1),
    );
  });

  it('跳过默认工作空间路径的检查', async () => {
    const { result } = renderHook(() =>
      useWorkspaceAvailability([DEFAULT_WORKSPACE_CWD, '/custom']),
    );

    await waitFor(() => {
      expect(result.current['/custom']).toBe('available');
    });
    // 默认工作空间不会被检查
    expect(result.current[DEFAULT_WORKSPACE_CWD]).toBeUndefined();
    expect(mockResolveWorkspaceContext).toHaveBeenCalledTimes(1);
  });

  it('去重并忽略空路径', async () => {
    mockResolveWorkspaceContext.mockResolvedValue({ ok: true });

    renderHook(() =>
      useWorkspaceAvailability(['/path', '', '/path', '  ', '/other']),
    );

    await waitFor(() => {
      // 去重后 /path 和 /other 各检查一次
      expect(mockResolveWorkspaceContext).toHaveBeenCalledTimes(2);
    });
  });

  it('并发检查不超过 4 个', async () => {
    // 延迟所有响应，观察并发数量
    const deferreds = Array.from({ length: 6 }, () => deferred<{ ok: boolean }>());
    mockResolveWorkspaceContext.mockImplementation(() => deferreds.shift()!.promise);

    renderHook(() =>
      useWorkspaceAvailability([
        '/p1', '/p2', '/p3', '/p4', '/p5', '/p6',
      ]),
    );

    // 等待微任务，让 workers 启动
    await new Promise((r) => setTimeout(r, 0));

    // 最多并发 4 个
    expect(mockResolveWorkspaceContext).toHaveBeenCalledTimes(4);
  });

  it('路径变化时忽略旧结果', async () => {
    const oldResult = deferred<{ ok: boolean }>();
    mockResolveWorkspaceContext
      .mockReturnValueOnce(oldResult.promise)
      .mockResolvedValueOnce({ ok: true });

    const { result, rerender } = renderHook(
      ({ path }: { path: string }) => useWorkspaceAvailability([path]),
      { initialProps: { path: '/old' } },
    );

    // 切换到新路径
    rerender({ path: '/new' });
    await waitFor(() =>
      expect(result.current['/new']).toBe('available'),
    );

    // 旧结果返回，不应影响当前状态
    await act(async () => {
      oldResult.resolve({ ok: false });
    });

    expect(result.current['/old']).toBeUndefined();
    expect(result.current['/new']).toBe('available');
  });
});