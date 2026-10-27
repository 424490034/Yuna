/**
 * Anthropic 原生压缩 beta 契约探针单测
 *
 * 锁定请求构造（端点 / beta 头 / 请求体）与响应解析（结构 / 权限 / 契约结论）。
 */
import {
  ANTHROPIC_API_VERSION,
  ANTHROPIC_COMPACTION_BETA,
  buildAnthropicCompactionProbeRequest,
  buildAnthropicMessagesUrl,
  parseAnthropicCompactionProbeResponse,
} from '../anthropicCompactionProbe';

describe('buildAnthropicMessagesUrl', () => {
  it('带版本段的端点直接拼 messages', () => {
    expect(buildAnthropicMessagesUrl('https://api.anthropic.com/v1')).toBe(
      'https://api.anthropic.com/v1/messages',
    );
  });

  it('裸域名补齐版本段', () => {
    expect(buildAnthropicMessagesUrl('https://gateway.example.com')).toBe(
      'https://gateway.example.com/v1/messages',
    );
  });

  it('末尾斜杠被规整', () => {
    expect(buildAnthropicMessagesUrl('https://gateway.example.com/')).toBe(
      'https://gateway.example.com/v1/messages',
    );
  });

  it('已含 messages 路径时不重复拼接', () => {
    expect(buildAnthropicMessagesUrl('https://gateway.example.com/v1/messages')).toBe(
      'https://gateway.example.com/v1/messages',
    );
  });
});

describe('buildAnthropicCompactionProbeRequest', () => {
  it('请求地址为端点根下的 /messages', () => {
    const request = buildAnthropicCompactionProbeRequest({
      baseUrl: 'https://api.anthropic.com/v1',
      apiKey: 'sk-test',
      model: 'claude-opus-4-6',
      endpointKind: 'official-anthropic',
    });
    expect(request.url).toBe('https://api.anthropic.com/v1/messages');
  });

  it('裸域名端点补齐版本段', () => {
    const request = buildAnthropicCompactionProbeRequest({
      baseUrl: 'https://gateway.example.com',
      apiKey: 'sk-test',
      model: 'claude-opus-4-6',
      endpointKind: 'custom-relay',
    });
    expect(request.url).toBe('https://gateway.example.com/v1/messages');
  });

  it('请求头携带压缩 beta 标志与接口版本', () => {
    const request = buildAnthropicCompactionProbeRequest({
      baseUrl: 'https://api.anthropic.com/v1',
      apiKey: 'sk-test',
      model: 'claude-opus-4-6',
      endpointKind: 'official-anthropic',
    });
    expect(request.headers['anthropic-beta']).toBe(ANTHROPIC_COMPACTION_BETA);
    expect(request.headers['anthropic-version']).toBe(ANTHROPIC_API_VERSION);
    expect(request.headers['x-api-key']).toBe('sk-test');
    expect(request.headers['content-type']).toBe('application/json');
  });

  it('配置版本覆盖时探针头使用覆盖版本', () => {
    const request = buildAnthropicCompactionProbeRequest({
      baseUrl: 'https://api.anthropic.com/v1',
      apiKey: 'sk-test',
      model: 'claude-opus-4-6',
      endpointKind: 'official-anthropic',
      apiVersion: '2026-10-21',
    });
    expect(request.headers['anthropic-version']).toBe('2026-10-21');
  });

  it('非法版本覆盖时探针头回退缺省版本', () => {
    const request = buildAnthropicCompactionProbeRequest({
      baseUrl: 'https://api.anthropic.com/v1',
      apiKey: 'sk-test',
      model: 'claude-opus-4-6',
      endpointKind: 'official-anthropic',
      apiVersion: '2099-01-01',
    });
    expect(request.headers['anthropic-version']).toBe(ANTHROPIC_API_VERSION);
  });

  it('请求体与常规轮同源并带上压缩指令位', () => {
    const request = buildAnthropicCompactionProbeRequest({
      baseUrl: 'https://api.anthropic.com/v1',
      apiKey: 'sk-test',
      model: 'claude-opus-4-6',
      endpointKind: 'official-anthropic',
    });
    expect(request.body.model).toBe('claude-opus-4-6');
    expect(request.body.compaction).toEqual({ type: 'summarize' });
    expect(request.body.stream).toBe(false);
    expect(Array.isArray(request.body.messages)).toBe(true);
    expect((request.body.messages as unknown[]).length).toBeGreaterThan(0);
  });
});

describe('parseAnthropicCompactionProbeResponse', () => {
  it('普通 JSON 响应含压缩块时判为权限通过且契约一致', () => {
    const result = parseAnthropicCompactionProbeResponse({
      endpointKind: 'official-anthropic',
      model: 'claude-opus-4-6',
      status: 200,
      contentType: 'application/json',
      bodyText: JSON.stringify({
        id: 'msg_probe',
        type: 'message',
        role: 'assistant',
        model: 'claude-opus-4-6',
        content: [{ type: 'compaction', content: '摘要正文', signature: 'sig-abc', tool_changes: [] }],
        stop_reason: 'compaction',
        usage: { input_tokens: 12, output_tokens: 8 },
      }),
    });
    expect(result.permission).toBe('allowed');
    expect(result.contract).toBe('matched');
    expect(result.compactionSigned).toBe(true);
    expect(result.contentBlockTypes).toContain('compaction');
    expect(result.compactionBlockFields).toEqual(expect.arrayContaining(['type', 'content', 'signature']));
    expect(result.responseFields).toEqual(expect.arrayContaining(['id', 'type', 'content', 'usage']));
  });

  it('普通 JSON 响应无压缩块时判为契约不一致', () => {
    const result = parseAnthropicCompactionProbeResponse({
      endpointKind: 'official-anthropic',
      model: 'claude-opus-4-6',
      status: 200,
      contentType: 'application/json',
      bodyText: JSON.stringify({
        id: 'msg_probe',
        type: 'message',
        content: [{ type: 'text', text: '普通回复' }],
        stop_reason: 'end_turn',
      }),
    });
    expect(result.permission).toBe('allowed');
    expect(result.contract).toBe('mismatch');
    expect(result.compactionSigned).toBe(false);
  });

  it('4xx 响应判为权限拒绝并提取错误类型', () => {
    const result = parseAnthropicCompactionProbeResponse({
      endpointKind: 'official-anthropic',
      model: 'claude-opus-4-6',
      status: 400,
      contentType: 'application/json',
      bodyText: JSON.stringify({
        type: 'error',
        error: { type: 'invalid_request_error', message: 'compact-2026-09-04 is not supported' },
      }),
    });
    expect(result.permission).toBe('denied');
    expect(result.contract).toBe('unknown');
    expect(result.errorType).toBe('invalid_request_error');
    expect(result.errorMessage).toContain('compact-2026-09-04');
  });

  it('401 响应判为权限拒绝', () => {
    const result = parseAnthropicCompactionProbeResponse({
      endpointKind: 'official-anthropic',
      model: 'claude-opus-4-6',
      status: 401,
      contentType: 'application/json',
      bodyText: JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'invalid key' } }),
    });
    expect(result.permission).toBe('denied');
    expect(result.errorType).toBe('authentication_error');
  });

  it('事件流响应含压缩块时判为契约一致', () => {
    const sse = [
      'event: message_start',
      'data: {"type":"message_start","message":{"id":"msg_probe"}}',
      '',
      'event: content_block_start',
      'data: {"type":"content_block_start","index":0,"content_block":{"type":"compaction","content":"","signature":""}}',
      '',
      'event: content_block_delta',
      'data: {"type":"content_block_delta","index":0,"delta":{"type":"compaction_delta","content":"摘要"}}',
      '',
      'event: message_stop',
      'data: {"type":"message_stop"}',
      '',
    ].join('\n');
    const result = parseAnthropicCompactionProbeResponse({
      endpointKind: 'official-anthropic',
      model: 'claude-opus-4-6',
      status: 200,
      contentType: 'text/event-stream',
      bodyText: sse,
    });
    expect(result.streamed).toBe(true);
    expect(result.permission).toBe('allowed');
    expect(result.contract).toBe('matched');
    expect(result.contentBlockTypes).toContain('compaction');
  });

  it('事件流响应无压缩块时判为契约不一致', () => {
    const sse = [
      'event: content_block_start',
      'data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}',
      '',
    ].join('\n');
    const result = parseAnthropicCompactionProbeResponse({
      endpointKind: 'official-anthropic',
      model: 'claude-opus-4-6',
      status: 200,
      contentType: 'text/event-stream',
      bodyText: sse,
    });
    expect(result.permission).toBe('allowed');
    expect(result.contract).toBe('mismatch');
  });

  it('非 JSON 正文不抛出异常且判为未知结论', () => {
    const result = parseAnthropicCompactionProbeResponse({
      endpointKind: 'official-anthropic',
      model: 'claude-opus-4-6',
      status: 200,
      contentType: 'text/plain',
      bodyText: 'not json',
    });
    expect(result.permission).toBe('allowed');
    expect(result.contract).toBe('mismatch');
    expect(result.responseFields).toEqual([]);
  });
});
