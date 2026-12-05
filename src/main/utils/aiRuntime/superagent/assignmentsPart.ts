// info Assignments part：Executor 与 worker 的报告事实写入（派工开始/输入送达/轮次结束/报告）
// info 只写派工与工单自身字段；跨聚合动作（结束工单、撤回提问）委托给其他 part
// info 全同步、无 I/O；事务由调用方包裹

import { keyOf } from './idsCore';
import {
  latestAssignment,
  liveTicket,
  type ReportState,
  type Ticket,
} from './ticketCore';
import type { SuperAgentDomainStore } from './domainStore';
import type { ReplyPort } from './replyCore';
import { endTicket } from './ticketEngine';
import { SA_USER_ERRORS, type SaUserErrorCode } from '../../../../shared/ide/superagent/codes';

/** 取工单当前运行中的派工 */
const runningOf = (ticket: Ticket) => ticket.assignments.find((item) => item.state === 'running');

/** 报告拒绝（码与共享契约一致） */
export class ReportRefusal extends Error {
  constructor(readonly code: SaUserErrorCode) {
    super(SA_USER_ERRORS[code][1]);
    this.name = 'ReportRefusal';
  }
}

/** worker 报告 */
export interface WorkerReport {
  /** 报告状态 */
  state: ReportState;
  /** 摘要 */
  summary: string;
  /** 对人员工提出的问题：字符串提问，null 清除，undefined 保持现状 */
  question?: string | null;
  /** 提出该问题的人消息 id（把提问路由回它所在的会话） */
  askedBy?: string;
  /** 本次报告回答的人的问题 id */
  answers?: string;
}

/** Assignments part 依赖 */
export interface AssignmentsDeps {
  /** 领域存储 */
  store: SuperAgentDomainStore;
  /** 回复端口 */
  replies: ReplyPort;
  /** 当前时刻 */
  now(): string;
  /** 判断某 Trigger 是否属于该工单（人发 + 已投递到工单） */
  reaches(ticket: Ticket, triggerId: string): boolean;
  /** 判断某 Trigger 是否人发 */
  isHumanTrigger(triggerId: string): boolean;
  /**
   * 领域事件外发（可选）。
   * info 报告是各执行路径的共用写入口（engine 门面 / executor 工具 / 执行器失败兜底都走这里），
   * info 事件在 part 内发出才能覆盖全部报告路径；缺省时不外发
   */
  emit?: (input: { kind: 'ticket-updated' | 'ticket-ended'; subject: string; payload?: Record<string, unknown> }) => void;
}

/** Assignments part */
export interface AssignmentsPart {
  /** 标记派工开始 */
  started(ticketId: string, assignmentId: string): void;
  /** 标记输入已送达（清掉投递失败） */
  delivered(ticketId: string, assignmentId: string, inputIds: readonly string[]): void;
  /** 记录一轮结束 */
  turnEnded(ticketId: string, assignmentId: string): void;
  /** 记录投递失败 */
  deliveryFailed(ticketId: string, assignmentId: string, error: string): void;
  /** 记录 worker 报告 */
  report(ticketId: string, report: WorkerReport): Ticket;
  /** 记录工单跟随的 Thread */
  follow(ticketId: string, thread: string, own: boolean): void;
  /** 记录 Thread 关闭并按需结束工单 */
  threadClosed(thread: string, outcome: 'merged' | 'closed'): void;
}

/**
 * 创建 Assignments part。
 * @param deps 依赖
 * @returns part
 */
export function createAssignmentsPart(deps: AssignmentsDeps): AssignmentsPart {
  const { store, replies, now } = deps;

  /** 取「开启中的工单且该派工正在运行」 */
  const running = (ticketId: string, assignmentId: string): Ticket | undefined => {
    const ticket = store.getTicket(ticketId);
    if (!ticket || !liveTicket(ticket)) {
      return undefined;
    }
    return runningOf(ticket)?.id === assignmentId ? ticket : undefined;
  };

  return {
    started(ticketId: string, assignmentId: string): void {
      const ticket = store.getTicket(ticketId);
      const assignment = ticket?.assignments.find((item) => item.id === assignmentId);
      if (!ticket || !assignment || assignment.state === 'ended') {
        return;
      }
      assignment.state = 'running';
      assignment.startedAt ??= now();
      ticket.updatedAt = now();
      store.upsertTicket(ticket);
    },

    delivered(ticketId: string, assignmentId: string, inputIds: readonly string[]): void {
      const ticket = running(ticketId, assignmentId);
      if (!ticket) {
        return;
      }
      ticket.undelivered = ticket.undelivered.filter((id) => !inputIds.includes(id));
      ticket.updatedAt = now();
      const current = runningOf(ticket);
      if (current) {
        current.deliveredAt = ticket.updatedAt;
        current.deliveredTo = assignmentId;
      }
      for (const input of ticket.inputs) {
        if (input.kind === 'trigger' && inputIds.includes(input.id)) {
          input.readAt ??= null;
        }
      }
      // info 送达成功即清掉上次投递失败标记
      delete ticket.delivery;
      store.upsertTicket(ticket);
    },

    turnEnded(ticketId: string, assignmentId: string): void {
      const ticket = running(ticketId, assignmentId);
      if (!ticket) {
        return;
      }
      const current = runningOf(ticket);
      if (current) {
        current.idleAt = now();
      }
      store.upsertTicket(ticket);
    },

    deliveryFailed(ticketId: string, assignmentId: string, error: string): void {
      const ticket = running(ticketId, assignmentId);
      if (!ticket) {
        return;
      }
      ticket.delivery = { error: error.slice(0, 300), at: now() };
      store.upsertTicket(ticket);
    },

    report(ticketId: string, report: WorkerReport): Ticket {
      const ticket = store.getTicket(ticketId);
      if (!ticket) {
        throw new ReportRefusal('unknownTicket');
      }
      if (!liveTicket(ticket)) {
        throw new ReportRefusal('ticketEnded');
      }
      // info 提问不能与「结果就绪」或「回答」同时出现
      if (report.question && (report.state === 'ready' || report.answers)) {
        throw new ReportRefusal('questionWithResult');
      }
      if (report.askedBy && !report.question) {
        throw new ReportRefusal('askerWithoutQuestion');
      }
      if (report.askedBy && (!deps.isHumanTrigger(report.askedBy) || !deps.reaches(ticket, report.askedBy))) {
        throw new ReportRefusal('notAsker');
      }
      if (report.answers && (!deps.isHumanTrigger(report.answers) || !deps.reaches(ticket, report.answers))) {
        throw new ReportRefusal('notAnswerable');
      }
      const assignment = runningOf(ticket) ?? latestAssignment(ticket);
      if (!assignment) {
        throw new ReportRefusal('unknownAssignment');
      }
      if (assignment.state === 'ended') {
        throw new ReportRefusal('assignmentEnded');
      }

      const at = now();
      const previous = ticket.attention;
      /** 构造一条提问 */
      const ask = (question: string) => ({
        id: keyOf('attention', ticketId, question, at),
        question,
        ...(report.askedBy ? { triggerId: report.askedBy } : {}),
      });
      const asked = report.question && report.question !== previous?.question ? ask(report.question) : previous;
      const attention = report.question === null || report.state === 'ready' ? undefined : asked;
      if (attention) {
        ticket.attention = attention;
      } else {
        delete ticket.attention;
      }
      // info 被替换或清除的提问，撤回它尚未发出的那条回复
      if (previous && previous.id !== attention?.id) {
        replies.withdraw(keyOf('attention-reply', previous.id));
      }

      assignment.report = { state: report.state, summary: report.summary, at };
      // info 本次报告回答过的人消息记为已答，主会话据此可发答复而非重复提问
      if (report.answers) {
        const answers = new Set(ticket.answered ?? []);
        answers.add(report.answers);
        ticket.answered = [...answers];
      }
      ticket.updatedAt = at;
      store.upsertTicket(ticket);

      // info ready：无跟随 Thread 直接完成；有跟随 Thread 时保持开启，等它们全部关闭后由关闭事件定 merged/closed
      // info dropped 在任何情形下都直接结束
      if (report.state === 'ready') {
        if (!ticket.follows?.length) {
          endTicket(store, ticket, { by: 'executor', outcome: 'completed', now: at });
        }
      } else if (report.state === 'dropped') {
        endTicket(store, ticket, { by: 'executor', outcome: 'dropped', now: at });
      }
      const latest = store.getTicket(ticketId) ?? ticket;
      // info 报告改变工单阶段：事件外发让界面无需轮询（提问随载荷外发，澄清卡据此渲染）
      deps.emit?.({
        kind: latest.ended ? 'ticket-ended' : 'ticket-updated',
        subject: ticketId,
        payload: {
          state: report.state,
          summary: report.summary.slice(0, 200),
          ...(report.question ? { question: report.question } : {}),
          ...(latest.ended ? { outcome: latest.ended.outcome } : {}),
        },
      });
      return latest;
    },

    /**
     * 记录工单跟随的 Thread（幂等；own 一旦为真保持为真）。
     * @param ticketId 工单 id
     * @param thread 线程键
     * @param own 是否工单自己开出
     */
    follow(ticketId: string, thread: string, own: boolean): void {
      const ticket = store.getTicket(ticketId);
      if (!ticket || !liveTicket(ticket)) {
        return;
      }
      const follows = [...(ticket.follows ?? [])];
      const index = follows.findIndex((item) => item.thread === thread);
      if (index >= 0) {
        const existing = follows[index];
        // info 重新跟随会重新打开此前关闭的 Thread；own 一旦确立不再回退
        follows[index] = { thread, own: existing.own || own };
      } else {
        follows.push({ thread, own });
      }
      store.upsertTicket({ ...ticket, follows, updatedAt: now() });
    },

    /**
     * 记录某 Thread 已关闭，并在工单跟随的 Thread 全部关闭时结束工单。
     * info 结局取最近一次关闭的去向：merged / closed
     * @param thread 线程键
     * @param outcome 关闭去向
     */
    threadClosed(thread: string, outcome: 'merged' | 'closed'): void {
      const at = now();
      for (const ticket of store.listOpenTickets()) {
        const follows = ticket.follows ?? [];
        const index = follows.findIndex((item) => item.thread === thread && !item.closed);
        if (index < 0) {
          continue;
        }
        const next = [...follows];
        next[index] = { ...next[index], closed: { at, outcome } };
        store.upsertTicket({ ...ticket, follows: next, updatedAt: at });
        // info 自有 Thread 全部关闭即算完成；未开出任何自有 Thread 时要求全部跟随都关闭
        const updated = store.getTicket(ticket.id);
        if (!updated) {
          continue;
        }
        const done = followsDone(updated);
        if (done) {
          endTicket(store, updated, { by: 'executor', outcome: done.outcome, now: done.at });
        }
      }
    },
  };
}

/**
 * 工单是否已与其跟随的 Thread 全部了结。
 * info 有自有 Thread 时只看自有；一个都没开出时要求全部跟随都关闭
 * @param ticket 工单
 * @returns 最近一次关闭记录；未了结返回 undefined
 */
export function followsDone(ticket: Ticket): { at: string; outcome: 'merged' | 'closed' } | undefined {
  const follows = ticket.follows ?? [];
  if (!follows.length) {
    return undefined;
  }
  const own = follows.filter((item) => item.own);
  const counted = own.length ? own : follows;
  if (counted.some((item) => !item.closed)) {
    return undefined;
  }
  return counted
    .map((item) => item.closed as { at: string; outcome: 'merged' | 'closed' })
    .sort((a, b) => a.at.localeCompare(b.at))
    .at(-1);
}
