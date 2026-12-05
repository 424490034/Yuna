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
  systems: string[];
} {
  const calls: Array<Array<{ role: string; content: string }>> = [];
  const systems: string[] = [];
  const deps: BtwTurnRunnerDeps = {
    resolve: () => ({ ok: true, config: {} }),
    createModel: () => ({}),
    generate: async (options) => {
      calls.push(options.messages);
      systems.push(options.system);
      return { text: answers.shift() ?? '' };
    },
  };
  return { deps, calls, systems };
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
  it('侧路轮系统提示包含无工具与纯文本作答约束', async () => {
    const { deps, systems } = makeDeps(['回答']);
    const runner = createBtwTurnRunner(deps);
    await runner.run({ threadId: 't-reminder', question: '问' });
    expect(systems[0]).toContain('Do NOT emit tool calls');
    expect(systems[0]).toContain('reply plain text only');
  });

  it('生成回答并只写入侧路历史（第二次调用可见前一轮）', async () => {
    const { deps, calls } = makeDeps(['回答1', '回答2', '回答3']);
    const runner = createBtwTurnRunner(deps);
    const first = await runner.run({ threadId: 't-btw', modelId: 'm', question: '第一问' });
    expect(first).toMatchObject({ ok: true, answer: '回答1' });
    const second = await runner.run({ threadId: 't-btw', modelId: 'm', question: '第二问' });
    expect(second).toMatchObject({ ok: true, answer: '回答2' });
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

  it('成功返回侧路轮 id 且可按轮生成一次性回填文本', async () => {
    const runner = createBtwTurnRunner(makeDeps(['回答1']).deps);
    const result = await runner.run({ threadId: 't-backfill', question: '问题' });
    expect(result.ok).toBe(true);
    expect(result.turnId).toBeTruthy();
    expect(runner.backfill('t-backfill', result.turnId ?? '')).toContain('回答1');
    expect(runner.backfill('t-backfill', 'missing')).toBeNull();
  });

  it('取消进行中的侧路问答：中止生成且不写侧路历史', async () => {
    let aborted = false;
    const runner = createBtwTurnRunner({
      ...makeDeps([]).deps,
      generate: (options) =>
        new Promise((resolve) => {
          options.abortSignal.addEventListener('abort', () => {
            aborted = true;
            resolve({ text: '' });
          });
        }),
    });
    const pending = runner.run({ threadId: 't-cancel', question: '慢问题' });
    expect(runner.cancel('t-cancel')).toBe(true);
    const result = await pending;
    expect(aborted).toBe(true);
    expect(result).toMatchObject({ ok: false, cancelled: true });
    expect(runner.backfill('t-cancel', 'any')).toBeNull();
    expect(runner.cancel('t-cancel')).toBe(false);
  });

  it('外部中止信号同样安全取消', async () => {
    const controller = new AbortController();
    const runner = createBtwTurnRunner({
      ...makeDeps([]).deps,
      generate: (options) =>
        new Promise((resolve) => {
          options.abortSignal.addEventListener('abort', () => resolve({ text: '迟到回答' }));
        }),
    });
    const pending = runner.run({
      threadId: 't-signal',
      question: '慢问题',
      abortSignal: controller.signal,
    });
    controller.abort();
    expect(await pending).toMatchObject({ ok: false, cancelled: true });
    expect(runner.backfill('t-signal', 'any')).toBeNull();
  });
});
