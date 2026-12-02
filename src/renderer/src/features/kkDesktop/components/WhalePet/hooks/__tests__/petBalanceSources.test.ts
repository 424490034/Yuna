/**
 * petBalanceSources.test — 余额播报计划组装契约。
 *
 * 覆盖：服务商额度紧张度换算、本地用量费用/ token 双口径、预算不可用返回 null、
 * 说明行拼接与失败提示文案。
 */
import {
  buildNoLocalUsageBubble,
  buildNoReportBubble,
  planLocalUsageAnnounce,
  planProviderQuotaAnnounce,
} from '../petBalanceSources';

describe('planProviderQuotaAnnounce 服务商额度计划', () => {
  it('剩余远高于最低阈值时档位靠前（充足）', () => {
    const plan = planProviderQuotaAnnounce({
      providerLabel: 'Antigravity',
      creditAmount: 100,
      minCreditAmount: 10,
    });
    expect(plan.tier).toBe(0);
    expect(plan.bubble).toContain('Antigravity：剩余 100 / 最低可用 10');
  });

  it('剩余刚好等于最低阈值时按见底（100%）', () => {
    const plan = planProviderQuotaAnnounce({
      providerLabel: 'Antigravity',
      creditAmount: 10,
      minCreditAmount: 10,
    });
    expect(plan.percent).toBe(100);
    expect(plan.tier).toBe(5);
  });

  it('剩余为 0 或负数直接见底', () => {
    expect(
      planProviderQuotaAnnounce({ providerLabel: 'A', creditAmount: 0, minCreditAmount: 5 }).percent,
    ).toBe(100);
    expect(
      planProviderQuotaAnnounce({ providerLabel: 'A', creditAmount: -3, minCreditAmount: 5 }).percent,
    ).toBe(100);
  });
});

describe('planLocalUsageAnnounce 本地用量计划', () => {
  /** 报表样例：日均 1.5，今日 1.5 → 预算 3 → 50% */
  const report = {
    currency: 'USD' as const,
    days: [{ total: 1 }, { total: 2 }],
    today: { total: 1.5, tokens: 1500 },
  };

  it('费用口径：已用今日花费，预算为日均 × 2', () => {
    const plan = planLocalUsageAnnounce({ report, costEnabled: true, notes: [] });
    expect(plan?.percent).toBe(50);
    expect(plan?.bubble).toContain('已用 $1.50 / 预算 $3.00');
  });

  it('费用关闭时按 token 口径给出真实用量', () => {
    const plan = planLocalUsageAnnounce({
      report: {
        currency: 'USD',
        days: [
          { total: 0, inputTokens: 1000, outputTokens: 500 },
          { total: 0, inputTokens: 1000, cacheReadTokens: 500 },
        ],
        today: { total: 0, tokens: 1500 },
      },
      costEnabled: false,
      notes: [],
    });
    // 日均为 1500 token → 预算 3000 → 已用 1500 为 50%
    expect(plan?.percent).toBe(50);
    expect(plan?.bubble).toContain('tokens');
    expect(plan?.bubble).not.toContain('$');
  });

  it('日均为 0（无历史用量）时返回 null，交由调用方说明', () => {
    expect(
      planLocalUsageAnnounce({
        report: { currency: 'USD', days: [], today: { total: 0, tokens: 0 } },
        costEnabled: true,
        notes: [],
      }),
    ).toBeNull();
    expect(
      planLocalUsageAnnounce({
        report: { currency: 'USD', days: [{ total: 0 }], today: { total: 0, tokens: 0 } },
        costEnabled: true,
        notes: [],
      }),
    ).toBeNull();
  });

  it('说明行追加在气泡末尾', () => {
    const plan = planLocalUsageAnnounce({
      report,
      costEnabled: true,
      notes: ['（还没登记服务商额度，按本地用量估算）'],
    });
    expect(plan?.bubble).toContain('（还没登记服务商额度，按本地用量估算）');
  });
});

describe('失败提示文案', () => {
  it('报表缺失提示包含说明行', () => {
    const text = buildNoReportBubble(['（这次没查到服务商额度，先按本地用量看看）']);
    expect(text).toContain('这次没查到余额数据…');
    expect(text).toContain('这次没查到服务商额度');
  });

  it('本地用量不可用提示包含说明行', () => {
    const text = buildNoLocalUsageBubble([]);
    expect(text).toBe('本地用量统计暂不可用…');
  });
});
