/** Responses 原生压缩客户端：请求形状、SSE/JSON 解析、签名与唯一性校验 */
import {
  buildResponsesCompactionBody,
  executeResponsesCompaction,
  type ResponsesCompactionRequestInput,
} from '../responsesCompactionClientCore';

/** 构造最小请求入参 */
function makeInput(): ResponsesCompactionRequestInput {
  return {
    baseUrl: 'https://api.openai.com/v1',
    apiKey: 'sk-test',
    model: 'gpt-5',
    input: [{ role: 'user', content: [{ type: 'input_text', text: '历史' }] }],
    keepRecentTokens: 1024,
  };
}

describe('Responses 原生压缩客户端', () => {
  it('请求体仅在末项追加一次压缩触发', () => {
    const body = buildResponsesCompactionBody(makeInput());
    const input = body.input as Array<{ type?: string }>;
    expect(input).toHaveLength(2);
    expect(input[1]).toEqual({ type: 'compaction_trigger', keep_recent_tokens: 1024 });
  });

  it('解析 JSON 响应中的 encrypted_content 签名与用量', async () => {
    const result = await executeResponsesCompaction(makeInput(), {
      fetchImpl: async () => ({
        status: 200,
        text: async () =>
          JSON.stringify({
            output: [
              { type: 'compaction', summary: '摘要', encrypted_content: 'enc-1', kept_tokens: 512 },
            ],
            usage: { input_tokens: 100, output_tokens: 20 },
          }),
      }),
      maxAttempts: 1,
    });
    expect(result).toEqual({
      ok: true,
      summary: '摘要',
      signature: 'enc-1',
      keptTokens: 512,
      usage: { inputTokens: 100, outputTokens: 20 },
    });
  });

  it('解析 SSE 响应中的压缩项', async () => {
    const result = await executeResponsesCompaction(makeInput(), {
      fetchImpl: async () => ({
        status: 200,
        text: async () =>
          [
            'data: {"type":"response.output_item.done","item":{"type":"compaction","summary":"流摘要","signature":"sig-2"}}',
            'data: {"type":"response.completed","response":{"usage":{"input_tokens":10,"output_tokens":5}}}',
          ].join('\n'),
      }),
      maxAttempts: 1,
    });
    expect(result.ok).toBe(true);
    expect(result.summary).toBe('流摘要');
    expect(result.signature).toBe('sig-2');
  });

  it('自定义 Authorization 大小写不敏感覆盖默认 bearer', async () => {
    let sentHeaders: Record<string, string> | undefined;
    await executeResponsesCompaction(
      { ...makeInput(), headers: { Authorization: 'Bearer gateway-token' } },
      {
        fetchImpl: async (_url, init) => {
          sentHeaders = init.headers;
          return {
            status: 200,
            text: async () =>
              JSON.stringify({
                output: [{ type: 'compaction', summary: '摘要', encrypted_content: 'enc-1' }],
              }),
          };
        },
        maxAttempts: 1,
      },
    );
    const authKeys = Object.keys(sentHeaders ?? {}).filter(
      (key) => key.toLowerCase() === 'authorization',
    );
    expect(authKeys).toHaveLength(1);
    expect(sentHeaders?.[authKeys[0] ?? '']).toBe('Bearer gateway-token');
  });

  it('缺签名或多压缩项判失败', async () => {
    const noSignature = await executeResponsesCompaction(makeInput(), {
      fetchImpl: async () => ({
        status: 200,
        text: async () => JSON.stringify({ output: [{ type: 'compaction', summary: '无签名' }] }),
      }),
      maxAttempts: 1,
    });
    expect(noSignature.ok).toBe(false);
    const duplicated = await executeResponsesCompaction(makeInput(), {
      fetchImpl: async () => ({
        status: 200,
        text: async () =>
          JSON.stringify({
            output: [
              { type: 'compaction', summary: 'a', encrypted_content: '1' },
              { type: 'compaction', summary: 'b', encrypted_content: '2' },
            ],
          }),
      }),
      maxAttempts: 1,
    });
    expect(duplicated.ok).toBe(false);
  });
});
