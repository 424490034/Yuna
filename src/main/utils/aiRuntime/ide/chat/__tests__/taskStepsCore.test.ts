/**
 * taskStepsCore 单测。
 *
 * 覆盖：步骤归一与自动编号、重复 id/未知依赖/自依赖/环拒绝、
 * 稳定拓扑序、就绪判定、失败传播、结算与汇总。
 */

import {
  MAX_TASK_STEPS,
  isTaskStepGraphSettled,
  normalizeTaskStepDefinitions,
  propagateTaskStepFailure,
  readyTaskSteps,
  resolveTaskStepScheduleConfig,
  summarizeTaskSteps,
  topologicalOrder,
  type TaskStepInput,
  type TaskStepState,
} from '../taskStepsCore';

/** 归一成功时返回步骤图，失败直接抛错 */
function graphOf(steps: readonly TaskStepInput[]): TaskStepState[] {
  const verdict = normalizeTaskStepDefinitions(steps);
  if (!verdict.ok) {
    throw new Error(verdict.message);
  }
  return verdict.graph;
}

/** 读取指定步骤状态，缺失即抛错 */
function stepOf(graph: readonly TaskStepState[], id: string): TaskStepState {
  const step = graph.find((item) => item.id === id);
  if (!step) {
    throw new Error(`步骤不存在：${id}`);
  }
  return step;
}

/** 构造能复用的菱形依赖图 */
function diamondGraph(): TaskStepState[] {
  return graphOf([
    { id: 'a', prompt: '根步骤' },
    { id: 'c', prompt: '右分支', dependsOn: ['a'] },
    { id: 'b', prompt: '左分支', dependsOn: ['a'] },
    { id: 'd', prompt: '汇合', dependsOn: ['b', 'c'] },
  ]);
}

describe('normalizeTaskStepDefinitions', () => {
  it('缺省 id 自动补号，依赖去空白并去重', () => {
    const graph = graphOf([
      { prompt: '第一步' },
      { prompt: '第二步', dependsOn: ['step-1', ' step-1 '] },
    ]);
    expect(graph.map((step) => step.id)).toEqual(['step-1', 'step-2']);
    expect(graph[1].dependsOn).toEqual(['step-1']);
  });

  it('保留步骤上下文与委派字段', () => {
    const graph = graphOf([
      {
        id: 'review',
        prompt: '审查',
        context: '只看 diff',
        subagentType: 'reviewer',
      },
    ]);
    expect(graph[0]).toMatchObject({
      id: 'review',
      context: '只看 diff',
      subagentType: 'reviewer',
      status: 'pending',
    });
  });

  it('空步骤列表拒绝', () => {
    expect(normalizeTaskStepDefinitions([]).ok).toBe(false);
  });

  it('超过上限拒绝', () => {
    const steps = Array.from({ length: MAX_TASK_STEPS + 1 }, (_, index) => ({
      prompt: `步骤 ${index}`,
    }));
    expect(normalizeTaskStepDefinitions(steps).ok).toBe(false);
  });

  it('重复 id 拒绝', () => {
    const verdict = normalizeTaskStepDefinitions([
      { id: 'dup', prompt: 'a' },
      { id: 'dup', prompt: 'b' },
    ]);
    expect(verdict.ok).toBe(false);
  });

  it('空 prompt 拒绝', () => {
    expect(normalizeTaskStepDefinitions([{ id: 'x', prompt: '   ' }]).ok).toBe(false);
  });

  it('未知依赖拒绝', () => {
    const verdict = normalizeTaskStepDefinitions([
      { id: 'a', prompt: 'a', dependsOn: ['ghost'] },
    ]);
    expect(verdict.ok).toBe(false);
    expect(verdict.ok ? '' : verdict.message).toContain('ghost');
  });

  it('自依赖拒绝', () => {
    const verdict = normalizeTaskStepDefinitions([
      { id: 'a', prompt: 'a', dependsOn: ['a'] },
    ]);
    expect(verdict.ok).toBe(false);
  });

  it('循环依赖拒绝并列出节点', () => {
    const verdict = normalizeTaskStepDefinitions([
      { id: 'a', prompt: 'a', dependsOn: ['c'] },
      { id: 'b', prompt: 'b', dependsOn: ['a'] },
      { id: 'c', prompt: 'c', dependsOn: ['b'] },
    ]);
    expect(verdict.ok).toBe(false);
    expect(verdict.ok ? '' : verdict.message).toContain('a');
  });
});

describe('topologicalOrder', () => {
  it('同层节点按声明顺序稳定输出', () => {
    expect(topologicalOrder(diamondGraph())).toEqual(['a', 'c', 'b', 'd']);
  });
});

describe('readyTaskSteps', () => {
  it('首轮仅根步骤就绪，根完成后后继就绪', () => {
    const graph = diamondGraph();
    expect(readyTaskSteps(graph).map((step) => step.id)).toEqual(['a']);
    stepOf(graph, 'a').status = 'completed';
    expect(readyTaskSteps(graph).map((step) => step.id)).toEqual(['c', 'b']);
  });
});

describe('propagateTaskStepFailure', () => {
  it('失败沿依赖链传递，独立分支不受影响', () => {
    const graph = graphOf([
      { id: 'a', prompt: 'a' },
      { id: 'b', prompt: 'b', dependsOn: ['a'] },
      { id: 'c', prompt: 'c', dependsOn: ['b'] },
      { id: 'x', prompt: 'x' },
    ]);
    stepOf(graph, 'a').status = 'completed';
    stepOf(graph, 'b').status = 'failed';
    const skipped = propagateTaskStepFailure(graph, 'b');
    expect(skipped).toEqual(['c']);
    expect(stepOf(graph, 'c').status).toBe('skipped');
    expect(stepOf(graph, 'x').status).toBe('pending');
  });
});

describe('isTaskStepGraphSettled / summarizeTaskSteps', () => {
  it('全部终态才结算，并汇总各状态数量', () => {
    const graph = graphOf([
      { id: 'a', prompt: 'a' },
      { id: 'b', prompt: 'b', dependsOn: ['a'] },
    ]);
    expect(isTaskStepGraphSettled(graph)).toBe(false);
    stepOf(graph, 'a').status = 'completed';
    stepOf(graph, 'b').status = 'failed';
    expect(isTaskStepGraphSettled(graph)).toBe(true);
    expect(summarizeTaskSteps(graph)).toEqual({
      total: 2,
      completed: 1,
      failed: 1,
      skipped: 0,
      canceled: 0,
    });
  });
});

describe('resolveTaskStepScheduleConfig', () => {
  it('缺省关闭自动并行，使用默认上限与 fail-fast', () => {
    expect(resolveTaskStepScheduleConfig(undefined)).toMatchObject({
      enabled: false,
      failurePolicy: 'fail-fast',
      maxConcurrency: 4,
    });
  });

  it('布尔 true 启用，false 关闭', () => {
    expect(resolveTaskStepScheduleConfig(true).enabled).toBe(true);
    expect(resolveTaskStepScheduleConfig(false).enabled).toBe(false);
  });

  it('对象显式配置时启用，并钳制并发与超时', () => {
    const config = resolveTaskStepScheduleConfig({
      maxConcurrency: 99,
      stepTimeoutMs: 0,
      totalTimeoutMs: 12.9,
      failurePolicy: 'continue',
    });
    expect(config.enabled).toBe(true);
    expect(config.maxConcurrency).toBe(8);
    expect(config.stepTimeoutMs).toBe(1);
    expect(config.totalTimeoutMs).toBe(12);
    expect(config.failurePolicy).toBe('continue');
  });

  it('对象 enabled:false 时保持顺序执行配置', () => {
    expect(resolveTaskStepScheduleConfig({ enabled: false }).enabled).toBe(false);
  });
});
