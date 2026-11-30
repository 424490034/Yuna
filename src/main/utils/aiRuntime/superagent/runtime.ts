// info Super-agent 运行时装配：惰性打开领域库 + 订阅注册表 + 视图输入
// info 供 HTTP 路由层复用；单例，首个请求时初始化

import { openSuperAgentStore, type SuperAgentStore } from './storeCore';
import { openSubscriptionRegistry, type SubscriptionRegistry } from './subscriptionRegistry';
import { resolveSuperAgentStateDir } from './stateDir';
import { ticketStage } from './ticketCore';
import { createDomainStore } from './domainStore';
import { createEngine, type SuperAgentEngine } from './engine';
import { readSettingsBlockOf } from './settingsStore';
import { createHealthBoard, type HealthBoard } from './healthBoard';
import { createEffectsStore } from './effectsStore';
import { createEffects, type Effects } from './effectsCore';
import { createOutbox, replyEffectHandler, type Outbox } from './outboxCore';
import { createChannelSender } from './channelSender';
import { createWorkerSlots, type WorkerSlots } from './executorSlots';
import { createExecutor, type Executor, type ExecutorProvider } from './executorCore';
import { createAssignmentsPart } from './assignmentsPart';
import { createReplyPort } from './replyCore';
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
  /** 副作用队列 */
  effects: Effects;
  /** 健康项注册表 */
  health: HealthBoard;
  /** 外发端口 */
  outbox: Outbox;
  /** worker 槽位 */
  slots: WorkerSlots;
  /** 执行器 */
  executor: Executor;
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
  /** 取合并后的全部健康项（数据库记录 + 内存注册表） */
  allHealth(): Array<{ name: string; state: 'ready' | 'error' | 'starting'; detail?: string; at: number }>;
  /** 启动队列与执行器（进程启动后调用一次） */
  start(): void;
  /** 优雅关停（停止派发并等在跑任务） */
  stop(): Promise<void>;
}

/** 单例缓存 */
let cached: SuperAgentRuntime | undefined;

/** 渠道适配器查找函数（由渠道层在启动期注入，避免本模块反向依赖数据层） */
let channelAdapterOf: ((key: string) => { send(message: unknown): Promise<unknown> } | undefined) | undefined;

/**
 * 注入渠道适配器查找函数。
 * @param lookup 查找函数；不注入时外发按「不再监听该会话」处理
 */
export function setChannelAdapterLookup(
  lookup: (key: string) => { send(message: unknown): Promise<unknown> } | undefined,
): void {
  channelAdapterOf = lookup;
}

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

  /**
   * 取全部健康项：数据库记录 + 内存注册表（后者覆盖同名项）。
   * @returns 健康项列表
   */
  const allHealth = (): Array<{
    name: string;
    state: 'ready' | 'error' | 'starting';
    detail?: string;
    at: number;
  }> => {
    const merged = new Map(
      store.domain.listHealth().map((record) => [record.name, record] as const),
    );
    for (const [name, health] of Object.entries(healthBoard.all)) {
      merged.set(name, {
        name,
        state: health.state,
        ...(health.detail ? { detail: health.detail } : {}),
        at: health.at ? Date.parse(health.at) : Date.now(),
      });
    }
    return [...merged.values()];
  };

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

  /** 健康项注册表（HTTP 与各模块共用，单写者） */
  const healthBoard = createHealthBoard();

  /** 副作用队列（六种 kind 各自认领健康项） */
  const effects = createEffects({
    store: createEffectsStore(store.db),
    claimHealth: (kind) => healthBoard.claim(kind),
  });

  /** 外发端口：会话键解析回渠道后经适配器发送 */
  const outbox = createOutbox({
    store: store.domain,
    sender: createChannelSender((type, account) => channelAdapterOf?.(`${type}:${account}`)),
  });
  effects.handle('reply', replyEffectHandler(outbox), { limit: () => 1, retry: [5_000, 300_000] });

  /** worker 槽位 */
  const slots = createWorkerSlots({
    running: () => countRunning(store.domain.listOpenTickets()) > 0
      ? store.domain
          .listOpenTickets()
          .filter((ticket) => ticket.assignments.at(-1)?.state === 'running')
          .map((ticket) => ticket.id)
      : [],
    max: maxWorkers,
  });

  /** 派工与报告 part（执行器依赖它写状态） */
  const assignments = createAssignmentsPart({
    store: store.domain,
    replies: createReplyPort(store.domain),
    now: () => new Date().toISOString(),
    reaches: (ticket, triggerId) =>
      ticket.inputs.some((input) => input.kind === 'trigger' && input.triggerId === triggerId),
    isHumanTrigger: (triggerId) => store.getTrigger(triggerId)?.human === true,
  });

  /** 执行体：具体 worker 由 IDE 对话轮次承接，此处只登记端口；不可用时降级为拒绝 */
  const provider: ExecutorProvider = {
    async prepare(): Promise<void> {
      // info 目录准备由 worker 侧的工作区机制承担
    },
    async launch(): Promise<void> {
      throw new Error('No executor provider is installed; the worker session cannot be started');
    },
    async deliver(): Promise<void> {
      throw new Error('No executor provider is installed; inputs cannot be delivered');
    },
    async stop(): Promise<void> {
      // info 无 worker 会话时无需停止
    },
  };

  /** 执行器 */
  const executor = createExecutor({
    store: store.domain,
    effects,
    slots,
    assignments,
    provider,
    health: healthBoard.claim('worker'),
    settings: () => ({
      directoryRoot: resolved,
      prepareCommand: String(readSettingsBlockOf(store.domain, 'execution').prepareCommand ?? ''),
      blockedCommands: [],
    }),
    paused: isPaused,
    closing: () => false,
    directoryOf: (ticket) => `${resolved}/tickets/${ticket.id.slice(0, 12)}`,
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
      // info Source 注册表在阶段 5 接入；当前无来源时页面显示「没有启用的来源」引导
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
    effects,
    health: healthBoard,
    outbox,
    slots,
    executor,
    isPaused,
    setPaused,
    maxWorkers,
    configured: () => true,
    viewHost,
    subscriptionsOf,
    pendingOf,
    ticketSession: (ticketId: string) => store.domain.getTicketSession(ticketId),
    allHealth,
    start(): void {
      effects.start();
      executor.resume();
    },
    async stop(): Promise<void> {
      await effects.drain();
    },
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
