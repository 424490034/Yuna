// info useAgent 测试
// info 验证双体系 Agent 配置读取 hook 的行为（featureType 体系 + subagent 体系）

import { act, renderHook } from '@testing-library/react';
import { useAgent, isFeatureTypeAgent, type AgentConfig } from '../useAgent';

// info 模拟 useRequest 返回值（首个调用 = featureAgent 读取，次个 = subagent 列表）
const mockRunFeature = jest.fn();
const mockRunSub = jest.fn();
const mockUseRequest = jest.fn();

jest.mock('../../../../../../../../hooks/useRequest', () => ({
  useRequest: (...args: unknown[]) => mockUseRequest(...args),
}));

// info 按调用次序返回对应体系 mock
// info 超出两个体系时返回空结构，避免未消费调用返回 undefined 导致迭代错误
function setupMocks(): void {
  mockUseRequest.mockReset();
  mockUseRequest
    .mockReturnValueOnce([{ loading: false }, mockRunFeature])
    .mockReturnValueOnce([{ loading: false }, mockRunSub])
    .mockReturnValue([{ loading: false }, jest.fn()]);
}

describe('isFeatureTypeAgent 体系判断', () => {
  it('featureType 命中（edge/app/terminal/desktop/wallpaper/system）', () => {
    expect(isFeatureTypeAgent('edge')).toBe(true);
    expect(isFeatureTypeAgent('app')).toBe(true);
    expect(isFeatureTypeAgent('terminal')).toBe(true);
    expect(isFeatureTypeAgent('desktop')).toBe(true);
    expect(isFeatureTypeAgent('wallpaper')).toBe(true);
    expect(isFeatureTypeAgent('system')).toBe(true);
  });

  it('非 featureType 返回 false（custom:/builtin:/其他）', () => {
    expect(isFeatureTypeAgent('custom:assistant')).toBe(false);
    expect(isFeatureTypeAgent('builtin:memory')).toBe(false);
    expect(isFeatureTypeAgent(null)).toBe(false);
    expect(isFeatureTypeAgent(undefined)).toBe(false);
  });
});

describe('useAgent', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setupMocks();
    mockRunFeature.mockReturnValue(new Promise<never>(() => {}));
    mockRunSub.mockReturnValue(new Promise<never>(() => {}));
  });

  // info 验证初始状态：agentId 为 null 时不应发起请求
  it('agentId 为 null 时不应发起请求', () => {
    const { result } = renderHook(() => useAgent(null));

    expect(result.current.agent).toBeNull();
    expect(result.current.isLoading).toBe(false);
    expect(mockRunFeature).not.toHaveBeenCalled();
    expect(mockRunSub).not.toHaveBeenCalled();
  });

  // info featureType 体系：走 FeatureAgentGetConfig 读取
  it('featureType agent 走 featureAgent 读取并归一化 permission_mode', async () => {
    const mockAgent: AgentConfig = {
      id: 'edge',
      name: '浏览器助手',
      configuration: {
        claude_permission_mode: 'acceptEdits',
      },
    };

    let resolvePromise!: (value: unknown) => void;
    mockRunFeature.mockReturnValue(
      new Promise((resolve) => { resolvePromise = resolve; }),
    );

    const { result } = renderHook(() => useAgent('edge'));

    await act(async () => {
      resolvePromise({ data: { success: true, agent: mockAgent } });
    });

    expect(result.current.agent?.id).toBe('edge');
    expect(result.current.agent?.configuration?.permission_mode).toBe(
      'acceptEdits',
    );
    expect(mockRunFeature).toHaveBeenCalledWith({ data: { agentId: 'edge' } });
    expect(mockRunSub).not.toHaveBeenCalled();
  });

  // info subagent 体系：走 SubagentList 过滤
  it('subagent 走 SubagentList 过滤并把顶层 permissionMode 映射到 configuration.permission_mode', async () => {
    let resolvePromise!: (value: unknown) => void;
    mockRunSub.mockReturnValue(
      new Promise((resolve) => { resolvePromise = resolve; }),
    );

    const { result } = renderHook(() => useAgent('custom:assistant'));

    await act(async () => {
      resolvePromise({
        data: {
          agents: [
            { id: 'custom:assistant', name: '助手', permissionMode: 'plan' },
            { id: 'custom:other', name: '其他', permissionMode: 'default' },
          ],
          builtinStates: {},
        },
      });
    });

    expect(result.current.agent?.id).toBe('custom:assistant');
    expect(result.current.agent?.configuration?.permission_mode).toBe('plan');
    expect(mockRunSub).toHaveBeenCalledWith();
    expect(mockRunFeature).not.toHaveBeenCalled();
  });

  // info 组件卸载时取消请求，不更新状态
  it('组件卸载时应取消请求，不更新状态', async () => {
    let resolvePromise!: (value: unknown) => void;
    mockRunSub.mockReturnValue(
      new Promise((resolve) => { resolvePromise = resolve; }),
    );

    const { result, unmount } = renderHook(() => useAgent('custom:x'));

    unmount();

    await act(async () => {
      resolvePromise({ data: { agents: [{ id: 'custom:x', permissionMode: 'plan' }] } });
    });

    expect(result.current.agent).toBeNull();
  });

  // info 接口返回错误时 agent 保持 null
  it('接口返回错误时 agent 保持 null', async () => {
    let resolvePromise!: (value: unknown) => void;
    mockRunSub.mockReturnValue(
      new Promise((resolve) => { resolvePromise = resolve; }),
    );

    const { result } = renderHook(() => useAgent('custom:x'));

    await act(async () => {
      resolvePromise({ data: { agents: [] } });
    });

    expect(result.current.agent).toBeNull();
  });
});
