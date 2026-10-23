/**
 * 思考回放护栏测试 — 跨模型签名预剥 + 签名类 400 透明重试
 */
import type { LanguageModelV3, LanguageModelV3CallOptions, LanguageModelV3Prompt } from '@ai-sdk/provider';
import {
  createThinkingReplayGuard,
  isThinkingReplayRejection,
  stripAllReasoningIntegrity,
  stripCrossModelReasoningSignatures,
} from '../thinkingReplayGuard';

/** 含签名块（带签发戳）的 assistant 消息 */
const assistantWithSigned = (issuingModel: string): LanguageModelV3Prompt[number] =>
  ({
    role: 'assistant',
    content: [
      {
        type: 'reasoning',
        text: '思考原文',
        providerOptions: {
          anthropic: { signature: 'sig_abc' },
          yuna: { issuingModel },
        },
      },
      { type: 'text', text: '正文' },
    ],
  }) as unknown as LanguageModelV3Prompt[number];

describe('stripCrossModelReasoningSignatures', () => {
  it('签发与当前模型不一致 → 移除 anthropic 完整性载荷（保留签发戳与正文）', () => {
    const prompt = [assistantWithSigned('claude-a')];
    const { prompt: next, strippedCount } = stripCrossModelReasoningSignatures(prompt, 'claude-b');
    expect(strippedCount).toBe(1);
    const part = (next[0]!.content as unknown as Array<Record<string, unknown>>)[0]!;
    expect(part.providerOptions).toEqual({ yuna: { issuingModel: 'claude-a' } });
    expect(part.text).toBe('思考原文');
  });

  it('签发与当前模型一致 → 原样保留（零变更）', () => {
    const prompt = [assistantWithSigned('claude-a')];
    const { prompt: next, strippedCount } = stripCrossModelReasoningSignatures(prompt, 'claude-a');
    expect(strippedCount).toBe(0);
    expect(next[0]).toBe(prompt[0]);
  });

  it('无签发戳的历史块（旧数据）→ 不动（由签名类 400 重试兜底）', () => {
    const prompt = [
      {
        role: 'assistant',
        content: [
          { type: 'reasoning', text: '旧思考', providerOptions: { anthropic: { signature: 'sig_old' } } },
        ],
      },
    ] as unknown as LanguageModelV3Prompt;
    const { prompt: next, strippedCount } = stripCrossModelReasoningSignatures(prompt, 'claude-x');
    expect(strippedCount).toBe(0);
    expect(next[0]).toBe(prompt[0]);
  });

  it('非 assistant 消息不参与', () => {
    const prompt = [
      { role: 'user', content: [{ type: 'text', text: 'hi' }] },
    ] as unknown as LanguageModelV3Prompt;
    const { strippedCount } = stripCrossModelReasoningSignatures(prompt, 'claude-x');
    expect(strippedCount).toBe(0);
  });
});

describe('stripAllReasoningIntegrity', () => {
  it('全部 reasoning part 的 anthropic 载荷被剥除（含同模型签发）', () => {
    const prompt = [assistantWithSigned('claude-a')];
    const next = stripAllReasoningIntegrity(prompt);
    const part = (next[0]!.content as unknown as Array<Record<string, unknown>>)[0]!;
    expect(part.providerOptions).not.toHaveProperty('anthropic');
    expect(part.providerOptions).toEqual({ yuna: { issuingModel: 'claude-a' } });
  });

  it('无完整性载荷 → 返回原引用', () => {
    const prompt = [
      { role: 'assistant', content: [{ type: 'reasoning', text: '纯文本思考' }] },
    ] as unknown as LanguageModelV3Prompt;
    expect(stripAllReasoningIntegrity(prompt)).toBe(prompt);
  });
});

describe('isThinkingReplayRejection', () => {
  it('400 + 签名无效特征 → 命中', () => {
    expect(
      isThinkingReplayRejection({
        statusCode: 400,
        message: 'invalid `signature` in `thinking` block at input.messages.1.content.2',
      }),
    ).toBe(true);
  });

  it('400 + 签名必填特征（响应体） → 命中', () => {
    expect(
      isThinkingReplayRejection({
        statusCode: 400,
        responseBody: '{"error":{"message":"messages.M.content.N.thinking.signature required"}}',
      }),
    ).toBe(true);
  });

  it('429 限流带同字样 → 不命中（非 400 状态先拒）', () => {
    expect(
      isThinkingReplayRejection({
        statusCode: 429,
        message: 'invalid `signature` in `thinking` block',
      }),
    ).toBe(false);
  });

  it('普通 400（无特征） → 不命中', () => {
    expect(isThinkingReplayRejection({ statusCode: 400, message: 'max_tokens too small' })).toBe(
      false,
    );
  });

  it('非对象错误 → 不命中', () => {
    expect(isThinkingReplayRejection('boom')).toBe(false);
    expect(isThinkingReplayRejection(undefined)).toBe(false);
  });
});

describe('createThinkingReplayGuard（签名类 400 透明重试）', () => {
  const params = {
    prompt: [assistantWithSigned('claude-a')],
  } as unknown as LanguageModelV3CallOptions;

  const makeModel = (): LanguageModelV3 =>
    ({
      specificationVersion: 'v3',
      modelId: 'claude-a',
      provider: 'anthropic',
      doGenerate: jest.fn(),
      doStream: jest.fn(),
    }) as unknown as LanguageModelV3;

  it('流式：签名类 400 → 剥完整性后重试一次并透传结果', async () => {
    const model = makeModel();
    const streamResult = { x: 'streamed' } as never;
    const okResult = { x: 'ok' } as never;
    (model.doStream as jest.Mock)
      .mockRejectedValueOnce({
        statusCode: 400,
        message: 'invalid `signature` in `thinking` block',
      })
      .mockResolvedValueOnce(okResult);

    const middleware = createThinkingReplayGuard();
    const outcome = await middleware.wrapStream!({
      doStream: () => model.doStream(params),
      doGenerate: () => model.doGenerate(params),
      params,
      model,
    });

    expect(outcome).toBe(okResult);
    expect(model.doStream).toHaveBeenCalledTimes(2);
    const retryParams = (model.doStream as jest.Mock).mock.calls[1]![0] as {
      prompt: LanguageModelV3Prompt;
    };
    const part = (retryParams.prompt[0]!.content as unknown as Array<Record<string, unknown>>)[0]!;
    expect(part.providerOptions).not.toHaveProperty('anthropic');
    expect(streamResult).toBeDefined();
  });

  it('流式：非签名类错误 → 直接抛出不重试', async () => {
    const model = makeModel();
    const failure = { statusCode: 500, message: 'upstream exploded' };
    (model.doStream as jest.Mock).mockRejectedValue(failure);

    const middleware = createThinkingReplayGuard();
    await expect(
      middleware.wrapStream!({
        doStream: () => model.doStream(params),
        doGenerate: () => model.doGenerate(params),
        params,
        model,
      }),
    ).rejects.toBe(failure);
    expect(model.doStream).toHaveBeenCalledTimes(1);
  });

  it('transformParams：跨模型签名剔除后透传新 prompt', async () => {
    const model = makeModel();
    const middleware = createThinkingReplayGuard();
    const crossModelParams = {
      prompt: [assistantWithSigned('claude-old')],
    } as unknown as LanguageModelV3CallOptions;
    const transformed = await middleware.transformParams!({
      type: 'stream',
      params: crossModelParams,
      model,
    });
    const part = (transformed.prompt[0]!.content as unknown as Array<Record<string, unknown>>)[0]!;
    expect(part.providerOptions).toEqual({ yuna: { issuingModel: 'claude-old' } });
  });

  it('transformParams：同模型签发 → prompt 原引用', async () => {
    const model = makeModel();
    const middleware = createThinkingReplayGuard();
    const transformed = await middleware.transformParams!({
      type: 'stream',
      params,
      model,
    });
    expect(transformed.prompt[0]).toBe(params.prompt[0]);
  });
});
