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
import { createWorkerProvider, workerThreadOf } from './workerProvider';
import { createAssignmentsPart } from './assignmentsPart';
import { createReplyPort } from './replyCore';
import { createDeliveryPort, type DeliveryPort } from './deliveryPort';
import { beginRunInstance, type RunInstance } from './runInstance';
import {
  createHeadlessEventBus,
  createHeadlessEventLog,
  type HeadlessEventBus,
} from './eventsCore';
import { createSourcesFeed, type SourceChannel, type SourcesFeed } from './sourcesFeed';
import { createEvalDriver } from './evalDriver';
import { createPasses } from './passesCore';
import { createAssessmentEffectHandler } from './assessmentEffect';
import { runOrchestratorTurn } from './assessmentRunner';
import { buildOrchestratorTools } from './tools/mainTools';
import { buildExecutorTools, type ExecutorToolsHost } from './tools/executorTools';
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
  /** 投递幂等端口 */
  delivery: DeliveryPort;
  /** 本次运行实例（界面据 masterId 变化判定重启） */
  instance: RunInstance;
  /** 无头事件总线（事件先落库，窗口是否打开都能回放） */
  events: HeadlessEventBus;
  /** 来源摘要订阅源（视图同步读缓存，HTTP 读取路由触发刷新） */
  sources: SourcesFeed;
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
  /** 取某工单的工作目录（与执行器同一推导规则，只读展示用） */
  ticketDirectoryOf(ticket: Ticket): string;
  /** 取合并后的全部健康项（数据库记录 + 内存注册表） */
  allHealth(): Array<{ name: string; state: 'ready' | 'error' | 'starting'; detail?: string; at: number }>;
  /** 启动队列与执行器（进程启动后调用一次） */
  start(): void;
  /** 优雅关停（停止派发并等在跑任务） */
  stop(): Promise<void>;
  /** 状态目录锁是否已丢失（丢失后本实例不再接管新工作） */
  compromised(): boolean;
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

/** 评估批次超时时长（毫秒）：批次建立到 orchestrator 判定的窗口 */
const EVAL_TIMEOUT_MS = 10 * 60_000;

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

  /** 锁丢失状态：原因有值即表示本实例已让出状态目录；stop 在装配完成后挂上 */
  const compromise: { reason?: string; stop?: () => void } = {};

  const store = openSuperAgentStore(resolved, {
    onLockCompromised: (error) => {
      // info 锁被其他实例接管时立即停止接管新工作，避免两个进程同时写库
      compromise.reason = error.message;
      compromise.stop?.();
    },
  });
  const registry = openSubscriptionRegistry(store);

  /** worker 默认工作根缓存（异步解析一次，避免每轮重复读快照） */
  const workerRoot: { value?: string } = {};

  /**
   * 取 worker 默认工作根：IDE 当前工作区根优先，其次已注册窗口根。
   * info 必须在真实项目根上工作；解析不到时不缓存、不退回状态目录，交由调用方按失败处理
   * @returns 工作根绝对路径；解析不到返回 undefined
   */
  const readWorkerRoot = async (): Promise<string | undefined> => {
    if (workerRoot.value) {
      return workerRoot.value;
    }
    // info 优先工作区快照根
    try {
      const { readIdeWorkspaceRoot } = await import(
        '../../nodeServer/server/ideAsync/workspaceSnapshotStore'
      );
      const root = readIdeWorkspaceRoot();
      if (typeof root === 'string' && root.trim()) {
        workerRoot.value = root;
        return root;
      }
    } catch {
      // info 读取失败继续尝试窗口根
    }
    // info 快照无根时退回已注册的窗口根（IDE 主窗口持有项目）
    try {
      const { listRegisteredWindowRoots } = await import(
        '../../nodeServer/server/ideAsync/workspaceWindowRootRegistry'
      );
      const first = listRegisteredWindowRoots()[0];
      if (first && first.root.trim()) {
        workerRoot.value = first.root;
        return first.root;
      }
    } catch {
      // info 读取失败按未解析处理
    }
    return undefined;
  };

  /** 本次运行实例：换实例 id 并递增重启次数，供界面判定宿主已重启 */
  const instance = beginRunInstance(store.domain);

  /** 无头事件总线：领域事实先落库，再分发给当前订阅者 */
  const events = createHeadlessEventBus({ log: createHeadlessEventLog(store.db) });

  /** 来源摘要：同步路径只读缓存，刷新时惰性加载渠道服务（避免启动期拉入数据层） */
  const sources = createSourcesFeed({
    load: async () => {
      const { agentChannelService } = await import('../../../data/services/AgentChannelService');
      const rows = await agentChannelService.listChannels();
      return rows as unknown as SourceChannel[];
    },
  });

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
    /** 面板策略分片 */
    const sources = (readSettingsBlockOf(store.domain, 'source').policy ?? {}) as GateSettings['sources'];
    return {
      acceptMode: acceptMode === 'off' || acceptMode === 'auto' ? acceptMode : 'observe',
      enabledRules: Array.isArray(evalBlock.rules)
        ? (evalBlock.rules as Array<{ id?: unknown }>).flatMap((rule) =>
            typeof rule?.id === 'string' ? [{ id: rule.id }] : [],
          )
        : [],
      sources: {
        ...sources,
        // info 首页/面板发送者视为本机用户：ide 来源白名单缺省含 local-user（面板可改）
        ide: {
          ...sources.ide,
          allowed: [{ id: 'local-user', name: '本机用户' }],
        },
      },
    };
  };

  /** 回复端口：整个运行时共用一份，回执入队后立刻排成 reply effect */
  const replies = createReplyPort(store.domain);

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
  effects.handle('reply', replyEffectHandler(outbox), {
    // info 锁丢失后不再派发任何外发，待执行行留库等下一个持有者处理
    limit: () => (compromise.reason ? 0 : 1),
    retry: [5_000, 300_000],
  });

  // info 回执一旦入队就排出 reply effect，否则消息永远停在库里发不出去
  replies.onEnqueued((receiptId) => {
    effects.enqueue('reply', receiptId, {});
  });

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

  /** 派工与报告 part（执行器依赖它写状态；共用同一回复端口与事件总线） */
  const assignments = createAssignmentsPart({
    store: store.domain,
    replies,
    now: () => new Date().toISOString(),
    reaches: (ticket, triggerId) =>
      ticket.inputs.some((input) => input.kind === 'trigger' && input.triggerId === triggerId),
    isHumanTrigger: (triggerId) => store.getTrigger(triggerId)?.human === true,
    // info worker 工具与执行器兜底都走这个 part 报告：事件必须在此发出，否则对话流看不到进展
    emit: (input) => events.publish(input),
  });

  /** 工单工作目录 */
  const directoryOf = (ticket: Ticket): string =>
    `${resolved}/tickets/${ticket.id.slice(0, 12)}`;

  /** 投递幂等端口：跨重启按库内记账去重，本进程内按在飞与已确认集合去重 */
  const delivery = createDeliveryPort({ store: store.domain });

  /** 执行体：每张工单一个 IDE 无头线程，工具集限定为 Executor 那六个 */
  const provider: ExecutorProvider = createWorkerProvider({
    threadOf: workerThreadOf,
    directoryOf,
    onError: (detail) =>
      healthBoard.claim('worker').set({ state: 'error', detail, at: new Date().toISOString() }),
    // info 派发由聊天层实现：以无头策略注入工具与提示，等一轮结束
    dispatchTurn: async (input) => {
      const { dispatchHeadlessWorkerTurn } = await import('./workerTurnBridge');
      return dispatchHeadlessWorkerTurn(input);
    },
    stopThread: async (threadId) => {
      const { stopHeadlessWorkerThread } = await import('./workerTurnBridge');
      await stopHeadlessWorkerThread(threadId);
    },
    toolsOf: (ticket) => buildExecutorTools(executorToolsHostOf(ticket)),
  });

  /** 执行器 */
  const executor = createExecutor({
    store: store.domain,
    effects,
    slots,
    assignments,
    provider,
    health: healthBoard.claim('worker'),
    settings: () => ({
      // info 无 prepare 命令时 worker 必须落在真实项目根，不能落在 super-agent 状态目录
      directoryRoot: workerRoot.value ?? resolved,
      prepareCommand: String(readSettingsBlockOf(store.domain, 'execution').prepareCommand ?? ''),
      blockedCommands: [],
    }),
    // info 真实工作根异步解析后供每轮使用（IDE 工作区根优先）
    resolveWorkspaceRoot: readWorkerRoot,    paused: isPaused,
    closing: () => compromise.reason !== undefined,
    directoryOf,
    delivery,
  });

  /** 构造某工单的 Executor 工具集宿主 */
  const executorToolsHostOf = (ticket: Ticket): ExecutorToolsHost => ({
    ticket,
    store,
    domain: store.domain,
    registry,
    replies,
    assignments,
    requestPass: () => effects.kick(),
  });

  /** 构造视图输入 */
  const viewHost = (now = new Date()): ViewHost => {
    const nowIso = now.toISOString();
    // info 来源摘要来自缓存（HTTP 读取路由会先刷新），同步路径不阻塞
    const feed = sources.current();
    return {
      store: store.domain,
      running: countRunning(store.domain.listOpenTickets()),
      maxWorkers: maxWorkers(),
      paused: isPaused(),
      configured: true,
      sources: feed.sources,
      anyoneAllowed: feed.anyoneAllowed,
      policyVersion: store.domain.getValue('policy.version') ?? 'mandate-v1',
      since: new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString(),
      now: nowIso,
    };
  };

  /** Engine：领域状态唯一写入者（接单/重试后真正启动派工，stop 时停 worker） */
  const engine = createEngine({
    store,
    domain: store.domain,
    registry,
    settings: settingsOf,
    now: () => new Date().toISOString(),
    replies,
    startAssignment: (ticket, assignmentId) => executor.start(ticket, assignmentId),
    stopAssignment: (ticket, reason) => executor.stop(ticket, reason),
    emit: (input) => {
      events.publish(input);
    },
  });

  /** 评估驱动：pending Trigger → gate → 合批建评估（assessment handler 负责 orchestrator 轮） */
  const evalDriver = createEvalDriver({
    base: store,
    store: store.domain,
    settings: settingsOf,
    policyVersion: () => store.domain.getValue('policy.version') ?? 'mandate-v1',
    evalTimeoutMs: () => EVAL_TIMEOUT_MS,
    now: () => new Date().toISOString(),
    onEvaluation: (evaluation) => {
      // info 评估一旦建立即入队 assessment effect：explicit 与 inferred 都走 orchestrator 轮
      effects.enqueue('assessment', evaluation.id, { triggerId: evaluation.id });
    },
  });

  // info assessment effect：读评估批次 → orchestrator 无头轮（真实模型）→ 工具决定落库
  effects.handle(
    'assessment',
    createAssessmentEffectHandler({
      engine,
      findEvaluation: (evaluationId) => store.domain.listEvals().find((item) => item.id === evaluationId),
      tools: () =>
        buildOrchestratorTools({
          engine,
          store,
          domain: store.domain,
          registry,
          requestPass: () => effects.kick(),
          now: () => new Date().toISOString(),
          paused: isPaused,
        }),
      dispatchTurn: (input) => runOrchestratorTurn(input, buildOrchestratorTools({
        engine,
        store,
        domain: store.domain,
        registry,
        requestPass: () => effects.kick(),
        now: () => new Date().toISOString(),
        paused: isPaused,
      })),
      now: () => new Date().toISOString(),
    }),
    {
      // info 锁丢失后不再发起模型轮，待执行行留库等下一个持有者处理
      limit: () => (compromise.reason ? 0 : 1),
      retry: [5_000, 300_000],
    },
  );

  /** passes 心跳：推进副作用 + 评估驱动（同一节拍，先 effect 后 eval） */
  const passes = createPasses({
    configured: () => true,
    closing: () => compromise.reason !== undefined,
    kickEffects: () => effects.kick(),
    evaluateDue: () => {
      if (isPaused()) {
        return;
      }
      evalDriver.pass();
    },
    reportHealth: (state) =>
      healthBoard.claim('passes').set({
        state: state.state,
        detail: state.detail,
        at: new Date(state.at).toISOString(),
      }),
  });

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
    delivery,
    instance,
    events,
    sources,
    isPaused,
    setPaused,
    maxWorkers,
    configured: () => true,
    viewHost,
    subscriptionsOf,
    pendingOf,
    ticketSession: (ticketId: string) => store.domain.getTicketSession(ticketId),
    ticketDirectoryOf: directoryOf,
    allHealth,
    start(): void {
      // info 上次进程在派发与确认之间退出时无法证明未送达，按已送达收敛后再恢复派工
      delivery.settleOnRestart();
      effects.start();
      executor.resume();
      passes.start();
    },
    async stop(): Promise<void> {
      passes.stop();
      await effects.drain();
    },
    compromised(): boolean {
      return compromise.reason !== undefined;
    },
  };

  // info 锁丢失后主动停派发：待执行行留库，等重新取得目录锁的实例接着处理
  compromise.stop = () => {
    healthBoard.claim('runtime').set({
      state: 'error',
      detail: compromise.reason ?? '状态目录锁已丢失',
      at: new Date().toISOString(),
    });
    passes.stop();
    void effects.drain();
  };
  // info 极早丢失（装配完成前）时补一次收尾，避免漏掉停止动作
  if (compromise.reason !== undefined) {
    compromise.stop();
  }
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
