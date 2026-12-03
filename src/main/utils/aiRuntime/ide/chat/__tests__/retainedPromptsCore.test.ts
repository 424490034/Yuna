/**
 * retainedPromptsCore 测试 — 用户原文筛选、预算裁剪（代理对安全）、文本回退位置与 token 账目
 */
import {
  DEFAULT_RETAINED_PROMPT_TOKEN_BUDGET,
  collectRetainedPrompts,
  composeRetainedTextView,
  isUserWrittenPrompt,
  renderRetainedPromptsBlock,
  resolveRetainedPromptBudget,
  type RetainedPromptCandidate,
} from '../retainedPromptsCore';

/** 构造显式来源为用户手写的候选 */
function userCandidate(content: string): RetainedPromptCandidate {
  return { role: 'user', content, attribution: 'user' };
}

describe('resolveRetainedPromptBudget', () => {
  it('缺省与超大值都收敛到 64K 上限', () => {
    expect(resolveRetainedPromptBudget(undefined)).toBe(DEFAULT_RETAINED_PROMPT_TOKEN_BUDGET);
    expect(resolveRetainedPromptBudget(100_000)).toBe(DEFAULT_RETAINED_PROMPT_TOKEN_BUDGET);
    expect(DEFAULT_RETAINED_PROMPT_TOKEN_BUDGET).toBe(64_000);
  });

  it('合法值向下取整，非法值回落默认', () => {
    expect(resolveRetainedPromptBudget(8_000)).toBe(8_000);
    expect(resolveRetainedPromptBudget(8_000.9)).toBe(8_000);
    expect(resolveRetainedPromptBudget(0)).toBe(1);
    expect(resolveRetainedPromptBudget(Number.NaN)).toBe(DEFAULT_RETAINED_PROMPT_TOKEN_BUDGET);
    expect(resolveRetainedPromptBudget(Number.POSITIVE_INFINITY)).toBe(
      DEFAULT_RETAINED_PROMPT_TOKEN_BUDGET,
    );
  });
});

describe('isUserWrittenPrompt', () => {
  it('仅保留显式来源为用户的条目', () => {
    expect(isUserWrittenPrompt(userCandidate('hello'))).toBe(true);
    expect(isUserWrittenPrompt({ role: 'user', content: 'hi', attribution: 'user' })).toBe(true);
  });

  it('来源位缺失时保守不保留', () => {
    expect(isUserWrittenPrompt({ role: 'user', content: 'legacy' })).toBe(false);
  });

  it('排除代理 / 合成 / 摘要 / 非用户角色 / 空正文', () => {
    expect(isUserWrittenPrompt({ role: 'user', content: 'x', attribution: 'agent' })).toBe(false);
    expect(isUserWrittenPrompt({ role: 'user', content: 'x', synthetic: true })).toBe(false);
    expect(isUserWrittenPrompt({ role: 'user', content: 'x', isSummary: true })).toBe(false);
    expect(isUserWrittenPrompt({ role: 'assistant', content: 'x' })).toBe(false);
    expect(isUserWrittenPrompt({ role: 'tool', content: 'x' })).toBe(false);
    expect(isUserWrittenPrompt({ role: 'system', content: 'x' })).toBe(false);
    expect(isUserWrittenPrompt(userCandidate('   '))).toBe(false);
  });
});

describe('collectRetainedPrompts', () => {
  it('全部 fit 时按最旧在前返回且不截断', () => {
    const result = collectRetainedPrompts(
      [userCandidate('aaaaa'), userCandidate('bbbbb')],
      { budgetTokens: 10, countTokens: (text) => text.length },
    );
    expect(result.prompts).toEqual(['aaaaa', 'bbbbb']);
    expect(result.truncated).toBe(false);
    expect(result.usedTokens).toBe(10);
  });

  it('超预算时丢弃最旧并截短首个保留项', () => {
    const result = collectRetainedPrompts(
      [userCandidate('aaaaaa'), userCandidate('bbbbbb')],
      { budgetTokens: 7, countTokens: (text) => text.length },
    );
    expect(result.prompts).toEqual(['a', 'bbbbbb']);
    expect(result.truncated).toBe(true);
    expect(result.usedTokens).toBe(7);
  });

  it('截断落在代理对中间时回退整码元', () => {
    const result = collectRetainedPrompts([userCandidate('😀😀')], {
      budgetTokens: 3,
      countTokens: (text) => text.length,
    });
    expect(result.prompts).toHaveLength(1);
    expect(result.prompts[0]).toBe('😀');
    expect(Array.from(result.prompts[0] ?? '').length).toBe(1);
  });

  it('排除非用户手写项且保持最旧在前', () => {
    const result = collectRetainedPrompts(
      [
        userCandidate('old'),
        { role: 'assistant' as const, content: 'assistant' },
        { role: 'user' as const, content: 'agent', attribution: 'agent' as const },
        userCandidate('new'),
      ],
      { budgetTokens: 100, countTokens: (text) => text.length },
    );
    expect(result.prompts).toEqual(['old', 'new']);
  });

  it('预算不足时不再保留任何内容并标记截断', () => {
    const result = collectRetainedPrompts([userCandidate('abc')], {
      budgetTokens: 1,
      countTokens: (text) => (text.length > 0 ? 5 : 0),
    });
    expect(result.prompts).toEqual([]);
    expect(result.truncated).toBe(true);
  });
});

describe('renderRetainedPromptsBlock', () => {
  it('无提示时返回空串', () => {
    expect(renderRetainedPromptsBlock({ prompts: [], truncated: false, usedTokens: 0 })).toBe('');
  });

  it('包含声明与原文，截断时附加预算告警', () => {
    const block = renderRetainedPromptsBlock({
      prompts: ['keep me'],
      truncated: true,
      usedTokens: 7,
    });
    expect(block).toContain('keep me');
    expect(block).toMatch(/retained/i);
    expect(block).toMatch(/truncated/i);
  });
});

describe('composeRetainedTextView', () => {
  it('按 摘要 → 保留提示 → 归档文本 的顺序拼接并计量', () => {
    const result = composeRetainedTextView({
      summary: 'SUMMARY',
      prompts: ['P1', 'P2'],
      archiveText: 'ARCHIVE',
      countTokens: (text) => text.length,
    });
    const summaryIndex = result.text.indexOf('SUMMARY');
    const firstPromptIndex = result.text.indexOf('P1');
    const secondPromptIndex = result.text.indexOf('P2');
    const archiveIndex = result.text.indexOf('ARCHIVE');
    expect(summaryIndex).toBeGreaterThanOrEqual(0);
    expect(summaryIndex).toBeLessThan(firstPromptIndex);
    expect(firstPromptIndex).toBeLessThan(secondPromptIndex);
    expect(secondPromptIndex).toBeLessThan(archiveIndex);
    expect(result.totalTokens).toBe(result.text.length);
    expect(result.retainedTokens).toBeGreaterThan(0);
  });

  it('无保留提示时不插入空提示块', () => {
    const result = composeRetainedTextView({
      summary: 'SUMMARY',
      prompts: [],
      archiveText: 'ARCHIVE',
      countTokens: (text) => text.length,
    });
    expect(result.retainedBlock).toBe('');
    expect(result.retainedTokens).toBe(0);
    expect(result.text).toBe('SUMMARY\n\nARCHIVE');
  });
});
