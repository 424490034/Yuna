/**
 * 假 provider 流夹具测试
 *
 * 同时验证夹具与原生压缩客户端的契约配合（无网络）。
 */
import { executeAnthropicCompaction, buildAnthropicCompactionRequest } from '../../ide/chat/nativeCompaction/anthropicCompactionClientCore';
import {
  buildSseText,
  createScriptedFetch,
  readStreamText,
  sseFrame,
} from '../fakeProviderStream';

describe('fakeProviderStream', () => {
  it('拼装 SSE 文本并记录请求', async () => {
    const events = [
      { event: 'message_start', data: { type: 'message_start' } },
      { event: 'content_block_delta', data: { text: 'hi' } },
    ];
    const { fetchImpl, requests } = createScriptedFetch([{ events }]);
    const response = await fetchImpl('https://example.test/messages', {
      method: 'POST',
      headers: { 'x-api-key': 'k' },
      body: '{"model":"m"}',
    });
    expect(response.status).toBe(200);
    expect(response.ok).toBe(true);
    await expect(readStreamText(response.body)).resolves.toBe(buildSseText(events));
    expect(requests).toEqual([
      {
        url: 'https://example.test/messages',
        method: 'POST',
        headers: { 'x-api-key': 'k' },
        body: '{"model":"m"}',
      },
    ]);
  });

  it('脚本耗尽后抛错', async () => {
    const { fetchImpl } = createScriptedFetch([]);
    await expect(fetchImpl('https://example.test', {})).rejects.toThrow('脚本化响应已耗尽');
  });

  it('驱动原生压缩：429 退避后成功', async () => {
    const { fetchImpl, requests } = createScriptedFetch([
      { status: 429, text: 'rate limited' },
      { text: JSON.stringify({ content: [{ type: 'compaction', content: '摘要', signature: 'sig' }] }) },
    ]);
    const request = buildAnthropicCompactionRequest({
      baseUrl: 'https://api.anthropic.com',
      apiKey: 'test-key',
      model: 'claude-test',
      messages: [{ role: 'user', content: 'hi' }],
    });
    const result = await executeAnthropicCompaction(
      { baseUrl: 'https://api.anthropic.com', apiKey: 'test-key', fetchImpl, backoffMs: 0 },
      request,
    );
    expect(result).toMatchObject({ ok: true, summary: '摘要', signature: 'sig', attempts: 2 });
    expect(requests).toHaveLength(2);
  });

  it('单帧格式包含事件名与 data 行', () => {
    expect(sseFrame({ event: 'ping', data: '{"a":1}' })).toBe('event: ping\ndata: {"a":1}\n\n');
  });
});
