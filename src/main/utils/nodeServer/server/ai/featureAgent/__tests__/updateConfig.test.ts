/**
 * @jest-environment node
 */
// info updateConfig handler 单元测试
// info 验证配置 upsert（浅合并）、权限子模式热更新（reconcile）与会话通知

// info Mock AgentDataService（避免依赖 SQLite）
const getAgentMock = jest.fn();
const updateAgentMock = jest.fn();
const createAgentMock = jest.fn();
jest.mock('../../../../../../data/services/AgentService', () => ({
  agentDataService: {
    getAgent: getAgentMock,
    updateAgent: updateAgentMock,
    createAgent: createAgentMock,
  },
}));

// info Mock AgentSessionRuntimeService（验证通知调用）
const notifyAgentUpdatedByAgentIdMock = jest.fn().mockResolvedValue(undefined);
jest.mock('../../../../../aiRuntime/agentSession/AgentSessionRuntimeService', () => ({
  getAgentSessionRuntimeService: () => ({
    notifyAgentUpdatedByAgentId: notifyAgentUpdatedByAgentIdMock,
  }),
}));

// info Mock claudeCodeAgentRegistry.getClaudeCodeAgent（验证 reconcile 触发）
const getClaudeCodeAgentMock = jest.fn();
jest.mock('../../../../../aiRuntime/runtimes/claudeCode/claudeCodeAgentRegistry', () => ({
  getClaudeCodeAgent: getClaudeCodeAgentMock,
}));

import updateConfigHandler from '../updateConfig';

// info 构造 handler 需要的 requestBody 结构
function buildRequest<T>(body: T): never {
  return { requestBody: { body } } as unknown as never;
}

// info 等待 microtask 队列清空（handler 中的 void Promise 需要 tick 才能完成）
function flushMicrotasks(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

describe('featureAgent/updateConfig handler', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    getClaudeCodeAgentMock.mockReturnValue(undefined);
  });

  // info ============ 配置持久化 ============

  it('记录存在时浅合并更新 configuration（claude_permission_mode）', async () => {
    getAgentMock.mockReturnValue({
      configuration: { permissionMode: 'plan' },
    });

    await updateConfigHandler(
      buildRequest({
        agentId: 'edge',
        config: { claudePermissionMode: 'acceptEdits' },
      }),
    );

    expect(updateAgentMock).toHaveBeenCalledWith('edge', {
      configuration: {
        permissionMode: 'plan',
        claude_permission_mode: 'acceptEdits',
      },
    });
    expect(createAgentMock).not.toHaveBeenCalled();
  });

  it('记录不存在时按 featureType 创建 Agent（携带 id）', async () => {
    getAgentMock.mockReturnValue(undefined);

    await updateConfigHandler(
      buildRequest({
        agentId: 'terminal',
        config: { claudePermissionMode: 'bypassPermissions' },
      }),
    );

    expect(createAgentMock).toHaveBeenCalledWith({
      id: 'terminal',
      name: 'terminal',
      configuration: { claude_permission_mode: 'bypassPermissions' },
    });
    expect(updateAgentMock).not.toHaveBeenCalled();
  });

  it('非法 claudePermissionMode 降级到 default 后持久化', async () => {
    getAgentMock.mockReturnValue({ configuration: {} });

    await updateConfigHandler(
      buildRequest({ agentId: 'edge', config: { claudePermissionMode: 'invalid' } }),
    );

    expect(updateAgentMock).toHaveBeenCalledWith('edge', {
      configuration: { claude_permission_mode: 'default' },
    });
  });

  it('仅传外层 permissionMode 时不写入 claude_permission_mode', async () => {
    getAgentMock.mockReturnValue({ configuration: {} });

    await updateConfigHandler(
      buildRequest({ agentId: 'edge', config: { permissionMode: 'plan' } }),
    );

    expect(updateAgentMock).toHaveBeenCalledWith('edge', {
      configuration: { permissionMode: 'plan' },
    });
    expect(updateAgentMock.mock.calls[0][1].configuration.claude_permission_mode).toBeUndefined();
  });

  // info ============ 热更新（reconcile） ============

  it('存在活跃 agent 且 claudePermissionMode 变更时触发 reconcile', async () => {
    getAgentMock.mockReturnValue({ configuration: {} });
    const reconcileMock = jest.fn().mockResolvedValue(undefined);
    getClaudeCodeAgentMock.mockReturnValue({ reconcile: reconcileMock });

    await updateConfigHandler(
      buildRequest({
        agentId: 'edge',
        config: { claudePermissionMode: 'auto' },
      }),
    );

    expect(reconcileMock).toHaveBeenCalledWith('auto');
  });

  it('无活跃 agent 时不触发 reconcile，但配置仍持久化', async () => {
    getAgentMock.mockReturnValue({ configuration: {} });
    getClaudeCodeAgentMock.mockReturnValue(undefined);

    await updateConfigHandler(
      buildRequest({
        agentId: 'edge',
        config: { claudePermissionMode: 'acceptEdits' },
      }),
    );

    expect(updateAgentMock).toHaveBeenCalled();
  });

  it('reconcile 失败不影响 handler 返回', async () => {
    getAgentMock.mockReturnValue({ configuration: {} });
    getClaudeCodeAgentMock.mockReturnValue({
      reconcile: jest.fn().mockRejectedValue(new Error('连接断开')),
    });

    const result = await updateConfigHandler(
      buildRequest({
        agentId: 'edge',
        config: { claudePermissionMode: 'plan' },
      }),
    );

    expect(result).toEqual({ success: true });
  });

  // info ============ 会话通知 ============

  it('始终通知 AgentSessionRuntimeService（异步失败不影响返回）', async () => {
    getAgentMock.mockReturnValue({ configuration: {} });

    await updateConfigHandler(
      buildRequest({
        agentId: 'edge',
        config: { claudePermissionMode: 'acceptEdits' },
      }),
    );

    await flushMicrotasks();
    expect(notifyAgentUpdatedByAgentIdMock).toHaveBeenCalledWith(
      'edge',
      expect.objectContaining({ permissionMode: 'acceptEdits' }),
    );
  });
});
