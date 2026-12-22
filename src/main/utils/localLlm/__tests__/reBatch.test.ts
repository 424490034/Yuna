/**
 * RE 批量运行管理器测试：答案提取与顺序运行。
 * @jest-environment node
 */
import type { RePracticeTask } from '../../../../shared/localLlm/rePractice';
import { extractAnswer, ReBatchManager } from '../reBatch';

// 构造练习任务
function task(id: string): RePracticeTask {
  return {
    id,
    family: 'exact',
    tier: 'easy',
    binary: `${id}.exe`,
    prompt: `Solve ${id}`,
    answer: 'secret',
    check: { type: 'exact', value: 'secret' },
  };
}

describe('reBatch', () => {
  it('从回复中提取最后一行 ANSWER', () => {
    expect(extractAnswer('blah\nANSWER: secret\nmore')).toBe('secret');
    expect(extractAnswer('ANSWER: a\nanswer: b')).toBe('b');
    expect(extractAnswer('no answer here')).toBeNull();
  });

  it('依次运行全部任务并记录结果与错误', async () => {
    const manager = new ReBatchManager({
      getTasks: async () => ({ kitDir: '/kit', tasks: [task('t1'), task('t2')] }),
      runTask: async (item) => {
        if (item.id === 't2') throw new Error('model failed');
        return {
          taskId: item.id,
          prompt: item.prompt,
          answer: 'secret',
          expected: 'secret',
          passed: true,
          error: null,
        };
      },
    });
    const started = manager.start();
    expect(started.running).toBe(true);
    for (let i = 0; i < 50 && manager.get().running; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    const status = manager.get();
    expect(status.running).toBe(false);
    expect(status.done).toBe(2);
    expect(status.total).toBe(2);
    expect(status.results[0]).toMatchObject({ taskId: 't1', passed: true });
    expect(status.results[1]).toMatchObject({ taskId: 't2', passed: false, error: 'model failed' });
  });

  it('多车道并发受控，stop 后不再领取新任务', async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    const manager = new ReBatchManager({
      getTasks: async () => ({
        kitDir: '/kit',
        tasks: [task('a'), task('b'), task('c'), task('d'), task('e')],
      }),
      runTask: async (item) => {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await new Promise((resolve) => setTimeout(resolve, 10));
        inFlight -= 1;
        return {
          taskId: item.id,
          prompt: item.prompt,
          answer: 'secret',
          expected: 'secret',
          passed: true,
          error: null,
        };
      },
    });
    manager.start(undefined, 2);
    // 跑完前两个后请求停止
    await new Promise((resolve) => setTimeout(resolve, 25));
    manager.stop();
    for (let i = 0; i < 100 && manager.get().running; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    const status = manager.get();
    expect(maxInFlight).toBeLessThanOrEqual(2);
    expect(status.stopping).toBe(true);
    expect(status.running).toBe(false);
    // 停止后仍可能有已领取任务完成，但总数不超过全部且至少完成了在途的部分
    expect(status.done).toBeGreaterThanOrEqual(2);
    expect(status.done).toBeLessThanOrEqual(5);
  });

  it('池模型按车道轮换并写进结果', async () => {
    const used: Array<string | null> = [];
    const manager = new ReBatchManager({
      getTasks: async () => ({ kitDir: '/kit', tasks: [task('a'), task('b'), task('c'), task('d')] }),
      getModels: async () => ['m1', 'm2'],
      runTask: async (item, _kit, modelId) => {
        used.push(modelId);
        return {
          taskId: item.id,
          prompt: item.prompt,
          answer: 'secret',
          expected: 'secret',
          passed: true,
          error: null,
        };
      },
    });
    manager.start(undefined, 2);
    for (let i = 0; i < 100 && manager.get().running; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    const status = manager.get();
    expect(status.results.every((r) => r.modelId === 'm1' || r.modelId === 'm2')).toBe(true);
    expect(status.results.filter((r) => r.modelId === 'm1').length).toBe(2);
    expect(status.results.filter((r) => r.modelId === 'm2').length).toBe(2);
  });
});
