/**
 * @jest-environment node
 */
// 自动重加入预算测试：5 分钟窗口内最多 3 次、窗口滑动后恢复、reset 清空。

import {
  RELAY_REJOIN_MAX_ATTEMPTS,
  RELAY_REJOIN_WINDOW_MS,
  RelayRejoinBudget,
} from '../relayRejoinCore';

describe('RelayRejoinBudget', () => {
  it('窗口内最多允许 3 次，第 4 次返回 false 且不再记录', () => {
    const budget = new RelayRejoinBudget();
    const now = 1_000;
    expect(budget.tryConsume(now)).toBe(true);
    expect(budget.tryConsume(now)).toBe(true);
    expect(budget.tryConsume(now)).toBe(true);
    expect(budget.used(now)).toBe(RELAY_REJOIN_MAX_ATTEMPTS);
    expect(budget.remaining(now)).toBe(0);
    expect(budget.exhausted(now)).toBe(true);
    expect(budget.tryConsume(now)).toBe(false);
    expect(budget.used(now)).toBe(RELAY_REJOIN_MAX_ATTEMPTS);
  });

  it('滑出 5 分钟窗口的记录会被释放', () => {
    const budget = new RelayRejoinBudget();
    const start = 10_000;
    budget.tryConsume(start);
    budget.tryConsume(start);
    budget.tryConsume(start);
    expect(budget.tryConsume(start + RELAY_REJOIN_WINDOW_MS - 1)).toBe(false);
    expect(budget.tryConsume(start + RELAY_REJOIN_WINDOW_MS + 1)).toBe(true);
    expect(budget.used(start + RELAY_REJOIN_WINDOW_MS + 1)).toBe(1);
  });

  it('reset 后重新获得完整预算', () => {
    const budget = new RelayRejoinBudget();
    const now = 5_000;
    budget.tryConsume(now);
    budget.tryConsume(now);
    budget.tryConsume(now);
    budget.reset();
    expect(budget.used(now)).toBe(0);
    expect(budget.remaining(now)).toBe(RELAY_REJOIN_MAX_ATTEMPTS);
    expect(budget.tryConsume(now)).toBe(true);
  });

  it('支持自定义窗口与次数', () => {
    const budget = new RelayRejoinBudget({ windowMs: 1_000, maxAttempts: 1 });
    expect(budget.tryConsume(0)).toBe(true);
    expect(budget.tryConsume(500)).toBe(false);
    expect(budget.tryConsume(1_100)).toBe(true);
  });
});
