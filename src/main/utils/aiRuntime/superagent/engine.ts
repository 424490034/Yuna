// info Super-agent Engine：领域状态唯一写入者，全同步、无 I/O、无模型调用
// info 五个 part 各管一摊，跨聚合命令由本层统一编排；派发等副作用只入队不执行
// info 角色接口按用途收窄，避免一角越界调用另一角的方法

import type { SuperAgentDomainStore } from './domainStore';
import type { SubscriptionRegistry } from './subscriptionRegistry';
import type { SuperAgentStore, TriggerRecord } from './storeCore';
import { createReplyPort, type ReplyPort, type ReplyQueued, type ReplyRequest } from './replyCore';
import { createAssignmentsPart, type AssignmentsPart, type WorkerReport } from './assignmentsPart';
import {
  addTicketInput,
  createTicket,
  retryTicket,
  stopTicket,
  type AcceptInput,
} from './ticketEngine';
import { createEvaluation, queueForEval, recordDecision } from './evalEngine';
import type { Decision, Evaluation } from './evalCore';
import { canRetry, liveTicket, type Assignment, type Ticket } from './ticketCore';
import { type GateBasis, type GateSettings } from './gateCore';
import { assessmentOutcome, type Assessment, type AssessmentSettings } from './assessmentCore';
import { dropSubscriptions } from './subscriptionCore';
import { keyOf } from './idsCore';
import { readPolicyVersionOf } from './settingsStore';
import type { HeadlessEventKind } from './eventsCore';
import { SA_USER_ERRORS, type SaUserErrorCode } from '../../../../shared/ide/superagent/codes';

/** Engine 拒绝（码与共享契约一致，HTTP/工具层按码转文案） */
export class EngineRefusal extends Error {
  constructor(readonly code: SaUserErrorCode, detail?: string) {
    super(detail ? `${SA_USER_ERRORS[code][1]}: ${detail}` : SA_USER_ERRORS[code][1]);
    this.name = 'EngineRefusal';
  }
}

/** Engine 依赖 */
export interface EngineDeps {
  /** 基础存储（Trigger / 订阅 / 交回） */
  store: SuperAgentStore;
  /** 领域存储 */
  domain: SuperAgentDomainStore;
  /** 订阅注册表 */
  registry: SubscriptionRegistry;
  /** 策略配置（每轮读取，版本变化即时生效） */
  settings(): GateSettings & AssessmentSettings;
  /** 当前时刻 */
  now(): string;
  /** 回复端口（由运行时注入以共用一个实例；缺省时新建） */
  replies?: ReplyPort;
  /**
   * 派工启动回调（接单/重试/恢复后调用）。
   * info 缺省时不启动派工：工单会停在 queued，调用方须显式注入真实执行器
   */
  startAssignment?: (ticket: Ticket, assignmentId: string) => void;
  /** 停止 worker 回调（人 stop 工单时调用） */
  stopAssignment?: (ticket: Ticket, reason: string) => void;
  /** 入队一条 reply effect（回执写入后调用） */
  queueReply?: (receiptId: string) => void;
  /**
   * 领域事件外发（可选）。
   * info 事件先落库再分发，窗口是否打开都不影响投递；缺省时不外发
   */
  emit?: (input: { kind: HeadlessEventKind; subject: string; payload?: Record<string, unknown> }) => void;
}

/** 候选上下文（orchestrator_eval 的返回体） */
export interface CandidateContext {
  /** 该候选所属评估 id */
  evalId: string;
  /** 候选主体 */
  triggerId: string;
  /** 批次内其余 Trigger */
  batch: Array<{ triggerId: string; actor: string; human: boolean; preview: string; at: string }>;
  /** 主体内容 */
  trigger: { id: string; actor: string; human: boolean; preview: string; at: string; threadKey: string };
  /** 同 Thread 上已存在的工单 */
  tickets: Array<{ id: string; title: string; ended: boolean }>;
  /** 准入强度 */
  strength: Evaluation['strength'];
  /** 该评估起算时的策略版本 */
  policyVersion: string;
  /** 该 Thread 的历史 Trigger（旧到新） */
  thread: Array<{ id: string; actor: string; preview: string; at: string }>;
}

/** Engine 门面 */
export interface SuperAgentEngine {
  /** 回复端口 */
  readonly replies: ReplyPort;
  /** 指派 part */
  readonly assignments: AssignmentsPart;
  /** 取某 Trigger 的候选上下文 */
  candidate(triggerId: string): CandidateContext;
  /** 提交一次 assessment 结果 */
  decide(triggerId: string, assessment: Assessment, actor: { source: string; id: string }): Decision;
  /** 走高确定性路径接单（orchestrator_route 的 accept） */
  acceptExplicit(input: {
    triggerId: string;
    title: string;
    scope: string;
    worktreeName?: string;
    acknowledgement?: string;
    note?: string;
  }): Ticket;
  /** 重试工单 */
  retry(ticketId: string): Assignment;
  /** 停止工单 */
  stop(ticketId: string): void;
  /** 给工单一条事实（不授权） */
  note(ticketId: string, text: string): void;
  /** 向等待中的 worker 请求状态报告 */
  requestStatus(ticketId: string): boolean;
  /** 重新排队某 Trigger */
  requeue(triggerId: string): boolean;
  /** 解绑某 Thread 的全部订阅 */
  unsubscribe(threadKey: string): string[];
  /** 忽略一条不可用判定 */
  dismissDecision(decisionId: string): void;
  /** 发言 */
  reply(request: ReplyRequest): ReplyQueued;
  /** 记录 worker 报告 */
  report(ticketId: string, report: WorkerReport): Ticket;
  /** 取策略版本 */
  policyVersion(): string;
}

/** 工单状态请求文本（worker 收到后只报状态，不恢复实施） */
const STATUS_REQUEST =
  'Report the current ticket status with orchestrator_report. This is a status-only request: do not resume implementation or perform external actions.';

/**
 * 构造判定终结后的 Trigger 终态回写（评估中 → 已扇出）。
 * info 判定落库即批次消费完毕：基础存储的处置标记必须跟进，否则永远停在 evaluating
 * @param store 基础存储
 * @returns 终态回写回调
 */
function disposeTriggersOf(store: SuperAgentStore): (triggerIds: readonly string[]) => void {
  return (triggerIds) => {
    for (const triggerId of triggerIds) {
      store.markDisposition(triggerId, 'fanned-out');
    }
  };
}

/**
 * 创建 Engine。
 * @param deps 依赖
 * @returns Engine 门面
 */
export function createEngine(deps: EngineDeps): SuperAgentEngine {
  const { store, domain, registry, now } = deps;
  const replies = deps.replies ?? createReplyPort(domain);
  /** 判定终结后的 Trigger 终态回写 */
  const disposeTriggers = disposeTriggersOf(store);

  /** 判断某 Trigger 是否人发 */
  const isHumanTrigger = (triggerId: string): boolean => store.getTrigger(triggerId)?.human === true;

  /** 判断某 Trigger 是否作为输入到达过某工单 */
  const reaches = (ticket: Ticket, triggerId: string): boolean =>
    ticket.inputs.some((input) => input.kind === 'trigger' && input.triggerId === triggerId);

  const assignments = createAssignmentsPart({
    store: domain,
    replies,
    now,
    reaches,
    isHumanTrigger,
    // info 报告事件外发下沉到 part（覆盖 executor 工具等全部报告路径），engine 门面不再重复发出
    emit: deps.emit,
  });

  /** 找出包含某 Trigger 的活跃评估 */
  const evalOfTrigger = (triggerId: string): Evaluation | undefined =>
    domain.listEvals().find((evaluation) => evaluation.triggerIds.includes(triggerId));

  /** 取 Trigger 记录（不存在按契约拒绝） */
  const requireTrigger = (triggerId: string): TriggerRecord => {
    const trigger = store.getTrigger(triggerId);
    if (!trigger) {
      throw new EngineRefusal('unknownTrigger');
    }
    return trigger;
  };

  /** 接单落库并回执 */
  const acceptOf = (evaluation: Evaluation, input: AcceptInput): Ticket => {
    /** 新工单与首个派工 */
    const created = createTicket(domain, registry, input);
    // info 工单必须带上承载原始请求的触发输入：否则 worker 拿不到要做什么，只能报 blocked
    const withInputs = evaluation.triggerIds.reduce(
      (ticket, triggerId) => addTicketInput(domain, ticket, triggerId, evaluation.startedAt, false),
      created.ticket,
    );
    const { ticket, assignment } = { ticket: withInputs, assignment: created.assignment };
    // info 接单自带确认回复：只入队，发送由 effect 层承接
    if (input.acknowledgement) {
      replies.send({
        purpose: 'acknowledgement',
        text: input.acknowledgement,
        ticketId: ticket.id,
        triggerId: input.evaluation.primaryTriggerId ?? input.evaluation.triggerIds[0],
        conversation: input.threadKey,
      });
    }
    // info 派工必须真正启动：否则工单永远停在 queued，派工→执行→报告链条第一步就断
    deps.startAssignment?.(ticket, assignment.id);
    // info 建单是领域事实：先落事件，界面开不开都能补齐
    deps.emit?.({
      kind: 'ticket-created',
      subject: ticket.id,
      payload: { title: ticket.title, strength: ticket.mandate.strength },
    });
    return ticket;
  };

  return {
    replies,
    assignments,

    candidate(triggerId: string): CandidateContext {
      const evaluation = evalOfTrigger(triggerId);
      if (!evaluation) {
        throw new EngineRefusal('evalFinished', 'No assessment is in progress for this trigger');
      }
      const trigger = requireTrigger(triggerId);
      const others = evaluation.triggerIds.filter((id) => id !== triggerId);
      const threadTriggers = store.listTriggersByThread(trigger.threadKey).slice().reverse();
      const subscribers = registry.subscribersOf(trigger.threadKey);
      return {
        evalId: evaluation.id,
        triggerId,
        batch: others.flatMap((id) => {
          const item = store.getTrigger(id);
          return item
            ? [{ triggerId: id, actor: item.actor, human: item.human, preview: item.preview, at: item.at }]
            : [];
        }),
        trigger: {
          id: trigger.id,
          actor: trigger.actor,
          human: trigger.human,
          preview: trigger.preview,
          at: trigger.at,
          threadKey: trigger.threadKey,
        },
        tickets: subscribers.flatMap((sub) => {
          const ticket = domain.getTicket(sub.ticketId);
          return ticket ? [{ id: ticket.id, title: ticket.title, ended: Boolean(ticket.ended) }] : [];
        }),
        strength: evaluation.strength,
        policyVersion: evaluation.policyVersion,
        thread: threadTriggers.map((item) => ({
          id: item.id,
          actor: item.actor,
          preview: item.preview,
          at: item.at,
        })),
      };
    },

    decide(triggerId: string, assessment: Assessment, actor): Decision {
      const evaluation = evalOfTrigger(triggerId);
      if (!evaluation) {
        throw new EngineRefusal('evalFinished');
      }
      // info 显式请求走 route，不走 assessment（两条路径互斥）
      if (evaluation.strength === 'explicit') {
        throw new EngineRefusal('notExplicit');
      }
      const outcome = assessmentOutcome(assessment, deps.settings(), evaluation.strength);
      const at = now();
      if (outcome.kind !== 'accept') {
        const decision = recordDecision(domain, {
          evaluation,
          kind: outcome.kind,
          reason: outcome.reason ? [outcome.reason].flat() : [],
          audit: outcome.audit as unknown as Record<string, unknown>,
          dispose: disposeTriggers,
          now: at,
        });
        // info 判定是领域事实：先落事件，对话视图据此呈现决策卡（不静默）
        deps.emit?.({
          kind: 'decision-recorded',
          subject: decision.id,
          payload: { kind: decision.kind, triggerId, threadKey: evaluation.threadKey, reason: decision.reason },
        });
        return decision;
      }
      const ticket = acceptOf(evaluation, {
        evaluation,
        title: outcome.title ?? '',
        scope: outcome.scope ?? '',
        ...(outcome.acknowledgement ? { acknowledgement: outcome.acknowledgement } : {}),
        rules: outcome.rules ?? [],
        threadKey: evaluation.threadKey,
        policyVersion: readPolicyVersionOf(domain),
        now: at,
      });
      const decision = recordDecision(domain, {
        evaluation,
        kind: 'accept',
        reason: outcome.reason ? [outcome.reason].flat() : [],
        ticketId: ticket.id,
        audit: { ...(outcome.audit as unknown as Record<string, unknown>), actor: `${actor.source}:${actor.id}` },
        dispose: disposeTriggers,
        now: at,
      });
      // info 判定是领域事实：事件载荷带工单与范围（决策卡据此展示开工单与目标工作区）
      deps.emit?.({
        kind: 'decision-recorded',
        subject: decision.id,
        payload: {
          kind: 'accept',
          ticketId: ticket.id,
          triggerId,
          threadKey: evaluation.threadKey,
          title: ticket.title,
          scope: ticket.mandate.scope,
          reason: decision.reason,
        },
      });
      return decision;
    },

    acceptExplicit(input): Ticket {
      const evaluation = evalOfTrigger(input.triggerId);
      if (!evaluation) {
        throw new EngineRefusal('evalFinished');
      }
      // info 只有显式强度的候选才能走确定性接单
      if (evaluation.strength !== 'explicit') {
        throw new EngineRefusal('notExplicit');
      }
      const at = now();
      const ticket = acceptOf(evaluation, {
        evaluation,
        title: input.title,
        scope: input.scope,
        ...(input.acknowledgement ? { acknowledgement: input.acknowledgement } : {}),
        rules: rulesMatched(),
        threadKey: evaluation.threadKey,
        policyVersion: readPolicyVersionOf(domain),
        now: at,
      });
      const decision = recordDecision(domain, {
        evaluation,
        kind: 'accept',
        reason: [{ code: 'explicitRouted' }],
        ticketId: ticket.id,
        dispose: disposeTriggers,
        now: at,
      });
      // info 判定是领域事实：事件载荷带工单与范围（决策卡据此展示开工单与目标工作区）
      deps.emit?.({
        kind: 'decision-recorded',
        subject: decision.id,
        payload: {
          kind: 'accept',
          ticketId: ticket.id,
          triggerId: input.triggerId,
          threadKey: evaluation.threadKey,
          title: ticket.title,
          scope: ticket.mandate.scope,
          reason: decision.reason,
        },
      });
      if (input.note) {
        addTicketInput(domain, ticket, input.triggerId, at, false);
      }
      return ticket;
    },

    retry(ticketId: string): Assignment {
      const ticket = domain.getTicket(ticketId);
      if (!ticket) {
        throw new EngineRefusal('unknownTicket');
      }
      if (!canRetry(ticket)) {
        throw new EngineRefusal('notRetryable');
      }
      const assignment = retryTicket(domain, ticket, now());
      if (!assignment) {
        throw new EngineRefusal('notRetryable');
      }
      // info 重试后的新派工同样必须真正启动
      const updated = domain.getTicket(ticketId);
      if (updated) {
        deps.startAssignment?.(updated, assignment.id);
      }
      return assignment;
    },

    stop(ticketId: string): void {
      const ticket = domain.getTicket(ticketId);
      if (!ticket) {
        throw new EngineRefusal('unknownTicket');
      }
      const result = stopTicket(domain, ticket, now());
      if (!result.stopped) {
        throw new EngineRefusal('ticketEnded');
      }
      // info 人 stop 后要停掉 worker，否则它可能继续在后台改文件
      deps.stopAssignment?.(ticket, 'Human asked to stop');
      deps.emit?.({ kind: 'ticket-ended', subject: ticketId, payload: { by: 'human', outcome: 'stopped' } });
    },

    note(ticketId: string, text: string): void {
      const ticket = domain.getTicket(ticketId);
      if (!ticket) {
        throw new EngineRefusal('unknownTicket');
      }
      if (!liveTicket(ticket)) {
        throw new EngineRefusal('ticketEnded');
      }
      const at = now();
      const updated: Ticket = {
        ...ticket,
        inputs: [
          ...ticket.inputs,
          { id: keyOf('input', ticketId, 'note', at, text), kind: 'note', text, at },
        ],
        undelivered: [...ticket.undelivered, keyOf('input', ticketId, 'note', at, text)],
        updatedAt: at,
      };
      domain.upsertTicket(updated);
    },

    requestStatus(ticketId: string): boolean {
      const ticket = domain.getTicket(ticketId);
      if (!ticket) {
        throw new EngineRefusal('unknownTicket');
      }
      // info 只对「一轮结束且报 waiting」的 worker 发状态请求，其余不动
      const latest = ticket.assignments.at(-1);
      if (!liveTicket(ticket) || latest?.report?.state !== 'waiting') {
        return false;
      }
      const at = now();
      const id = `status:${ticketId}:${ticket.updatedAt}`;
      domain.upsertTicket({
        ...ticket,
        inputs: [...ticket.inputs, { id, kind: 'note', text: STATUS_REQUEST, at }],
        undelivered: [...ticket.undelivered, id],
        updatedAt: at,
      });
      return true;
    },

    requeue(triggerId: string): boolean {
      const trigger = requireTrigger(triggerId);
      // info 已被工单拥有的跟进由 worker 决定归属，主会话不能抢排队
      const owners = registry
        .subscribersOf(trigger.threadKey)
        .filter((sub) => !sub.context && domain.getTicket(sub.ticketId) && !domain.getTicket(sub.ticketId)?.ended);
      if (trigger.human && owners.length > 0) {
        throw new EngineRefusal(
          'workerDecides',
          owners.map((sub) => sub.ticketId).join(', '),
        );
      }
      queueForEval(domain, trigger.threadKey, [trigger.id], now());
      return true;
    },

    unsubscribe(threadKey: string): string[] {
      return dropSubscriptions(registry, threadKey);
    },

    dismissDecision(decisionId: string): void {
      const decision = domain
        .listDecisionsByKinds(['unavailable'], 500)
        .find((item) => item.id === decisionId);
      if (!decision) {
        throw new EngineRefusal('unknownProblem');
      }
      // info 只有「没判成」的判定可被人忽略；正常结论不在问题清单里
      if (decision.kind !== 'unavailable') {
        throw new EngineRefusal('notAdmissible', 'Only unavailable decisions can be dismissed');
      }
      if (!domain.dismissDecision(decisionId)) {
        throw new EngineRefusal('unknownProblem');
      }
    },

    reply(request: ReplyRequest): ReplyQueued {
      return replies.send(request);
    },

    report(ticketId: string, report: WorkerReport): Ticket {
      // info 事件外发由 assignments part 统一承担（见 createAssignmentsPart 的 emit）
      return assignments.report(ticketId, report);
    },

    policyVersion(): string {
      return readPolicyVersionOf(domain);
    },
  };
}

/**
 * 显式接单时命中的规则 id。
 * info 确定性接单不经过模型逐规则判定，因此不存在「命中某些规则」这一事实；
 * info 把 gate 依据写进 mandate.basis（via / cell）解释「为什么接了这单」，rules 留空。
 * info 若在此伪造规则 id，后续按 id 反查规则必然落空，且 mandate.basis 落库后不可修正
 * @returns 规则 id 列表（恒为空）
 */
function rulesMatched(): string[] {
  return [];
}

/** 再导出：评估创建与排队（供 effect 层复用） */
export { createEvaluation, queueForEval, type GateBasis };
