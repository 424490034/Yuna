/**
 * @jest-environment node
 */
// info 账单上限与时钟配额窗口二分测试
import { classifyUsageLimitKind } from '../usageLimitKindCore';

describe('classifyUsageLimitKind 账单 vs 窗口', () => {
  it('402 余额不足判账单上限（充值可解）', () => {
    expect(classifyUsageLimitKind(402, 'Insufficient Balance')).toBe('billing');
    expect(classifyUsageLimitKind(402, 'HTTP 402 error')).toBe('billing');
  });

  it('信用卡/预付费余额耗尽判账单上限', () => {
    expect(classifyUsageLimitKind(429, 'You have run out of credits, add more to continue')).toBe('billing');
    expect(classifyUsageLimitKind(429, 'prepaid balance is used up')).toBe('billing');
    expect(classifyUsageLimitKind(429, 'monthly spend limit reached')).toBe('billing');
  });

  it('时钟窗口配额（含重置提示）判窗口', () => {
    expect(
      classifyUsageLimitKind(429, '已达到 5 小时的使用上限。您的限额将在 2026-08-06 重置。'),
    ).toBe('window');
    expect(classifyUsageLimitKind(429, 'You have exhausted your quota for this month')).toBe('window');
  });

  it('并发上限与每分钟节流不属于额度二分', () => {
    expect(classifyUsageLimitKind(429, 'Too many concurrent requests')).toBeUndefined();
    expect(classifyUsageLimitKind(429, 'Rate limit exceeded per minute')).toBeUndefined();
  });

  it('普通限流与无额度语义不分类', () => {
    expect(classifyUsageLimitKind(429, 'Too many requests')).toBeUndefined();
    expect(classifyUsageLimitKind(500, 'internal server error')).toBeUndefined();
    expect(classifyUsageLimitKind(undefined, undefined)).toBeUndefined();
  });
});
