// info continuationNudgeCore 单测：按原因选文本 / todo 清单附带 / 阶梯标注
import { buildContinuationNudge, pickContinuationNudgeText } from '../continuationNudgeCore';

const texts = {
  pausedTurn: 'PAUSED',
  emptyStop: 'EMPTY',
  unexpectedStop: 'UNEXPECTED',
  budget: 'BUDGET',
  inlineEdit: 'INLINE',
  unfinishedTodo: 'TODO',
  transportTruncated: 'TRUNCATED',
  manualContinue: 'MANUAL',
};

describe('pickContinuationNudgeText', () => {
  it('按原因映射文本', () => {
    expect(pickContinuationNudgeText('empty-stop', texts)).toBe('EMPTY');
    expect(pickContinuationNudgeText('unexpected-stop', texts)).toBe('UNEXPECTED');
    expect(pickContinuationNudgeText('budget', texts)).toBe('BUDGET');
    expect(pickContinuationNudgeText('inline-edit', texts)).toBe('INLINE');
    expect(pickContinuationNudgeText('unfinished-todo', texts)).toBe('TODO');
    expect(pickContinuationNudgeText('transport-truncated', texts)).toBe('TRUNCATED');
    expect(pickContinuationNudgeText('paused-turn', texts)).toBe('PAUSED');
    expect(pickContinuationNudgeText('manual-continue', texts)).toBe('MANUAL');
  });
});

describe('buildContinuationNudge', () => {
  it('基础文本 + 阶梯标注 + system-injection 包裹', () => {
    const nudge = buildContinuationNudge({ reason: 'empty-stop', round: 1, maxRounds: 3, texts });
    expect(nudge).toContain('<system-injection>');
    expect(nudge).toContain('</system-injection>');
    expect(nudge).toContain('EMPTY');
    expect(nudge).toContain('Attempt #1/3');
  });

  it('未完成 todo 原因附带待办清单', () => {
    const nudge = buildContinuationNudge({
      reason: 'unfinished-todo',
      round: 2,
      maxRounds: 3,
      texts,
      unfinishedTodos: ['写测试', '跑构建'],
    });
    expect(nudge).toContain('Unfinished tasks:');
    expect(nudge).toContain('- 写测试');
    expect(nudge).toContain('- 跑构建');
    expect(nudge).toContain('Attempt #2/3');
  });

  it('非 todo 原因不附带清单', () => {
    const nudge = buildContinuationNudge({
      reason: 'budget',
      round: 1,
      maxRounds: 3,
      texts,
      unfinishedTodos: ['x'],
    });
    expect(nudge).not.toContain('Unfinished tasks:');
  });

  it('附加纠正文本插入基础文本之后', () => {
    const nudge = buildContinuationNudge({
      reason: 'paused-turn',
      round: 1,
      maxRounds: 3,
      texts,
      extraText: 'EXTRA',
    });
    expect(nudge).toContain('PAUSED');
    expect(nudge).toContain('EXTRA');
    expect(nudge.indexOf('PAUSED')).toBeLessThan(nudge.indexOf('EXTRA'));
  });
});
