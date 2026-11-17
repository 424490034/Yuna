/**
 * 扇出核心测试 — 并发上限、软硬双截止与共识合并（无真实网络）
 * @jest-environment node
 */
import {
  canonicalResultKey,
  mergeConsensusResults,
  normalizeFanoutBudget,
  resolveFanoutBudgetForTimeout,
  runFanoutTasks,
  type FanoutTask,
} from '../fanoutCore';

// 生成带延迟的成功任务
function makeTask(id: string, delayMs: number, tracker?: { active: number; max: number }): FanoutTask<string> {
  return {
    id,
    run: async () => {
      if (tracker) {
        tracker.active += 1;
        tracker.max = Math.max(tracker.max, tracker.active);
      }
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      if (tracker) tracker.active -= 1;
      return id;
    },
  };
}

describe('normalizeFanoutBudget 预算规范化', () => {
  it('钳制非法并发与截止时间', () => {
    const budget = normalizeFanoutBudget({ concurrency: 0, softDeadlineMs: -10, hardDeadlineMs: 5 });
    expect(budget.concurrency).toBe(1);
    expect(budget.softDeadlineMs).toBe(0);
    expect(budget.hardDeadlineMs).toBe(5);
  });

  it('保证硬截止不小于软截止', () => {
    const budget = normalizeFanoutBudget({ softDeadlineMs: 500, hardDeadlineMs: 100 });
    expect(budget.hardDeadlineMs).toBe(500);
  });
});

describe('resolveFanoutBudgetForTimeout 超时预算', () => {
  it('按检索超时设置硬截止并收敛软截止', () => {
    const budget = resolveFanoutBudgetForTimeout(120_000);
    expect(budget.hardDeadlineMs).toBe(120_000);
    expect(budget.softDeadlineMs).toBeLessThanOrEqual(budget.hardDeadlineMs);
  });

  it('短超时不会把软截止放大到硬截止之外', () => {
    const budget = resolveFanoutBudgetForTimeout(2_000);
    expect(budget.softDeadlineMs).toBe(2_000);
    expect(budget.hardDeadlineMs).toBe(2_000);
  });

  it('非法超时回退默认预算', () => {
    const budget = resolveFanoutBudgetForTimeout(undefined);
    expect(budget.hardDeadlineMs).toBeGreaterThan(0);
    expect(budget.softDeadlineMs).toBeGreaterThan(0);
  });
});

describe('canonicalResultKey URL 归一化', () => {
  it('忽略主机大小写、www 前缀、尾斜杠与片段', () => {
    expect(canonicalResultKey('https://WWW.Example.com/a/?x=1#hash')).toBe(
      canonicalResultKey('https://example.com/a?x=1'),
    );
  });

  it('保留查询参数差异', () => {
    expect(canonicalResultKey('https://example.com/a?x=1')).not.toBe(
      canonicalResultKey('https://example.com/a?x=2'),
    );
  });
});

describe('runFanoutTasks 扇出调度', () => {
  it('并发不超过预算上限', async () => {
    const tracker = { active: 0, max: 0 };
    const tasks = Array.from({ length: 6 }, (_, index) => makeTask(`t${index}`, 15, tracker));
    const outcome = await runFanoutTasks({
      tasks,
      budget: { concurrency: 2, softDeadlineMs: 500, hardDeadlineMs: 500 },
    });
    expect(outcome.successes).toHaveLength(6);
    expect(tracker.max).toBeLessThanOrEqual(2);
  });

  it('软截止后有成功结果即返回并中止慢任务', async () => {
    const outcome = await runFanoutTasks({
      tasks: [makeTask('fast', 5), makeTask('slow', 80)],
      budget: { concurrency: 2, softDeadlineMs: 20, hardDeadlineMs: 200 },
    });
    expect(outcome.successes.map((item) => item.id)).toEqual(['fast']);
    expect(outcome.stragglers).toEqual(['slow']);
    // info 软截止提前返回不是总超时，不能把仍在运行的源误判为超时失败
    expect(outcome.timedOut).toBe(false);
  });

  it('软截止无成功时继续等到首个成功', async () => {
    const outcome = await runFanoutTasks({
      tasks: [makeTask('a', 30), makeTask('b', 120)],
      budget: { concurrency: 2, softDeadlineMs: 10, hardDeadlineMs: 200 },
    });
    expect(outcome.successes.map((item) => item.id)).toEqual(['a']);
    expect(outcome.stragglers).toEqual(['b']);
  });

  it('硬截止到期返回空结果并标记超时', async () => {
    const outcome = await runFanoutTasks({
      tasks: [makeTask('slow', 120)],
      budget: { concurrency: 1, softDeadlineMs: 10, hardDeadlineMs: 30 },
    });
    expect(outcome.successes).toHaveLength(0);
    expect(outcome.stragglers).toEqual(['slow']);
    expect(outcome.timedOut).toBe(true);
  });

  it('失败任务归集错误且不阻塞其他任务', async () => {
    const outcome = await runFanoutTasks({
      tasks: [
        { id: 'bad', run: async () => Promise.reject(new Error('boom')) },
        makeTask('good', 5),
      ],
      budget: { concurrency: 2, softDeadlineMs: 200, hardDeadlineMs: 200 },
    });
    expect(outcome.failures).toEqual([{ id: 'bad', message: 'boom' }]);
    expect(outcome.successes.map((item) => item.id)).toEqual(['good']);
  });
});

describe('mergeConsensusResults 共识合并', () => {
  it('命中源数优先，其次最佳排名，再按首次出现顺序', () => {
    const merged = mergeConsensusResults(
      [
        {
          providerId: 'a',
          results: [
            { title: 'A1', url: 'https://example.com/one', content: 'short' },
            { title: 'A2', url: 'https://example.com/two', content: 'two' },
          ],
        },
        {
          providerId: 'b',
          results: [
            { title: 'B2', url: 'https://www.example.com/two/', content: 'longer content' },
            { title: 'B3', url: 'https://example.com/three', content: 'three' },
          ],
        },
      ],
      3,
    );
    expect(merged.map((item) => item.url)).toEqual([
      'https://www.example.com/two/',
      'https://example.com/one',
      'https://example.com/three',
    ]);
    expect(merged[0]?.title).toBe('B2');
    expect(merged[0]?.content).toBe('longer content');
  });

  it('同一源内的重复 URL 不重复计入命中引擎数', () => {
    const merged = mergeConsensusResults(
      [
        {
          providerId: 'a',
          results: [
            { title: 'X1', url: 'https://example.com/x', content: 'x' },
            { title: 'Y1', url: 'https://example.com/y', content: 'y' },
            { title: 'X2', url: 'https://www.example.com/x/', content: 'xx' },
          ],
        },
        {
          providerId: 'b',
          results: [{ title: 'Y2', url: 'https://example.com/y', content: 'yy' }],
        },
      ],
      5,
    );
    // y 被两个源命中排在前面；x 只算一次命中，不能靠自身重复挤到首位
    expect(merged.map((item) => item.title)).toEqual(['Y2', 'X1']);
    expect(merged.find((item) => item.url === 'https://example.com/x')?.content).toBe('xx');
  });
});
