// info 通知与中继：领域事实 → 主会话消息的构造与合并
// info 状态型通知同键覆盖（只关心最终状态）；事件型用唯一键（每次都是独立事实，不能丢）
// info relay 唤醒主会话；notice 注入但不唤醒（省掉无意义的模型调用）

import { randomUUID } from 'node:crypto';
import type { Ticket, TicketOutcome } from './ticketCore';
import type { WorkerReport } from './assignmentsPart';

/** 通知三元组：[合并键, 结构化值, 可读摘要] */
export type Notice = readonly [name: string, value: Record<string, unknown>, summary: string];

/** 通知注入方式 */
export type NoticeChannel = 'relay' | 'notice';

/** 一条待投递的主会话消息 */
export interface MainSessionMessage {
  /** 合并键（relay 用唯一键，notice 用固定键） */
  id: string;
  /** 投递方式 */
  channel: NoticeChannel;
  /** 正文 */
  text: string;
}

/** 工单摘要（剥离与 relay 重复的 preview） */
function brief(ticket: Ticket): Record<string, unknown> {
  return {
    id: ticket.id,
    title: ticket.title,
    created_at: ticket.createdAt,
    updated_at: ticket.updatedAt,
    ...(ticket.ended ? { ended: ticket.ended } : {}),
  };
}

/**
 * 状态型通知：提示词保存（同键覆盖，只关心最新版本）。
 * @param revision 新修订号
 * @returns 通知
 */
export const promptsNotice = (revision: number): Notice => [
  'prompts',
  { revision },
  `Prompt configuration saved (revision ${revision})`,
];

/**
 * 状态型通知：设置块保存（按块覆盖）。
 * @param block 设置块
 * @param revision 新修订号
 * @param changed 变更路径列表
 * @returns 通知
 */
export const settingsNotice = (block: string, revision: number, changed: string[]): Notice => [
  `settings:${block}`,
  { block, revision, changed },
  changed.length
    ? `Settings ${block} saved (revision ${revision}); changed: ${changed.join(', ')}`
    : `Settings ${block} saved (revision ${revision})`,
];

/**
 * 状态型通知：订阅被移除（按 Thread 覆盖）。
 * @param threadKey Thread 键
 * @param ticketId 工单 id
 * @returns 通知
 */
export const subscriptionNotice = (threadKey: string, ticketId: string): Notice => [
  `subscription:${threadKey}`,
  { thread: threadKey, ticket: ticketId },
  `Subscription on ${threadKey} removed for ticket ${ticketId}`,
];

/**
 * 事件型通知：唯一键，每次独立投递。
 * @param value 结构化值
 * @param summary 可读摘要
 * @returns 通知
 */
export const receiptNotice = (value: Record<string, unknown>, summary: string): Notice => [
  `receipt:${randomUUID()}`,
  value,
  summary,
];

/**
 * 工单结束的通知。
 * @param ticket 工单（结束后的快照，可为 undefined）
 * @param ticketId 工单 id
 * @param outcome 结束去向
 * @param reason 结束原因
 * @returns 通知
 */
export function ticketEndedNotice(
  ticket: Ticket | undefined,
  ticketId: string,
  outcome: TicketOutcome,
  reason: string,
): Notice {
  return receiptNotice(
    ticket
      ? { ticket_ended: brief(ticket) }
      : { ticket_ended: ticketId, outcome, reason },
    `Ticket ${ticketId} ended (${reason})`,
  );
}

/**
 * Trigger 重新排队的通知。
 * @param triggerId Trigger id
 * @param threadKey Thread 键
 * @param reason 原因
 * @returns 通知
 */
export function triggerRequeuedNotice(triggerId: string, threadKey: string, reason: string): Notice {
  return receiptNotice(
    { trigger_requeued: triggerId, thread: threadKey },
    `Trigger ${triggerId} on ${threadKey} queued for a fresh assessment (${reason})`,
  );
}

/**
 * 计算两个设置快照的变更路径（递归到叶子，最多 20 条）。
 * @param before 旧值
 * @param after 新值
 * @param path 当前路径前缀
 * @returns 变更路径列表
 */
export function changedPaths(before: unknown, after: unknown, path = ''): string[] {
  if (JSON.stringify(before) === JSON.stringify(after)) {
    return [];
  }
  const bothObjects =
    before !== null && after !== null && typeof before === 'object' && typeof after === 'object';
  if (!bothObjects) {
    return [path];
  }
  const left = before as Record<string, unknown>;
  const right = after as Record<string, unknown>;
  const keys = [...new Set([...Object.keys(left), ...Object.keys(right)])];
  return keys
    .flatMap((key) =>
      changedPaths(left[key], right[key], path ? `${path}.${key}` : key),
    )
    .slice(0, 20);
}

/**
 * worker 报告 → 主会话消息。
 * info 提问立即转发；普通进展留在工单上不转发；其余报告转发
 * @param ticket 工单（报告后的快照）
 * @param report worker 报告
 * @returns 消息；progress 返回 undefined（不外发）
 */
export function reportRelay(
  ticket: Ticket,
  report: WorkerReport,
): MainSessionMessage | undefined {
  const ticketId = ticket.id;
  if (report.state === 'progress') {
    return undefined;
  }
  // info 提问是阻塞点：必须立即让主会话知道
  const question = ticket.attention?.question ?? report.question;
  if (question && report.state !== 'ready') {
    return {
      id: `relay:${ticketId}:attention:${randomUUID()}`,
      channel: 'relay',
      text: `Ticket ${ticketId} asks a person: ${question}\nWorker summary: ${report.summary}`,
    };
  }
  return {
    id: `relay:${ticketId}:${report.state}:${randomUUID()}`,
    channel: 'relay',
    text: `Ticket ${ticketId} reported ${report.state}: ${report.summary}`,
  };
}

/**
 * 人的跟进 → 主会话消息（唤醒）。
 * @param ticketId 工单 id
 * @param threadKey Thread 键
 * @param preview 消息预览
 * @returns 消息
 */
export function followupRelay(ticketId: string, threadKey: string, preview: string): MainSessionMessage {
  return {
    id: `relay:${ticketId}:followup:${randomUUID()}`,
    channel: 'relay',
    text: `A person sent a follow-up on ${threadKey} for ticket ${ticketId}: ${preview}`,
  };
}

/**
 * 结果就绪 → 主会话消息（唤醒）。
 * @param ticketId 工单 id
 * @param summary 结果摘要
 * @returns 消息
 */
export function resultRelay(ticketId: string, summary: string): MainSessionMessage {
  return {
    id: `relay:${ticketId}:result:${randomUUID()}`,
    channel: 'relay',
    text: `Ticket ${ticketId} is ready: ${summary}`,
  };
}

/**
 * 通知 → 主会话消息（不唤醒）。
 * @param notice 通知
 * @returns 消息
 */
export function noticeMessage(notice: Notice): MainSessionMessage {
  const [name, , summary] = notice;
  return { id: `notice:${name}`, channel: 'notice', text: summary };
}
