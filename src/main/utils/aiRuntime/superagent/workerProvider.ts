// info Executor 真实执行体：一工单一会话一线程，复用 IDE 无头单轮链路
// info worker 拿到的工具集是 Executor 那六个（无面向人工具），报告经 orchestrator_report 直接写回工单

import type { ExecutorProvider, LaunchInput, DeliverInput, PrepareInput } from './executorCore';
import type { Ticket } from './ticketCore';
import type { ExecutorToolsHost } from './tools/executorTools';
import type { ToolDefinition } from './tools/mainTools';

/** 派发一轮对话的函数（由 IDE 聊天层提供） */
export type DispatchWorkerTurn = (input: {
  /** 工单线程 id */
  threadId: string;
  /** 本轮提示文本 */
  text: string;
  /** 工单 id */
  ticketId: string;
  /** 工作目录 */
  directory: string;
  /** 本轮可用工具集 */
  tools: ToolDefinition[];
}) => Promise<{ ok: boolean; finalText?: string }>;

/** 停止某工单线程 */
export type StopWorkerThread = (threadId: string) => Promise<void>;

/** 真实执行体依赖 */
export interface WorkerProviderDeps {
  /** 工单 → 线程 id（缺省按工单 id 派生） */
  threadOf: (ticketId: string) => string;
  /** 派发一轮 */
  dispatchTurn: DispatchWorkerTurn;
  /** 停止线程 */
  stopThread: StopWorkerThread;
  /** 构造某工单的 Executor 工具集 */
  toolsOf: (ticket: Ticket) => ToolDefinition[];
  /** 工单工作目录 */
  directoryOf: (ticket: Ticket) => string;
  /** 记录健康项 */
  onError: (detail: string) => void;
}

/**
 * 派生工单线程 id。
 * @param ticketId 工单 id
 * @returns 线程 id
 */
export const workerThreadOf = (ticketId: string): string => `superagent-worker-${ticketId}`;

/**
 * 构造 worker 的本轮提示文本。
 * @param ticket 工单
 * @param undelivered 待投递输入 id
 * @returns 提示文本
 */
export function workerPrompt(ticket: Ticket, undelivered: readonly string[]): string {
  const lines = [
    `工单 ${ticket.id}：${ticket.title}`,
    `授权范围：${ticket.mandate.scope}`,
    `强度：${ticket.mandate.strength === 'explicit' ? '显式请求（已获批准）' : '推断接单（仅限小范围内部改动）'}`,
  ];
  if (undelivered.length) {
    lines.push(`本轮需处理的输入：${undelivered.join(', ')}`);
  }
  lines.push(
    '请先阅读工单上下文，完成实现并验证；有结果时用 orchestrator_report 报 ready，需要人决定时用 human_action 提问。',
  );
  return lines.join('\n');
}

/**
 * 创建真实执行体。
 * @param deps 依赖
 * @returns 执行体
 */
export function createWorkerProvider(deps: WorkerProviderDeps): ExecutorProvider {
  /** 工单 → 线程 id */
  const threads = new Map<string, string>();

  /** 取（或分配）工单线程 */
  const threadOf = (ticketId: string): string => {
    const existing = threads.get(ticketId);
    if (existing) {
      return existing;
    }
    const thread = deps.threadOf(ticketId);
    threads.set(ticketId, thread);
    return thread;
  };

  return {
    async prepare(input: PrepareInput): Promise<void> {
      // info 工作目录由执行器按是否配置 prepare 命令解析（见 executorCore 的 resolveTicketDirectory）；
      // info 此处只校验目录真实可用，绝不自行创建空目录——空目录会把 worker 关进无源码沙箱
      const { stat } = await import('node:fs/promises');
      try {
        const info = await stat(input.directory);
        if (!info.isDirectory()) {
          throw new Error(`The workspace is not a directory: ${input.directory}`);
        }
      } catch {
        throw new Error(`The workspace is not available: ${input.directory}`);
      }
    },

    async launch(input: LaunchInput): Promise<void> {
      const threadId = threadOf(input.ticket.id);
      const result = await deps.dispatchTurn({
        threadId,
        ticketId: input.ticket.id,
        directory: input.directory,
        text: workerPrompt(input.ticket, input.undelivered),
        tools: deps.toolsOf(input.ticket),
      });
      if (!result.ok) {
        // info 轮次失败不在此处写报告：由上层按瞬态/非瞬态判定后决定重试或标失败
        throw new Error(result.finalText ?? 'The worker turn failed');
      }
    },

    async deliver(input: DeliverInput): Promise<void> {
      const threadId = threadOf(input.ticket.id);
      const result = await deps.dispatchTurn({
        threadId,
        ticketId: input.ticket.id,
        directory: input.directory,
        text: `新到达的输入：${input.inputIds.join(', ')}。请处理后在需要时用 orchestrator_report 汇报。`,
        tools: deps.toolsOf(input.ticket),
      });
      if (!result.ok) {
        throw new Error(result.finalText ?? 'The worker turn failed');
      }
    },

    async stop(ticketId: string, reason: string): Promise<void> {
      try {
        await deps.stopThread(threadOf(ticketId));
      } catch (error) {
        deps.onError(`Stopping the worker for ${ticketId} failed (${reason}): ${String(error)}`);
      }
    },
  };
}

/** 构造 Executor 工具集所需的宿主（由运行时提供） */
export type ExecutorToolsHostFactory = (ticket: Ticket) => ExecutorToolsHost | undefined;
