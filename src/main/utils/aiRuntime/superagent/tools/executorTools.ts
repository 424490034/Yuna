// info Executor Session 工具集：确认、报告、交回、订阅管理、只读（6 个）
// info 结构性约束：本工具集永不含面向人的工具（无提问表单、无界面呈现）

import { z } from 'zod';
import type { AssignmentsPart } from '../assignmentsPart';
import type { SuperAgentDomainStore } from '../domainStore';
import type { SubscriptionRegistry } from '../subscriptionRegistry';
import type { SuperAgentStore } from '../storeCore';
import type { ReplyPort } from '../replyCore';
import type { Ticket } from '../ticketCore';
import { latestAssignment, liveTicket } from '../ticketCore';
import { followForContext, markUnrelated, handback, createHandbackLedger, SubscriptionRefusal } from '../subscriptionCore';
import { EngineRefusal } from '../engine';
import { ticketStage } from '../ticketCore';
import type { ToolDefinition } from './mainTools';

/** Executor 工具集装配依赖 */
export interface ExecutorToolsHost {
  /** 当前工单 */
  ticket: Ticket;
  /** 基础存储 */
  store: SuperAgentStore;
  /** 领域存储 */
  domain: SuperAgentDomainStore;
  /** 订阅注册表 */
  registry: SubscriptionRegistry;
  /** 回复端口 */
  replies: ReplyPort;
  /** 派工与报告 part */
  assignments: AssignmentsPart;
  /** 请求跑一轮副作用 */
  requestPass(): void;
}

/** 确认入参 */
const ackSchema = z.strictObject({
  trigger_id: z.string().min(1),
  text: z.string().trim().min(1).max(400),
});

/** 报告入参 */
const reportSchema = z.strictObject({
  state: z.enum(['progress', 'waiting', 'ready', 'blocked', 'failed', 'dropped']),
  summary: z.string().min(1).max(4000),
  human_action: z.string().trim().min(1).max(1000).nullish(),
  question_for_trigger_id: z.string().optional(),
  reply_to_trigger_id: z.string().optional(),
});

/** 交回入参 */
const handbackSchema = z.strictObject({
  trigger_id: z.string().min(1),
  reason: z.string().trim().min(1).max(300),
});

/** Thread 订阅入参 */
const threadSchema = z.strictObject({
  thread: z.string().min(1),
  reason: z.string().trim().min(1).max(300),
});

/** 只读资源入参 */
const readSchema = z.strictObject({
  resource: z.enum(['ticket', 'inputs', 'assignments', 'threads', 'trigger']),
  id: z.string().optional(),
  offset: z.number().int().min(0).default(0),
  limit: z.number().int().min(1).max(200).default(20),
});

/** Executor 工具名清单（供结构断言） */
export const EXECUTOR_TOOL_NAMES = [
  'orchestrator_read',
  'orchestrator_ack',
  'orchestrator_report',
  'orchestrator_trigger_handback',
  'orchestrator_thread_follow',
  'orchestrator_thread_unrelated',
] as const;

/** 面向人的工具名（结构性断言用：Executor 永不含这些） */
export const HUMAN_FACING_TOOL_NAMES = [
  'ask_user_question',
  'present',
  'plugin_manager',
  'ask',
] as const;

/**
 * 检索一组工具名中是否含面向人的工具。
 * @param names 工具名列表
 * @returns 命中的面向人工具名（空数组表示通过）
 */
export function humanFacingToolsFound(names: readonly string[]): string[] {
  const forbidden = new Set<string>(HUMAN_FACING_TOOL_NAMES);
  return names.filter((name) => forbidden.has(name));
}

/**
 * 构造 Executor Session 的 6 个工具。
 * @param host 装配依赖
 * @returns 工具列表
 */
export function buildExecutorTools(host: ExecutorToolsHost): ToolDefinition[] {
  const { ticket, store, domain, registry, assignments } = host;
  const ticketId = ticket.id;

  /** 当前工单（每次都重读，避免用过期快照） */
  const currentTicket = (): Ticket | undefined => domain.getTicket(ticketId);

  /** 把拒绝翻译成可读文案 */
  const guard = <T>(run: () => T): T => {
    try {
      return run();
    } catch (error) {
      if (error instanceof EngineRefusal || error instanceof SubscriptionRefusal) {
        throw new Error(error.message);
      }
      throw error;
    }
  };

  return [
    {
      name: 'orchestrator_read',
      description:
        'Read one page of a resource of this ticket that the resource parameter lists, such as its inputs or assignments.',
      schema: readSchema,
      async execute(input: unknown): Promise<unknown> {
        const args = input as {
          resource: string;
          id?: string;
          offset: number;
          limit: number;
        };
        const current = currentTicket();
        if (!current) {
          throw new Error('Ticket ended; do not resume it');
        }
        switch (args.resource) {
          case 'ticket':
            return {
              id: current.id,
              title: current.title,
              stage: ticketStage(current),
              mandate: current.mandate,
              ...(current.attention ? { attention: current.attention } : {}),
            };
          case 'inputs':
            return {
              items: current.inputs.slice(args.offset, args.offset + args.limit),
              undelivered: current.undelivered,
            };
          case 'assignments':
            return { items: current.assignments.slice(args.offset, args.offset + args.limit) };
          case 'threads':
            return { items: registry.followsOf(ticketId).slice(args.offset, args.offset + args.limit) };
          case 'trigger': {
            if (!args.id) {
              throw new Error('trigger needs id');
            }
            const trigger = store.getTrigger(args.id);
            if (!trigger) {
              throw new Error('Unknown trigger');
            }
            return {
              id: trigger.id,
              actor: trigger.actor,
              human: trigger.human,
              preview: trigger.preview,
              at: trigger.at,
              threadKey: trigger.threadKey,
            };
          }
          default:
            throw new Error(`Unknown resource ${String(args.resource)}`);
        }
      },
    },
    {
      name: 'orchestrator_ack',
      description:
        'Acknowledge one original human request before substantial work, as the replies section says; it posts as a reply to that message.',
      schema: ackSchema,
      async execute(input: unknown): Promise<unknown> {
        const { trigger_id, text } = input as { trigger_id: string; text: string };
        const current = currentTicket();
        if (!current || !liveTicket(current)) {
          throw new Error('Ticket ended; do not acknowledge historical requests');
        }
        const trigger = store.getTrigger(trigger_id);
        if (!trigger) {
          throw new Error('Unknown trigger');
        }
        // info 必须是人发的原始请求，机器人/CI 消息不能确认
        if (!trigger.human) {
          throw new Error('Use the original human trigger, not a bot, CI or worker report');
        }
        // info 必须作为该工单的输入到达过（否则不是这张单的请求）
        const reached = current.inputs.some(
          (item) => item.kind === 'trigger' && item.triggerId === trigger_id,
        );
        if (!reached) {
          throw new Error('Trigger does not belong to this worker');
        }
        const reply = guard(() =>
          host.replies.send({
            purpose: 'acknowledgement',
            text,
            ticketId,
            triggerId: trigger_id,
            conversation: trigger.threadKey,
          }),
        );
        host.requestPass();
        return { trigger_id, acknowledgement: reply.status, reused: reply.reused };
      },
    },
    {
      name: 'orchestrator_report',
      description:
        'Report progress, waiting, ready, blocked, failed or dropped, as the work and handoff sections say. A question for a person goes in human_action with question_for_trigger_id.',
      schema: reportSchema,
      async execute(input: unknown): Promise<unknown> {
        const args = input as {
          state: 'progress' | 'waiting' | 'ready' | 'blocked' | 'failed' | 'dropped';
          summary: string;
          human_action?: string | null;
          question_for_trigger_id?: string;
          reply_to_trigger_id?: string;
        };
        const current = currentTicket();
        if (!current || !liveTicket(current)) {
          throw new Error('Ticket ended; do not resume it');
        }
        const updated = guard(() =>
          assignments.report(ticketId, {
            state: args.state,
            summary: args.summary,
            ...(args.human_action !== undefined ? { question: args.human_action } : {}),
            ...(args.question_for_trigger_id ? { askedBy: args.question_for_trigger_id } : {}),
            ...(args.reply_to_trigger_id ? { answers: args.reply_to_trigger_id } : {}),
          }),
        );
        host.requestPass();
        return {
          reported: true,
          // info 交接给人的报告需要转发到主会话，普通进展留在内部
          notification:
            args.state === 'progress' || args.state === 'waiting' ? 'internal_only' : 'orchestrator',
          ...(updated.attention ? { attention: updated.attention } : {}),
        };
      },
    },
    {
      name: 'orchestrator_trigger_handback',
      description:
        "Hand back a message that asks for work beyond this ticket or for another one, for a fresh assessment; once per message. queued is false while another ticket still decides it, and for a message that was never this ticket's to decide, such as a bot's, which is assessed without it.",
      schema: handbackSchema,
      async execute(input: unknown): Promise<unknown> {
        const { trigger_id, reason } = input as { trigger_id: string; reason: string };
        const trigger = store.getTrigger(trigger_id);
        if (!trigger) {
          throw new Error('Unknown trigger');
        }
        const ledger = createHandbackLedger(store);
        // info 拥有该 Trigger 的工单（人发 + 非上下文订阅 + 活跃）
        const owners = registry
          .subscribersOf(trigger.threadKey)
          .filter((sub) => !sub.context)
          .filter((sub) => {
            const live = domain.getTicket(sub.ticketId);
            return Boolean(live && !live.ended);
          })
          .map((sub) => sub.ticketId);
        const result = guard(() =>
          handback(ledger, {
            ticketId,
            triggerId: trigger_id,
            reason,
            owners,
            at: Date.now(),
          }),
        );
        // info 所有拥有者都交回后，该消息才需要重新进入评估
        if (result.allOwnersHandedBack && trigger.human) {
          queueTriggerForEval(host, trigger.threadKey, trigger_id);
        }
        host.requestPass();
        return { trigger_id, queued: result.allOwnersHandedBack };
      },
    },
    {
      name: 'orchestrator_thread_follow',
      description: 'Follow a related thread, such as an Issue or another PR, for context only.',
      schema: threadSchema,
      async execute(input: unknown): Promise<unknown> {
        const { thread, reason } = input as { thread: string; reason: string };
        const current = currentTicket();
        if (!current || !liveTicket(current)) {
          throw new Error('Ticket ended');
        }
        // info 已订阅则视为成功（幂等），但仍回报是否新增
        const existing = registry.followsOf(ticketId).some((sub) => sub.threadKey === thread);
        if (!existing) {
          guard(() => followForContext(registry, ticketId, thread, Date.now()));
        }
        host.requestPass();
        return { followed: !existing, thread, reason };
      },
    },
    {
      name: 'orchestrator_thread_unrelated',
      description:
        'Stop following an attached thread that is not about this ticket, as the work section says; its own threads cannot be dropped.',
      schema: threadSchema,
      async execute(input: unknown): Promise<unknown> {
        const { thread, reason } = input as { thread: string; reason: string };
        const current = currentTicket();
        if (!current || !liveTicket(current)) {
          throw new Error('Ticket ended');
        }
        guard(() => markUnrelated(registry, ticketId, thread));
        host.requestPass();
        return { removed: true, thread, reason };
      },
    },
  ];
}

/**
 * 把某 Trigger 重新排队等待评估。
 * @param host 装配依赖
 * @param threadKey Thread 键
 * @param triggerId Trigger id
 */
function queueTriggerForEval(host: ExecutorToolsHost, threadKey: string, triggerId: string): void {
  const state = host.domain.getThreadEvalState(threadKey) ?? {
    threadKey,
    pending: [],
    expired: 0,
  };
  if (state.pending.includes(triggerId)) {
    return;
  }
  host.domain.upsertThreadEvalState({
    threadKey,
    pending: [...state.pending, triggerId],
    expired: state.expired,
    lastAt: new Date().toISOString(),
  });
}

/** 再导出：最新派工（供报告状态展示） */
export { latestAssignment };
