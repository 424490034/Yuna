// info 启动分片预热协调器单元测试
// info 覆盖：分片让出、总预算有界、失败隔离、幂等启动

import {
  createPreheatRunner,
  DEFAULT_PREHEAT_BUDGET_MS,
  runPreheatJobs,
  type PreheatJob,
  type PreheatSlicer,
} from '../startupPreheat';
import type { SlicedWork } from '../slicedWork';

describe('startupPreheat', () => {
  // info 缺省总预算为正数，保证预热有界
  it('缺省总预算为正数', () => {
    expect(DEFAULT_PREHEAT_BUDGET_MS).toBeGreaterThan(0);
  });

  // info 任务体内的分片生成器会触发宏任务让出
  it('分片生成器在分片间让出主线程', async () => {
    let yields = 0;
    const job: PreheatJob = {
      id: 'slice-job',
      async run(slicer: PreheatSlicer) {
        const work: SlicedWork = (function* () {
          yield;
          yield;
        })();
        await slicer.runGenerator(work);
      },
    };
    const summary = await runPreheatJobs({
      jobs: [job],
      budgetMs: 1_000,
      sliceMs: 0,
      now: () => 0,
      yieldMacrotask: async () => {
        yields += 1;
      },
    });
    expect(yields).toBeGreaterThanOrEqual(1);
    expect(summary.budgetExhausted).toBe(false);
    expect(summary.results).toEqual([{ id: 'slice-job', status: 'completed' }]);
  });

  // info 总预算耗尽后停止预热并标记超时
  it('总预算耗尽后停止并标记超时', async () => {
    let clock = 0;
    const now = (): number => {
      clock += 5;
      return clock;
    };
    let iterations = 0;
    const job: PreheatJob = {
      id: 'budget-job',
      async run(slicer: PreheatSlicer) {
        // info 最多自旋 50 次，预算耗尽时 yieldIfDue 返回 false 退出
        for (let index = 0; index < 50; index += 1) {
          if (!(await slicer.yieldIfDue())) {
            return;
          }
          iterations += 1;
        }
      },
    };
    const summary = await runPreheatJobs({
      jobs: [job],
      budgetMs: 25,
      sliceMs: 8,
      now,
      yieldMacrotask: async () => {
        // info 假时钟由 now 推进，宏任务本身不推进时间
      },
    });
    expect(summary.budgetExhausted).toBe(true);
    expect(summary.results).toEqual([{ id: 'budget-job', status: 'timeout' }]);
    expect(iterations).toBeLessThan(50);
  });

  // info 单任务失败只记录并继续后续任务
  it('单任务失败不阻塞后续任务', async () => {
    const onError = jest.fn();
    let secondRan = 0;
    const failing: PreheatJob = {
      id: 'fail',
      run() {
        throw new Error('boom');
      },
    };
    const succeeding: PreheatJob = {
      id: 'ok',
      run() {
        secondRan += 1;
      },
    };
    const summary = await runPreheatJobs({
      jobs: [failing, succeeding],
      onError,
    });
    expect(onError).toHaveBeenCalledWith('fail', expect.any(Error));
    expect(secondRan).toBe(1);
    expect(summary.results).toEqual([
      { id: 'fail', status: 'failed', error: 'boom' },
      { id: 'ok', status: 'completed' },
    ]);
  });

  // info 预热器重复 start 幂等：进行中与完成后都不重复执行
  it('预热器启动幂等', async () => {
    let executed = 0;
    const job: PreheatJob = {
      id: 'once',
      run() {
        executed += 1;
      },
    };
    const runner = createPreheatRunner({ jobs: [job] });

    const first = runner.start();
    const second = runner.start();
    // info 单飞：进行中两次调用复用同一 Promise
    expect(first).toBe(second);
    await first;
    await second;
    expect(executed).toBe(1);

    // info 完成后再次启动复用同一结论，不重复执行
    const third = await runner.start();
    expect(executed).toBe(1);
    expect(third.results).toEqual([{ id: 'once', status: 'completed' }]);

    // info 复位后才会重新执行
    runner.reset();
    await runner.start();
    expect(executed).toBe(2);
  });
});
