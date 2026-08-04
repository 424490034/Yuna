// info useAgent 测试
// info 验证 Agent 配置读取 hook 的行为

import { act, renderHook } from '@testing-library/react';
import { useAgent, type AgentConfig } from '../useAgent';

// info 模拟 useRequest 返回值
const mockRun = jest.fn();
const mockUseRequest = jest.fn();

jest.mock('../../../../../../../../hooks/useRequest', () => ({
  useRequest: (...args: unknown[]) => mockUseRequest(...args),
}));

describe('useAgent', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // info 使用永不 resolved 的 promise 避免 useEffect 的 setState 触发 act 警告
    mockRun.mockReturnValue(new Promise<never>(() => {}));
    mockUseRequest.mockReturnValue([{ loading: false }, mockRun]);
  });

  // info 验证初始状态：agentId 为 null 时不应发起请求
  it('agentId 为 null 时不应发起请求', () => {
    const { result } = renderHook(() => useAgent(null));

    expect(result.current.agent).toBeNull();
    expect(result.current.isLoading).toBe(false);
    expect(mockRun).not.toHaveBeenCalled();
  });

  // info 验证加载中状态
  it('加载中时返回 isLoading=true', () => {
    mockUseRequest.mockReturnValue([{ loading: true }, mockRun]);

    const { result } = renderHook(() => useAgent('agent-1'));

    expect(result.current.isLoading).toBe(true);
    expect(result.current.agent).toBeNull();
  });

  // info 验证数据加载后更新 Agent 配置
  it('数据加载后应更新 Agent 配置', async () => {
    const mockAgent: AgentConfig = {
      id: 'agent-1',
      name: 'Test Agent',
      configuration: {
        permission_mode: 'default',
      },
    };

    let resolvePromise!: (value: unknown) => void;
    mockRun.mockReturnValue(new Promise((resolve) => { resolvePromise = resolve; }));
    mockUseRequest.mockReturnValue([{ loading: true }, mockRun]);

    const { result } = renderHook(() => useAgent('agent-1'));

    await act(async () => {
      resolvePromise({ data: { success: true, agent: mockAgent } });
    });

    expect(result.current.agent).not.toBeNull();
    expect(result.current.agent?.id).toBe('agent-1');
    expect(result.current.agent?.name).toBe('Test Agent');
    expect(result.current.agent?.configuration?.permission_mode).toBe('default');
  });

  // info 验证组件卸载时取消请求，不更新状态
  it('组件卸载时应取消请求，不更新状态', async () => {
    let resolvePromise!: (value: unknown) => void;
    mockRun.mockReturnValue(new Promise((resolve) => { resolvePromise = resolve; }));
    mockUseRequest.mockReturnValue([{ loading: true }, mockRun]);

    const { result, unmount } = renderHook(() => useAgent('agent-1'));

    // info 卸载组件
    unmount();

    // info 模拟请求完成
    await act(async () => {
      resolvePromise({ data: { success: true, agent: { id: 'agent-1', name: 'Test Agent' } } });
    });

    // info 验证状态未被更新（组件已卸载）
    expect(result.current.agent).toBeNull();
  });

  // info 验证 agentId 变化时重新发起请求
  it('agentId 变化时应重新发起请求', async () => {
    mockRun.mockResolvedValue({ data: { success: true, agent: { id: 'agent-1', name: 'Agent 1' } } });
    mockUseRequest.mockReturnValue([{ loading: false }, mockRun]);

    const { result, rerender } = renderHook(
      (props: { agentId: string | null }) => useAgent(props.agentId),
      { initialProps: { agentId: 'agent-1' } },
    );

    // info 等待第一次请求完成
    await act(async () => {});
    expect(result.current.agent?.id).toBe('agent-1');

    // info 切换 agentId
    mockRun.mockResolvedValue({ data: { success: true, agent: { id: 'agent-2', name: 'Agent 2' } } });
    rerender({ agentId: 'agent-2' });

    await act(async () => {});
    expect(result.current.agent?.id).toBe('agent-2');
  });

  // info 验证接口返回错误时 agent 保持 null
  it('接口返回错误时 agent 保持 null', async () => {
    let resolvePromise!: (value: unknown) => void;
    mockRun.mockReturnValue(new Promise((resolve) => { resolvePromise = resolve; }));
    mockUseRequest.mockReturnValue([{ loading: true }, mockRun]);

    const { result } = renderHook(() => useAgent('agent-1'));

    await act(async () => {
      resolvePromise({ data: { success: false, error: 'Not found' } });
    });

    // info 没有 agent 字段，不更新状态
    expect(result.current.agent).toBeNull();
  });
});