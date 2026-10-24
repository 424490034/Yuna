/**
 * 侧路问答（/btw）隔离与生成接线单测。
 */

import { createBtwTurnRunner, type BtwTurnRunnerDeps } from '../btwTurnService';
import { buildSideTurnMessages, createSideTurnStore } from '../sideTurnCore';

/**
 * 构造可控运行器依赖
 *
 * @param answers 依次返回的模型文本
 * @returns 依赖与调用记录
 */
function makeDeps(answers: string[]): {
  deps: BtwTurnRunnerDeps;
  calls: Array<Array<{ role: string; content: string }>>;
} {
  const calls: Array<Array<{ role: string; content: string }>> = [];
  const deps: BtwTurnRunnerDeps = {
    resolve: () => ({ ok: true, config: {} }),
    createModel: () => ({}),
    generate: async (options) => {
      calls.push(options.messages);
      return { text: answers.shift() ?? '' };
    },
  };
  return { deps, calls };
}

describe('buildSideTurnMessages', () => {
  it('按时间拼接侧路历史并追加当前问题', () => {
    const messages = buildSideTurnMessages(
      [
        { threadId: 't', turnId: 'b1', role: 'assistant', content: '答一', createdAt: 2 },
        { threadId: 't', turnId: 'b1', role: 'user', content: '问一', createdAt: 1 },
      ],
      '问二',
    );
    expect(messages).toEqual([
      { role: 'user', content: '问一' },
      { role: 'assistant', content: '答一' },
      { role: 'user', content: '问二' },
    ]);
  });
});

describe('createSideTurnStore', () => {
  it('按线程隔离且注入只取指定轮次', () => {
    const store = createSideTurnStore();
    store.append({ threadId: 't1', turnId: 'a', role: 'user', content: 'A', createdAt: 1 });
    store.append({ threadId: 't2', turnId: 'b', role: 'user', content: 'B', createdAt: 1 });
    expect(store.read('t1').map((entry) => entry.content)).toEqual(['A']);
    expect(store.buildInjection('t1', 'a')).toContain('A');
    store.clear('t1');
    expect(store.read('t1')).toEqual([]);
    expect(store.read('t2')).toHaveLength(1);
  });
});

describe('createBtwTurnRunner', () => {
  it('生成回答并只写入侧路历史（第二次调用可见前一轮）', async () => {
    const { deps, calls } = makeDeps(['回答1', '回答2', '回答3']);
    const runner = createBtwTurnRunner(deps);
    const first = await runner.run({ threadId: 't-btw', modelId: 'm', question: '第一问' });
    expect(first).toEqual({ ok: true, answer: '回答1' });
    const second = await runner.run({ threadId: 't-btw', modelId: 'm', question: '第二问' });
    expect(second).toEqual({ ok: true, answer: '回答2' });
    expect(calls[1].map((message) => message.content)).toEqual(['第一问', '回答1', '第二问']);
    runner.clear('t-btw');
    const third = await runner.run({ threadId: 't-btw', modelId: 'm', question: '第三问' });
    expect(third.ok).toBe(true);
    expect(calls[2]).toHaveLength(1);
  });

  it('空问题、模型不可用与空回答显式失败', async () => {
    const runner = createBtwTurnRunner(makeDeps(['']).deps);
    expect((await runner.run({ threadId: 't', question: '  ' })).ok).toBe(false);
    expect((await runner.run({ threadId: 't', question: '问' })).ok).toBe(false);
    const unavailable = createBtwTurnRunner({
      ...makeDeps([]).deps,
      resolve: () => ({ ok: false, error: 'no-model' }),
    });
    expect(await unavailable.run({ threadId: 't', question: '问' })).toEqual({
      ok: false,
      error: 'no-model',
    });
  });
});
