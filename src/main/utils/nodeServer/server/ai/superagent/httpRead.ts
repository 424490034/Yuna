// info Super-agent 管理面板 HTTP 处理器：读取类（11 条）
// info 三步模式：解析参数 → 视图投影 → 最小响应；不含业务规则

import type { LogicFuncProps } from '../../../router';
import { getSuperAgentRuntime } from '../../../../aiRuntime/superagent/runtime';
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
import { ticketStage } from '../../../../aiRuntime/superagent/ticketCore';
import { renderSaReasonText } from '../../../../../../shared/ide/superagent/codes';
import type {
  DecisionKind,
  ModelCatalogDto,
  OverviewDto,
  PromptsDto,
  SettingsDto,
  SourceDto,
  StateDto,
  ThreadDetailDto,
  ThreadListDto,
  TicketDetailDto,
  TicketListDto,
} from '../../../../../../shared/ide/superagent/dto';
import { TICKET_FILTERS, THREAD_FILTERS } from '../../../../../../shared/ide/superagent/constants';
import { createNotFound } from './httpErrors';
import { PROMPTS_CONFIG_KEY, PROMPTS_REVISION_KEY, readSettingsDto, readSourcesDto } from './httpReadHelpers';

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

/** 取视图输入与运行时 */
function hostOf(): { host: ViewHost; runtime: ReturnType<typeof getSuperAgentRuntime> } {
  const runtime = getSuperAgentRuntime();
  return { host: runtime.viewHost(), runtime };
}

/**
 * GET /ai/superagent/state
 * @returns 全局状态摘要
 */
export async function readState(): Promise<StateDto> {
  const { host, runtime } = hostOf();
  void runtime;
  return stateView(host, {
    health: host.store.listHealth(),
    watchdog: { state: 'ready', lastCheckAt: host.now, quiet: false, level: 'L1' },
  });
}

/**
 * GET /ai/superagent/overview
 * @returns 概览
 */
export async function readOverview(): Promise<OverviewDto> {
  const { host, runtime } = hostOf();
  // info Trigger 计数在阶段 4 接入来源轮询后才有真实值；当前按 0 统计（不伪造数字）
  return overviewView(host, {
    health: host.store.listHealth(),
    counts: { received: 0, filtered: 0, dropped: 0 },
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
  const { host, runtime } = hostOf();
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
 * GET /ai/superagent/threads/:key
 * @param props 请求（路径参数 key / limit）
 * @returns Thread 详情
 */
export async function readThreadDetail(
  props: LogicFuncProps<unknown, unknown>,
): Promise<ThreadDetailDto> {
  const { host, runtime } = hostOf();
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
        : { fanout: [] },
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
  const { host } = hostOf();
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
  const { host, runtime } = hostOf();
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
  const { host, runtime } = hostOf();
  const id = (props.requestBody.params as { id?: string } | undefined)?.id;
  const ticket = id ? host.store.getTicket(id) : undefined;
  if (!id || !ticket) {
    throw createNotFound('unknownTicket', 'Unknown ticket');
  }
  return ticketDetail(host, ticket, runtime.subscriptionsOf(id));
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
  // info 模型目录来自现有模型服务；此处返回空目录并明确结构（不伪造条目）
  return { items: [] };
}

/**
 * GET /ai/superagent/prompts
 * @returns 提示词（修订号与配置体从同一组 KV 键读取，使乐观锁可正确校验）
 */
export async function readPrompts(): Promise<PromptsDto> {
  const runtime = getSuperAgentRuntime();
  const raw = runtime.domain.getValue(PROMPTS_REVISION_KEY);
  const revision = raw === undefined ? 0 : Number(raw);
  const body = runtime.domain.getValue(PROMPTS_CONFIG_KEY);
  let config: PromptsDto['config'] = { sections: {}, overrides: {}, skills: [] };
  if (body) {
    try {
      const parsed = JSON.parse(body) as Partial<PromptsDto['config']>;
      config = {
        sections: parsed.sections ?? {},
        overrides: parsed.overrides ?? {},
        skills: parsed.skills ?? [],
      };
    } catch {
      // info 配置损坏时回落空配置，不阻断读取
    }
  }
  return { revision: Number.isFinite(revision) ? revision : 0, config, history: [] };
}

/**
 * 统计某 Thread 上是否需要人（供问题项使用）。
 * @param props 请求
 * @returns 问题清单（用于诊断）
 */
export async function readProblems(props: LogicFuncProps<unknown, unknown>) {
  const { host, runtime } = hostOf();
  void props;
  return problemList(host, host.store.listHealth(), runtime.pendingOf);
}

/**
 * 按阶段统计工单数（供内部复用）。
 * @returns 各阶段计数
 */
export function countByStage(): Record<string, number> {
  const { host } = hostOf();
  const counts: Record<string, number> = {};
  for (const ticket of host.store.listOpenTickets()) {
    const stage = ticketStage(ticket).stage;
    counts[stage] = (counts[stage] ?? 0) + 1;
  }
  return counts;
}
