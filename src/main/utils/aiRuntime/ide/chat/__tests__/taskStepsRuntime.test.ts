/**
 * taskStepsRuntime 单测。
 *
 * 覆盖：步骤图与派发/结算接线的成功路径、派发失败、子任务失败传播、
 * 外部取消触发停止，以及非法依赖图的拒绝。
 */

import { runTaskSteps, type TaskStepRuntimeDeps } from '../taskStepsRuntime';

/** 等待事件循环推进一轮 */
async function flush(): Promise<void> {
  await new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });
}

/** 解析运行结果 JSON */
function parseResult(text: string): {
  ok: boolean;
  status?: string;
  steps?: Array<{ id: string; status: string; taskId?: string; error?: string }>;
} {
  return JSON.parse(text) as {
    ok: boolean;
    status?: string;
    steps?: Array<{ id: string; status: string; taskId?: string; error?: string }>;
  };
}

describe('runTaskSteps', () => {
  it('按依赖派发并等待全部完成', async () => {
    const dispatched: Array<{ id: string; toolCallId: string }> = [];
    const deps: TaskStepRuntimeDeps = {
      dispatch: async ({ step, toolCallId }) => {
        dispatched.push({ id: step.id, toolCallId });
        return { text: `ok taskId=${step.id}-task`, taskId: `${step.id}-task` };
      },
      waitForSettlement: async () => 'completed',
    };
    const text = await runTaskSteps({
      steps: [
        { id: 'a', prompt: 'a' },
        { id: 'b', prompt: 'b', dependsOn: ['a'] },
      ],
      toolCallId: 'call-1',
      deps,
    });
    const result = parseResult(text);
    expect(result.ok).toBe(true);
    expect(result.status).toBe('completed');
    expect(dispatched).toEqual([
      { id: 'a', toolCallId: 'call-1#a' },
      { id: 'b', toolCallId: 'call-1#b' },
    ]);
    expect(result.steps?.map((step) => step.taskId)).toEqual(['a-task', 'b-task']);
  });

  it('派发未返回 taskId 时步骤失败', async () => {
    const deps: TaskStepRuntimeDeps = {
      dispatch: async () => ({ text: 'error: 模型不可用' }),
      waitForSettlement: async () => 'completed',
    };
    const result = parseResult(
      await runTaskSteps({
        steps: [{ id: 'a', prompt: 'a' }],
        toolCallId: 'call-2',
        deps,
      }),
    );
    expect(result.ok).toBe(false);
    expect(result.status).toBe('failed');
    expect(result.steps?.[0].error).toContain('模型不可用');
  });

  it('子任务失败时后继步骤跳过', async () => {
    const deps: TaskStepRuntimeDeps = {
      dispatch: async ({ step }) => ({ text: 'ok', taskId: `${step.id}-task` }),
      waitForSettlement: async () => 'failed',
    };
    const result = parseResult(
      await runTaskSteps({
        steps: [
          { id: 'a', prompt: 'a' },
          { id: 'b', prompt: 'b', dependsOn: ['a'] },
        ],
        toolCallId: 'call-3',
        deps,
      }),
    );
    expect(result.status).toBe('failed');
    expect(result.steps?.find((step) => step.id === 'b')?.status).toBe('skipped');
  });

  it('外部取消时停止在跑子任务', async () => {
    const stopped: string[] = [];
    const controller = new AbortController();
    const deps: TaskStepRuntimeDeps = {
      dispatch: async ({ step }) => ({ text: 'ok', taskId: `${step.id}-task` }),
      waitForSettlement: async (_taskId, signal) => {
        await new Promise<void>((resolve) => {
          if (!signal) {
            resolve();
            return;
          }
          signal.addEventListener('abort', () => resolve(), { once: true });
        });
        return undefined;
      },
      stop: (taskId) => {
        stopped.push(taskId);
      },
    };
    const pending = runTaskSteps({
      steps: [{ id: 'a', prompt: 'a' }],
      toolCallId: 'call-4',
      signal: controller.signal,
      deps,
    });
    await flush();
    controller.abort();
    const result = parseResult(await pending);
    expect(result.status).toBe('canceled');
    expect(stopped).toEqual(['a-task']);
  });

  it('autoParallel 启用时按并发上限并行启动', async () => {
    const started: string[] = [];
    const gates = new Map<string, () => void>();
    const deps: TaskStepRuntimeDeps = {
      dispatch: async ({ step }) => {
        started.push(step.id);
        await new Promise<void>((resolve) => {
          gates.set(step.id, resolve);
        });
        return { text: 'ok', taskId: `${step.id}-task` };
      },
      waitForSettlement: async () => 'completed',
    };
    const pending = runTaskSteps({
      steps: [
        { id: 'a', prompt: 'a' },
        { id: 'b', prompt: 'b' },
        { id: 'c', prompt: 'c' },
      ],
      toolCallId: 'call-6',
      autoParallel: { maxConcurrency: 2 },
      deps,
    });
    await flush();
    expect(started).toEqual(['a', 'b']);
    gates.get('a')?.();
    await flush();
    expect(started).toEqual(['a', 'b', 'c']);
    gates.get('b')?.();
    gates.get('c')?.();
    const result = parseResult(await pending);
    expect(result.status).toBe('completed');
  });

  it('autoParallel continue：失败分支跳过，独立分支继续', async () => {
    const deps: TaskStepRuntimeDeps = {
      dispatch: async ({ step }) => ({ text: 'ok', taskId: `${step.id}-task` }),
      waitForSettlement: async (taskId) => (taskId === 'a-task' ? 'failed' : 'completed'),
    };
    const result = parseResult(
      await runTaskSteps({
        steps: [
          { id: 'a', prompt: 'a' },
          { id: 'b', prompt: 'b' },
          { id: 'c', prompt: 'c', dependsOn: ['a'] },
        ],
        toolCallId: 'call-7',
        autoParallel: { maxConcurrency: 2, failurePolicy: 'continue' },
        deps,
      }),
    );
    expect(result.status).toBe('failed');
    expect(result.steps?.find((step) => step.id === 'b')?.status).toBe('completed');
    expect(result.steps?.find((step) => step.id === 'c')?.status).toBe('skipped');
  });

  it('循环依赖在派发前拒绝', async () => {
    const deps: TaskStepRuntimeDeps = {
      dispatch: async () => ({ text: 'ok', taskId: 'never' }),
      waitForSettlement: async () => 'completed',
    };
    const text = await runTaskSteps({
      steps: [
        { id: 'a', prompt: 'a', dependsOn: ['b'] },
        { id: 'b', prompt: 'b', dependsOn: ['a'] },
      ],
      toolCallId: 'call-5',
      deps,
    });
    expect(text.startsWith('error:')).toBe(true);
  });
});
