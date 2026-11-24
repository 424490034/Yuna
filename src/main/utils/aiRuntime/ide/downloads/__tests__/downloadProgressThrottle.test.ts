/**
 * @jest-environment node
 */
// info 进度节流测试：窗口合并、顺序单调、最终必达与取消丢弃

import { createProgressThrottle } from '../downloadProgressThrottle';

describe('createProgressThrottle', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('首次立即上报，窗口内只保留最新值且顺序单调', () => {
    const emitted: number[] = [];
    const throttle = createProgressThrottle<number>({
      intervalMs: 100,
      onEmit: (value) => emitted.push(value),
    });

    throttle.next(10);
    expect(emitted).toEqual([10]);

    throttle.next(20);
    throttle.next(30);
    jest.advanceTimersByTime(99);
    expect(emitted).toEqual([10]);
    jest.advanceTimersByTime(1);
    expect(emitted).toEqual([10, 30]);

    throttle.next(40);
    jest.advanceTimersByTime(100);
    expect(emitted).toEqual([10, 30, 40]);
    throttle.dispose();
  });

  it('最终刷新不受窗口限制，必定输出完成态', () => {
    const emitted: number[] = [];
    const throttle = createProgressThrottle<number>({
      intervalMs: 200,
      onEmit: (value) => emitted.push(value),
    });

    throttle.next(1);
    throttle.next(2);
    throttle.flushFinal(9);
    expect(emitted).toEqual([1, 9]);

    jest.advanceTimersByTime(500);
    expect(emitted).toEqual([1, 9]);
    throttle.dispose();
  });

  it('dispose 后丢弃待发值且不再输出最终态', () => {
    const emitted: number[] = [];
    const throttle = createProgressThrottle<number>({
      intervalMs: 100,
      onEmit: (value) => emitted.push(value),
    });

    throttle.next(1);
    throttle.next(2);
    throttle.dispose();
    throttle.flushFinal(3);
    jest.advanceTimersByTime(500);
    expect(emitted).toEqual([1]);
  });
});
