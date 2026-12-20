/**
 * taskStepGraphCore — 步骤图的遍历与状态推进（纯函数，无 IO）。
 *
 * 提供稳定拓扑序、就绪/阻断判定、失败沿依赖链传播与全图结算判定。
 */

import { Deque } from '@deepseek-ai/dsh-deque';
import { isTerminalTaskStepStatus, type TaskStepState } from './taskStepsTypes';

/**
 * 稳定拓扑序：每轮取声明顺序最早的就绪节点。
 * 存在环时返回的序列短于节点数，由调用方判定。
 */
export function topologicalOrder(graph: readonly TaskStepState[]): string[] {
  const remaining = new Map<string, Set<string>>();
  for (const step of graph) {
    remaining.set(step.id, new Set(step.dependsOn));
  }
  const order: string[] = [];
  while (remaining.size > 0) {
    const next = graph.find(
      (step) => remaining.has(step.id) && (remaining.get(step.id)?.size ?? 0) === 0,
    );
    if (!next) {
      break;
    }
    order.push(next.id);
    remaining.delete(next.id);
    for (const deps of remaining.values()) {
      deps.delete(next.id);
    }
  }
  return order;
}

/** 就绪步骤：pending 且全部前置已完成 */
export function readyTaskSteps(graph: readonly TaskStepState[]): TaskStepState[] {
  const completed = new Set(
    graph.filter((step) => step.status === 'completed').map((step) => step.id),
  );
  return graph.filter(
    (step) => step.status === 'pending' && step.dependsOn.every((dep) => completed.has(dep)),
  );
}

/** 被前置失败/跳过/取消阻断的待跑步骤 */
export function blockedTaskSteps(graph: readonly TaskStepState[]): TaskStepState[] {
  const blocked = new Set(
    graph
      .filter((step) => ['failed', 'skipped', 'canceled'].includes(step.status))
      .map((step) => step.id),
  );
  return graph.filter(
    (step) => step.status === 'pending' && step.dependsOn.some((dep) => blocked.has(dep)),
  );
}

/** 失败传播：把 failedId 的全部传递后继标记 skipped，返回被跳过的步骤 id */
export function propagateTaskStepFailure(
  graph: TaskStepState[],
  failedId: string,
): string[] {
  const skipped: string[] = [];
  const queue = new Deque<string>();
  queue.pushBack(failedId);
  while (queue.size > 0) {
    const current = queue.popFront();
    if (!current) continue;
    for (const step of graph) {
      if (step.status !== 'pending' || !step.dependsOn.includes(current)) {
        continue;
      }
      step.status = 'skipped';
      step.error = `前置步骤 ${current} 未完成`;
      skipped.push(step.id);
      queue.pushBack(step.id);
    }
  }
  return skipped;
}

/** 图是否全部结算 */
export function isTaskStepGraphSettled(graph: readonly TaskStepState[]): boolean {
  return graph.every((step) => isTerminalTaskStepStatus(step.status));
}
