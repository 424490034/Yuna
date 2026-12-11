/**
 * @jest-environment node
 */
// info 本地模型网关 Gemini 入站集成测试：走真实路由/转换器/SSE 适配器，仅桩掉上游运行时

// info Elysia Node 适配器依赖 ESM-only 的 crossws，Jest 下桩为不指定适配器，改用默认 Web 适配器走 app.handle
jest.mock('@elysia/node', () => ({
  node: () => undefined,
}));

// info mime@4 为 ESM-only，转换器仅用它推断媒体类型，桩掉以适配 Jest CommonJS
jest.mock('mime', () => ({
  __esModule: true,
  default: { getType: () => 'application/octet-stream' },
}));

jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info 用量落账桩（避免触碰 electron-store）
jest.mock('../localGatewayUsage', () => ({
  recordLocalGatewayUsage: jest.fn(),
}));

// info 模型地址解析桩：从 providerId:modelId 还原地址
jest.mock('../../utils/modelAddressCache', () => ({
  resolveGatewayModelAddressCached: jest.fn(async (modelAddress: string) => {
    const sep = modelAddress.indexOf(':');
    const providerId = modelAddress.slice(0, sep);
    const apiModelId = modelAddress.slice(sep + 1);
    return {
      providerId,
      apiModelId,
      uniqueModelId: `${providerId}::${apiModelId}`,
      provider: { id: providerId },
    };
  }),
}));

// info 账户运行时配置桩
jest.mock('../../../core/resolveAIAssistantRuntimeConfig', () => ({
  resolveRuntimeConfigForAccount: jest.fn(async () => ({
    providerKey: 'prov',
    accountId: 'acc-1',
    vendorId: 'custom',
    modelId: 'gemini-2.5-pro',
    modelRef: 'prov/gemini-2.5-pro',
    baseUrl: 'https://example.test',
    apiKey: 'upstream-key',
    apiProtocol: 'openai-completions',
    capabilities: {
      contextWindow: 1000,
      supportsTools: true,
      supportsReasoning: false,
      supportsVision: false,
      temperatureRange: [0, 1],
      supportsTopP: true,
      supportsTopK: false,
    },
  })),
}));

// info 上游系统轮次桩：按用例注入 fullStream 事件
const mockStreamParts: unknown[] = [];
jest.mock('../../systemTurnCore', () => ({
  streamSystemTurn: jest.fn(async () => ({
    streamResult: {
      fullStream: (async function* () {
        for (const part of mockStreamParts) {
          yield part;
        }
      })(),
    },
    collectResult: async () => ({ text: 'hello', toolCalls: [], finishReason: 'stop' }),
  })),
}));

import { buildPinnedGatewayApp } from '../localGatewayApp';
import { LocalGatewayFailoverState } from '../localGatewayFailover';

const API_KEY = 'sk-test-gateway';

// info 构建仅含单个 Gemini 模型的网关应用
function buildGeminiApp() {
  return buildPinnedGatewayApp({
    gatewayId: 'gw-1',
    gatewayName: 'Gemini GW',
    providers: [
      {
        providerId: 'prov',
        providerLabel: 'Provider',
        priority: 1,
        models: [{ modelId: 'gemini-2.5-pro', modelLabel: 'Gemini 2.5 Pro' }],
      },
    ],
    protocol: 'gemini',
    apiKey: API_KEY,
    lanEnabled: false,
    failoverState: new LocalGatewayFailoverState({
      errorThreshold: 3,
      cooldownMs: 60_000,
      disableProviderOnFailover: true,
    }),
  });
}

// info 发送 Gemini 请求
function sendGemini(
  app: ReturnType<typeof buildGeminiApp>,
  method: string,
  body: unknown,
  options: { apiKey?: string; model?: string } = {},
): Promise<Response> {
  return app.handle(
    new Request(
      `http://127.0.0.1:23400/v1beta/models/${options.model ?? 'gemini-2.5-pro'}:${method}`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-goog-api-key': options.apiKey ?? API_KEY,
        },
        body: JSON.stringify(body),
      },
    ),
  );
}

beforeEach(() => {
  mockStreamParts.length = 0;
});

describe('本地模型网关 Gemini 入站', () => {
  // info generateContent 非流式：真实转换器 + 真实适配器完成入站到出站闭环
  it('generateContent 返回 Gemini 结构与正文', async () => {
    mockStreamParts.push(
      { type: 'text-delta', text: 'hello ' },
      { type: 'text-delta', text: 'world' },
      { type: 'finish', finishReason: 'stop', totalUsage: { inputTokens: 3, outputTokens: 2, totalTokens: 5 } },
    );

    const response = await sendGemini(buildGeminiApp(), 'generateContent', {
      contents: [{ role: 'user', parts: [{ text: 'hi' }] }],
    });

    expect(response.status).toBe(200);
    const json = (await response.json()) as {
      candidates: Array<{ content: { parts: Array<{ text?: string }> }; finishReason: string }>;
      usageMetadata: { promptTokenCount: number; candidatesTokenCount: number };
    };
    expect(json.candidates[0].content.parts.map((part) => part.text).join('')).toBe('hello world');
    expect(json.candidates[0].finishReason).toBe('STOP');
    expect(json.usageMetadata.promptTokenCount).toBe(3);
    expect(json.usageMetadata.candidatesTokenCount).toBe(2);
  });

  // info streamGenerateContent 流式：SSE 逐帧输出并带终止帧
  it('streamGenerateContent 返回 SSE 且包含正文与终止帧', async () => {
    mockStreamParts.push(
      { type: 'text-delta', text: 'hello' },
      { type: 'finish', finishReason: 'stop', totalUsage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 } },
    );

    const response = await sendGemini(buildGeminiApp(), 'streamGenerateContent', {
      contents: [{ role: 'user', parts: [{ text: 'hi' }] }],
    });

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    const text = await response.text();
    expect(text).toContain('"text":"hello"');
    expect(text).toContain('"finishReason":"STOP"');
  });

  // info countTokens 本地估算，不触发上游
  it('countTokens 返回本地估算 token 数', async () => {
    const response = await sendGemini(buildGeminiApp(), 'countTokens', {
      contents: [{ role: 'user', parts: [{ text: 'hello world' }] }],
    });

    expect(response.status).toBe(200);
    const json = (await response.json()) as { totalTokens: number };
    expect(json.totalTokens).toBeGreaterThan(0);
  });

  // info 非允许模型返回 Gemini 方言 400
  it('非允许模型返回 400 错误信封', async () => {
    const denied = await sendGemini(
      buildGeminiApp(),
      'generateContent',
      { contents: [{ role: 'user', parts: [{ text: 'hi' }] }] },
      { model: 'unknown-model' },
    );

    expect(denied.status).toBe(400);
    const json = (await denied.json()) as { error: { code: number; status: string } };
    expect(json.error.code).toBe(400);
    expect(json.error.status).toBe('INVALID_ARGUMENT');
  });

  // info 缺失凭据返回 401
  it('缺失 API Key 返回 401', async () => {
    const response = await sendGemini(
      buildGeminiApp(),
      'generateContent',
      { contents: [{ role: 'user', parts: [{ text: 'hi' }] }] },
      { apiKey: '' },
    );

    expect(response.status).toBe(401);
  });
});

// info 构建仅含单个 Responses 模型的网关应用
function buildResponsesApp() {
  return buildPinnedGatewayApp({
    gatewayId: 'gw-2',
    gatewayName: 'Responses GW',
    providers: [
      {
        providerId: 'prov',
        providerLabel: 'Provider',
        priority: 1,
        models: [{ modelId: 'gpt-4o', modelLabel: 'GPT-4o' }],
      },
    ],
    protocol: 'openai-responses',
    apiKey: API_KEY,
    lanEnabled: false,
    failoverState: new LocalGatewayFailoverState({
      errorThreshold: 3,
      cooldownMs: 60_000,
      disableProviderOnFailover: true,
    }),
  });
}

// info 发送 OpenAI Responses 请求
function sendResponses(
  app: ReturnType<typeof buildResponsesApp>,
  body: unknown,
): Promise<Response> {
  return app.handle(
    new Request('http://127.0.0.1:23400/v1/responses', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${API_KEY}`,
      },
      body: JSON.stringify(body),
    }),
  );
}

describe('本地模型网关 OpenAI Responses 入站', () => {
  // info 回归：Responses 扁平工具结构曾触发 undefined.name，导致带工具的请求返回 400
  it('带 Responses 扁平 tools 的请求返回正常输出', async () => {
    mockStreamParts.push(
      { type: 'text-delta', text: 'hello' },
      { type: 'finish', finishReason: 'stop', totalUsage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 } },
    );

    const response = await sendResponses(buildResponsesApp(), {
      model: 'gpt-4o',
      input: 'hi',
      stream: false,
      tools: [
        {
          type: 'function',
          name: 'get_weather',
          description: 'weather',
          parameters: { type: 'object', properties: {} },
        },
      ],
    });

    expect(response.status).toBe(200);
    const json = (await response.json()) as {
      output: Array<{ content: Array<{ text: string }> }>;
    };
    expect(json.output[0].content[0].text).toBe('hello');
  });
});

// info 多供应商双模型网关（同模型名挂在两个供应商下）
function buildMultiProviderApp() {
  return buildPinnedGatewayApp({
    gatewayId: 'gw-3',
    gatewayName: 'Multi GW',
    providers: [
      {
        providerId: 'high',
        providerLabel: 'High',
        priority: 1,
        models: [{ modelId: 'glm-5', modelLabel: 'GLM-5' }],
      },
      {
        providerId: 'low',
        providerLabel: 'Low',
        priority: 2,
        models: [{ modelId: 'glm-5', modelLabel: 'GLM-5' }],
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

describe('本地模型网关模型列表与地址路由', () => {
  // info /v1/models 返回裸模型名（客户端原样回传走裸名路由：优先级锚定 + 降级）
  it('模型列表返回裸模型名（同名去重）', async () => {
    const app = buildMultiProviderApp();
    const response = await app.handle(
      new Request('http://127.0.0.1:23400/v1/models', {
        headers: { authorization: `Bearer ${API_KEY}` },
      }),
    );
    expect(response.status).toBe(200);
    const json = (await response.json()) as {
      data: Array<{ id: string; display_name?: string; owned_by?: string }>;
    };
    // info 两个供应商声明同名模型：裸名去重只出一个，owned_by 记首个声明供应商
    expect(json.data.map((item) => item.id)).toEqual(['glm-5']);
    expect(json.data[0].display_name).toBe('GLM-5');
    expect(json.data[0].owned_by).toBe('high');
  });

  // info 裸名 model 走锚定/优先级路由（不锁定供应商）
  it('裸名 model 按优先级路由', async () => {
    mockStreamParts.push(
      { type: 'text-delta', text: 'ok' },
      { type: 'finish', finishReason: 'stop', totalUsage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 } },
    );
    const app = buildMultiProviderApp();
    const response = await app.handle(
      new Request('http://127.0.0.1:23400/v1/chat/completions', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${API_KEY}`,
        },
        body: JSON.stringify({ model: 'glm-5', messages: [{ role: 'user', content: 'hi' }] }),
      }),
    );
    expect(response.status).toBe(200);
    const { resolveGatewayModelAddressCached } = (jest.requireMock(
      '../../utils/modelAddressCache',
    ) as { resolveGatewayModelAddressCached: jest.Mock });
    // info 上游按优先级最高的供应商解析（high）
    expect(resolveGatewayModelAddressCached).toHaveBeenCalledWith('high:glm-5');
  });

  // info 地址型 model 锁定供应商路由（显式构造 providerId:modelId，优先级低也按锁定走）
  it('地址型 model 锁定指定供应商路由', async () => {
    mockStreamParts.push(
      { type: 'text-delta', text: 'ok' },
      { type: 'finish', finishReason: 'stop', totalUsage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 } },
    );
    const app = buildMultiProviderApp();
    const response = await app.handle(
      new Request('http://127.0.0.1:23400/v1/chat/completions', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${API_KEY}`,
        },
        body: JSON.stringify({ model: 'low:glm-5', messages: [{ role: 'user', content: 'hi' }] }),
      }),
    );
    expect(response.status).toBe(200);
    const { resolveGatewayModelAddressCached } = (jest.requireMock(
      '../../utils/modelAddressCache',
    ) as { resolveGatewayModelAddressCached: jest.Mock });
    // info 上游按锁定供应商解析（low 而非优先级高的 high）
    expect(resolveGatewayModelAddressCached).toHaveBeenCalledWith('low:glm-5');
  });

  // info 锁定组合不存在返回 400
  it('地址指向未绑定组合返回 400', async () => {
    const app = buildMultiProviderApp();
    const response = await app.handle(
      new Request('http://127.0.0.1:23400/v1/chat/completions', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${API_KEY}`,
        },
        body: JSON.stringify({ model: 'high:missing', messages: [{ role: 'user', content: 'hi' }] }),
      }),
    );
    expect(response.status).toBe(400);
  });
});

// info 身份注入集成（opencode-go 配方 + 会话头默认填充开关）
function buildIdentityApp(identityFillSession?: boolean) {
  return buildPinnedGatewayApp({
    gatewayId: 'gw-identity',
    gatewayName: 'Identity GW',
    providers: [
      {
        providerId: 'go',
        providerLabel: 'Go Provider',
        priority: 1,
        models: [
          {
            modelId: 'glm-5',
            modelLabel: 'GLM-5',
            providerIdentity: 'opencode-go',
            ...(identityFillSession === false ? { identityFillSession: false } : {}),
          },
        ],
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

// info 发送 chat 请求（可带自定义入站头）
function sendChat(
  app: ReturnType<typeof buildIdentityApp>,
  inboundHeaders: Record<string, string> = {},
): Promise<Response> {
  return app.handle(
    new Request('http://127.0.0.1:23400/v1/chat/completions', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${API_KEY}`,
        ...inboundHeaders,
      },
      body: JSON.stringify({ model: 'glm-5', messages: [{ role: 'user', content: 'hi' }] }),
    }),
  );
}

// info 从上游调用侧捕获 runtimeConfig.headers（经 streamSystemTurn 桩透传）
function lastRuntimeConfigHeaders(): Record<string, string> {
  const { streamSystemTurn } = jest.requireMock('../../systemTurnCore') as {
    streamSystemTurn: jest.Mock;
  };
  const params = streamSystemTurn.mock.calls.at(-1)?.[0] as
    | { runtimeConfig?: { headers?: Record<string, string> } }
    | undefined;
  return params?.runtimeConfig?.headers ?? {};
}

describe('本地模型网关身份注入', () => {
  beforeEach(() => {
    mockStreamParts.push(
      { type: 'text-delta', text: 'ok' },
      { type: 'finish', finishReason: 'stop', totalUsage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 } },
    );
  });

  it('opencode-go 绑定默认填充：无会话头请求注入稳定 ses_ 会话头与 UA', async () => {
    const first = await sendChat(buildIdentityApp());
    expect(first.status).toBe(200);
    const firstHeaders = lastRuntimeConfigHeaders();
    expect(firstHeaders['User-Agent']).toMatch(/^opencode\//);
    expect(firstHeaders['x-opencode-session']).toMatch(/^ses_/);

    const second = await sendChat(buildIdentityApp());
    expect(second.status).toBe(200);
    const secondHeaders = lastRuntimeConfigHeaders();
    // info 同请求形态派生同一会话头（兜底伪会话稳定）
    expect(secondHeaders['x-opencode-session']).toBe(firstHeaders['x-opencode-session']);
  });

  it('客户端携带约定头时按其派生会话头', async () => {
    const response = await sendChat(buildIdentityApp(), { 'x-yuna-session': 'conv-77' });
    expect(response.status).toBe(200);
    expect(lastRuntimeConfigHeaders()['x-opencode-session']).toMatch(/^ses_/);
  });

  it('显式关闭默认填充且无会话头：不下发身份头', async () => {
    const response = await sendChat(buildIdentityApp(false));
    expect(response.status).toBe(200);
    expect(lastRuntimeConfigHeaders()['x-opencode-session']).toBeUndefined();
    expect(lastRuntimeConfigHeaders()['User-Agent']).toBeUndefined();
  });
});
