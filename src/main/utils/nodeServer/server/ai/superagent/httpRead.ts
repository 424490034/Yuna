// info Super-agent 管理面板 HTTP 处理器：读取类（11 条）
// info 三步模式：解析参数 → 视图投影 → 最小响应；不含业务规则

import type { LogicFuncProps } from '../../../router';
import { getSuperAgentRuntime } from '../../../../aiRuntime/superagent/runtime';
import { peekHeadlessThread } from '../../../../aiRuntime/superagent/headlessThread';
import { ORCHESTRATOR_THREAD_ID } from '../../../../aiRuntime/superagent/assessmentRunner';
import { workerThreadOf } from '../../../../aiRuntime/superagent/workerProvider';
import {
  decisionList,
  overviewView,
  problemList,
  stateView,
  ticketDetail,
  ticketList,
  threadRow,
  type ViewHost,
} from '../../../../aiRuntime/superagent/views';
import { ticketStage, type Ticket } from '../../../../aiRuntime/superagent/ticketCore';
import { renderSaReasonText } from '../../../../../../shared/ide/superagent/codes';
import type {
  DecisionKind,
  EngineEventDto,
  EngineEventsDto,
  ModelCatalogDto,
  OverviewDto,
  PromptsDto,
  SessionsDto,
  SettingsDto,
  SourceDto,
  StateDto,
  ThreadDetailDto,
  ThreadListDto,
  TicketDetailDto,
  TicketListDto,
} from '../../../../../../shared/ide/superagent/dto';
import type { HeadlessEvent } from '../../../../aiRuntime/superagent/eventsCore';
import { TICKET_FILTERS, THREAD_FILTERS } from '../../../../../../shared/ide/superagent/constants';
import { createNotFound } from './httpErrors';
import { readPromptsDto, readSettingsDto, readSourcesDto } from './httpReadHelpers';
import { readIdeModelCatalogItems } from '../../../../aiRuntime/superagent/modelCatalogSource';

/** 读取查询参数（字符串） */
export function queryString(props: LogicFuncProps<unknown, unknown>, name: string): string | undefined {
  const value = (props.requestBody.query as Record<string, unknown> | undefined)?.[name];
  return typeof value === 'string' && value ? value : undefined;
}

/**
 * 读取查询参数（数字，带边界）。
 * @param props 请求
 * @param name 参数名
 * @param fallback 缺省值
 * @param max 上限
 * @returns 数值
 */
export function queryNumber(
  props: LogicFuncProps<unknown, unknown>,
  name: string,
  fallback: number,
  max: number,
): number {
  const raw = (props.requestBody.query as Record<string, unknown> | undefined)?.[name];
  const parsed = typeof raw === 'string' ? Number(raw) : typeof raw === 'number' ? raw : Number.NaN;
  if (!Number.isFinite(parsed) || parsed < 0) {
    return fallback;
  }
  return Math.min(parsed, max);
}

/** 取视图输入与运行时（先从渠道服务刷新来源摘要，视图只读缓存） */
async function hostOf(): Promise<{ host: ViewHost; runtime: ReturnType<typeof getSuperAgentRuntime> }> {
  const runtime = getSuperAgentRuntime();
  await runtime.sources.refresh();
  return { host: runtime.viewHost(), runtime };
}

/**
 * GET /ai/superagent/state
 * @returns 全局状态摘要
 */
export async function readState(): Promise<StateDto> {
  const { host, runtime } = await hostOf();
  return stateView(host, {
    // info 健康项来自数据库记录与内存注册表的合并，副作用队列的失败会立刻反映为问题项
    health: runtime.allHealth(),
    watchdog: { state: 'ready', lastCheckAt: host.now, quiet: false, level: 'L1' },
    masterId: runtime.instance.masterId,
    restarts: runtime.instance.restarts,
  });
}

/**
 * GET /ai/superagent/overview
 * @returns 概览
 */
export async function readOverview(): Promise<OverviewDto> {
  const { host, runtime } = await hostOf();
  return overviewView(host, {
    health: runtime.allHealth(),
    // info 漏斗计数直接查 Trigger 表，避免面板显示伪造的 0
    counts: runtime.store.countTriggersSince(host.since),
    pendingOf: runtime.pendingOf,
    subscriptionsOf: runtime.subscriptionsOf,
  });
}

/**
 * GET /ai/superagent/sources
 * @returns 来源列表
 */
export async function readSources(): Promise<SourceDto[]> {
  return readSourcesDto();
}

/**
 * GET /ai/superagent/threads
 * @param props 请求（filter / offset / limit）
 * @returns Thread 列表
 */
export async function readThreads(
  props: LogicFuncProps<unknown, unknown>,
): Promise<ThreadListDto> {
  const { host, runtime } = await hostOf();
  const filter = queryString(props, 'filter');
  const allowed = filter && (THREAD_FILTERS as readonly string[]).includes(filter) ? filter : 'all';
  const offset = queryNumber(props, 'offset', 0, 10_000);
  const limit = queryNumber(props, 'limit', 50, 200);

  // info 从订阅表聚合出全部 Thread 键（当前没有独立 Thread 表）
  const allKeys = [...new Set(runtime.registry.all().map((sub) => sub.threadKey))].sort();
  const filtered = allKeys.filter((key) => {
    if (allowed === 'all' || allowed === 'recent') {
      return true;
    }
    const subscribed = runtime.registry.subscribersOf(key).length > 0;
    if (allowed === 'subscribed') {
      return subscribed;
    }
    return host.store.getEvalByThread(key) !== undefined;
  });
  const slice = filtered.slice(offset, offset + limit);
  return {
    items: slice.map((key) =>
      threadRow(
        host,
        key,
        runtime.registry.subscribersOf(key).map((sub) => ({
          ticketId: sub.ticketId,
          context: sub.context,
        })),
        host.store.getThreadEvalState(key),
      ),
    ),
    ...(filtered.length > offset + limit ? { nextOffset: offset + limit } : {}),
  };
}

/**
 * 反查 Trigger 的真实扇出去向（订阅工单的 inputs 包含该 Trigger 才算送达）。
 * info 处置枚举只存状态不存工单 id，扇出目标必须从工单输入反推
 * @param tickets 订阅工单快照（含 context 订阅标记）
 * @param triggerId Trigger id
 * @returns 扇出与仅上下文的工单 id
 */
function fanoutOf(
  tickets: ReadonlyArray<{ ticketId: string; context: boolean; ticket: Ticket }>,
  triggerId: string,
): { fanout: string[]; context?: string[] } {
  const reached = tickets.filter((item) =>
    item.ticket.inputs.some((input) => input.kind === 'trigger' && input.triggerId === triggerId),
  );
  const fanout = reached.map((item) => item.ticketId);
  const context = reached.filter((item) => item.context).map((item) => item.ticketId);
  return { fanout, ...(context.length > 0 ? { context } : {}) };
}

/**
 * GET /ai/superagent/threads/:key
 * @param props 请求（路径参数 key / limit）
 * @returns Thread 详情
 */
export async function readThreadDetail(
  props: LogicFuncProps<unknown, unknown>,
): Promise<ThreadDetailDto> {
  const { host, runtime } = await hostOf();
  const key = (props.requestBody.params as { key?: string } | undefined)?.key;
  if (!key) {
    throw createNotFound('unknownTrigger', 'Thread key is required');
  }
  const limit = queryNumber(props, 'limit', 100, 500);
  const subscribers = runtime.registry.subscribersOf(key);
  const row = threadRow(
    host,
    key,
    subscribers.map((sub) => ({ ticketId: sub.ticketId, context: sub.context })),
    host.store.getThreadEvalState(key),
  );
  const decisions = host.store.listDecisionsByThread(key).slice(0, limit);
  const triggerRows = runtime.store.listTriggersByThread(key).slice(0, limit);
  // info 订阅工单快照：反查扇出用（查不到的脏订阅直接丢弃）
  const subscriberTickets = subscribers.flatMap((sub) => {
    const ticket = host.store.getTicket(sub.ticketId);
    return ticket ? [{ ticketId: sub.ticketId, context: sub.context, ticket }] : [];
  });
  return {
    ...row,
    triggers: triggerRows.map((trigger) => ({
      id: trigger.id,
      actor: trigger.actor,
      human: trigger.human,
      preview: trigger.preview,
      at: trigger.at,
      disposition: trigger.filterCode
        ? { fanout: [], filtered: { code: trigger.filterCode } }
        : fanoutOf(subscriberTickets, trigger.id),
    })),
    decisions: decisions.map((decision) => ({
      id: decision.id,
      kind: decision.kind,
      reason: renderSaReasonText(decision.reason),
      at: decision.at,
    })),
  };
}

/**
 * GET /ai/superagent/decisions
 * @param props 请求（kind / window / offset / limit）
 * @returns 决定列表
 */
export async function readDecisions(props: LogicFuncProps<unknown, unknown>) {
  const { host } = await hostOf();
  const kind = queryString(props, 'kind') as DecisionKind | undefined;
  return decisionList(host, {
    ...(kind ? { kind } : {}),
    window24h: queryString(props, 'window') === '24h',
    offset: queryNumber(props, 'offset', 0, 10_000),
    limit: queryNumber(props, 'limit', 50, 200),
  });
}

/**
 * GET /ai/superagent/tickets
 * @param props 请求（stage / offset / limit）
 * @returns 工单列表
 */
export async function readTickets(props: LogicFuncProps<unknown, unknown>): Promise<TicketListDto> {
  const { host, runtime } = await hostOf();
  const stage = queryString(props, 'stage');
  const allowed = stage && (TICKET_FILTERS as readonly string[]).includes(stage) ? stage : 'open';
  return ticketList(
    host,
    {
      stage: allowed as 'open' | 'person' | 'working' | 'idle' | 'ended',
      offset: queryNumber(props, 'offset', 0, 10_000),
      limit: queryNumber(props, 'limit', 50, 200),
    },
    runtime.subscriptionsOf,
  );
}

/**
 * GET /ai/superagent/tickets/:id
 * @param props 请求（路径参数 id）
 * @returns 工单详情
 */
export async function readTicketDetail(
  props: LogicFuncProps<unknown, unknown>,
): Promise<TicketDetailDto> {
  const { host, runtime } = await hostOf();
  const id = (props.requestBody.params as { id?: string } | undefined)?.id;
  const ticket = id ? host.store.getTicket(id) : undefined;
  if (!id || !ticket) {
    throw createNotFound('unknownTicket', 'Unknown ticket');
  }
  return ticketDetail(host, ticket, runtime.subscriptionsOf(id));
}

/**
 * GET /ai/superagent/tickets/by-session/:sessionId
 * @param props 请求（路径参数 sessionId）
 * @returns 所属工单 id（未绑定时为空）
 */
export async function readTicketBySession(
  props: LogicFuncProps<unknown, unknown>,
): Promise<{ ticketId?: string }> {
  const { host } = await hostOf();
  const sessionId = (props.requestBody.params as { sessionId?: string } | undefined)?.sessionId;
  if (!sessionId) {
    return { ticketId: undefined };
  }
  return { ticketId: host.store.ticketIdBySession(sessionId) };
}

/**
 * GET /ai/superagent/settings
 * @returns 设置
 */
export async function readSettings(): Promise<SettingsDto> {
  return readSettingsDto();
}

/**
 * GET /ai/superagent/models
 * @returns 模型目录
 */
export async function readModels(): Promise<ModelCatalogDto> {
  // info 模型目录与 IDE 设置 models 域同源（entries + enabledIds 过滤）；读取失败回落空目录
  return { items: readIdeModelCatalogItems() };
}

/**
 * 领域事件 → 契约 DTO（纯投影，供单测直接覆盖）。
 * @param event 总线事件
 * @returns 事件 DTO
 */
export function toEngineEventDto(event: HeadlessEvent): EngineEventDto {
  return {
    seq: event.seq,
    kind: event.kind,
    subject: event.subject,
    payload: event.payload,
    at: event.at,
  };
}

/**
 * GET /ai/superagent/events
 * @param props 请求（after 游标 / limit）
 * @returns 引擎事件增量（按 seq 升序）
 */
export async function readEvents(props: LogicFuncProps<unknown, unknown>): Promise<EngineEventsDto> {
  const runtime = getSuperAgentRuntime();
  const after = queryNumber(props, 'after', 0, Number.MAX_SAFE_INTEGER);
  const limit = queryNumber(props, 'limit', 200, 1000);
  const events = runtime.events.replay(after, limit).map(toEngineEventDto);
  return { seq: runtime.events.cursor(), events };
}

/**
 * GET /ai/superagent/sessions
 * @returns 会话绑定（调度助理 + 开启工单 worker）
 */
export async function readSessions(): Promise<SessionsDto> {
  const runtime = getSuperAgentRuntime();
  const orchestratorKey = ORCHESTRATOR_THREAD_ID;
  const orchestratorThread = peekHeadlessThread(orchestratorKey);
  // info worker 逻辑键按工单 id 派生；真实线程 id 在首次派发后才登记（排队中的工单缺省）
  const workers = runtime.domain.listOpenTickets().map((ticket) => {
    const logicalKey = workerThreadOf(ticket.id);
    return {
      logicalKey,
      threadId: peekHeadlessThread(logicalKey),
      ticketId: ticket.id,
      ticketTitle: ticket.title,
      directory: runtime.ticketDirectoryOf(ticket),
    };
  });
  return {
    orchestrator: { logicalKey: orchestratorKey, threadId: orchestratorThread },
    workers,
  };
}

/**
 * GET /ai/superagent/prompts
 * @returns 提示词（修订号与配置体从同一组 KV 键读取，使乐观锁可正确校验）
 */
export async function readPrompts(): Promise<PromptsDto> {
	return readPromptsDto();
}

/**
 * 统计某 Thread 上是否需要人（供问题项使用）。
 * @param props 请求
 * @returns 问题清单（用于诊断）
 */
export async function readProblems(props: LogicFuncProps<unknown, unknown>) {
  const { host, runtime } = await hostOf();
  void props;
  return problemList(host, runtime.allHealth(), runtime.pendingOf);
}

/**
 * 按阶段统计工单数（供内部复用；只读存储，不刷新来源）。
 * @returns 各阶段计数
 */
export function countByStage(): Record<string, number> {
  const host = getSuperAgentRuntime().viewHost();
  const counts: Record<string, number> = {};
  for (const ticket of host.store.listOpenTickets()) {
    const stage = ticketStage(ticket).stage;
    counts[stage] = (counts[stage] ?? 0) + 1;
  }
  return counts;
}
