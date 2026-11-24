// info 会话维护后台队列单测：按会话串行、全局并发上限、失败隔离、取消与销毁

import {
  createSessionMaintenanceQueue,
  isSessionMaintenanceAbort,
} from '../sessionMaintenanceQueue';

// info 等待微任务队列清空
async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

// info 构造可手动放行的异步闸门
function createGate(): { promise: Promise<void>; open: () => void } {
  let open: (() => void) | undefined;
  const promise = new Promise<void>((resolve) => {
    open = resolve;
  });
  return {
    promise,
    open: () => open?.(),
  };
}

describe('会话维护后台队列', () => {
  it('同一会话任务按入队顺序串行执行', async () => {
    const queue = createSessionMaintenanceQueue({ concurrency: 4 });
    const events: string[] = [];
    const gate = createGate();
    const first = queue.schedule('thread-a', async () => {
      events.push('a1:start');
      await gate.promise;
      events.push('a1:end');
    });
    const second = queue.schedule('thread-a', () => {
      events.push('a2:start');
      events.push('a2:end');
    });

    await flushMicrotasks();
    expect(events).toEqual(['a1:start']);
    gate.open();
    await Promise.all([first, second]);
    expect(events).toEqual(['a1:start', 'a1:end', 'a2:start', 'a2:end']);
  });

  it('不同会话受全局并发上限约束', async () => {
    const queue = createSessionMaintenanceQueue({ concurrency: 2 });
    let active = 0;
    let maxActive = 0;
    const gates = [createGate(), createGate(), createGate(), createGate()];
    const tasks = gates.map((gate, index) =>
      queue.schedule(`thread-${index}`, async () => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        await gate.promise;
        active -= 1;
      }),
    );

    await flushMicrotasks();
    expect(maxActive).toBe(2);
    for (const gate of gates) {
      gate.open();
      await flushMicrotasks();
    }
    await Promise.all(tasks);
    expect(maxActive).toBe(2);
  });

  it('单会话失败不阻塞同会话后续任务与其它会话', async () => {
    const queue = createSessionMaintenanceQueue({ concurrency: 2 });
    const after = jest.fn();
    const other = jest.fn();
    const failed = queue.schedule('thread-a', () => {
      throw new Error('维护失败');
    });
    const next = queue.schedule('thread-a', after);
    const parallel = queue.schedule('thread-b', other);

    await expect(failed).rejects.toThrow('维护失败');
    await Promise.all([next, parallel]);
    expect(after).toHaveBeenCalledTimes(1);
    expect(other).toHaveBeenCalledTimes(1);
  });

  it('取消会话会中止其排队任务与在途任务', async () => {
    const queue = createSessionMaintenanceQueue({ concurrency: 1 });
    const gate = createGate();
    let runningSignal: AbortSignal | undefined;
    const running = queue.schedule('thread-a', async (context) => {
      runningSignal = context.signal;
      await gate.promise;
      if (context.signal.aborted) {
        throw Object.assign(new Error('维护中止'), { name: 'AbortError' });
      }
    });
    const queued = queue.schedule('thread-a', () => undefined);

    await flushMicrotasks();
    expect(queue.cancel('thread-a')).toBe(2);
    expect(runningSignal?.aborted).toBe(true);
    gate.open();
    const queuedError = await queued.catch((error: unknown) => error);
    expect(isSessionMaintenanceAbort(queuedError)).toBe(true);
    await expect(running).rejects.toMatchObject({ name: 'AbortError' });
    await queue.idle();
  });

  it('等待并发位的任务取消后不占用后续并发位', async () => {
    const queue = createSessionMaintenanceQueue({ concurrency: 1 });
    const gate = createGate();
    const running = queue.schedule('thread-a', () => gate.promise);
    const waiting = queue.schedule('thread-b', () => undefined);

    await flushMicrotasks();
    expect(queue.cancel('thread-b')).toBe(1);
    await expect(waiting).rejects.toMatchObject({ name: 'AbortError' });

    gate.open();
    await running;
    const after = jest.fn();
    await queue.schedule('thread-c', after);
    expect(after).toHaveBeenCalledTimes(1);
  });

  it('销毁后拒绝新任务并中止在途任务', async () => {
    const queue = createSessionMaintenanceQueue({ concurrency: 1 });
    const gate = createGate();
    let runningSignal: AbortSignal | undefined;
    const running = queue.schedule('thread-a', async (context) => {
      runningSignal = context.signal;
      await gate.promise;
      if (context.signal.aborted) {
        throw Object.assign(new Error('维护中止'), { name: 'AbortError' });
      }
    });

    await flushMicrotasks();
    queue.dispose();
    expect(runningSignal?.aborted).toBe(true);
    await expect(queue.schedule('thread-b', () => undefined)).rejects.toThrow('disposed');
    gate.open();
    await expect(running).rejects.toMatchObject({ name: 'AbortError' });
  });
});

