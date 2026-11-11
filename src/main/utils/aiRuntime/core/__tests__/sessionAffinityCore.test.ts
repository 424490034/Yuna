/**
 * @jest-environment node
 */
// info 会话亲和请求头构造单元测试
// info 覆盖：支持端点识别、协议与缓存开关门控、缺省不注入

import {
  buildSessionAffinityHeaders,
  isSessionAffinityProvider,
} from '../sessionAffinityCore';

describe('isSessionAffinityProvider', () => {
  it('识别 Morph 端点与厂商标识', () => {
    expect(isSessionAffinityProvider({ baseUrl: 'https://api.morphllm.com/v1' })).toBe(true);
    expect(isSessionAffinityProvider({ vendorId: 'morph' })).toBe(true);
  });

  it('其他端点或未配置时不识别', () => {
    expect(isSessionAffinityProvider({ baseUrl: 'https://api.example.com/v1' })).toBe(false);
    expect(isSessionAffinityProvider({})).toBe(false);
  });
});

describe('buildSessionAffinityHeaders', () => {
  it('支持端点 + chat completions 时注入 x-session-id', () => {
    expect(
      buildSessionAffinityHeaders({
        baseUrl: 'https://api.morphllm.com/v1',
        apiProtocol: 'openai-completions',
        sessionId: 'thread-1',
      }),
    ).toEqual({ 'x-session-id': 'thread-1' });
  });

  it('显式 promptCacheKey 优先于会话 id', () => {
    expect(
      buildSessionAffinityHeaders({
        vendorId: 'morph',
        apiProtocol: 'openai-completions',
        sessionId: 'thread-1',
        promptCacheKey: 'shared-key',
      }),
    ).toEqual({ 'x-session-id': 'shared-key' });
  });

  it('缓存关闭、协议不匹配、端点不支持或缺会话 id 时不注入', () => {
    const base = {
      baseUrl: 'https://api.morphllm.com/v1',
      apiProtocol: 'openai-completions',
      sessionId: 'thread-1',
    };
    expect(buildSessionAffinityHeaders({ ...base, cacheRetention: 'none' })).toEqual({});
    expect(buildSessionAffinityHeaders({ ...base, apiProtocol: 'anthropic-messages' })).toEqual({});
    expect(
      buildSessionAffinityHeaders({ ...base, baseUrl: 'https://api.example.com/v1' }),
    ).toEqual({});
    expect(
      buildSessionAffinityHeaders({ ...base, sessionId: '   ', promptCacheKey: undefined }),
    ).toEqual({});
  });
});
