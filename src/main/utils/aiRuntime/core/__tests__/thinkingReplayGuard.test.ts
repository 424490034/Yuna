/**
 * 思考回放护栏测试 — 跨模型签名预剥 + 签名类 400 透明重试
 */
import type { LanguageModelV3, LanguageModelV3CallOptions, LanguageModelV3Prompt } from '@ai-sdk/provider';
import {
  classifyThinkingReplayRejection,
  countReasoningIntegrityParts,
  createThinkingReplayGuard,
  diffThinkingReplayGuardStats,
  getThinkingReplayGuardStats,
  isThinkingReplayDisabled,
  isThinkingReplayRejection,
  markThinkingReplayDisabled,
  resetThinkingReplayGuardStatsForTests,
  resetThinkingReplayLatchesForTests,
  stripAllReasoningIntegrity,
  stripCrossModelReasoningSignatures,
} from '../thinkingReplayGuard';

// info 闩锁与观测计数为模块级状态：每个用例前重置，防跨用例泄漏
beforeEach(() => {
  resetThinkingReplayLatchesForTests();
  resetThinkingReplayGuardStatsForTests();
});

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

describe('端点级思考回放拒绝闩锁（钉住后后续轮次预剥，恢复稳定前缀）', () => {
  const params = {
    prompt: [assistantWithSigned('claude-a')],
  } as unknown as LanguageModelV3CallOptions;

  const makeModel = (modelId = 'claude-a'): LanguageModelV3 =>
    ({
      specificationVersion: 'v3',
      modelId,
      provider: 'anthropic',
      doGenerate: jest.fn(),
      doStream: jest.fn(),
    }) as unknown as LanguageModelV3;

  const wrapStreamOnce = async (model: LanguageModelV3): Promise<unknown> => {
    const middleware = createThinkingReplayGuard();
    return middleware.wrapStream!({
      doStream: () => model.doStream(params),
      doGenerate: () => model.doGenerate(params),
      params,
      model,
    });
  };

  it('签名类 400 重试钉住闩锁：后续轮次 transformParams 预剥同模型签名块', async () => {
    const model = makeModel();
    (model.doStream as jest.Mock)
      .mockRejectedValueOnce({
        statusCode: 400,
        message: 'invalid `signature` in `thinking` block',
      })
      .mockResolvedValueOnce({} as never);
    await wrapStreamOnce(model);
    expect(isThinkingReplayDisabled(model)).toBe(true);
    // info 钉住后同模型签发的签名块也在发送前预剥：后续轮次前缀与成功重试一致，不再重复注定失败的 400 往返
    const middleware = createThinkingReplayGuard();
    const transformed = await middleware.transformParams!({
      type: 'stream',
      params,
      model,
    });
    const part = (transformed.prompt[0]!.content as unknown as Array<Record<string, unknown>>)[0]!;
    expect(part.providerOptions).not.toHaveProperty('anthropic');
    expect(part.text).toBe('思考原文');
  });

  it('闩锁按 provider+modelId 隔离：claude-a 钉住不影响 claude-b', async () => {
    const modelA = makeModel('claude-a');
    (modelA.doStream as jest.Mock)
      .mockRejectedValueOnce({
        statusCode: 400,
        message: 'invalid `signature` in `thinking` block',
      })
      .mockResolvedValueOnce({} as never);
    await wrapStreamOnce(modelA);
    const modelB = makeModel('claude-b');
    const paramsB = {
      prompt: [assistantWithSigned('claude-b')],
    } as unknown as LanguageModelV3CallOptions;
    const middleware = createThinkingReplayGuard();
    const transformed = await middleware.transformParams!({
      type: 'stream',
      params: paramsB,
      model: modelB,
    });
    const part = (transformed.prompt[0]!.content as unknown as Array<Record<string, unknown>>)[0]!;
    expect(part.providerOptions).toHaveProperty('anthropic');
  });

  it('剥完整性重试仍失败 → 错误透传不循环，闩锁已钉（下轮预剥）', async () => {
    const model = makeModel();
    const failure = {
      statusCode: 400,
      message: 'invalid `signature` in `thinking` block',
    };
    (model.doStream as jest.Mock).mockRejectedValue(failure);
    await expect(wrapStreamOnce(model)).rejects.toBe(failure);
    expect(model.doStream).toHaveBeenCalledTimes(2);
    expect(isThinkingReplayDisabled(model)).toBe(true);
  });

  it('非签名类错误不钉闩锁', async () => {
    const model = makeModel();
    (model.doStream as jest.Mock).mockRejectedValue({ statusCode: 500, message: 'upstream exploded' });
    await expect(wrapStreamOnce(model)).rejects.toBeTruthy();
    expect(isThinkingReplayDisabled(model)).toBe(false);
  });

  it('resetThinkingReplayLatchesForTests 清空闩锁', () => {
    const model = makeModel();
    markThinkingReplayDisabled(model);
    expect(isThinkingReplayDisabled(model)).toBe(true);
    resetThinkingReplayLatchesForTests();
    expect(isThinkingReplayDisabled(model)).toBe(false);
  });

  // info GAP-6：闩锁键并入 baseUrl（端点级 subkey，换端点自然分新）
  it('同 model 不同 endpointKey（换端点）→ 闩锁隔离，旧端点失效态不带入新端点', () => {
    const model = makeModel();
    markThinkingReplayDisabled(model, 'https://api.old.example/v1');
    expect(isThinkingReplayDisabled(model, 'https://api.old.example/v1')).toBe(true);
    // info 换端点（换 baseUrl）：键变，新端点不继承旧端点的失效态
    expect(isThinkingReplayDisabled(model, 'https://api.new.example/v1')).toBe(false);
  });

  it('同 endpointKey（同端点换 key/兄弟账号轮换）→ 闩锁保留（端点级，与账号无关）', () => {
    const model = makeModel();
    const endpoint = 'https://api.anthropic.example/v1';
    // info 同端点钉住后，兄弟账号轮换仍命中同键 → 保留（避免重复踩同一签名 400）
    markThinkingReplayDisabled(model, endpoint);
    expect(isThinkingReplayDisabled(model, endpoint)).toBe(true);
    expect(isThinkingReplayDisabled(model, endpoint)).toBe(true);
  });

  it('endpointKey 缺省与带端点键互不干扰（历史键兼容）', () => {
    const model = makeModel();
    markThinkingReplayDisabled(model, 'https://api.example/v1');
    // info 带端点钉住不影响缺省键（历史 provider/modelId 键）
    expect(isThinkingReplayDisabled(model)).toBe(false);
    resetThinkingReplayLatchesForTests();
    markThinkingReplayDisabled(model);
    // info 缺省钉住不影响带端点键
    expect(isThinkingReplayDisabled(model, 'https://api.example/v1')).toBe(false);
    expect(isThinkingReplayDisabled(model)).toBe(true);
  });
});

describe('classifyThinkingReplayRejection（拒绝分型与压缩排除）', () => {
  it('400 + 签名特征 + 前缀绑定特征 → prefix-binding', () => {
    expect(
      classifyThinkingReplayRejection({
        statusCode: 400,
        message:
          "invalid `signature` in `thinking` block: thinking block is bound to a different conversation",
      }),
    ).toBe('prefix-binding');
  });

  it('400 + 仅签名特征 → signature', () => {
    expect(
      classifyThinkingReplayRejection({
        statusCode: 400,
        message: 'invalid `signature` in `thinking` block',
      }),
    ).toBe('signature');
  });

  it('400 + 仅前缀绑定特征（无签名特征） → 不归类', () => {
    expect(
      classifyThinkingReplayRejection({
        statusCode: 400,
        message: 'block is bound to a different conversation',
      }),
    ).toBeUndefined();
  });

  it('400 + compaction_ 错误夹带 signature 字样 → 不归类（防误剥误钉）', () => {
    expect(
      classifyThinkingReplayRejection({
        statusCode: 400,
        message: 'compaction_beta_failed: invalid `signature` in `thinking` block',
      }),
    ).toBeUndefined();
  });

  it('非 400 状态 → 不归类', () => {
    expect(
      classifyThinkingReplayRejection({
        statusCode: 429,
        message: 'invalid `signature` in `thinking` block',
      }),
    ).toBeUndefined();
  });
});

describe('护栏观测反馈环（GAP-2 计数增量）', () => {
  const makeModel = (modelId = 'claude-a'): LanguageModelV3 =>
    ({
      specificationVersion: 'v3',
      modelId,
      provider: 'anthropic',
      doGenerate: jest.fn(),
      doStream: jest.fn(),
    }) as unknown as LanguageModelV3;

  it('前缀绑定 400 → 剥完整性重试一次，计数落到 prefixBindingRecovered', async () => {
    const model = makeModel();
    const params = {
      prompt: [assistantWithSigned('claude-a')],
    } as unknown as LanguageModelV3CallOptions;
    (model.doStream as jest.Mock)
      .mockRejectedValueOnce({
        statusCode: 400,
        message:
          "invalid `signature` in `thinking` block: thinking block is bound to a different conversation",
      })
      .mockResolvedValueOnce({ ok: true } as never);
    const middleware = createThinkingReplayGuard();
    await middleware.wrapStream!({
      doStream: () => model.doStream(params),
      doGenerate: () => model.doGenerate(params),
      params,
      model,
    });
    expect(model.doStream).toHaveBeenCalledTimes(2);
    const stats = getThinkingReplayGuardStats();
    expect(stats.prefixBindingRecovered).toBe(1);
    expect(stats.signatureRecovered).toBe(0);
    expect(isThinkingReplayDisabled(model)).toBe(true);
  });

  it('compaction_ 400 → 不重试不钉闩锁不计恢复', async () => {
    const model = makeModel();
    const params = {
      prompt: [assistantWithSigned('claude-a')],
    } as unknown as LanguageModelV3CallOptions;
    const failure = {
      statusCode: 400,
      message: 'compaction_beta_failed: invalid `signature` in `thinking` block',
    };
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
    expect(isThinkingReplayDisabled(model)).toBe(false);
    const stats = getThinkingReplayGuardStats();
    expect(stats.signatureRecovered + stats.prefixBindingRecovered).toBe(0);
  });

  it('transformParams 跨模型剔除与闩锁预剥分别计数，diff 返回增量', async () => {
    const model = makeModel();
    const params = {
      prompt: [assistantWithSigned('claude-old')],
    } as unknown as LanguageModelV3CallOptions;
    const middleware = createThinkingReplayGuard();
    const before = getThinkingReplayGuardStats();
    await middleware.transformParams!({ type: 'stream', params, model });
    const midDelta = diffThinkingReplayGuardStats(before);
    expect(midDelta.crossModelStripped).toBe(1);
    expect(midDelta.latchPreStripped).toBe(0);
    markThinkingReplayDisabled(model);
    const sameModelParams = {
      prompt: [assistantWithSigned('claude-a')],
    } as unknown as LanguageModelV3CallOptions;
    await middleware.transformParams!({ type: 'stream', params: sameModelParams, model });
    const afterDelta = diffThinkingReplayGuardStats(before);
    expect(afterDelta.latchPreStripped).toBe(1);
    expect(afterDelta.crossModelStripped).toBe(1);
  });

  it('countReasoningIntegrityParts 只数带 anthropic 载荷的 reasoning part', () => {
    const prompt = [
      {
        role: 'assistant',
        content: [
          { type: 'reasoning', text: 'A', providerOptions: { anthropic: { signature: 's1' } } },
          { type: 'reasoning', text: 'B' },
          { type: 'text', text: '正文' },
        ],
      },
      { role: 'user', content: [{ type: 'text', text: 'hi' }] },
    ] as unknown as LanguageModelV3Prompt;
    expect(countReasoningIntegrityParts(prompt)).toBe(1);
  });
});
