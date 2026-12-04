/**
 * 压缩 token 预算单测
 *
 * 覆盖：预扫一次分词、重复复算不再分词、内容变更只重算变更条目、锚定与前缀口径。
 */

import { createCompactionTokenBudget } from '../compactionBudgetCore';

/** 预算条目形状（与压缩历史同构） */
interface BudgetItem {
  role: string;
  content: string;
  parts?: unknown[];
  usage?: { inputTokens: number; cacheReadTokens: number; cacheWriteTokens: number };
}

/** 构造计数器分词器（每字符 1 token） */
function countingEstimator(): { estimate: (text: string) => number; calls: () => number } {
  let calls = 0;
  return {
    estimate: (text) => {
      calls += 1;
      return text.length;
    },
    calls: () => calls,
  };
}

describe('compactionBudgetCore', () => {
  it('构建时只分词一次，重复复算不再分词', () => {
    const estimator = countingEstimator();
    const items: BudgetItem[] = [
      { role: 'user', content: 'aa' },
      { role: 'assistant', content: 'bbb' },
      { role: 'user', content: 'cccc' },
    ];
    const budget = createCompactionTokenBudget({
      items,
      estimateText: estimator.estimate,
      imageTokens: 10,
    });
    expect(estimator.calls()).toBe(3);
    expect(budget.totalTokens()).toBe(9);
    expect(budget.totalTokens()).toBe(9);
    expect(budget.tokensOf(1)).toBe(3);
    expect(estimator.calls()).toBe(3);
  });

  it('reconcile 未变更时不重算，变更条目只重算一次', () => {
    const estimator = countingEstimator();
    const items: BudgetItem[] = [
      { role: 'user', content: 'aa' },
      { role: 'assistant', content: 'bbb' },
    ];
    const budget = createCompactionTokenBudget({ items, estimateText: estimator.estimate });
    const unchanged = items.map((item) => ({ ...item }));
    budget.reconcile(unchanged);
    expect(estimator.calls()).toBe(2);
    const changed = [items[0], { ...items[1], content: 'bbbbbb' }];
    budget.reconcile(changed);
    expect(estimator.calls()).toBe(3);
    expect(budget.totalTokens()).toBe(8);
  });

  it('锚定复用 usage 总量，缺失锚时计入非消息前缀', () => {
    const items: BudgetItem[] = [
      { role: 'user', content: 'aa' },
      {
        role: 'assistant',
        content: 'bbb',
        usage: { inputTokens: 100, cacheReadTokens: 20, cacheWriteTokens: 5 },
      },
      { role: 'user', content: 'cccc' },
    ];
    const budget = createCompactionTokenBudget({ items, estimateText: (text) => text.length });
    expect(budget.anchoredTokens()).toBe(107);
    expect(budget.prefixTokens()).toBe(98);
    expect(budget.anchoredTokens(7)).toBe(107);
    const noAnchor = createCompactionTokenBudget({
      items: items.slice(0, 1),
      estimateText: (text) => text.length,
    });
    expect(noAnchor.anchoredTokens(7)).toBe(9);
  });

  it('保留尾部起点按预算一次复算', () => {
    const items: BudgetItem[] = [10, 20, 30, 40].map((length, index) => ({
      role: index % 2 === 0 ? 'user' : 'assistant',
      content: 'x'.repeat(length),
    }));
    const budget = createCompactionTokenBudget({ items, estimateText: (text) => text.length });
    // info 预算 55：从尾累计 40+30=70 超预算，停在 40 起始的 index 3 并前移 user 边界
    expect(budget.retainStart(4, 137)).toBe(3);
    expect(budget.retainStart(4, 1000)).toBe(0);
  });

  it('图片按 low-detail 固定档计入', () => {
    const budget = createCompactionTokenBudget({
      items: [{ role: 'user', content: 'x', parts: [{ kind: 'image_ref' }] }],
      estimateText: () => 1,
      imageTokens: 256,
    });
    expect(budget.totalTokens()).toBe(257);
  });

  it('提供 provider 目标时按厂商规则计入 image_ref（OpenAI low 档覆盖固定档）', () => {
    const budget = createCompactionTokenBudget({
      items: [{ role: 'user', content: 'x', parts: [{ kind: 'image_ref' }] }],
      estimateText: () => 1,
      imageTokens: 256,
      imageTokenTarget: { vendorId: 'openai' },
    });
    // info OpenAI low 未知尺寸 = ceil(256 patch × 1.2) = 308，正文 1 → 309
    expect(budget.totalTokens()).toBe(309);
  });

  it('未知 provider 目标回退固定档', () => {
    const budget = createCompactionTokenBudget({
      items: [{ role: 'user', content: 'x', parts: [{ kind: 'image_ref' }] }],
      estimateText: () => 1,
      imageTokens: 256,
      imageTokenTarget: { vendorId: 'mystery-vendor' },
    });
    expect(budget.totalTokens()).toBe(257);
  });
});
