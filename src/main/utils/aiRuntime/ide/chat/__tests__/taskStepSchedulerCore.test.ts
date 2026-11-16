/**
 * taskStepSchedulerCore 单测。
 *
 * 覆盖：依赖等待、并发上限、fail-fast/continue 失败策略、
 * 单步超时、整图超时与外部取消。
 */

import {
  normalizeTaskStepDefinitions,
  type TaskStepInput,
  type TaskStepState,
} from '../taskStepsCore';
import { runTaskStepGraph, type TaskStepRunParams } from '../taskStepSchedulerCore';

/** 可手动驱动的异步闸门 */
interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: Error) => void;
}

/** 创建可手动结算的 Promise */
function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** 等待事件循环推进一轮 */
async function flush(): Promise<void> {
  await new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });
}

/** 归一成功时返回步骤图 */
function graphOf(steps: readonly TaskStepInput[]): TaskStepState[] {
  const verdict = normalizeTaskStepDefinitions(steps);
  if (!verdict.ok) {
    throw new Error(verdict.message);
  }
  return verdict.graph;
}

/** 四步菱形图：a → (c, b) → d */
function diamondGraph(): TaskStepState[] {
  return graphOf([
    { id: 'a', prompt: '根步骤' },
    { id: 'c', prompt: '右分支', dependsOn: ['a'] },
    { id: 'b', prompt: '左分支', dependsOn: ['a'] },
    { id: 'd', prompt: '汇合', dependsOn: ['b', 'c'] },
  ]);
}

/** 读取指定步骤状态 */
function stepOf(graph: readonly TaskStepState[], id: string): TaskStepState {
  const step = graph.find((item) => item.id === id);
  if (!step) {
    throw new Error(`步骤不存在：${id}`);
  }
  return step;
}

/** 创建受中止信号约束的闸门执行体 */
function makeGateRunner(starts: string[]): {
  runStep: (params: TaskStepRunParams) => Promise<void>;
  gates: Map<string, Deferred<void>>;
} {
  const gates = new Map<string, Deferred<void>>();
  const runStep = ({ step, signal }: TaskStepRunParams): Promise<void> => {
    starts.push(step.id);
    const gate = deferred<void>();
    signal.addEventListener('abort', () => gate.reject(new Error('aborted')), { once: true });
    gates.set(step.id, gate);
    return gate.promise;
  };
  return { runStep, gates };
}

describe('runTaskStepGraph', () => {
  it('依赖未满足时等待，依赖完成后按声明顺序启动', async () => {
    const starts: string[] = [];
    const { runStep, gates } = makeGateRunner(starts);
    const pending = runTaskStepGraph({
      graph: diamondGraph(),
      runStep,
      maxConcurrency: 2,
    });
    await flush();
    expect(starts).toEqual(['a']);
    gates.get('a')?.resolve();
    await flush();
    expect(starts).toEqual(['a', 'c', 'b']);
    gates.get('c')?.resolve();
    await flush();
    expect(starts).toEqual(['a', 'c', 'b']);
    gates.get('b')?.resolve();
    await flush();
    expect(starts).toEqual(['a', 'c', 'b', 'd']);
    gates.get('d')?.resolve();
    const result = await pending;
    expect(result.status).toBe('completed');
    expect(result.steps.every((step) => step.status === 'completed')).toBe(true);
  });

  it('并发数不超过上限', async () => {
    const starts: string[] = [];
    const { runStep, gates } = makeGateRunner(starts);
    const graph = graphOf(
      ['s1', 's2', 's3', 's4'].map((id) => ({ id, prompt: id })),
    );
    const pending = runTaskStepGraph({ graph, runStep, maxConcurrency: 2 });
    await flush();
    expect(starts).toEqual(['s1', 's2']);
    gates.get('s1')?.resolve();
    await flush();
    expect(starts).toEqual(['s1', 's2', 's3']);
    gates.get('s2')?.resolve();
    await flush();
    expect(starts).toEqual(['s1', 's2', 's3', 's4']);
    gates.get('s3')?.resolve();
    gates.get('s4')?.resolve();
    expect((await pending).status).toBe('completed');
  });

  it('fail-fast：失败后传播跳过后继并中止其余在跑步骤', async () => {
    const starts: string[] = [];
    const { runStep, gates } = makeGateRunner(starts);
    const graph = graphOf([
      { id: 'a', prompt: 'a' },
      { id: 'b', prompt: 'b' },
      { id: 'c', prompt: 'c', dependsOn: ['a'] },
      { id: 'd', prompt: 'd', dependsOn: ['b'] },
    ]);
    const pending = runTaskStepGraph({
      graph,
      runStep,
      maxConcurrency: 2,
      failurePolicy: 'fail-fast',
    });
    await flush();
    expect(starts).toEqual(['a', 'b']);
    gates.get('a')?.reject(new Error('boom'));
    await flush();
    const result = await pending;
    expect(result.status).toBe('failed');
    expect(stepOf(graph, 'a').status).toBe('failed');
    expect(stepOf(graph, 'c').status).toBe('skipped');
    expect(stepOf(graph, 'b').status).toBe('canceled');
    expect(stepOf(graph, 'd').status).toBe('canceled');
  });

  it('continue：独立分支继续，后继步骤跳过', async () => {
    const starts: string[] = [];
    const { runStep, gates } = makeGateRunner(starts);
    const graph = graphOf([
      { id: 'a', prompt: 'a' },
      { id: 'b', prompt: 'b' },
      { id: 'c', prompt: 'c', dependsOn: ['a'] },
    ]);
    const pending = runTaskStepGraph({
      graph,
      runStep,
      maxConcurrency: 2,
      failurePolicy: 'continue',
    });
    await flush();
    gates.get('a')?.reject(new Error('boom'));
    await flush();
    expect(stepOf(graph, 'c').status).toBe('skipped');
    expect(stepOf(graph, 'b').status).toBe('running');
    gates.get('b')?.resolve();
    const result = await pending;
    expect(result.status).toBe('failed');
    expect(stepOf(graph, 'b').status).toBe('completed');
  });

  it('单步超时标记失败并传播到后继', async () => {
    const graph = graphOf([
      { id: 'a', prompt: 'a' },
      { id: 'b', prompt: 'b', dependsOn: ['a'] },
    ]);
    const runStep = ({ signal }: TaskStepRunParams): Promise<void> =>
      new Promise<void>((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
      });
    const result = await runTaskStepGraph({
      graph,
      runStep,
      maxConcurrency: 1,
      stepTimeoutMs: 20,
    });
    expect(result.status).toBe('failed');
    expect(stepOf(graph, 'a').status).toBe('failed');
    expect(stepOf(graph, 'a').error).toContain('超时');
    expect(stepOf(graph, 'b').status).toBe('skipped');
  });

  it('整图超时取消在跑与待跑步骤', async () => {
    const graph = graphOf([
      { id: 'a', prompt: 'a' },
      { id: 'b', prompt: 'b' },
    ]);
    const runStep = ({ signal }: TaskStepRunParams): Promise<void> =>
      new Promise<void>((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
      });
    const result = await runTaskStepGraph({
      graph,
      runStep,
      maxConcurrency: 2,
      totalTimeoutMs: 20,
    });
    expect(result.status).toBe('timed-out');
    expect(stepOf(graph, 'a').status).toBe('canceled');
    expect(stepOf(graph, 'b').status).toBe('canceled');
  });

  it('心跳超时标记失败并按 fail-fast 取消在跑步骤、跳过依赖', async () => {
    const graph = graphOf([
      { id: 'a', prompt: 'a' },
      { id: 'b', prompt: 'b' },
      { id: 'c', prompt: 'c', dependsOn: ['a'] },
    ]);
    const runStep = ({ signal }: TaskStepRunParams): Promise<void> =>
      new Promise<void>((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
      });
    const result = await runTaskStepGraph({
      graph,
      runStep,
      maxConcurrency: 2,
      stepTimeoutMs: 5_000,
      heartbeatTimeoutMs: 20,
      failurePolicy: 'fail-fast',
    });
    expect(result.status).toBe('failed');
    const heartbeatFailed = [stepOf(graph, 'a'), stepOf(graph, 'b')].filter(
      (step) => step.status === 'failed',
    );
    expect(heartbeatFailed.length).toBeGreaterThan(0);
    expect(heartbeatFailed[0].error).toContain('心跳超时');
    expect(stepOf(graph, 'c').status).toBe('skipped');
  });

  it('周期心跳重置看门狗，长步骤不被误判失败', async () => {
    const graph = graphOf([{ id: 'a', prompt: 'a' }]);
    const runStep = ({ heartbeat }: TaskStepRunParams): Promise<void> =>
      new Promise<void>((resolve) => {
        const timer = setInterval(() => heartbeat(), 5);
        setTimeout(() => {
          clearInterval(timer);
          resolve();
        }, 60);
      });
    const result = await runTaskStepGraph({
      graph,
      runStep,
      maxConcurrency: 1,
      stepTimeoutMs: 5_000,
      heartbeatTimeoutMs: 25,
    });
    expect(result.status).toBe('completed');
    expect(stepOf(graph, 'a').status).toBe('completed');
  });

  it('continue：心跳失败分支不影响独立分支继续', async () => {
    const graph = graphOf([
      { id: 'a', prompt: 'a' },
      { id: 'b', prompt: 'b' },
    ]);
    const runStep = ({ step, signal, heartbeat }: TaskStepRunParams): Promise<void> => {
      if (step.id === 'b') {
        const timer = setInterval(() => heartbeat(), 5);
        return new Promise<void>((resolve) => {
          setTimeout(() => {
            clearInterval(timer);
            resolve();
          }, 60);
        });
      }
      return new Promise<void>((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
      });
    };
    const result = await runTaskStepGraph({
      graph,
      runStep,
      maxConcurrency: 2,
      stepTimeoutMs: 5_000,
      heartbeatTimeoutMs: 25,
      failurePolicy: 'continue',
    });
    expect(result.status).toBe('failed');
    expect(stepOf(graph, 'a').status).toBe('failed');
    expect(stepOf(graph, 'a').error).toContain('心跳超时');
    expect(stepOf(graph, 'b').status).toBe('completed');
  });

  it('取消后不再派发新的就绪步骤', async () => {
    const starts: string[] = [];
    const controller = new AbortController();
    const graph = graphOf([
      { id: 'a', prompt: 'a' },
      { id: 'b', prompt: 'b' },
    ]);
    const runStep = ({ step, signal }: TaskStepRunParams): Promise<void> => {
      starts.push(step.id);
      return new Promise<void>((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
      });
    };
    const pending = runTaskStepGraph({
      graph,
      runStep,
      maxConcurrency: 1,
      signal: controller.signal,
      stepTimeoutMs: 5_000,
    });
    await flush();
    controller.abort();
    await flush();
    const result = await pending;
    expect(result.status).toBe('canceled');
    expect(starts).toEqual(['a']);
    expect(stepOf(graph, 'b').status).toBe('canceled');
  });

  it('外部取消中止在跑步骤并取消待跑步骤', async () => {
    const graph = graphOf([
      { id: 'a', prompt: 'a' },
      { id: 'b', prompt: 'b', dependsOn: ['a'] },
    ]);
    const controller = new AbortController();
    const runStep = ({ signal }: TaskStepRunParams): Promise<void> =>
      new Promise<void>((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
      });
    const pending = runTaskStepGraph({
      graph,
      runStep,
      maxConcurrency: 1,
      signal: controller.signal,
    });
    await flush();
    controller.abort();
    const result = await pending;
    expect(result.status).toBe('canceled');
    expect(stepOf(graph, 'a').status).toBe('canceled');
    expect(stepOf(graph, 'b').status).toBe('canceled');
  });
});
