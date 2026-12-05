/**
 * @jest-environment node
 */
// info 错误限流分类纯核心测试：
// info 覆盖 overflow 按错误码、429/402 否决、流态 429-529 与模型级限流文案
import {
  classifyStreamStatus,
  isContextOverflowByCode,
  isDailyQuotaCapText,
  isModelScopedLimitText,
  isWeeklyQuotaCapText,
  shouldReportStreamStatus,
} from '../llmErrorTaxonomyCore';

describe('isContextOverflowByCode', () => {
  // info 明确错误码判定为上下文溢出
  it('错误码命中判定为上下文溢出', () => {
    expect(
      isContextOverflowByCode({ status: 400, code: 'context_length_exceeded' }),
    ).toBe(true);
    expect(
      isContextOverflowByCode({ status: 400, code: 'model_context_window_exceeded' }),
    ).toBe(true);
  });

  // info request_too_large 需 token 证据，裸状态不算溢出
  it('request_too_large 需 token 证据', () => {
    expect(isContextOverflowByCode({ status: 413, code: 'request_too_large' })).toBe(false);
    expect(
      isContextOverflowByCode({
        status: 413,
        code: 'request_too_large',
        contextTokens: 250_000,
        contextWindow: 200_000,
      }),
    ).toBe(true);
  });

  // info 429/402 一律不得判溢出
  it('429/402 不得判溢出', () => {
    expect(
      isContextOverflowByCode({ status: 429, code: 'context_length_exceeded' }),
    ).toBe(false);
    expect(
      isContextOverflowByCode({ status: 402, code: 'context_length_exceeded' }),
    ).toBe(false);
  });

  // info 未知码不命中
  it('未知码不命中', () => {
    expect(isContextOverflowByCode({ status: 400, code: 'invalid_request' })).toBe(false);
    expect(isContextOverflowByCode({})).toBe(false);
  });
});

describe('模型级限流与配额文案', () => {
  // info 模型级限流识别
  it('识别模型级限流文案', () => {
    expect(isModelScopedLimitText('You have reached the limit for this model')).toBe(true);
    expect(isModelScopedLimitText('rate limit for this model exceeded')).toBe(true);
    expect(isModelScopedLimitText('usage limit reached for this account')).toBe(false);
  });

  // info 日/周配额识别
  it('识别日/周配额文案', () => {
    expect(isDailyQuotaCapText('reached today\'s tokens per day limit')).toBe(true);
    expect(isDailyQuotaCapText('requests per day quota exhausted')).toBe(true);
    expect(isWeeklyQuotaCapText('weekly usage quota has been exhausted')).toBe(true);
    expect(isWeeklyQuotaCapText('per minute rate limit')).toBe(false);
  });
});

describe('classifyStreamStatus', () => {
  // info 429-529 状态映射
  it('映射 429-529 状态', () => {
    expect(classifyStreamStatus(429)).toBe('rate_limit');
    expect(classifyStreamStatus(503)).toBe('capacity_exhausted');
    expect(classifyStreamStatus(529)).toBe('capacity_exhausted');
    expect(classifyStreamStatus(500)).toBe('server_error');
    expect(classifyStreamStatus(502)).toBe('capacity_exhausted');
    expect(classifyStreamStatus(504)).toBe('transport_transient');
    expect(classifyStreamStatus(402)).toBe('quota_billing');
    expect(classifyStreamStatus(undefined)).toBe('unknown');
  });

  // info 429 携带模型级限流文案时细分
  it('429 携带模型级限流文案时细分', () => {
    expect(classifyStreamStatus(429, 'rate limit for this model')).toBe('model_rate_limit');
  });
});

describe('shouldReportStreamStatus', () => {
  // info 文本已开始后 429 仍上报
  it('文本已开始后 429 仍上报', () => {
    expect(shouldReportStreamStatus({ status: 429, visibleOutput: true })).toBe(true);
  });

  // info 529 仅在无可见输出前上报
  it('529 仅输出前上报', () => {
    expect(shouldReportStreamStatus({ status: 529, visibleOutput: false })).toBe(true);
    expect(shouldReportStreamStatus({ status: 529, visibleOutput: true })).toBe(false);
  });

  // info 其余状态默认上报
  it('其余状态默认上报', () => {
    expect(shouldReportStreamStatus({ status: 500, visibleOutput: true })).toBe(true);
  });
});
