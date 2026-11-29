/**
 * petBalanceModel.test — 余额分档纯函数契约。
 *
 * 覆盖：用量百分比夹取、档位下标复用、6 档气泡文案区分、素材池夹取、
 * 本地用量预算口径（近 7 日日均 × 2）与外部服务商额度提取。
 */
import {
  balanceTierIndex,
  buildBalanceBubble,
  computeBalancePercent,
  pickBalanceUsage,
  pickProviderQuota,
  resolveBalancePool,
  type BalanceTier,
} from '../petBalanceModel';

describe('computeBalancePercent 用量百分比', () => {
  it('常规比例四舍五入（1/3 归 33）', () => {
    expect(computeBalancePercent(25, 100)).toBe(25);
    expect(computeBalancePercent(1, 3)).toBe(33);
    expect(computeBalancePercent(2, 3)).toBe(67);
  });

  it('预算 <= 0 返回 0（未配置预算时不做除零）', () => {
    expect(computeBalancePercent(10, 0)).toBe(0);
    expect(computeBalancePercent(10, -5)).toBe(0);
  });

  it('用量超限夹到 100，负数用量夹到 0', () => {
    expect(computeBalancePercent(150, 100)).toBe(100);
    expect(computeBalancePercent(-3, 100)).toBe(0);
  });

  it('非有限数值按 0 处理', () => {
    expect(computeBalancePercent(Number.NaN, 100)).toBe(0);
    expect(computeBalancePercent(10, Number.POSITIVE_INFINITY)).toBe(0);
  });
});

describe('balanceTierIndex 档位下标（复用动画配置导出）', () => {
  it('按 20% 分段，满值归第 5 档', () => {
    expect([0, 19, 20, 39, 40, 59, 60, 79, 80, 99].map(balanceTierIndex)).toEqual([
      0, 0, 1, 1, 2, 2, 3, 3, 4, 4,
    ]);
    expect(balanceTierIndex(100)).toBe(5);
  });
});

describe('buildBalanceBubble 六档气泡文案', () => {
  /** 六档文案（同参同序生成） */
  const heads = ([0, 1, 2, 3, 4, 5] as BalanceTier[]).map((tier) =>
    buildBalanceBubble({ percent: tier * 20, tier, usedText: '已用 $1.00', limitText: '预算 $5.00', providerLabel: '' }),
  );

  it('六档文案互不相同且逐档递进', () => {
    expect(new Set(heads).size).toBe(6);
    expect(heads[0]).toContain('充足');
    expect(heads[3]).toContain('偏低');
    expect(heads[4]).toContain('告急');
    expect(heads[5]).toContain('见底');
  });

  it('包含用量与预算明细', () => {
    expect(heads[2]).toContain('已用 $1.00 / 预算 $5.00');
  });

  it('服务商额度时明细行带服务商名', () => {
    const text = buildBalanceBubble({
      percent: 80,
      tier: 4,
      usedText: '剩余 8',
      limitText: '最低可用 10',
      providerLabel: 'Antigravity',
    });
    expect(text).toContain('Antigravity：剩余 8 / 最低可用 10');
  });

  it('明细缺失时只输出档位语义', () => {
    const text = buildBalanceBubble({ percent: 0, tier: 0, usedText: '', limitText: '', providerLabel: '' });
    expect(text).toBe('余额充足，钱包鼓鼓的～');
  });
});

describe('resolveBalancePool 素材池夹取', () => {
  it('空池返回空串（素材未补齐不报错）', () => {
    expect(resolveBalancePool([], 3)).toBe('');
  });

  it('单素材池始终取唯一素材', () => {
    expect(resolveBalancePool(['翻钱包'], 0)).toBe('翻钱包');
    expect(resolveBalancePool(['翻钱包'], 5)).toBe('翻钱包');
  });

  it('多素材池按 index % length 循环取用', () => {
    const pool = ['a', 'b', 'c'];
    expect(resolveBalancePool(pool, 0)).toBe('a');
    expect(resolveBalancePool(pool, 4)).toBe('b');
    expect(resolveBalancePool(pool, 5)).toBe('c');
  });

  it('负下标回绕到池尾，非有限下标回绕到池首', () => {
    const pool = ['a', 'b', 'c'];
    expect(resolveBalancePool(pool, -1)).toBe('c');
    expect(resolveBalancePool(pool, Number.NaN)).toBe('a');
  });
});

describe('pickBalanceUsage 本地用量预算口径', () => {
  it('预算 = 近 7 日日均用量 × 2，已用取今日用量', () => {
    const usage = pickBalanceUsage({
      days: [{ total: 1 }, { total: 2 }, { total: 3 }],
      today: { total: 2 },
    });
    expect(usage.used).toBe(2);
    expect(usage.limit).toBe(4);
    expect(computeBalancePercent(usage.used, usage.limit)).toBe(50);
  });

  it('无日桶或全零时预算归 0（交由外部额度兜底）', () => {
    expect(pickBalanceUsage({ days: [], today: { total: 0 } })).toEqual({ used: 0, limit: 0 });
    expect(pickBalanceUsage({ days: [{ total: 0 }, { total: 0 }], today: { total: 0 } })).toEqual({
      used: 0,
      limit: 0,
    });
  });

  it('非法用量按 0 处理', () => {
    const usage = pickBalanceUsage({
      days: [{ total: Number.NaN }, { total: 2 }],
      today: { total: Number.NaN },
    });
    expect(usage.used).toBe(0);
    expect(usage.limit).toBe(2);
  });
});

describe('pickProviderQuota 外部服务商额度提取', () => {
  /** 构造含 OAuth 额度快照 */
  const makeSnapshot = (usage: Record<string, unknown>): Record<string, unknown> => ({
    models: {
      providers: [
        {
          id: 'antigravity-1',
          displayName: 'Antigravity',
          oauthAuth: { provider: 'antigravity', usage },
        },
      ],
    },
  });

  it('命中已知额度时返回剩余额度与最低阈值', () => {
    const quota = pickProviderQuota(
      makeSnapshot({ known: true, creditAmount: 12.5, minCreditAmount: 10 }),
    );
    expect(quota).toEqual({ providerLabel: 'Antigravity', creditAmount: 12.5, minCreditAmount: 10 });
  });

  it('额度未知或字段缺失返回 null', () => {
    expect(pickProviderQuota(makeSnapshot({ known: false }))).toBeNull();
    expect(pickProviderQuota(makeSnapshot({ known: true, creditAmount: 5 }))).toBeNull();
    expect(pickProviderQuota(null)).toBeNull();
    expect(pickProviderQuota({ models: { providers: [] } })).toBeNull();
  });

  it('多个服务商时优先命中登记的服务商 id', () => {
    const snapshot = {
      models: {
        providers: [
          { id: 'codex-1', displayName: 'Codex', oauthAuth: { provider: 'codex' } },
          {
            id: 'antigravity-2',
            displayName: 'Antigravity',
            oauthAuth: { provider: 'antigravity', usage: { known: true, creditAmount: 3, minCreditAmount: 2 } },
          },
        ],
      },
    };
    expect(pickProviderQuota(snapshot, 'antigravity-2')?.providerLabel).toBe('Antigravity');
  });
});
