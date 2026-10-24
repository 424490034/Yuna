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
    const body = JSON.parse(request.body) as { compaction?: { type?: string; instructions?: string } };
    expect(body.compaction).toEqual({ type: 'summarize', instructions: '保留工具调用' });
  });

  it('解析压缩块的 content 与 signature', () => {
    const payload = JSON.stringify({
      content: [{ type: 'compaction', content: '压缩摘要', signature: 'sig-1' }],
    });
    expect(parseCompactionResponse(payload)).toEqual({ summary: '压缩摘要', signature: 'sig-1' });
  });
});
