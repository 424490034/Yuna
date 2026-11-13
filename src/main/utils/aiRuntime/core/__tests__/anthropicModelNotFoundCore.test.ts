/**
 * Anthropic 模型级 404 识别核心单测
 *
 * @jest-environment node
 */

import {
  extractRequestModelFromBody,
  isAnthropicModelNotFoundForRequest,
  isAnthropicModelNotFoundResponse,
  isAnthropicProvider,
  parseAnthropicModelNotFoundId,
} from '../anthropicModelNotFoundCore';

/** 构造 Anthropic 官方模型不存在错误信封 */
function modelNotFoundBody(modelId: string): string {
  return JSON.stringify({
    type: 'error',
    error: { type: 'not_found_error', message: `model: ${modelId}` },
  });
}

describe('parseAnthropicModelNotFoundId', () => {
  it('解析官方模型不存在信封', () => {
    expect(parseAnthropicModelNotFoundId(modelNotFoundBody('claude-x'))).toBe('claude-x');
  });

  it('允许前后包裹文本（SDK 错误消息携带状态前缀）', () => {
    const text = `Request failed with status 404: ${modelNotFoundBody('claude-y')} (retry later)`;
    expect(parseAnthropicModelNotFoundId(text)).toBe('claude-y');
  });

  it('非模型级 404 / 非 JSON / 其它错误类型一律不命中', () => {
    expect(
      parseAnthropicModelNotFoundId(
        JSON.stringify({ type: 'error', error: { type: 'not_found_error', message: 'thread: t1' } }),
      ),
    ).toBeUndefined();
    expect(
      parseAnthropicModelNotFoundId(
        JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: 'model: x' } }),
      ),
    ).toBeUndefined();
    expect(parseAnthropicModelNotFoundId('not json')).toBeUndefined();
    expect(parseAnthropicModelNotFoundId('')).toBeUndefined();
  });
});

describe('isAnthropicModelNotFoundResponse', () => {
  it('仅当信封模型与请求模型完全一致时命中', () => {
    const body = modelNotFoundBody('claude-x');
    expect(isAnthropicModelNotFoundResponse(body, 'claude-x')).toBe(true);
    expect(isAnthropicModelNotFoundResponse(body, 'claude-y')).toBe(false);
    expect(isAnthropicModelNotFoundResponse(body, undefined)).toBe(false);
  });
});

describe('isAnthropicProvider', () => {
  it('识别官方与 Claude 兼容标识', () => {
    expect(isAnthropicProvider('anthropic')).toBe(true);
    expect(isAnthropicProvider('anthropic-compatible')).toBe(true);
    expect(isAnthropicProvider('claude')).toBe(true);
    expect(isAnthropicProvider('openai')).toBe(false);
  });
});

describe('extractRequestModelFromBody', () => {
  it('从 JSON 请求体读取 model', () => {
    const body = new TextEncoder().encode(JSON.stringify({ model: 'claude-x' })).buffer;
    expect(extractRequestModelFromBody(body)).toBe('claude-x');
  });

  it('非 JSON / 缺字段 / 空体返回 undefined', () => {
    expect(extractRequestModelFromBody(undefined)).toBeUndefined();
    expect(extractRequestModelFromBody(new ArrayBuffer(0))).toBeUndefined();
    expect(
      extractRequestModelFromBody(new TextEncoder().encode('not-json').buffer),
    ).toBeUndefined();
    expect(
      extractRequestModelFromBody(new TextEncoder().encode('{"messages":[]}').buffer),
    ).toBeUndefined();
  });
});

describe('isAnthropicModelNotFoundForRequest', () => {
  /** 构造携带模型 id 的请求体 */
  const requestBody = (modelId: string): ArrayBuffer =>
    new TextEncoder().encode(JSON.stringify({ model: modelId })).buffer;

  it('状态 404、Anthropic 且模型一致时命中', async () => {
    const hit = await isAnthropicModelNotFoundForRequest({
      status: 404,
      providerId: 'anthropic',
      body: requestBody('claude-x'),
      readText: async () => modelNotFoundBody('claude-x'),
    });
    expect(hit).toBe(true);
  });

  it('状态 / provider / 模型任一不符时不命中', async () => {
    const text = async (): Promise<string> => modelNotFoundBody('claude-x');
    expect(
      await isAnthropicModelNotFoundForRequest({
        status: 400,
        providerId: 'anthropic',
        body: requestBody('claude-x'),
        readText: text,
      }),
    ).toBe(false);
    expect(
      await isAnthropicModelNotFoundForRequest({
        status: 404,
        providerId: 'openai',
        body: requestBody('claude-x'),
        readText: text,
      }),
    ).toBe(false);
    expect(
      await isAnthropicModelNotFoundForRequest({
        status: 404,
        providerId: 'anthropic',
        body: requestBody('claude-y'),
        readText: text,
      }),
    ).toBe(false);
  });

  it('读取响应文本失败时按未命中处理', async () => {
    const hit = await isAnthropicModelNotFoundForRequest({
      status: 404,
      providerId: 'anthropic',
      body: requestBody('claude-x'),
      readText: async () => {
        throw new Error('read failed');
      },
    });
    expect(hit).toBe(false);
  });
});
