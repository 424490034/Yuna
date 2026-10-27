/**
 * 连接预热核心单测。
 *
 * 口径：
 * - 能力位声明 + provider 自身端点二者齐备才预热（缺省零网络行为）；
 * - 预热目标优先取请求真实到达的 origin，错误边界内解析；
 * - 同 origin 30s 节流；预热失败静默，不影响主链路。
 *
 * @jest-environment node
 */

import {
  lastDispatchOrigin,
  prewarmModelConnection,
  recordDispatchOrigin,
  resolvePrewarmOrigin,
  resetConnectionPrewarmForTesting,
} from '../connectionPrewarmCore';
import type { ModelCapabilities } from '../types';

/** 构造能力位（仅关注预热声明，其余取安全缺省） */
function caps(over: Partial<ModelCapabilities> = {}): ModelCapabilities {
  return {
    contextWindow: 200_000,
    supportsTools: true,
    supportsReasoning: false,
    supportsVision: false,
    ...over,
  };
}

/** 构造记录请求的 fetch 替身 */
function captureFetch(): {
  calls: Array<{ method: string; url: string; headers: Record<string, string> }>;
  fetch: (url: string | URL | Request, init?: RequestInit) => Promise<Response>;
} {
  const calls: Array<{ method: string; url: string; headers: Record<string, string> }> = [];
  const fetch = async (url: string | URL | Request, init?: RequestInit): Promise<Response> => {
    calls.push({
      method: init?.method ?? 'GET',
      url: typeof url === 'string' ? url : url instanceof URL ? url.href : url.url,
      headers: init?.headers ? Object.fromEntries(new Headers(init.headers).entries()) : {},
    });
    return new Response(null, { status: 405 });
  };
  return { calls, fetch };
}

afterEach(() => resetConnectionPrewarmForTesting());

describe('resolvePrewarmOrigin（目标解析，错误边界内）', () => {
  it('声明预热 + 官方端点时解析出 origin', () => {
    expect(
      resolvePrewarmOrigin({
        vendorId: 'anthropic',
        capabilities: caps({ supportsConnectionPrewarm: true }),
        url: 'https://api.anthropic.com/v1/messages',
      }),
    ).toBe('https://api.anthropic.com');
  });

  it('未声明预热或非官方端点时不预热（返回 undefined）', () => {
    expect(
      resolvePrewarmOrigin({
        vendorId: 'anthropic',
        capabilities: caps(),
        url: 'https://api.anthropic.com/v1/messages',
      }),
    ).toBeUndefined();
    expect(
      resolvePrewarmOrigin({
        vendorId: 'anthropic',
        capabilities: caps({ supportsConnectionPrewarm: true }),
        url: 'https://gateway.example.com/v1/messages',
      }),
    ).toBeUndefined();
  });

  it('非法 URL 不抛出，返回 undefined（错误边界）', () => {
    expect(
      resolvePrewarmOrigin({
        vendorId: 'anthropic',
        capabilities: caps({ supportsConnectionPrewarm: true }),
        url: '::not-a-url::',
      }),
    ).toBeUndefined();
  });

  it('dispatch 记录优先：预热真实到达的 origin 而非 baseUrl 推断', () => {
    recordDispatchOrigin('anthropic', 'https://api.anthropic.com/v1/messages?beta=true');
    expect(lastDispatchOrigin('anthropic')).toBe('https://api.anthropic.com');
    expect(
      resolvePrewarmOrigin({
        vendorId: 'anthropic',
        capabilities: caps({ supportsConnectionPrewarm: true }),
        url: 'https://api.anthropic.com/v1/messages',
      }),
    ).toBe('https://api.anthropic.com');
  });
});

describe('prewarmModelConnection（执行与静默）', () => {
  it('命中声明时发出无凭据 HEAD 探活', async () => {
    const { calls, fetch } = captureFetch();
    await prewarmModelConnection(fetch, {
      vendorId: 'anthropic',
      capabilities: caps({ supportsConnectionPrewarm: true }),
      url: 'https://api.anthropic.com/v1/messages',
    });

    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe('HEAD');
    expect(calls[0].url).toBe('https://api.anthropic.com');
    expect(calls[0].headers.authorization).toBeUndefined();
  });

  it('未命中声明时不发出任何请求', async () => {
    const { calls, fetch } = captureFetch();
    await prewarmModelConnection(fetch, {
      vendorId: 'anthropic',
      capabilities: caps(),
      url: 'https://api.anthropic.com/v1/messages',
    });

    expect(calls).toHaveLength(0);
  });

  it('同 origin 节流：间隔内第二次调用不再发请求', async () => {
    const { calls, fetch } = captureFetch();
    const options = {
      vendorId: 'anthropic',
      capabilities: caps({ supportsConnectionPrewarm: true }),
      url: 'https://api.anthropic.com/v1/messages',
    };
    await prewarmModelConnection(fetch, options);
    await prewarmModelConnection(fetch, options);

    expect(calls).toHaveLength(1);
  });

  it('预热失败静默：fetch 抛错不向外传播', async () => {
    const failing = async (): Promise<Response> => {
      throw new Error('network unreachable');
    };
    await expect(
      prewarmModelConnection(failing, {
        vendorId: 'anthropic',
        capabilities: caps({ supportsConnectionPrewarm: true }),
        url: 'https://api.anthropic.com/v1/messages',
      }),
    ).resolves.toBeUndefined();
  });
});
