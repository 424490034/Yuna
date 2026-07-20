/**
 * @jest-environment node
 */
// info SubagentRegistry 测试 — 验证 resolveCallableSubagents / canCall 逻辑

const mockGetMergedConfig = jest.fn();
const mockLoadOverrides = jest.fn();
const mockLoadCustomAgents = jest.fn();
const mockSaveCustomAgents = jest.fn();
const mockLoadBuiltinDisabled = jest.fn();
const mockSaveBuiltinDisabled = jest.fn();

jest.mock('../builtinRegistry', () => ({
  BUILTIN_SUBAGENTS: [
    {
      id: 'builtin:search',
      name: '搜索代理',
      source: 'builtin',
      avatar: '🔍',
      systemPrompt: '搜索提示词',
      whenToCall: '搜索场景',
      modelRef: null,
      permissionMode: 'default',
      callableAsSubagent: true,
      apiCallable: false,
      heartbeatEnabled: false,
      disabledTools: [],
      mcps: [],
    },
    {
      id: 'builtin:general_purpose_task',
      name: '通用任务代理',
      source: 'builtin',
      avatar: '⚙️',
      systemPrompt: '通用提示词',
      whenToCall: '通用场景',
      modelRef: null,
      permissionMode: 'default',
      callableAsSubagent: true,
      apiCallable: false,
      heartbeatEnabled: false,
      disabledTools: [],
      mcps: [],
    },
  ],
}));

jest.mock('../builtinOverride', () => ({
  getMergedConfig: mockGetMergedConfig,
  loadOverrides: mockLoadOverrides,
}));

jest.mock('../subagentPersistence', () => ({
  loadCustomAgents: mockLoadCustomAgents,
  saveCustomAgents: mockSaveCustomAgents,
  loadBuiltinDisabled: mockLoadBuiltinDisabled,
  saveBuiltinDisabled: mockSaveBuiltinDisabled,
}));

jest.mock('../../../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

describe('SubagentRegistry', () => {
  beforeEach(() => {
    jest.resetModules();
    mockGetMergedConfig.mockReset();
    mockLoadOverrides.mockReset();
    mockLoadCustomAgents.mockReset();
    mockSaveCustomAgents.mockReset();
    mockLoadBuiltinDisabled.mockReset();
    mockSaveBuiltinDisabled.mockReset();

    // 默认 mock：load 相关返回空
    mockLoadOverrides.mockResolvedValue(undefined);
    mockLoadCustomAgents.mockResolvedValue([]);
    mockLoadBuiltinDisabled.mockResolvedValue(new Set<string>());
    // getMergedConfig 默认返回 null（走 builtin 兜底）
    mockGetMergedConfig.mockReturnValue(null);
  });

  afterAll(() => {
    jest.restoreAllMocks();
  });

  function createRegistry() {
    const { SubagentRegistry } = jest.requireActual('../SubagentRegistry');
    return new SubagentRegistry();
  }

  // ─── resolveCallableSubagents ───

  describe('resolveCallableSubagents', () => {
    it('无自定义 Agent 时仅返回可调用的内置 Agent', async () => {
      const registry = createRegistry();
      await registry.load();
      const result = registry.resolveCallableSubagents();
      expect(result).toHaveLength(2);
      expect(result[0].id).toBe('builtin:search');
      expect(result[1].id).toBe('builtin:general_purpose_task');
    });

    it('禁用内置 Agent 后不会出现在结果中', async () => {
      mockLoadBuiltinDisabled.mockResolvedValue(new Set(['builtin:search']));
      const registry = createRegistry();
      await registry.load();
      const result = registry.resolveCallableSubagents();
      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('builtin:general_purpose_task');
    });

    it('内置 Agent callableAsSubagent=false 时不会出现在结果中', async () => {
      // getMergedConfig 返回覆盖了 callableAsSubagent=false 的配置
      mockGetMergedConfig.mockImplementation((id: string) => {
        if (id === 'builtin:search') {
          return {
            ...jest.requireActual('../builtinRegistry').BUILTIN_SUBAGENTS[0],
            callableAsSubagent: false,
          };
        }
        return null;
      });
      const registry = createRegistry();
      await registry.load();
      const result = registry.resolveCallableSubagents();
      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('builtin:general_purpose_task');
    });

    it('自定义 Agent callableAsSubagent=true 时出现在结果中', async () => {
      mockLoadCustomAgents.mockResolvedValue([
        {
          id: 'custom:my-agent',
          name: 'My Agent',
          source: 'custom',
          avatar: '🤖',
          systemPrompt: '自定义提示词',
          whenToCall: '自定义场景',
          modelRef: null,
          permissionMode: 'default',
          callableAsSubagent: true,
          apiCallable: false,
          heartbeatEnabled: false,
          disabledTools: [],
          mcps: [],
        },
      ]);
      const registry = createRegistry();
      await registry.load();
      const result = registry.resolveCallableSubagents();
      expect(result).toHaveLength(3);
      expect(result[2].id).toBe('custom:my-agent');
    });

    it('自定义 Agent callableAsSubagent=false 时不会出现在结果中', async () => {
      mockLoadCustomAgents.mockResolvedValue([
        {
          id: 'custom:my-agent',
          name: 'My Agent',
          source: 'custom',
          avatar: '🤖',
          systemPrompt: '自定义提示词',
          whenToCall: '自定义场景',
          modelRef: null,
          permissionMode: 'default',
          callableAsSubagent: false,
          apiCallable: false,
          heartbeatEnabled: false,
          disabledTools: [],
          mcps: [],
        },
      ]);
      const registry = createRegistry();
      await registry.load();
      const result = registry.resolveCallableSubagents();
      expect(result).toHaveLength(2);
      expect(result.find((a: { id: string }) => a.id === 'custom:my-agent')).toBeUndefined();
    });
  });

  // ─── canCall ───

  describe('canCall', () => {
    it('不存在的 Agent 返回 false', async () => {
      const registry = createRegistry();
      await registry.load();
      expect(registry.canCall('builtin:nonexistent')).toBe(false);
    });

    it('启用的内置 Agent 返回 true', async () => {
      const registry = createRegistry();
      await registry.load();
      expect(registry.canCall('builtin:search')).toBe(true);
    });

    it('禁用的内置 Agent 返回 false', async () => {
      mockLoadBuiltinDisabled.mockResolvedValue(new Set(['builtin:search']));
      const registry = createRegistry();
      await registry.load();
      expect(registry.canCall('builtin:search')).toBe(false);
    });

    it('内置 Agent 被覆盖为 callableAsSubagent=false 时返回 false', async () => {
      mockGetMergedConfig.mockImplementation((id: string) => {
        if (id === 'builtin:search') {
          return {
            ...jest.requireActual('../builtinRegistry').BUILTIN_SUBAGENTS[0],
            callableAsSubagent: false,
          };
        }
        return null;
      });
      const registry = createRegistry();
      await registry.load();
      expect(registry.canCall('builtin:search')).toBe(false);
    });

    it('自定义 Agent callableAsSubagent=true 返回 true', async () => {
      mockLoadCustomAgents.mockResolvedValue([
        {
          id: 'custom:my-agent',
          name: 'My Agent',
          source: 'custom',
          avatar: '🤖',
          systemPrompt: '自定义提示词',
          whenToCall: '自定义场景',
          modelRef: null,
          permissionMode: 'default',
          callableAsSubagent: true,
          apiCallable: false,
          heartbeatEnabled: false,
          disabledTools: [],
          mcps: [],
        },
      ]);
      const registry = createRegistry();
      await registry.load();
      expect(registry.canCall('custom:my-agent')).toBe(true);
    });

    it('自定义 Agent callableAsSubagent=false 返回 false', async () => {
      mockLoadCustomAgents.mockResolvedValue([
        {
          id: 'custom:my-agent',
          name: 'My Agent',
          source: 'custom',
          avatar: '🤖',
          systemPrompt: '自定义提示词',
          whenToCall: '自定义场景',
          modelRef: null,
          permissionMode: 'default',
          callableAsSubagent: false,
          apiCallable: false,
          heartbeatEnabled: false,
          disabledTools: [],
          mcps: [],
        },
      ]);
      const registry = createRegistry();
      await registry.load();
      expect(registry.canCall('custom:my-agent')).toBe(false);
    });
  });
});