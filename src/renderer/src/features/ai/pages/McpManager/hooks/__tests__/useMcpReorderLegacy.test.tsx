// info 排序旧路由测试：yuna 无排序通道，排序必须继续走宿主 API
import { act, renderHook } from '@testing-library/react';

// info 仅暴露旧路由排序 hook
jest.mock('../../../../../../apis/aiRuntime/mcp', () => ({
  useMcpReorderServers: jest.fn(),
}));

import { useMcpReorderServers } from '../../../../../../apis/aiRuntime/mcp';
import { useMcpReorderLegacy } from '../useMcpReorderLegacy';

// info 旧路由排序 hook 的 mock
const mockUseReorderServers = useMcpReorderServers as jest.MockedFunction<
  typeof useMcpReorderServers
>;

describe('useMcpReorderLegacy', () => {
  // info 旧路由请求函数
  let reorderRequest: jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    reorderRequest = jest.fn().mockResolvedValue({});
    mockUseReorderServers.mockReturnValue([
      {},
      reorderRequest,
      jest.fn(),
    ] as unknown as ReturnType<typeof useMcpReorderServers>);
  });

  afterEach(() => {
    delete (window as unknown as { yunaShell?: unknown }).yunaShell;
  });

  it('排序仍调用旧路由并传 orderedIds', async () => {
    const yunaInvoke = jest.fn();
    (window as unknown as { yunaShell?: { invoke: jest.Mock } }).yunaShell = {
      invoke: yunaInvoke,
    };

    const { result } = renderHook(() => useMcpReorderLegacy());
    let ok = false;
    await act(async () => {
      ok = await result.current.reorder(['s2', 's1']);
    });

    expect(ok).toBe(true);
    expect(reorderRequest).toHaveBeenCalledWith({
      data: { orderedIds: ['s2', 's1'] },
    });
    expect(yunaInvoke).not.toHaveBeenCalled();
    expect(result.current.reorderLoading).toBe(false);
  });

  it('排序失败返回 false 并结束 loading', async () => {
    reorderRequest.mockRejectedValueOnce(new Error('reorder failed'));

    const { result } = renderHook(() => useMcpReorderLegacy());
    let ok = true;
    await act(async () => {
      ok = await result.current.reorder(['s1']);
    });

    expect(ok).toBe(false);
    expect(result.current.reorderLoading).toBe(false);
  });
});
