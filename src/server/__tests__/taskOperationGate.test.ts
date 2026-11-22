/**
 * @jest-environment node
 */
import type { Aria2RpcClient } from '../core/aria2RpcClient';
import {
  createTaskOperationGate,
  getTaskOperationGate,
} from '../core/taskOperationGate';

/** 创建可手动完成的 Promise */
const createDeferred = <T>() => {
  /** 完成回调 */
  let resolve!: (value: T | PromiseLike<T>) => void;
  /** 失败回调 */
  let reject!: (reason?: unknown) => void;
  /** 待完成 Promise */
  const promise = new Promise<T>((innerResolve, innerReject) => {
    resolve = innerResolve;
    reject = innerReject;
  });
  return { promise, resolve, reject };
};

/** 等待微任务与定时器队列刷新 */
const flush = async (): Promise<void> => {
  await Promise.resolve();
  await new Promise<void>((resolve) => {
    setImmediate(resolve);
  });
};

describe('任务操作闸门', () => {
  it('同一任务键串行执行，错误释放后续操作', async () => {
    const gate = createTaskOperationGate();
    const blocker = createDeferred<void>();
    const order: string[] = [];

    const first = gate.runTask('a', async () => {
      order.push('first-start');
      await blocker.promise;
      order.push('first-end');
    });
    const second = gate.runTask('a', async () => {
      order.push('second');
    });

    await flush();
    expect(order).toEqual(['first-start']);
    blocker.resolve();
    await Promise.all([first, second]);
    expect(order).toEqual(['first-start', 'first-end', 'second']);

    await expect(
      gate.runTask('a', async () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    await expect(gate.runTask('a', async () => 'ok')).resolves.toBe('ok');
  });

  it('不同任务键可并行执行', async () => {
    const gate = createTaskOperationGate();
    const blocker = createDeferred<void>();
    const order: string[] = [];

    const first = gate.runTask('a', async () => {
      order.push('a-start');
      await blocker.promise;
      order.push('a-end');
    });
    await flush();
    await gate.runTask('b', async () => {
      order.push('b');
    });

    expect(order).toEqual(['a-start', 'b']);
    blocker.resolve();
    await first;
    expect(order).toEqual(['a-start', 'b', 'a-end']);
  });

  it('队列顺序操作串行执行且不阻塞其他任务键', async () => {
    const gate = createTaskOperationGate();
    const blocker = createDeferred<void>();
    const started = createDeferred<void>();
    const order: string[] = [];

    const first = gate.runQueueOrder(async () => {
      started.resolve();
      await blocker.promise;
      order.push('queue-1');
    });
    await started.promise;
    const second = gate.runQueueOrder(async () => {
      order.push('queue-2');
    });

    await gate.runTask('task:b', async () => {
      order.push('task-b');
    });
    expect(order).toEqual(['task-b']);

    blocker.resolve();
    await Promise.all([first, second]);
    expect(order).toEqual(['task-b', 'queue-1', 'queue-2']);
  });

  it('全局操作等待在途队列顺序操作', async () => {
    const gate = createTaskOperationGate();
    const blocker = createDeferred<void>();
    const started = createDeferred<void>();
    const order: string[] = [];

    const queueOrder = gate.runQueueOrder(async () => {
      started.resolve();
      await blocker.promise;
      order.push('queue');
    });
    await started.promise;

    const global = gate.runGlobal(async () => {
      order.push('global');
    });
    await flush();
    expect(order).toEqual([]);

    blocker.resolve();
    await Promise.all([queueOrder, global]);
    expect(order).toEqual(['queue', 'global']);
  });

  it('全局操作等待在途任务并阻止后续任务插队', async () => {
    const gate = createTaskOperationGate();
    const taskDone = createDeferred<void>();
    const started = createDeferred<void>();
    const order: string[] = [];

    const task = gate.runTask('a', async () => {
      started.resolve();
      await taskDone.promise;
      order.push('task');
    });
    await started.promise;

    const global = gate.runGlobal(async () => {
      order.push('global');
    });
    const late = gate.runTask('b', async () => {
      order.push('late');
    });

    await flush();
    expect(order).toEqual([]);
    taskDone.resolve();
    await Promise.all([task, global, late]);
    expect(order).toEqual(['task', 'global', 'late']);
  });

  it('同一 RPC 客户端共享闸门，不同客户端互不影响', () => {
    const first = {} as Aria2RpcClient;
    const second = {} as Aria2RpcClient;
    expect(getTaskOperationGate(first)).toBe(getTaskOperationGate(first));
    expect(getTaskOperationGate(first)).not.toBe(getTaskOperationGate(second));
  });
});
