// info 分片工作核心单元测试
// info 覆盖：首片同步执行、END_SLICE 跨分片、一次性跑完与同步完成返回 undefined

import {
  drainWork,
  END_SLICE,
  runSlicedWork,
  WORK_SLICE_MS,
  yieldToEventLoop,
} from '../slicedWork';

describe('slicedWork', () => {
  // info 单分片时间上限应为约半帧的 8ms
  it('分片时间上限为 8ms', () => {
    expect(WORK_SLICE_MS).toBe(8);
  });

  // info END_SLICE 前的步骤在首片同步执行，长步骤另起分片
  it('END_SLICE 之前的步骤在首片同步执行', async () => {
    const steps: number[] = [];
    function* work(): Generator<void | typeof END_SLICE, void> {
      steps.push(1);
      yield END_SLICE;
      steps.push(2);
      steps.push(3);
    }

    const pending = runSlicedWork(work());
    // info 首片同步停在 END_SLICE，未执行后续步骤
    expect(steps).toEqual([1]);
    expect(pending).toBeInstanceOf(Promise);

    await pending;
    expect(steps).toEqual([1, 2, 3]);
  });

  // info 首片即完成时返回 undefined，不额外消耗事件循环轮次
  it('首片即完成时返回 undefined', () => {
    const work: Iterator<void | typeof END_SLICE> = {
      next: () => ({ done: true, value: undefined }),
    };
    expect(runSlicedWork(work)).toBeUndefined();
  });

  // info drainWork 一次性跑完并返回工作体结果
  it('drainWork 跑完并返回结果', () => {
    function* work(): Generator<void | typeof END_SLICE, number> {
      yield END_SLICE;
      yield;
      return 42;
    }
    expect(drainWork(work())).toBe(42);
  });

  // info 普通 yield 也会在分片超时后切分片，最终完整执行
  it('按时间切分片后完整执行', async () => {
    let executed = 0;
    function* work(): Generator<void | typeof END_SLICE, void> {
      for (let index = 0; index < 20; index += 1) {
        executed += 1;
        yield;
      }
    }
    // info sliceMs 为 0 时每次 next 后即切分片，覆盖跨分片推进路径
    const pending = runSlicedWork(work(), { sliceMs: 0 });
    await pending;
    expect(executed).toBe(20);
  });

  // info yieldToEventLoop 返回可等待的 Promise
  it('yieldToEventLoop 可等待', async () => {
    await expect(yieldToEventLoop()).resolves.toBeUndefined();
  });
});
