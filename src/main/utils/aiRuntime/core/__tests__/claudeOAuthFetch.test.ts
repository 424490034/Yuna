/**
 * claudeOAuthFetch 测试：UA/beta 顺序/归因头/billing 系统块/diagnostics 官方门控
 *
 * @jest-environment node
 */

import { createClaudeOAuthFetch } from '../claudeOAuthFetch';

/** 捕获的请求 */
interface Captured {
  url: string;
  headers: Headers;
  body: Record<string, unknown>;
}

/** 采集请求的 baseFetch */
function captureFetch(sink: Captured[]): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(input, init);
    const raw = await request.clone().text();
    sink.push({
      url: request.url,
      headers: request.headers,
      body: (raw ? JSON.parse(raw) : {}) as Record<string, unknown>,
    });
    return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
}

/** 构造带一条 user 消息的请求 */
function buildInit(): RequestInit {
  return {
    method: 'POST',
    headers: { authorization: 'Bearer token-a', 'content-type': 'application/json' },
    body: JSON.stringify({
      model: 'claude',
      messages: [{ role: 'user', content: 'hello world' }],
    }),
  };
}

describe('createClaudeOAuthFetch 指纹', () => {
  it('UA/beta 顺序/归因头/billing 系统块齐备', async () => {
    const sink: Captured[] = [];
    const fetchImpl = createClaudeOAuthFetch(captureFetch(sink), {
      sessionId: () => 'session-1',
    });
    await fetchImpl('https://api.anthropic.com/v1/messages', buildInit());
    const captured = sink[0];
    expect(captured.url).toContain('beta=true');
    expect(captured.headers.get('user-agent')).toMatch(/^claude-cli\//);
    const beta = captured.headers.get('anthropic-beta') ?? '';
    expect(beta.startsWith('claude-code-20250219,oauth-2025-04-20')).toBe(true);
    expect(captured.headers.get('x-claude-code-request-class')).toBe('main');
    expect(captured.headers.get('x-claude-1p-request-class')).toBe('main');
    expect(captured.headers.get('x-claude-code-sandy-plover')).toBe('[]');
    const system = captured.body.system as Array<{ text?: string }>;
    expect(system[0]?.text?.startsWith('x-anthropic-billing-header:')).toBe(true);
    expect(system[1]?.text).toContain('Claude Code');
  });

  it('metadata.user_id 键序为 device_id → account_uuid → session_id', async () => {
    const sink: Captured[] = [];
    const fetchImpl = createClaudeOAuthFetch(captureFetch(sink), {
      sessionId: () => 'session-1',
    });
    await fetchImpl('https://api.anthropic.com/v1/messages', buildInit());
    const userId = (sink[0].body.metadata as { user_id: string }).user_id;
    expect(Object.keys(JSON.parse(userId) as Record<string, unknown>)).toEqual([
      'device_id',
      'account_uuid',
      'session_id',
    ]);
  });

  it('官方端点注入 diagnostics，自定义 baseUrl 不注入', async () => {
    const officialSink: Captured[] = [];
    await createClaudeOAuthFetch(captureFetch(officialSink))(
      'https://api.anthropic.com/v1/messages',
      buildInit(),
    );
    expect(officialSink[0].body.diagnostics).toEqual({ previous_message_id: null });

    const customSink: Captured[] = [];
    await createClaudeOAuthFetch(captureFetch(customSink))(
      'https://proxy.example.com/anthropic/v1/messages',
      buildInit(),
    );
    expect(customSink[0].body.diagnostics).toBeUndefined();
  });
});
