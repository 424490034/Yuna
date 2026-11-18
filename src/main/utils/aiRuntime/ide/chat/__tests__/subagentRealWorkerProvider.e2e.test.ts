/**
 * @jest-environment node
 */
/**
 * S10 真实链路验收：真实 worker 线程 + 真实流式 provider。
 *
 * 仅在显式开启时执行：YUNA_S10_REAL=1。
 * 凭证从调试 userData 或 YUNA_S10_MODEL_CONFIG_FILE 读取，绝不写入仓库与日志。
 */

import { mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';

import {
  createSubAgentRegistry,
  type SubAgentRegistry,
  type SubAgentTask,
} from '../subAgentCore';
import { runTaskSteps, type TaskStepDispatchParams } from '../taskStepsRuntime';
import { reviveSubagentWithDeps } from '../subagentReviveService';
import type { SubagentInitRecord } from '../subagentInitCore';
import {
  createSubagentWorkerPool,
  type SubagentWorkerPool,
} from '../../subagents/worker/subagentWorkerPoolCore';
import {
  createNodeSubagentWorkerHandle,
  runSubagentTurnOnWorker,
} from '../../subagents/worker/subagentWorkerHost';
import type {
  WorkerTurnEvent,
  WorkerTurnUsage,
} from '../../subagents/worker/subagentWorkerTurnCore';
import { attributeCosts } from '../../stats/costAttributionCore';
import { readRealProviderConfig } from './helpers/realProviderConfig';

/** 是否开启真实链路验收 */
const REAL_ENABLED = process.env.YUNA_S10_REAL === '1';

/** 真实链路 suite（未开启时整体跳过） */
const describeReal = REAL_ENABLED ? describe : describe.skip;

/** worker 入口临时目录 */
let workerDir = '';

/** worker 入口路径 */
let workerEntry = '';

/** 真实池 */
let pool: SubagentWorkerPool;

/** provider 配置 */
let providerLabel = '';

/** 真实轮次用量汇总 */
const usageTotals: { inputTokens: number; outputTokens: number; cacheReadTokens: number } = {
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
};

/** 记录单轮用量 */
function recordUsage(usage: WorkerTurnUsage | undefined): void {
  if (!usage) {
    return;
  }
  usageTotals.inputTokens += usage.inputTokens;
  usageTotals.outputTokens += usage.outputTokens;
  usageTotals.cacheReadTokens += usage.cacheReadTokens ?? 0;
}

/** 下一拍 */
function nextTick(): Promise<void> {
  return new Promise<void>((resolve) => setImmediate(resolve));
}

/** 执行一次真实 worker 轮次（真实 provider 流式调用） */
async function runRealTurn(
  prompt: string,
  options: { turnId: string; signal?: AbortSignal } = { turnId: `turn-${Date.now()}` },
): Promise<string> {
  const config = readRealProviderConfig();
  if (!config) {
    throw new Error('真实 provider 配置缺失');
  }
  const lease = await pool.acquire();
  try {
    const outcome = await runSubagentTurnOnWorker({
      turnId: options.turnId,
      request: {
        messages: [{ role: 'user', content: prompt }],
        maxSteps: 1,
        toolNames: [],
        model: {
          runtimeConfig: config.runtimeConfig,
          systemPrompt: '你是子代理验收助手，只输出简短结果，不调用工具。',
          toolDefinitions: [],
        },
      },
      bridge: {
        executeTool: async () => ({ output: 'unused', isError: true }),
      },
      lease,
      onEvent: (event: WorkerTurnEvent) => {
        if (event.type === 'usage') {
          recordUsage(event.usage);
        }
      },
      ...(options.signal ? { signal: options.signal } : {}),
    });
    return outcome.text;
  } finally {
    // info 失败轮次由宿主终止 worker；成功/取消轮次正常归还租约
    if (!lease.released) {
      lease.release();
    }
  }
}

/** 派发任务并后台执行 */
function dispatchTask(
  registry: SubAgentRegistry,
  threadId: string,
  params: TaskStepDispatchParams,
  execute: (task: SubAgentTask) => Promise<void>,
): { text: string; taskId: string } {
  const controller = new AbortController();
  const task = registry.create(threadId, params.step.prompt, { controller });
  void (async () => {
    await nextTick();
    await execute(task);
  })().catch((error: unknown) => {
    registry.finish(task.id, 'failed', error instanceof Error ? error.message : String(error));
  });
  return { text: `taskId=${task.id}`, taskId: task.id };
}

describeReal('S10 真实 worker + 真实流式 provider', () => {
  beforeAll(async () => {
    const config = readRealProviderConfig();
    if (!config) {
      throw new Error(
        '未读取到真实 provider 配置：请设置 YUNA_S10_MODEL_CONFIG_FILE 或调试 userData 中的 yuanx-providers.json',
      );
    }
    providerLabel = config.label;
    // info 入口放在仓库 node_modules 缓存下：worker 进程可直接解析外部依赖
    workerDir = path.resolve('node_modules/.cache', `s10-real-worker-${process.pid}`);
    mkdirSync(workerDir, { recursive: true });
    workerEntry = path.join(workerDir, 'subagentWorkerEntry.cjs');
    const esbuild = await import('esbuild');
    await esbuild.build({
      entryPoints: [
        path.resolve(
          'src/main/utils/aiRuntime/ide/subagents/worker/subagentWorkerEntry.ts',
        ),
      ],
      bundle: true,
      platform: 'node',
      format: 'cjs',
      target: 'node20',
      outfile: workerEntry,
      packages: 'external',
      external: ['electron'],
      logLevel: 'silent',
    });
    pool = createSubagentWorkerPool({
      settings: { enabled: true, maxWorkers: 2, idleTimeoutMs: 60_000 },
      createWorker: (id) =>
        createNodeSubagentWorkerHandle(id, {
          entryPath: workerEntry,
          readyTimeoutMs: 20_000,
          userDataDir: workerDir,
        }),
    });
  }, 60_000);

  afterAll(async () => {
    await pool?.shutdown('S10 验收结束').catch(() => undefined);
    if (workerDir) {
      rmSync(workerDir, { recursive: true, force: true });
    }
  });

  it('2 层扇出 + 步骤报告 + 真实用量归集', async () => {
    const parentThread = 'thread-s10-real-fanout';
    const registry = createSubAgentRegistry();
    const progressSnapshots: number[] = [];
    const reports: string[] = [];

    const resultText = await runTaskSteps({
      toolCallId: 'call-s10-real',
      steps: [
        { id: 'collect', prompt: '收集两个子代理结果' },
        { id: 'synthesize', prompt: '汇总父任务结果', dependsOn: ['collect'] },
      ],
      deps: {
        dispatch: async (params) =>
          dispatchTask(registry, parentThread, params, async (task) => {
            if (params.step.id === 'collect') {
              // info 第一层内部再派发两个真实 worker 子任务
              const children = ['child-a', 'child-b'].map((label) => {
                const child = registry.create(parentThread, `${label} 子任务`);
                return { label, child };
              });
              const waits = children.map(({ child }) =>
                registry.waitForSettlement(child.id),
              );
              await Promise.all(
                children.map(async ({ label, child }) => {
                  const text = await runRealTurn(`只回复标记 ${label.toUpperCase()}，不要解释。`, {
                    turnId: `turn-${label}-${Date.now()}`,
                  });
                  registry.finish(child.id, 'completed', text);
                }),
              );
              await Promise.all(waits);
              const joined = children
                .map(({ child }) => registry.get(child.id)?.result ?? '')
                .join(' | ');
              const parentText = await runRealTurn(
                `已知子代理结果：${joined}。请只回复父任务汇总标记。`,
                { turnId: `turn-collect-${Date.now()}` },
              );
              registry.finish(task.id, 'completed', parentText);
              return;
            }
            const text = await runRealTurn('只回复最终汇总标记，不要解释。', {
              turnId: `turn-synthesize-${Date.now()}`,
            });
            registry.finish(task.id, 'completed', text);
          }),
        waitForSettlement: (taskId, signal) => registry.waitForSettlement(taskId, signal),
        stop: (taskId) => registry.finish(taskId, 'stopped', '已取消'),
        readDeliverable: (taskId) => registry.get(taskId)?.result,
        reportStep: (report) => reports.push(report.text),
        recordProgress: (progress) => progressSnapshots.push(progress.sent),
      },
    });

    const parsed = JSON.parse(resultText) as {
      ok: boolean;
      status: string;
      result?: string;
      steps: Array<{ id: string; status: string; deliverable?: string }>;
    };
    expect(parsed.ok).toBe(true);
    expect(parsed.status).toBe('completed');
    expect(parsed.steps.every((step) => step.status === 'completed')).toBe(true);
    expect(parsed.result?.trim()).toBeTruthy();
    expect(parsed.steps[0]?.deliverable?.trim()).toBeTruthy();
    expect(reports.length).toBe(1);
    expect(reports[0]).toContain('kind="progress"');
    expect(progressSnapshots.at(-1)).toBe(2);

    const tasks = registry.list(parentThread);
    expect(tasks).toHaveLength(4);
    expect(tasks.every((task) => task.status === 'completed')).toBe(true);
    expect(usageTotals.inputTokens).toBeGreaterThan(0);
    expect(usageTotals.outputTokens).toBeGreaterThan(0);

    const attribution = attributeCosts(
      [
        {
          modelId: readRealProviderConfig()?.runtimeConfig.modelId ?? 'real-model',
          threadId: parentThread,
          purpose: 'subagent',
          inputTokens: usageTotals.inputTokens,
          outputTokens: usageTotals.outputTokens,
          cacheReadTokens: usageTotals.cacheReadTokens,
        },
      ],
      {
        [readRealProviderConfig()?.runtimeConfig.modelId ?? 'real-model']: {
          inputPerMillion: 1,
          outputPerMillion: 1,
        },
      },
    );
    expect(attribution.total.cost).toBeGreaterThan(0);
    expect(attribution.consistency.ok).toBe(true);
    console.log(
      `[S10] provider=${providerLabel} 真实用量 input=${usageTotals.inputTokens} output=${usageTotals.outputTokens} cacheRead=${usageTotals.cacheReadTokens} 归集成本(测试单价)=${attribution.total.cost}`,
    );
  }, 180_000);

  it('真实 worker 取消：中止传播到在途 provider 流且无租约泄漏', async () => {
    const controller = new AbortController();
    const lease = await pool.acquire();
    const started = Date.now();
    const pending = runSubagentTurnOnWorker({
      turnId: `turn-cancel-${Date.now()}`,
      request: {
        messages: [{ role: 'user', content: '请写一段 500 字的说明，不要调用工具。' }],
        maxSteps: 1,
        toolNames: [],
        model: {
          runtimeConfig: readRealProviderConfig()!.runtimeConfig,
          systemPrompt: '你是子代理验收助手。',
          toolDefinitions: [],
        },
      },
      bridge: { executeTool: async () => ({ output: 'unused', isError: true }) },
      lease,
      signal: controller.signal,
    });
    setTimeout(() => controller.abort(), 300);
    let caught: unknown;
    try {
      await pending;
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(Error);
    expect((caught as Error).message).toMatch(/abort|cancel|取消|中断/i);
    expect(Date.now() - started).toBeLessThan(10_000);
    await lease.terminate('取消用例收尾');
    expect(pool.stats().activeLeases).toBe(0);
  }, 60_000);

  it('真实 worker 冷复活去重：并发唤醒只执行一次真实轮次', async () => {
    const threadId = 'thread-s10-real-revive';
    const registry = createSubAgentRegistry();
    let calls = 0;
    const record: SubagentInitRecord = {
      version: 1,
      threadId,
      agentId: 'ta-s10-real-revive',
      createdAt: 1,
      updatedAt: 1,
      status: 'running',
      task: '继续汇总',
      parentToolCallId: 'call-s10-revive',
    };
    const deps = {
      tools: {
        TaskCreate: {
          execute: async (input: Record<string, unknown>) => {
            calls += 1;
            const task = registry.create(threadId, String(input.prompt));
            const text = await runRealTurn('只回复复活标记，不要解释。', {
              turnId: `turn-revive-${Date.now()}`,
            });
            registry.finish(task.id, 'completed', text);
            return `taskId=${task.id}`;
          },
        },
      },
      listTaskIds: () => registry.list(threadId).map((task) => task.id),
      readTranscript: async () => null,
      markResumed: async () => undefined,
    };
    const [first, second] = await Promise.all([
      reviveSubagentWithDeps({ record, deps }),
      reviveSubagentWithDeps({ record, deps }),
    ]);
    expect(calls).toBe(1);
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    expect(first.taskId).toBe(second.taskId);
    expect(registry.list(threadId)).toHaveLength(1);
    expect(registry.get(first.taskId ?? '')?.status).toBe('completed');
  }, 90_000);
});
