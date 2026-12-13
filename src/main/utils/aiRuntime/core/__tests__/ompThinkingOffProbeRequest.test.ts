/**
 * @jest-environment node
 */
// info 关思考探测请求构造与响应解析：编码字段形态 / 推理 token / 思考块 / 状态码
import {
  buildOffProbeBody,
  parseOffProbeResult,
} from '../ompThinkingOffProbeRequest';

describe('buildOffProbeBody', () => {
  it('按编码写入对应关闭字段', () => {
    expect(buildOffProbeBody('m', 'none-effort')).toMatchObject({
      model: 'm',
      max_tokens: 32,
      stream: false,
      reasoning_effort: 'none',
    });
    expect(buildOffProbeBody('m', 'chat-template-thinking-false')).toMatchObject({
      chat_template_kwargs: { thinking: false },
    });
    expect(buildOffProbeBody('m', 'qwen-enable-thinking-false')).toMatchObject({
      enable_thinking: false,
    });
    expect(buildOffProbeBody('m', 'openrouter-enabled-false')).toMatchObject({
      reasoning: { enabled: false },
    });
  });

  it('resolved 不额外写字段', () => {
    const body = buildOffProbeBody('m', 'resolved');
    expect(body.reasoning_effort).toBeUndefined();
    expect(body.enable_thinking).toBeUndefined();
    expect(body.chat_template_kwargs).toBeUndefined();
    expect(body.reasoning).toBeUndefined();
  });
});

describe('parseOffProbeResult', () => {
  it('读取推理 token 与思考块', () => {
    expect(
      parseOffProbeResult(200, {
        usage: { completion_tokens_details: { reasoning_tokens: 5 } },
      }),
    ).toEqual({ statusCode: 200, reasoningTokens: 5 });

    expect(
      parseOffProbeResult(200, {
        choices: [{ message: { content: 'ok', reasoning_content: 'think' } }],
      }),
    ).toEqual({ statusCode: 200, hasThinkingBlock: true });

    expect(parseOffProbeResult(400, { error: 'bad' })).toEqual({ statusCode: 400 });
    expect(parseOffProbeResult(200, undefined)).toEqual({ statusCode: 200 });
  });
});
