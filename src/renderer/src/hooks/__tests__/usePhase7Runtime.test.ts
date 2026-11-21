/**
 * 七期运行时 Hook 测试 — 自动查询、动作执行、错误映射与 loading 复位。
 */

import { act, renderHook, waitFor } from '@testing-library/react';
import { NodeIPCServerUrl } from '../../consts/request';

/** useRequest 替身 */
const mockUseRequest = jest.fn();

/** axios-hooks 响应替身 */
let mockLoading = false;

/** 请求执行替身 */
const mockExecute = jest.fn();

jest.mock('../useRequest', () => ({
  useRequest: (...args: unknown[]) => mockUseRequest(...args),
}));

import {
  usePhase7Runtime,
  usePhase7RuntimeAction,
  usePhase7RuntimeQuery,
  usePhase7RuntimeStatus,
} from '../usePhase7Runtime';
import type { Phase7RuntimeResponse } from '../../../../main/utils/nodeServer/server/ideAsync/phase7Runtime/types';

/** 构造执行结果 */
function executeResult(data: Phase7RuntimeResponse): { data: Phase7RuntimeResponse } {
  return { data };
}

describe('usePhase7Runtime', () => {
  beforeEach(() => {
    mockLoading = false;
    mockExecute.mockReset();
    mockUseRequest.mockReset();
    mockUseRequest.mockImplementation(() => [
      { loading: mockLoading, error: undefined },
      mockExecute,
      jest.fn(),
    ]);
    mockExecute.mockResolvedValue(executeResult({ ok: true, data: { domain: 'eval' } }));
  });

  it('自动状态查询使用统一路径与 status 动作', async () => {
    const { result } = renderHook(() =>
      usePhase7RuntimeStatus<{ domain: string }>('eval'),
    );

    await waitFor(() => expect(result.current.result?.ok).toBe(true));

    expect(mockUseRequest).toHaveBeenCalledWith(
      { url: NodeIPCServerUrl.IdePhase7RuntimeRpc, method: 'post' },
      { manual: true },
    );
    expect(mockExecute).toHaveBeenCalledWith({
      data: { domain: 'eval', action: 'status', payload: undefined },
    });
    expect(result.current.data).toEqual({ domain: 'eval' });
    expect(result.current.error).toBeNull();
  });

  it('服务端失败映射为可辨识错误并停止 loading', async () => {
    mockExecute.mockResolvedValue(
      executeResult({ ok: false, code: 'unknown-domain', error: 'unknown domain: nope' }),
    );
    const { result } = renderHook(() =>
      usePhase7Runtime({ domain: 'eval', action: 'status', auto: true }),
    );

    await waitFor(() => expect(result.current.result?.ok).toBe(false));

    expect(result.current.error).toEqual({
      ok: false,
      code: 'unknown-domain',
      error: 'unknown domain: nope',
    });
    expect(result.current.loading).toBe(false);
    expect(result.current.data).toBeNull();
  });

  it('未知动作同样透传失败码', async () => {
    mockExecute.mockResolvedValue(
      executeResult({ ok: false, code: 'unknown-action', error: 'unknown action: eval.nope' }),
    );
    const { result } = renderHook(() => usePhase7RuntimeAction('eval'));

    await act(async () => {
      await result.current.run('nope');
    });

    expect(result.current.error?.code).toBe('unknown-action');
  });

  it('传输异常归一化为 transport-error', async () => {
    mockExecute.mockRejectedValue(new Error('socket closed'));
    const { result } = renderHook(() => usePhase7RuntimeAction('launch'));

    await act(async () => {
      await result.current.run('start', { providerId: 'p1' });
    });

    expect(result.current.result).toEqual({
      ok: false,
      code: 'transport-error',
      error: 'socket closed',
    });
    expect(result.current.loading).toBe(false);
  });

  it('请求进行中 loading 为真，完成后复位', async () => {
    /** 手动结算的执行 promise */
    let resolveExecute: (value: { data: Phase7RuntimeResponse }) => void = () => {};
    mockExecute.mockReturnValue(
      new Promise((resolve) => {
        resolveExecute = resolve;
      }),
    );
    const { result } = renderHook(() => usePhase7RuntimeAction('predict'));

    act(() => {
      void result.current.run('start', { id: 'j1' });
    });

    expect(result.current.loading).toBe(true);

    await act(async () => {
      resolveExecute(executeResult({ ok: true, data: { id: 'j1' } }));
      await Promise.resolve();
    });

    expect(result.current.loading).toBe(false);
    expect(result.current.data).toEqual({ id: 'j1' });
  });

  it('refresh 重放最近一次动作与负载', async () => {
    const { result } = renderHook(() => usePhase7RuntimeQuery('spotlight', { keyword: 'a' }));

    await act(async () => {
      await result.current.run();
    });
    await act(async () => {
      await result.current.refresh();
    });

    expect(mockExecute).toHaveBeenNthCalledWith(1, {
      data: { domain: 'spotlight', action: 'query', payload: { keyword: 'a' } },
    });
    expect(mockExecute).toHaveBeenNthCalledWith(2, {
      data: { domain: 'spotlight', action: 'query', payload: { keyword: 'a' } },
    });
  });
});
