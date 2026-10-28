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
    mockSaveCustomAgents.mockResolvedValue(undefined);
    mockSaveBuiltinDisabled.mockResolvedValue(undefined);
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

  // ─── 列表 / 创建 / 更新 / 删除 ───

  describe('listAll', () => {
    it('预置在前、自定义在后返回全部配置', async () => {
      mockLoadCustomAgents.mockResolvedValue([buildCustomAgent('custom:first')]);
      const registry = createRegistry();
      await registry.load();
      const agents = registry.listAll();
      expect(agents.map((a: { id: string }) => a.id)).toEqual([
        'builtin:search',
        'builtin:general_purpose_task',
        'custom:first',
      ]);
    });
  });

  describe('getBuiltinStates', () => {
    it('禁用集合命中时对应预置状态为 false', async () => {
      mockLoadBuiltinDisabled.mockResolvedValue(new Set(['builtin:search']));
      const registry = createRegistry();
      await registry.load();
      expect(registry.getBuiltinStates()).toEqual({
        'builtin:search': false,
        'builtin:general_purpose_task': true,
      });
    });
  });

  describe('create', () => {
    it('创建自定义 Agent 并持久化', async () => {
      const registry = createRegistry();
      const created = await registry.create({
        name: '新代理',
        slug: 'new-agent',
        systemPrompt: '新提示词',
        whenToCall: '新场景',
        modelRef: 'openai/gpt-4o',
      });

      expect(created.id).toBe('custom:new-agent');
      expect(created.source).toBe('custom');
      expect(created.modelRef).toBe('openai/gpt-4o');
      expect(created.callableAsSubagent).toBe(true);
      expect(registry.getById('custom:new-agent')).toEqual(created);
      expect(mockSaveCustomAgents).toHaveBeenCalledWith([created]);
    });

    it('英文标识重复时拒绝创建', async () => {
      mockLoadCustomAgents.mockResolvedValue([buildCustomAgent('custom:search')]);
      const registry = createRegistry();
      await expect(
        registry.create({
          name: '重复代理',
          slug: 'search',
          systemPrompt: '提示词',
          whenToCall: '场景',
        }),
      ).rejects.toThrow('英文标识已存在');
    });

    it('名称或提示词为空时拒绝创建', async () => {
      const registry = createRegistry();
      await expect(
        registry.create({
          name: ' ',
          slug: 'blank-name',
          systemPrompt: '提示词',
          whenToCall: '场景',
        }),
      ).rejects.toThrow('名称不能为空');
      await expect(
        registry.create({
          name: '空提示词',
          slug: 'blank-prompt',
          systemPrompt: '',
          whenToCall: '场景',
        }),
      ).rejects.toThrow('系统提示词不能为空');
    });
  });

  describe('update', () => {
    it('更新自定义 Agent 的字段并保留不可变字段', async () => {
      mockLoadCustomAgents.mockResolvedValue([buildCustomAgent('custom:edit-me')]);
      const registry = createRegistry();
      const updated = await registry.update({
        agentId: 'custom:edit-me',
        patch: { name: '改名后', disabledTools: ['writeFile'] },
      });

      expect(updated.id).toBe('custom:edit-me');
      expect(updated.source).toBe('custom');
      expect(updated.name).toBe('改名后');
      expect(updated.disabledTools).toEqual(['writeFile']);
      expect(updated.createdAt).toBe(100);
      expect(updated.updatedAt).not.toBe(100);
      expect(mockSaveCustomAgents).toHaveBeenCalledWith([updated]);
    });

    it('更新不存在的 Agent 时抛错', async () => {
      const registry = createRegistry();
      await expect(
        registry.update({ agentId: 'custom:missing', patch: { name: 'x' } }),
      ).rejects.toThrow('子智能体不存在');
    });
  });

  describe('deleteCustom', () => {
    it('删除自定义 Agent 并持久化剩余列表', async () => {
      mockLoadCustomAgents.mockResolvedValue([
        buildCustomAgent('custom:keep'),
        buildCustomAgent('custom:remove'),
      ]);
      const registry = createRegistry();
      await registry.deleteCustom('custom:remove');

      expect(registry.getById('custom:remove')).toBeNull();
      expect(registry.getById('custom:keep')).not.toBeNull();
      expect(mockSaveCustomAgents).toHaveBeenCalledWith([
        expect.objectContaining({ id: 'custom:keep' }),
      ]);
    });

    it('删除不存在的 Agent 时抛错', async () => {
      const registry = createRegistry();
      await expect(registry.deleteCustom('custom:missing')).rejects.toThrow(
        '子智能体不存在',
      );
    });
  });

  describe('toggleBuiltin', () => {
    it('禁用预置 Agent 后状态与可调用清单同步变化', async () => {
      const registry = createRegistry();
      await registry.toggleBuiltin('builtin:search', false);

      expect(registry.getBuiltinStates()['builtin:search']).toBe(false);
      expect(registry.canCall('builtin:search')).toBe(false);
      expect(mockSaveBuiltinDisabled).toHaveBeenCalledWith(
        new Set(['builtin:search']),
      );
    });

    it('启用不存在的预置 Agent 时抛错', async () => {
      const registry = createRegistry();
      await expect(
        registry.toggleBuiltin('builtin:missing', true),
      ).rejects.toThrow('预置子智能体不存在');
    });
  });
});

// info 构造自定义 Agent 配置（测试用）
function buildCustomAgent(id: string) {
  return {
    id,
    name: id,
    source: 'custom' as const,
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
    createdAt: 100,
    updatedAt: 100,
  };
}