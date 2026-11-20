/**
 * chatContinuationCore 测试：续跑启动历史守卫 / 原生续跑计划
 */
import {
  buildNativeResumeMessages,
  canStartIdeTurnWithHistory,
  planNativeTurnResume,
  type NativeResumeTurnMessage,
} from '../chatContinuationCore';

describe('canStartIdeTurnWithHistory', () => {
  it('线程存在且历史非空时允许启动', () => {
    expect(canStartIdeTurnWithHistory({ threadExists: true, historyLength: 1 })).toBe(true);
  });

  it('线程已删除时拒绝启动', () => {
    expect(canStartIdeTurnWithHistory({ threadExists: false, historyLength: 1 })).toBe(false);
  });

  it('历史为空时拒绝启动', () => {
    expect(canStartIdeTurnWithHistory({ threadExists: true, historyLength: 0 })).toBe(false);
  });
});

/** 构造用户消息 */
function user(text: string, hasParts = false): NativeResumeTurnMessage {
  return { role: 'user', text, hasToolCall: false, conversational: true, hasParts };
}

/** 构造助手消息 */
function assistant(
  input: { text?: string; hasToolCall?: boolean; conversational?: boolean } = {},
): NativeResumeTurnMessage {
  return {
    role: 'assistant',
    text: input.text ?? '',
    hasToolCall: input.hasToolCall ?? false,
    conversational: input.conversational ?? true,
  };
}

describe('planNativeTurnResume', () => {
  it('截断空尾：原样续跑原始 prompt 并只丢弃截断轮', () => {
    const messages = [user('实现登录'), assistant()];
    const plan = planNativeTurnResume(messages);
    expect(plan).toEqual({
      kind: 'resume',
      promptIndex: 0,
      promptText: '实现登录',
      dropIndexes: [1],
    });
    if (plan.kind !== 'resume') {
      throw new Error('应为原生续跑计划');
    }
    // info 续跑上下文保留原始 prompt，不合成也不追加用户消息
    expect(buildNativeResumeMessages(messages, plan)).toEqual([messages[0]]);
  });

  it('纯附件提问（无正文）也是未回答 prompt，原样续跑', () => {
    const plan = planNativeTurnResume([user('', true), assistant()]);
    expect(plan).toEqual({
      kind: 'resume',
      promptIndex: 0,
      promptText: '',
      dropIndexes: [1],
    });
  });

  it('空文本且无附件：不作为续跑目标（回落合成续跑）', () => {
    expect(planNativeTurnResume([user(''), assistant()])).toEqual({ kind: 'continue' });
  });

  it('上轮已有正文或工具产出：回落合成续跑，不重复上一轮内容', () => {
    expect(planNativeTurnResume([user('实现登录'), assistant({ text: '已实现' })])).toEqual({
      kind: 'continue',
    });
    expect(planNativeTurnResume([user('实现登录'), assistant({ hasToolCall: true })])).toEqual({
      kind: 'continue',
    });
  });

  it('无丢弃时不改写上下文（返回原引用）', () => {
    const messages = [user('第一轮'), assistant({ text: '完成' }), user('第二轮')];
    const plan = planNativeTurnResume(messages);
    if (plan.kind !== 'resume') {
      throw new Error('应为原生续跑计划');
    }
    expect(buildNativeResumeMessages(messages, plan)).toBe(messages);
  });
});
