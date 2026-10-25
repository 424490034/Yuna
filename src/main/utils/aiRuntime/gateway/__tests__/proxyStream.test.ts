/**
 * @jest-environment node
 */
// info 网关请求/响应协议接线单测：协议适配器选择、错误信封、模型地址缓存入口
jest.mock('../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

jest.mock('../../core/resolveAIAssistantRuntimeConfig', () => ({
  resolveRuntimeConfigForAccount: jest.fn(async () => undefined),
}));

jest.mock('../../agents/SystemAiAgent', () => ({
  SystemAiAgent: {
    getInstance: jest.fn(() => ({})),
  },
}));

jest.mock('../adapters', () => ({
  MessageConverterFactory: { create: jest.fn() },
  StreamAdapterFactory: {
    createAdapter: jest.fn(),
    getFormatter: jest.fn(),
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

import { processMessage } from '../proxyStream';

// info 读取 JSON 错误响应
async function readError(response: Response): Promise<Record<string, unknown>> {
  return (await response.json()) as Record<string, unknown>;
}

describe('processMessage 协议接线', () => {
  beforeEach(() => {
    mockResolveCached.mockClear();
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
