/**
 * @jest-environment node
 */
// info 网关请求/响应协议接线单测：协议适配器选择、错误信封、模型地址缓存入口
// info 另覆盖系统轮次装配接入后的流式成功/错误路径与旧域 Agent 依赖移除
jest.mock('../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info 按请求解析运行时配置 mock 句柄
const mockResolveRuntimeConfig = jest.fn();

jest.mock('../../core/resolveAIAssistantRuntimeConfig', () => ({
  resolveRuntimeConfigForAccount: (...args: unknown[]) =>
    mockResolveRuntimeConfig(...args),
}));

// info 系统轮次装配层 mock 句柄
const mockStreamSystemTurn = jest.fn();

jest.mock('../systemTurnCore', () => ({
  streamSystemTurn: (...args: unknown[]) => mockStreamSystemTurn(...args),
}));

// info 消息转换/流适配器 mock 句柄
const mockCreateConverter = jest.fn();
const mockCreateAdapter = jest.fn();
const mockGetFormatter = jest.fn();

jest.mock('../adapters', () => ({
  MessageConverterFactory: { create: (...args: unknown[]) => mockCreateConverter(...args) },
  StreamAdapterFactory: {
    createAdapter: (...args: unknown[]) => mockCreateAdapter(...args),
    getFormatter: (...args: unknown[]) => mockGetFormatter(...args),
  },
}));

jest.mock('../../../../../shared/utils/apiGateway', () => ({
  stripGeminiGatewayModelSuffix: (value: string) => value,
}));

const mockResolveCached = jest.fn(async (modelAddress: string) => ({
  providerId: modelAddress.split(':')[0],
  apiModelId: modelAddress.split(':').slice(1).join(':'),
  uniqueModelId: modelAddress.replace(':', '::'),
  provider: { id: modelAddress.split(':')[0] },
}));
jest.mock('../utils/modelAddressCache', () => ({
  resolveGatewayModelAddressCached: mockResolveCached,
}));

import type { AIAssistantRuntimeConfig } from '../../core/types';
import { processMessage } from '../proxyStream';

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

// info 测试用消息转换器
const converter = {
  toUIMessages: () => [
    { id: 'sys', role: 'system', parts: [{ type: 'text', text: 'sys prompt' }] },
    { id: 'u1', role: 'user', parts: [{ type: 'text', text: 'hello' }] },
  ],
  toAiSdkTools: () => undefined,
  extractStreamOptions: () => ({ temperature: 0.2 }),
  extractProviderOptions: () => ({ openai: { reasoningEffort: 'low' } }),
};

// info 测试用 SSE 格式化器
const formatter = {
  formatEvent: (event: unknown) => `data: ${JSON.stringify(event)}\n\n`,
  formatDone: () => 'data: [DONE]\n\n',
};

// info 测试用流适配器（chunk 原样回显，便于断言）
const adapter = {
  transformChunk: (chunk: unknown) => [chunk],
  finalizeEvents: () => [{ type: 'finalize' }],
  buildNonStreamingResponse: () => ({ ok: true }),
  getMessageId: () => 'msg-1',
  setInputTokens: jest.fn(),
  transform: jest.fn(),
  getTransformStream: jest.fn(),
};

// info 构造可迭代的假流结果
function createFakeTurn(parts: unknown[]) {
  return {
    streamResult: {
      fullStream: (async function* () {
        for (const part of parts) yield part;
      })(),
    },
    collectResult: async () => ({ text: 'hello', toolCalls: [], finishReason: 'stop' }),
  };
}

// info 构造在中止信号触发后才结束的假流结果（用于取消/断开用例）
function createAbortAwareTurn(onSignal: (signal: AbortSignal | undefined) => void) {
  return async (params: { signal?: AbortSignal }) => {
    // info 记录上游收到的组合信号
    onSignal(params.signal);
    return {
      streamResult: {
        fullStream: (async function* () {
          yield { type: 'text-start', id: 't1' };
          yield { type: 'text-delta', id: 't1', text: 'partial' };
          // info 等待信号中止后自然结束，避免测试挂起
          await new Promise<void>((resolve) => {
            const signal = params.signal;
            if (!signal || signal.aborted) {
              resolve();
              return;
            }
            signal.addEventListener('abort', () => resolve(), { once: true });
          });
        })(),
      },
      collectResult: async () => ({ text: '', toolCalls: [], finishReason: 'stop' }),
    };
  };
}

// info 读取 JSON 错误响应
async function readError(response: Response): Promise<Record<string, unknown>> {
  return (await response.json()) as Record<string, unknown>;
}

describe('processMessage 协议接线', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockResolveRuntimeConfig.mockResolvedValue(undefined);
  });

  // info Anthropic 缺 model 时返回 Anthropic 方言错误
  it('Anthropic 缺 model 时返回 invalid_request_error', async () => {
    const response = await processMessage({
      params: {},
      inputFormat: 'anthropic',
      outputFormat: 'anthropic',
    });

    expect(response.status).toBe(400);
    const body = await readError(response);
    expect(body).toMatchObject({
      type: 'error',
      error: { type: 'invalid_request_error' },
    });
  });

  // info OpenAI Chat 缺 model 时返回 OpenAI 方言错误
  it('OpenAI 缺 model 时返回 error 信封', async () => {
    const response = await processMessage({
      params: {},
      inputFormat: 'openai',
      outputFormat: 'openai',
    });

    expect(response.status).toBe(400);
    const body = await readError(response);
    expect(body).toMatchObject({
      error: { type: 'invalid_request_error', code: 'invalid_request' },
    });
  });

  // info 带 model 时走共享缓存解析入口（命中复用由缓存模块单测覆盖）
  it('带 model 的请求经过模型地址缓存解析', async () => {
    const response = await processMessage({
      params: { model: 'provider-a:m1', messages: [] },
      inputFormat: 'openai',
      outputFormat: 'openai',
    });

    expect(mockResolveCached).toHaveBeenCalledWith('provider-a:m1');
    expect(response.status).toBe(400);
  });
});

describe('processMessage 系统轮次接入', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockResolveRuntimeConfig.mockResolvedValue(runtimeConfig);
    mockCreateConverter.mockReturnValue(converter);
    mockCreateAdapter.mockReturnValue(adapter);
    mockGetFormatter.mockReturnValue(formatter);
  });

  // info 流式成功路径：至少一个 chunk 与完成标记
  it('流式成功路径输出 chunk 与完成标记', async () => {
    const onUsage = jest.fn();
    mockStreamSystemTurn.mockResolvedValue(
      createFakeTurn([
        { type: 'text-start', id: 't1' },
        { type: 'text-delta', id: 't1', text: 'Hi' },
        { type: 'text-end', id: 't1' },
        {
          type: 'finish',
          finishReason: 'stop',
          totalUsage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
        },
      ]),
    );

    const response = await processMessage({
      params: { model: 'provider-a:m1', messages: [{ role: 'user', content: 'hello' }] },
      inputFormat: 'openai',
      outputFormat: 'openai',
      streaming: true,
      onUsage,
    });
    const body = await response.text();

    expect(response.headers.get('Content-Type')).toBe('text/event-stream');
    expect(body).toContain('"type":"text-delta"');
    expect(body).toContain('"delta":"Hi"');
    expect(body).toContain('"type":"finalize"');
    expect(body).toContain('[DONE]');
    // info 成功轮次用量回调
    expect(onUsage).toHaveBeenCalledWith(
      expect.objectContaining({ inputTokens: 1, outputTokens: 1 }),
    );
    // info 系统轮次收到旧 Agent 的等价入参
    expect(mockStreamSystemTurn).toHaveBeenCalledWith(
      expect.objectContaining({
        systemPrompt: 'sys prompt',
        contextMessages: [],
        runtimeConfig: expect.objectContaining({ modelId: 'm1' }),
        options: expect.objectContaining({ temperature: 0.2 }),
      }),
    );
  });

  // info 流内 error part：输出明确错误帧且不再输出完成标记
  it('流内 error part 输出错误帧并终止', async () => {
    mockStreamSystemTurn.mockResolvedValue(
      createFakeTurn([
        {
          type: 'error',
          error: Object.assign(new Error('upstream boom'), { status: 502 }),
        },
      ]),
    );

    const response = await processMessage({
      params: { model: 'provider-a:m1', messages: [{ role: 'user', content: 'hello' }] },
      inputFormat: 'openai',
      outputFormat: 'openai',
      streaming: true,
    });
    const body = await response.text();

    expect(body).toContain('upstream boom');
    expect(body).toContain('"error"');
    expect(body).not.toContain('[DONE]');
  });

  // info 上游失败（流未建立）：返回协议错误信封，不进入 SSE
  it('上游失败时返回协议错误响应', async () => {
    mockStreamSystemTurn.mockRejectedValue(
      Object.assign(new Error('provider down'), { status: 502 }),
    );

    const response = await processMessage({
      params: { model: 'provider-a:m1', messages: [{ role: 'user', content: 'hello' }] },
      inputFormat: 'openai',
      outputFormat: 'openai',
      streaming: true,
    });

    expect(response.status).toBe(502);
    const body = await readError(response);
    expect(body).toMatchObject({ error: { message: 'provider down' } });
  });

  // info 非流式路径：消费 fullStream 后返回 JSON
  it('非流式路径返回 JSON 响应', async () => {
    mockStreamSystemTurn.mockResolvedValue(
      createFakeTurn([
        { type: 'text-delta', id: 't1', text: 'Hi' },
        { type: 'finish', finishReason: 'stop' },
      ]),
    );

    const response = await processMessage({
      params: { model: 'provider-a:m1', messages: [{ role: 'user', content: 'hello' }] },
      inputFormat: 'openai',
      outputFormat: 'openai',
      streaming: false,
    });
    const body = (await response.json()) as Record<string, unknown>;

    expect(body).toEqual({ ok: true });
  });

  // info 客户端中止：终止下游流、不输出完成帧，且中止透传到上游组合信号
  it('客户端中止时终止流且不输出完成帧', async () => {
    // info 客户端中止控制器
    const controller = new AbortController();
    // info 上游收到的组合信号
    let capturedSignal: AbortSignal | undefined;
    mockStreamSystemTurn.mockImplementation(
      createAbortAwareTurn((signal) => {
        capturedSignal = signal;
      }),
    );

    const response = await processMessage({
      params: { model: 'provider-a:m1', messages: [{ role: 'user', content: 'hello' }] },
      inputFormat: 'openai',
      outputFormat: 'openai',
      streaming: true,
      signal: controller.signal,
    });
    // info 触发客户端断开
    controller.abort();
    const body = await response.text();

    // info 中止已透传到上游
    expect(capturedSignal?.aborted).toBe(true);
    // info 已输出的分片保留，但不补完成帧
    expect(body).toContain('"delta":"partial"');
    expect(body).not.toContain('"type":"finalize"');
    expect(body).not.toContain('[DONE]');
  });

  // info 消费端取消：上游组合信号被中止（清理路径 abortController.abort）
  it('消费端取消时向上游传播中止', async () => {
    // info 上游收到的组合信号
    let capturedSignal: AbortSignal | undefined;
    mockStreamSystemTurn.mockImplementation(
      createAbortAwareTurn((signal) => {
        capturedSignal = signal;
      }),
    );

    const response = await processMessage({
      params: { model: 'provider-a:m1', messages: [{ role: 'user', content: 'hello' }] },
      inputFormat: 'openai',
      outputFormat: 'openai',
      streaming: true,
    });
    // info 取消响应体（等价客户端断开）
    await response.body?.cancel();

    // info 上游收到中止
    expect(capturedSignal?.aborted).toBe(true);
  });
});
