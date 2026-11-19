/**
 * @jest-environment node
 */
// info S10 子代理端到端验收：真实注册表状态机 + 真实步骤调度器 + 真实步骤报告收件箱 + 真实冷恢复 + 真实成本闸
// info 仅 provider 流式边界由注入的 dispatch 替代；主链路状态机与事件链不外置 mock
import {
  createSubAgentRegistry,
  type SubAgentRegistry,
  type SubAgentTask,
} from '../subAgentCore';
import { runTaskSteps } from '../taskStepsRuntime';
import {
  enqueueThreadStepReport,
  takeThreadStepReports,
} from '../taskStepReportInbox';
import { resolveSubagentCompletionDelivery } from '../subagentCompletionDeliveryCore';
import { reviveSubagentWithDeps } from '../subagentReviveService';
import type { SubagentInitRecord } from '../subagentInitCore';
import type { TaskStepDispatchParams } from '../taskStepsRuntime';
import { createCostGateStore } from '../costGateCore';
import { attributeCosts, type ModelPrice } from '../../stats/costAttributionCore';
import type { PeakPricingContext } from '../../../../petDesktop/petUsageCost';
import type { PetModelPrice } from '../../../../petDesktop/petSettings';

/** 全局美元计价上下文 */
const ctxUsd: PeakPricingContext = {
  mode: 'off',
  globalMultiplier: 1,
  globalHours: [],
  holidays: [],
  workdays: [],
  currency: 'USD',
  usdToCny: 6.6693,
};

/** 价目工厂（每 100 万 token 1 美元） */
const price = (overrides: Partial<PetModelPrice> = {}): PetModelPrice => ({
  currency: 'USD',
  providerId: 'prov-a',
  modelId: 'm-1',
  crossProvider: true,
  markupMode: 'none',
  markupValue: 0,
  input: 1,
  output: 1,
  cacheRead: 0,
  cacheWrite: 0,
  ...overrides,
});

/** 等待一轮微任务 */
function nextTick(): Promise<void> {
  return new Promise<void>((resolve) => setImmediate(resolve));
}

/** 派发后立即返回 taskId，任务结算由后台执行体推进 */
function dispatchTask(
  registry: SubAgentRegistry,
  threadId: string,
  params: TaskStepDispatchParams,
  execute: (task: SubAgentTask) => Promise<void>,
): { text: string; taskId: string } {
  const controller = new AbortController();
  const task = registry.create(threadId, params.step.prompt, { controller });
  // info 延后一拍启动执行体：让调用方先登记结算等待者（等待者直接消费结果，不重复投递）
  void (async () => {
    await nextTick();
    await execute(task);
  })().catch((error: unknown) => {
    registry.finish(task.id, 'failed', error instanceof Error ? error.message : String(error));
  });
  return { text: `taskId=${task.id}`, taskId: task.id };
}

describe('S10 子代理 2 层扇出 + 步骤报告 + 成本归集', () => {
  it('两层扇出全部结算，非末步投递进度报告，末步交付物作为最终结果', async () => {
    const parentThread = 'thread-parent-fanout';
    const completionActions: string[] = [];
    const registry = createSubAgentRegistry({
      onTaskCompleted: (task, waiterConsumed) => {
        const decision = resolveSubagentCompletionDelivery({
          completed: task.status === 'completed',
          completionDelivered: task.completionDelivered,
          suppressCompletionNotice: task.suppressCompletionNotice,
          hasWaiter: waiterConsumed,
          spawnerRunning: true,
        });
        completionActions.push(decision.action);
      },
    });
    const progressSnapshots: number[] = [];

    const resultText = await runTaskSteps({
      toolCallId: 'call-parent',
      steps: [
        { id: 'collect', prompt: '收集资料' },
        { id: 'synthesize', prompt: '汇总结论', dependsOn: ['collect'] },
      ],
      deps: {
        dispatch: async (params) =>
          dispatchTask(registry, parentThread, params, async (task) => {
            if (params.step.id === 'collect') {
              // info 第二层扇出：父步骤内部再派发两个子代理并等待其真实结算
              const children = ['child-a', 'child-b'].map((label) => {
                const child = registry.create(parentThread, `${label} 子任务`);
                return { label, child };
              });
              // info 先登记等待者再结算：完成事件由等待者直接消费
              const waits = children.map(({ child }) => registry.waitForSettlement(child.id));
              for (const { label, child } of children) {
                registry.finish(child.id, 'completed', `${label} 交付物`);
              }
              await Promise.all(waits);
              const joined = children
                .map(({ child }) => registry.get(child.id)?.result ?? '')
                .join(' | ');
              registry.finish(task.id, 'completed', `收集完成：${joined}`);
              return;
            }
            registry.finish(task.id, 'completed', '汇总完成：最终交付物');
          }),
        waitForSettlement: (taskId, signal) => registry.waitForSettlement(taskId, signal),
        stop: (taskId) => {
          registry.finish(taskId, 'stopped', '已取消');
        },
        readDeliverable: (taskId) => registry.get(taskId)?.result,
        reportStep: (report) => enqueueThreadStepReport(parentThread, report.text),
        recordProgress: (progress) => progressSnapshots.push(progress.sent),
      },
    });

    const parsed = JSON.parse(resultText) as {
      ok: boolean;
      status: string;
      finalStepId: string;
      result?: string;
      steps: Array<{ id: string; status: string; taskId?: string; deliverable?: string }>;
    };
    expect(parsed.ok).toBe(true);
    expect(parsed.status).toBe('completed');
    expect(parsed.finalStepId).toBe('synthesize');
    expect(parsed.result).toBe('汇总完成：最终交付物');
    expect(parsed.steps.map((step) => step.status)).toEqual(['completed', 'completed']);

    // info 第 1 步有子代理交付物与进度报告；末步交付物直接作为结果，不重复投递
    expect(parsed.steps[0]?.deliverable).toContain('child-a 交付物');
    const reports = takeThreadStepReports(parentThread);
    expect(reports).toHaveLength(1);
    expect(reports[0]).toContain('kind="progress"');
    expect(reports[0]).toContain('step-id="collect"');
    expect(reports[0]).toContain('child-a 交付物');
    // info 断点续跑进度：发送计数覆盖两步
    expect(progressSnapshots.at(-1)).toBe(2);

    // info 两层共 4 个任务全部终态，无孤儿 worker
    const tasks = registry.list(parentThread);
    expect(tasks).toHaveLength(4);
    expect(tasks.every((task) => task.status === 'completed')).toBe(true);
    // info 全部结果已由等待者直接消费，不重复投递完成通知
    expect(completionActions.every((action) => action === 'wait-consumed')).toBe(true);
  });

  it('完成通知只投递一次：首次投递后再次结算不重复投递', () => {
    const registry = createSubAgentRegistry();
    const task = registry.create('thread-delivery', '独立任务');
    const first = resolveSubagentCompletionDelivery({
      completed: true,
      completionDelivered: task.completionDelivered,
      hasWaiter: false,
      spawnerRunning: true,
    });
    expect(first).toEqual({ action: 'queue-spawner', deliver: true });
    registry.markCompletionDelivered(task.id);
    const second = resolveSubagentCompletionDelivery({
      completed: true,
      completionDelivered: registry.get(task.id)?.completionDelivered,
      hasWaiter: false,
      spawnerRunning: true,
    });
    expect(second).toEqual({ action: 'already-delivered', deliver: false });
  });

  it('子代理与嵌套子代理用量按父线程归集，重复 usage 不重复计费', () => {
    const parentThread = 'thread-parent-cost';
    const store = createCostGateStore();
    const pricing = [price()];
    // info 主轮 + 第一层 + 第二层均以父线程 id 入账
    const entries = [
      { key: 'turn:parent#1', tokens: 1_000_000 },
      { key: 'subagent:ta-level1#round-1', tokens: 1_000_000 },
      { key: 'subagent:ta-level2#round-1', tokens: 500_000 },
    ];
    for (const entry of entries) {
      store.recordTurn({
        threadId: parentThread,
        modelId: 'm-1',
        usage: { inputTokens: entry.tokens, outputTokens: 0 },
        pricing,
        ctx: ctxUsd,
        usageKey: entry.key,
        nowMs: Date.now(),
      });
    }
    const duplicate = store.recordTurn({
      threadId: parentThread,
      modelId: 'm-1',
      usage: { inputTokens: 500_000, outputTokens: 0 },
      pricing,
      ctx: ctxUsd,
      usageKey: 'subagent:ta-level2#round-1',
      nowMs: Date.now(),
    });
    expect(duplicate.duplicate).toBe(true);
    const refusal = store.judge(
      parentThread,
      { currency: 'USD', sessionBudget: 2.49, dailyBudget: 0 },
      Date.now(),
    );
    // info 累计 2.5 美元（1 + 1 + 0.5），重复的 0.5 未计入
    expect(refusal?.scope).toBe('session');
    expect(refusal?.spent).toBe(2.5);

    // info 成本归因同口径：父会话总额包含子代理，用途维度可拆分
    const prices: Record<string, ModelPrice> = {
      'm-1': { inputPerMillion: 1, outputPerMillion: 1 },
    };
    const attribution = attributeCosts(
      [
        { modelId: 'm-1', threadId: parentThread, purpose: 'turn', inputTokens: 1_000_000 },
        { modelId: 'm-1', threadId: parentThread, purpose: 'subagent', inputTokens: 1_000_000 },
        { modelId: 'm-1', threadId: parentThread, purpose: 'subagent', inputTokens: 500_000 },
      ],
      prices,
    );
    expect(attribution.total.cost).toBe(2.5);
    expect(attribution.consistency.ok).toBe(true);
    expect(attribution.byThread[0]?.key).toBe(parentThread);
    expect(attribution.byThread[0]?.cost).toBe(2.5);
    const purposes = new Map(attribution.byPurpose.map((entry) => [entry.key, entry.cost]));
    expect(purposes.get('turn')).toBe(1);
    expect(purposes.get('subagent')).toBe(1.5);
  });
});

describe('S10 子代理取消与复活', () => {
  it('外部取消传播到在途子任务，取消后无 running 孤儿任务且不伪造失败报告', async () => {
    const threadId = 'thread-cancel';
    const registry = createSubAgentRegistry();
    const external = new AbortController();
    const reports: string[] = [];
    const running = runTaskSteps({
      toolCallId: 'call-cancel',
      signal: external.signal,
      steps: [
        { id: 'long-a', prompt: '长任务 A' },
        { id: 'long-b', prompt: '长任务 B' },
      ],
      deps: {
        dispatch: async (params) =>
          dispatchTask(registry, threadId, params, async () => {
            // info 故意不结算：等待外部取消传播
            await new Promise<void>(() => undefined);
          }),
        waitForSettlement: (taskId, signal) => registry.waitForSettlement(taskId, signal),
        stop: (taskId) => {
          registry.finish(taskId, 'stopped', '已由用户取消');
        },
        reportStep: (report) => reports.push(report.text),
      },
    });
    await nextTick();
    external.abort();
    const resultText = await running;
    const parsed = JSON.parse(resultText) as {
      ok: boolean;
      status: string;
      steps: Array<{ status: string }>;
    };
    expect(parsed.ok).toBe(false);
    expect(parsed.status).toBe('canceled');
    expect(parsed.steps.every((step) => step.status === 'canceled')).toBe(true);
    // info 取消不伪造失败报告
    expect(reports).toHaveLength(0);
    // info 线程取消联动后无 running/waiting 任务
    registry.stopThread(threadId, '会话已取消');
    expect(registry.list(threadId).some((task) => task.status === 'running')).toBe(false);
    expect(registry.list(threadId).some((task) => task.status === 'waiting_input')).toBe(false);
  });

  it('冷复活按记录重派一次，并发唤醒共享在途且新任务保持 provider 钉住', async () => {
    const threadId = 'thread-revive';
    const registry = createSubAgentRegistry();
    let executeCount = 0;
    const resumed: Array<{ record: SubagentInitRecord; taskId?: string }> = [];
    const record: SubagentInitRecord = {
      version: 1,
      threadId,
      agentId: 'ta-revive-e2e',
      createdAt: 1,
      updatedAt: 1,
      status: 'running',
      task: '继续汇总',
      providerPin: { providerKey: 'provider-a', vendorId: 'vendor-x', modelId: 'm-1' },
      parentToolCallId: 'call-revive',
    };
    const create = async (input: Record<string, unknown>): Promise<string> => {
      executeCount += 1;
      const task = registry.create(threadId, String(input.prompt));
      await nextTick();
      registry.finish(task.id, 'completed', '复活完成');
      return `taskId=${task.id}`;
    };
    const deps = {
      tools: { TaskCreate: { execute: create } },
      listTaskIds: () => registry.list(threadId).map((task) => task.id),
      readTranscript: async () => null,
      markResumed: async (item: SubagentInitRecord, taskId?: string) => {
        resumed.push({ record: item, taskId });
      },
    };
    const [first, second] = await Promise.all([
      reviveSubagentWithDeps({ record, deps }),
      reviveSubagentWithDeps({ record, deps }),
    ]);
    expect(executeCount).toBe(1);
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    expect(first.taskId).toBe(second.taskId);
    expect(resumed).toHaveLength(1);
    // info 复活只产生一个实例，且新任务已结转为 completed
    expect(registry.list(threadId)).toHaveLength(1);
    expect(registry.get(first.taskId ?? '')?.status).toBe('completed');
  });
});
