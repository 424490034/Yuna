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
});
