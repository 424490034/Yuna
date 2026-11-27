/** jobChangeCoalescerCore 单测：同窗口合帧、窗口隔离与清理。 */
import { JobChangeCoalescer } from '../jobChangeCoalescerCore';

/** 可控定时器记录 */
function createScheduler(): {
  scheduler: (run: () => void, delayMs: number) => { clear: () => void };
  runAll: () => void;
  pending: () => number;
} {
  const tasks: Array<{ run: () => void; cleared: boolean }> = [];
  return {
    scheduler: (run) => {
      const task = { run, cleared: false };
      tasks.push(task);
      return { clear: () => { task.cleared = true; } };
    },
    runAll: () => {
      for (const task of tasks.splice(0)) {
        if (!task.cleared) {
          task.run();
        }
      }
    },
    pending: () => tasks.filter((task) => !task.cleared).length,
  };
}

describe('JobChangeCoalescer', () => {
  it('同一窗口内多次状态迁移只推送一次', () => {
    const { scheduler, runAll, pending } = createScheduler();
    const flushed: Array<{ winId: string; threadId: string }> = [];
    const coalescer = new JobChangeCoalescer({
      windowMs: 500,
      schedule: scheduler,
      flush: (winId, threadId) => flushed.push({ winId, threadId }),
    });
    coalescer.push('win-1', 'thread-a');
    coalescer.push('win-1', 'thread-b');
    coalescer.push('win-1', 'thread-c');
    expect(pending()).toBe(1);
    runAll();
    expect(flushed).toEqual([{ winId: 'win-1', threadId: 'thread-a' }]);
  });

  it('不同窗口各自合帧，互不合并', () => {
    const { scheduler, runAll } = createScheduler();
    const flushed: Array<{ winId: string; threadId: string }> = [];
    const coalescer = new JobChangeCoalescer({
      schedule: scheduler,
      flush: (winId, threadId) => flushed.push({ winId, threadId }),
    });
    coalescer.push('win-1', 'thread-a');
    coalescer.push('win-2', 'thread-b');
    runAll();
    expect(flushed).toEqual([
      { winId: 'win-1', threadId: 'thread-a' },
      { winId: 'win-2', threadId: 'thread-b' },
    ]);
  });

  it('窗口落帧后再次迁移会重新开启窗口', () => {
    const { scheduler, runAll, pending } = createScheduler();
    let count = 0;
    const coalescer = new JobChangeCoalescer({
      schedule: scheduler,
      flush: () => { count += 1; },
    });
    coalescer.push('win-1', 'thread-a');
    runAll();
    coalescer.push('win-1', 'thread-a');
    expect(pending()).toBe(1);
    runAll();
    expect(count).toBe(2);
  });

  it('dispose 取消全部未落帧定时器', () => {
    const { scheduler, runAll, pending } = createScheduler();
    const flushed: string[] = [];
    const coalescer = new JobChangeCoalescer({
      schedule: scheduler,
      flush: (winId) => flushed.push(winId),
    });
    coalescer.push('win-1', 'thread-a');
    coalescer.push('win-2', 'thread-b');
    coalescer.dispose();
    expect(pending()).toBe(0);
    runAll();
    expect(flushed).toEqual([]);
  });
});
