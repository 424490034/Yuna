/**
 * @jest-environment node
 */
// info 网关系统轮次装配层单测：提示词组装、工具注入、压缩结果透传、生成参数与错误上抛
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

// info 提示词组装 mock 句柄
const mockAssembleSystemPrompt = jest.fn();

jest.mock('../../core/promptAssembler', () => ({
  assembleSystemPrompt: (params: unknown) => mockAssembleSystemPrompt(params),
}));

// info 上下文压缩 mock 句柄
const mockCompressSystemContext = jest.fn();

jest.mock('../systemContextCompression', () => ({
  compressSystemContext: (...args: unknown[]) => mockCompressSystemContext(...args),
}));

// info spawn_subagent 工具 mock 句柄
const mockCreateSpawnSubagentTool = jest.fn();

jest.mock('../../../../ai/tools/builtins/SpawnSubagentTool', () => ({
  createSpawnSubagentTool: (...args: unknown[]) => mockCreateSpawnSubagentTool(...args),
}));

import type { ModelMessage, ToolSet } from 'ai';
import type { AnyAgentTool } from '../../../ai/tools/_shared/toolTypes';
import type { AIAssistantRuntimeConfig } from '../../core/types';
import {
  createSystemToolSet,
  streamSystemTurn,
  type SystemTurnOptions,
} from '../systemTurnCore';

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
  capabilities: { contextWindow: 128_000, supportsTools: true, supportsReasoning: false, supportsVision: false },
};

// info 测试用历史消息
const contextMessages: ModelMessage[] = [
  { role: 'user', content: 'first' },
  { role: 'assistant', content: 'second' },
];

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

describe('streamSystemTurn', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAssembleSystemPrompt.mockImplementation(
      async (params: { basePrompt: string }) => `assembled:${params.basePrompt}`,
    );
    mockCompressSystemContext.mockImplementation(async () => contextMessages);
    mockCreateSpawnSubagentTool.mockReturnValue({ name: 'spawn_subagent' });
    mockStreamChat.mockResolvedValue(createFakeStreamResult());
  });

  // info 成功路径：组装提示词 + 注入元工具 + 透传生成参数与信号
  it('组装提示词、注入 spawn_subagent 并透传全部生成参数', async () => {
    // info 中止信号
    const signal = new AbortController().signal;
    // info 无头工具门
    const headlessToolGate = jest.fn(() => ({ proceed: true as const }));
    // info 生成参数
    const options: SystemTurnOptions = {
      temperature: 0.3,
      topP: 0.9,
      maxTokens: 512,
      stopSequences: ['END'],
      reasoningEffort: 'low',
      providerOptions: { openai: { reasoningEffort: 'low' } },
      toolChoice: 'auto',
      maxSteps: 4,
      headlessToolGate,
    };

    // info 工具集
    const tools: ToolSet = {};
    // info 调用装配层
    const result = await streamSystemTurn({
      systemPrompt: 'base-prompt',
      userMessage: [
        { type: 'text', text: 'hello' },
        { type: 'text', text: 'world' },
      ],
      tools,
      signal,
      contextMessages,
      runtimeConfig,
      rawTools: [],
      options,
    });

    // info 压缩层收到纯文本用户消息
    expect(mockCompressSystemContext).toHaveBeenCalledWith({
      core: expect.anything(),
      contextMessages,
      systemPrompt: 'base-prompt',
      userMessageText: 'hello\nworld',
      runtimeConfig,
    });
    // info 组装器收到基础提示词与纯文本用户消息
    expect(mockAssembleSystemPrompt).toHaveBeenCalledWith({
      basePrompt: 'base-prompt',
      userMessage: 'hello\nworld',
    });
    // info 核心收到组装后的提示词与元工具
    const coreParams = mockStreamChat.mock.calls[0][0] as Record<string, unknown>;
    expect(coreParams.systemPrompt).toBe('assembled:base-prompt');
    expect((coreParams.rawTools as { name: string }[]).map((t) => t.name)).toEqual([
      'spawn_subagent',
    ]);
    // info 生成参数、信号与工具原样透传
    expect(coreParams).toMatchObject({
      tools,
      abortSignal: signal,
      contextMessages,
      runtimeConfigOverride: runtimeConfig,
      temperature: 0.3,
      topP: 0.9,
      maxTokens: 512,
      stopSequences: ['END'],
      reasoningEffort: 'low',
      providerOptions: { openai: { reasoningEffort: 'low' } },
      toolChoice: 'auto',
      maxSteps: 4,
      headlessToolGate,
    });
    expect(result.collectResult).toBeDefined();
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
    // info 工具列表仅保留一份
    const coreParams = mockStreamChat.mock.calls[0][0] as Record<string, unknown>;
    expect(coreParams.rawTools).toHaveLength(1);
    expect(mockCreateSpawnSubagentTool).not.toHaveBeenCalled();
  });

  // info 错误路径：核心失败时向调用方上抛原始错误
  it('核心流式调用失败时上抛原始错误', async () => {
    // info 上游失败
    const failure = Object.assign(new Error('provider down'), { status: 502 });
    mockStreamChat.mockRejectedValueOnce(failure);

    // info 调用装配层
    await expect(
      streamSystemTurn({
        systemPrompt: 'base',
        userMessage: 'hi',
        tools: {},
        runtimeConfig,
      }),
    ).rejects.toBe(failure);
  });
});

describe('createSystemToolSet', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  // info 工具集构建委托给核心运行时
  it('委托核心 createToolAdapter', () => {
    // info 核心返回的工具集
    const toolSet: ToolSet = {};
    mockCreateToolAdapter.mockReturnValue(toolSet);

    // info 构建工具集
    const result = createSystemToolSet([], runtimeConfig);

    expect(mockCreateToolAdapter).toHaveBeenCalledWith([], runtimeConfig);
    expect(result).toBe(toolSet);
  });
});
