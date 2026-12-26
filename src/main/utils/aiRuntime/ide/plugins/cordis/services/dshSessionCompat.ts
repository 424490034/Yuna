/**
 * dshSessionCompat — DSH 插件会话面兼容层。
 *
 * 背景：DSH 生态插件通过 `agent.session.append(type, data)` 写事件溯源会话日志，
 * 而 IDE 的会话模型不是事件日志。为了让这些插件不改一行代码即可运行，
 * 本层提供事件日志、只读视图、代理门面与作用域上下文兼容面。会话日志事件只做记录与广播，
 * 不自动进入模型上下文；模型可见注入只走显式通道（工具附加上下文、钩子附加上下文与 pre-step 消息）。
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { createRequire } from 'node:module';
import path from 'node:path';

import { aiLogger } from '../../../../../logger';
import {
  foldDshSessionSurface,
  type DshSessionEventDraft,
} from '../../../../../../../shared/ide/dshSessionEventLog';
import type { DshSessionEvent } from '../../../../../../../shared/ide/dshSessionEventTypes';
import {
  appendDshHostSessionEvent,
  readDshHostSessionEvents,
} from './dshSessionEventAuthority';

/** 已提交的会话事件；与宿主快照使用完全相同的严格结构。 */
export type DshSessionRecordedEvent = DshSessionEvent;

/** 会话日志事件（与官方 SessionEvent 契约同一形状） */
export type DshSessionLogEvent = DshSessionRecordedEvent;

/** 会话事件广播器（cordisEventBus 注册：把门面记录的事件派发到 session/event 总线） */
type DshSessionEventBroadcaster = (
  session: DshAgentSessionFacade,
  event: DshSessionRecordedEvent,
) => void;

/** 跨 chunk 共享的事件广播器挂载键 */
const SESSION_BROADCASTER_GLOBAL_KEY = '__yuna_dsh_session_event_broadcaster__';

/** 跨 chunk 共享的会话内部控制面挂载键（Symbol.for 保证不同 chunk 副本取到同一控制器） */
const SESSION_CONTROLLER_KEY = Symbol.for('yuna.dsh.session.controller');

/** 官方 session-store 兼容模块调用的插件记录桥；仅接管本宿主门面会话。 */
const SESSION_APPEND_PLUGIN_RECORD_BRIDGE_KEY = Symbol.for(
  'yuna.dsh.session.append-plugin-record',
);

/** session-store 兼容模块使用的插件记录桥。 */
type DshAppendPluginRecordBridge = (
  session: object,
  type: string,
  data: unknown,
) => number | undefined;

/** 会话内部控制面（记录日志与广播分离，宿主事件不进入插件上下文投影） */
interface DshSessionController {
  /** 仅记录事件到日志并返回冻结事件（不投影、不广播） */
  record: (input: DshSessionEventDraft) => DshSessionRecordedEvent;
  /** 插件 session.append 入口：记录 + 广播 */
  appendPluginEvent: (
    type: string,
    data?: unknown,
    opts?: { surfaceOp?: unknown; sourceEventSeqs?: unknown },
  ) => DshSessionRecordedEvent;
  /** 官方 appendPluginRecord：写入带 ignorable 标记的插件状态记录。 */
  appendPluginRecord: (type: string, data: unknown) => DshSessionRecordedEvent;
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

/** 会话作用域解析器（返回当前 IDE 会话线程 id；无会话时返回 null） */
export type DshSessionScopeResolver = () => string | null;

/** 会话来源分类（与官方 SessionHeader.origin 一致；缺省为普通会话） */
export type DshSessionOrigin = 'subagent' | 'side' | 'rewind';

/**
 * 校验来源分类，非法值视为普通会话
 *
 * @param origin 来源值
 * @returns 合法来源枚举或 undefined
 */
export function normalizeDshSessionOrigin(origin: unknown): DshSessionOrigin | undefined {
  return origin === 'subagent' || origin === 'side' || origin === 'rewind' ? origin : undefined;
}

/** 会话工作目录解析器（返回当前会话工作区绝对路径；无工作区时返回 null） */
export type DshSessionCwdResolver = () => string | null;

/** 会话消息投递器（返回是否成功入队） */
export type DshAgentMessageDeliverer = (
  mode: 'followup' | 'steer' | 'inject',
  text: string,
) => boolean;

/** 会话取消处理器 */
export type DshAgentCancelHandler = (cause?: unknown, options?: unknown) => void;

/** 模型路由（agent.options 与请求头配置的最小面） */
export interface DshAgentModelRoute {
  /** provider 标识 */
  provider?: string;
  /** 模型标识 */
  model?: string;
  /** 推理强度 */
  reasoningEffort?: string;
  /** 最大输出 token */
  maxTokens?: number;
}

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

/**
 * 读取当前会话线程 id（ALS 优先，全局 resolver 兜底）
 *
 * @returns 会话线程 id 或 null
 */
export function currentDshSessionThreadId(): string | null {
  return currentSessionThreadId();
}

/**
 * 读取当前会话线程 id（模块内部用）
 *
 * @returns 会话线程 id 或 null
 */
function currentSessionThreadId(): string | null {
  const stored = execScope.getStore();
  if (stored) {
    return stored.threadId;
  }
  return scopeResolver();
}

/**
 * 读取当前会话工作目录（ALS 优先，全局 resolver 兜底）
 *
 * @returns 工作区绝对路径或 null
 */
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

/** 兼容的 DSH 会话面 */
export interface DshSessionCompat {
  /**
   * 追加一条会话事件（只写事件日志与广播，不直接注入模型上下文）
   *
   * @param type 事件类型
   * @param data 事件数据
   */
  append(type: string, data?: unknown): void;
}

/**
 * 创建 DSH 会话兼容面（按当前会话作用域写入对应门面日志）
 *
 * @returns 会话兼容对象
 */
export function createDshSessionCompat(): DshSessionCompat {
  return {
    append(type: string, data?: unknown): void {
      const threadId = currentSessionThreadId();
      if (!threadId) {
        return;
      }
      getDshAgentFacade(threadId, null).session.append(type, data);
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

/** 跨 Cordis 分块共享的官方 appendPluginRecord 接管桥。 */
function installAppendPluginRecordBridge(): void {
  const root = readCompatGlobal() as unknown as Record<symbol, unknown>;
  if (root[SESSION_APPEND_PLUGIN_RECORD_BRIDGE_KEY] !== undefined) return;
  const bridge: DshAppendPluginRecordBridge = (session, type, data) => {
    if (!session || typeof session !== 'object') return undefined;
    const controller = readSessionController(session);
    if (!controller) return undefined;
    if (typeof type !== 'string') {
      throw new TypeError('dsh-plugin-record-type-must-be-string');
    }
    const event = controller.appendPluginRecord(type, data);
    return event.seq;
  };
  root[SESSION_APPEND_PLUGIN_RECORD_BRIDGE_KEY] = bridge;
}

/** DSH 代理活动状态（官方载荷口径：仅 idle / running 两态） */
export type DshAgentStatus = 'idle' | 'running';

/** 会话状态条目（与官方 sessionData 返回形状一致） */
export interface DshSessionStateEntry {
  /** 状态值 */
  value: unknown;
  /** 状态元信息 */
  meta: Record<string, unknown>;
  /** 推进错误（如有） */
  error?: unknown;
}

/** 会话只读视图（官方 readonlyView() 消费面） */
export interface DshAgentSessionView {
  /** 会话 id */
  readonly id: string;
  /** 会话头（与门面 session.header 共享引用） */
  readonly header: { id?: string; cwd?: string; origin?: DshSessionOrigin };
  /** 继承事件数（宿主恒为 0） */
  readonly inheritedEventCount: number;
  /** 当前事件总数 */
  readonly seq: number;
  /** 按序号读取事件 */
  eventAt: (seq: number) => DshSessionLogEvent | undefined;
  /** 读取半开区间事件快照 */
  snapshotEvents: (from?: number, to?: number) => readonly DshSessionLogEvent[];
  /** 读取单个状态键 */
  getState: (key: string) => DshSessionStateEntry | undefined;
  /** 读取多个状态键 */
  getStates: (keys?: readonly string[]) => {
    asOfSeq: number;
    states: Record<string, unknown>;
    meta: Record<string, unknown>;
    error?: unknown;
  };
  /** surface 只读面 */
  surface: { nodes: readonly number[] };
}

/** 会话兼容面（append + header；header 供插件推断会话标识与相对路径基准） */
export interface DshAgentSessionFacade extends DshSessionCompat {
  /** 会话 id（等于 IDE 线程 id；插件按 session.id 做登记/比对） */
  id: string;
  /** 会话头（缺失字段不伪造） */
  header: { id?: string; cwd?: string; origin?: DshSessionOrigin };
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
   * 追加一条会话事件（记录日志 + 广播 session/event，不注入模型上下文）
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
   * @returns 最新请求头折叠结果
   */
  requestHeader: () => Record<string, unknown> | undefined;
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
  /**
   * 返回稳定的只读视图对象（官方 readonlyView 消费面）
   *
   * @returns 只读视图
   */
  readonlyView: () => DshAgentSessionView;
  /**
   * 读取单个状态键（委托根上下文 sessionData）
   *
   * @param key 状态键
   * @returns 状态条目或 undefined
   */
  getState: (key: string) => DshSessionStateEntry | undefined;
  /**
   * 读取多个状态键（委托根上下文 sessionData）
   *
   * @param keys 状态键列表
   * @returns 多键状态结果
   */
  getStates: (keys?: readonly string[]) => {
    asOfSeq: number;
    states: Record<string, unknown>;
    meta: Record<string, unknown>;
    error?: unknown;
  };
}

/**
 * 创建门面会话对象（append-only 日志 + 官方 Session 契约面）
 *
 * @param threadId 会话线程 id
 * @param cwd 会话工作区根
 * @param origin 会话来源分类
 * @param readLegacyRequestHeader 宿主路由同步的请求头兜底读取器
 * @returns 门面会话
 */
function createFacadeSession(
  threadId: string,
  cwd?: string | null,
  origin?: DshSessionOrigin,
  readLegacyRequestHeader?: () => Record<string, unknown> | undefined,
): DshAgentSessionFacade {
  installAppendPluginRecordBridge();
  /** 每次读取当前宿主权威日志，门面不保留第二份可变状态。 */
  const readLog = (): readonly DshSessionRecordedEvent[] => readDshHostSessionEvents(threadId);
  /** 当前门面正在同步发布，禁止重入追加。 */
  let publishing = false;
  /** 当前正在同步广播的事件（官方 currentBatchPublication） */
  let batchPublication: DshSessionRecordedEvent | undefined;
  /** 来源分类仅接受官方枚举值 */
  const validOrigin = normalizeDshSessionOrigin(origin);
  /** 会话工作目录：folder 身份键还原为真实文件系统路径 */
  const normalizedCwd = normalizeFacadeCwdPath(cwd);
  /** 会话头（缺失字段不伪造） */
  const header: { id?: string; cwd?: string; origin?: DshSessionOrigin } = {
    ...(threadId ? { id: threadId } : {}),
    ...(normalizedCwd ? { cwd: normalizedCwd } : {}),
    ...(validOrigin ? { origin: validOrigin } : {}),
  };
  if (typeof cwd === 'string' && /^folder:/i.test(cwd.trim()) && normalizedCwd) {
    facadeHeadersFromFolderIdentity.add(header);
  }

  /**
   * 记录一条事件：序号由 IDE 线程日志统一分配，校验通过后同步提交。
   *
   * @param input 事件输入
   * @returns 已提交冻结事件
   */
  const record = (input: DshSessionEventDraft): DshSessionRecordedEvent =>
    appendDshHostSessionEvent(threadId, input);

  /**
   * 持久提交后同步发布事件。持久化与广播是两个独立边界：监听器失败不能
   * 回滚已经提交的日志，发布期间也禁止再次进入同一门面的追加入口。
   */
  const commitAndPublish = (input: DshSessionEventDraft): DshSessionRecordedEvent => {
    if (publishing) throw new Error('dsh-session-append-reentered');
    publishing = true;
    let event: DshSessionRecordedEvent;
    try {
      event = record(input);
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
    } finally {
      publishing = false;
    }
    return event;
  };

  /** 会话事件读取（越界返回 undefined）。 */
  const eventAt = (seq: number): DshSessionRecordedEvent | undefined => {
    const log = readLog();
    if (!Number.isInteger(seq) || seq < 0 || seq >= log.length) return undefined;
    return log[seq];
  };

  /** 读取半开区间事件快照。 */
  const snapshotEvents = (
    fromSeq = 0,
    toSeqExclusive = readLog().length,
  ): readonly DshSessionRecordedEvent[] => Object.freeze(readLog().slice(fromSeq, toSeqExclusive));

  /** surface 只读面（按官方 replace 规则折叠当前表面）。 */
  const surface: DshAgentSessionFacade['surface'] = {
    get nodes(): readonly number[] {
      return Object.freeze([...foldDshSessionSurface(readLog()).nodes]);
    },
    get systemNodes(): readonly { seq: number; isEmpty: boolean }[] {
      const log = readLog();
      return Object.freeze(foldDshSessionSurface(log).nodes.flatMap((seq) => {
        const event = log[seq];
        if (event?.type !== 'system/message') return [];
        const content = (event.data as { message?: { content?: unknown } } | undefined)?.message
          ?.content;
        return [{ seq, isEmpty: !Array.isArray(content) || content.length === 0 }];
      }));
    },
    get contentGeneration(): number {
      return 0;
    },
    get replaceGeneration(): number {
      return foldDshSessionSurface(readLog()).replacements.length;
    },
    deriveEventMessage(event: DshSessionRecordedEvent | undefined): unknown {
      return event ? deriveSessionEventMessage(event) : null;
    },
  };

  /** 稳定的只读视图对象（getState/getStates 延迟委托根上下文 sessionData） */
  const view: DshAgentSessionView = {
    id: threadId,
    header,
    inheritedEventCount: 0,
    get seq(): number {
      return readLog().length;
    },
    eventAt,
    snapshotEvents,
    getState: (key: string): DshSessionStateEntry | undefined => readViewState(view, key),
    getStates: (keys?: readonly string[]) => readViewStates(view, keys),
    surface,
  };
  /** 读取单个状态键（委托根上下文 sessionData） */
  const getState = (key: string): DshSessionStateEntry | undefined => view.getState(key);
  /** 读取多个状态键（委托根上下文 sessionData） */
  const getStates = (keys?: readonly string[]) => view.getStates(keys);

  const session: DshAgentSessionFacade = {
    // info 官方 Session 带 id：插件常以 session.id 登记/比对（缺失会传成 "undefined"）
    id: threadId,
    header,
    inheritedEventCount: 0,
    firstLiveSeq: 0,
    firstLifecycleSeq: 0,
    get seq(): number {
      return readLog().length;
    },
    get currentBatchPublication(): DshSessionRecordedEvent | undefined {
      return batchPublication;
    },
    append(
      type: string,
      data?: unknown,
      opts?: { surfaceOp?: unknown; sourceEventSeqs?: unknown },
    ): DshSessionRecordedEvent {
      return commitAndPublish({
        type,
        time: Date.now(),
        ...(data !== undefined ? { data } : {}),
        ...(opts?.surfaceOp !== undefined
          ? { surfaceOp: opts.surfaceOp as DshSessionEventDraft['surfaceOp'] }
          : {}),
        ...(opts?.sourceEventSeqs !== undefined
          ? { sourceEventSeqs: opts.sourceEventSeqs as DshSessionEventDraft['sourceEventSeqs'] }
          : {}),
      });
    },
    // info 压缩引擎在 pre-step 读 session.requestHeader()，缺失会直接抛 TypeError
    requestHeader: (): Record<string, unknown> | undefined => {
      const folded = foldSessionRequestHeader(readLog());
      if (folded !== undefined) {
        return folded as Record<string, unknown>;
      }
      return readLegacyRequestHeader?.();
    },
    requestContext: (): unknown => foldSessionRequestContext(readLog()),
    toolHistory: () => foldSessionToolHistory(readLog()),
    // info 插件落盘刷新：宿主会话不是事件日志模型，按空操作完成
    flush: (): Promise<void> => Promise.resolve(),
    surface,
    eventAt,
    snapshotEvents,
    ownEvents: (): readonly DshSessionRecordedEvent[] => Object.freeze([...readLog()]),
    isOwnSeq: (seq: number): boolean => Number.isInteger(seq) && seq >= 0 && seq < readLog().length,
    deriveMessages: (): readonly unknown[] => {
      const messages: unknown[] = [];
      for (const event of readLog()) {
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
    readonlyView: () => view,
    getState,
    getStates,
  };
  // info 内部控制器挂 Symbol.for 键：cordisEventBus 跨 chunk 副本可直接记录日志事件
  const controller: DshSessionController = {
    record,
    appendPluginEvent: (type, data, opts) => session.append(type, data, opts),
    appendPluginRecord: (type, data) => commitAndPublish({
      type,
      time: Date.now(),
      data,
      ignorable: true,
    }),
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
  if (!controller) throw new Error('dsh-session-controller-unavailable');
  const event = controller.record({
    type,
    time: Date.now(),
    data: params.event.data,
    ...(params.event.surfaceOp !== undefined
      ? { surfaceOp: params.event.surfaceOp as DshSessionEventDraft['surfaceOp'] }
      : {}),
    ...(params.event.sourceEventSeqs !== undefined
      ? { sourceEventSeqs: params.event.sourceEventSeqs as DshSessionEventDraft['sourceEventSeqs'] }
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

/** 代理模型选择面 */
export interface DshAgentModelFacade {
  /** 当前模型选择 */
  current: () => { provider: string; model: string; reasoningEffort?: string } | undefined;
  /** 切换模型选择 */
  select: (selection: {
    provider?: string;
    model?: string;
    reasoningEffort?: string;
  }) => void;
}

/** 稳定代理门面（同一 threadId 复用同一对象） */
export interface DshAgentFacade extends Record<string, unknown> {
  /** 代理 id（等于 IDE 线程 id） */
  id: string;
  /** 会话兼容面 */
  session: DshAgentSessionFacade;
  /** 收件箱兼容面（官方 agent.inbox；缺失时 dsh-agent-instructions pre-step 直接 TypeError） */
  inbox: DshAgentInboxFacade;
  /** 投递一条消息到下一轮 */
  followup: (message: { text?: unknown } | string) => void;
  /** 投递一条消息到下一步并唤醒 */
  steer: (message: { text?: unknown } | string) => void;
  /** 只注入上下文不唤醒的投递 */
  inject: (message: { text?: unknown } | string) => void;
  /** 当前活动状态 */
  status: DshAgentStatus;
  /** 模型路由选项（官方 agent.options） */
  options: DshAgentModelRoute;
  /** 模型选择面（官方 agent.model） */
  model: DshAgentModelFacade;
  /** 请求取消当前运行 */
  cancel: (cause?: unknown, options?: unknown) => void;
  /** 等待代理空闲 */
  whenIdle: () => Promise<void>;
  /** 与代理绑定的 cordis 上下文（先用最小占位，宿主后续注入 tools 等） */
  ctx: Record<string, unknown>;
}

/** 跨 chunk 单例挂载键 */
const DSH_AGENT_FACADES_GLOBAL_KEY = '__yuna_dsh_agent_facades__';
const DSH_AGENT_SCOPED_LISTENERS_GLOBAL_KEY = '__yuna_dsh_agent_scoped_listeners__';
const DSH_FACADE_STATES_GLOBAL_KEY = '__yuna_dsh_agent_facade_states__';
const DSH_ROOT_BINDING_GLOBAL_KEY = '__yuna_dsh_runtime_root_ctx__';
const DSH_AGENT_DETACHERS_GLOBAL_KEY = '__yuna_dsh_agent_detachers__';
const DSH_AGENT_ANNOUNCE_GLOBAL_KEY = '__yuna_dsh_agent_announce_state__';
const DSH_AGENT_ANNOUNCE_PROMISES_GLOBAL_KEY = '__yuna_dsh_agent_announce_promises__';
const DSH_SESSION_DETACHERS_GLOBAL_KEY = '__yuna_dsh_session_detachers__';
const DSH_SCOPE_MODULE_GLOBAL_KEY = '__yuna_dsh_scope_module__';

/** 代理门面内部状态 */
interface DshAgentFacadeState {
  /** 宿主路由同步的请求头快照 */
  requestHeader?: Record<string, unknown>;
  /** 状态值 */
  status: DshAgentStatus;
  /** 空闲等待者 */
  idleWaiters: Array<() => void>;
  /** 真实 scope 句柄（根上下文就绪后创建） */
  scope?: DshFacadeScopeHandle;
  /** 模型路由选项 */
  options: DshAgentModelRoute;
  /** 是否已销毁 */
  disposed: boolean;
  /** 取消处理器 */
  cancelHandler?: DshAgentCancelHandler;
}

/** 真实 scope 句柄 */
interface DshFacadeScopeHandle {
  /** scoped cordis 上下文 */
  ctx: Record<string, unknown>;
  /** 完整异步销毁 */
  dispose: () => unknown;
  /** 直接销毁底层 fiber */
  rawDispose?: () => unknown;
}

/** agent 作用域事件监听器（facade 侧注册的一条监听） */
interface AgentScopedListener {
  /** 所属代理门面（派发按此过滤） */
  facade: DshAgentFacade;
  /** 插件监听器 */
  listener: (...args: unknown[]) => unknown;
}

/** scope 模块最小结构 */
interface DshScopeModule {
  createScope?: (ctx: unknown, key: unknown) => DshFacadeScopeHandle;
  scopeTarget?: (base: unknown, key: unknown) => unknown;
  scopeOf?: (ctx: unknown) => unknown;
}

/** 全局容器类型 */
interface DshCompatGlobalContainer {
  [DSH_AGENT_FACADES_GLOBAL_KEY]?: Map<string, DshAgentFacade>;
  [DSH_AGENT_SCOPED_LISTENERS_GLOBAL_KEY]?: Map<string, AgentScopedListener[]>;
  [DSH_FACADE_STATES_GLOBAL_KEY]?: WeakMap<object, DshAgentFacadeState>;
  [DSH_ROOT_BINDING_GLOBAL_KEY]?: DshRootBinding;
  [DSH_AGENT_DETACHERS_GLOBAL_KEY]?: Map<string, () => void>;
  [DSH_AGENT_ANNOUNCE_GLOBAL_KEY]?: Map<string, 'announcing' | 'announced'>;
  [DSH_AGENT_ANNOUNCE_PROMISES_GLOBAL_KEY]?: Map<string, Promise<void>>;
  [DSH_SESSION_DETACHERS_GLOBAL_KEY]?: WeakMap<object, () => void>;
  [DSH_SCOPE_MODULE_GLOBAL_KEY]?: { loaded: boolean; module?: DshScopeModule };
}

/**
 * 读取跨 chunk 全局容器
 *
 * @returns 全局容器
 */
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

/** 缓存时 header.cwd 由 folder 身份键还原的会话头集合（后续真实路径到达时允许升级一次） */
const facadeHeadersFromFolderIdentity = new WeakSet<object>();

/** agent 作用域事件注册表（事件名 → 监听器列表；派发侧按 facade 过滤；跨 chunk 单例） */
const agentScopedListeners: Map<string, AgentScopedListener[]> = (() => {
  const container = readCompatGlobal();
  if (!container[DSH_AGENT_SCOPED_LISTENERS_GLOBAL_KEY]) {
    container[DSH_AGENT_SCOPED_LISTENERS_GLOBAL_KEY] = new Map<string, AgentScopedListener[]>();
  }
  return container[DSH_AGENT_SCOPED_LISTENERS_GLOBAL_KEY]!;
})();

/** 门面内部状态表 */
const facadeStates: WeakMap<object, DshAgentFacadeState> = (() => {
  const container = readCompatGlobal();
  if (!container[DSH_FACADE_STATES_GLOBAL_KEY]) {
    container[DSH_FACADE_STATES_GLOBAL_KEY] = new WeakMap<object, DshAgentFacadeState>();
  }
  return container[DSH_FACADE_STATES_GLOBAL_KEY]!;
})();

/** 门面 scope 锚点公共注入面（宿主提供且插件按属性访问的核心服务） */
const FACADE_SCOPE_INJECT_CANDIDATES = [
  'tools',
  'systemPrompt',
  'sessions',
  'agents',
  'llm',
  'sessionData',
  'sessionProjections',
  'commands',
  'skills',
  'jobs',
  'approval',
  'userQuestions',
  'workingDirectory',
  'connection',
  'settings',
  'attachments',
  'fs',
  'sandbox',
  'sandboxPolicy',
  'resources',
  'mcpResources',
  // info GUI 预设挂载：preset 子树经 agent scope 父链对模型可见（agentPresets 由 bundle 行提供）
  'agentPresets',
] as const;

/** 根上下文绑定槽（含门面 scope 锚点） */
interface DshRootBinding {
  /** 根上下文 */
  ctx?: unknown;
  /** 门面 scope 锚点上下文（声明核心服务注入，供 agent.ctx 属性访问解析） */
  scopeAnchor?: unknown;
  /** 锚点 fiber（解绑时销毁） */
  scopeAnchorFiber?: { dispose?: () => unknown };
}

/** 根上下文绑定槽 */
const rootBinding: DshRootBinding = (() => {
  const container = readCompatGlobal();
  if (!container[DSH_ROOT_BINDING_GLOBAL_KEY]) {
    container[DSH_ROOT_BINDING_GLOBAL_KEY] = {};
  }
  return container[DSH_ROOT_BINDING_GLOBAL_KEY]!;
})();

/** 官方代理注册表 detach 闭包（agentId → detach） */
const agentDetachers: Map<string, () => void> = (() => {
  const container = readCompatGlobal();
  if (!container[DSH_AGENT_DETACHERS_GLOBAL_KEY]) {
    container[DSH_AGENT_DETACHERS_GLOBAL_KEY] = new Map<string, () => void>();
  }
  return container[DSH_AGENT_DETACHERS_GLOBAL_KEY]!;
})();

/** 官方代理公告状态（agentId → announcing/announced） */
const agentAnnounceStates: Map<string, 'announcing' | 'announced'> = (() => {
  const container = readCompatGlobal();
  if (!container[DSH_AGENT_ANNOUNCE_GLOBAL_KEY]) {
    container[DSH_AGENT_ANNOUNCE_GLOBAL_KEY] = new Map<string, 'announcing' | 'announced'>();
  }
  return container[DSH_AGENT_ANNOUNCE_GLOBAL_KEY]!;
})();

/** 官方代理公告进行中的 Promise（agentId → 公告完成 Promise） */
const agentAnnouncePromises: Map<string, Promise<void>> = (() => {
  const container = readCompatGlobal();
  if (!container[DSH_AGENT_ANNOUNCE_PROMISES_GLOBAL_KEY]) {
    container[DSH_AGENT_ANNOUNCE_PROMISES_GLOBAL_KEY] = new Map<string, Promise<void>>();
  }
  return container[DSH_AGENT_ANNOUNCE_PROMISES_GLOBAL_KEY]!;
})();

/** 官方会话存储 detach 闭包（session 对象 → detach；跨 chunk 单例） */
const facadeSessionDetachers: WeakMap<object, () => void> = (() => {
  const container = readCompatGlobal();
  if (!container[DSH_SESSION_DETACHERS_GLOBAL_KEY]) {
    container[DSH_SESSION_DETACHERS_GLOBAL_KEY] = new WeakMap<object, () => void>();
  }
  return container[DSH_SESSION_DETACHERS_GLOBAL_KEY]!;
})();

/** scope 模块缓存槽 */
const scopeModuleSlot: { loaded: boolean; module?: DshScopeModule } = (() => {
  const container = readCompatGlobal();
  if (!container[DSH_SCOPE_MODULE_GLOBAL_KEY]) {
    container[DSH_SCOPE_MODULE_GLOBAL_KEY] = { loaded: false };
  }
  return container[DSH_SCOPE_MODULE_GLOBAL_KEY]!;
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
 * 读取门面内部状态
 *
 * @param facade 代理门面
 * @returns 内部状态
 */
function stateOf(facade: DshAgentFacade): DshAgentFacadeState {
  const state = facadeStates.get(facade);
  if (!state) {
    throw new Error(`dsh agent facade "${facade.id}" has no state`);
  }
  return state;
}

/**
 * 同步加载 dsh-scope 模块（失败时安排异步兜底）
 *
 * @returns 模块或 undefined
 */
function loadScopeModule(): DshScopeModule | undefined {
  if (scopeModuleSlot.loaded) {
    return scopeModuleSlot.module;
  }
  scopeModuleSlot.loaded = true;
  try {
    const localRequire = createRequire(__filename);
    const loaded = localRequire('@deepseek-ai/dsh-scope') as DshScopeModule;
    if (loaded && typeof loaded.createScope === 'function') {
      scopeModuleSlot.module = loaded;
      return loaded;
    }
  } catch {
    // info 同步加载失败时等待异步导入后再升级门面 scope
  }
  void import(/* @vite-ignore */ '@deepseek-ai/dsh-scope')
    .then((loaded: unknown) => {
      const moduleValue = loaded as DshScopeModule;
      if (moduleValue && typeof moduleValue.createScope === 'function') {
        scopeModuleSlot.module = moduleValue;
        const root = readBoundRootContext();
        if (root) {
          upgradeAllFacadeScopes(root, moduleValue);
          syncDshAgentFacadesToRegistry();
        }
      }
    })
    .catch(() => undefined);
  return undefined;
}

/**
 * 读取绑定的根上下文
 *
 * @returns 根上下文或 undefined
 */
function readBoundRootContext(): unknown | undefined {
  return rootBinding.ctx;
}

/**
 * 读取根上下文服务
 *
 * @param root 根上下文
 * @param name 服务键
 * @returns 服务实例或 undefined
 */
function readRootService<T>(root: unknown, name: string): T | undefined {
  if (!root || typeof root !== 'object') {
    return undefined;
  }
  const record = root as Record<string, unknown>;
  try {
    if (typeof record.get === 'function') {
      const value = (record.get as (key: string) => unknown).call(root, name);
      if (value !== undefined && value !== null) {
        return value as T;
      }
    }
  } catch {
    // info 根上下文服务读取异常时回落属性读取
  }
  const direct = record[name];
  return direct === null ? undefined : (direct as T | undefined);
}

/**
 * 读取视图单键状态（委托根上下文 sessionData）
 *
 * @param view 会话视图
 * @param key 状态键
 * @returns 状态条目或 undefined
 */
function readViewState(view: DshAgentSessionView, key: string): DshSessionStateEntry | undefined {
  const root = readBoundRootContext();
  const sessionData = readRootService<{
    getState?: (subject: unknown, stateKey: string) => DshSessionStateEntry | undefined;
  }>(root, 'sessionData');
  if (!sessionData || typeof sessionData.getState !== 'function') {
    return undefined;
  }
  try {
    return sessionData.getState(view, key);
  } catch (error) {
    aiLogger.warn(
      `[dsh-session] sessionData.getState failed: ${error instanceof Error ? error.message : String(error)}`,
    );
    return undefined;
  }
}

/**
 * 读取视图多键状态（委托根上下文 sessionData）
 *
 * @param view 会话视图
 * @param keys 状态键列表
 * @returns 多键状态结果
 */
function readViewStates(
  view: DshAgentSessionView,
  keys?: readonly string[],
): {
  asOfSeq: number;
  states: Record<string, unknown>;
  meta: Record<string, unknown>;
  error?: unknown;
} {
  const root = readBoundRootContext();
  const sessionData = readRootService<{
    getStates?: (
      subject: unknown,
      stateKeys?: readonly string[],
    ) => {
      asOfSeq: number;
      states: Record<string, unknown>;
      meta: Record<string, unknown>;
      error?: unknown;
    };
  }>(root, 'sessionData');
  if (sessionData && typeof sessionData.getStates === 'function') {
    try {
      return sessionData.getStates(view, keys);
    } catch (error) {
      aiLogger.warn(
        `[dsh-session] sessionData.getStates failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
  return { asOfSeq: view.seq - 1, states: {}, meta: {} };
}

/**
 * 构造会话事件载体（官方 SessionStore 以会话为 base、存储作用域为 key）
 *
 * 根作用域下 key 为 undefined：未打 scope 标签的根监听器全部放行，
 * 打过 agent scope 标签的监听器被排除（与官方 session/event 派发语义一致）。
 *
 * @param facade 代理门面
 * @returns 事件载体或 undefined
 */
function buildSessionEventCarrier(facade: DshAgentFacade): unknown | undefined {
  const moduleValue = scopeModuleSlot.module;
  if (!moduleValue || typeof moduleValue.scopeTarget !== 'function') {
    return undefined;
  }
  try {
    return moduleValue.scopeTarget(facade.session, undefined);
  } catch {
    return undefined;
  }
}

/**
 * 读取会话事件载体（供事件总线按官方作用域语义派发 session/*）
 *
 * @param facade 代理门面
 * @returns 事件载体或 undefined
 */
export function getDshSessionEventCarrier(facade: DshAgentFacade): unknown | undefined {
  return buildSessionEventCarrier(facade);
}

/**
 * 派发会话事件到根事件总线与兼容作用域监听器
 *
 * @param facade 代理门面
 * @param event 已写入日志的冻结事件
 */
function dispatchFacadeSessionEvent(facade: DshAgentFacade, event: DshSessionLogEvent): void {
  const root = readBoundRootContext();
  if (root && typeof root === 'object') {
    const record = root as Record<string, unknown>;
    const hooks = (record.events as { _hooks?: Record<string, unknown[] | undefined> } | undefined)
      ?._hooks?.['session/event'];
    if (Array.isArray(hooks) && hooks.length > 0 && typeof record.emit === 'function') {
      try {
        const carrier = buildSessionEventCarrier(facade);
        if (carrier !== undefined) {
          (record.emit as (thisArg: unknown, name: string, ...args: unknown[]) => void)(
            carrier,
            'session/event',
            facade.session,
            event,
          );
        } else {
          (record.emit as (name: string, ...args: unknown[]) => void)(
            'session/event',
            facade.session,
            event,
          );
        }
      } catch (error) {
        aiLogger.warn(
          `[dsh-session] session/event listener failed: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  }
  dispatchFacadeScopedListeners(facade, 'session/event', [facade.session, event]);
}

/**
 * 向兼容作用域监听器派发事件
 *
 * @param facade 代理门面
 * @param name 事件名
 * @param args 事件参数
 */
function dispatchFacadeScopedListeners(
  facade: DshAgentFacade,
  name: string,
  args: unknown[],
): void {
  const list = agentScopedListeners.get(name);
  if (!list || list.length === 0) {
    return;
  }
  for (const entry of [...list]) {
    if (entry.facade !== facade) {
      continue;
    }
    try {
      const returned = entry.listener(...args);
      if (returned && typeof (returned as Promise<unknown>).then === 'function') {
        (returned as Promise<unknown>).catch((error: unknown) => {
          aiLogger.warn(
            `[dsh-session] event "${name}" scoped listener failed: ${error instanceof Error ? error.message : String(error)}`,
          );
        });
      }
    } catch (error) {
      aiLogger.warn(
        `[dsh-session] event "${name}" scoped listener failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}

/**
 * 追加会话日志事件并派发 session/event
 *
 * 序号遵循官方连续性契约：由门面会话日志统一按 log.length 分配，
 * 调用方传入的 seq 仅作为旧接口兼容参数被忽略。
 *
 * @param facade 代理门面
 * @param type 事件类型
 * @param data 事件数据
 * @param options 写入选项（是否派发）
 * @returns 已写入的冻结事件
 */
export function appendDshSessionLogEvent(
  facade: DshAgentFacade,
  type: string,
  data?: unknown,
  options?: { seq?: unknown; dispatch?: boolean },
): DshSessionLogEvent {
  const session = facade.session;
  const controller = readSessionController(session);
  if (!controller) throw new Error('dsh-session-controller-unavailable');
  const event = controller.record({
    type,
    time: Date.now(),
    data,
  });
  if (options?.dispatch !== false) {
    dispatchFacadeSessionEvent(facade, event);
  }
  return event;
}

/**
 * 更新会话请求头（模型路由投影）
 *
 * @param facade 代理门面
 * @param route 模型路由
 */
function updateFacadeRequestHeader(facade: DshAgentFacade, route: DshAgentModelRoute): void {
  const state = stateOf(facade);
  const config: Record<string, unknown> = {};
  if (route.provider !== undefined) {
    config.provider = route.provider;
  }
  if (route.model !== undefined) {
    config.model = route.model;
  }
  if (route.reasoningEffort !== undefined) {
    config.reasoningEffort = route.reasoningEffort;
  }
  if (route.maxTokens !== undefined) {
    config.maxTokens = route.maxTokens;
  }
  state.requestHeader = Object.freeze({ config: Object.freeze(config) });
}

/**
 * 写入代理模型路由（agent.options 与 session.requestHeader 同步）
 *
 * @param threadId 会话线程 id
 * @param route 模型路由
 */
export function setDshAgentFacadeModelRoute(threadId: string, route: DshAgentModelRoute): void {
  applyDshAgentFacadeModelRoute(threadId, null, route);
}

/**
 * 写入代理模型路由并同步门面（供宿主轮次准备调用）
 *
 * @param threadId 会话线程 id
 * @param cwd 工作区根
 * @param route 模型路由
 * @returns 代理门面
 */
export function applyDshAgentFacadeModelRoute(
  threadId: string,
  cwd: string | null | undefined,
  route: DshAgentModelRoute,
): DshAgentFacade {
  const facade = getDshAgentFacade(threadId, cwd ?? null);
  const state = stateOf(facade);
  state.options.provider = route.provider;
  state.options.model = route.model;
  if (route.reasoningEffort !== undefined) {
    state.options.reasoningEffort = route.reasoningEffort;
  } else {
    delete state.options.reasoningEffort;
  }
  if (route.maxTokens !== undefined) {
    state.options.maxTokens = route.maxTokens;
  } else {
    delete state.options.maxTokens;
  }
  updateFacadeRequestHeader(facade, route);
  return facade;
}

/**
 * 写入代理取消处理器
 *
 * @param threadId 会话线程 id
 * @param handler 取消处理器；null 表示清除
 */
export function setDshAgentFacadeCancelHandler(
  threadId: string,
  handler: DshAgentCancelHandler | null,
): void {
  const facade = agentFacades.get(threadId);
  if (!facade) {
    return;
  }
  const state = stateOf(facade);
  if (handler) {
    state.cancelHandler = handler;
  } else {
    delete state.cancelHandler;
  }
}

/**
 * 解析当前启用的作用域载体
 *
 * @param facade 代理门面
 * @returns 事件载体或 undefined
 */
function buildFacadeCarrier(facade: DshAgentFacade): unknown | undefined {
  const moduleValue = scopeModuleSlot.module;
  if (!moduleValue || typeof moduleValue.scopeTarget !== 'function') {
    return undefined;
  }
  const root = readBoundRootContext();
  if (!root || typeof root !== 'object') {
    return undefined;
  }
  const record = root as Record<string, unknown>;
  const events = record.events as { dispatch?: unknown } | undefined;
  if (!events || typeof events.dispatch !== 'function') {
    return undefined;
  }
  try {
    return moduleValue.scopeTarget(facade, facade);
  } catch {
    return undefined;
  }
}

/**
 * 读取门面事件载体（供事件总线路由作用域监听）
 *
 * @param facade 代理门面
 * @returns 事件载体或 undefined
 */
export function getDshAgentEventCarrier(facade: DshAgentFacade): unknown | undefined {
  return buildFacadeCarrier(facade);
}

/**
 * 判断门面是否已获得真实 scoped 上下文
 *
 * @param facade 代理门面
 * @returns 是否真实 scoped
 */
export function isDshAgentFacadeRealScoped(facade: DshAgentFacade): boolean {
  return stateOf(facade).scope !== undefined;
}

/**
 * 判断事件上下文是否支持 carrier 首参派发
 *
 * @param ctx 事件上下文
 * @returns 是否支持
 */
export function supportsDshCarrierDispatch(ctx: unknown): boolean {
  if (!ctx || typeof ctx !== 'object') {
    return false;
  }
  const events = (ctx as { events?: { dispatch?: unknown } }).events;
  return Boolean(events && typeof events.dispatch === 'function');
}

/**
 * 把兼容监听器迁移到真实 scoped 上下文
 *
 * @param facade 代理门面
 * @param scopedCtx scoped 上下文
 */
function migrateFacadeScopedListeners(
  facade: DshAgentFacade,
  scopedCtx: Record<string, unknown>,
): void {
  for (const [name, list] of [...agentScopedListeners]) {
    const matching = list.filter((entry) => entry.facade === facade);
    if (matching.length === 0) {
      continue;
    }
    const on = scopedCtx.on;
    for (const entry of matching) {
      if (typeof on === 'function') {
        try {
          (on as (eventName: string, listener: (...args: unknown[]) => unknown) => unknown).call(
            scopedCtx,
            name,
            entry.listener,
          );
        } catch (error) {
          aiLogger.warn(
            `[dsh-session] migrate scoped listener "${name}" failed: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }
    }
    const remaining = list.filter((entry) => entry.facade !== facade);
    if (remaining.length === 0) {
      agentScopedListeners.delete(name);
    } else {
      agentScopedListeners.set(name, remaining);
    }
  }
}

/**
 * 为门面创建真实 scoped 上下文
 *
 * @param facade 代理门面
 * @param root 根上下文
 * @param moduleValue scope 模块
 * @returns 是否升级成功
 */
function upgradeFacadeScope(
  facade: DshAgentFacade,
  root: unknown,
  moduleValue: DshScopeModule,
): boolean {
  const state = stateOf(facade);
  if (state.scope) {
    return true;
  }
  if (typeof moduleValue.createScope !== 'function') {
    return false;
  }
  if (!root || typeof root !== 'object' || typeof (root as { plugin?: unknown }).plugin !== 'function') {
    return false;
  }
  try {
    const anchor = rootBinding.scopeAnchor ?? root;
    const created = moduleValue.createScope(anchor, facade);
    if (!created || !created.ctx) {
      return false;
    }
    const scopedCtx = created.ctx;
    migrateFacadeScopedListeners(facade, scopedCtx);
    state.scope = {
      ctx: scopedCtx,
      dispose: typeof created.dispose === 'function' ? created.dispose : () => undefined,
      ...(typeof created.rawDispose === 'function' ? { rawDispose: created.rawDispose } : {}),
    };
    facade.ctx = scopedCtx;
    return true;
  } catch (error) {
    aiLogger.warn(
      `[dsh-session] createScope failed for "${facade.id}": ${error instanceof Error ? error.message : String(error)}`,
    );
    return false;
  }
}

/**
 * 升级全部门面的 scoped 上下文
 *
 * @param root 根上下文
 * @param moduleValue scope 模块
 */
function upgradeAllFacadeScopes(root: unknown, moduleValue: DshScopeModule): void {
  for (const facade of agentFacades.values()) {
    upgradeFacadeScope(facade, root, moduleValue);
  }
}

/**
 * 取官方 sessions 服务面
 *
 * @param root 根上下文
 * @returns sessions 服务或 undefined
 */
function readSessionsService(root: unknown): {
  enter?: (session: unknown) => (() => void) | void;
  get?: (id: string) => unknown;
} | undefined {
  return readRootService<{
    enter?: (session: unknown) => (() => void) | void;
    get?: (id: string) => unknown;
  }>(root, 'sessions');
}

/**
 * 取官方 agents 服务面
 *
 * @param root 根上下文
 * @returns agents 服务或 undefined
 */
function readAgentsService(root: unknown): {
  enter?: (agent: unknown) => (() => void) | void;
  announce?: (agent: unknown, source?: string) => Promise<void> | void;
  get?: (id: string) => unknown;
  list?: () => unknown[];
  turnBoundaryOf?: (session: unknown) => { lastTurn?: unknown; openTurnStartSeq?: number | null };
} | undefined {
  return readRootService<{
    enter?: (agent: unknown) => (() => void) | void;
    announce?: (agent: unknown, source?: string) => Promise<void> | void;
    get?: (id: string) => unknown;
    list?: () => unknown[];
    turnBoundaryOf?: (session: unknown) => { lastTurn?: unknown; openTurnStartSeq?: number | null };
  }>(root, 'agents');
}

/**
 * 把门面会话登记进官方 SessionStore（同步优先，异步兜底）
 *
 * @param facade 代理门面
 */
function attachFacadeSessionToOfficialStore(facade: DshAgentFacade): void {
  const root = readBoundRootContext();
  if (root) {
    attachFacadeSessionWithService(facade, readSessionsService(root));
    if (facadeSessionDetachers.has(facade.session as unknown as object)) {
      return;
    }
  }
  try {
    // info 动态读 cordisRuntime 避免加载期循环依赖；未启动/未挂载时静默跳过
    void Promise.resolve()
      .then(() => import('../cordisRuntime'))
      .then(({ getRootCtx }) => {
        const runtimeCtx = getRootCtx();
        if (!runtimeCtx || runtimeCtx !== readBoundRootContext()) {
          if (!root) {
            attachFacadeSessionWithService(facade, readSessionsService(runtimeCtx));
          }
        }
      })
      .catch(() => undefined);
  } catch {
    // info 登记失败不影响门面创建
  }
}

/**
 * 经指定 sessions 服务登记门面会话
 *
 * @param facade 代理门面
 * @param sessions sessions 服务
 */
function attachFacadeSessionWithService(
  facade: DshAgentFacade,
  sessions:
    | {
        enter?: (session: unknown) => (() => void) | void;
        get?: (id: string) => unknown;
      }
    | undefined,
): void {
  if (!sessions || typeof sessions.get !== 'function' || typeof sessions.enter !== 'function') {
    return;
  }
  if (facadeSessionDetachers.has(facade.session as unknown as object)) {
    return;
  }
  try {
    const existing = sessions.get(facade.id);
    if (existing) {
      return;
    }
    const detach = sessions.enter(facade.session);
    if (typeof detach === 'function') {
      facadeSessionDetachers.set(facade.session as unknown as object, detach);
    }
  } catch (error) {
    aiLogger.warn(
      `[dsh-session] sessions.enter failed for "${facade.id}": ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/**
 * 把门面登记进官方 AgentRegistry（幂等）
 *
 * @param facade 代理门面
 * @param agents agents 服务
 */
function ensureFacadeEnteredAgentRegistry(
  facade: DshAgentFacade,
  agents: {
    enter?: (agent: unknown) => (() => void) | void;
    get?: (id: string) => unknown;
  },
): void {
  if (typeof agents.enter !== 'function' || typeof agents.get !== 'function') {
    return;
  }
  try {
    const existing = agents.get(facade.id);
    if (existing === facade) {
      return;
    }
    if (existing) {
      const oldDetach = agentDetachers.get(facade.id);
      if (oldDetach) {
        try {
          oldDetach();
        } catch {
          // info 旧门面摘除失败静默
        }
        agentDetachers.delete(facade.id);
        agentAnnounceStates.delete(facade.id);
      }
      if (agents.get(facade.id) && agents.get(facade.id) !== facade) {
        return;
      }
    }
    const detach = agents.enter(facade);
    if (typeof detach === 'function') {
      agentDetachers.set(facade.id, detach);
    }
  } catch (error) {
    aiLogger.warn(
      `[dsh-session] agents.enter failed for "${facade.id}": ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/**
 * 同步全部门面到官方服务（会话登记、代理注册与 scope 升级）
 */
export function syncDshAgentFacadesToRegistry(): void {
  const root = readBoundRootContext();
  if (!root) {
    return;
  }
  const moduleValue = loadScopeModule();
  if (moduleValue) {
    upgradeAllFacadeScopes(root, moduleValue);
  }
  const sessions = readSessionsService(root);
  const agents = readAgentsService(root);
  for (const facade of agentFacades.values()) {
    attachFacadeSessionWithService(facade, sessions);
    if (agents) {
      ensureFacadeEnteredAgentRegistry(facade, agents);
    }
  }
}

/**
 * 触发官方 agent/created 公告（真实 AgentRegistry 存在时返回 true）
 *
 * @param threadId 会话线程 id
 * @param source 创建来源
 * @param cwd 工作区根
 * @returns 是否已交由官方注册表处理
 */
export function tryAnnounceDshAgentCreated(
  threadId: string,
  source = 'startup',
  cwd?: string | null,
): boolean {
  const root = readBoundRootContext();
  if (!root) {
    return false;
  }
  const agents = readAgentsService(root);
  if (
    !agents ||
    typeof agents.enter !== 'function' ||
    typeof agents.get !== 'function' ||
    typeof agents.announce !== 'function'
  ) {
    return false;
  }
  const facade = getDshAgentFacade(threadId, cwd ?? null);
  ensureFacadeEnteredAgentRegistry(facade, agents);
  if (agents.get(threadId) !== facade) {
    return false;
  }
  const announceState = agentAnnounceStates.get(threadId);
  if (announceState === 'announced' || announceState === 'announcing') {
    return true;
  }
  /** 官方公告落地后补齐未迁移的兼容作用域监听器 */
  const flushShimListeners = (): void => {
    if (isDshAgentFacadeRealScoped(facade)) {
      return;
    }
    dispatchFacadeScopedListeners(facade, 'agent/created', [{ agent: facade, source }]);
  };
  agentAnnounceStates.set(threadId, 'announcing');
  try {
    const result = agents.announce(facade, source);
    const announcePromise = Promise.resolve(result)
      .then(() => {
        agentAnnounceStates.set(threadId, 'announced');
        flushShimListeners();
      })
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        if (message.includes('already announced')) {
          agentAnnounceStates.set(threadId, 'announced');
          flushShimListeners();
          return;
        }
        agentAnnounceStates.delete(threadId);
        aiLogger.warn(`[dsh-session] agents.announce failed for "${threadId}": ${message}`);
      })
      .finally(() => {
        if (agentAnnouncePromises.get(threadId) === announcePromise) {
          agentAnnouncePromises.delete(threadId);
        }
      });
    agentAnnouncePromises.set(threadId, announcePromise);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes('already announced')) {
      agentAnnounceStates.set(threadId, 'announced');
      flushShimListeners();
    } else {
      agentAnnounceStates.delete(threadId);
      aiLogger.warn(`[dsh-session] agents.announce failed for "${threadId}": ${message}`);
    }
  }
  return true;
}

/**
 * 等待官方 agent/created 公告完成（含触发公告与进行中公告等待）
 *
 * @param threadId 会话线程 id
 * @param cwd 工作区根
 * @returns 是否已完成公告（无官方注册表或公告失败返回 false）
 */
export async function awaitDshAgentAnnounced(
  threadId: string,
  cwd?: string | null,
): Promise<boolean> {
  if (!threadId) {
    return false;
  }
  const root = readBoundRootContext();
  if (!root) {
    return false;
  }
  const agents = readAgentsService(root);
  if (
    !agents ||
    typeof agents.enter !== 'function' ||
    typeof agents.get !== 'function' ||
    typeof agents.announce !== 'function'
  ) {
    return false;
  }
  const facade = getDshAgentFacade(threadId, cwd ?? null);
  ensureFacadeEnteredAgentRegistry(facade, agents);
  if (agents.get(threadId) !== facade) {
    return false;
  }
  if (agentAnnounceStates.get(threadId) === 'announced') {
    return true;
  }
  if (!agentAnnouncePromises.has(threadId)) {
    tryAnnounceDshAgentCreated(threadId, 'startup', cwd ?? null);
  }
  const pending = agentAnnouncePromises.get(threadId);
  if (pending) {
    try {
      await pending;
    } catch {
      // info 公告失败已在触发处记录日志
    }
  }
  return agentAnnounceStates.get(threadId) === 'announced';
}

/** 官方 native-tool-registry 插件模块形状（@deepseek-ai/dsh-tool-registry-native 导出面） */
interface DshNativeRegistryPlugin {
  /** cordis 插件名 */
  name?: string;
  /** 服务注入声明 */
  inject?: string[];
  /** 安装函数：ctx.tools.setRoot(new NativeToolRegistry()) */
  apply?: (ctx: unknown) => unknown;
}

/** native-tool-registry 模块缓存槽（同步 require 失败时异步导入兜底） */
const nativeRegistryModuleSlot: {
  loaded: boolean;
  plugin?: DshNativeRegistryPlugin;
  /** 配置缝：外部提供的模块加载器（jest 拦截 require 的测试环境注入官方形状夹具） */
  loader?: () => DshNativeRegistryPlugin | undefined;
} = {
  loaded: false,
  plugin: undefined,
  loader: undefined,
};

/**
 * 配置 native-tool-registry 模块加载缝
 *
 * @param loader 加载器（传 null 复位为内置 require/import 兜底）
 */
export function configureDshNativeRegistryPluginLoader(
  loader: (() => DshNativeRegistryPlugin | undefined) | null,
): void {
  nativeRegistryModuleSlot.loader = loader ?? undefined;
  nativeRegistryModuleSlot.loaded = false;
  nativeRegistryModuleSlot.plugin = undefined;
}

/** 已挂原生根注册表的 scope ctx（幂等去重：重复挂载官方 setRoot 会抛错） */
const NATIVE_REGISTRY_MOUNTED_SCOPES = new WeakSet<object>();

/**
 * 同步加载官方 native-tool-registry 插件模块（配置缝优先，失败时安排异步导入兜底）
 *
 * @returns 插件形状或 undefined（异步兜底尚未就绪）
 */
function loadDshNativeRegistryPlugin(): DshNativeRegistryPlugin | undefined {
  if (nativeRegistryModuleSlot.loaded) {
    return nativeRegistryModuleSlot.plugin;
  }
  nativeRegistryModuleSlot.loaded = true;
  if (nativeRegistryModuleSlot.loader) {
    nativeRegistryModuleSlot.plugin = nativeRegistryModuleSlot.loader();
    return nativeRegistryModuleSlot.plugin;
  }
  try {
    const localRequire = createRequire(__filename);
    const loaded = localRequire('@deepseek-ai/dsh-tool-registry-native') as DshNativeRegistryPlugin;
    if (loaded && typeof loaded.apply === 'function') {
      nativeRegistryModuleSlot.plugin = loaded;
      return loaded;
    }
  } catch {
    // info 同步 require 失败时走异步导入兜底
  }
  void import(/* @vite-ignore */ '@deepseek-ai/dsh-tool-registry-native')
    .then((loaded: unknown) => {
      const plugin = loaded as DshNativeRegistryPlugin;
      if (plugin && typeof plugin.apply === 'function') {
        nativeRegistryModuleSlot.plugin = plugin;
      }
    })
    .catch(() => undefined);
  return undefined;
}

/**
 * 为门面 agent scope 挂载官方原生根工具注册表（native-tool-registry）
 *
 * 官方语义：scope 未挂根注册表时 `tools.getAll(scope)` 为空——preset 子树经
 * `ctx.tools.register` 登记的 gui_* 工具无处路由，模型工具面缺失。官方
 * native-tool-registry 插件在挂载 scope 执行 `ctx.tools.setRoot(new
 * NativeToolRegistry())`，承接本 scope 及后代 scope（preset 子树）的工具
 * 注册并按 scope 链对外可见。仅在 GUI 预设挂载路径调用，非 GUI 会话不受影响。
 *
 * @param facadeId 门面 id（仅用于日志）
 * @param ctx 门面 scope 上下文（缺省表示未升级真实 scope）
 * @returns 是否可用（已挂过视为成功；模块未就绪或挂载失败为 false）
 */
export async function mountDshNativeToolRegistry(
  facadeId: string,
  ctx: Record<string, unknown> | undefined,
): Promise<boolean> {
  if (!ctx) {
    return false;
  }
  if (NATIVE_REGISTRY_MOUNTED_SCOPES.has(ctx)) {
    return true;
  }
  const plugin = loadDshNativeRegistryPlugin();
  if (!plugin || typeof plugin.apply !== 'function') {
    aiLogger.warn(`[dsh-session] 原生根注册表挂载跳过: agent=${facadeId} 模块未就绪`);
    return false;
  }
  // info ctx.plugin 为 cordis 上下文挂载 API（同 cordisRuntime ctx.plugin(Loader) 范式）：
  //      创建 fiber 执行 apply → ctx.tools.setRoot(new NativeToolRegistry())
  const pluginMount = (ctx as { plugin?: (p: unknown, config?: unknown) => Promise<unknown> }).plugin;
  if (typeof pluginMount !== 'function') {
    aiLogger.warn(`[dsh-session] 原生根注册表挂载跳过: agent=${facadeId} ctx.plugin 不可用`);
    return false;
  }
  try {
    // info 透传官方插件形状 { name, inject, apply }，保持官方安装语义
    await pluginMount.call(ctx, { name: plugin.name, inject: plugin.inject, apply: plugin.apply });
  } catch (error) {
    aiLogger.warn(
      `[dsh-session] 原生根注册表挂载失败: agent=${facadeId} ${error instanceof Error ? error.message : String(error)}`,
    );
    return false;
  }
  NATIVE_REGISTRY_MOUNTED_SCOPES.add(ctx);
  aiLogger.info(`[dsh-session] 原生根注册表已挂载: agent=${facadeId}`);
  return true;
}

/**
 * 为门面挂载 GUI 预设（方案 B：builtin:cua 子代理专用）
 *
 * 经官方 agentPresets.mount 绑定 preset scope：preset 子树（gui-tools 插件注册的
 * 13 个结构化工具）挂在 agent scope 父链上对模型可见；官方 cua provider 检测
 * composedPreset(agent.ctx)==='gui' 后按 raw 模式注册原生 cua（模型工具面不含 cua_run_code）。
 *
 * 幂等：同一门面重复挂载走官方 rebind 快路径（同 generation 直接返回）。
 *
 * @param facade 代理门面（须已升级真实 scope）
 * @param presetId 预设 id（缺省 'gui'）
 * @returns 预设 id；未挂载（无注册表/无 scope/失败）时 undefined
 */
export async function mountDshAgentGuiPreset(
  facade: DshAgentFacade,
  presetId = 'gui',
): Promise<string | undefined> {
  const state = stateOf(facade);
  if (!state.scope) {
    aiLogger.warn(`[dsh-session] GUI preset 挂载跳过：门面 "${facade.id}" 尚无真实 scope`);
    return undefined;
  }
  const root = readBoundRootContext();
  const registry = root ? readRootService<{ mount?: unknown }>(root, 'agentPresets') : undefined;
  if (!registry || typeof registry.mount !== 'function') {
    aiLogger.warn(`[dsh-session] GUI preset 挂载跳过：agentPresets 服务不可用（bundle 行未启用）`);
    return undefined;
  }
  // info 先挂官方原生根注册表：preset 子树的 gui_* 注册经 scope 链路由进该根，
  //      否则 agent scope 无根时 getAll 为空、模型工具面缺失 gui_* 工具
  await mountDshNativeToolRegistry(facade.id, state.scope.ctx);
  try {
    const preset = (await (registry.mount as (ctx: unknown, id: string) => Promise<{ id?: string }>)(
      state.scope.ctx,
      presetId,
    )) as { id?: string };
    aiLogger.info(`[dsh-session] GUI preset 已挂载: agent=${facade.id} preset=${preset?.id ?? presetId}`);
    return preset?.id ?? presetId;
  } catch (error) {
    aiLogger.warn(
      `[dsh-session] GUI preset 挂载失败: agent=${facade.id} ${error instanceof Error ? error.message : String(error)}`,
    );
    return undefined;
  }
}

/**
 * 读取门面当前绑定的预设 id（官方 composedPreset 语义）
 *
 * @param facade 代理门面
 * @returns 预设 id；未绑定或注册表不可用时 undefined
 */
export function readDshAgentComposedPreset(facade: DshAgentFacade): string | undefined {
  const state = stateOf(facade);
  if (!state.scope) {
    return undefined;
  }
  const root = readBoundRootContext();
  const registry = root ? readRootService<{ composedPreset?: unknown }>(root, 'agentPresets') : undefined;
  if (!registry || typeof registry.composedPreset !== 'function') {
    return undefined;
  }
  try {
    return (registry.composedPreset as (ctx: unknown) => string | undefined)(state.scope.ctx);
  } catch {
    return undefined;
  }
}

/**
 * 官方 tools 服务最小调用面
 */
export interface DshOfficialToolsService {
  /** 读取指定作用域可见的完整工具定义（含 output.render） */
  getAll?: (scope?: unknown) => unknown;
  /** 读取指定作用域指定名称的完整工具定义 */
  get?: (name: string, scope?: unknown) => unknown;
  /** 执行一批工具调用 */
  execute?: (input: unknown) => Promise<unknown>;
  /** 注册工具定义 */
  register?: (definition: unknown, options?: unknown) => (() => void) | void;
}

/**
 * 取宿主根上下文已提供的官方 tools 服务
 *
 * @returns tools 服务或 undefined
 */
export function getOfficialToolsService(): DshOfficialToolsService | undefined {
  const root = readBoundRootContext();
  if (!root) {
    return undefined;
  }
  const service = readRootService<DshOfficialToolsService>(root, 'tools');
  if (!service || typeof service !== 'object') {
    return undefined;
  }
  if (typeof service.getAll !== 'function' && typeof service.execute !== 'function') {
    return undefined;
  }
  return service;
}

/** 官方 attachments 服务最小调用面 */
export interface DshOfficialAttachmentsService {
  /** 保存图片附件（返回归一化引用） */
  saveImage?: (input: {
    data: Uint8Array;
    mediaType: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif';
    name?: string;
  }) => Promise<{
    attachmentId: string;
    mediaType: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif';
    bytes: number;
    width: number;
    height: number;
    name?: string;
  }>;
  /** 保存文件附件（原样存储） */
  saveFile?: (input: { data: Uint8Array; name?: string }) => Promise<{
    attachmentId: string;
    name: string;
    bytes: number;
  }>;
  /** 读取图片附件内容与引用元数据 */
  readImage?: (
    ref: unknown,
    signal?: AbortSignal,
  ) => Promise<{ ref?: { mediaType?: string }; data: Uint8Array }>;
  /** 按请求目标读取图片（含压缩变体） */
  readImageRequest?: (
    ref: unknown,
    target?: unknown,
    signal?: AbortSignal,
  ) => Promise<{ data: Uint8Array; mediaType: string }>;
}

/**
 * 取宿主根上下文已提供的官方 attachments 服务
 *
 * @returns attachments 服务或 undefined
 */
export function getOfficialAttachmentsService(): DshOfficialAttachmentsService | undefined {
  const root = readBoundRootContext();
  if (!root) {
    return undefined;
  }
  const service = readRootService<DshOfficialAttachmentsService>(root, 'attachments');
  if (!service || typeof service !== 'object') {
    return undefined;
  }
  if (
    typeof service.readImage !== 'function' &&
    typeof service.readImageRequest !== 'function' &&
    typeof service.saveImage !== 'function' &&
    typeof service.saveFile !== 'function'
  ) {
    return undefined;
  }
  return service;
}

/**
 * 运行时解绑时回收门面的真实 scope/登记状态（根 fiber 销毁后下次绑定需可重新升级）
 */
function resetFacadesForRootUnbind(): void {
  for (const facade of agentFacades.values()) {
    const state = stateOf(facade);
    if (state.scope) {
      state.scope = undefined;
      facade.ctx = createFacadeShimContext(facade);
    }
    const sessionKey = facade.session as unknown as object;
    if (facadeSessionDetachers.has(sessionKey)) {
      facadeSessionDetachers.delete(sessionKey);
    }
    agentDetachers.delete(facade.id);
    agentAnnounceStates.delete(facade.id);
    agentAnnouncePromises.delete(facade.id);
  }
}

/**
 * 准备门面 scope 锚点上下文（声明宿主核心服务注入，供 agent.ctx 属性访问解析）
 *
 * `dsh-scope.createScope(ctx, key)` 的 scoped 上下文继承铸造上下文的依赖 API；
 * 根 Context 没有声明任何 inject，直接从根铸造会让插件对 `agent.ctx.tools` 等
 * 属性访问抛出 `cannot get property "..." without inject`。此处挂一个无副作用的
 * 宿主锚点插件，声明当前已提供的核心服务依赖，后续门面 scope 一律在锚点上下文下铸造。
 *
 * @param root 根上下文
 */
export async function prepareDshFacadeScopeAnchor(root: unknown): Promise<void> {
  if (!root || typeof root !== 'object') {
    return;
  }
  if (rootBinding.scopeAnchor !== undefined) {
    return;
  }
  const record = root as Record<string, unknown>;
  const plugin = record.plugin;
  if (typeof plugin !== 'function') {
    return;
  }
  const inject = FACADE_SCOPE_INJECT_CANDIDATES.filter(
    (name) => readRootService(root, name) !== undefined,
  );
  try {
    const fiber = (plugin as (input: unknown) => Record<string, unknown>).call(root, {
      name: 'host-agent-scope-anchor',
      inject: [...inject],
      /** 无副作用：仅提供带依赖声明的上下文 */
      apply: (): void => undefined,
    });
    await Promise.resolve(fiber);
    const anchorCtx = fiber.ctx;
    if (anchorCtx && typeof anchorCtx === 'object') {
      rootBinding.scopeAnchor = anchorCtx;
      rootBinding.scopeAnchorFiber = {
        dispose: typeof fiber.dispose === 'function' ? (fiber.dispose as () => unknown).bind(fiber) : undefined,
      };
    }
  } catch (error) {
    aiLogger.warn(
      `[dsh-session] facade scope anchor failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/**
 * 绑定或解绑运行时根上下文（供门面同步访问 sessionData/agents/sessions）
 *
 * @param ctx 根上下文；undefined 表示解绑
 */
export function bindDshRootContext(ctx: unknown | undefined): void {
  rootBinding.ctx = ctx;
  if (!ctx) {
    const anchorFiber = rootBinding.scopeAnchorFiber;
    rootBinding.scopeAnchor = undefined;
    rootBinding.scopeAnchorFiber = undefined;
    if (anchorFiber?.dispose) {
      try {
        void Promise.resolve(anchorFiber.dispose()).catch(() => undefined);
      } catch {
        // info 锚点销毁失败静默
      }
    }
    resetFacadesForRootUnbind();
    return;
  }
  const moduleValue = loadScopeModule();
  if (moduleValue) {
    upgradeAllFacadeScopes(ctx, moduleValue);
  }
  syncDshAgentFacadesToRegistry();
}

/**
 * 读取当前绑定的根上下文
 *
 * @returns 根上下文或 undefined
 */
export function getDshBoundRootContext(): unknown | undefined {
  return readBoundRootContext();
}

/**
 * 创建代理门面的兼容 shim 上下文（根上下文未就绪时使用）
 *
 * @param facade 代理门面
 * @returns 兼容上下文
 */
function createFacadeShimContext(facade: DshAgentFacade): Record<string, unknown> {
  /** 本代理注册的清理回调 */
  const disposers = new Set<() => void>();
  return {
    tools: undefined,
    /**
     * cordis 语义：执行回调并收集其返回的清理函数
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
     * 代理作用域事件注册（派发时按本 agent 过滤）
     *
     * @param name 事件名
     * @param listener 插件监听器
     * @returns 取消注册函数
     */
    on: (name: string, listener: (...args: unknown[]) => unknown): (() => void) => {
      if (typeof name !== 'string' || typeof listener !== 'function') {
        return () => undefined;
      }
      const entry: AgentScopedListener = { facade, listener };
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
    /** 清理回调集合（dispose 时统一执行；agent 作用域监听一并回收） */
    dispose: (): void => {
      for (const disposer of [...disposers].reverse()) {
        disposer();
      }
      disposers.clear();
      for (const [name, list] of [...agentScopedListeners]) {
        const remaining = list.filter((entry) => entry.facade !== facade);
        if (remaining.length === 0) {
          agentScopedListeners.delete(name);
        } else {
          agentScopedListeners.set(name, remaining);
        }
      }
    },
  };
}

/**
 * 新建代理门面（内部只建一次，对外经 getDshAgentFacade 复用）
 *
 * @param threadId 会话线程 id
 * @param cwd 会话工作区根
 * @param origin 会话来源分类
 * @returns 代理门面
 */
function createDshAgentFacade(
  threadId: string,
  cwd?: string | null,
  origin?: DshSessionOrigin,
): DshAgentFacade {
  /** 模型路由选项 */
  const options: DshAgentModelRoute = {};
  /** 门面内部状态 */
  const state: DshAgentFacadeState = {
    status: 'idle',
    idleWaiters: [],
    options,
    disposed: false,
  };
  /** 取消当前运行 */
  const cancel = (cause?: unknown, cancelOptions?: unknown): void => {
    const handler = state.cancelHandler;
    if (handler) {
      try {
        handler(cause, cancelOptions);
      } catch {
        // info 取消失败不向调用方抛出
      }
    }
  };
  /** 等待代理空闲 */
  const whenIdle = (): Promise<void> => {
    if (state.status !== 'running') {
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      state.idleWaiters.push(resolve);
    });
  };
  /** 模型选择面 */
  const model: DshAgentModelFacade = {
    current: () => {
      if (options.provider && options.model) {
        return {
          provider: options.provider,
          model: options.model,
          ...(options.reasoningEffort !== undefined
            ? { reasoningEffort: options.reasoningEffort }
            : {}),
        };
      }
      return undefined;
    },
    select: (selection) => {
      if (!selection || !selection.provider || !selection.model) {
        return;
      }
      options.provider = selection.provider;
      options.model = selection.model;
      if (selection.reasoningEffort !== undefined) {
        options.reasoningEffort = selection.reasoningEffort;
      } else {
        delete options.reasoningEffort;
      }
      facade.session.append('model/selection', {
        provider: selection.provider,
        model: selection.model,
        ...(selection.reasoningEffort !== undefined
          ? { reasoningEffort: selection.reasoningEffort }
          : {}),
      });
    },
  };
  const facade: DshAgentFacade = {
    id: threadId,
    // info 门面会话补齐官方 Session 契约（append-only 日志/seq/快照/投影/路由折叠）
    session: createFacadeSession(threadId, cwd, origin, () => state.requestHeader),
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
    get status(): DshAgentStatus {
      return state.status;
    },
    set status(next: DshAgentStatus) {
      state.status = next;
      if (next !== 'running' && state.idleWaiters.length > 0) {
        const waiters = state.idleWaiters.splice(0, state.idleWaiters.length);
        for (const resolve of waiters) {
          resolve();
        }
      }
    },
    options,
    model,
    cancel,
    whenIdle,
    ctx: {},
  };
  facadeStates.set(facade, state);
  // info 代理作用域上下文的最小兼容面：插件常用的 effect/on/get/logger 必须有实现，
  // info 否则在 agent/created 等监听器里直接抛 TypeError（存储型插件尤其依赖 effect 注册清理）
  facade.ctx = createFacadeShimContext(facade);
  return facade;
}

/**
 * 规范化门面会话工作目录
 *
 * 兼容工作区身份键形态：folder:<path> 还原为真实目录路径；
 * 其余裸路径保持原样（含分隔符风格），避免无谓改写既有调用期望。
 *
 * @param cwd 传入的工作区根或身份键
 * @returns 规范化后的目录路径；缺失返回 undefined
 */
function normalizeFacadeCwdPath(cwd?: string | null): string | undefined {
  if (typeof cwd !== 'string' || !cwd.trim()) {
    return undefined;
  }
  const raw = cwd.trim();
  if (/^folder:/i.test(raw)) {
    const stripped = raw.slice('folder:'.length);
    if (!stripped) {
      return undefined;
    }
    const windowsDrive = /^[a-zA-Z]:[\\/]/.test(stripped) || stripped.startsWith('\\\\');
    return windowsDrive ? path.win32.resolve(stripped) : path.posix.resolve(stripped);
  }
  return raw;
}

/**
 * 取会话对应的稳定代理门面（同一 threadId 返回同一对象）
 *
 * @param threadId 会话线程 id
 * @param cwd 会话工作区根（首次创建时可能缺失，后续补齐到 header.cwd）
 * @param origin 会话来源分类
 * @returns 代理门面
 */
export function getDshAgentFacade(
  threadId: string,
  cwd?: string | null,
  origin?: DshSessionOrigin,
): DshAgentFacade {
  const cached = agentFacades.get(threadId);
  if (cached) {
    // info 工作区根可能在门面创建后才确定：补齐真实路径；若缓存的是 folder 身份键则升级为真实路径
    const normalizedCwd = normalizeFacadeCwdPath(cwd);
    if (normalizedCwd) {
      const existingCwd = cached.session.header.cwd;
      if (
        !existingCwd
        || (facadeHeadersFromFolderIdentity.has(cached.session.header) && existingCwd !== normalizedCwd)
      ) {
        cached.session.header.cwd = normalizedCwd;
        facadeHeadersFromFolderIdentity.delete(cached.session.header);
      }
    }
    const validOrigin = normalizeDshSessionOrigin(origin);
    if (validOrigin && !cached.session.header.origin) {
      cached.session.header.origin = validOrigin;
    }
    return cached;
  }
  const facade = createDshAgentFacade(threadId, cwd, origin);
  agentFacades.set(threadId, facade);
  const root = readBoundRootContext();
  if (root) {
    const moduleValue = loadScopeModule();
    if (moduleValue) {
      upgradeFacadeScope(facade, root, moduleValue);
    }
    attachFacadeSessionWithService(facade, readSessionsService(root));
    const agents = readAgentsService(root);
    if (agents) {
      ensureFacadeEnteredAgentRegistry(facade, agents);
    }
  }
  // info 官方 store 登记：官方 API（ctx.sessions.flush/announce 等）经 WeakMap 识别
  // info 门面 session；未登记时 dsh-session-checkpoint-policy 等官方插件在 pre-step/
  // info tools-execute 里调 ctx.sessions.flush(agent.session) 直接抛 "not live"。
  attachFacadeSessionToOfficialStore(facade);
  return facade;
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
 * 执行门面销毁清理
 *
 * @param facade 代理门面
 */
function teardownFacade(facade: DshAgentFacade): void {
  const state = stateOf(facade);
  state.disposed = true;
  const waiters = state.idleWaiters.splice(0, state.idleWaiters.length);
  for (const resolve of waiters) {
    resolve();
  }
  const detachAgent = agentDetachers.get(facade.id);
  if (detachAgent) {
    try {
      detachAgent();
    } catch {
      // info 摘除失败静默
    }
    agentDetachers.delete(facade.id);
  }
  agentAnnounceStates.delete(facade.id);
  agentAnnouncePromises.delete(facade.id);
  const detachSession = facadeSessionDetachers.get(facade.session as unknown as object);
  if (detachSession) {
    try {
      detachSession();
    } catch {
      // info 摘除失败静默
    }
    facadeSessionDetachers.delete(facade.session as unknown as object);
  }
  if (state.scope) {
    const scope = state.scope;
    state.scope = undefined;
    try {
      void Promise.resolve(scope.dispose()).catch(() => undefined);
    } catch {
      // info scope 销毁失败静默
    }
  } else {
    const dispose = (facade.ctx as { dispose?: () => void } | undefined)?.dispose;
    if (typeof dispose === 'function') {
      try {
        dispose();
      } catch {
        // info 插件清理缺陷不影响门面销毁
      }
    }
  }
}

/**
 * 销毁某会话的代理门面（会话结束/代理释放时调用）
 *
 * @param threadId 会话线程 id
 */
export function disposeDshAgentFacade(threadId: string): void {
  const facade = agentFacades.get(threadId);
  if (!facade) {
    return;
  }
  teardownFacade(facade);
  agentFacades.delete(threadId);
}

/**
 * 清空全部代理门面（插件运行时重启时调用，避免把旧门面发给新运行时）
 */
export function resetDshAgentFacades(): void {
  for (const facade of [...agentFacades.values()]) {
    teardownFacade(facade);
  }
  agentFacades.clear();
  // info dispose 已逐门面回收监听；此处兜底清空注册表（防止外层直接改表导致残留）
  agentScopedListeners.clear();
  agentDetachers.clear();
  agentAnnounceStates.clear();
  agentAnnouncePromises.clear();
}

/**
 * 创建插件工具的 exec 上下文（补齐 agent/session 兼容面）
 *
 * @param base 基础 exec 字段（信号、线程、工具名等）
 * @returns 工具执行上下文
 */
export function createDshToolRunContext(base: {
  signal?: AbortSignal;
  threadId?: string | null;
  cwd?: string | null;
  name?: string;
  callId?: string;
  arguments?: unknown;
  agent?: unknown;
}): Record<string, unknown> {
  const threadId = base.threadId ?? currentSessionThreadId();
  const cwd = base.cwd ?? currentSessionCwd();
  const agent =
    base.agent && typeof base.agent === 'object'
      ? (base.agent as DshAgentFacade)
      : getDshAgentFacade(threadId ?? '', cwd);
  return {
    // info DSH 插件普遍直接读 exec.signal，缺失时给一个永不中止的信号避免空引用
    signal: base.signal ?? new AbortController().signal,
    // info 复用稳定门面：同一会话内插件拿到的 agent 与事件载荷中的 agent 是同一对象
    agent,
    ...(base.name ? { name: base.name } : {}),
    ...(base.callId ? { callId: base.callId } : {}),
    arguments: base.arguments ?? {},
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
