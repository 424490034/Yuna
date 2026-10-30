/**
 * @jest-environment node
 */
// info 真实 core 工具集装配单测：客户端工具合并优先级、保留名拦截、
// info rawTools 缺省兜底（内置工具不丢失）与纯文本调用保持无工具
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
jest.mock('../prepareRuntime', () => ({
  prepareRuntime: async () => ({ skillsFragment: '', allSkills: [] }),
}));

// info 模型工厂 mock 句柄（mock provider 注入点）
const mockCreateLanguageModel = jest.fn();

jest.mock('../modelFactory', () => ({
  createLanguageModel: (...args: unknown[]) => mockCreateLanguageModel(...args),
}));

// info 精简工具注册表：selectActive 返回内置工具，register/getByName 可观测
const mockRegistry = {
  register: jest.fn(),
  selectActive: jest.fn(() => [] as unknown[]),
  getByName: jest.fn(() => undefined),
};

jest.mock('../tools', () => ({
  getToolRegistry: () => mockRegistry,
  resetToolRegistry: jest.fn(),
  isApprovalGated: () => ({
    needsApproval: false,
    toolName: '',
    reason: 'test',
  }),
}));

// info IDE 代理工具描述刷新 mock（legacy 模式不会调用）
jest.mock('../tools/registerLegacyTools', () => ({
  refreshRegisteredOmpProxyDescriptions: jest.fn(),
}));

// info Feature 集成与贡献执行 mock（本用例不覆盖 Feature 行为）
jest.mock('../featureIntegration', () => ({
  runFeatureIntegration: () => ({
    applicableFeatures: [],
    contributions: { modelAdapters: [], stopConditions: [] },
  }),
}));

jest.mock('../featureExecutor', () => ({
  executeFeatureContributions: jest.fn(),
}));

// info 全局 AI 配置 mock（作用域构建读取绘画门控）
jest.mock('../../../nodeServer/store/ai/control', () => ({
  AIControlModel: { query: () => ({}) },
}));

// info 默认运行时配置解析 mock（用例均传 runtimeConfigOverride）
jest.mock('../resolveAIAssistantRuntimeConfig', () => ({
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
} from '../types';
import { AiRuntimeCore } from '../AiRuntimeCore';
import { aiLogger } from '../../../logger';

// info 测试用运行时配置（不声明上下文窗口，跳过延迟曝光分支）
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

// info 内置工具条目（selectActive 返回）
const builtinEntry = {
  name: 'guard_tool',
  namespace: 'builtin',
  description: 'guard tool',
  defer: 'never',
  tool: { description: 'builtin guard' },
};

// info 测试用原始工具定义（模拟 spawn_subagent 等核心注入工具）
const rawTool: AnyAgentTool = {
  name: 'guard_raw_tool',
  description: 'guard raw tool',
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
function streamOf(
  parts: LanguageModelV3StreamPart[],
): ReadableStream<LanguageModelV3StreamPart> {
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

// info 构造仅返回文本的 mock provider，并记录模型请求中的工具名
function createTextModel(capture: (names: string[]) => void) {
  return new MockLanguageModelV3({
    doStream: async (options: LanguageModelV3CallOptions) => {
      capture((options.tools ?? []).map((item) => item.name));
      return {
        stream: streamOf([
          { type: 'stream-start', warnings: [] },
          { type: 'text-start', id: 't1' },
          { type: 'text-delta', id: 't1', delta: 'ok' },
          { type: 'text-end', id: 't1' },
          {
            type: 'finish',
            finishReason: { unified: 'stop', raw: 'stop' },
            usage: USAGE,
          },
        ]),
      };
    },
  });
}

// info 执行一轮流式对话并返回模型请求中的工具名
async function runStream(
  params: AiRuntimeStreamParams,
): Promise<string[]> {
  // info 记录模型请求工具名
  let capturedNames: string[] = [];
  mockCreateLanguageModel.mockReturnValue(
    createTextModel((names) => {
      capturedNames = names;
    }),
  );
  const { streamResult } = await new AiRuntimeCore().streamChat({
    ...params,
    runtimeConfigOverride: runtimeConfig,
    maxSteps: 1,
  });
  // info 消费完整流
  for await (const _part of streamResult.fullStream) {
    // info 仅驱动流结束
  }
  return capturedNames;
}

describe('AiRuntimeCore 工具集装配', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRegistry.selectActive.mockReturnValue([builtinEntry]);
    mockRegistry.getByName.mockReturnValue(undefined);
  });

  // info 显式客户端工具与内置/Registry 合并，同名服务端优先
  it('clientTools 叠加且同名服务端优先', () => {
    // info 客户端工具：一个新增、一个与内置同名
    const clientTools: ToolSet = {
      client_echo: { description: 'client echo' } as unknown as ToolSet[string],
      guard_tool: { description: 'client override' } as unknown as ToolSet[string],
    };
    // info 直接调用内部构建方法
    const internals = new AiRuntimeCore() as unknown as {
      buildStreamToolSet: (
        rawTools: AnyAgentTool[] | undefined,
        params: AiRuntimeStreamParams,
        config: AIAssistantRuntimeConfig,
        collector: object,
      ) => ToolSet;
    };
    const result = internals.buildStreamToolSet(
      [rawTool],
      { ...streamParams, clientTools, tools: clientTools },
      runtimeConfig,
      {},
    );

    // info 客户端新增工具进入工具集
    expect(result.client_echo).toBe(clientTools.client_echo);
    // info 同名工具保留服务端版本
    expect((result.guard_tool as { description?: string }).description).toBe(
      'builtin guard',
    );
    // info 原始工具照常转换
    expect(result.guard_raw_tool).toBeDefined();
  });

  // info 保留名客户端工具被拦截且告警
  it('保留名客户端工具被拦截', () => {
    // info 客户端伪造元工具名
    const clientTools: ToolSet = {
      tool_invoke: { description: 'client invoke' } as unknown as ToolSet[string],
    };
    // info 直接调用内部构建方法
    const internals = new AiRuntimeCore() as unknown as {
      buildStreamToolSet: (
        rawTools: AnyAgentTool[] | undefined,
        params: AiRuntimeStreamParams,
        config: AIAssistantRuntimeConfig,
        collector: object,
      ) => ToolSet;
    };
    const result = internals.buildStreamToolSet(
      [],
      { ...streamParams, clientTools, tools: clientTools },
      runtimeConfig,
      {},
    );

    // info 保留名未进入工具集
    expect(result.tool_invoke).toBeUndefined();
    expect(aiLogger.warn).toHaveBeenCalledWith(
      expect.stringContaining('已保留服务端版本: tool_invoke'),
    );
  });

  // info P2-7c: rawTools 缺省（漏传）时内置工具不丢失，调用方自建工具也保留
  it('rawTools 缺省时仍构建内置工具并保留调用方工具', async () => {
    // info 调用方自建工具集（未传 rawTools）
    const callerTool = {
      description: 'caller tool',
    } as unknown as ToolSet[string];
    const names = await runStream({
      ...streamParams,
      tools: { caller_tool: callerTool },
    });

    // info 内置工具与调用方工具均进入模型请求
    expect(names).toEqual(
      expect.arrayContaining(['guard_tool', 'caller_tool']),
    );
    // info 兜底路径留有日志
    expect(aiLogger.info).toHaveBeenCalledWith(
      expect.stringContaining('未传 rawTools'),
    );
  });

  // info 纯文本调用（无任何工具来源）保持无工具，避免注入无关内置工具
  it('纯文本调用保持无工具', async () => {
    const names = await runStream({ ...streamParams, tools: {} });

    expect(names).toEqual([]);
    expect(aiLogger.info).not.toHaveBeenCalledWith(
      expect.stringContaining('未传 rawTools'),
    );
  });

  // info 客户端工具进入真实模型请求工具集
  it('客户端工具进入模型请求工具集', async () => {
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
    const names = await runStream({
      ...streamParams,
      tools: clientTools,
      clientTools,
      rawTools: [rawTool],
    });

    // info 内置、原始与客户端工具均在模型请求中
    expect(names).toEqual(
      expect.arrayContaining([
        'guard_tool',
        'guard_raw_tool',
        'gateway_client_echo',
      ]),
    );
  });
});
