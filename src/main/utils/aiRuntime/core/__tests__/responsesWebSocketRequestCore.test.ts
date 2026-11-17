/**
 * @jest-environment node
 */
// info responsesWebSocketRequestCore 单元测试 — 代理/trace 门控、鉴权选择与指纹、文件引用改写

import {
  clearAuthRotationState,
  createAuthRotationSelector,
} from '../authRotationFetch';
import { makeProviderFileMarker } from '../providerFileReferenceCore';
import { responsesWebSocketAuthFingerprint } from '../responsesWebSocketPoolCore';
import {
  prepareResponsesWebSocketRequest,
  resolveResponsesWebSocketEligibility,
} from '../responsesWebSocketRequestCore';

const PROVIDER = 'openai-ws-test';
const BASE_HEADERS = {
  'Content-Type': 'application/json',
  Accept: 'text/event-stream',
  Authorization: 'Bearer key-a',
};

describe('resolveResponsesWebSocketEligibility', () => {
  it('无代理且未开启 trace：允许 WebSocket', () => {
    expect(resolveResponsesWebSocketEligibility({ traceEnabled: false })).toEqual({
      eligible: true,
    });
  });

  it('配置代理：禁用 WebSocket（回退 fetch 代理链路）', () => {
    expect(
      resolveResponsesWebSocketEligibility({ proxyUrl: ' http://127.0.0.1:7890 ', traceEnabled: false }),
    ).toEqual({ eligible: false, reason: 'proxy' });
  });

  it('trace 偏好开启：禁用 WebSocket（回退 fetch trace 链路）', () => {
    expect(resolveResponsesWebSocketEligibility({ traceEnabled: true })).toEqual({
      eligible: false,
      reason: 'trace',
    });
  });

  it('系统/PAC 代理命中：禁用 WebSocket（避免绕过默认会话代理）', () => {
    expect(
      resolveResponsesWebSocketEligibility({ traceEnabled: false, systemProxyActive: true }),
    ).toEqual({ eligible: false, reason: 'proxy' });
  });

  it('系统/PAC 代理未命中：保持 WebSocket 可用', () => {
    expect(
      resolveResponsesWebSocketEligibility({ traceEnabled: false, systemProxyActive: false }),
    ).toEqual({ eligible: true });
  });
});

describe('prepareResponsesWebSocketRequest', () => {
  afterEach(() => {
    clearAuthRotationState();
  });

  it('鉴权选择命中兄弟账户：改写鉴权头并更新鉴权指纹', () => {
    const keys = ['key-a', 'key-b'];
    // info 主 Key 冷却后选择器切换到健康账户，模拟轮转前置状态
    const selector = createAuthRotationSelector(PROVIDER, keys);
    selector?.markFailure('key-a');

    const prepared = prepareResponsesWebSocketRequest({
      provider: PROVIDER,
      url: 'https://example.com/v1/responses',
      apiKey: 'key-a',
      apiKeys: keys,
      baseHeaders: BASE_HEADERS,
      buildBody: () => ({ type: 'response.create', model: 'gpt-5' }),
    });

    expect(prepared.accountKey).toBe('key-b');
    expect(prepared.headers.authorization).toBe('Bearer key-b');
    expect(prepared.authFingerprint).toBe(
      responsesWebSocketAuthFingerprint({
        provider: PROVIDER,
        accountKey: 'key-b',
        headers: prepared.headers,
      }),
    );
    expect(prepared.authFingerprint).not.toContain('key-b');
  });

  it('单 Key 保持原鉴权头', () => {
    const prepared = prepareResponsesWebSocketRequest({
      provider: PROVIDER,
      url: 'https://example.com/v1/responses',
      apiKey: 'key-a',
      baseHeaders: BASE_HEADERS,
      buildBody: () => ({ type: 'response.create', model: 'gpt-5' }),
    });

    expect(prepared.accountKey).toBe('key-a');
    expect(prepared.headers.authorization).toBe('Bearer key-a');
  });

  it('provider 文件占位 URL 改写为原生 file_id（与 fetch 同一实现）', () => {
    const marker = makeProviderFileMarker('openai', 'file-123');
    const prepared = prepareResponsesWebSocketRequest({
      provider: PROVIDER,
      url: 'https://example.com/v1/responses',
      apiKey: 'key-a',
      baseHeaders: BASE_HEADERS,
      buildBody: () => ({
        type: 'response.create',
        model: 'gpt-5',
        input: [
          {
            type: 'message',
            role: 'user',
            content: [{ type: 'input_image', image_url: marker }],
          },
        ],
      }),
    });

    const input = prepared.payload.input as Array<{
      content: Array<Record<string, unknown>>;
    }>;
    const image = input[0].content[0];
    expect(image).not.toHaveProperty('image_url');
    expect(image.file_id).toBe('file-123');
  });

  it('无占位 URL 时载荷保持原样', () => {
    const body = { type: 'response.create', model: 'gpt-5', input: [] };
    const prepared = prepareResponsesWebSocketRequest({
      provider: PROVIDER,
      url: 'https://example.com/v1/responses',
      apiKey: 'key-a',
      baseHeaders: BASE_HEADERS,
      buildBody: () => body,
    });

    expect(prepared.payload).toBe(body);
  });
});
