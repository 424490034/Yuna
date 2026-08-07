// info useUpdateAgent 测试
// info 验证双体系 Agent 配置更新 hook 的行为（featureType 体系 + subagent 体系）

import { act, renderHook } from '@testing-library/react';
import { useUpdateAgent } from '../useUpdateAgent';

// info 模拟 useRequest 返回值（首个调用 = featureAgent 更新，次个 = subagent 更新）
const mockRunFeature = jest.fn();
const mockRunSub = jest.fn();
const mockUseRequest = jest.fn();

jest.mock('../../../../../../../../hooks/useRequest', () => ({
  useRequest: (...args: unknown[]) => mockUseRequest(...args),
}));

// info 按调用次序返回对应体系 mock
function setupMocks(): void {
  mockUseRequest.mockReset();
  mockUseRequest
    .mockReturnValueOnce([{ loading: false }, mockRunFeature])
    .mockReturnValueOnce([{ loading: false }, mockRunSub]);
}

describe('useUpdateAgent', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setupMocks();
    mockRunFeature.mockResolvedValue({ data: { success: true } });
    mockRunSub.mockResolvedValue({ data: { success: true } });
  });

  // info 验证初始状态
  it('初始状态返回 isLoading=false 与 updateAgent 函数', () => {
    const { result } = renderHook(() => useUpdateAgent());

    expect(result.current.isLoading).toBe(false);
    expect(result.current.updateAgent).toBeInstanceOf(Function);
  });

  // info featureType 体系：写 claudePermissionMode 到 update-config
  it('featureType agent 走 /ai/feature-agent/update-config', async () => {
    const { result } = renderHook(() => useUpdateAgent());

    let success: boolean | undefined;
    await act(async () => {
      success = await result.current.updateAgent({
        agentId: 'edge',
        permission_mode: 'acceptEdits',
      });
    });

    expect(success).toBe(true);
    expect(mockRunFeature).toHaveBeenCalledWith({
      data: {
        agentId: 'edge',
        config: { claudePermissionMode: 'acceptEdits' },
      },
    });
    expect(mockRunSub).not.toHaveBeenCalled();
  });

  // info subagent 体系：写 permissionMode 到 /ai/subagent/update
  it('subagent 走 /ai/subagent/update 写 patch.permissionMode', async () => {
    const { result } = renderHook(() => useUpdateAgent());

    let success: boolean | undefined;
    await act(async () => {
      success = await result.current.updateAgent({
        agentId: 'custom:assistant',
        permission_mode: 'plan',
      });
    });

    expect(success).toBe(true);
    expect(mockRunSub).toHaveBeenCalledWith({
      data: { agentId: 'custom:assistant', patch: { permissionMode: 'plan' } },
    });
    expect(mockRunFeature).not.toHaveBeenCalled();
  });

  // info 缺少 agentId 时返回 false
  it('缺少 agentId 时返回 false', async () => {
    const { result } = renderHook(() => useUpdateAgent());

    let success: boolean | undefined;
    await act(async () => {
      success = await result.current.updateAgent({
        agentId: '',
        permission_mode: 'plan',
      });
    });

    expect(success).toBe(false);
    expect(mockRunFeature).not.toHaveBeenCalled();
    expect(mockRunSub).not.toHaveBeenCalled();
  });

  // info 接口返回错误时返回 false
  it('接口返回错误时应返回 false', async () => {
    mockRunSub.mockResolvedValue({ data: { success: false, error: '失败' } });

    const { result } = renderHook(() => useUpdateAgent());

    let success: boolean | undefined;
    await act(async () => {
      success = await result.current.updateAgent({
        agentId: 'custom:x',
        permission_mode: 'plan',
      });
    });

    expect(success).toBe(false);
  });

  // info 请求异常时返回 false
  it('请求异常时应返回 false', async () => {
    mockRunSub.mockRejectedValue(new Error('Network error'));

    const { result } = renderHook(() => useUpdateAgent());

    let success: boolean | undefined;
    await act(async () => {
      success = await result.current.updateAgent({
        agentId: 'custom:x',
        permission_mode: 'plan',
      });
    });

    expect(success).toBe(false);
  });
});
