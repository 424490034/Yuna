/**
 * @jest-environment node
 */
// info 网关客户端工具透传单测：合并进核心工具集、同名策略、无工具零改造、spawn_subagent 保持注入
jest.mock('../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info 核心运行时 mock 句柄
const mockStreamChat = jest.fn();
const mockCreateToolAdapter = jest.fn();

jest.mock('../../core/AiRuntimeCore', () => ({
  getAiRuntimeCore: () => ({
    streamChat: mockStreamChat,
    createToolAdapter: mockCreateToolAdapter,
    resolveRuntimeConfig: jest.fn(),
  }),
}));

// info 工具注册表 mock 句柄（冲突来源标签查询）
jest.mock('../../core/tools', () => ({
  getToolRegistry: () => ({ getByName: () => undefined }),
}));

// info 提示词组装与上下文压缩 mock 句柄
const mockAssembleSystemPrompt = jest.fn();
const mockCompressSystemContext = jest.fn();

jest.mock('../../core/promptAssembler', () => ({
  assembleSystemPrompt: (params: unknown) => mockAssembleSystemPrompt(params),
}));

jest.mock('../systemContextCompression', () => ({
  compressSystemContext: (...args: unknown[]) => mockCompressSystemContext(...args),
}));

// info spawn_subagent 工具 mock 句柄
const mockCreateSpawnSubagentTool = jest.fn();

jest.mock('../../../../ai/tools/builtins/SpawnSubagentTool', () => ({
  createSpawnSubagentTool: (...args: unknown[]) => mockCreateSpawnSubagentTool(...args),
}));

import type { ToolSet } from 'ai';
import type { AnyAgentTool } from '../../../ai/tools/_shared/toolTypes';
import type { AIAssistantRuntimeConfig } from '../../core/types';
import { aiLogger } from '../../../logger';
import { streamSystemTurn } from '../systemTurnCore';

// info 测试用运行时配置
const runtimeConfig: AIAssistantRuntimeConfig = {
  providerKey: 'provider-a',
  accountId: 'acc-1',
  modelId: 'm1',
  modelRef: 'provider-a/m1',
  baseUrl: 'https://example.test/v1',
  apiKey: 'test-key',
  apiProtocol: 'openai-completions',
  vendorId: 'openai',
};

// info 测试用内置工具（核心适配器产物）
const builtinTool = { description: 'builtin' } as unknown as ToolSet[string];
// info 与客户端工具同名的内置工具
const sharedBuiltinTool = { description: 'builtin-shared' } as unknown as ToolSet[string];
// info 核心适配器返回的内置工具集
const builtinToolSet: ToolSet = {
  builtin_tool: builtinTool,
  shared_name: sharedBuiltinTool,
};

// info 捕获核心收到的工具集与原始工具定义
let capturedToolSet: ToolSet | undefined;
let capturedRawTools: AnyAgentTool[] | undefined;

// info 构造可迭代的假流结果
function createFakeStreamResult() {
  // info 收集函数
  const collectResult = jest.fn(async () => ({
    text: 'ok',
    toolCalls: [],
    finishReason: 'stop' as const,
  }));
  // info AI SDK 流结果（仅需 fullStream 与 collect 契约）
  const streamResult = {
    fullStream: (async function* () {
      yield { type: 'text-delta', id: 't1', text: 'ok' };
    })(),
  };
  return { streamResult, collectResult };
}

// info 构造客户端工具（无 execute，由客户端执行）
function createClientTool(description: string): ToolSet[string] {
  return { description } as unknown as ToolSet[string];
}

describe('streamSystemTurn 客户端工具透传', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    capturedToolSet = undefined;
    capturedRawTools = undefined;
    mockAssembleSystemPrompt.mockImplementation(
      async (params: { basePrompt: string }) => `assembled:${params.basePrompt}`,
    );
    mockCompressSystemContext.mockImplementation(async () => []);
    mockCreateSpawnSubagentTool.mockReturnValue({
      name: 'spawn_subagent',
      description: 'spawn',
      parameters: {},
      execute: jest.fn(),
    });
    mockCreateToolAdapter.mockReturnValue(builtinToolSet);
    // info 模拟核心 buildStreamToolSet：通过 this.createToolAdapter 构建工具集
    mockStreamChat.mockImplementation(async function (
      this: { createToolAdapter: typeof mockCreateToolAdapter },
      params: { rawTools?: AnyAgentTool[] },
    ) {
      capturedRawTools = params.rawTools;
      capturedToolSet = this.createToolAdapter(params.rawTools, runtimeConfig);
      return createFakeStreamResult();
    });
  });

  // info 客户端工具合并进核心工具集，且保持原样（无 execute）
  it('客户端工具合并进核心工具集并原样透传', async () => {
    // info 客户端工具
    const clientTool = createClientTool('client-tool');
    const clientTools: ToolSet = { client_echo: clientTool };

    // info 调用装配层
    await streamSystemTurn({
      systemPrompt: 'base',
      userMessage: 'hi',
      tools: clientTools,
      runtimeConfig,
    });

    // info 核心构建结果中包含内置工具与客户端工具
    expect(capturedToolSet?.builtin_tool).toBe(builtinTool);
    expect(capturedToolSet?.client_echo).toBe(clientTool);
    expect((capturedToolSet?.client_echo as { execute?: unknown }).execute).toBeUndefined();
  });

  // info 同名冲突：服务端内置工具优先并记录告警
  it('同名冲突时保留服务端内置工具', async () => {
    // info 与内置工具同名的客户端工具
    const clientShared = createClientTool('client-shared');

    // info 调用装配层
    await streamSystemTurn({
      systemPrompt: 'base',
      userMessage: 'hi',
      tools: { shared_name: clientShared },
      runtimeConfig,
    });

    // info 服务端版本保留，客户端版本被忽略
    expect(capturedToolSet?.shared_name).toBe(sharedBuiltinTool);
    expect(aiLogger.warn).toHaveBeenCalledWith(
      expect.stringContaining('已保留服务端版本: shared_name'),
    );
  });

  // info 保留名保护：spawn_subagent 与延迟曝光元工具不可被客户端覆盖或新增
  it('保留名工具不被客户端覆盖', async () => {
    // info 客户端伪造的保留名工具
    const reservedClientTools: ToolSet = {
      spawn_subagent: createClientTool('client-spawn'),
      tool_search: createClientTool('client-search'),
      tool_inspect: createClientTool('client-inspect'),
      tool_invoke: createClientTool('client-invoke'),
    };

    // info 调用装配层
    await streamSystemTurn({
      systemPrompt: 'base',
      userMessage: 'hi',
      tools: reservedClientTools,
      runtimeConfig,
    });

    // info 保留名未进入核心工具集
    expect(capturedToolSet?.spawn_subagent).toBeUndefined();
    expect(capturedToolSet?.tool_search).toBeUndefined();
    expect(capturedToolSet?.tool_inspect).toBeUndefined();
    expect(capturedToolSet?.tool_invoke).toBeUndefined();
    // info 每个保留名均有告警
    expect(aiLogger.warn).toHaveBeenCalledTimes(4);
    expect(aiLogger.warn).toHaveBeenCalledWith(
      expect.stringContaining('与保留工具同名，已保留服务端版本: spawn_subagent'),
    );
  });

  // info 无客户端工具时核心工具集原样返回（行为不变）
  it('无客户端工具时行为不变', async () => {
    // info 调用装配层
    await streamSystemTurn({
      systemPrompt: 'base',
      userMessage: 'hi',
      tools: {},
      runtimeConfig,
    });

    // info 核心工具集未被复制或改写
    expect(capturedToolSet).toBe(builtinToolSet);
  });

  // info spawn_subagent 注入保持：rawTools 仍由装配层注入元工具
  it('保持 spawn_subagent 注入', async () => {
    // info 调用装配层
    await streamSystemTurn({
      systemPrompt: 'base',
      userMessage: 'hi',
      tools: { client_echo: createClientTool('client-tool') },
      runtimeConfig,
    });

    // info 原始工具定义仅含注入的元工具
    expect(capturedRawTools?.map((tool) => tool.name)).toEqual(['spawn_subagent']);
    // info 自定义工具未混入 rawTools（避免核心重复转换）
    expect(mockCreateSpawnSubagentTool).toHaveBeenCalledTimes(1);
  });

  // info 已存在 spawn_subagent 时不重复注入
  it('已存在 spawn_subagent 时不重复注入', async () => {
    // info 调用装配层
    await streamSystemTurn({
      systemPrompt: 'base',
      userMessage: 'hi',
      tools: {},
      runtimeConfig,
      rawTools: [{ name: 'spawn_subagent' } as unknown as AnyAgentTool],
    });

    // info 原始工具定义仅一份
    expect(capturedRawTools).toHaveLength(1);
    expect(mockCreateSpawnSubagentTool).not.toHaveBeenCalled();
  });
});
