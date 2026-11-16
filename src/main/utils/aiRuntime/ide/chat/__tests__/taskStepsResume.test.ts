/**
 * taskStepsRuntime 断点续跑单测。
 *
 * 覆盖：已发送步骤不重放、旧记录按 sent 前缀推导、prompt 不一致按新运行处理、
 * 中断后恢复只补未发送步骤。
 */

import { runTaskSteps, type TaskStepRuntimeDeps } from '../taskStepsRuntime';
import type { TaskStepProgressSnapshot } from '../taskStepResumeCore';

/** 运行结果 JSON 形状 */
interface ParsedResult {
  ok: boolean;
  status: string;
  steps?: Array<{ id: string; status: string; taskId?: string }>;
}

/** 等待事件循环推进一轮 */
async function flush(): Promise<void> {
  await new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });
}

/** 解析运行结果 */
function parseResult(text: string): ParsedResult {
  return JSON.parse(text) as ParsedResult;
}

/** 构造记录进度的依赖 */
function makeDeps(dispatchIds: string[], reportIds: string[] = []): TaskStepRuntimeDeps {
  return {
    dispatch: async ({ step }) => {
      dispatchIds.push(step.id);
      return { text: 'ok', taskId: `${step.id}-task` };
    },
    waitForSettlement: async () => 'completed',
    readDeliverable: (taskId) => `交付物-${taskId}`,
    reportStep: (report) => {
      reportIds.push(report.stepId);
    },
  };
}

describe('runTaskSteps 断点续跑', () => {
  it('显式 sentStepIds 命中时只派发未发送步骤且不重放报告', async () => {
    const dispatched: string[] = [];
    const reported: string[] = [];
    const progress: TaskStepProgressSnapshot = {
      prompts: ['a', 'b', 'c'],
      sent: 1,
      sentStepIds: ['a'],
    };
    const result = parseResult(
      await runTaskSteps({
        steps: [
          { id: 'a', prompt: 'a' },
          { id: 'b', prompt: 'b' },
          { id: 'c', prompt: 'c' },
        ],
        toolCallId: 'call-resume',
        progress,
        deps: makeDeps(dispatched, reported),
      }),
    );
    expect(dispatched).toEqual(['b', 'c']);
    expect(reported).toEqual(['b']);
    expect(result.status).toBe('completed');
    expect(result.steps?.find((step) => step.id === 'a')?.status).toBe('completed');
    expect(result.steps?.find((step) => step.id === 'a')?.taskId).toBeUndefined();
  });

  it('旧记录无 sentStepIds 时按 sent 前缀推导跳过', async () => {
    const dispatched: string[] = [];
    const result = parseResult(
      await runTaskSteps({
        steps: [
          { id: 'a', prompt: 'a' },
          { id: 'b', prompt: 'b', dependsOn: ['a'] },
          { id: 'c', prompt: 'c', dependsOn: ['b'] },
        ],
        toolCallId: 'call-prefix',
        progress: { prompts: ['a', 'b', 'c'], sent: 2 },
        deps: makeDeps(dispatched),
      }),
    );
    expect(dispatched).toEqual(['c']);
    expect(result.status).toBe('completed');
  });

  it('prompt 不一致时按新运行处理并全量派发', async () => {
    const dispatched: string[] = [];
    const result = parseResult(
      await runTaskSteps({
        steps: [
          { id: 'a', prompt: 'new-a' },
          { id: 'b', prompt: 'new-b' },
        ],
        toolCallId: 'call-mismatch',
        progress: { prompts: ['old-a', 'old-b'], sent: 2, sentStepIds: ['a', 'b'] },
        deps: makeDeps(dispatched),
      }),
    );
    expect(dispatched).toEqual(['a', 'b']);
    expect(result.status).toBe('completed');
  });

  it('中断后恢复只补未发送步骤（已发送步骤不再重放）', async () => {
    const recorded: Array<{ prompts: readonly string[]; sent: number; sentStepIds: readonly string[] }> = [];
    const controller = new AbortController();
    const firstDispatched: string[] = [];
    const firstDeps: TaskStepRuntimeDeps = {
      dispatch: async ({ step }) => {
        firstDispatched.push(step.id);
        return { text: 'ok', taskId: `${step.id}-task` };
      },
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
      recordProgress: (progress) => {
        recorded.push(progress);
      },
    };
    const pending = runTaskSteps({
      steps: [
        { id: 'a', prompt: 'a' },
        { id: 'b', prompt: 'b', dependsOn: ['a'] },
        { id: 'c', prompt: 'c', dependsOn: ['b'] },
      ],
      toolCallId: 'call-interrupt',
      signal: controller.signal,
      deps: firstDeps,
    });
    await flush();
    controller.abort();
    const firstResult = parseResult(await pending);
    expect(firstResult.status).toBe('canceled');
    expect(firstDispatched).toEqual(['a']);
    const interrupted = recorded.at(-1);
    expect(interrupted?.sent).toBe(1);
    expect(interrupted?.sentStepIds).toEqual(['a']);

    const secondDispatched: string[] = [];
    const secondResult = parseResult(
      await runTaskSteps({
        steps: [
          { id: 'a', prompt: 'a' },
          { id: 'b', prompt: 'b', dependsOn: ['a'] },
          { id: 'c', prompt: 'c', dependsOn: ['b'] },
        ],
        toolCallId: 'call-resume-after-crash',
        ...(interrupted ? { progress: interrupted } : {}),
        deps: makeDeps(secondDispatched),
      }),
    );
    expect(secondDispatched).toEqual(['b', 'c']);
    expect(secondResult.status).toBe('completed');
  });
});
