/**
 * 官方 token 计数端点接入单测
 *
 * 覆盖后端元信息、成功解析、失败分类降级、不受支持块过滤与限流时序。
 * 全部使用注入的请求替身，不触网。
 */
import {
  createAnthropicCountTokensBackend,
  filterCountableMessages,
  type AnthropicCountContentBlock,
  type AnthropicCountMessage,
  type AnthropicCountTokensBackend,
  type AnthropicCountTokensBackendOptions,
  type AnthropicFetchImpl,
  type AnthropicFetchInit,
  type AnthropicFetchResponse,
} from '../anthropicCountTokensCore';
import { TokenDegradeReason, type TokenCountContext } from '../tokenizerTypes';

/** 计数上下文 */
const CONTEXT: TokenCountContext = { modelId: 'claude-sonnet-4-6', vendorId: 'anthropic' };

/** 端点根地址 */
const BASE_URL = 'https://api.anthropic.com';

/** 请求记录 */
interface CapturedRequest {
  /** 请求地址 */
  url: string;
  /** 请求参数 */
  init: AnthropicFetchInit;
  /** 发起时刻 */
  startedAt: number;
}

/** 构造成功响应替身 */
function okResponse(tokens: number): AnthropicFetchResponse {
  return { status: 200, text: async () => JSON.stringify({ input_tokens: tokens }) };
}

/** 构造失败响应替身 */
function errorResponse(status: number): AnthropicFetchResponse {
  return { status, text: async () => JSON.stringify({ type: 'error', error: { type: 'invalid_request_error' } }) };
}

/** 构造带请求替身的后端（替身记录每次调用并按序返回响应） */
function createBackend(
  responses: AnthropicFetchResponse[],
  overrides: Partial<AnthropicCountTokensBackendOptions> = {},
): { backend: AnthropicCountTokensBackend; calls: CapturedRequest[] } {
  /** 调用记录 */
  const calls: CapturedRequest[] = [];
  /** 请求替身 */
  const impl: AnthropicFetchImpl = async (url, init) => {
    calls.push({ url, init, startedAt: Date.now() });
    const next = responses.shift();
    if (!next) {
      throw new Error('没有可用的响应替身');
    }
    return next;
  };
  const backend = createAnthropicCountTokensBackend({
    baseUrl: BASE_URL,
    apiKey: 'sk-test',
    minIntervalMs: 0,
    fetchImpl: impl,
    ...overrides,
  });
  return { backend, calls };
}

/** 构造仅含文本块的消息 */
function textMessage(text: string): AnthropicCountMessage {
  return { role: 'user', content: [{ type: 'text', text }] };
}

describe('filterCountableMessages · 不受支持块过滤', () => {
  it('剔除服务端工具块', () => {
    const blocks: AnthropicCountContentBlock[] = [
      { type: 'web_search_20250305' },
      { type: 'web_fetch_20250910' },
      { type: 'code_execution_20250825' },
      { type: 'tool_search_20251119' },
      { type: 'server_tool_use' },
      { type: 'text', text: '保留内容' },
    ];
    const filtered = filterCountableMessages([{ role: 'user', content: blocks }]);
    expect(filtered).toHaveLength(1);
    expect(filtered[0].content).toEqual([{ type: 'text', text: '保留内容' }]);
  });

  it('剔除 MCP 连接器块', () => {
    const blocks: AnthropicCountContentBlock[] = [
      { type: 'mcp_tool_use' },
      { type: 'mcp_tool_result' },
      { type: 'text', text: '保留内容' },
    ];
    const filtered = filterCountableMessages([{ role: 'assistant', content: blocks }]);
    expect(filtered).toHaveLength(1);
    expect(filtered[0].content).toEqual([{ type: 'text', text: '保留内容' }]);
  });

  it('剔除 url 源的图片与文档块，保留 base64 源块', () => {
    const blocks: AnthropicCountContentBlock[] = [
      { type: 'image', source: { type: 'url', url: 'https://example.com/a.png' } },
      { type: 'document', source: { type: 'url', url: 'https://example.com/b.pdf' } },
      { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } },
    ];
    const filtered = filterCountableMessages([{ role: 'user', content: blocks }]);
    expect(filtered).toHaveLength(1);
    expect(filtered[0].content).toEqual([
      { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } },
    ]);
  });

  it('整条消息都不受支持时该消息被剔除', () => {
    const messages: AnthropicCountMessage[] = [
      { role: 'user', content: [{ type: 'web_search_tool_result' }] },
      textMessage('保留内容'),
    ];
    const filtered = filterCountableMessages(messages);
    expect(filtered).toHaveLength(1);
    expect(filtered[0].content).toEqual([{ type: 'text', text: '保留内容' }]);
  });
});

describe('createAnthropicCountTokensBackend · 后端元信息', () => {
  it('后端标识与计量层级符合契约', () => {
    const backend = createAnthropicCountTokensBackend({ baseUrl: BASE_URL, apiKey: 'sk-test' });
    expect(backend.id).toBe('anthropic-count-tokens');
    expect(backend.families).toEqual(['anthropic']);
    expect(backend.level).toBe('official-api');
    expect(backend.isAvailable(CONTEXT)).toBe(true);
  });
});

describe('createAnthropicCountTokensBackend · 成功路径', () => {
  it('解析 input_tokens 并给出精确结论', async () => {
    const { backend, calls } = createBackend([okResponse(42)]);
    const outcome = await backend.countMessages([textMessage('计量层')], CONTEXT);
    expect(outcome).toEqual({
      tokens: 42,
      level: 'official-api',
      exact: true,
      source: 'anthropic-count-tokens',
    });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://api.anthropic.com/v1/messages/count_tokens');
    expect(calls[0].init.method).toBe('POST');
  });

  it('调用前剔除不受支持块', async () => {
    const { backend, calls } = createBackend([okResponse(11)]);
    const blocks: AnthropicCountContentBlock[] = [
      { type: 'web_search_tool_result' },
      { type: 'text', text: '保留内容' },
    ];
    await backend.countMessages([{ role: 'user', content: blocks }], CONTEXT);
    const body = JSON.parse(calls[0].init.body) as { messages: AnthropicCountMessage[] };
    expect(body.messages[0].content).toEqual([{ type: 'text', text: '保留内容' }]);
  });
});

describe('createAnthropicCountTokensBackend · 失败降级', () => {
  it('4xx 与 5xx 一律单次降级到本地近似层', async () => {
    for (const status of [400, 401, 403, 404, 500, 503]) {
      const { backend, calls } = createBackend([errorResponse(status)]);
      const outcome = await backend.countMessages([textMessage('计量层')], CONTEXT);
      expect(outcome.exact).toBe(false);
      expect(outcome.level).toBe('local-approx');
      expect(outcome.degradeReason).toBe(TokenDegradeReason.OfficialApiError);
      expect(outcome.tokens).toBeGreaterThan(0);
      expect(calls).toHaveLength(1);
    }
  });

  it('网络异常时降级且不抛出异常', async () => {
    const failing: AnthropicFetchImpl = async () => {
      throw new Error('网络不可达');
    };
    const backend = createAnthropicCountTokensBackend({
      baseUrl: BASE_URL,
      apiKey: 'sk-test',
      minIntervalMs: 0,
      fetchImpl: failing,
    });
    const outcome = await backend.countMessages([textMessage('计量层')], CONTEXT);
    expect(outcome.exact).toBe(false);
    expect(outcome.degradeReason).toBe(TokenDegradeReason.OfficialApiError);
    expect(outcome.tokens).toBeGreaterThan(0);
  });

  it('超时时降级并给出超时原因', async () => {
    const hanging: AnthropicFetchImpl = (_url, init) =>
      new Promise<AnthropicFetchResponse>((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new Error('请求已中止')));
      });
    const backend = createAnthropicCountTokensBackend({
      baseUrl: BASE_URL,
      apiKey: 'sk-test',
      minIntervalMs: 0,
      timeoutMs: 20,
      fetchImpl: hanging,
    });
    const outcome = await backend.countMessages([textMessage('计量层')], CONTEXT);
    expect(outcome.exact).toBe(false);
    expect(outcome.degradeReason).toBe(TokenDegradeReason.OfficialApiTimeout);
    expect(outcome.tokens).toBeGreaterThan(0);
  });

  it('响应体缺少 input_tokens 时判为失败并降级', async () => {
    const { backend } = createBackend([{ status: 200, text: async () => JSON.stringify({}) }]);
    const outcome = await backend.countMessages([textMessage('计量层')], CONTEXT);
    expect(outcome.exact).toBe(false);
    expect(outcome.degradeReason).toBe(TokenDegradeReason.OfficialApiError);
  });

  it('过滤后消息为空时判为不可计数且不发起请求', async () => {
    const { backend, calls } = createBackend([okResponse(5)]);
    const blocks: AnthropicCountContentBlock[] = [{ type: 'web_search_tool_result' }];
    const outcome = await backend.countMessages([{ role: 'user', content: blocks }], CONTEXT);
    expect(calls).toHaveLength(0);
    expect(outcome.exact).toBe(false);
    expect(outcome.degradeReason).toBeDefined();
  });

  it('缺少凭据时不发起请求并降级', async () => {
    const { backend, calls } = createBackend([okResponse(5)], { apiKey: '' });
    const outcome = await backend.countMessages([textMessage('计量层')], CONTEXT);
    expect(calls).toHaveLength(0);
    expect(outcome.exact).toBe(false);
    expect(outcome.degradeReason).toBe(TokenDegradeReason.BackendUnavailable);
  });
});

describe('createAnthropicCountTokensBackend · 限流', () => {
  it('同一实例内两次调用的发起间隔不小于最小间隔', async () => {
    const { backend, calls } = createBackend([okResponse(1), okResponse(2)], { minIntervalMs: 60 });
    await backend.countMessages([textMessage('计量层')], CONTEXT);
    await backend.countMessages([textMessage('计量层')], CONTEXT);
    expect(calls).toHaveLength(2);
    expect(calls[1].startedAt - calls[0].startedAt).toBeGreaterThanOrEqual(50);
  });

  it('并发调用共享同一限流闸', async () => {
    const { backend, calls } = createBackend([okResponse(1), okResponse(2)], { minIntervalMs: 60 });
    await Promise.all([
      backend.countMessages([textMessage('计量层')], CONTEXT),
      backend.countMessages([textMessage('计量层')], CONTEXT),
    ]);
    expect(calls).toHaveLength(2);
    expect(calls[1].startedAt - calls[0].startedAt).toBeGreaterThanOrEqual(50);
  });
});

describe('createAnthropicCountTokensBackend · 429 退避重试', () => {
  it('429 后指数退避重试并最终成功', async () => {
    const { backend, calls } = createBackend(
      [errorResponse(429), errorResponse(429), okResponse(33)],
      { retry429: { maxRetries: 3, baseDelayMs: 1 } },
    );
    const outcome = await backend.countMessages([textMessage('计量层')], CONTEXT);
    expect(outcome).toEqual({
      tokens: 33,
      level: 'official-api',
      exact: true,
      source: 'anthropic-count-tokens',
    });
    expect(calls).toHaveLength(3);
  });

  it('重试耗尽后降级本地近似层', async () => {
    const { backend, calls } = createBackend(
      [errorResponse(429), errorResponse(429), errorResponse(429), errorResponse(429)],
      { retry429: { maxRetries: 3, baseDelayMs: 1 } },
    );
    const outcome = await backend.countMessages([textMessage('计量层')], CONTEXT);
    expect(outcome.exact).toBe(false);
    expect(outcome.level).toBe('local-approx');
    expect(outcome.degradeReason).toBe(TokenDegradeReason.OfficialApiError);
    expect(calls).toHaveLength(4);
  });

  it('中止信号在退避等待期间打断重试且不再发起请求', async () => {
    const controller = new AbortController();
    const { backend, calls } = createBackend(
      [errorResponse(429), okResponse(9)],
      { retry429: { maxRetries: 3, baseDelayMs: 5000 } },
    );
    /** 请求替身返回后立即中止（模拟退避等待期间用户取消） */
    const abortDuringBackoff = async (): Promise<void> => {
      controller.abort();
    };
    const pending = backend.countMessages(
      [textMessage('计量层')],
      CONTEXT,
      { signal: controller.signal },
    );
    void abortDuringBackoff();
    const outcome = await pending;
    expect(outcome.exact).toBe(false);
    expect(outcome.level).toBe('local-approx');
    expect(calls).toHaveLength(1);
  });

  it('调用前已中止则不发起任何请求', async () => {
    const controller = new AbortController();
    controller.abort();
    const { backend, calls } = createBackend([okResponse(9)]);
    const outcome = await backend.countMessages(
      [textMessage('计量层')],
      CONTEXT,
      { signal: controller.signal },
    );
    expect(calls).toHaveLength(0);
    expect(outcome.exact).toBe(false);
    expect(outcome.level).toBe('local-approx');
  });

  it('非 429 失败不触发重试', async () => {
    const { backend, calls } = createBackend([errorResponse(500), okResponse(9)], {
      retry429: { maxRetries: 3, baseDelayMs: 1 },
    });
    const outcome = await backend.countMessages([textMessage('计量层')], CONTEXT);
    expect(outcome.exact).toBe(false);
    expect(calls).toHaveLength(1);
  });
});
