// info Super-agent 运行时装配：惰性打开领域库 + 订阅注册表 + 视图输入
// info 供 HTTP 路由层复用；单例，首个请求时初始化

import { openSuperAgentStore, type SuperAgentStore } from './storeCore';
import { openSubscriptionRegistry, type SubscriptionRegistry } from './subscriptionRegistry';
import { resolveSuperAgentStateDir } from './stateDir';
import { ticketStage } from './ticketCore';
import { createDomainStore } from './domainStore';
import { createEngine, type SuperAgentEngine } from './engine';
import { readSettingsBlockOf } from './settingsStore';
import type { GateSettings } from './gateCore';
import type { AssessmentSettings } from './assessmentCore';
import type { ViewHost } from './views';
import type { Ticket } from './ticketCore';

/** 运行时句柄 */
export interface SuperAgentRuntime {
  /** 基础存储 */
  store: SuperAgentStore;
  /** 领域层（= store.domain，便于直接取用） */
  domain: SuperAgentStore['domain'];
  /** 订阅注册表 */
  registry: SubscriptionRegistry;
  /** Engine 门面（领域状态唯一写入者） */
  engine: SuperAgentEngine;
  /** 是否暂停（内存开关，落 KV） */
  isPaused(): boolean;
  /** 设置暂停状态 */
  setPaused(paused: boolean): void;
  /** 执行器负载上限（设置域） */
  maxWorkers(): number;
  /** 当前配置是否完成 */
  configured(): boolean;
  /** 构造视图输入 */
  viewHost(now?: Date): ViewHost;
  /** 取工单订阅摘要 */
  subscriptionsOf(ticketId: string): Array<{ threadKey: string; own: boolean; context: boolean }>;
  /** 取某 Thread 的排队 Trigger */
  pendingOf(threadKey: string): readonly string[];
  /** 取某工单的会话 id */
  ticketSession(ticketId: string): string | undefined;
}

/** 单例缓存 */
let cached: SuperAgentRuntime | undefined;

/** 暂停状态 KV 键 */
const PAUSED_KEY = 'executor.paused';

/** 最大并发 KV 键 */
const MAX_WORKERS_KEY = 'executor.maxWorkers';

/** 默认并发上限 */
const DEFAULT_MAX_WORKERS = 3;

/**
 * 取（必要时初始化）Super-agent 运行时。
 * @param stateDir 状态目录（缺省用用户数据目录）
 * @returns 运行时句柄
 */
export function getSuperAgentRuntime(stateDir?: string): SuperAgentRuntime {
  if (cached) {
    return cached;
  }
  const resolved = stateDir ?? resolveSuperAgentStateDir();
  if (!resolved) {
    throw new Error('Super-agent 状态目录不可用：无法解析用户数据目录');
  }
  const store = openSuperAgentStore(resolved);
  const registry = openSubscriptionRegistry(store);

  /** 是否暂停 */
  const isPaused = (): boolean => store.domain.getValue(PAUSED_KEY) === '1';
  /** 设置暂停 */
  const setPaused = (paused: boolean): void => store.domain.setValue(PAUSED_KEY, paused ? '1' : '0');
  /** 并发上限 */
  const maxWorkers = (): number => {
    const raw = store.domain.getValue(MAX_WORKERS_KEY);
    const parsed = raw === undefined ? Number.NaN : Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_MAX_WORKERS;
  };

  /** 取工单订阅摘要 */
  const subscriptionsOf = (ticketId: string) =>
    registry.followsOf(ticketId).map((sub) => ({
      threadKey: sub.threadKey,
      own: sub.own,
      context: sub.context,
    }));

  /** 取某 Thread 的排队 Trigger */
  const pendingOf = (threadKey: string): readonly string[] =>
    store.domain.getThreadEvalState(threadKey)?.pending ?? [];

  /** 读策略配置（每轮重算，版本变化即时生效） */
  const settingsOf = (): GateSettings & AssessmentSettings => {
    const evalBlock = readSettingsBlockOf(store.domain, 'eval');
    const acceptMode = evalBlock.acceptMode;
    return {
      acceptMode: acceptMode === 'off' || acceptMode === 'auto' ? acceptMode : 'observe',
      enabledRules: Array.isArray(evalBlock.rules)
        ? (evalBlock.rules as Array<{ id?: unknown }>).flatMap((rule) =>
            typeof rule?.id === 'string' ? [{ id: rule.id }] : [],
          )
        : [],
      sources: (readSettingsBlockOf(store.domain, 'source').policy ?? {}) as GateSettings['sources'],
    };
  };

  /** Engine：领域状态唯一写入者 */
  const engine = createEngine({
    store,
    domain: store.domain,
    registry,
    settings: settingsOf,
    now: () => new Date().toISOString(),
  });

  /** 构造视图输入 */
  const viewHost = (now = new Date()): ViewHost => {
    const nowIso = now.toISOString();
    return {
      store: store.domain,
      running: countRunning(store.domain.listOpenTickets()),
      maxWorkers: maxWorkers(),
      paused: isPaused(),
      configured: true,
      // info Source 注册表在阶段 4 接入；当前无来源时页面显示「没有启用的来源」引导
      sources: [],
      anyoneAllowed: false,
      policyVersion: store.domain.getValue('policy.version') ?? 'mandate-v1',
      since: new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString(),
      now: nowIso,
    };
  };

  cached = {
    store,
    domain: store.domain,
    registry,
    engine,
    isPaused,
    setPaused,
    maxWorkers,
    configured: () => true,
    viewHost,
    subscriptionsOf,
    pendingOf,
    ticketSession: (ticketId: string) => store.domain.getTicketSession(ticketId),
  };
  return cached;
}

/**
 * 统计运行中的工单数（派工 running 且未结束）。
 * @param tickets 工单
 * @returns 数量
 */
function countRunning(tickets: readonly Ticket[]): number {
  return tickets.filter((ticket) => {
    if (ticket.ended) {
      return false;
    }
    const assignment = ticket.assignments.at(-1);
    return assignment?.state === 'running' && ticketStage(ticket).stage === 'working';
  }).length;
}

/**
 * 关闭运行时（进程退出或测试清理）。
 */
export function closeSuperAgentRuntime(): void {
  cached?.store.close();
  cached = undefined;
}

/** 仅供测试：注入自定义运行时 */
export function setSuperAgentRuntimeForTest(runtime: SuperAgentRuntime): void {
  cached = runtime;
}

/** 仅供测试：读取当前缓存（未初始化返回 undefined） */
export function peekSuperAgentRuntime(): SuperAgentRuntime | undefined {
  return cached;
}

/** 领域层再导出（路由层避免深层导入） */
export { createDomainStore };
