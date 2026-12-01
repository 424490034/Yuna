// info 视图数据层：领域对象 → 可渲染 DTO 的纯函数投影
// info 只读 + 投影 + 可读化，不含业务规则；同一份数据被多页共用
// info 十种问题 kind 各有唯一触发条件，且互不重复

import type {
  BasisFactDto,
  DecisionListDto,
  DecisionRowDto,
  ExecutorLoadDto,
  FlowDto,
  OverviewDto,
  ProblemDto,
  StateDto,
  ThreadRowDto,
  TicketDetailDto,
  TicketListDto,
  TicketRowDto,
} from '../../../../shared/ide/superagent/dto';
import { renderSaReasonText } from '../../../../shared/ide/superagent/codes';
import { canRetry, ticketStage, type Ticket, type TicketStage } from './ticketCore';
import type { Decision, ThreadEvalState } from './evalCore';
import type { HealthRecord, SuperAgentDomainStore } from './domainStore';
import type { GateBasis } from './gateCore';

/** 订阅摘要（视图层不反向依赖注册表，由调用方注入） */
export interface SubscriptionRef {
  /** Thread 键 */
  threadKey: string;
  /** 是否工单自有 Thread */
  own: boolean;
  /** 是否仅上下文 */
  context: boolean;
}

/** 视图输入：Store 引用 + 外部提供的事实（执行器槽位、Source 健康等） */
export interface ViewHost {
  /** 领域存储 */
  store: SuperAgentDomainStore;
  /** 执行器自报的正在跑槽位 */
  running: number;
  /** 执行器上限 */
  maxWorkers: number;
  /** 是否暂停 */
  paused: boolean;
  /** 安装是否完成 */
  configured: boolean;
  /** 安装问题详情（未完成时） */
  setupDetail?: string;
  /** 各 Source 的健康与标题 */
  sources: Array<{
    id: string;
    title: string;
    enabled: boolean;
    state: 'ready' | 'error' | 'starting';
    detail?: string;
  }>;
  /** 是否至少一个 Source 配了白名单 */
  anyoneAllowed: boolean;
  /** 当前策略版本 */
  policyVersion: string;
  /** 24 小时窗口起点（ISO） */
  since: string;
  /** 当前时刻（ISO） */
  now: string;
  /** Thread 键 → 标签（可读化；缺失回退键） */
  threadLabel?: (threadKey: string) => string | undefined;
}

/**
 * 阶段 → 行的 stage / action 拆分。
 * @param stage 阶段
 * @returns 行字段
 */
function stageParts(stage: TicketStage): { stage: TicketRowDto['stage']; action?: TicketRowDto['action'] } {
  if (stage.stage === 'person') {
    return { stage: 'person', action: stage.action };
  }
  if (stage.stage === 'working') {
    return { stage: 'working', ...(stage.action ? { action: stage.action } : {}) };
  }
  return { stage: stage.stage };
}

/**
 * 工单行投影（Overview 与 Execution 共用）。
 * @param host 视图输入
 * @param ticket 工单
 * @param subscriptions 该工单订阅的 Thread
 * @returns 工单行
 */
export function ticketRow(
  host: ViewHost,
  ticket: Ticket,
  subscriptions: readonly SubscriptionRef[],
): TicketRowDto {
  const stage = ticketStage(ticket);
  const note = ticket.delivery
    ? { text: `投递失败：${ticket.delivery.error}`, error: true }
    : ticket.attention
      ? { text: ticket.attention.question }
      : undefined;
  return {
    id: ticket.id,
    title: ticket.title,
    ...stageParts(stage),
    threads: subscriptions.map((sub) => ({
      key: sub.threadKey,
      label: host.threadLabel?.(sub.threadKey) ?? sub.threadKey,
      context: sub.context,
    })),
    undelivered: ticket.undelivered.length,
    updatedAt: ticket.updatedAt,
    actions: {
      ...(canRetry(ticket) ? { retry: true as const } : {}),
      ...(!ticket.ended ? { stop: true as const } : {}),
    },
    ...(note ? { note } : {}),
  };
}

/**
 * Mandate 依据 → 有序可读事实（按阅读顺序：发送者 → 触发方式 → 准入依据 → 模式 → 规则）。
 * @param basis gate 依据
 * @param ruleName 规则 id → 可读名
 * @returns 事实列表与是否旧格式
 */
export function basisFacts(
  basis: Partial<GateBasis> & { rules?: string[]; authority?: string },
  ruleName?: (id: string) => string | undefined,
): { facts: BasisFactDto[]; legacy: boolean } {
  const facts: BasisFactDto[] = [];
  if (basis.sender) {
    facts.push({ name: 'sender', value: basis.sender });
  }
  if (basis.via === 'bot') {
    facts.push({ name: 'bot' });
  }
  if (basis.via !== 'followup' && basis.addressed) {
    facts.push({ name: 'addressed', value: basis.addressed });
  }
  if (basis.via === 'followup' && !basis.authority) {
    facts.push({ name: 'followup' });
  }
  if (basis.via === 'admission') {
    facts.push({ name: 'admission', value: basis.cell ?? '' });
  }
  if (basis.observation?.mode) {
    facts.push({ name: 'mode', value: basis.observation.mode });
  }
  if (basis.rules?.length) {
    facts.push({ name: 'rules', value: basis.rules.map((id) => ruleName?.(id) ?? id).join(', ') });
  }
  if (basis.authority) {
    facts.push({ name: 'legacyAuthority', value: basis.authority });
  }
  return { facts, legacy: Boolean(basis.authority) };
}

/**
 * 工单详情投影（顺序：动作 → 发起 → 决定 → 授权 → 输入 → 订阅 → 派工）。
 * @param host 视图输入
 * @param ticket 工单
 * @param subscriptions 订阅
 * @param ruleName 规则名解析
 * @returns 工单详情
 */
export function ticketDetail(
  host: ViewHost,
  ticket: Ticket,
  subscriptions: readonly SubscriptionRef[],
  ruleName?: (id: string) => string | undefined,
): TicketDetailDto {
  const row = ticketRow(host, ticket, subscriptions);
  const basis = basisFacts(ticket.mandate.basis as unknown as GateBasis, ruleName);
  return {
    ...row,
    origin: {
      triggerId: ticket.origin.triggerId,
      preview: ticket.origin.triggerIds.join('、'),
      actor: ticket.mandate.actor.id,
    },
    decision: { kind: 'accept', reason: ticket.title },
    mandate: {
      scope: ticket.mandate.scope,
      strength: ticket.mandate.strength,
      basisFacts: basis.facts,
      policyVersion: ticket.mandate.policyVersion,
    },
    inputs: ticket.inputs.map((input) => ({
      id: input.id,
      human: input.kind === 'trigger' ? Boolean(input.human) : true,
      at: input.at,
      preview: input.kind === 'trigger' ? input.triggerId : input.text,
    })),
    assignments: ticket.assignments.map((assignment) => ({
      id: assignment.id,
      state: assignment.state,
      at: assignment.createdAt,
      ...(assignment.report
        ? {
            report: {
              state: assignment.report.state,
              at: assignment.report.at,
              text: assignment.report.summary,
            },
          }
        : {}),
    })),
    ...(ticket.ended
      ? {
          ended: {
            at: ticket.ended.at,
            by: ticket.ended.by,
            outcome: ticket.ended.outcome,
            reason: ticket.ended.reason ?? ticket.ended.outcome,
          },
        }
      : {}),
  };
}

/**
 * 工单列表投影（按阶段筛选 + 分页）。
 * @param host 视图输入
 * @param input 筛选与分页
 * @param subscriptionsOf 取工单订阅
 * @returns 工单列表
 */
export function ticketList(
  host: ViewHost,
  input: {
    stage: 'open' | TicketRowDto['stage'];
    offset: number;
    limit: number;
  },
  subscriptionsOf: (ticketId: string) => readonly SubscriptionRef[],
): TicketListDto {
  const { stage, offset, limit } = input;
  // info 已结束的工单需从全量查（不在开启索引里）
  const source = stage === 'ended' ? host.store.listTickets() : host.store.listOpenTickets();
  const matched = source.filter((ticket) => (stage === 'open' ? !ticket.ended : ticketStage(ticket).stage === stage));
  const slice = matched.slice(offset, offset + limit);
  return {
    items: slice.map((ticket) => ticketRow(host, ticket, subscriptionsOf(ticket.id))),
    ...(matched.length > offset + limit ? { nextOffset: offset + limit } : {}),
  };
}

/**
 * 执行器负载：running 由执行器自报（它持有槽位），queued 由工单阶段派生。
 * @param host 视图输入
 * @returns 负载
 */
export function executorLoad(host: ViewHost): ExecutorLoadDto {
  const queued = host.store.listOpenTickets().filter((ticket) => {
    const stage = ticketStage(ticket);
    return stage.stage === 'working' && stage.action === 'queued';
  }).length;
  return {
    running: host.running,
    maxWorkers: host.maxWorkers,
    queued,
    idle: Math.max(0, host.maxWorkers - host.running),
  };
}

/**
 * 24 小时漏斗统计。
 * @param host 视图输入
 * @param counts 由调用方汇总的 Trigger 计数
 * @returns 漏斗
 */
export function flowOf(
  host: ViewHost,
  counts: { received: number; filtered: number; dropped: number },
): FlowDto {
  const judged = host.store
    .listDecisionsByKinds(['accept', 'ignore', 'stop'], 2000)
    .filter((decision) => decision.at >= host.since).length;
  const accepted = host.store
    .listDecisionsByKinds(['accept'], 2000)
    .filter((decision) => decision.at >= host.since).length;
  return {
    received: counts.received,
    filtered: counts.filtered,
    triggers: Math.max(0, counts.received - counts.filtered),
    judged,
    accepted,
    evaluating: host.store.listEvals().length,
    dropped: counts.dropped,
  };
}

/**
 * 未有效判定的 Thread（每个 Thread 只报最新一条，且排除已评估/已排队/已忽略）。
 * @param host 视图输入
 * @param pendingOf 取某 Thread 的排队 Trigger
 * @returns 问题项
 */
export function unjudgedProblems(
  host: ViewHost,
  pendingOf: (threadKey: string) => readonly string[],
): ProblemDto[] {
  const seen = new Set<string>();
  const problems: ProblemDto[] = [];
  for (const decision of host.store.listDecisionsByKinds(['unavailable'], 200)) {
    if (decision.at < host.since || seen.has(decision.threadKey)) {
      continue;
    }
    seen.add(decision.threadKey);
    if (decision.dismissed) {
      continue;
    }
    // info 正在评估或已有排队 Trigger：很快会有新判定，不打扰人
    if (host.store.getEvalByThread(decision.threadKey) || pendingOf(decision.threadKey).length > 0) {
      continue;
    }
    // info 必须是该 Thread 的最新决定（后续已有新判定说明问题已解）
    if (host.store.listDecisionsByThread(decision.threadKey)[0]?.id !== decision.id) {
      continue;
    }
    problems.push({
      kind: 'eval-unavailable',
      refId: decision.id,
      threadKey: decision.threadKey,
      detail: renderSaReasonText(decision.reason),
    });
  }
  return problems;
}

/**
 * 问题清单（排除规则保证同一问题不出现两次）。
 * @param host 视图输入
 * @param health 全部健康项
 * @param pendingOf 取某 Thread 的排队 Trigger
 * @returns 问题清单
 */
export function problemList(
  host: ViewHost,
  health: readonly HealthRecord[],
  pendingOf: (threadKey: string) => readonly string[],
): ProblemDto[] {
  const problems: ProblemDto[] = [];
  const sourceIds = new Set(host.sources.map((source) => source.id));
  const enabled = host.sources.filter((source) => source.enabled);
  const nowMs = Date.parse(host.now);

  if (!host.configured) {
    problems.push({ kind: 'setup', detail: host.setupDetail });
  }
  if (enabled.length === 0) {
    problems.push({ kind: 'no-source' });
  }
  if (!host.anyoneAllowed) {
    problems.push({ kind: 'no-allowed' });
  }
  for (const source of enabled) {
    if (source.state === 'error') {
      problems.push({
        kind: 'source-error',
        sourceId: source.id,
        title: source.title,
        detail: source.detail,
      });
    }
  }
  if (host.paused) {
    problems.push({ kind: 'executor-paused' });
  }
  // info 排除 Source 自己的健康项、策略同步、evals（各有专属问题项覆盖）
  for (const item of health) {
    if (item.state !== 'error') {
      continue;
    }
    if (sourceIds.has(item.name) || item.name.startsWith('sync:') || item.name === 'evals') {
      continue;
    }
    problems.push({ kind: 'runtime-error', title: item.name, detail: item.detail });
  }
  for (const evaluation of host.store.listEvals()) {
    if (evaluation.deliveredAt && Date.parse(evaluation.deadline) < nowMs) {
      problems.push({ kind: 'eval-overdue', threadKey: evaluation.threadKey, refId: evaluation.id });
    }
  }
  problems.push(...unjudgedProblems(host, pendingOf));
  for (const receipt of host.store.listFailingReceipts(20)) {
    if (receipt.attempts >= 3) {
      problems.push({ kind: 'outgoing', refId: receipt.ticketId ?? receipt.id, detail: receipt.error });
    }
  }
  return problems;
}

/**
 * 概览页 DTO（只汇总，不给明细列表）。
 * @param host 视图输入
 * @param input 健康、计数与取数回调
 * @returns 概览
 */
export function overviewView(
  host: ViewHost,
  input: {
    health: readonly HealthRecord[];
    counts: { received: number; filtered: number; dropped: number };
    pendingOf: (threadKey: string) => readonly string[];
    subscriptionsOf: (ticketId: string) => readonly SubscriptionRef[];
  },
): OverviewDto {
  const person = host.store
    .listOpenTickets()
    .filter((ticket) => ticketStage(ticket).stage === 'person')
    .map((ticket) => ticketRow(host, ticket, input.subscriptionsOf(ticket.id)));
  return {
    problems: problemList(host, input.health, input.pendingOf),
    person,
    executor: executorLoad(host),
    flow: flowOf(host, input.counts),
    policyVersion: host.policyVersion,
  };
}

/**
 * 决定行投影。
 * @param decision 决定
 * @param ruleName 规则名解析
 * @returns 决定行
 */
export function decisionRow(
  decision: Decision,
  ruleName?: (id: string) => string | undefined,
): DecisionRowDto {
  const audit = decision.audit as
    | { matches?: Array<{ rule_id: string }>; direction?: { target_basis?: string; evidence?: string } }
    | undefined;
  const dismissible = decision.kind === 'unavailable' && !decision.dismissed;
  const direction = audit?.direction
    ? {
        audit: {
          ...(audit.direction.target_basis ? { direction: audit.direction.target_basis } : {}),
          ...(audit.direction.evidence ? { evidence: audit.direction.evidence } : {}),
        },
      }
    : {};
  return {
    id: decision.id,
    kind: decision.kind,
    reason: renderSaReasonText(decision.reason),
    rules: (audit?.matches ?? []).map((match) => ({
      id: match.rule_id,
      name: ruleName?.(match.rule_id) ?? match.rule_id,
      matched: true,
    })),
    threadKey: decision.threadKey,
    at: decision.at,
    ...(dismissible ? { dismissible: true as const } : {}),
    ...direction,
  };
}

/**
 * 决定列表投影。
 * @param host 视图输入
 * @param input 查询条件
 * @param ruleName 规则名解析
 * @returns 决定列表
 */
export function decisionList(
  host: ViewHost,
  input: { kind?: DecisionRowDto['kind']; window24h?: boolean; offset: number; limit: number },
  ruleName?: (id: string) => string | undefined,
): DecisionListDto {
  const kinds = input.kind ? [input.kind] : ['accept', 'ignore', 'stop', 'unavailable'];
  const all = host.store
    .listDecisionsByKinds(kinds, 500)
    .filter((decision) => !input.window24h || decision.at >= host.since);
  return {
    items: all.slice(input.offset, input.offset + input.limit).map((decision) => decisionRow(decision, ruleName)),
    ...(all.length > input.offset + input.limit ? { nextOffset: input.offset + input.limit } : {}),
  };
}

/**
 * Thread 行投影。
 * @param host 视图输入
 * @param threadKey Thread 键
 * @param subscribers 订阅该 Thread 的工单
 * @param state Thread 评估态
 * @returns Thread 行
 */
export function threadRow(
  host: ViewHost,
  threadKey: string,
  subscribers: Array<{ ticketId: string; context: boolean }>,
  state: ThreadEvalState | undefined,
): ThreadRowDto {
  const evaluating = host.store.getEvalByThread(threadKey);
  return {
    key: threadKey,
    label: host.threadLabel?.(threadKey) ?? threadKey,
    tickets: subscribers.map((sub) => {
      const ticket = host.store.getTicket(sub.ticketId);
      return {
        id: sub.ticketId,
        title: ticket?.title ?? sub.ticketId,
        state: ticket?.ended ? 'ended' : 'open',
      };
    }),
    lastAt: state?.lastAt ?? host.since,
    state: evaluating || (state?.pending.length ?? 0) > 0 ? 'active' : 'dormant',
  };
}

/**
 * 全局状态摘要。
 * @param host 视图输入
 * @param input 健康与值守数据
 * @returns 状态
 */
export function stateView(
  host: ViewHost,
  input: {
    health: readonly HealthRecord[];
    watchdog: {
      state: 'ready' | 'error' | 'starting';
      lastCheckAt: string;
      quiet: boolean;
      level: 'L1' | 'L2' | 'L3' | 'L4';
    };
    /** 本次运行实例标识 */
    masterId: string;
    /** 同一状态目录内的累计启动次数 */
    restarts: number;
  },
): StateDto {
  const personCount = host.store
    .listOpenTickets()
    .filter((ticket) => ticketStage(ticket).stage === 'person').length;
  return {
    paused: host.paused,
    personCount,
    problemCount: problemList(host, input.health, () => []).length,
    executor: executorLoad(host),
    sources: host.sources.map((source) => ({ id: source.id, title: source.title, state: source.state })),
    watchdog: input.watchdog,
    masterId: input.masterId,
    restarts: input.restarts,
  };
}

/** 工单重试资格（供 HTTP 层按契约抛错） */
export const retryable = canRetry;
