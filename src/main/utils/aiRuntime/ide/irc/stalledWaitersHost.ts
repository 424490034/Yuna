/**
 * 停滞等待者宿主：把进程级 agent 注册表与 IRC 回复状态接到等待图上，
 * 并在轮次结束 / 空闲维护时产出一次性提醒（经后台结果后续轮通道投递）。
 */

import { AgentRegistryCore } from '../registry/agentRegistryCore';
import {
  buildStalledWaiters,
  StallGuard,
  type StallUnansweredSend,
  type StallWaitEdge,
} from './stalledWaitersCore';
import { IrcBus } from './ircBusCore';
import {
  enqueueFollowUpAndWaitIdle,
  getAsyncDeliveryEpoch,
} from '../chat/ideAsyncJobs';

/** 进程级停滞守卫（按 (等待者, 提问) 去重） */
const guard = new StallGuard();

/** 自某 agent 视角合成直接等待边（IRC 未获回复的提问 + 显式等待） */
function collectWaitEdges(targetAgentId: string): StallWaitEdge[] {
  const registry = AgentRegistryCore.global();
  const bus = IrcBus.global();
  const edges: StallWaitEdge[] = [];
  for (const ref of registry.list()) {
    if (ref.id === targetAgentId) {
      continue;
    }
    // info 该 agent 自本轮开始后仍未获回复的直接提问：被问方即当前结束轮次的 agent
    for (const send of bus.unansweredSends(ref.id, ref.createdAt)) {
      if (send.to !== targetAgentId) {
        continue;
      }
      edges.push({ waiter: ref.id, on: targetAgentId, since: send.sentAt });
    }
  }
  return edges;
}

/**
 * 取某 agent 轮次结束时应提醒的停滞等待者文本（同一对只提醒一次）。
 * @param agentId 即将结束轮次的 agent
 * @param now 当前时刻（测试可注入）
 * @returns 提醒文本；无新等待者时 undefined
 */
export function takeStalledWaiterNotice(
  agentId: string,
  now: number = Date.now(),
): string | undefined {
  const registry = AgentRegistryCore.global();
  const bus = IrcBus.global();
  const waiters = buildStalledWaiters(agentId, {
    waitersOn: (target) => collectWaitEdges(target),
    getAgent: (id) => {
      const ref = registry.get(id);
      if (!ref) {
        return undefined;
      }
      return {
        ...(ref.parentId !== undefined ? { parentId: ref.parentId } : {}),
        runStartedAt: ref.createdAt,
      };
    },
    unansweredSends: (waiter, since): readonly StallUnansweredSend[] =>
      bus.unansweredSends(waiter, since).map((send) => ({
        to: send.to,
        sentAt: send.sentAt,
        promised: send.promised,
      })),
    lastMessageAt: (from, to) => bus.lastMessageAt(from, to),
  });
  return guard.take(waiters, now);
}

/**
 * 轮次结束 / 空闲维护入口：有新的停滞等待者时投递一次提醒（后续轮继续本轮）。
 * @param threadId 归属线程
 * @param context 空闲维护上下文（可选；代际失效时跳过）
 * @returns 是否已投递提醒
 */
export function runStalledWaiterGuard(
  threadId: string,
  context?: { signal?: AbortSignal; isCurrent(): boolean },
): boolean {
  if (context?.signal?.aborted || (context && !context.isCurrent())) {
    return false;
  }
  const notice = takeStalledWaiterNotice(threadId);
  if (!notice) {
    return false;
  }
  // info 提醒经后续轮通道投递：线程空闲后开轮继续，避免等待者永久阻塞
  void enqueueFollowUpAndWaitIdle({
    kind: 'stalled_notice',
    threadId,
    text: notice,
    epoch: getAsyncDeliveryEpoch(threadId),
  });
  return true;
}

/** 测试重置：清空已提醒状态 */
export function resetStalledWaitersForTest(): void {
  guard.reset();
}
