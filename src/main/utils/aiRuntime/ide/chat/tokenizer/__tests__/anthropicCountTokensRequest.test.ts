/**
 * 官方 token 计数请求层单测
 *
 * 覆盖端点地址规整、请求构造、响应解析与失败分类。
 * 全部为纯函数校验，不触网。
 */
import {
  buildCountTokensRequest,
  buildCountTokensUrl,
  classifyCountTokensFailure,
  createAbortableDelay,
  executeCountTokensRequest,
  parseInputTokens,
  ANTHROPIC_COUNT_TOKENS_API_VERSION,
  type AnthropicCountMessage,
} from '../anthropicCountTokensRequest';

/** 端点根地址 */
const BASE_URL = 'https://api.anthropic.com';

/** 构造仅含文本块的消息 */
function textMessage(text: string): AnthropicCountMessage {
  return { role: 'user', content: [{ type: 'text', text }] };
}

describe('buildCountTokensUrl · 端点地址规整', () => {
  it('不带版本段时拼出 /v1/messages/count_tokens', () => {
    expect(buildCountTokensUrl(BASE_URL)).toBe('https://api.anthropic.com/v1/messages/count_tokens');
  });

  it('末尾多余斜杠被清理且不产生双斜杠', () => {
    const url = buildCountTokensUrl('https://api.anthropic.com///');
    expect(url).toBe('https://api.anthropic.com/v1/messages/count_tokens');
    expect(url).not.toContain('//v1');
  });

  it('已带 /v1 时不重复拼接版本段', () => {
    expect(buildCountTokensUrl('https://api.anthropic.com/v1')).toBe(
      'https://api.anthropic.com/v1/messages/count_tokens',
    );
    expect(buildCountTokensUrl('https://api.anthropic.com/v1/')).toBe(
      'https://api.anthropic.com/v1/messages/count_tokens',
    );
  });

  it('地址两端空白被清理', () => {
    expect(buildCountTokensUrl('  https://api.anthropic.com  ')).toBe(
      'https://api.anthropic.com/v1/messages/count_tokens',
    );
  });
});

describe('buildCountTokensRequest · 请求构造', () => {
  it('请求头与请求体符合官方端点契约', () => {
    const request = buildCountTokensRequest({
      baseUrl: BASE_URL,
      apiKey: 'sk-test',
      model: 'claude-sonnet-4-6',
      messages: [textMessage('计量层')],
    });
    expect(request.url).toBe('https://api.anthropic.com/v1/messages/count_tokens');
    expect(request.headers['x-api-key']).toBe('sk-test');
    expect(request.headers['anthropic-version']).toBe(ANTHROPIC_COUNT_TOKENS_API_VERSION);
    expect(request.headers['content-type']).toBe('application/json');
    const body = JSON.parse(request.body) as { model: string; messages: AnthropicCountMessage[] };
    expect(body.model).toBe('claude-sonnet-4-6');
    expect(body.messages).toHaveLength(1);
  });

  it('请求体包含 system 与 tools（与常规轮同源）', () => {
    const request = buildCountTokensRequest({
      baseUrl: BASE_URL,
      apiKey: 'sk-test',
      model: 'claude-sonnet-4-6',
      messages: [textMessage('计量层')],
      system: '你是助手',
      tools: [{ name: 'read', description: '读文件', input_schema: { type: 'object' } }],
    });
    const body = JSON.parse(request.body) as {
      system?: string;
      tools?: Array<{ name: string }>;
    };
    expect(body.system).toBe('你是助手');
    expect(body.tools?.[0]?.name).toBe('read');
  });
});

describe('parseInputTokens · 响应解析', () => {
  it('正常返回 input_tokens', () => {
    expect(parseInputTokens(JSON.stringify({ input_tokens: 128 }))).toBe(128);
  });

  it('缺失或非法字段时返回 null', () => {
    expect(parseInputTokens(JSON.stringify({}))).toBeNull();
    expect(parseInputTokens(JSON.stringify({ input_tokens: '128' }))).toBeNull();
    expect(parseInputTokens(JSON.stringify({ input_tokens: -1 }))).toBeNull();
    expect(parseInputTokens('not-json')).toBeNull();
  });
});

describe('classifyCountTokensFailure · 失败分类', () => {
  it('4xx 归为端点或凭据问题', () => {
    for (const status of [400, 401, 403, 404]) {
      expect(classifyCountTokensFailure(status)).toBe('client-error');
    }
  });

  it('429 归为限流', () => {
    expect(classifyCountTokensFailure(429)).toBe('rate-limited');
  });

  it('5xx 归为服务端错误', () => {
    for (const status of [500, 502, 503]) {
      expect(classifyCountTokensFailure(status)).toBe('server-error');
    }
  });
});

describe('createAbortableDelay · 可中止等待', () => {
  it('未被中止时完整等待并返回 true', async () => {
    const startedAt = Date.now();
    const completed = await createAbortableDelay(15);
    expect(completed).toBe(true);
    expect(Date.now() - startedAt).toBeGreaterThanOrEqual(10);
  });

  it('中止信号触发后立即返回 false', async () => {
    const controller = new AbortController();
    const pending = createAbortableDelay(5000, controller.signal);
    controller.abort();
    expect(await pending).toBe(false);
  });

  it('传入已中止的信号时直接返回 false', async () => {
    const controller = new AbortController();
    controller.abort();
    expect(await createAbortableDelay(10, controller.signal)).toBe(false);
  });
});

describe('executeCountTokensRequest · 外部中止', () => {
  it('外部信号中止后归类为 aborted', async () => {
    const controller = new AbortController();
    /** 挂起的请求替身（随外部信号拒绝，不触网） */
    const hanging: Parameters<typeof executeCountTokensRequest>[0]['fetchImpl'] = (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new Error('请求已中止')));
      });
    const pending = executeCountTokensRequest({
      request: {
        url: 'https://api.anthropic.com/v1/messages/count_tokens',
        headers: {},
        body: '{}',
      },
      fetchImpl: hanging,
      timeoutMs: 5000,
      signal: controller.signal,
    });
    controller.abort();
    const execution = await pending;
    expect(execution.success).toBe(false);
    expect(execution.kind).toBe('aborted');
  });
});
