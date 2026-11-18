/**
 * @jest-environment node
 */
// info spawn_subagent 单测 — 锁定非 Mastra 子轮执行、权限校验与 SubagentPart 组装

// info 捕获 streamChat 入参
const mockStreamChat = jest.fn();
const mockResolveConfig = jest.fn();
const mockGetCallerTools = jest.fn();
const mockRegistryLoad = jest.fn();
const mockRegistryGetById = jest.fn();
const mockRegistryGetBuiltinStates = jest.fn();
const mockRegistryListAll = jest.fn();
const mockGetToolRegistry = jest.fn();

jest.mock('../../../../utils/logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

jest.mock('../../../../utils/aiRuntime/agents/subagents/SubagentRegistry', () => ({
  getSubagentRegistry: () => ({
    load: mockRegistryLoad,
    getById: mockRegistryGetById,
    getBuiltinStates: mockRegistryGetBuiltinStates,
    listAll: mockRegistryListAll,
  }),
}));

jest.mock('../../../../utils/aiRuntime/agents/subagents/callerToolResolver', () => ({
  getCallerAgentTools: (...args: unknown[]) => mockGetCallerTools(...args),
}));

jest.mock('../../../../utils/aiRuntime/core/AiRuntimeCore', () => ({
  getAiRuntimeCore: () => ({ streamChat: mockStreamChat }),
}));

jest.mock('../../../../utils/aiRuntime/core/tools', () => ({
  getToolRegistry: () => mockGetToolRegistry(),
}));

jest.mock('../../../../utils/aiRuntime/core/resolveAIAssistantRuntimeConfig', () => ({
  resolveRuntimeConfigForAccount: (...args: unknown[]) => mockResolveConfig(...args),
}));

jest.mock('../../../../utils/aiRuntime/prompt/installedSkills', () => ({
  loadInstalledSkills: jest.fn(async () => []),
  loadEnabledInstalledSkills: jest.fn(async () => []),
}));

jest.mock('../../../../utils/aiRuntime/prompt/installedSkillsBridge', () => ({
  buildSkillsIndexFragment: jest.fn(() => ''),
}));

jest.mock('../../../../utils/aiRuntime/agents/edge/types', () => ({
  filterSkillsByFeature: jest.fn((skills: unknown[]) => skills),
}));

import type { AgentConfig } from '../../../../utils/aiRuntime/agents/subagents/types';
import type { AnyAgentTool } from '../../../../utils/ai/tools/_shared/toolTypes';
import { createSpawnSubagentTool } from '../SpawnSubagentTool';

// info 构造最小 AgentConfig
function buildAgentConfig(overrides: Partial<AgentConfig> = {}): AgentConfig {
  return {
    id: 'builtin:general_purpose_task',
    name: '通用任务代理',
    source: 'builtin',
    avatar: '⚙️',
    systemPrompt: 'BASE_PROMPT',
    whenToCall: '通用场景',
    modelRef: 'openai/gpt-4o',
    permissionMode: 'default',
    callableAsSubagent: true,
    apiCallable: false,
    heartbeatEnabled: false,
    disabledTools: [],
    mcps: [],
    maxTurns: 3,
    ...overrides,
  };
}

// info 构造最小工具
function makeTool(name: string): AnyAgentTool {
  return {
    name,
    description: `tool ${name}`,
    parameters: { type: 'object', properties: {} },
    execute: async () => 'ok',
  } as AnyAgentTool;
}

// info 构造可消费的流式结果
function buildStreamResult(chunks: unknown[]) {
  return {
    fullStream: (async function* () {
      for (const chunk of chunks) {
        yield chunk;
      }
    })(),
    text: Promise.resolve(''),
  };
}

// info 解析工具返回值
function parseToolResult(result: unknown): Record<string, unknown> {
  return JSON.parse(String(result)) as Record<string, unknown>;
}

describe('createSpawnSubagentTool', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRegistryLoad.mockResolvedValue(undefined);
    mockRegistryListAll.mockReturnValue([]);
    mockRegistryGetBuiltinStates.mockReturnValue({ 'builtin:general_purpose_task': true });
    mockResolveConfig.mockResolvedValue(undefined);
    mockGetCallerTools.mockReturnValue([]);
    mockGetToolRegistry.mockReturnValue({ getByName: jest.fn(() => undefined) });
  });

  it('读取注册表配置执行子轮并组装 SubagentPart', async () => {
    const config = buildAgentConfig({ disabledTools: ['writeFile'] });
    mockRegistryGetById.mockReturnValue(config);
    mockGetCallerTools.mockReturnValue([
      makeTool('readFile'),
      makeTool('writeFile'),
      makeTool('executeCommand'),
      makeTool('spawn_subagent'),
      makeTool('mcp__server_one_tool'),
      makeTool('memory__save'),
    ]);
    mockGetToolRegistry.mockReturnValue({
      getByName: (name: string) =>
        name === 'memory__search'
          ? { name, tool: { description: name, execute: async () => '' } }
          : undefined,
    });
    const overflowConfig = {
      providerKey: 'openai',
      accountId: 'acc-1',
      modelId: 'gpt-4o',
      modelRef: 'openai/gpt-4o',
      baseUrl: 'https://api.openai.com',
      apiKey: 'sk-test',
      apiProtocol: 'openai-completions',
      vendorId: 'openai',
    };
    mockResolveConfig.mockResolvedValue(overflowConfig);
    mockStreamChat.mockResolvedValue({
      streamResult: buildStreamResult([
        { type: 'reasoning-delta', text: '先思考' },
        { type: 'text-delta', text: 'hello ' },
        { type: 'text-delta', text: 'world' },
        {
          type: 'tool-call',
          toolCallId: 'tc-1',
          toolName: 'readFile',
          input: { path: 'a.txt' },
        },
        {
          type: 'tool-result',
          toolCallId: 'tc-1',
          toolName: 'readFile',
          output: { ok: true },
        },
      ]),
      collectResult: jest.fn(),
    });

    const tool = createSpawnSubagentTool({
      callerAgentType: 'terminal',
      resourceId: 'default-user',
      conversationId: 'conv-1',
      modelRef: 'openai/gpt-fallback',
      disabledTools: ['executeCommand'],
    });

    const result = parseToolResult(
      await tool.execute({
        agentId: 'builtin:general_purpose_task',
        task: 'do it',
      }),
    );

    expect(mockRegistryLoad).toHaveBeenCalled();
    expect(mockResolveConfig).toHaveBeenCalledWith('openai/gpt-4o');
    expect(mockStreamChat).toHaveBeenCalledTimes(1);

    const streamParams = mockStreamChat.mock.calls[0][0] as Record<string, unknown>;
    expect(streamParams.userMessage).toBe('do it');
    expect(streamParams.maxSteps).toBe(3);
    expect(streamParams.runtimeConfigOverride).toBe(overflowConfig);
    expect(String(streamParams.systemPrompt)).toContain('BASE_PROMPT');
    expect(String(streamParams.systemPrompt)).toContain('长期记忆机制');
    expect(Object.keys(streamParams.tools as Record<string, unknown>).sort()).toEqual([
      'memory__save',
      'memory__search',
      'readFile',
    ]);
    expect(streamParams.activeTools).toEqual([
      'readFile',
      'memory__save',
      'memory__search',
    ]);
    expect(streamParams.requestContext).toEqual(
      expect.objectContaining({ subagentId: 'builtin:general_purpose_task' }),
    );

    expect(result.status).toBe('completed');
    expect(result.text).toBe('hello world');
    const parts = result.parts as Record<string, unknown>[];
    expect(parts).toHaveLength(3);
    expect(parts[0]).toEqual(expect.objectContaining({ type: 'reasoning', text: '先思考' }));
    expect(parts[1]).toEqual(
      expect.objectContaining({ type: 'tool-call', toolName: 'readFile', toolCallId: 'tc-1' }),
    );
    expect(parts[2]).toEqual(
      expect.objectContaining({ type: 'tool-result', toolName: 'readFile', toolCallId: 'tc-1' }),
    );

    const subagentPart = result.subagentPart as Record<string, unknown>;
    expect(subagentPart).toEqual(
      expect.objectContaining({
        type: 'subagent',
        agentId: 'builtin:general_purpose_task',
        agentName: '通用任务代理',
        task: 'do it',
        status: 'completed',
      }),
    );
  });

  it('callableAsSubagent=false 时拒绝调用且不建立子轮', async () => {
    mockRegistryGetById.mockReturnValue(buildAgentConfig({ callableAsSubagent: false }));

    const tool = createSpawnSubagentTool({
      callerAgentType: 'terminal',
      resourceId: 'default-user',
      conversationId: 'conv-1',
    });
    const result = parseToolResult(
      await tool.execute({ agentId: 'builtin:general_purpose_task', task: 'do it' }),
    );

    expect(result).toEqual({ status: 'failed', error: '无权调用该子智能体' });
    expect(mockStreamChat).not.toHaveBeenCalled();
  });

  it('预置子智能体被禁用时拒绝调用', async () => {
    mockRegistryGetById.mockReturnValue(buildAgentConfig());
    mockRegistryGetBuiltinStates.mockReturnValue({
      'builtin:general_purpose_task': false,
    });

    const tool = createSpawnSubagentTool({
      callerAgentType: 'terminal',
      resourceId: 'default-user',
      conversationId: 'conv-1',
    });
    const result = parseToolResult(
      await tool.execute({ agentId: 'builtin:general_purpose_task', task: 'do it' }),
    );

    expect(result).toEqual({ status: 'failed', error: '无权调用该子智能体' });
    expect(mockStreamChat).not.toHaveBeenCalled();
  });

  it('子智能体不存在时返回失败', async () => {
    mockRegistryGetById.mockReturnValue(null);

    const tool = createSpawnSubagentTool({
      callerAgentType: 'terminal',
      resourceId: 'default-user',
      conversationId: 'conv-1',
    });
    const result = parseToolResult(
      await tool.execute({ agentId: 'builtin:missing', task: 'do it' }),
    );

    expect(result).toEqual({ status: 'failed', error: '子智能体不存在' });
  });

  it('缺失 agentId 或 task 时返回失败', async () => {
    const tool = createSpawnSubagentTool({
      callerAgentType: 'terminal',
      resourceId: 'default-user',
      conversationId: 'conv-1',
    });
    const result = parseToolResult(await tool.execute({ agentId: '', task: '' }));

    expect(result).toEqual({ status: 'failed', error: 'agentId 和 task 不能为空' });
  });

  it('子轮异常时返回失败并带错误信息', async () => {
    mockRegistryGetById.mockReturnValue(buildAgentConfig());
    mockStreamChat.mockRejectedValue(new Error('provider down'));

    const tool = createSpawnSubagentTool({
      callerAgentType: 'terminal',
      resourceId: 'default-user',
      conversationId: 'conv-1',
    });
    const result = parseToolResult(
      await tool.execute({ agentId: 'builtin:general_purpose_task', task: 'do it' }),
    );

    expect(result.status).toBe('failed');
    expect(result.error).toBe('provider down');
  });

  it('模型未命中时回退默认运行时配置', async () => {
    mockRegistryGetById.mockReturnValue(buildAgentConfig());
    mockResolveConfig.mockResolvedValue(null);
    mockStreamChat.mockResolvedValue({
      streamResult: buildStreamResult([{ type: 'text-delta', text: 'ok' }]),
      collectResult: jest.fn(),
    });

    const tool = createSpawnSubagentTool({
      callerAgentType: 'terminal',
      resourceId: 'default-user',
      conversationId: 'conv-1',
    });
    const result = parseToolResult(
      await tool.execute({ agentId: 'builtin:general_purpose_task', task: 'do it' }),
    );

    expect(result.status).toBe('completed');
    const streamParams = mockStreamChat.mock.calls[0][0] as Record<string, unknown>;
    expect(streamParams.runtimeConfigOverride).toBeUndefined();
  });
});
