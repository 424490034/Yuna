// info 智能体轮次配置核心测试：按 agentId 解析提示词/模型/工具/MCP/权限/环境变量约束

// info yuna 设置存储读桩（settings.agent.subagents 唯一数据源）
const mockSettingsGet = jest.fn();

jest.mock('../ideYunaSettingsStore', () => ({
  getIdeYunaSettingsStore: () => ({ get: mockSettingsGet }),
}));

import {
  applyIdeAgentPermissionOverlay,
  applyIdeAgentToolPolicy,
  buildIdeAgentPromptSection,
  loadIdeAgentTurnProfile,
  normalizeIdeAgentTurnProfile,
  resolveIdeAgentEnvVars,
  resolveIdeAgentModelId,
  resolveIdeAgentSmallModelId,
  resolveIdeAgentTurnMaxSteps,
} from '../ideAgentProfileCore';

describe('normalizeIdeAgentTurnProfile', () => {
  it('归一化提示词/模型/禁用工具/MCP（去空白、去重、丢弃非字符串）', () => {
    expect(
      normalizeIdeAgentTurnProfile('custom:reviewer', {
        name: ' 代码审查员 ',
        systemPrompt: ' 只做审查 ',
        modelRef: ' model-a ',
        disabledTools: ['write', ' write ', '', 1],
        mcps: ['git', 'git', null],
      }),
    ).toEqual({
      agentId: 'custom:reviewer',
      name: '代码审查员',
      systemPrompt: '只做审查',
      modelRef: 'model-a',
      planModelRef: null,
      smallModelRef: null,
      permissionMode: 'default',
      envVars: {},
      maxTurns: null,
      disabledTools: ['write'],
      mcps: ['git'],
    });
  });

  it('归一化 tools 白名单（数组/逗号串兼容）', () => {
    expect(
      normalizeIdeAgentTurnProfile('x', { tools: ['read_file', ' read_file ', 'grep'] }),
    ).toMatchObject({ tools: ['read_file', 'grep'] });
    expect(normalizeIdeAgentTurnProfile('x', { tools: 'read_file, grep,grep' })).toMatchObject({
      tools: ['read_file', 'grep'],
    });
  });

  it('归一化权限/规划模型/小模型/环境变量/最大轮次', () => {
    expect(
      normalizeIdeAgentTurnProfile('custom:full', {
        planModelRef: ' plan-m ',
        smallModelRef: ' small-m ',
        permissionMode: 'acceptEdits',
        envVars: { FOO: '1', 'BAD KEY': 'x', NUM: 2 },
        maxTurns: 12.9,
      }),
    ).toMatchObject({
      planModelRef: 'plan-m',
      smallModelRef: 'small-m',
      permissionMode: 'acceptEdits',
      envVars: { FOO: '1' },
      maxTurns: 12,
    });
  });

  it('空配置字段按缺省值处理', () => {
    expect(normalizeIdeAgentTurnProfile('builtin:search', { name: '' })).toEqual({
      agentId: 'builtin:search',
      name: 'builtin:search',
      systemPrompt: '',
      modelRef: null,
      planModelRef: null,
      smallModelRef: null,
      permissionMode: 'default',
      envVars: {},
      maxTurns: null,
      disabledTools: [],
      mcps: [],
    });
    expect(normalizeIdeAgentTurnProfile('x', null)).toBeNull();
    expect(normalizeIdeAgentTurnProfile('x', 'bad')).toBeNull();
  });

  it('非法权限模式与非法最大轮次回退更严缺省', () => {
    expect(
      normalizeIdeAgentTurnProfile('x', { permissionMode: 'AUTO', maxTurns: -3 }),
    ).toMatchObject({ permissionMode: 'default', maxTurns: null });
  });
});

describe('loadIdeAgentTurnProfile', () => {
  beforeEach(() => {
    mockSettingsGet.mockReset();
  });

  it('按 agentId 读取 yuna settings.agent.subagents 配置（含扩展 runtime 字段）', async () => {
    mockSettingsGet.mockReturnValue({
      agent: {
        subagents: [
          {
            id: 'custom:reviewer',
            name: '审查员',
            description: '代码审查',
            instructions: '严格审查',
            model: 'model-b',
            tools: ['read_file', 'grep'],
            runtime: {
              slug: 'reviewer',
              whenToCall: '需要审查代码时',
              permissionMode: 'plan',
              planModelRef: 'plan-m',
              smallModelRef: 'small-m',
              envVars: { FOO: '1' },
              maxTurns: 5,
              disabledTools: ['write'],
              mcps: ['git'],
            },
          },
        ],
      },
    });

    await expect(loadIdeAgentTurnProfile(' custom:reviewer ')).resolves.toEqual({
      agentId: 'custom:reviewer',
      name: '审查员',
      systemPrompt: '严格审查',
      modelRef: 'model-b',
      planModelRef: 'plan-m',
      smallModelRef: 'small-m',
      permissionMode: 'plan',
      envVars: { FOO: '1' },
      maxTurns: 5,
      disabledTools: ['write'],
      mcps: ['git'],
      tools: ['read_file', 'grep'],
    });
    expect(mockSettingsGet).toHaveBeenCalled();
  });

  it('支持 runtime.slug 匹配（表单英文标识）', async () => {
    mockSettingsGet.mockReturnValue({
      agent: {
        subagents: [
          {
            id: 'custom:code-reviewer',
            name: '代码审查员',
            instructions: '审查',
            runtime: { slug: 'reviewer' },
          },
        ],
      },
    });
    await expect(loadIdeAgentTurnProfile('reviewer')).resolves.toMatchObject({
      agentId: 'reviewer',
      name: '代码审查员',
      systemPrompt: '审查',
    });
  });

  it('缺省或未知 agentId 回退默认行为', async () => {
    await expect(loadIdeAgentTurnProfile(undefined)).resolves.toBeNull();
    await expect(loadIdeAgentTurnProfile('   ')).resolves.toBeNull();

    mockSettingsGet.mockReturnValue({ agent: { subagents: [] } });
    await expect(loadIdeAgentTurnProfile('custom:missing')).resolves.toBeNull();
  });
});

describe('buildIdeAgentPromptSection', () => {
  it('包含智能体名称与专属提示词', () => {
    const section = buildIdeAgentPromptSection({
      agentId: 'custom:reviewer',
      name: '审查员',
      systemPrompt: '只审查不改代码',
      modelRef: null,
      planModelRef: null,
      smallModelRef: null,
      permissionMode: 'default',
      envVars: {},
      maxTurns: null,
      disabledTools: [],
      mcps: [],
    });
    expect(section).toContain('审查员');
    expect(section).toContain('只审查不改代码');
  });

  it('无提示词时不注入', () => {
    expect(
      buildIdeAgentPromptSection({
        agentId: 'custom:empty',
        name: '空',
        systemPrompt: '   ',
        modelRef: null,
        planModelRef: null,
        smallModelRef: null,
        permissionMode: 'default',
        envVars: {},
        maxTurns: null,
        disabledTools: [],
        mcps: [],
      }),
    ).toBeNull();
  });
});

describe('applyIdeAgentToolPolicy', () => {
  it('按禁用名单精确剔除工具', () => {
    const tools: Record<string, unknown> = { read: 1, write: 2, grep: 3 };
    applyIdeAgentToolPolicy(tools, {
      disabledTools: ['write'],
      mcps: [],
      permissionMode: 'default',
    });
    expect(tools).toEqual({ read: 1, grep: 3 });
  });

  it('tools 允许清单仅保留声明工具（含能力别名），空数组=无工具、缺省=不限制', () => {
    const tools: Record<string, unknown> = { read: 1, write: 2, grep: 3, run_command: 4 };
    applyIdeAgentToolPolicy(tools, {
      tools: ['read', 'executeCommand'],
      disabledTools: [],
      mcps: [],
      permissionMode: 'default',
    });
    expect(tools).toEqual({ read: 1, run_command: 4 });

    const noTools: Record<string, unknown> = { read: 1, write: 2 };
    applyIdeAgentToolPolicy(noTools, {
      tools: [],
      disabledTools: [],
      mcps: [],
      permissionMode: 'default',
    });
    expect(noTools).toEqual({});

    const unrestricted: Record<string, unknown> = { read: 1, write: 2 };
    applyIdeAgentToolPolicy(unrestricted, {
      disabledTools: [],
      mcps: [],
      permissionMode: 'default',
    });
    expect(unrestricted).toEqual({ read: 1, write: 2 });
  });

  it('表单能力名按别名覆盖 IDE 实际工具（命令/目录）', () => {
    const tools: Record<string, unknown> = {
      run_command: 1,
      bash: 2,
      terminal: 3,
      list_dir: 4,
      read: 5,
    };
    applyIdeAgentToolPolicy(tools, {
      disabledTools: ['executeCommand', 'listDirectory'],
      mcps: [],
      permissionMode: 'default',
    });
    expect(tools).toEqual({ read: 5 });
  });

  it('MCP 白名单仅保留指定服务器，并移除发现/资源读取入口', () => {
    const tools: Record<string, unknown> = {
      read: 1,
      tool_search: 2,
      list_mcp_resources: 3,
      read_mcp_resource: 4,
      'mcp__git__status': 5,
      'mcp__jira__issue': 6,
    };
    applyIdeAgentToolPolicy(tools, {
      disabledTools: [],
      mcps: ['git'],
      permissionMode: 'default',
    });
    expect(tools).toEqual({ read: 1, 'mcp__git__status': 5 });
  });

  it('MCP 白名单为空时不做限制', () => {
    const tools: Record<string, unknown> = {
      tool_search: 1,
      list_mcp_resources: 2,
      read_mcp_resource: 3,
      'mcp__git__status': 4,
    };
    applyIdeAgentToolPolicy(tools, {
      disabledTools: [],
      mcps: [],
      permissionMode: 'default',
    });
    expect(tools).toEqual({
      tool_search: 1,
      list_mcp_resources: 2,
      read_mcp_resource: 3,
      'mcp__git__status': 4,
    });
  });

  it('plan 权限收敛为只读：写类与 MCP 工具全部移除', () => {
    const tools: Record<string, unknown> = {
      read_file: 1,
      run_command: 2,
      write_file: 3,
      edit_file: 4,
      tool_search: 5,
      'mcp__git__status': 6,
    };
    applyIdeAgentToolPolicy(tools, {
      disabledTools: [],
      mcps: ['git'],
      permissionMode: 'plan',
    });
    expect(tools).toEqual({ read_file: 1 });
  });
});

describe('resolveIdeAgentEnvVars', () => {
  it('过滤危险键与内部前缀，保留业务变量', () => {
    expect(
      resolveIdeAgentEnvVars({
        envVars: {
          FOO: 'bar',
          PATH: '/evil',
          NODE_OPTIONS: '--require x',
          YUNA_BASH_PATH: '/evil',
          LD_PRELOAD: 'x.so',
          'BAD-KEY': 'v',
        },
      }),
    ).toEqual({ FOO: 'bar' });
  });

  it('缺失配置时零注入，超长值截断', () => {
    expect(resolveIdeAgentEnvVars(null)).toEqual({});
    const long = 'x'.repeat(5000);
    const result = resolveIdeAgentEnvVars({ envVars: { LONG: long } });
    expect(result.LONG).toHaveLength(4096);
  });
});

describe('resolveIdeAgentTurnMaxSteps', () => {
  const base = {
    agentId: 'a',
    name: 'A',
    systemPrompt: '',
    modelRef: null,
    planModelRef: null,
    smallModelRef: null,
    permissionMode: 'default' as const,
    envVars: {},
    disabledTools: [],
    mcps: [],
  };

  it('maxTurns 只收紧设置域上限', () => {
    expect(resolveIdeAgentTurnMaxSteps(50, { ...base, maxTurns: 8 })).toBe(8);
    expect(resolveIdeAgentTurnMaxSteps(5, { ...base, maxTurns: 8 })).toBe(5);
  });

  it('未配置 maxTurns 时保持设置域上限', () => {
    expect(resolveIdeAgentTurnMaxSteps(50, null)).toBe(50);
    expect(resolveIdeAgentTurnMaxSteps(Number.POSITIVE_INFINITY, { ...base, maxTurns: 8 })).toBe(8);
  });
});

describe('applyIdeAgentPermissionOverlay', () => {
  const baseline = {
    confirmWrites: false,
    shellPermissionMode: 'always' as const,
    shouldAvoidPermissionPrompts: true,
  };
  const profile = {
    agentId: 'a',
    name: 'A',
    systemPrompt: '',
    modelRef: null,
    planModelRef: null,
    smallModelRef: null,
    permissionMode: 'plan' as const,
    envVars: {},
    maxTurns: null,
    disabledTools: [],
    mcps: [],
  };

  it('plan 权限强制逐次确认（更严）', () => {
    expect(applyIdeAgentPermissionOverlay(baseline, profile)).toEqual({
      confirmWrites: true,
      shellPermissionMode: 'ask_every_time',
      shouldAvoidPermissionPrompts: false,
    });
  });

  it('其余权限模式与缺省均不改写用户设置（不放宽也不额外收紧）', () => {
    expect(applyIdeAgentPermissionOverlay(baseline, { ...profile, permissionMode: 'default' })).toBe(
      baseline,
    );
    expect(applyIdeAgentPermissionOverlay(baseline, null)).toBe(baseline);
  });
});

describe('resolveIdeAgentModelId', () => {
  const profile = {
    agentId: 'custom:a',
    name: 'A',
    systemPrompt: '',
    modelRef: 'model-agent',
    planModelRef: 'model-plan',
    smallModelRef: 'model-small',
    permissionMode: 'default' as const,
    envVars: {},
    maxTurns: null,
    disabledTools: [],
    mcps: [],
  };

  it('智能体固定模型优先于面板当前模型', () => {
    expect(resolveIdeAgentModelId(' model-user ', profile)).toBe('model-agent');
  });

  it('plan 场景优先规划模型，缺失回退常规模型', () => {
    expect(resolveIdeAgentModelId('model-user', profile, 'plan')).toBe('model-plan');
    expect(
      resolveIdeAgentModelId('model-user', { ...profile, planModelRef: null }, 'plan'),
    ).toBe('model-agent');
  });

  it('智能体未固定模型时继承当前模型，均无则回退默认', () => {
    const inheritProfile = { ...profile, modelRef: null };
    expect(resolveIdeAgentModelId(' model-user ', inheritProfile)).toBe('model-user');
    expect(resolveIdeAgentModelId(undefined, inheritProfile)).toBeUndefined();
    expect(resolveIdeAgentModelId(undefined, null)).toBeUndefined();
  });
});

describe('resolveIdeAgentSmallModelId', () => {
  const profile = {
    agentId: 'custom:a',
    name: 'A',
    systemPrompt: '',
    modelRef: null,
    planModelRef: null,
    smallModelRef: 'model-small',
    permissionMode: 'default' as const,
    envVars: {},
    maxTurns: null,
    disabledTools: [],
    mcps: [],
  };

  it('智能体小模型优先，缺失回退角色/主模型', () => {
    expect(resolveIdeAgentSmallModelId(profile, 'role-model')).toBe('model-small');
    expect(resolveIdeAgentSmallModelId({ ...profile, smallModelRef: null }, ' role-model ')).toBe(
      'role-model',
    );
    expect(resolveIdeAgentSmallModelId(null, '')).toBeUndefined();
  });
});
