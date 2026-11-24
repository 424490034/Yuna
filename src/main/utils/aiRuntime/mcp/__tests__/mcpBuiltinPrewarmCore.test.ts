// info 内置 MCP 空闲预热调度器测试
// info 覆盖：延迟触发、单飞、完成后再调度、取消定时器与执行体

import { createBuiltinPrewarmScheduler } from '../mcpBuiltinPrewarmCore';

describe('createBuiltinPrewarmScheduler', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('延迟到期后才执行预热', async () => {
    const run = jest.fn(async () => undefined);
    const scheduler = createBuiltinPrewarmScheduler({ run, delayMs: 100 });

    scheduler.schedule();
    expect(run).not.toHaveBeenCalled();

    await jest.advanceTimersByTimeAsync(100);
    expect(run).toHaveBeenCalledTimes(1);
    expect(scheduler.isActive()).toBe(false);
  });

  it('已安排时重复调度只执行一次', async () => {
    const run = jest.fn(async () => undefined);
    const scheduler = createBuiltinPrewarmScheduler({ run, delayMs: 100 });

    scheduler.schedule();
    scheduler.schedule();

    await jest.advanceTimersByTimeAsync(100);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('执行完成后可再次安排', async () => {
    const run = jest.fn(async () => undefined);
    const scheduler = createBuiltinPrewarmScheduler({ run, delayMs: 10 });

    scheduler.schedule();
    await jest.advanceTimersByTimeAsync(10);
    scheduler.schedule();
    await jest.advanceTimersByTimeAsync(10);

    expect(run).toHaveBeenCalledTimes(2);
  });

  it('取消定时器后不执行预热', async () => {
    const run = jest.fn(async () => undefined);
    const scheduler = createBuiltinPrewarmScheduler({ run, delayMs: 100 });

    scheduler.schedule();
    scheduler.cancel();
    await jest.advanceTimersByTimeAsync(200);

    expect(run).not.toHaveBeenCalled();
    expect(scheduler.isActive()).toBe(false);
  });

  it('取消执行中的预热会中止信号', async () => {
    let receivedSignal: AbortSignal | undefined;
    const run = jest.fn((signal: AbortSignal) => {
      receivedSignal = signal;
      return new Promise<void>(() => undefined);
    });
    const scheduler = createBuiltinPrewarmScheduler({ run, delayMs: 10 });

    scheduler.schedule();
    await jest.advanceTimersByTimeAsync(10);
    expect(receivedSignal?.aborted).toBe(false);

    scheduler.cancel();
    expect(receivedSignal?.aborted).toBe(true);
  });
});

export {};
