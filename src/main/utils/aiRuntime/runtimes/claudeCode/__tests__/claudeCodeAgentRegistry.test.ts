/**
 * @jest-environment node
 */
// info claudeCodeAgentRegistry 单元测试
// info 验证 readClaudePermissionMode 与 getOrCreateClaudeCodeAgent 的注册表行为

// info Mock AgentDataService（避免依赖 SQLite）
const getAgentMock = jest.fn();
jest.mock('../../../../../data/services/AgentService', () => ({
  agentDataService: {
    getAgent: getAgentMock,
  },
}));

// info Mock ClaudeCodeAgent 构造函数（记录创建的实例）
const mockClaudeCodeAgentClass = jest.fn().mockImplementation(function (
  this: { id: string },
  id: string,
) {
  this.id = id;
});
jest.mock('../ClaudeCodeAgent', () => ({
  ClaudeCodeAgent: mockClaudeCodeAgentClass,
}));

// info 动态导入 registry（每轮 beforeEach 重置模块，清空模块级注册表状态）

describe('claudeCodeAgentRegistry', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.resetModules();
  });

  // info 重新加载模块，保证 agentRegistry 为空
  async function reloadRegistry() {
    const mod = await import('../claudeCodeAgentRegistry');
    return mod;
  }

  // info ============ readClaudePermissionMode ============

  describe('readClaudePermissionMode', () => {
    it('读取 agent 配置中的 claude_permission_mode 字段', async () => {
      getAgentMock.mockReturnValue({
        configuration: { claude_permission_mode: 'acceptEdits' },
      });
      const mod = await reloadRegistry();

      await expect(mod.readClaudePermissionMode('edge')).resolves.toBe(
        'acceptEdits',
      );
      expect(getAgentMock).toHaveBeenCalledWith('edge');
    });

    it('agent 不存在时降级到 default', async () => {
      getAgentMock.mockReturnValue(undefined);
      const mod = await reloadRegistry();

      await expect(mod.readClaudePermissionMode('edge')).resolves.toBe(
        'default',
      );
    });

    it('非法值降级到 default', async () => {
      getAgentMock.mockReturnValue({
        configuration: { claude_permission_mode: 'invalid' },
      });
      const mod = await reloadRegistry();

      await expect(mod.readClaudePermissionMode('edge')).resolves.toBe(
        'default',
      );
    });

    it('缺失字段时降级到 default', async () => {
      getAgentMock.mockReturnValue({ configuration: {} });
      const mod = await reloadRegistry();

      await expect(mod.readClaudePermissionMode('edge')).resolves.toBe(
        'default',
      );
    });
  });

  // info ============ getOrCreateClaudeCodeAgent ============

  describe('getOrCreateClaudeCodeAgent', () => {
    it('首次调用创建实例，sessionId 以 agentId 派生', async () => {
      const mod = await reloadRegistry();
      const agent = mod.getOrCreateClaudeCodeAgent('edge');

      expect(mockClaudeCodeAgentClass).toHaveBeenCalledTimes(1);
      expect(mockClaudeCodeAgentClass).toHaveBeenCalledWith('claude_code_edge');
      expect((agent as unknown as { id: string }).id).toBe('claude_code_edge');
    });

    it('再次调用复用同一实例（不重复创建）', async () => {
      const mod = await reloadRegistry();
      const first = mod.getOrCreateClaudeCodeAgent('edge');
      const second = mod.getOrCreateClaudeCodeAgent('edge');

      expect(mockClaudeCodeAgentClass).toHaveBeenCalledTimes(1);
      expect(second).toBe(first);
    });

    it('不同 agentId 各自维护独立实例', async () => {
      const mod = await reloadRegistry();
      const edge = mod.getOrCreateClaudeCodeAgent('edge');
      const terminal = mod.getOrCreateClaudeCodeAgent('terminal');

      expect(mockClaudeCodeAgentClass).toHaveBeenCalledTimes(2);
      expect(edge).not.toBe(terminal);
      expect((edge as unknown as { id: string }).id).toBe('claude_code_edge');
      expect((terminal as unknown as { id: string }).id).toBe('claude_code_terminal');
    });
  });

  // info ============ getClaudeCodeAgent ============

  describe('getClaudeCodeAgent', () => {
    it('已注册的 agentId 返回实例', async () => {
      const mod = await reloadRegistry();
      const agent = mod.getOrCreateClaudeCodeAgent('edge');

      expect(mod.getClaudeCodeAgent('edge')).toBe(agent);
    });

    it('未注册的 agentId 返回 undefined', async () => {
      const mod = await reloadRegistry();

      expect(mod.getClaudeCodeAgent('unknown')).toBeUndefined();
    });
  });
});
