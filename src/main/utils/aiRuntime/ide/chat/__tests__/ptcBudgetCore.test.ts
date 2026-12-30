// info PTC 调用预算纯核心单测：额度折算、非法配置兜底与错误文本
import {
  formatPtcCallLimitMessage,
  normalizePtcCallsPerMinute,
  PTC_DEFAULT_MAX_SUB_CALLS_PER_MINUTE,
  resolvePtcCallAllowance,
} from '../ptcBudgetCore';

describe('resolvePtcCallAllowance', () => {
  it('按超时分钟数与每分钟额度折算总尝试次数', () => {
    expect(resolvePtcCallAllowance(120_000)).toBe(2048);
    expect(resolvePtcCallAllowance(60_000, 2)).toBe(2);
    expect(resolvePtcCallAllowance(30_000, 3)).toBe(1);
    expect(resolvePtcCallAllowance(1, 1024)).toBe(1);
  });

  it('无截止时间为无限，缺省或非法超时按 120 秒兜底', () => {
    expect(resolvePtcCallAllowance(null)).toBe(Number.POSITIVE_INFINITY);
    expect(resolvePtcCallAllowance(undefined)).toBe(2048);
    expect(resolvePtcCallAllowance(0)).toBe(2048);
    expect(resolvePtcCallAllowance(Number.NaN)).toBe(2048);
  });
});

describe('normalizePtcCallsPerMinute', () => {
  it('非正数与非有限值回退默认值', () => {
    expect(normalizePtcCallsPerMinute(undefined)).toBe(PTC_DEFAULT_MAX_SUB_CALLS_PER_MINUTE);
    expect(normalizePtcCallsPerMinute(0)).toBe(PTC_DEFAULT_MAX_SUB_CALLS_PER_MINUTE);
    expect(normalizePtcCallsPerMinute(-1)).toBe(PTC_DEFAULT_MAX_SUB_CALLS_PER_MINUTE);
    expect(normalizePtcCallsPerMinute(Number.POSITIVE_INFINITY)).toBe(
      PTC_DEFAULT_MAX_SUB_CALLS_PER_MINUTE,
    );
    expect(normalizePtcCallsPerMinute(4)).toBe(4);
  });
});

describe('formatPtcCallLimitMessage', () => {
  it('给出额度、被拒调用序号、工具名、超时与循环提示', () => {
    const text = formatPtcCallLimitMessage({
      limit: 2,
      attempt: 3,
      perMinute: 2,
      timeoutMs: 60_000,
      toolName: 'echo',
    });
    expect(text).toContain('limit of 2 tool calls');
    expect(text).toContain('call 3 (echo) was not dispatched');
    expect(text).toContain('(2 per minute of its timeout; 60s limit)');
    expect(text).toContain('infinite loop');
  });
});
