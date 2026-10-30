/**
 * 无头轮次策略注册表单测：设置、读取、清除与线程隔离。
 */

import {
  clearHeadlessTurnPolicy,
  getHeadlessTurnPolicy,
  setHeadlessTurnPolicy,
} from '../headlessTurnPolicy';

afterEach(() => {
  clearHeadlessTurnPolicy('thread-policy-a');
  clearHeadlessTurnPolicy('thread-policy-b');
});

describe('headlessTurnPolicy', () => {
  it('设置后可读取策略', () => {
    setHeadlessTurnPolicy('thread-policy-a', {
      systemPromptOverride: '渠道提示词',
      suppressAutoContinuation: true,
    });

    expect(getHeadlessTurnPolicy('thread-policy-a')).toEqual({
      systemPromptOverride: '渠道提示词',
      suppressAutoContinuation: true,
    });
  });

  it('清除后不再返回策略', () => {
    setHeadlessTurnPolicy('thread-policy-a', { suppressAutoContinuation: true });
    clearHeadlessTurnPolicy('thread-policy-a');

    expect(getHeadlessTurnPolicy('thread-policy-a')).toBeUndefined();
  });

  it('策略按线程隔离', () => {
    setHeadlessTurnPolicy('thread-policy-a', { systemPromptOverride: 'A' });
    setHeadlessTurnPolicy('thread-policy-b', { systemPromptOverride: 'B' });

    expect(getHeadlessTurnPolicy('thread-policy-a')?.systemPromptOverride).toBe('A');
    expect(getHeadlessTurnPolicy('thread-policy-b')?.systemPromptOverride).toBe('B');
  });
});
