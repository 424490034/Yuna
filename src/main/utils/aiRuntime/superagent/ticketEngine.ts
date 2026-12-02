// info 工单生命周期写入：accept 原子事务（建单 + 授权 + 首个派工 + 订阅 + 确认回复入队）、恢复、重试、stop
// info Engine 的一部分：同步执行，事务由调用方包裹

import { keyOf } from './idsCore';
import { canRetry, latestAssignment, type Assignment, type Ticket } from './ticketCore';
import type { Evaluation } from './evalCore';
import type { SuperAgentDomainStore } from './domainStore';
import type { SubscriptionRegistry } from './subscriptionRegistry';
import type { SaReason } from '../../../../shared/ide/superagent/codes';

/** accept 入参 */
export interface AcceptInput {
  /** 来源评估（已通过 assessment） */
  evaluation: Evaluation;
  /** 工单标题 */
  title: string;
  /** 工作范围 */
  scope: string;
  /** 确认语（发给用户的回执） */
  acknowledgement?: string;
  /** 命中的规则 id */
  rules: string[];
  /** 来源 Thread（发起工单的 Thread，建自有订阅） */
  threadKey: string;
  /** 当前策略版本 */
  policyVersion: string;
  /** 当前时刻 */
  now: string;
}

/** accept 结果 */
export interface AcceptResult {
  /** 新建工单 */
  ticket: Ticket;
  /** 首个派工 */
  assignment: Assignment;
}

/**
 * 创建工单（含授权、首个派工、自有订阅与来源记录）。
 * info 事务性由调用方保证：任一步失败必须整体回滚。
 * @param store 领域存储
 * @param registry 订阅注册表
 * @param input 入参
 * @returns 新工单与首个派工
 */
export function createTicket(
  store: SuperAgentDomainStore,
  registry: SubscriptionRegistry,
  input: AcceptInput,
): AcceptResult {
  const { evaluation, title, scope, rules, threadKey, policyVersion, now } = input;

  const ticketId = keyOf('ticket', evaluation.id, title, now);
  const assignment: Assignment = {
    id: keyOf('assignment', ticketId, '1', now),
    state: 'pending',
    createdAt: now,
  };
  const ticket: Ticket = {
    id: ticketId,
    title,
    decisionId: keyOf('decision', evaluation.id, 'accept', now),
    mandate: {
      strength: evaluation.strength,
      policyVersion,
      // info 依据里记录命中的规则，供面板解释「为什么接了这单」与恢复前重校验
      basis: { ...(evaluation.basis as unknown as Record<string, unknown>), rules },
      actor: evaluation.actor,
      scope,
    },
    assignments: [assignment],
    inputs: [],
    undelivered: [],
    origin: { triggerId: evaluation.primaryTriggerId ?? evaluation.triggerIds[0] ?? '', triggerIds: evaluation.triggerIds },
    createdAt: now,
    updatedAt: now,
  };

  store.upsertTicket(ticket);
  // info 工单跟随发起它的 Thread（自有订阅，可恢复、可决策跟进）
  registry.follow({ threadKey, ticketId, own: true, at: Date.parse(now) });
  return { ticket, assignment };
}

/**
 * 向工单追加一条 Trigger 输入。
 * @param store 领域存储
 * @param ticket 工单
 * @param triggerId Trigger id
 * @param at 时刻
 * @param contextOnly 是否仅上下文
 * @returns 更新后的工单
 */
export function addTicketInput(
  store: SuperAgentDomainStore,
  ticket: Ticket,
  triggerId: string,
  at: string,
  contextOnly: boolean,
): Ticket {
  const inputId = keyOf('input', ticket.id, triggerId);
  // info 同一 Trigger 只投递一次
  if (ticket.inputs.some((item) => item.kind === 'trigger' && item.triggerId === triggerId)) {
    return ticket;
  }
  const updated: Ticket = {
    ...ticket,
    inputs: [
      ...ticket.inputs,
      {
        id: inputId,
        kind: 'trigger',
        triggerId,
        at,
        ...(contextOnly ? { context: true as const } : {}),
      },
    ],
    undelivered: [...ticket.undelivered, inputId],
    updatedAt: at,
  };
  store.upsertTicket(updated);
  return updated;
}

/**
 * 重试工单：仅可重试的工单允许，新增一个 pending 派工。
 * @param store 领域存储
 * @param ticket 工单
 * @param now 当前时刻
 * @returns 新派工；不可重试返回 undefined
 */
export function retryTicket(store: SuperAgentDomainStore, ticket: Ticket, now: string): Assignment | undefined {
  if (!canRetry(ticket)) {
    return undefined;
  }
  const assignment: Assignment = {
    id: keyOf('assignment', ticket.id, String(ticket.assignments.length + 1), now),
    state: 'pending',
    createdAt: now,
  };
  // info 重试新一轮派工会清除上次投递失败
  const updated: Ticket = {
    ...ticket,
    assignments: [...ticket.assignments, assignment],
    updatedAt: now,
  };
  delete updated.delivery;
  store.upsertTicket(updated);
  return assignment;
}

/**
 * 结束工单。
 * @param store 领域存储
 * @param ticket 工单
 * @param by 结束人
 * @param outcome 去向
 * @param reason 原因（人 stop 时给）
 * @param now 当前时刻
 * @returns 更新后的工单；已结束返回 undefined
 */
export function endTicket(
  store: SuperAgentDomainStore,
  ticket: Ticket,
  input: {
    by: 'executor' | 'human';
    outcome: 'completed' | 'merged' | 'closed' | 'dropped' | 'stopped';
    reason?: string;
    now: string;
  },
): Ticket | undefined {
  if (ticket.ended) {
    return undefined;
  }
  // info 结束即收尾：在跑的派工必须置 ended，否则它会永远停在 running，
  // info 与 report.state=ready + ended 并存，任何按 assignment.state 读的一方都会误判；
  // info 未投递输入也要清空——工单已结束，这些输入不会再被任何 worker 取走，
  // info 留着只会让面板永久显示「未投递 N」的错误提示
  const assignments = ticket.assignments.map((item) =>
    item.state === 'ended'
      ? item
      : {
          ...item,
          state: 'ended' as const,
          endedAt: input.now,
          endedReason: `Ticket ${input.outcome}`,
        },
  );
  const updated: Ticket = {
    ...ticket,
    assignments,
    undelivered: [],
    ended: {
      at: input.now,
      by: input.by,
      outcome: input.outcome,
      ...(input.reason ? { reason: input.reason } : {}),
    },
    updatedAt: input.now,
  };
  // info 结束的工单不再等人，attention 与投递失败标记一并清除
  delete updated.attention;
  delete updated.delivery;
  store.upsertTicket(updated);
  return updated;
}

/**
 * 恢复已结束工单（人在其 Thread 上发消息时，原地恢复同一授权）。
 * info 恢复三条件由 intake 保证（人发 + 非被人 stop + 非 context-only）。
 * @param store 领域存储
 * @param ticket 工单
 * @param now 当前时刻
 * @returns 恢复后的工单；被人 stop 或未结束时返回 undefined
 */
export function resumeTicket(store: SuperAgentDomainStore, ticket: Ticket, now: string): Ticket | undefined {
  if (!ticket.ended || ticket.ended.by === 'human') {
    return undefined;
  }
  const updated: Ticket = {
    ...ticket,
    assignments: [
      ...ticket.assignments,
      {
        id: keyOf('assignment', ticket.id, String(ticket.assignments.length + 1), now),
        state: 'pending',
        createdAt: now,
      },
    ],
    updatedAt: now,
  };
  delete updated.ended;
  store.upsertTicket(updated);
  return updated;
}

/** stop 工单结果 */
export interface StopResult {
  /** 是否成功停止 */
  stopped: boolean;
  /** 停止原因码（失败时） */
  reason?: SaReason;
}

/**
 * 人 stop 工单（撤回授权）。
 * @param store 领域存储
 * @param ticketId 工单 id
 * @param ticket 工单（调用方已查出）
 * @param now 当前时刻
 * @returns 停止结果
 */
export function stopTicket(
  store: SuperAgentDomainStore,
  ticket: Ticket | undefined,
  now: string,
): StopResult {
  if (!ticket) {
    return { stopped: false, reason: { code: 'stopUnknown' } };
  }
  if (ticket.ended) {
    return { stopped: false, reason: { code: 'stopUnknown' } };
  }
  endTicket(store, ticket, { by: 'human', outcome: 'stopped', reason: 'Human asked to stop', now });
  return { stopped: true };
}

/**
 * 取工单当前的运行中派工。
 * @param ticket 工单
 * @returns 运行中派工
 */
export const runningAssignment = (ticket: Ticket): Assignment | undefined =>
  ticket.assignments.find((assignment) => assignment.state === 'running');

/**
 * 取工单最新派工的报告状态。
 * @param ticket 工单
 * @returns 报告状态
 */
export const latestReportState = (ticket: Ticket): Assignment['report'] => latestAssignment(ticket)?.report;
