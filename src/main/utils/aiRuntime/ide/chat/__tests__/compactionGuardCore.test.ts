/**
 * compactionGuardCore 测试 — 载荷拒绝区分 / 不完整输出次数预算 / 无用结果置空预算
 */
import {
  INCOMPLETE_RECOVERY_MAX,
  PAYLOAD_REJECTION_HEADROOM_RATIO,
  PROMPT_CACHE_LOOKBACK_MARGIN,
  allowIncompleteRecovery,
  classifyPayloadRejection,
  createIncompleteRecoveryState,
  isPayloadRejectionSignal,
  recordIncompleteRecovery,
  resetIncompleteRecovery,
  shouldElideUselessResult,
} from '../compactionGuardCore';

describe('isPayloadRejectionSignal', () => {
  it('413 或请求体过大文案判定为载荷拒绝信号', () => {
    expect(isPayloadRejectionSignal(413, 'anything')).toBe(true);
    expect(isPayloadRejectionSignal(400, 'Payload Too Large')).toBe(true);
    expect(isPayloadRejectionSignal(400, 'request entity too large')).toBe(true);
  });

  it('普通错误文案不判为载荷拒绝信号', () => {
    expect(isPayloadRejectionSignal(429, 'rate limited')).toBe(false);
    expect(isPayloadRejectionSignal(undefined, 'context length exceeded')).toBe(false);
  });
});

describe('classifyPayloadRejection', () => {
  it('provider 用量确证溢出：判为 overflow 且允许缩小上下文', () => {
    const d = classifyPayloadRejection({
      status: 413,
      windowTokens: 100_000,
      usage: { input: 120_000 },
    });
    expect(d.verdict).toBe('overflow');
    expect(d.allowShrink).toBe(true);
    expect(d.blockAutoContinue).toBe(false);
  });

  it('已知窗口 + ≥10% 本地余量 + 用量未超窗口：判为载荷拒绝并阻断续跑', () => {
    const d = classifyPayloadRejection({
      status: 413,
      windowTokens: 100_000,
      localEstimateTokens: 50_000,
      usage: { input: 40_000 },
    });
    expect(d.verdict).toBe('payload-rejection');
    expect(d.allowShrink).toBe(false);
    expect(d.blockAutoContinue).toBe(true);
  });

  it('余量不足 10% 时不判为载荷拒绝（回落 indeterminate）', () => {
    const d = classifyPayloadRejection({
      status: 413,
      windowTokens: 100_000,
      localEstimateTokens: 95_000,
      usage: { input: 95_000 },
    });
    expect(d.verdict).toBe('indeterminate');
    expect(d.allowShrink).toBe(true);
  });

  it('媒体上限证据且无用量确证溢出：判为载荷拒绝', () => {
    const d = classifyPayloadRejection({
      status: 400,
      errorText: 'too many images in request',
      windowTokens: 0,
    });
    expect(d.verdict).toBe('payload-rejection');
    expect(d.blockAutoContinue).toBe(true);
  });

  it('窗口未知：允许尝试一次恢复方法', () => {
    const d = classifyPayloadRejection({ status: 413, errorText: 'payload too large' });
    expect(d.verdict).toBe('indeterminate');
    expect(d.allowShrink).toBe(true);
    expect(d.blockAutoContinue).toBe(false);
  });

  it('显式 prompt is too long 即使本地余量充足也判为 overflow（不得误阻断）', () => {
    const d = classifyPayloadRejection({
      status: 400,
      errorText: 'prompt is too long: 1050000 tokens > 1000000 maximum',
      windowTokens: 1_000_000,
      localEstimateTokens: 500_000,
      usage: { input: 400_000 },
    });
    expect(d.verdict).toBe('overflow');
    expect(d.allowShrink).toBe(true);
    expect(d.blockAutoContinue).toBe(false);
  });

  it('400 显式溢出文案与结构化溢出码优先于载荷拒绝', () => {
    expect(
      classifyPayloadRejection({
        status: 400,
        errorText: 'input is too long for requested model',
        windowTokens: 128_000,
        localEstimateTokens: 10_000,
      }).verdict,
    ).toBe('overflow');
    expect(
      classifyPayloadRejection({
        status: 400,
        errorCode: 'context_length_exceeded',
        errorText: 'bad request',
        windowTokens: 128_000,
        localEstimateTokens: 10_000,
      }).verdict,
    ).toBe('overflow');
  });

  it('错误对象 cause 链上的溢出证据同样优先判 overflow', () => {
    const cause = Object.assign(new Error('prompt is too long'), { code: 'bad_request' });
    const error = Object.assign(new Error('AI 请求被上游拒绝'), { status: 400, cause });
    const d = classifyPayloadRejection({
      status: 400,
      error,
      errorText: error.message,
      windowTokens: 1_000_000,
      localEstimateTokens: 400_000,
      usage: { input: 300_000 },
    });
    expect(d.verdict).toBe('overflow');
    expect(d.blockAutoContinue).toBe(false);
  });

  it('429/402 限流语义不按文本误判为溢出', () => {
    expect(
      classifyPayloadRejection({
        status: 429,
        errorText: 'too many tokens per minute',
        windowTokens: 100_000,
        localEstimateTokens: 50_000,
      }).verdict,
    ).toBe('payload-rejection');
    expect(
      classifyPayloadRejection({
        status: 402,
        errorText: 'context length exceeded billing',
        windowTokens: 100_000,
        localEstimateTokens: 50_000,
      }).verdict,
    ).toBe('payload-rejection');
  });

  it('413 且本地估算接近窗口时判 indeterminate（允许压缩尝试）', () => {
    const d = classifyPayloadRejection({
      status: 413,
      errorText: 'Payload Too Large',
      windowTokens: 100_000,
      localEstimateTokens: 95_000,
    });
    expect(d.verdict).toBe('indeterminate');
    expect(d.allowShrink).toBe(true);
    expect(d.blockAutoContinue).toBe(false);
  });

  it('413 载荷信号且有充足余量仍判 payload-rejection', () => {
    const d = classifyPayloadRejection({
      status: 413,
      errorText: 'Payload Too Large',
      windowTokens: 100_000,
      localEstimateTokens: 50_000,
    });
    expect(d.verdict).toBe('payload-rejection');
    expect(d.blockAutoContinue).toBe(true);
  });

  it('本地余量阈值常量为 0.1', () => {
    expect(PAYLOAD_REJECTION_HEADROOM_RATIO).toBe(0.1);
  });
});

describe('不完整输出恢复次数预算', () => {
  it('连续无产出恢复上限 3 次', () => {
    const state = createIncompleteRecoveryState();
    expect(INCOMPLETE_RECOVERY_MAX).toBe(3);
    expect(allowIncompleteRecovery(state)).toBe(true);
    recordIncompleteRecovery(state, false);
    recordIncompleteRecovery(state, false);
    recordIncompleteRecovery(state, false);
    expect(state.consecutive).toBe(3);
    expect(allowIncompleteRecovery(state)).toBe(false);
  });

  it('出现可执行产出即清零', () => {
    const state = createIncompleteRecoveryState();
    recordIncompleteRecovery(state, false);
    recordIncompleteRecovery(state, false);
    recordIncompleteRecovery(state, true);
    expect(state.consecutive).toBe(0);
    expect(allowIncompleteRecovery(state)).toBe(true);
  });

  it('新用户输入到达清零', () => {
    const state = createIncompleteRecoveryState();
    recordIncompleteRecovery(state, false);
    resetIncompleteRecovery(state);
    expect(state.consecutive).toBe(0);
  });
});

describe('shouldElideUselessResult', () => {
  it('受保护结果或小于占位文本的结果永不置空', () => {
    expect(
      shouldElideUselessResult({
        suffixPositions: 0,
        idledPastCacheLifetime: true,
        protectedResult: true,
      }),
    ).toBe(false);
    expect(
      shouldElideUselessResult({
        suffixPositions: 0,
        idledPastCacheLifetime: true,
        smallerThanNotice: true,
      }),
    ).toBe(false);
  });

  it('已闲置超过缓存生命周期可置空', () => {
    expect(
      shouldElideUselessResult({ suffixPositions: 999, idledPastCacheLifetime: true }),
    ).toBe(true);
  });

  it('已知回看窗口：位置落在窗口内（保留 6 个余量）才置空', () => {
    const lookback = 20;
    expect(PROMPT_CACHE_LOOKBACK_MARGIN).toBe(6);
    expect(
      shouldElideUselessResult({
        suffixPositions: lookback - PROMPT_CACHE_LOOKBACK_MARGIN,
        lookback,
        idledPastCacheLifetime: false,
      }),
    ).toBe(true);
    expect(
      shouldElideUselessResult({
        suffixPositions: lookback - PROMPT_CACHE_LOOKBACK_MARGIN + 1,
        lookback,
        idledPastCacheLifetime: false,
      }),
    ).toBe(false);
  });

  it('后缀 token 规模过大时不置空', () => {
    expect(
      shouldElideUselessResult({
        suffixPositions: 1,
        lookback: 20,
        idledPastCacheLifetime: false,
        suffixTokens: 9000,
      }),
    ).toBe(false);
  });

  it('无已知回看窗口时不做位置约束', () => {
    expect(
      shouldElideUselessResult({ suffixPositions: 999, idledPastCacheLifetime: false }),
    ).toBe(true);
  });

  it('allowWarmRewrite 放开热前缀守卫（硬超窗视角）', () => {
    expect(
      shouldElideUselessResult({
        suffixPositions: 999,
        lookback: 20,
        idledPastCacheLifetime: false,
        suffixTokens: 999_999,
        warmSuffixTokens: 0,
        allowWarmRewrite: true,
        lookbackMargin: 1,
      }),
    ).toBe(true);
  });

  it('warmSuffixTokens=null 表示无 token 守卫（仅 lookback 约束）', () => {
    expect(
      shouldElideUselessResult({
        suffixPositions: 5,
        lookback: 20,
        idledPastCacheLifetime: false,
        suffixTokens: 999_999,
        warmSuffixTokens: null,
        lookbackMargin: 1,
      }),
    ).toBe(true);
    expect(
      shouldElideUselessResult({
        suffixPositions: 20,
        lookback: 20,
        idledPastCacheLifetime: false,
        suffixTokens: 999_999,
        warmSuffixTokens: null,
        lookbackMargin: 1,
      }),
    ).toBe(false);
  });

  it('lookbackMargin=1 复现轮内裁剪 lookbackMinIdx 判定', () => {
    expect(
      shouldElideUselessResult({
        suffixPositions: 19,
        lookback: 20,
        idledPastCacheLifetime: false,
        warmSuffixTokens: null,
        lookbackMargin: 1,
      }),
    ).toBe(true);
    expect(
      shouldElideUselessResult({
        suffixPositions: 20,
        lookback: 20,
        idledPastCacheLifetime: false,
        warmSuffixTokens: null,
        lookbackMargin: 1,
      }),
    ).toBe(false);
  });

  it('计划保护优先于 allowWarmRewrite（受保护结果永不置空）', () => {
    expect(
      shouldElideUselessResult({
        suffixPositions: 0,
        idledPastCacheLifetime: true,
        protectedResult: true,
        allowWarmRewrite: true,
      }),
    ).toBe(false);
  });
});
