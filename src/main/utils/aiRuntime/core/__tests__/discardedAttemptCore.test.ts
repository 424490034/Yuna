/**
 * @jest-environment node
 */
// info 丢弃重试计费纯核心测试：
// info 验证失败尝试相对基线的增量计费判定，无 token 时省略
import type { AccumulatedUsage } from '../usageObserver';
import {
  diffUsage,
  hasBillableUsage,
  resolveDiscardedAttemptBilling,
} from '../discardedAttemptCore';

// info 构造用法快照
const usage = (overrides: Partial<AccumulatedUsage> = {}): AccumulatedUsage => ({
  inputTokens: 0,
  outputTokens: 0,
  totalTokens: 0,
  cachedTokens: 0,
  cachedWriteTokens: 0,
  reasoningTokens: 0,
  ...overrides,
});

describe('diffUsage', () => {
  // info 逐字段取正增量，基线不回退
  it('逐字段取正增量', () => {
    const diff = diffUsage(
      usage({ inputTokens: 100, outputTokens: 40, totalTokens: 140 }),
      usage({ inputTokens: 30, outputTokens: 10, totalTokens: 40 }),
    );
    expect(diff.inputTokens).toBe(70);
    expect(diff.outputTokens).toBe(30);
    expect(diff.totalTokens).toBe(100);
  });

  // info 当前低于基线时钳制为 0
  it('当前低于基线时钳制为 0', () => {
    const diff = diffUsage(usage({ inputTokens: 10 }), usage({ inputTokens: 30 }));
    expect(diff.inputTokens).toBe(0);
  });
});

describe('hasBillableUsage', () => {
  // info 任一 token 大于 0 即可计费
  it('任一 token 大于 0 计费', () => {
    expect(hasBillableUsage(usage({ cachedTokens: 1 }))).toBe(true);
    expect(hasBillableUsage(usage({ cachedWriteTokens: 5 }))).toBe(true);
    expect(hasBillableUsage(usage({ reasoningTokens: 2 }))).toBe(true);
  });

  // info 全零或缺失不计费
  it('全零或缺失不计费', () => {
    expect(hasBillableUsage(usage())).toBe(false);
    expect(hasBillableUsage(null)).toBe(false);
    expect(hasBillableUsage(undefined)).toBe(false);
  });
});

describe('resolveDiscardedAttemptBilling', () => {
  // info 有增量时返回带尝试序号的计费快照
  it('有增量时返回计费快照', () => {
    const billing = resolveDiscardedAttemptBilling({
      current: usage({ inputTokens: 120, outputTokens: 30, totalTokens: 150 }),
      baseline: usage({ inputTokens: 20, outputTokens: 0, totalTokens: 20 }),
      attempt: 2,
    });
    expect(billing).toEqual({
      attempt: 2,
      usage: usage({ inputTokens: 100, outputTokens: 30, totalTokens: 130 }),
    });
  });

  // info 无 token 增量时省略（返回 null）
  it('无 token 增量时省略', () => {
    const billing = resolveDiscardedAttemptBilling({
      current: usage({ inputTokens: 20 }),
      baseline: usage({ inputTokens: 20 }),
      attempt: 1,
    });
    expect(billing).toBeNull();
  });
});
