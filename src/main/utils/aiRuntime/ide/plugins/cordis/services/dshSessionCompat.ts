/**
 * dshSessionCompat — DSH 插件会话面兼容层。
 *
 * 背景：DSH 生态插件通过 `exec.agent.session.append(type, data)` 写事件溯源会话日志，
 * 而 IDE 的会话模型不是事件日志。为了让这些插件不改一行代码即可运行，
 * 本层提供最小 `agent.session` 兼容面：把已知事件类型投影为宿主可消费的上下文文本，
 * 交给 IDE 既有「钩子附加上下文」管道在下一 step 注入模型。
 *
 * 口径：
 *   - 已识别事件（todo/write）投影为结构化任务清单文本
 *   - 未识别事件按通用 JSON 投影（保证插件行为可见，不静默丢弃）
 *   - 会话作用域由调用方传入（IDE 的 threadId），空作用域时只记录不注入
 */
import { AsyncLocalStorage } from 'node:async_hooks';

import {
  buildHookContextScopeKey,
  enqueueHookAdditionalContext,
} from '../../../hooks/hookContextCore';
import { aiLogger } from '../../../../../logger';

/** DSH 会话事件（type + data） */
interface DshSessionEvent {
  /** 事件类型（如 todo/write） */
  type: string;
  /** 事件数据 */
  data?: unknown;
}

/** 已提交的会话事件（官方 SessionEvent 契约：type/seq/time/data + 可选 surface 元数据） */
export interface DshSessionRecordedEvent {
  /** 事件类型 */
  type: string;
  /** 单调连续的日志序号（等于提交前日志长度） */
  seq: number;
  /** 提交时间戳（毫秒） */
  time: number;
  /** 事件数据 */
  data?: unknown;
  /** 事件来源序号（官方 surface 元数据） */
  sourceEventSeqs?: readonly number[];
  /** surface 操作标记（官方 replace/remove 等） */
  surfaceOp?: unknown;
}

/** 会话事件广播器（cordisEventBus 注册：把门面记录的事件派发到 session/event 总线） */
type DshSessionEventBroadcaster = (
  session: DshAgentSessionFacade,
  event: DshSessionRecordedEvent,
) => void;

/** 跨 chunk 共享的事件广播器挂载键 */
const SESSION_BROADCASTER_GLOBAL_KEY = '__yuna_dsh_session_event_broadcaster__';

/** 跨 chunk 共享的会话内部控制面挂载键（Symbol.for 保证不同 chunk 副本取到同一控制器） */
const SESSION_CONTROLLER_KEY = Symbol.for('yuna.dsh.session.controller');

/** 会话内部控制面（记录日志与广播分离，宿主事件不进入插件上下文投影） */
interface DshSessionController {
  /** 仅记录事件到日志并返回冻结事件（不投影、不广播） */
  record: (input: {
    type: string;
    data?: unknown;
    surfaceOp?: unknown;
    sourceEventSeqs?: unknown;
  }) => DshSessionRecordedEvent;
  /** 插件 session.append 入口：记录 + 上下文投影 + 广播 */
  appendPluginEvent: (type: string, data?: unknown, opts?: { surfaceOp?: unknown; sourceEventSeqs?: unknown }) => DshSessionRecordedEvent;
}

/** 模型可见消息事件类型（官方 surface 节点来源） */
const SURFACE_EVENT_TYPES: ReadonlySet<string> = new Set([
  'system/message',
  'developer/message',
  'user/message',
  'assistant/message',
  'tool/result',
]);

/**
 * 递归深冻结值（日志事件对外不可变）
 *
 * @param value 待冻结值
 * @returns 同一引用（已冻结）
 */
function deepFreezeValue<T>(value: T): T {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) {
    return value;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      deepFreezeValue(item);
    }
    return Object.freeze(value) as unknown as T;
  }
  for (const key of Object.keys(value as Record<string, unknown>)) {
    deepFreezeValue((value as Record<string, unknown>)[key]);
  }
  return Object.freeze(value);
}

/**
 * 克隆会话事件数据（隔离调用方后续修改；不可克隆值原样返回后续冻结）
 *
 * @param value 原始值
 * @param seen 循环引用防护
 * @returns 克隆值
 */
function cloneSessionValue(value: unknown, seen: WeakMap<object, unknown> = new WeakMap()): unknown {
  if (!value || typeof value !== 'object') {
    return value;
  }
  if (seen.has(value)) {
    return seen.get(value);
  }
  if (Array.isArray(value)) {
    const copy: unknown[] = [];
    seen.set(value, copy);
    for (const item of value) {
      copy.push(cloneSessionValue(item, seen));
    }
    return copy;
  }
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) {
    return value;
  }
  const copy: Record<string, unknown> = {};
  seen.set(value, copy);
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (item === undefined) {
      continue;
    }
    copy[key] = cloneSessionValue(item, seen);
  }
  return copy;
}

/**
 * 把消息类事件投影为模型消息
 *
 * @param event 会话事件
 * @returns 派生消息；非消息事件返回 null
 */
function deriveSessionEventMessage(event: DshSessionRecordedEvent): unknown {
  const data = event.data as Record<string, unknown> | null | undefined;
  switch (event.type) {
    case 'user/message':
      return data ?? null;
    case 'system/message':
    case 'developer/message':
    case 'assistant/message': {
      const message = data?.message as { content?: unknown } | undefined;
      if (!message || (Array.isArray(message.content) && message.content.length === 0)) {
        return null;
      }
      return message;
    }
    case 'tool/result': {
      return (data?.message as unknown) ?? null;
    }
    default:
      return null;
  }
}

/**
 * 折叠请求头事件（官方 requestHeader：最后一条 request/header 的 header）
 *
 * @param log 会话事件日志
 * @returns 最新请求头；无事件返回 undefined
 */
function foldSessionRequestHeader(log: readonly DshSessionRecordedEvent[]): unknown {
  let header: unknown;
  for (const event of log) {
    if (event.type === 'request/header') {
      header = (event.data as Record<string, unknown> | undefined)?.header;
    }
  }
  return header;
}

/**
 * 折叠请求路由上下文（官方 requestContext：最后一条 request/context 的数据）
 *
 * @param log 会话事件日志
 * @returns 最新路由上下文；无事件返回 undefined
 */
function foldSessionRequestContext(log: readonly DshSessionRecordedEvent[]): unknown {
  let context: unknown;
  for (const event of log) {
    if (event.type === 'request/context' && event.data && typeof event.data === 'object') {
      context = deepFreezeValue(cloneSessionValue(event.data) as Record<string, unknown>);
    }
  }
  return context;
}

/**
 * 折叠历史工具声明（返回不可变的 tools/updates 快照）
 *
 * @param log 会话事件日志
 * @returns 不可变的 tools/updates 快照
 */
function foldSessionToolHistory(
  log: readonly DshSessionRecordedEvent[],
): Readonly<{ tools: readonly unknown[]; updates: readonly unknown[] }> {
  const headers = new Map<number, unknown[]>();
  let declared = new Map<string, unknown>();
  let active: unknown[] = [];
  let available = new Set<string>();
  let baselineSeq: number | undefined;
  let history: { tools: readonly unknown[]; updates: readonly unknown[] } = { tools: [], updates: [] };
  for (const event of log) {
    if (event.type === 'request/header') {
      const data = event.data as { header?: { tools?: unknown[] } } | undefined;
      const tools = Array.isArray(data?.header?.tools) ? data.header.tools : [];
      headers.set(event.seq, tools);
      const redeclared = tools.some((tool) => {
        const name = (tool as { name?: string } | undefined)?.name ?? '';
        const before = declared.get(name);
        return before !== undefined && JSON.stringify(before) !== JSON.stringify(tool);
      });
      const reason = (event.data as { reason?: unknown } | undefined)?.reason;
      const startsSeries = (event.data as { startsSeries?: unknown } | undefined)?.startsSeries;
      if (baselineSeq === undefined || reason === 'series' || startsSeries || redeclared) {
        baselineSeq = event.seq;
        declared = new Map(tools.map((tool) => [(tool as { name?: string } | undefined)?.name ?? '', tool]));
        history = {
          tools,
          updates: [],
        };
        available = new Set(tools.map((tool) => (tool as { name?: string } | undefined)?.name ?? ''));
      }
      active = tools;
    } else if (event.type === 'developer/message') {
      const data = event.data as { message?: { id?: unknown; content?: unknown[] }; headerSeq?: number } | undefined;
      const message = data?.message;
      if (!message || !Array.isArray(message.content)) {
        continue;
      }
      const definitions = data?.headerSeq === undefined ? [] : (headers.get(data.headerSeq) ?? []);
      const additions: unknown[] = [];
      for (const block of message.content) {
        const record = block as { type?: string; toolName?: string } | undefined;
        if (record?.type !== 'tool-addition') {
          if (record?.type === 'tool-removal' && typeof record.toolName === 'string') {
            available.delete(record.toolName);
          }
          continue;
        }
        const tool = definitions.find(
          (item) => (item as { name?: string } | undefined)?.name === record.toolName,
        );
        if (tool === undefined) {
          continue;
        }
        additions.push(tool);
        if (typeof record.toolName === 'string') {
          declared.set(record.toolName, tool);
          available.add(record.toolName);
        }
      }
      history = {
        tools: history.tools,
        updates: [
          ...history.updates,
          {
            messageId: message.id,
            additions,
          },
        ],
      };
    }
  }
  if (
    active.length !== available.size ||
    active.some((tool) => !available.has((tool as { name?: string } | undefined)?.name ?? ''))
  ) {
    return deepFreezeValue({ tools: active, updates: [] });
  }
  return deepFreezeValue(history);
}

/** 待办条目（todo/write 事件形状） */
interface DshTodoItem {
  /** 任务内容 */
  content?: unknown;
  /** 任务状态 */
  status?: unknown;
}

/** 会话作用域解析器（返回当前 IDE 会话线程 id；无会话时返回 null） */
export type DshSessionScopeResolver = () => string | null;

/** 会话工作目录解析器（返回当前会话工作区绝对路径；无工作区时返回 null） */
export type DshSessionCwdResolver = () => string | null;

/** 会话消息投递器（返回是否成功入队） */
export type DshAgentMessageDeliverer = (
  mode: 'followup' | 'steer' | 'inject',
  text: string,
) => boolean;

/** 模块级作用域解析器 */
let scopeResolver: DshSessionScopeResolver = () => null;

/** 模块级工作目录解析器 */
let cwdResolver: DshSessionCwdResolver = () => null;

/** 模块级消息投递器（宿主轮次执行期注入） */
let deliverer: DshAgentMessageDeliverer = () => false;

/** 工具执行期会话作用域（ALS：并行工具调用各自持有，互不覆盖） */
const execScope = new AsyncLocalStorage<{ threadId: string | null; cwd: string | null }>();

/**
 * 在指定会话作用域内执行（插件工具执行期包裹调用，替代模块级单例注入）
 *
 * @param scope 会话线程 id 与工作区根
 * @param task 待执行任务
 * @returns 任务结果
 */
export function runWithDshSessionScope<T>(
  scope: { threadId: string | null; cwd: string | null },
  task: () => T,
): T {
  return execScope.run(scope, task);
}

/** 读取当前会话线程 id（ALS 优先，全局 resolver 兜底） */
export function currentDshSessionThreadId(): string | null {
  return currentSessionThreadId();
}

/** 读取当前会话线程 id（模块内部用） */
function currentSessionThreadId(): string | null {
  const stored = execScope.getStore();
  if (stored) {
    return stored.threadId;
  }
  return scopeResolver();
}

/** 读取当前会话工作目录（ALS 优先，全局 resolver 兜底） */
function currentSessionCwd(): string | null {
  const stored = execScope.getStore();
  if (stored) {
    return stored.cwd;
  }
  return cwdResolver();
}

/**
 * 注册会话作用域解析器（宿主初始化时注入）
 *
 * @param resolver 作用域解析器
 */
export function configureDshSessionScopeResolver(resolver: DshSessionScopeResolver): void {
  scopeResolver = resolver;
}

/**
 * 注册会话工作目录解析器（插件 exec 面需要 header.cwd 推断相对路径基准）
 *
 * @param resolver 工作目录解析器
 */
export function configureDshSessionCwdResolver(resolver: DshSessionCwdResolver): void {
  cwdResolver = resolver;
}

/**
 * 注册消息投递器（宿主轮次执行期注入；插件 Agent.followup|steer|inject 走此通道）
 *
 * @param next 投递器；null 表示卸下
 */
export function configureDshAgentMessageDeliverer(
  next: DshAgentMessageDeliverer | null,
): void {
  deliverer = next ?? (() => false);
}

/**
 * 把 todo/write 事件投影为任务清单文本
 *
 * @param data 事件数据
 * @returns 投影文本；数据非法时 null
 */
function renderTodoWrite(data: unknown): string | null {
  const todos = (data as { todos?: unknown } | null)?.todos;
  if (!Array.isArray(todos) || todos.length === 0) {
    return null;
  }
  const lines = todos.map((raw) => {
    const item = (raw ?? {}) as DshTodoItem;
    const content = typeof item.content === 'string' ? item.content : '';
    const status = typeof item.status === 'string' ? item.status : 'pending';
    const mark = status === 'completed' ? '[x]' : status === 'in_progress' ? '[~]' : '[ ]';
    return `- ${mark} ${content}`;
  });
  return ['【任务清单】', ...lines].join('\n');
}

/**
 * 把任意事件投影为文本（已知类型优先，未知类型回退 JSON）
 *
 * @param event 会话事件
 * @returns 投影文本；无法投影时 null
 */
function renderSessionEvent(event: DshSessionEvent): string | null {
  if (event.type === 'todo/write') {
    return renderTodoWrite(event.data);
  }
  try {
    return [`【插件事件 ${event.type}】`, JSON.stringify(event.data, null, 2)].join('\n');
  } catch {
    return `【插件事件 ${event.type}】`;
  }
}

/**
 * 把会话事件投影为钩子附加上下文（作用域为空时只记录不注入）
 *
 * @param event 会话事件
 * @param threadId 目标会话线程 id（null 时跳过）
 */
function projectSessionEventToContext(event: DshSessionEvent, threadId: string | null): void {
  const rendered = renderSessionEvent(event);
  if (!rendered || !threadId) {
    return;
  }
  enqueueHookAdditionalContext(buildHookContextScopeKey({ threadId }), [rendered]);
}

/** 兼容的 DSH 会话面 */
export interface DshSessionCompat {
  /**
   * 追加一条会话事件（投影为下一 step 的附加上下文）
   *
   * @param type 事件类型
   * @param data 事件数据
   */
  append(type: string, data?: unknown): void;
}

/**
 * 创建 DSH 会话兼容面（插件 exec.agent.session 使用）
 *
 * @returns 会话兼容对象
 */
export function createDshSessionCompat(): DshSessionCompat {
  return {
    append(type: string, data?: unknown): void {
      // info 无活动会话时只记录投影结果（不注入，避免跨会话串扰）
      projectSessionEventToContext({ type, data }, currentSessionThreadId());
    },
  };
}

/**
 * 注册会话事件广播器（cordisEventBus 模块加载时注入；跨 chunk 共享）
 *
 * @param next 广播器；null 卸下
 */
export function configureDshSessionEventBroadcaster(
  next: DshSessionEventBroadcaster | null,
): void {
  const container = readCompatGlobal() as unknown as Record<string, unknown>;
  if (next) {
    container[SESSION_BROADCASTER_GLOBAL_KEY] = next;
  } else {
    delete container[SESSION_BROADCASTER_GLOBAL_KEY];
  }
}

/** 读取当前会话事件广播器 */
function readSessionBroadcaster(): DshSessionEventBroadcaster | undefined {
  return (readCompatGlobal() as unknown as Record<string, unknown>)[
    SESSION_BROADCASTER_GLOBAL_KEY
  ] as DshSessionEventBroadcaster | undefined;
}

/**
 * 读取门面会话内部控制器（跨 chunk 副本经 Symbol.for 共享同一控制器）
 *
 * @param session 会话门面
 * @returns 控制器；非门面对象返回 undefined
 */
function readSessionController(session: object): DshSessionController | undefined {
  return (session as unknown as Record<symbol, unknown>)[SESSION_CONTROLLER_KEY] as
    | DshSessionController
    | undefined;
}

/** DSH 代理活动状态（官方载荷口径：仅 idle / running 两态） */
export type DshAgentStatus = 'idle' | 'running';

/** 会话兼容面（append + header；header 供插件推断会话标识与相对路径基准） */
export interface DshAgentSessionFacade extends DshSessionCompat {
  /** 会话 id（等于 IDE 线程 id；插件按 session.id 做登记/比对） */
  id: string;
  /** 会话头（缺失字段不伪造） */
  header: { id?: string; cwd?: string };
  /** 继承事件数（宿主无 fork 继承，恒 0） */
  inheritedEventCount: number;
  /** 首个可发布事件序号（宿主会话从 0 开始） */
  firstLiveSeq: number;
  /** 首个本生命周期事件序号（宿主会话从 0 开始） */
  firstLifecycleSeq: number;
  /** 当前日志长度即下一事件序号（官方 seq = log.length 连续性契约） */
  readonly seq: number;
  /** 同步通知期间正在发布的批次事件（非发布期 undefined） */
  readonly currentBatchPublication: DshSessionRecordedEvent | undefined;
  /**
   * 追加一条会话事件（记录日志 + 上下文投影 + 广播 session/event）
   *
   * @param type 事件类型
   * @param data 事件数据
   * @param opts 可选 surface 元数据（surfaceOp/sourceEventSeqs）
   * @returns 已提交的冻结事件
   */
  append: (
    type: string,
    data?: unknown,
    opts?: { surfaceOp?: unknown; sourceEventSeqs?: unknown },
  ) => DshSessionRecordedEvent;
  /**
   * 当前生效的请求头（官方口径：无 header 折叠时为 undefined）
   *
   * @returns 最新 request/header 折叠结果
   */
  requestHeader: () => unknown;
  /**
   * 最新路由上下文（官方 request/context 折叠）
   *
   * @returns 最新路由上下文或 undefined
   */
  requestContext: () => unknown;
  /**
   * 历史工具声明快照（官方 toolHistory 消费面）
   *
   * @returns 不可变的 tools/updates 快照
   */
  toolHistory: () => Readonly<{ tools: readonly unknown[]; updates: readonly unknown[] }>;
  /**
   * 落盘刷新（宿主会话非事件日志模型，按空操作处理）
   *
   * @returns 完成信号
   */
  flush: () => Promise<void>;
  /**
   * 会话事件溯源面（官方 session.surface 只读视图）
   *
   * dsh-agent-instructions 等官方行包在 pre-step 回读 surface.nodes 找 baseline
   * source（index.js:1274）；投影注册表与压缩插件消费 nodes/generation/派生消息。
   */
  surface: {
    /** 模型可见事件序号（按日志顺序） */
    readonly nodes: readonly number[];
    /** 系统消息节点 */
    readonly systemNodes: readonly { seq: number; isEmpty: boolean }[];
    /** 位置替换代数（单调递增） */
    readonly contentGeneration: number;
    /** 替换代数（单调递增） */
    readonly replaceGeneration: number;
    /**
     * 把事件投影为模型消息
     *
     * @param event 会话事件
     * @returns 派生消息；非消息事件返回 null
     */
    deriveEventMessage: (event: DshSessionRecordedEvent | undefined) => unknown;
  };
  /**
   * 会话事件读取（官方 eventAt(seq) 消费面）
   *
   * @param seq 事件序号
   * @returns 冻结事件；越界返回 undefined
   */
  eventAt: (seq: number) => DshSessionRecordedEvent | undefined;
  /**
   * 读取半开区间事件快照（官方 snapshotEvents(from, toExclusive) 消费面）
   *
   * @param fromSeq 起始序号（含）
   * @param toSeqExclusive 结束序号（不含）
   * @returns 冻结事件数组
   */
  snapshotEvents: (fromSeq?: number, toSeqExclusive?: number) => readonly DshSessionRecordedEvent[];
  /**
   * 本会话自有事件（官方 ownEvents：跳过 fork 继承前缀）
   *
   * @returns 冻结事件数组
   */
  ownEvents: () => readonly DshSessionRecordedEvent[];
  /**
   * 判断序号是否属于本会话自有后缀（官方 isOwnSeq）
   *
   * @param seq 事件序号
   * @returns 是否自有事件
   */
  isOwnSeq: (seq: number) => boolean;
  /**
   * 派生模型可见消息历史（官方 deriveMessages 消费面）
   *
   * @returns 派生的消息数组
   */
  deriveMessages: () => readonly unknown[];
  /**
   * 派生单条事件消息（官方 deriveEventMessage 消费面）
   *
   * @param event 会话事件
   * @returns 派生消息或 null
   */
  deriveEventMessage: (event: DshSessionRecordedEvent | undefined) => unknown;
}

/**
 * 创建门面会话对象（append-only 日志 + 官方 Session 契约面）
 *
 * @param threadId 会话线程 id
 * @param cwd 会话工作区根
 * @returns 门面会话
 */
function createFacadeSession(threadId: string, cwd?: string | null): DshAgentSessionFacade {
  /** 追加式事件日志（下标即 seq） */
  const log: DshSessionRecordedEvent[] = [];
  /** 全量快照缓存（append 后失效） */
  let fullSnapshot: readonly DshSessionRecordedEvent[] | undefined;
  /** 当前正在同步广播的事件（官方 currentBatchPublication） */
  let batchPublication: DshSessionRecordedEvent | undefined;

  /**
   * 记录一条事件到日志（分配连续 seq 与 time，冻结后入日志）
   *
   * @param input 事件输入
   * @returns 已提交冻结事件
   */
  const record = (input: {
    type: string;
    data?: unknown;
    surfaceOp?: unknown;
    sourceEventSeqs?: unknown;
  }): DshSessionRecordedEvent => {
    const event: DshSessionRecordedEvent = {
      type: input.type,
      seq: log.length,
      time: Date.now(),
      ...(input.data !== undefined
        ? { data: deepFreezeValue(cloneSessionValue(input.data)) }
        : {}),
      ...(Array.isArray(input.sourceEventSeqs)
        ? { sourceEventSeqs: deepFreezeValue([...input.sourceEventSeqs]) }
        : {}),
      ...(input.surfaceOp !== undefined
        ? { surfaceOp: deepFreezeValue(cloneSessionValue(input.surfaceOp)) }
        : {}),
    };
    deepFreezeValue(event);
    log.push(event);
    fullSnapshot = undefined;
    return event;
  };

  const session: DshAgentSessionFacade = {
    // info 官方 Session 带 id：插件常以 session.id 登记/比对（缺失会传成 "undefined"）
    id: threadId,
    header: {
      ...(threadId ? { id: threadId } : {}),
      ...(cwd ? { cwd } : {}),
    },
    inheritedEventCount: 0,
    firstLiveSeq: 0,
    firstLifecycleSeq: 0,
    get seq(): number {
      return log.length;
    },
    get currentBatchPublication(): DshSessionRecordedEvent | undefined {
      return batchPublication;
    },
    append(
      type: string,
      data?: unknown,
      opts?: { surfaceOp?: unknown; sourceEventSeqs?: unknown },
    ): DshSessionRecordedEvent {
      const event = record({
        type,
        ...(data !== undefined ? { data } : {}),
        ...(opts?.surfaceOp !== undefined ? { surfaceOp: opts.surfaceOp } : {}),
        ...(opts?.sourceEventSeqs !== undefined
          ? { sourceEventSeqs: opts.sourceEventSeqs }
          : {}),
      });
      // info 插件写入的事件仍投影为下一 step 的附加上下文（保持既有行为）
      projectSessionEventToContext({ type: event.type, data: event.data }, threadId);
      // info 广播 session/event（官方 append 后同步通知监听器）
      const broadcaster = readSessionBroadcaster();
      if (broadcaster) {
        batchPublication = event;
        try {
          broadcaster(session, event);
        } catch (error) {
          aiLogger.warn(
            `[cordis] session/event broadcast failed for "${threadId}": ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        } finally {
          batchPublication = undefined;
        }
      }
      return event;
    },
    // info 压缩引擎在 pre-step 读 session.requestHeader()，缺失会直接抛 TypeError
    requestHeader: (): unknown => foldSessionRequestHeader(log),
    requestContext: (): unknown => foldSessionRequestContext(log),
    toolHistory: () => foldSessionToolHistory(log),
    // info 插件落盘刷新：宿主会话不是事件日志模型，按空操作完成
    flush: (): Promise<void> => Promise.resolve(),
    surface: {
      get nodes(): readonly number[] {
        const nodes: number[] = [];
        for (const event of log) {
          if (SURFACE_EVENT_TYPES.has(event.type)) {
            nodes.push(event.seq);
          }
        }
        return Object.freeze(nodes);
      },
      get systemNodes(): readonly { seq: number; isEmpty: boolean }[] {
        const nodes: { seq: number; isEmpty: boolean }[] = [];
        for (const event of log) {
          if (event.type !== 'system/message') {
            continue;
          }
          const content = (event.data as { message?: { content?: unknown } } | undefined)?.message
            ?.content;
          nodes.push({ seq: event.seq, isEmpty: !Array.isArray(content) || content.length === 0 });
        }
        return Object.freeze(nodes);
      },
      get contentGeneration(): number {
        return 0;
      },
      get replaceGeneration(): number {
        return 0;
      },
      deriveEventMessage(event: DshSessionRecordedEvent | undefined): unknown {
        return event ? deriveSessionEventMessage(event) : null;
      },
    },
    eventAt: (seq: number): DshSessionRecordedEvent | undefined => log[seq],
    snapshotEvents: (
      fromSeq = 0,
      toSeqExclusive = log.length,
    ): readonly DshSessionRecordedEvent[] => {
      if (fromSeq === 0 && toSeqExclusive === log.length) {
        fullSnapshot ??= Object.freeze([...log]);
        return fullSnapshot;
      }
      return Object.freeze(log.slice(fromSeq, toSeqExclusive));
    },
    ownEvents: (): readonly DshSessionRecordedEvent[] => Object.freeze([...log]),
    isOwnSeq: (seq: number): boolean => seq >= 0 && seq < log.length,
    deriveMessages: (): readonly unknown[] => {
      const messages: unknown[] = [];
      for (const event of log) {
        if (!SURFACE_EVENT_TYPES.has(event.type)) {
          continue;
        }
        const message = deriveSessionEventMessage(event);
        if (message) {
          messages.push(message);
        }
      }
      return Object.freeze(messages);
    },
    deriveEventMessage: (event: DshSessionRecordedEvent | undefined): unknown =>
      event ? deriveSessionEventMessage(event) : null,
  };
  // info 内部控制器挂 Symbol.for 键：cordisEventBus 跨 chunk 副本可直接记录日志事件
  const controller: DshSessionController = {
    record,
    appendPluginEvent: (type, data, opts) => session.append(type, data, opts),
  };
  (session as unknown as Record<symbol, unknown>)[SESSION_CONTROLLER_KEY] = controller;
  return session;
}

/**
 * 冻结并记录一条宿主侧会话事件（不投影、不广播；由调用方统一派发）
 *
 * @param params 会话线程 id、工作区根与事件输入
 * @returns 门面会话与已提交冻结事件
 */
export function recordDshSessionEvent(params: {
  threadId: string;
  cwd?: string | null;
  event: { type?: unknown; data?: unknown; surfaceOp?: unknown; sourceEventSeqs?: unknown };
}): { session: DshAgentSessionFacade; event: DshSessionRecordedEvent } {
  const facade = getDshAgentFacade(params.threadId, params.cwd ?? null);
  const session = facade.session;
  const type = typeof params.event.type === 'string' ? params.event.type : 'unknown';
  const controller = readSessionController(session);
  if (!controller) {
    // info 理论上不会发生（门面会话均挂控制器）；兜底内存对象保持事件形状
    return {
      session,
      event: deepFreezeValue({
        type,
        seq: 0,
        time: Date.now(),
        ...(params.event.data !== undefined ? { data: cloneSessionValue(params.event.data) } : {}),
      }),
    };
  }
  const event = controller.record({
    type,
    ...(params.event.data !== undefined ? { data: params.event.data } : {}),
    ...(params.event.surfaceOp !== undefined ? { surfaceOp: params.event.surfaceOp } : {}),
    ...(params.event.sourceEventSeqs !== undefined
      ? { sourceEventSeqs: params.event.sourceEventSeqs }
      : {}),
  });
  return { session, event };
}

/**
 * 代理收件箱最小契约面（官方 agent.inbox；ReactLoopInbox 全方法面）
 *
 * 10 个官方行包消费（agent-instructions/cua/goal-round-driver/schedule/subagent/
 * timeline/api-session-controller/tool-jobs/tool-subagent-control/user-questions）。
 * 宿主投递语义走 followup/steer 通道，两条队列恒为空数组——官方行包在空队列下的
 * 路径全部安全（filter 空转 / hasPending false / claim 空批 / compose 快速返回）。
 */
export interface DshAgentInboxFacade {
  /** 下一步投递队列（官方 queues["next-step"]；恒为空） */
  nextStep: readonly never[];
  /** 下轮投递队列（官方 queues["next-turn"]；恒为空） */
  readonly nextTurn: readonly never[];
  /** 是否有待处理输入（空队列恒 false；goal-round-driver 空转判定用） */
  readonly hasPending: boolean;
  /** 按 id 移除（空队列无操作） */
  remove: (_messageId: string) => void;
  /** 前插一条队列消息（空实现防插件写丢失） */
  prepend: (_target: string, _message: unknown) => void;
  /** 追加一条队列消息（同上） */
  append: (_target: string, _message: unknown) => void;
  /** 按 id 替换消息（同上） */
  replace: (_messageId: string, _newMessage: unknown) => void;
  /** 区间删插（同上） */
  splice: (_target: string, _start: number, _deleteCount: number, ..._inserted: unknown[]) => void;
  /** 按 id 定位（空队列恒 -1，官方 locate 消费面） */
  locate: (_messageId: string) => number;
  /** 认领下一批输入（空队列返回空批） */
  claim: (_target?: string, _turn?: unknown) => { readonly items: readonly never[] };
  /** 归还未消费的认领批（空实现） */
  returnClaims: () => void;
  /** 恢复被中断轮次认领的输入（空实现） */
  restoreInterrupted: () => void;
  /** 丢弃当前认领批（空实现） */
  clear: () => void;
}

/** 稳定代理门面（同一 threadId 复用同一对象） */
export interface DshAgentFacade extends Record<string, unknown> {
  /** 代理 id（等于 IDE 线程 id） */
  id: string;
  /** 会话兼容面 */
  session: DshAgentSessionFacade;
  /** 收件箱兼容面（官方 agent.inbox；缺失时 dsh-agent-instructions pre-step 直接 TypeError） */
  inbox: DshAgentInboxFacade;
  /**
   * 投递一条消息到下一轮
   *
   * @param message 字符串或 `{ text }`
   */
  followup: (message: { text?: unknown } | string) => void;
  /**
   * 投递一条消息到下一步并唤醒
   *
   * @param message 字符串或 `{ text }`
   */
  steer: (message: { text?: unknown } | string) => void;
  /** 只注入上下文不唤醒的投递 */
  inject: (message: { text?: unknown } | string) => void;
  /** 当前活动状态 */
  status: DshAgentStatus;
  /** 与代理绑定的 cordis 上下文（先用最小占位，宿主后续注入 tools 等） */
  ctx: Record<string, unknown>;
}

/**
 * 稳定代理门面缓存挂载键（跨 chunk 打包场景下定位共享单例）
 *
 * 背景：主进程产物按 chunk 切分，本模块可能被复制进多份（实测 3 份 cordisRuntime-*），
 * 各副本的模块级 Map 互相独立——门面在 chunk A 创建、官方插件在 chunk B 读到不同实例，
 * agent-scoped 事件按 facade === 过滤失配、官方 SessionStore 登记也只在单一副本生效。
 * 与 ideYunaSettingsStore 同模式：挂 globalThis 保证跨 chunk 唯一。
 */
const DSH_AGENT_FACADES_GLOBAL_KEY = '__yuna_dsh_agent_facades__';
const DSH_AGENT_SCOPED_LISTENERS_GLOBAL_KEY = '__yuna_dsh_agent_scoped_listeners__';

interface DshCompatGlobalContainer {
  [DSH_AGENT_FACADES_GLOBAL_KEY]?: Map<string, DshAgentFacade>;
  [DSH_AGENT_SCOPED_LISTENERS_GLOBAL_KEY]?: Map<string, AgentScopedListener[]>;
}

function readCompatGlobal(): DshCompatGlobalContainer {
  return globalThis as unknown as DshCompatGlobalContainer;
}

/** 稳定代理门面缓存（threadId → facade；插件用 WeakMap/`===` 做身份比较） */
const agentFacades: Map<string, DshAgentFacade> = (() => {
  const container = readCompatGlobal();
  if (!container[DSH_AGENT_FACADES_GLOBAL_KEY]) {
    container[DSH_AGENT_FACADES_GLOBAL_KEY] = new Map<string, DshAgentFacade>();
  }
  return container[DSH_AGENT_FACADES_GLOBAL_KEY]!;
})();

/** agent 作用域事件监听器（facade 侧注册的一条监听） */
interface AgentScopedListener {
  /** 所属代理门面（派发按此过滤） */
  facade: DshAgentFacade;
  /** 插件监听器 */
  listener: (...args: unknown[]) => unknown;
}

/** agent 作用域事件注册表（事件名 → 监听器列表；派发侧按 facade 过滤；跨 chunk 单例） */
const agentScopedListeners: Map<string, AgentScopedListener[]> = (() => {
  const container = readCompatGlobal();
  if (!container[DSH_AGENT_SCOPED_LISTENERS_GLOBAL_KEY]) {
    container[DSH_AGENT_SCOPED_LISTENERS_GLOBAL_KEY] = new Map<string, AgentScopedListener[]>();
  }
  return container[DSH_AGENT_SCOPED_LISTENERS_GLOBAL_KEY]!;
})();

/**
 * 取某事件名的 agent 作用域监听器（只读快照）
 *
 * @param name 事件名
 * @returns 监听器数组（可能为空）
 */
export function readAgentScopedListeners(name: string): readonly AgentScopedListener[] {
  return agentScopedListeners.get(name) ?? [];
}

/**
 * 判断某事件是否存在 agent 作用域监听器（派发侧零开销判定用）
 *
 * @param name 事件名
 * @returns 是否有监听
 */
export function hasAgentScopedListeners(name: string): boolean {
  const list = agentScopedListeners.get(name);
  return Array.isArray(list) && list.length > 0;
}

/**
 * 新建代理门面（内部只建一次，对外经 getDshAgentFacade 复用）
 *
 * @param threadId 会话线程 id
 * @param cwd 会话工作区根
 * @returns 代理门面
 */
function createDshAgentFacade(threadId: string, cwd?: string | null): DshAgentFacade {
  /** 本代理注册的清理回调（effect 语义：dispose 时统一执行） */
  const disposers = new Set<() => void>();
  const facade: DshAgentFacade = {
    id: threadId,
    // info 门面会话补齐官方 Session 契约（append-only 日志/seq/快照/投影/路由折叠）
    session: createFacadeSession(threadId, cwd),
    // info 官方 agent.inbox 全契约面（ReactLoopInbox 语义；dsh-agent-instructions 在
    //      pre-step 消费 inbox.nextStep/remove/prepend/replace，缺失即 TypeError 带崩整轮——
    //      用户打包版实测：每步 pre-step 抛 undefined.nextStep，模型请求从未发出）。
    //      宿主投递语义走 followup/steer 通道，两条队列恒为空队列（官方语义：
    //      nextStep 为空 → compose 快速返回 undefined → syncInbox 无操作）。
    inbox: {
      nextStep: [],
      get nextTurn(): readonly never[] {
        return [];
      },
      get hasPending(): boolean {
        return false;
      },
      remove: (_messageId: string): void => undefined,
      prepend: (_target: string, _message: unknown): void => undefined,
      append: (_target: string, _message: unknown): void => undefined,
      replace: (_messageId: string, _newMessage: unknown): void => undefined,
      splice: (_target: string, _start: number, _deleteCount: number, ..._inserted: unknown[]): void => undefined,
      locate: (_messageId: string): number => -1,
      claim: (): { items: readonly never[] } => ({ items: [] }),
      returnClaims: (): void => undefined,
      restoreInterrupted: (): void => undefined,
      clear: (): void => undefined,
    },
    // info 编程发消息：followup（下一轮）/ steer（下一步并唤醒）/ inject（仅上下文）
    followup: (message: { text?: unknown } | string): void => {
      deliverer('followup', readMessageText(message));
    },
    steer: (message: { text?: unknown } | string): void => {
      deliverer('steer', readMessageText(message));
    },
    inject: (message: { text?: unknown } | string): void => {
      deliverer('inject', readMessageText(message));
    },
    status: 'idle',
    // info 代理作用域上下文的最小兼容面：插件常用的 effect/on/get/logger 必须有实现，
    // info 否则在 agent/created 等监听器里直接抛 TypeError（存储型插件尤其依赖 effect 注册清理）
    ctx: {
      tools: undefined,
      /**
       * cordis 语义：执行回调并收集其返回的清理函数（dispose 时统一调用）
       *
       * @param callback 注册回调
       * @returns 取消本次注册的函数
       */
      effect: (callback: () => unknown): (() => void) => {
        if (typeof callback !== 'function') {
          return () => undefined;
        }
        let cleanup: (() => void) | undefined;
        try {
          const returned = callback();
          if (typeof returned === 'function') {
            cleanup = returned as () => void;
          }
        } catch {
          // info 插件回调缺陷不影响宿主：注册失败按无清理处理
        }
        const disposer = (): void => {
          if (!cleanup) {
            return;
          }
          const run = cleanup;
          cleanup = undefined;
          try {
            run();
          } catch {
            // info 清理回调异常一律吞掉
          }
        };
        disposers.add(disposer);
        return () => {
          disposers.delete(disposer);
          disposer();
        };
      },
      /**
       * 代理作用域事件注册（官方 `Scoped<Agent>` 语义：派发时按本 agent 过滤）
       *
       * 本实现把监听器登记进 agent 作用域注册表；根上下文派发侧（cordisEventBus）
       * 在真实事件发生时转发给匹配 facade 的监听器。dispose（门面销毁）随 effect 语义回收。
       *
       * @param name 事件名
       * @param listener 插件监听器
       * @returns 取消注册函数
       */
      on: (name: string, listener: (...args: unknown[]) => unknown): (() => void) => {
        if (typeof name !== 'string' || typeof listener !== 'function') {
          return () => undefined;
        }
        const self = facade;
        const entry: AgentScopedListener = { facade: self, listener };
        const list = agentScopedListeners.get(name) ?? [];
        list.push(entry);
        agentScopedListeners.set(name, list);
        let removed = false;
        return () => {
          if (removed) {
            return;
          }
          removed = true;
          const current = agentScopedListeners.get(name);
          if (!current) {
            return;
          }
          const index = current.indexOf(entry);
          if (index >= 0) {
            current.splice(index, 1);
          }
          if (current.length === 0) {
            agentScopedListeners.delete(name);
          }
        };
      },
      /**
       * cordis 服务读取（未挂载的服务按 undefined 返回）
       *
       * @returns undefined
       */
      get: (): undefined => undefined,
      logger: aiLogger,
      /** 清理回调集合（dispose 时由宿主统一执行；agent 作用域监听一并回收） */
      dispose: (): void => {
        for (const disposer of [...disposers].reverse()) {
          disposer();
        }
        disposers.clear();
        // info 官方 scope 语义：agent 销毁时其作用域监听全部失效
        for (const [name, list] of [...agentScopedListeners]) {
          const remaining = list.filter((entry) => entry.facade !== facade);
          if (remaining.length === 0) {
            agentScopedListeners.delete(name);
          } else {
            agentScopedListeners.set(name, remaining);
          }
        }
      },
    },
  };
  return facade;
}

/**
 * 取会话对应的稳定代理门面（同一 threadId 返回同一对象）
 *
 * @param threadId 会话线程 id
 * @param cwd 会话工作区根（首次创建时可能缺失，后续补齐到 header.cwd）
 * @returns 代理门面
 */
export function getDshAgentFacade(
  threadId: string,
  cwd?: string | null,
): DshAgentFacade {
  const cached = agentFacades.get(threadId);
  if (cached) {
    // info 工作区根可能在门面创建后才确定：补齐一次，已有值不覆盖
    if (cwd && !cached.session.header.cwd) {
      cached.session.header.cwd = cwd;
    }
    return cached;
  }
  const facade = createDshAgentFacade(threadId, cwd);
  agentFacades.set(threadId, facade);
  // info 官方 store 登记：官方 API（ctx.sessions.flush/announce 等）经 WeakMap 识别
  // info 门面 session；未登记时 dsh-session-checkpoint-policy 等官方插件在 pre-step/
  // info tools-execute 里调 ctx.sessions.flush(agent.session) 直接抛 "not live"。
  attachFacadeSessionToOfficialStore(facade);
  return facade;
}

/** 官方 sessions 服务面（SessionStore.flush 等所需的最小读取面） */
interface OfficialSessionsService {
  enter?: (session: unknown) => (() => void) | void;
  get?: (id: string) => unknown;
}

/**
 * 把门面 session 对象登记进官方 SessionStore（幂等；失败静默）
 *
 * 官方 enter() 校验 `session.id` 且未 attached——门面 session 均满足。
 * 登记后官方 API（flush/announce/list/get）与官方插件链路（checkpoint-policy
 * 的 pre-step / tools-execute 冲刷）全部可用。announce 不在此调用（宿主
 * session/created 由事件总线投影派发，重复 announce 会抛 already announced）。
 *
 * @param facade 代理门面
 */
function attachFacadeSessionToOfficialStore(facade: DshAgentFacade): void {
  try {
    // info 动态读 cordisRuntime 避免加载期循环依赖；未启动/未挂载时静默跳过
    void Promise.resolve().then(() => import('../cordisRuntime')).then(({ getRootCtx }) => {
      const sessions = (getRootCtx() as { sessions?: OfficialSessionsService } | undefined)
        ?.sessions;
      if (!sessions || typeof sessions.get !== 'function' || typeof sessions.enter !== 'function') {
        return;
      }
      // info 同 id 已在 store（旧门面残留）时不重复 enter（官方对重复 id 抛错）
      if (sessions.get(facade.id)) {
        return;
      }
      const detach = sessions.enter(facade.session);
      if (typeof detach === 'function') {
        facadeSessionDetachers.set(facade.session as unknown as object, detach);
      }
    }).catch(() => undefined);
  } catch {
    // info 登记失败不影响门面创建（官方 API 不可用时插件链路保持既有容错）
  }
}

/**
 * 更新代理门面的活动状态（`agent/status` 同步用）
 *
 * @param threadId 会话线程 id
 * @param status 官方状态值
 */
export function setDshAgentFacadeStatus(threadId: string, status: DshAgentStatus): void {
  getDshAgentFacade(threadId).status = status;
}

/**
 * 从官方 SessionStore 摘除门面 session（detach 返回的闭包由 enter 生成时保存）
 *
 * 说明：enter() 返回一次性 detach 闭包；宿主在此统一保存以便门面销毁时统一摘除。
 * WeakMap 同样挂 globalThis（跨 chunk 副本共享，detach 与 enter 可能不在同一副本）。
 */
const facadeSessionDetachers: WeakMap<object, () => void> = (() => {
  const KEY = '__yuna_dsh_session_detachers__';
  const container = globalThis as unknown as Record<string, WeakMap<object, () => void> | undefined>;
  if (!container[KEY]) {
    container[KEY] = new WeakMap<object, () => void>();
  }
  return container[KEY]!;
})();

/**
 * 销毁某会话的代理门面（会话结束/代理释放时调用）
 *
 * @param threadId 会话线程 id
 */
export function disposeDshAgentFacade(threadId: string): void {
  const facade = agentFacades.get(threadId);
  // info 先执行插件注册的清理回调（effect 语义），再移除门面
  const dispose = (facade?.ctx as { dispose?: () => void } | undefined)?.dispose;
  if (typeof dispose === 'function') {
    try {
      dispose();
    } catch {
      // info 插件清理缺陷不影响门面销毁
    }
  }
  if (facade) {
    // info 官方 store 摘除：detach 后官方 API 对该 session 恢复 "not live" 拒绝（防死会话复活）
    const detach = facadeSessionDetachers.get(facade.session as unknown as object);
    if (detach) {
      try {
        detach();
      } catch {
        // info 摘除失败静默（store 未挂载时本来就没登记）
      }
      facadeSessionDetachers.delete(facade.session as unknown as object);
    }
  }
  agentFacades.delete(threadId);
}

/**
 * 清空全部代理门面（插件运行时重启时调用，避免把旧门面发给新运行时）
 */
export function resetDshAgentFacades(): void {
  for (const facade of agentFacades.values()) {
    const dispose = (facade.ctx as { dispose?: () => void } | undefined)?.dispose;
    if (typeof dispose === 'function') {
      try {
        dispose();
      } catch {
        // info 插件清理缺陷不影响重置
      }
    }
    // info 官方 store 摘除（与 disposeDshAgentFacade 同语义）
    const detach = facadeSessionDetachers.get(facade.session as unknown as object);
    if (detach) {
      try {
        detach();
      } catch {
        // info 摘除失败静默
      }
      facadeSessionDetachers.delete(facade.session as unknown as object);
    }
  }
  agentFacades.clear();
  // info dispose 已逐门面回收监听；此处兜底清空注册表（防止外层直接改表导致残留）
  agentScopedListeners.clear();
}

/**
 * 创建插件工具的 exec 上下文（补齐 agent/session 兼容面）
 *
 * @param base 基础 exec 字段（信号等）
 * @returns 工具执行上下文
 */
export function createDshToolRunContext(base: {
  signal?: AbortSignal;
}): Record<string, unknown> {
  const threadId = currentSessionThreadId();
  const cwd = currentSessionCwd();
  return {
    // info DSH 插件普遍直接读 exec.signal，缺失时给一个永不中止的信号避免空引用
    signal: base.signal ?? new AbortController().signal,
    // info 复用稳定门面：同一会话内插件拿到的 agent 与事件载荷中的 agent 是同一对象
    agent: getDshAgentFacade(threadId ?? '', cwd),
  };
}

/**
 * 从插件消息对象中取正文（兼容字符串与 {text} 两种形状）
 *
 * @param message 插件传入的消息
 * @returns 正文字符串；无法提取时为空串
 */
function readMessageText(message: { text?: unknown } | string): string {
  if (typeof message === 'string') {
    return message;
  }
  return typeof message?.text === 'string' ? message.text : '';
}
