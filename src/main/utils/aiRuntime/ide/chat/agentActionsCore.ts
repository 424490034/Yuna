/**
 * agentActionsCore — IDE 子 agent 通道纯逻辑（sendInput/wait/resume/close 状态机）
 *
 * IDE 内置 agent 为单 agent 模型（threadId 即 agentId），四个通道映射为主 agent
 * 轮次的状态管理：
 * - sendInput：线程运行中时输入追加为待发消息（下次轮次携带）；未运行返回 idle 提示
 * - wait：轮询运行态直至完成/超时，返回各 agent 状态表
 * - resume：已终态条目重置为 running（会话面板重新可见；真实续跑由用户重发消息）
 * - close：中止运行轮并落库 closed 终态
 */
import type { IdeAgentSessionEntry } from './agentSessionCore';

/** sendInput 动作入参 */
export interface AgentSendInputParams {
  threadId: string;
  agentId: string;
  message: string;
  interrupt: boolean;
}

/** sendInput 动作结果 */
export type AgentSendInputResult =
  | { ok: true; queued: boolean; interrupted: boolean }
  | { ok: false; error: 'idle-agent' };

/** wait 动作入参 */
export interface AgentWaitParams {
  threadId: string;
  agentIds: string[];
  timeoutMs: number;
}

/** wait 动作返回的单 agent 状态 */
export interface AgentWaitStatus {
  status: 'running' | 'waiting_input' | 'completed' | 'failed' | 'closed' | 'unknown';
}

/** wait 动作结果 */
export interface AgentWaitResult {
  ok: true;
  timedOut: boolean;
  statuses: Record<string, AgentWaitStatus>;
}

/** resume/close 动作结果 */
export type AgentLifecycleResult =
  | { ok: true; changed: boolean }
  | { ok: false; error: 'not-found' };

/** 运行态查询接口（由 chatRpc 注入，隔离 ideChatService 依赖） */
export type RunningQuery = (threadId: string) => boolean;

/** 睡眠（可注入便于测试） */
export type SleepFn = (ms: number) => Promise<void>;

/**
 * sendInput 状态推导：运行中且 interrupt=true → 中断排队；运行中 → 排队；
 * 未运行 → idle-agent（应走正常发送链路）
 */
export function deriveSendInput(
  running: boolean,
  params: AgentSendInputParams,
): AgentSendInputResult {
  if (!running) {
    return { ok: false, error: 'idle-agent' };
  }
  return { ok: true, queued: true, interrupted: params.interrupt };
}

/**
 * close/resume 状态推导：close 对 running 置 closed；resume 对终态重置 running。
 * running/close → changed；completed/failed/closed + resume → changed；
 * completed/failed/closed + close → 幂等 no-op（changed=false）
 */
export function deriveLifecycle(
  action: 'resume' | 'close',
  entry: Pick<IdeAgentSessionEntry, 'status'> | undefined,
): { changed: boolean } | null {
  if (!entry) {
    return null;
  }
  if (action === 'close') {
    return { changed: entry.status === 'running' || entry.status === 'waiting_input' };
  }
  // info resume：仅终态可重置（running 重复 resume 为幂等 no-op）
  return {
    changed: entry.status === 'completed' || entry.status === 'failed' || entry.status === 'closed',
  };
}

/**
 * 由条目推导 wait 状态表（单 agent：agentId 即 threadId；未知 id → unknown）
 */
export function deriveWaitStatuses(
  agentIds: string[],
  threadId: string,
  entry: Pick<IdeAgentSessionEntry, 'status'> | undefined,
  running: boolean,
): Record<string, AgentWaitStatus> {
  const statuses: Record<string, AgentWaitStatus> = {};
  for (const agentId of agentIds) {
    if (agentId === threadId) {
      statuses[agentId] = {
        status: running ? 'running' : (entry?.status as AgentWaitStatus['status']) ?? 'unknown',
      };
    } else {
      statuses[agentId] = { status: 'unknown' };
    }
  }
  return statuses;
}

/** wait 是否已满足（全部 agent 非 running） */
export function isWaitSatisfied(statuses: Record<string, AgentWaitStatus>): boolean {
  return Object.values(statuses).every((s) => s.status !== 'running');
}

/** wait 轮询循环（每 200ms 查询一次；超时返回最后状态表） */
export async function runWaitLoop(
  params: AgentWaitParams,
  query: RunningQuery,
  sleep: SleepFn,
): Promise<AgentWaitResult> {
  const step = 200;
  let waited = 0;
  for (;;) {
    const finalStatuses = deriveWaitStatuses(
      params.agentIds,
      params.threadId,
      undefined,
      query(params.threadId),
    );
    const satisfied = isWaitSatisfied(finalStatuses);
    if (satisfied) {
      return { ok: true, timedOut: false, statuses: finalStatuses };
    }
    if (waited >= params.timeoutMs) {
      return { ok: true, timedOut: true, statuses: finalStatuses };
    }
    await sleep(step);
    waited += step;
  }
}
