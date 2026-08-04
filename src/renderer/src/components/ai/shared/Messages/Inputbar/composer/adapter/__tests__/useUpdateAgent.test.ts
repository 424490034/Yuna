// info useUpdateAgent 测试
// info 验证 Agent 配置更新 hook 的行为

import { act, renderHook } from '@testing-library/react';
import { useUpdateAgent } from '../useUpdateAgent';

// info 模拟 useRequest 返回值
const mockRun = jest.fn();
const mockUseRequest = jest.fn();

jest.mock('../../../../../../../../hooks/useRequest', () => ({
  useRequest: (...args: unknown[]) => mockUseRequest(...args),
}));

describe('useUpdateAgent', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRun.mockResolvedValue({ data: { success: true } });
    mockUseRequest.mockReturnValue([{ loading: false }, mockRun]);
  });

  // info 验证初始状态
  it('初始状态返回 isLoading=false', () => {
    const { result } = renderHook(() => useUpdateAgent());

    expect(result.current.isLoading).toBe(false);
    expect(result.current.updateAgent).toBeInstanceOf(Function);
  });

  // info 验证加载中状态
  it('加载中时返回 isLoading=true', () => {
    mockUseRequest.mockReturnValue([{ loading: true }, mockRun]);

    const { result } = renderHook(() => useUpdateAgent());

    expect(result.current.isLoading).toBe(true);
  });

  // info 验证成功更新时返回 true
  it('成功更新时应返回 true', async () => {
    const { result } = renderHook(() => useUpdateAgent());

    let success: boolean | undefined;
    await act(async () => {
      success = await result.current.updateAgent({
        agentId: 'agent-1',
        permission_mode: 'restricted',
      });
    });

    expect(success).toBe(true);
    expect(mockRun).toHaveBeenCalledWith({
      data: { agentId: 'agent-1', permission_mode: 'restricted' },
    });
  });

  // info 验证接口返回错误时返回 false
  it('接口返回错误时应返回 false', async () => {
    mockRun.mockResolvedValue({ data: { success: false, error: 'Update failed' } });
    mockUseRequest.mockReturnValue([{ loading: false }, mockRun]);

    const { result } = renderHook(() => useUpdateAgent());

    let success: boolean | undefined;
    await act(async () => {
      success = await result.current.updateAgent({
        agentId: 'agent-1',
        permission_mode: 'restricted',
      });
    });

    expect(success).toBe(false);
  });

  // info 验证请求异常时返回 false
  it('请求异常时应返回 false', async () => {
    mockRun.mockRejectedValue(new Error('Network error'));
    mockUseRequest.mockReturnValue([{ loading: false }, mockRun]);

    const { result } = renderHook(() => useUpdateAgent());

    let success: boolean | undefined;
    await act(async () => {
      success = await result.current.updateAgent({
        agentId: 'agent-1',
        permission_mode: 'restricted',
      });
    });

    expect(success).toBe(false);
  });
});