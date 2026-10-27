import {
  buildAnthropicCompactionRequest,
  parseCompactionResponse,
} from '../anthropicCompactionClientCore';

describe('anthropicCompactionClientCore', () => {
  it('请求体包含 compaction 指令', () => {
    const request = buildAnthropicCompactionRequest({
      baseUrl: 'https://api.anthropic.com',
      apiKey: 'test-key',
      model: 'claude-test',
      messages: [{ role: 'user', content: 'hi' }],
      instructions: '保留工具调用',
    });
    const body = JSON.parse(request.body) as {
      compaction?: { type?: string; instructions?: string };
      max_tokens?: number;
    };
    expect(body.compaction).toEqual({ type: 'summarize', instructions: '保留工具调用' });
    // info Messages API 必填 max_tokens，缺省也必须带上
    expect(body.max_tokens).toBe(8192);
  });

  it('未配置版本时 anthropic-version 头保持缺省值', () => {
    const request = buildAnthropicCompactionRequest({
      baseUrl: 'https://api.anthropic.com',
      apiKey: 'test-key',
      model: 'claude-test',
      messages: [],
    });
    expect(request.headers['anthropic-version']).toBe('2023-06-01');
  });

  it('配置版本覆盖时 anthropic-version 头使用覆盖版本', () => {
    const request = buildAnthropicCompactionRequest({
      baseUrl: 'https://api.anthropic.com',
      apiKey: 'test-key',
      model: 'claude-test',
      messages: [],
      apiVersion: '2026-10-21',
    });
    expect(request.headers['anthropic-version']).toBe('2026-10-21');
  });

  it('非法版本覆盖时 anthropic-version 头回退缺省值', () => {
    const request = buildAnthropicCompactionRequest({
      baseUrl: 'https://api.anthropic.com',
      apiKey: 'test-key',
      model: 'claude-test',
      messages: [],
      apiVersion: '2099-01-01',
    });
    expect(request.headers['anthropic-version']).toBe('2023-06-01');
  });

  it('OAuth token 使用 Bearer 头并合并 provider 自定义头', () => {
    const request = buildAnthropicCompactionRequest({
      baseUrl: 'https://api.anthropic.com',
      apiKey: 'oauth-token',
      oauthToken: 'oauth-token',
      model: 'claude-test',
      messages: [],
      headers: { 'x-custom': '1' },
    });
    expect(request.headers.authorization).toBe('Bearer oauth-token');
    expect(request.headers['x-api-key']).toBeUndefined();
    expect(request.headers['x-custom']).toBe('1');
  });

  it('解析压缩块的 content 与 signature', () => {
    const payload = JSON.stringify({
      content: [{ type: 'compaction', content: '压缩摘要', signature: 'sig-1' }],
    });
    expect(parseCompactionResponse(payload)).toEqual({ summary: '压缩摘要', signature: 'sig-1' });
  });

  it('解析压缩块的 encrypted_content 作为回放签名', () => {
    const payload = JSON.stringify({
      content: [{ type: 'compaction', content: '加密摘要', encrypted_content: 'enc-1' }],
    });
    expect(parseCompactionResponse(payload)).toEqual({ summary: '加密摘要', signature: 'enc-1' });
  });
});
