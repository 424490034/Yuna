/**
 * 摘要完成度守卫测试 — 输出上限截断的摘要不得作为完整摘要使用。
 */

import { resolveSummaryText } from '../summaryCompletenessCore';

describe('resolveSummaryText 摘要完成度判定', () => {
  it('finishReason=length 时拒绝文本并给出截断原因', () => {
    const outcome = resolveSummaryText({
      finishReason: 'length',
      text: '被输出上限截断的半截摘要',
      label: '历史摘要',
    });
    expect(outcome.ok).toBe(false);
    if (outcome.ok) {
      throw new Error('截断摘要不应通过');
    }
    expect(outcome.reason).toBe('truncated');
    expect(outcome.message).toContain('length');
  });

  it('finishReason=stop 且文本非空时接受文本', () => {
    const outcome = resolveSummaryText({
      finishReason: 'stop',
      text: '完整摘要正文',
      label: '历史摘要',
    });
    expect(outcome).toEqual({ ok: true, text: '完整摘要正文' });
  });

  it('文本为空时判为空产物（不区分 finishReason）', () => {
    const outcome = resolveSummaryText({
      finishReason: 'stop',
      text: '   ',
      label: '增量摘要合并',
    });
    expect(outcome.ok).toBe(false);
    if (outcome.ok) {
      throw new Error('空摘要不应通过');
    }
    expect(outcome.reason).toBe('empty');
  });

  it('未知 finishReason 不拦截非空文本', () => {
    const outcome = resolveSummaryText({
      finishReason: undefined,
      text: '摘要正文',
      label: '历史摘要',
    });
    expect(outcome.ok).toBe(true);
  });
});
