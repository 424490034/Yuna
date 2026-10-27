/**
 * @jest-environment node
 */
// info 真实 core 护栏与模型侧证据：buildStreamToolSet 仍走 this.createToolAdapter；
// info 用 mock provider 触发一次客户端工具 tool-call，断言工具进入模型请求工具集
jest.mock('../../../logger', () => ({
  ...(jest.requireActual('../../../logger') as object),
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info 固定工具模式为 legacy，避免走 IDE 代理描述刷新分支
jest.mock('../../../ai/tools/ide/ideToolsConfig', () => ({
  getAiToolsMode: () => 'legacy',
}));

// info 跳过 MCP 同步与 Skills 加载 I/O
jest.mock('../../core/prepareRuntime', () => ({
  prepareRuntime: async () => ({ skillsFragment: '', allSkills: [] }),
}));

// info 模型工厂 mock 句柄（mock provider 注入点）
const mockCreateLanguageModel = jest.fn();

jest.mock('../../core/modelFactory', () => ({
  createLanguageModel: (...args: unknown[]) => mockCreateLanguageModel(...args),
}));

// info 精简工具注册表，避免测试加载完整旧域工具链
const mockRegistry = {
  register: jest.fn(),
  selectActive: jest.fn(() => []),
  getByName: jest.fn(() => undefined),
};

jest.mock('../../core/tools', () => ({
  getToolRegistry: () => mockRegistry,
  resetToolRegistry: jest.fn(),
  isApprovalGated: () => ({
    needsApproval: false,
    toolName: '',
    reason: 'test',
  }),
}));

// info IDE 代理工具描述刷新 mock（legacy 模式不会调用，避免加载旧域工具链）
jest.mock('../../core/tools/registerLegacyTools', () => ({
  refreshRegisteredOmpProxyDescriptions: jest.fn(),
}));

// info Feature 集成与贡献执行 mock（本用例不覆盖 Feature 行为）
jest.mock('../../core/featureIntegration', () => ({
  runFeatureIntegration: () => ({
    applicableFeatures: [],
    contributions: { modelAdapters: [], stopConditions: [] },
  }),
}));

jest.mock('../../core/featureExecutor', () => ({
  executeFeatureContributions: jest.fn(),
}));

// info 全局 AI 配置 mock（作用域构建读取绘画门控）
jest.mock('../../../nodeServer/store/ai/control', () => ({
  AIControlModel: { query: () => ({}) },
}));

// info 默认运行时配置解析 mock（用例均传 runtimeConfigOverride）
jest.mock('../../core/resolveAIAssistantRuntimeConfig', () => ({
  resolveAIAssistantRuntimeConfig: jest.fn(),
}));

import { tool, jsonSchema } from 'ai';
import { MockLanguageModelV3 } from 'ai/test';
import type {
  LanguageModelV3CallOptions,
  LanguageModelV3StreamPart,
} from '@ai-sdk/provider';
import type { ToolSet } from 'ai';
import type { AnyAgentTool } from '../../../ai/tools/_shared/toolTypes';
import type {
  AIAssistantRuntimeConfig,
  AiRuntimeStreamParams,
} from '../../core/types';
import { AiRuntimeCore } from '../../core/AiRuntimeCore';
import { createClientToolCore } from '../systemClientTools';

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
  capabilities: {
    contextWindow: 128_000,
    supportsTools: true,
    supportsReasoning: false,
    supportsVision: false,
  },
};

// info 测试用原始工具定义（模拟 spawn_subagent 等核心注入工具）
const rawTool: AnyAgentTool = {
  name: 'guard_tool',
  description: 'guard tool',
  parameters: { type: 'object', properties: {} },
  execute: async () => ({ ok: true }),
};

// info 测试用流式调用入参
const streamParams: AiRuntimeStreamParams = {
  systemPrompt: 'system',
  userMessage: 'hello',
  tools: {},
};

// info 构造流式分片
function streamOf(parts: LanguageModelV3StreamPart[]): ReadableStream<LanguageModelV3StreamPart> {
  return new ReadableStream<LanguageModelV3StreamPart>({
    start(controller) {
      for (const part of parts) {
        controller.enqueue(part);
      }
      controller.close();
    },
  });
}

// info 用量结构（AI SDK v3 provider 契约）
const USAGE = {
  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
};

describe('AiRuntimeCore 工具集构建护栏', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  // info 真实 core 的 buildStreamToolSet 必须在自身实例上调用 createToolAdapter（代理拦截前提）
  it('buildStreamToolSet 仍通过 this.createToolAdapter 构建工具集', () => {
    // info 真实核心实例
    const core = new AiRuntimeCore();
    // info 监视公开适配器方法
    const adapterSpy = jest.spyOn(core, 'createToolAdapter');
    // info 访问核心内部构建方法（仅测试护栏用途）
    const internals = core as unknown as {
      buildStreamToolSet: (
        rawTools: AnyAgentTool[],
        params: AiRuntimeStreamParams,
        config: AIAssistantRuntimeConfig,
        collector: object,
      ) => ToolSet;
    };

    // info 调用内部构建方法
    internals.buildStreamToolSet.call(core, [rawTool], streamParams, runtimeConfig, {});

    // info 适配器方法被实例调用（代理拦截不会静默失效）
    expect(adapterSpy).toHaveBeenCalledTimes(1);
  });
});

describe('客户端工具进入模型请求工具集', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  // info 真实 core + mock provider：客户端工具列入请求工具集并产出 tool-call
  it('客户端工具被列入模型工具集并触发 tool-call', async () => {
    // info 客户端工具（无 execute，由客户端执行）
    const clientTools: ToolSet = {
      gateway_client_echo: tool({
        description: 'client echo tool',
        inputSchema: jsonSchema({
          type: 'object',
          properties: { query: { type: 'string' } },
        }),
      }),
    };
    // info 模型请求中捕获的工具名
    let capturedToolNames: string[] = [];
    // info mock provider：记录请求工具集并产出客户端工具 tool-call
    const model = new MockLanguageModelV3({
      doStream: async (options: LanguageModelV3CallOptions) => {
        capturedToolNames = (options.tools ?? []).map((item) => item.name);
        return {
          stream: streamOf([
            { type: 'stream-start', warnings: [] },
            { type: 'text-start', id: 't1' },
            { type: 'text-delta', id: 't1', delta: 'calling' },
            { type: 'text-end', id: 't1' },
            {
              type: 'tool-call',
              toolCallId: 'call-1',
              toolName: 'gateway_client_echo',
              input: JSON.stringify({ query: 'hi' }),
            },
            {
              type: 'finish',
              finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
              usage: USAGE,
            },
          ]),
        };
      },
    });
    // info 模型工厂返回 mock provider
    mockCreateLanguageModel.mockReturnValue(model);
    // info 真实核心 + 客户端工具代理
    const core = createClientToolCore(new AiRuntimeCore(), clientTools);

    // info 执行真实流式对话
    const { streamResult } = await core.streamChat({
      ...streamParams,
      tools: clientTools,
      rawTools: [rawTool],
      runtimeConfigOverride: runtimeConfig,
      maxSteps: 1,
    });
    // info 消费完整流
    const parts: Array<{ type: string; toolName?: string }> = [];
    for await (const part of streamResult.fullStream) {
      parts.push(part as unknown as { type: string; toolName?: string });
    }

    // info 客户端工具与核心原始工具均进入模型请求工具集
    expect(capturedToolNames).toEqual(
      expect.arrayContaining(['guard_tool', 'gateway_client_echo']),
    );
    // info 模型产出客户端工具 tool-call（客户端可据此执行并回传）
    expect(
      parts.some(
        (part) =>
          part.type === 'tool-call' && part.toolName === 'gateway_client_echo',
      ),
    ).toBe(true);
  });
});
