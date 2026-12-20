/**
 * @jest-environment node
 */

// 本地模型网关显式 local-llm 分支测试：不进入云端账户解析，普通地址仍走原路径。

jest.mock('@elysia/node', () => ({ node: () => undefined }));
jest.mock('mime', () => ({
  __esModule: true,
  default: { getType: () => 'application/octet-stream' },
}));
jest.mock('../../../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../localGatewayUsage', () => ({ recordLocalGatewayUsage: jest.fn() }));

// 模型地址解析与云端账户解析使用可断言的桩
jest.mock('../../utils/modelAddressCache', () => ({
  resolveGatewayModelAddressCached: jest.fn(async (address: string) => {
    const sep = address.indexOf(':');
    const providerId = address.slice(0, sep);
    const apiModelId = address.slice(sep + 1);
    return {
      providerId,
      apiModelId,
      uniqueModelId: `${providerId}::${apiModelId}`,
      provider: { id: providerId },
    };
  }),
}));
jest.mock('../../../inference/localEmbeddingProvider', () => ({
  embedTexts: jest.fn(),
}));
jest.mock('../../../core/attachmentTextExtraction', () => ({
  extractAttachmentText: jest.fn(async () => 'extracted document text'),
}));
jest.mock('../../../core/resolveAIAssistantRuntimeConfig', () => ({
  resolveRuntimeConfigForAccount: jest.fn(async () => ({
    providerKey: 'prov',
    accountId: 'acc-1',
    vendorId: 'custom',
    modelId: 'cloud-model',
    modelRef: 'prov/cloud-model',
    baseUrl: 'https://example.test',
    apiKey: 'cloud-key',
    apiProtocol: 'openai-completions',
    capabilities: {
      contextWindow: 1000,
      supportsTools: true,
      supportsReasoning: false,
      supportsVision: false,
    },
  })),
}));

// 上游系统轮次桩：记录运行时配置并输出固定响应
const mockStreamSystemTurn = jest.fn();
jest.mock('../../systemTurnCore', () => ({
  streamSystemTurn: (...args: unknown[]) => mockStreamSystemTurn(...args),
}));

import { LOCAL_LLM_UNAVAILABLE_MESSAGE } from '../../../../../../shared/localLlm/contracts';
import type { LocalLlmProviderAdapter } from '../../../../localLlm/LocalLlmProviderAdapter';
import { setActiveLocalLlmProviderAdapter } from '../../../../localLlm/LocalLlmProviderAdapterRegistry';
import { resolveRuntimeConfigForAccount } from '../../../core/resolveAIAssistantRuntimeConfig';
import { resolveGatewayModelAddressCached } from '../../utils/modelAddressCache';
import { buildPinnedGatewayApp } from '../localGatewayApp';
import { LocalGatewayFailoverState } from '../localGatewayFailover';
import {
  buildChatCompletionRequestFromCompletion,
  convertChatCompletionStreamToTextCompletion,
  convertChatCompletionToTextCompletion,
} from '../localGatewayCompletions';
import { convertGatewayRequestDocuments } from '../gatewayRequestDocuments';
import { embedTexts } from '../../../inference/localEmbeddingProvider';

const mockedEmbedTexts = embedTexts as jest.MockedFunction<typeof embedTexts>;

const API_KEY = 'sk-test-gateway';

// 构造 OpenAI Chat 网关应用
function buildApp() {
  return buildPinnedGatewayApp({
    gatewayId: 'gw-local',
    gatewayName: 'Local GW',
    providers: [
      {
        providerId: 'prov',
        providerLabel: 'Provider',
        priority: 1,
        models: [{ modelId: 'cloud-model', modelLabel: 'Cloud' }],
      },
    ],
    protocol: 'openai-chat',
    apiKey: API_KEY,
    lanEnabled: false,
    failoverState: new LocalGatewayFailoverState({
      errorThreshold: 3,
      cooldownMs: 60_000,
      disableProviderOnFailover: true,
    }),
  });
}

// 发送 OpenAI Chat 请求
function sendChat(app: ReturnType<typeof buildApp>, model: string): Promise<Response> {
  return app.handle(
    new Request('http://127.0.0.1:23400/v1/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${API_KEY}` },
      body: JSON.stringify({
        model,
        stream: false,
        messages: [{ role: 'user', content: 'hi' }],
      }),
    }),
  );
}

// 发送 legacy completions 请求
function sendCompletion(
  app: ReturnType<typeof buildApp>,
  model: string,
  stream: boolean,
): Promise<Response> {
  return app.handle(
    new Request('http://127.0.0.1:23400/v1/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${API_KEY}` },
      body: JSON.stringify({
        model,
        prompt: 'hi',
        stream,
      }),
    }),
  );
}

// 创建运行成功流式输出的系统轮次桩
function mockSuccessfulTurn(): void {
  mockStreamSystemTurn.mockImplementation(async () => ({
    streamResult: {
      fullStream: (async function* () {
        yield { type: 'text-delta', id: 't', text: 'hello' };
        yield { type: 'finish', finishReason: 'stop', totalUsage: { inputTokens: 1, outputTokens: 1 } };
      })(),
    },
    collectResult: async () => ({ text: 'hello', toolCalls: [], finishReason: 'stop' }),
  }));
}

describe('本地模型网关显式 local-llm 分支', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedEmbedTexts.mockReset();
    mockedEmbedTexts.mockImplementation(async (texts: string[]) =>
      texts.map((_text, index) => [index + 0.1, 0.2]),
    );
    mockSuccessfulTurn();
    setActiveLocalLlmProviderAdapter({
      hasModel: (modelId: string) => modelId === 'model-a',
      getModelCatalog: () => [
        {
          id: 'model-a',
          displayName: 'Model A',
        },
      ],
      ensureModelReady: jest.fn(async () => ({
        baseUrl: 'http://127.0.0.1:41000/v1',
        token: 'ephemeral-token',
        modelId: 'model-a',
        capabilities: {
          text: true,
          vision: false,
          toolCalling: true,
          streaming: true,
          reasoning: false,
          speculativeDecoding: false,
          lora: false,
        },
        contextLength: 8192,
      })),
      getProviderId: () => 'local-llm',
      getProviderLabel: () => '本地 LLM',
    } as unknown as LocalLlmProviderAdapter);
  });

  afterEach(() => {
    setActiveLocalLlmProviderAdapter(null);
  });

  it('local-llm 地址跳过云端账户与密钥解析并使用适配器动态端点', async () => {
    const response = await sendChat(buildApp(), 'local-llm:model-a');
    expect(response.status).toBe(200);
    expect(resolveGatewayModelAddressCached).not.toHaveBeenCalled();
    expect(resolveRuntimeConfigForAccount).not.toHaveBeenCalled();
    expect(mockStreamSystemTurn).toHaveBeenCalledTimes(1);
    const calledOptions = mockStreamSystemTurn.mock.calls[0][0] as {
      runtimeConfig: { providerKey: string; baseUrl: string; apiKey: string; apiProtocol: string };
    };
    expect(calledOptions.runtimeConfig).toMatchObject({
      providerKey: 'local-llm',
      baseUrl: 'http://127.0.0.1:41000/v1',
      apiKey: 'ephemeral-token',
      apiProtocol: 'openai-completions',
    });
  });

  it('普通地址仍走原有账户与密钥解析路径', async () => {
    const response = await sendChat(buildApp(), 'prov:cloud-model');
    expect(response.status).toBe(200);
    expect(resolveGatewayModelAddressCached).toHaveBeenCalledWith('prov:cloud-model');
    expect(resolveRuntimeConfigForAccount).toHaveBeenCalledWith('prov/cloud-model');
    const calledOptions = mockStreamSystemTurn.mock.calls[0][0] as {
      runtimeConfig: { providerKey: string; baseUrl: string };
    };
    expect(calledOptions.runtimeConfig).toMatchObject({
      providerKey: 'prov',
      baseUrl: 'https://example.test',
    });
  });

  it('本地模型不可用时返回统一不可用提示', async () => {
    setActiveLocalLlmProviderAdapter(null);
    const response = await sendChat(buildApp(), 'local-llm:model-a');
    expect(response.status).toBe(503);
    const text = await response.text();
    expect(text).toContain(LOCAL_LLM_UNAVAILABLE_MESSAGE);
    expect(resolveRuntimeConfigForAccount).not.toHaveBeenCalled();
  });

  it('本地引擎故障只返回统一提示，不透出底层 fault 与原始错误文本', async () => {
    mockStreamSystemTurn.mockRejectedValueOnce(
      new Error('chat_failed engine_secret_detail status=400'),
    );
    const response = await sendChat(buildApp(), 'local-llm:model-a');
    expect(response.status).toBeGreaterThanOrEqual(400);
    const text = await response.text();
    expect(text).toContain(LOCAL_LLM_UNAVAILABLE_MESSAGE);
    expect(text).not.toContain('engine_secret_detail');
    expect(text).not.toContain('chat_failed');
  });

  it('模型列表包含本地模型地址，不暴露临时端点与令牌', async () => {
    const response = await buildApp()
      .handle(
        new Request('http://127.0.0.1:23400/v1/models', {
          headers: { authorization: `Bearer ${API_KEY}` },
        }),
      );
    const text = await response.text();
    expect(text).toContain('local-llm:model-a');
    expect(text).toContain('local-llm');
    expect(text).not.toContain('41000');
    expect(text).not.toContain('ephemeral-token');
  });

  it('legacy completions 转为 chat 请求并返回 text_completion 响应', async () => {
    const response = await sendCompletion(buildApp(), 'local-llm:model-a', false);
    expect(response.status).toBe(200);
    const json = (await response.json()) as {
      object: string;
      choices: Array<{ text: string }>;
    };
    expect(json.object).toBe('text_completion');
    expect(json.choices[0].text).toBe('hello');
    expect(mockStreamSystemTurn).toHaveBeenCalledTimes(1);
  });

  it('legacy completions 流式响应转换 text_completion 分片', async () => {
    const response = await sendCompletion(buildApp(), 'local-llm:model-a', true);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    const text = await response.text();
    expect(text).toContain('"object":"text_completion"');
    expect(text).toContain('"text":"hello"');
    expect(text).toContain('data: [DONE]');
  });

  it('legacy completions 非流式支持 prompt 数组并合并 choices', async () => {
    const response = await buildApp().handle(
      new Request('http://127.0.0.1:23400/v1/completions', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${API_KEY}` },
        body: JSON.stringify({ model: 'local-llm:model-a', prompt: ['a', 'b'] }),
      }),
    );
    expect(response.status).toBe(200);
    const json = (await response.json()) as { choices: Array<{ text: string; index: number }> };
    expect(json.choices).toHaveLength(2);
    expect(json.choices.map((choice) => choice.index)).toEqual([0, 1]);
    expect(mockStreamSystemTurn).toHaveBeenCalledTimes(2);
  });

  it('legacy completions 流式拒绝 prompt 数组', async () => {
    const response = await buildApp().handle(
      new Request('http://127.0.0.1:23400/v1/completions', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${API_KEY}` },
        body: JSON.stringify({ model: 'local-llm:model-a', prompt: ['a', 'b'], stream: true }),
      }),
    );
    expect(response.status).toBe(400);
  });

  it('legacy completions 的 echo 会在回答前拼接原始 prompt', async () => {
    const response = await buildApp().handle(
      new Request('http://127.0.0.1:23400/v1/completions', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${API_KEY}` },
        body: JSON.stringify({
          model: 'local-llm:model-a',
          prompt: 'hi',
          echo: true,
        }),
      }),
    );
    expect(response.status).toBe(200);
    const json = (await response.json()) as { choices: Array<{ text: string }> };
    expect(json.choices[0].text).toBe('hihello');
  });

  it('legacy completions 数组 + echo 按各 prompt 拼接', async () => {
    const response = await buildApp().handle(
      new Request('http://127.0.0.1:23400/v1/completions', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${API_KEY}` },
        body: JSON.stringify({
          model: 'local-llm:model-a',
          prompt: ['a', 'b'],
          echo: true,
        }),
      }),
    );
    expect(response.status).toBe(200);
    const json = (await response.json()) as { choices: Array<{ text: string }> };
    expect(json.choices.map((choice) => choice.text)).toEqual(['ahello', 'bhello']);
  });

  it('legacy completions 请求体转换为单条 user chat 消息', () => {
    const converted = buildChatCompletionRequestFromCompletion({
      model: 'local-llm:model-a',
      prompt: 'hello prompt',
      max_tokens: 32,
      n: 2,
      stream: true,
    });
    expect(converted).toEqual({
      ok: true,
      stream: true,
      chatBody: {
        model: 'local-llm:model-a',
        messages: [{ role: 'user', content: 'hello prompt' }],
        stream: true,
        max_tokens: 32,
        n: 2,
      },
    });
  });

  it('legacy logprobs 映射为 chat logprobs 并转换回 legacy 结构', () => {
    const converted = buildChatCompletionRequestFromCompletion({
      model: 'local-llm:model-a',
      prompt: 'hello prompt',
      logprobs: 2,
    });
    expect(converted).toMatchObject({ ok: true, chatBody: { logprobs: true, top_logprobs: 2 } });
    const out = convertChatCompletionToTextCompletion(
      {
        id: 'chatcmpl-1',
        object: 'chat.completion',
        created: 1,
        model: 'local-llm:model-a',
        choices: [
          {
            index: 0,
            message: { role: 'assistant', content: 'Hi' },
            finish_reason: 'stop',
            logprobs: {
              content: [
                {
                  token: 'Hi',
                  logprob: -0.1,
                  top_logprobs: [{ token: 'Hi', logprob: -0.1 }],
                },
              ],
            },
          },
        ],
      },
      'local-llm:model-a',
    ) as { choices?: Array<{ logprobs?: unknown }> } | null;
    expect(out?.choices?.[0].logprobs).toEqual({
      tokens: ['Hi'],
      token_logprobs: [-0.1],
      top_logprobs: [{ Hi: -0.1 }],
      text_offset: [0],
    });
  });

  it('流式 chat 分片的 logprobs 也转换为 legacy 结构', async () => {
    const encoder = new TextEncoder();
    const source = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode(
            `data: ${JSON.stringify({
              id: 'chatcmpl-stream',
              object: 'chat.completion.chunk',
              created: 1,
              model: 'local-llm:model-a',
              choices: [
                {
                  index: 0,
                  delta: { content: 'Hi' },
                  finish_reason: null,
                  logprobs: { content: [{ token: 'Hi', logprob: -0.2, top_logprobs: [] }] },
                },
              ],
            })}\n\n`,
          ),
        );
        controller.enqueue(encoder.encode('data: [DONE]\n\n'));
        controller.close();
      },
    });
    const text = await new Response(
      convertChatCompletionStreamToTextCompletion(source, 'local-llm:model-a'),
    ).text();
    expect(text).toContain('"tokens":["Hi"]');
    expect(text).toContain('"token_logprobs":[-0.2]');
    expect(text).toContain('data: [DONE]');
  });

  it('embeddings 按 OpenAI 列表返回本地 embedding 向量', async () => {
    const response = await buildApp().handle(
      new Request('http://127.0.0.1:23400/v1/embeddings', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${API_KEY}` },
        body: JSON.stringify({ model: 'local-embedding', input: ['one', 'two'] }),
      }),
    );
    expect(response.status).toBe(200);
    const json = (await response.json()) as {
      object: string;
      data: Array<{ object: string; index: number; embedding: number[] }>;
    };
    expect(json.object).toBe('list');
    expect(json.data).toHaveLength(2);
    expect(json.data[0]).toMatchObject({ object: 'embedding', index: 0, embedding: [0.1, 0.2] });
    expect(mockedEmbedTexts).toHaveBeenCalledWith(['one', 'two'], expect.any(AbortSignal));
  });

  it('embeddings 拒绝非字符串输入并统一映射服务失败', async () => {
    const invalid = await buildApp().handle(
      new Request('http://127.0.0.1:23400/v1/embeddings', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${API_KEY}` },
        body: JSON.stringify({ model: 'local-embedding', input: [1, 2] }),
      }),
    );
    expect(invalid.status).toBe(400);
    mockedEmbedTexts.mockRejectedValueOnce(new Error('worker failed secret'));
    const failed = await buildApp().handle(
      new Request('http://127.0.0.1:23400/v1/embeddings', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${API_KEY}` },
        body: JSON.stringify({ model: 'local-embedding', input: 'one' }),
      }),
    );
    expect(failed.status).toBe(503);
    expect(await failed.text()).toContain('Embedding service unavailable');
  });

  it('chat file / anthropic document / responses input_file 转为文本块', async () => {
    const chat = await convertGatewayRequestDocuments({
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: 'read this' },
            { type: 'file', file: { filename: 'note.txt', file_data: Buffer.from('hello').toString('base64') } },
          ],
        },
      ],
    });
    expect(chat.ok).toBe(true);
    if (chat.ok) {
      expect(JSON.stringify(chat.body)).toContain('{"type":"text","text":"extracted document text"}');
    }
    const anthropic = await convertGatewayRequestDocuments({
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'document',
              title: 'note.txt',
              source: { type: 'base64', media_type: 'text/plain', data: Buffer.from('hello').toString('base64') },
            },
          ],
        },
      ],
    });
    expect(anthropic.ok).toBe(true);
    if (anthropic.ok) {
      expect(JSON.stringify(anthropic.body)).toContain('extracted document text');
    }
    const responses = await convertGatewayRequestDocuments({
      input: [
        {
          type: 'message',
          role: 'user',
          content: [
            { type: 'input_text', text: 'read this' },
            { type: 'input_file', filename: 'note.txt', file_data: Buffer.from('hello').toString('base64') },
          ],
        },
      ],
    });
    expect(responses.ok).toBe(true);
    if (responses.ok) {
      expect(JSON.stringify(responses.body)).toContain('{"type":"input_text","text":"extracted document text"}');
    }
  });

  it('pptx 文档按幻灯片提取文本', async () => {
    const JSZip = (await import('jszip')).default;
    const zip = new JSZip();
    zip.file('ppt/slides/slide1.xml', '<p:sld><a:t>Hello &amp; welcome</a:t></p:sld>');
    zip.file('ppt/slides/slide2.xml', '<p:sld><a:t>Second slide</a:t></p:sld>');
    const bytes = await zip.generateAsync({ type: 'nodebuffer' });
    const converted = await convertGatewayRequestDocuments({
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'file',
              file: { filename: 'deck.pptx', file_data: bytes.toString('base64') },
            },
          ],
        },
      ],
    });
    expect(converted.ok).toBe(true);
    if (converted.ok) {
      expect(JSON.stringify(converted.body)).toContain('Hello & welcome');
      expect(JSON.stringify(converted.body)).toContain('Second slide');
    }
  });
});
