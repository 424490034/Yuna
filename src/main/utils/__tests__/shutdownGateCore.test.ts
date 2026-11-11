import {
  SHUTDOWN_GATE_DEFAULT_TIMEOUT_MS,
  ShutdownGate,
  type ShutdownDrainStage,
} from '../shutdownGateCore';

/** 构造可手动结算的 Promise */
function createDeferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
} {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

/** 让出微任务，等待状态机推进 */
async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

describe('ShutdownGate', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('退出前钩子否决时取消退出且不执行排水', async () => {
    const order: string[] = [];
    const gate = new ShutdownGate({
      ask: async () => false,
      stages: [
        {
          name: 'turns',
          run: () => {
            order.push('turns');
          },
        },
      ],
    });

    const result = await gate.request();

    expect(result.outcome).toBe('cancelled');
    expect(order).toEqual([]);
    expect(gate.phase).toBe('idle');
  });

  it('否决后再次退出仍会重新询问钩子', async () => {
    const askResults = [false, true];
    let askCount = 0;
    const order: string[] = [];
    const gate = new ShutdownGate({
      ask: async () => askResults[askCount++] ?? true,
      stages: [
        {
          name: 'turns',
          run: () => {
            order.push('turns');
          },
        },
      ],
    });

    const first = await gate.request();
    const second = await gate.request();

    expect(first.outcome).toBe('cancelled');
    expect(second.outcome).toBe('exited');
    expect(askCount).toBe(2);
    expect(order).toEqual(['turns']);
  });

  it('总超时触发后立即返回 timeout 并记录原因', async () => {
    jest.useFakeTimers();
    const reasons: string[] = [];
    const never = createDeferred<void>().promise;
    const gate = new ShutdownGate({
      ask: async () => true,
      stages: [
        {
          name: 'turns',
          run: () => never,
        },
      ],
      timeoutMs: SHUTDOWN_GATE_DEFAULT_TIMEOUT_MS,
      onTimeout: (info) => {
        reasons.push(info.reason);
      },
    });

    const pending = gate.request();
    await flushMicrotasks();
    await jest.advanceTimersByTimeAsync(SHUTDOWN_GATE_DEFAULT_TIMEOUT_MS);
    const result = await pending;

    expect(result.outcome).toBe('timeout');
    expect(result.reason).toContain(String(SHUTDOWN_GATE_DEFAULT_TIMEOUT_MS));
    expect(reasons).toHaveLength(1);
    expect(reasons[0]).toContain('强制退出');
    expect(gate.phase).toBe('done');
  });

  it('排水顺序固定为 轮次 → 子代理 → 隔离任务', async () => {
    const order: string[] = [];
    const makeStage = (name: string): ShutdownDrainStage => ({
      name,
      run: async () => {
        order.push(name);
      },
    });
    const gate = new ShutdownGate({
      ask: async () => true,
      stages: [makeStage('turns'), makeStage('subagents'), makeStage('isolated')],
    });

    const result = await gate.request();

    expect(result.outcome).toBe('exited');
    expect(order).toEqual(['turns', 'subagents', 'isolated']);
    expect(result.completedStages).toEqual(['turns', 'subagents', 'isolated']);
  });

  it('询问期间二次退出会中止询问且不阻塞排水', async () => {
    const askStarted = createDeferred<void>();
    let askCount = 0;
    const order: string[] = [];
    const gate = new ShutdownGate({
      ask: (signal) => {
        askCount += 1;
        askStarted.resolve();
        return new Promise<boolean>((resolve) => {
          signal.addEventListener('abort', () => resolve(false), { once: true });
        });
      },
      stages: [
        {
          name: 'turns',
          run: () => {
            order.push('turns');
          },
        },
      ],
    });

    const first = gate.request();
    await askStarted.promise;
    const second = gate.request({ force: true });
    const [firstResult, secondResult] = await Promise.all([first, second]);

    expect(askCount).toBe(1);
    expect(firstResult.outcome).toBe('exited');
    expect(secondResult.outcome).toBe('exited');
    expect(order).toEqual(['turns']);
  });

  it('排水期间并发退出只执行一次排水', async () => {
    const stageStarted = createDeferred<void>();
    const stageRelease = createDeferred<void>();
    let runCount = 0;
    const gate = new ShutdownGate({
      ask: async () => true,
      stages: [
        {
          name: 'turns',
          run: async () => {
            runCount += 1;
            stageStarted.resolve();
            await stageRelease.promise;
          },
        },
      ],
    });

    const first = gate.request();
    await stageStarted.promise;
    const second = gate.request({ force: true });
    stageRelease.resolve();
    const [firstResult, secondResult] = await Promise.all([first, second]);

    expect(runCount).toBe(1);
    expect(firstResult.outcome).toBe('exited');
    expect(secondResult.outcome).toBe('exited');
    expect(gate.phase).toBe('done');
  });

  it('无钩子时跳过询问并直接排水', async () => {
    const order: string[] = [];
    const gate = new ShutdownGate({
      stages: [
        {
          name: 'turns',
          run: () => {
            order.push('turns');
          },
        },
      ],
    });

    const result = await gate.request();

    expect(result.outcome).toBe('exited');
    expect(order).toEqual(['turns']);
  });

  it('无钩子且无排水阶段时立即退出', async () => {
    const gate = new ShutdownGate();

    const result = await gate.request();

    expect(result.outcome).toBe('exited');
    expect(result.completedStages).toEqual([]);
  });

  it('单个排水阶段异常不阻断后续阶段', async () => {
    const order: string[] = [];
    const errors: string[] = [];
    const gate = new ShutdownGate({
      ask: async () => true,
      stages: [
        {
          name: 'turns',
          run: () => {
            throw new Error('轮次排水失败');
          },
        },
        {
          name: 'subagents',
          run: () => {
            order.push('subagents');
          },
        },
      ],
      onStageError: (name) => {
        errors.push(name);
      },
    });

    const result = await gate.request();

    expect(result.outcome).toBe('exited');
    expect(order).toEqual(['subagents']);
    expect(errors).toEqual(['turns']);
  });
});
