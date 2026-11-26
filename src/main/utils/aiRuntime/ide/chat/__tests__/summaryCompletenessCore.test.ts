/**
 * 摘要完成度守卫测试 — 输出上限截断的摘要不得作为完整摘要使用。
 */

import {
  collectSummaryAnchors,
  preserveSummaryAnchors,
  resolveSummaryText,
} from '../summaryCompletenessCore';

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

describe('summaryCompletenessCore 锚点保真', () => {
  it('收集用户显式要求记住的口令与关键词', () => {
    const anchors = collectSummaryAnchors([
      { role: 'user', content: '请记住这条口令：青花瓷42，后面要核对。' },
      { role: 'assistant', content: '记住这条口令：不应收集' },
      { role: 'user', content: '关键词：事件循环；再记一下：微任务优先。' },
    ]);
    expect(anchors).toContain('青花瓷42');
    expect(anchors).toContain('事件循环');
    expect(anchors).not.toContain('不应收集');
  });

  it('缺失锚点时补入既有「关键上下文」段落', () => {
    const summary = '## 目标\n整理资料\n\n## 关键上下文\n- 已读取 README';
    const result = preserveSummaryAnchors(summary, [
      { role: 'user', content: '请记住这条口令：青花瓷42。' },
    ]);
    expect(result).toContain('## 关键上下文\n- 用户明确要求记住：青花瓷42');
    expect(result.match(/## 关键上下文/g)).toHaveLength(1);
  });

  it('摘要已含锚点时不重复补录', () => {
    const summary = '## 关键上下文\n- 口令：青花瓷42';
    const result = preserveSummaryAnchors(summary, [
      { role: 'user', content: '请记住这条口令：青花瓷42。' },
    ]);
    expect(result).toBe(summary);
  });

  it('无既有标题时新建关键上下文段落', () => {
    const result = preserveSummaryAnchors('## 目标\n整理资料', [
      { role: 'user', content: '编号：A-42。' },
    ]);
    expect(result).toContain('## 关键上下文\n- 用户明确要求记住：A-42');
  });
});
