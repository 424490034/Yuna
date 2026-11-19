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

/** 运行结果 JSON 形状（步骤报告相关字段为新增，缺省兼容旧形状） */
interface ParsedTaskStepsResult {
  /** 是否全部完成 */
  ok: boolean;
  /** 整图状态 */
  status?: string;
  /** 最后一步 id */
  finalStepId?: string;
  /** 最终结果正文（最后一步交付物） */
  result?: string;
  /** 步骤列表 */
  steps?: Array<{
    id: string;
    status: string;
    taskId?: string;
    deliverable?: string;
    error?: string;
  }>;
}

/** 解析运行结果 JSON */
function parseResult(text: string): ParsedTaskStepsResult {
  return JSON.parse(text) as ParsedTaskStepsResult;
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

describe('runTaskSteps 步骤报告', () => {
  it('四步线性图：前三步各一条进度报告，最后一步作为最终结果不重复投递', async () => {
    const reports: Array<{ stepId: string; kind: string; text: string }> = [];
    const deps: TaskStepRuntimeDeps = {
      dispatch: async ({ step }) => ({ text: 'ok', taskId: `${step.id}-task` }),
      waitForSettlement: async () => 'completed',
      readDeliverable: (taskId) => `交付物-${taskId.replace('-task', '')}`,
      reportStep: (report) => {
        reports.push({ stepId: report.stepId, kind: report.kind, text: report.text });
      },
    };
    const result = parseResult(
      await runTaskSteps({
        steps: [
          { id: 'a', prompt: 'a' },
          { id: 'b', prompt: 'b', dependsOn: ['a'] },
          { id: 'c', prompt: 'c', dependsOn: ['b'] },
          { id: 'd', prompt: 'd', dependsOn: ['c'] },
        ],
        toolCallId: 'call-progress',
        deps,
      }),
    );
    expect(reports.map((report) => report.stepId)).toEqual(['a', 'b', 'c']);
    expect(reports.every((report) => report.kind === 'progress')).toBe(true);
    expect(reports[0].text).toContain('交付物-a');
    expect(reports[2].text).toContain('交付物-c');
    expect(result.ok).toBe(true);
    expect(result.status).toBe('completed');
    expect(result.finalStepId).toBe('d');
    expect(result.result).toBe('交付物-d');
    expect(result.steps?.find((step) => step.id === 'd')?.deliverable).toBe('交付物-d');
    // info 旧形状仍可解析：ok/status/steps 均在
    expect(Array.isArray(result.steps)).toBe(true);
  });

  it('失败步骤只发失败报告，后继跳过不伪造成功报告', async () => {
    const reports: Array<{ stepId: string; kind: string; text: string }> = [];
    const deps: TaskStepRuntimeDeps = {
      dispatch: async ({ step }) => ({ text: 'ok', taskId: `${step.id}-task` }),
      waitForSettlement: async (taskId) => (taskId === 'a-task' ? 'failed' : 'completed'),
      readDeliverable: (taskId) => `交付物-${taskId}`,
      reportStep: (report) => {
        reports.push({ stepId: report.stepId, kind: report.kind, text: report.text });
      },
    };
    const result = parseResult(
      await runTaskSteps({
        steps: [
          { id: 'a', prompt: 'a' },
          { id: 'b', prompt: 'b', dependsOn: ['a'] },
        ],
        toolCallId: 'call-failed',
        deps,
      }),
    );
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({ stepId: 'a', kind: 'failure' });
    expect(reports[0].text).toContain('子任务失败');
    expect(result.status).toBe('failed');
    expect(result.steps?.find((step) => step.id === 'b')?.status).toBe('skipped');
  });

  it('最后一步失败也发失败报告，不伪造成功', async () => {
    const kinds: string[] = [];
    const deps: TaskStepRuntimeDeps = {
      dispatch: async () => ({ text: 'ok', taskId: 'last-task' }),
      waitForSettlement: async () => 'failed',
      reportStep: (report) => {
        kinds.push(`${report.stepId}:${report.kind}`);
      },
    };
    const result = parseResult(
      await runTaskSteps({
        steps: [{ id: 'only', prompt: 'only' }],
        toolCallId: 'call-last-failed',
        deps,
      }),
    );
    expect(kinds).toEqual(['only:failure']);
    expect(result.status).toBe('failed');
    expect(result.result).toBeUndefined();
  });

  it('外部取消时不发成功报告', async () => {
    const reports: string[] = [];
    const controller = new AbortController();
    const deps: TaskStepRuntimeDeps = {
      dispatch: async () => ({ text: 'ok', taskId: 'a-task' }),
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
      stop: () => undefined,
      readDeliverable: () => '不应使用',
      reportStep: (report) => {
        reports.push(report.kind);
      },
    };
    const pending = runTaskSteps({
      steps: [
        { id: 'a', prompt: 'a' },
        { id: 'b', prompt: 'b' },
      ],
      toolCallId: 'call-cancel-report',
      signal: controller.signal,
      deps,
    });
    await flush();
    controller.abort();
    const result = parseResult(await pending);
    expect(result.status).toBe('canceled');
    expect(reports).toEqual([]);
  });

  it('未注入交付物读取器时保持旧结果形状可解析', async () => {
    const deps: TaskStepRuntimeDeps = {
      dispatch: async ({ step }) => ({ text: 'ok', taskId: `${step.id}-task` }),
      waitForSettlement: async () => 'completed',
    };
    const result = parseResult(
      await runTaskSteps({
        steps: [{ id: 'a', prompt: 'a' }],
        toolCallId: 'call-legacy',
        deps,
      }),
    );
    expect(result.ok).toBe(true);
    expect(result.steps?.[0]).toMatchObject({ id: 'a', status: 'completed' });
    expect(result.steps?.[0]?.deliverable).toBeUndefined();
    expect(result.result).toBeUndefined();
  });
});
