// info yuna 子智能体配置映射测试：读写往返、白名单/黑名单语义、内置标识保留
import {
  buildYunaSubagent,
  readYunaSubagentList,
  toYunaAgentConfig,
  withSubagentEnabled,
} from '../yunaAgentConfigAdapter';
import type { RuntimeSubagentDefinition } from '../../../../../../../../main/utils/aiRuntime/ide/subagents/subagentProfileCore';

// info 带完整 runtime 的 yuna 定义
const fullDefinition: RuntimeSubagentDefinition = {
  id: 'custom:reviewer',
  name: '审查员',
  description: '代码审查',
  instructions: '严格审查',
  memoryScope: 'project',
  enabled: true,
  origin: 'user',
  model: 'model-a',
  tools: ['read_file', 'grep'],
  thinkingLevel: 'low',
  runtime: {
    slug: 'reviewer',
    whenToCall: '需要审查时',
    callableAsSubagent: true,
    apiCallable: false,
    permissionMode: 'plan',
    envVars: { FOO: '1' },
    maxTurns: 12,
    planModelRef: 'plan-m',
    smallModelRef: 'small-m',
    mcps: ['git'],
    disabledTools: ['write'],
    avatar: '🔍',
    heartbeatEnabled: true,
    heartbeatInterval: 30,
    memory: {
      lastMessages: 20,
      workingMemory: true,
      observationalMemory: false,
      semanticRecall: true,
    },
  },
};

describe('toYunaAgentConfig', () => {
  it('映射 runtime 扩展字段与工具黑白名单', () => {
    const agent = toYunaAgentConfig(fullDefinition);
    expect(agent).toMatchObject({
      id: 'custom:reviewer',
      source: 'custom',
      name: '审查员',
      avatar: '🔍',
      systemPrompt: '严格审查',
      whenToCall: '需要审查时',
      modelRef: 'model-a',
      planModelRef: 'plan-m',
      smallModelRef: 'small-m',
      permissionMode: 'plan',
      envVars: { FOO: '1' },
      maxTurns: 12,
      disabledTools: ['write'],
      mcps: ['git'],
      callableAsSubagent: true,
      enabled: true,
      slug: 'reviewer',
    });
    // info 顶层 tools 是白名单，不能被反向转换成 disabledTools
    expect(agent.tools).toEqual(['read_file', 'grep']);
    expect(agent.memory).toMatchObject({ lastMessages: 20, workingMemory: true });
  });

  it('无 runtime 的旧定义按安全默认值展示', () => {
    const agent = toYunaAgentConfig({
      id: 'builtin:search',
      name: '搜索代理',
      description: '搜索',
      instructions: '',
      memoryScope: 'none',
      enabled: false,
      origin: 'user',
      model: '',
      tools: [],
      thinkingLevel: '',
    });
    expect(agent).toMatchObject({
      source: 'builtin',
      permissionMode: 'default',
      callableAsSubagent: true,
      apiCallable: false,
      disabledTools: [],
      mcps: [],
      enabled: false,
      avatar: '🤖',
    });
    expect(agent.slug).toBe('builtin:search');
  });
});

describe('buildYunaSubagent', () => {
  it('新增：slug 转 custom id，写入 runtime 扩展字段', () => {
    const entry = buildYunaSubagent({
      name: '新智能体',
      slug: 'new-agent',
      systemPrompt: '做事情',
      whenToCall: '需要时',
      permissionMode: 'acceptEdits',
      disabledTools: ['write'],
      mcps: ['git'],
      envVars: { FOO: '1' },
      maxTurns: 8,
      memory: { workingMemory: true, observationalMemory: false, semanticRecall: true },
    });
    expect(entry).toMatchObject({
      id: 'custom:new-agent',
      name: '新智能体',
      instructions: '做事情',
      enabled: true,
      tools: [],
      runtime: {
        slug: 'new-agent',
        whenToCall: '需要时',
        permissionMode: 'acceptEdits',
        disabledTools: ['write'],
        mcps: ['git'],
        maxTurns: 8,
      },
    });
  });

  it('编辑：保留内置 id/enabled/tools 白名单与未在表单暴露的字段', () => {
    const entry = buildYunaSubagent(
      {
        name: '审查员改名',
        slug: 'reviewer',
        systemPrompt: '新的审查指令',
        whenToCall: '新的时机',
        callableAsSubagent: false,
        disabledTools: ['write'],
      },
      fullDefinition,
    );
    expect(entry.id).toBe('custom:reviewer');
    expect(entry.enabled).toBe(true);
    expect(entry.memoryScope).toBe('project');
    expect(entry.thinkingLevel).toBe('low');
    // info tools 白名单原样保留，disabledTools 仍为独立黑名单
    expect(entry.tools).toEqual(['read_file', 'grep']);
    expect(entry.runtime?.disabledTools).toEqual(['write']);
    expect(entry.runtime?.slug).toBe('reviewer');
    expect(entry.runtime?.callableAsSubagent).toBe(false);
  });

  it('编辑内置定义时 id 与启用状态不变', () => {
    const builtin: RuntimeSubagentDefinition = {
      ...fullDefinition,
      id: 'builtin:reviewer',
      enabled: false,
    };
    const entry = buildYunaSubagent(
      {
        name: '内置',
        slug: 'reviewer',
        systemPrompt: 'x',
        whenToCall: 'y',
      },
      builtin,
    );
    expect(entry.id).toBe('builtin:reviewer');
    expect(entry.enabled).toBe(false);
  });
});

describe('withSubagentEnabled 与列表读取', () => {
  it('启停仅切换 enabled', () => {
    const next = withSubagentEnabled(fullDefinition, false);
    expect(next.enabled).toBe(false);
    expect(next.runtime).toEqual(fullDefinition.runtime);
  });

  it('读取 settings，兼容 agentCustomization 旧键并过滤非法项', () => {
    const list = readYunaSubagentList({
      agentCustomization: { subagents: [fullDefinition, null, { id: 'x' }] },
    });
    expect(list).toHaveLength(1);
    expect(list[0]?.id).toBe('custom:reviewer');
    expect(readYunaSubagentList(null)).toEqual([]);
  });
});
