/**
 * @jest-environment node
 */
// info 网关客户端工具透传：clientTools 显式入参核心合并、spawn_subagent 注入保持
jest.mock('../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info 核心运行时 mock 句柄（本轮不再走适配器代理）
const mockStreamChat = jest.fn();

jest.mock('../../core/AiRuntimeCore', () => ({
  getAiRuntimeCore: () => ({
    streamChat: mockStreamChat,
    resolveRuntimeConfig: jest.fn(),
  }),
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

// info 核心收到的流式调用入参
let capturedParams: Record<string, unknown> | undefined;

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

// info 构造客户端工具（无 execute）
function createClientTool(description: string): ToolSet[string] {
  return { description } as unknown as ToolSet[string];
}

describe('streamSystemTurn 客户端工具透传', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    capturedParams = undefined;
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
    mockStreamChat.mockImplementation(
      async (params: Record<string, unknown>) => {
        capturedParams = params;
        return createFakeStreamResult();
      },
    );
  });

  // info 客户端工具以 clientTools 显式透传，核心负责服务端优先合并
  it('客户端工具以 clientTools 显式透传', async () => {
    // info 客户端工具
    const clientTools: ToolSet = {
      client_echo: createClientTool('client-tool'),
    };

    // info 调用装配层
    await streamSystemTurn({
      systemPrompt: 'base',
      userMessage: 'hi',
      tools: clientTools,
      runtimeConfig,
    });

    // info 工具集与客户端工具均原样透传
    expect(capturedParams?.tools).toBe(clientTools);
    expect(capturedParams?.clientTools).toBe(clientTools);
  });

  // info 无客户端工具时透传空集，行为与旧路径一致
  it('无客户端工具时透传空集', async () => {
    // info 空工具集
    const tools: ToolSet = {};

    // info 调用装配层
    await streamSystemTurn({
      systemPrompt: 'base',
      userMessage: 'hi',
      tools,
      runtimeConfig,
    });

    // info 空集原样透传
    expect(capturedParams?.clientTools).toBe(tools);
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

    // info 原始工具定义注入元工具
    expect(
      (capturedParams?.rawTools as AnyAgentTool[]).map((tool) => tool.name),
    ).toEqual(['spawn_subagent']);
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
    expect(capturedParams?.rawTools).toHaveLength(1);
    expect(mockCreateSpawnSubagentTool).not.toHaveBeenCalled();
  });
});
