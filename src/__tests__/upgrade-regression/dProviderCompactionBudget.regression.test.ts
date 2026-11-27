/**
 * D 层回归：Provider 图片数量预算、压缩 token 预算与输出窗口拟合。
 * 使用真实纯逻辑，不发起模型请求。
 */

import {
  GLOBAL_IMAGE_COUNT_FLOOR,
  resolveImageCountBudget,
} from '../../main/utils/aiRuntime/core/providerImageCountBudgetCore';
import {
  createCompactionTokenBudget,
  type CompactionBudgetItem,
} from '../../main/utils/aiRuntime/ide/chat/compactionBudgetCore';
import {
  fitOutputTokensToContextWindow,
  MIN_FITTED_OUTPUT_TOKENS,
  type OutputBudgetPrompt,
  type TokenCounter,
} from '../../main/utils/aiRuntime/core/outputBudgetCore';

/** 单个消息的 token 计数：字符串按字符数 */
const countMessage = (message: unknown): number =>
  typeof message === 'string' ? message.length : 0;

/** 测试用 token 计数器 */
const counter: TokenCounter = {
  countTokens: (fragments: readonly string[]) =>
    fragments.reduce((sum, fragment) => sum + fragment.length, 0),
  countMessages: (messages: readonly unknown[]) =>
    messages.reduce((sum, message) => sum + countMessage(message), 0),
  countMessage,
};

describe('D 层：Provider 图片数量预算', () => {
  it('官方端点按模型版本收窄数量上限', () => {
    expect(
      resolveImageCountBudget({ vendorId: 'anthropic', modelId: 'claude-3-5-sonnet' }, true),
    ).toBe(100);
    expect(
      resolveImageCountBudget({ vendorId: 'anthropic', modelId: 'claude-4-6-sonnet' }, true),
    ).toBe(600);
  });

  it('非官方端点回落到通用档', () => {
    expect(resolveImageCountBudget({ vendorId: 'anthropic' }, false)).toBe(90);
    expect(resolveImageCountBudget({ vendorId: 'deepseek' }, false)).toBe(5);
    expect(resolveImageCountBudget({ vendorId: 'deepseek' }, true)).toBe(600);
  });

  it('未知 provider 使用全局下限', () => {
    expect(resolveImageCountBudget({ vendorId: 'unknown-vendor' }, true)).toBe(
      GLOBAL_IMAGE_COUNT_FLOOR,
    );
  });
});

describe('D 层：压缩 token 预算', () => {
  it('统计总量、单项 token 与锚点口径', () => {
    const items: CompactionBudgetItem[] = [
      { role: 'user', content: 'aa' },
      {
        role: 'assistant',
        content: 'bbbb',
        usage: { inputTokens: 100, cacheReadTokens: 0, cacheWriteTokens: 0 },
      },
      { role: 'user', content: 'c' },
    ];
    const budget = createCompactionTokenBudget({ items, estimateText: (text) => text.length });
    expect(budget.totalTokens()).toBe(7);
    expect(budget.tokensOf(1)).toBe(4);
    expect(budget.anchoredTokens()).toBe(105);
    expect(budget.prefixTokens()).toBe(98);
    expect(budget.retainStart(2, 1000)).toBe(2);
  });

  it('增量重算只更新变化项并刷新总量', () => {
    const items: CompactionBudgetItem[] = [
      { role: 'user', content: 'aa' },
      { role: 'assistant', content: 'bbbb' },
      { role: 'user', content: 'c' },
    ];
    const budget = createCompactionTokenBudget({ items, estimateText: (text) => text.length });
    budget.reconcile([
      items[0],
      { role: 'assistant', content: 'bb' },
      items[2],
    ]);
    expect(budget.totalTokens()).toBe(5);
    expect(budget.tokensOf(1)).toBe(2);
  });
});

describe('D 层：输出窗口拟合', () => {
  it('上下文充足时保留请求的输出上限', () => {
    const prompt: OutputBudgetPrompt = { messages: ['hello'] };
    expect(
      fitOutputTokensToContextWindow(
        { maxTokens: 4096, contextWindow: 10_000 },
        prompt,
        4096,
        counter,
      ),
    ).toBe(4096);
  });

  it('上下文不足时收窄到最小输出地板', () => {
    const prompt: OutputBudgetPrompt = { messages: ['x'.repeat(5000)] };
    expect(
      fitOutputTokensToContextWindow(
        { maxTokens: 4096, contextWindow: 2000 },
        prompt,
        4096,
        counter,
      ),
    ).toBe(MIN_FITTED_OUTPUT_TOKENS);
  });

  it('宿主省略默认上限且未显式请求时返回 undefined', () => {
    expect(
      fitOutputTokensToContextWindow(
        { maxTokens: 4096, contextWindow: 10_000, isOpenRouterHost: true },
        { messages: ['hello'] },
        undefined,
        counter,
      ),
    ).toBeUndefined();
  });
});
