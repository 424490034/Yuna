/**
 * useObservabilityRpc 测试 — 请求体、结果映射、loading 与 refresh 重放。
 */

import { act, renderHook, waitFor } from '@testing-library/react';
import { NodeIPCServerUrl } from '../../consts/request';

/** useRequest 替身 */
const mockUseRequest = jest.fn();
/** 请求执行替身 */
const mockExecute = jest.fn();
/** 请求器 loading 标记 */
let mockLoading = false;

jest.mock('../useRequest', () => ({
  useRequest: (...args: unknown[]) => mockUseRequest(...args),
}));

import { useObservabilityRpc } from '../useObservabilityRpc';
import type { ObservabilityRpcResponse } from '../../../../main/utils/nodeServer/server/ideAsync/observabilityRpcCore';

/** 构造执行结果 */
function executeResult(data: ObservabilityRpcResponse): { data: ObservabilityRpcResponse } {
  return { data };
}

beforeEach(() => {
  mockLoading = false;
  mockExecute.mockReset();
  mockUseRequest.mockReset();
  mockUseRequest.mockImplementation(() => [
    { loading: mockLoading, error: undefined },
    mockExecute,
    jest.fn(),
  ]);
  mockExecute.mockResolvedValue(executeResult({ ok: true, data: { entries: [] } }));
});

describe('useObservabilityRpc', () => {
  it('使用可观测性路径并按负载执行', async () => {
    const { result } = renderHook(() => useObservabilityRpc({ action: 'approvalReplay' }));

    await act(async () => {
      await result.current.run({ threadId: 't1' });
    });

    expect(mockUseRequest).toHaveBeenCalledWith(
      { url: NodeIPCServerUrl.IdeObservabilityRpc, method: 'post' },
      { manual: true },
    );
    expect(mockExecute).toHaveBeenCalledWith({
      data: { action: 'approvalReplay', payload: { threadId: 't1' } },
    });
    expect(result.current.data).toEqual({ entries: [] });
    expect(result.current.error).toBeNull();
  });

  it('服务端失败映射为可辨识错误', async () => {
    mockExecute.mockResolvedValue(
      executeResult({
        ok: false,
        code: 'usage-statistics-disabled',
        error: 'usage journal is unavailable: disabled',
      }),
    );
    const { result } = renderHook(() => useObservabilityRpc({ action: 'usageJournalRange' }));

    await act(async () => {
      await result.current.run({ fromMs: 1, toMs: 2 });
    });

    expect(result.current.error).toEqual({
      ok: false,
      code: 'usage-statistics-disabled',
      error: 'usage journal is unavailable: disabled',
    });
    expect(result.current.data).toBeNull();
  });

  it('传输异常归一为 transport-error', async () => {
    mockExecute.mockRejectedValue(new Error('socket closed'));
    const { result } = renderHook(() => useObservabilityRpc({ action: 'approvalReplay' }));

    await act(async () => {
      await result.current.run({ threadId: 't1' });
    });

    expect(result.current.result).toEqual({
      ok: false,
      code: 'transport-error',
      error: 'socket closed',
    });
    expect(result.current.loading).toBe(false);
  });

  it('请求期间 loading 为真，完成后复位', async () => {
    /** 手动结算 */
    let resolveExecute: (value: { data: ObservabilityRpcResponse }) => void = () => {};
    mockExecute.mockReturnValue(
      new Promise((resolve) => {
        resolveExecute = resolve;
      }),
    );
    const { result } = renderHook(() => useObservabilityRpc({ action: 'approvalReplay' }));

    act(() => {
      void result.current.run({ threadId: 't1' });
    });

    expect(result.current.loading).toBe(true);

    await act(async () => {
      resolveExecute(executeResult({ ok: true, data: { entries: [] } }));
      await Promise.resolve();
    });

    expect(result.current.loading).toBe(false);
  });

  it('refresh 重放最近一次负载', async () => {
    const { result } = renderHook(() => useObservabilityRpc({ action: 'usageJournalRange' }));

    await act(async () => {
      await result.current.run({ fromMs: 1, toMs: 2 });
    });
    await act(async () => {
      await result.current.refresh();
    });

    expect(mockExecute).toHaveBeenNthCalledWith(1, {
      data: { action: 'usageJournalRange', payload: { fromMs: 1, toMs: 2 } },
    });
    expect(mockExecute).toHaveBeenNthCalledWith(2, {
      data: { action: 'usageJournalRange', payload: { fromMs: 1, toMs: 2 } },
    });
  });

  it('auto 为真时挂载即执行一次', async () => {
    const { result } = renderHook(() =>
      useObservabilityRpc({ action: 'approvalReplay', auto: true }),
    );

    await waitFor(() => expect(mockExecute).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(result.current.result?.ok).toBe(true));
  });
});
