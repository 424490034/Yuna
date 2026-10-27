// info 智能体轮次配置核心测试：按 agentId 解析提示词/模型/工具/MCP 约束

// info 注册中心桩方法
const mockLoad = jest.fn(async () => undefined);
// info 按 id 取配置桩
const mockGetById = jest.fn();

jest.mock('../../../agents/subagents/SubagentRegistry', () => ({
  getSubagentRegistry: () => ({ load: mockLoad, getById: mockGetById }),
}));

import {
  applyIdeAgentToolPolicy,
  buildIdeAgentPromptSection,
  loadIdeAgentTurnProfile,
  normalizeIdeAgentTurnProfile,
  resolveIdeAgentModelId,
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
      disabledTools: ['write'],
      mcps: ['git'],
    });
  });

  it('空配置字段按缺省值处理', () => {
    expect(normalizeIdeAgentTurnProfile('builtin:search', { name: '' })).toEqual({
      agentId: 'builtin:search',
      name: 'builtin:search',
      systemPrompt: '',
      modelRef: null,
      disabledTools: [],
      mcps: [],
    });
    expect(normalizeIdeAgentTurnProfile('x', null)).toBeNull();
    expect(normalizeIdeAgentTurnProfile('x', 'bad')).toBeNull();
  });
});

describe('loadIdeAgentTurnProfile', () => {
  beforeEach(() => {
    mockLoad.mockClear();
    mockGetById.mockReset();
  });

  it('按 agentId 读取注册中心配置', async () => {
    mockGetById.mockReturnValue({
      name: '审查员',
      systemPrompt: '严格审查',
      modelRef: 'model-b',
      disabledTools: ['write'],
      mcps: ['git'],
    });

    await expect(loadIdeAgentTurnProfile(' custom:reviewer ')).resolves.toEqual({
      agentId: 'custom:reviewer',
      name: '审查员',
      systemPrompt: '严格审查',
      modelRef: 'model-b',
      disabledTools: ['write'],
      mcps: ['git'],
    });
    expect(mockLoad).toHaveBeenCalledTimes(1);
    expect(mockGetById).toHaveBeenCalledWith('custom:reviewer');
  });

  it('缺省或未知 agentId 回退默认行为', async () => {
    await expect(loadIdeAgentTurnProfile(undefined)).resolves.toBeNull();
    await expect(loadIdeAgentTurnProfile('   ')).resolves.toBeNull();

    mockGetById.mockReturnValue(null);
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
        disabledTools: [],
        mcps: [],
      }),
    ).toBeNull();
  });
});

describe('applyIdeAgentToolPolicy', () => {
  it('按禁用名单精确剔除工具', () => {
    const tools: Record<string, unknown> = { read: 1, write: 2, grep: 3 };
    applyIdeAgentToolPolicy(tools, { disabledTools: ['write'], mcps: [] });
    expect(tools).toEqual({ read: 1, grep: 3 });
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
    applyIdeAgentToolPolicy(tools, { disabledTools: [], mcps: ['git'] });
    expect(tools).toEqual({ read: 1, 'mcp__git__status': 5 });
  });

  it('MCP 白名单为空时不做限制', () => {
    const tools: Record<string, unknown> = {
      tool_search: 1,
      list_mcp_resources: 2,
      read_mcp_resource: 3,
      'mcp__git__status': 4,
    };
    applyIdeAgentToolPolicy(tools, { disabledTools: [], mcps: [] });
    expect(tools).toEqual({
      tool_search: 1,
      list_mcp_resources: 2,
      read_mcp_resource: 3,
      'mcp__git__status': 4,
    });
  });
});

describe('resolveIdeAgentModelId', () => {
  const profile = {
    agentId: 'custom:a',
    name: 'A',
    systemPrompt: '',
    modelRef: 'model-agent',
    disabledTools: [],
    mcps: [],
  };

  it('智能体固定模型优先于面板当前模型', () => {
    expect(resolveIdeAgentModelId(' model-user ', profile)).toBe('model-agent');
  });

  it('智能体未固定模型时继承当前模型，均无则回退默认', () => {
    const inheritProfile = { ...profile, modelRef: null };
    expect(resolveIdeAgentModelId(' model-user ', inheritProfile)).toBe('model-user');
    expect(resolveIdeAgentModelId(undefined, inheritProfile)).toBeUndefined();
    expect(resolveIdeAgentModelId(undefined, null)).toBeUndefined();
  });
});
